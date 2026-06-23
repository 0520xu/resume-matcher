import { createServer } from 'http';
import { readFileSync, existsSync, writeFileSync, unlinkSync, statSync, mkdirSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import { initDatabase, getDb, closeDatabase } from './lib/db.js';
import { handleRequest } from './lib/router.js';
import { sseHandler, initSseEvents } from './lib/sse.js';
import { accessLog, errorLog, taskLog, billingLog, cleanExpiredLogs } from './lib/logger.js';
import { getStatus } from './lib/queue-engine.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DATA_DIR = join(__dirname, 'data');
const LOCK_FILE = join(DATA_DIR, '.lock');
const PORT = 3456;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// ─── 文件锁 ───

function acquireLock() {
  // 确保 data 目录存在（打包后首次运行时可能不存在）
  mkdirSync(DATA_DIR, { recursive: true });
  if (existsSync(LOCK_FILE)) {
    try {
      const oldPid = readFileSync(LOCK_FILE, 'utf8').trim();
      // 检查旧进程是否存活
      try {
        process.kill(parseInt(oldPid), 0);
        console.error(`[server] 实例已运行 (PID ${oldPid})，退出`);
        process.exit(1);
      } catch {
        // 进程不存在，可以覆盖
        console.warn(`[server] 检测到残留 .lock (PID ${oldPid})，覆盖`);
      }
    } catch { /* 无法读取则直接覆盖 */ }
  }
  writeFileSync(LOCK_FILE, String(process.pid), 'utf8');
}

function releaseLock() {
  try { unlinkSync(LOCK_FILE); } catch { /* ignore */ }
}

// ─── 静态文件 ───

function serveStatic(res, pathname) {
  const publicDir = join(__dirname, 'public');
  // /public/xxx → xxx；/ → index.html
  const relativePath = pathname.startsWith('/public/')
    ? pathname.slice(8)  // 去掉 "/public/"
    : pathname === '/'
      ? 'index.html'
      : pathname.slice(1);
  const filePath = join(publicDir, relativePath);

  // 防止目录穿越
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  try {
    const ext = extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
    res.end(content);
  } catch (e) {
    errorLog('ERR_44', `静态文件读取失败: ${filePath}`, e.stack);
    res.writeHead(500);
    res.end('Internal Server Error');
  }
}

// ─── 启动 ───

function startup() {
  acquireLock();

  // 数据库
  initDatabase();
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO queue_state (id) VALUES (1)').run();

  // 日志清理
  cleanExpiredLogs();

  // SSE 事件注入
  initSseEvents();

  // 服务器重启后，若队列残留 running 状态则重置为 idle
  const qs = db.prepare("SELECT status FROM queue_state WHERE id = 1").get();
  if (qs && qs.status === 'running') {
    db.prepare("UPDATE queue_state SET status = 'idle', last_started_task_id = NULL, updated_at = datetime('now','localtime') WHERE id = 1").run();
    console.log('[server] 队列残留 running 状态已重置为 idle');
  }
}

// ─── 优雅关闭 ───

async function gracefulShutdown(signal) {
  console.log(`\n[server] 收到 ${signal}，开始关闭...`);

  // 通知队列引擎停止
  const { shutdown: stopQueue } = await import('./lib/queue-engine.js');
  stopQueue();

  // 关闭数据库
  try { closeDatabase(); } catch { /* ignore */ }

  // 清理锁
  releaseLock();

  console.log('[server] 已关闭');
  process.exit(0);
}

// ─── 自动打开浏览器 ───

function autoOpenBrowser() {
  try {
    const db = getDb();
    const row = db.prepare("SELECT value FROM app_config WHERE key = 'auto_open_browser'").get();
    if (!row || row.value !== 'true') return;

    const url = `http://localhost:${PORT}`;
    const cmd = process.platform === 'win32' ? `start ${url}`
      : process.platform === 'darwin' ? `open ${url}`
      : `xdg-open ${url}`;

    exec(cmd, { windowsHide: true });
  } catch { /* 静默失败，不影响服务启动 */ }
}

// ─── 主函数 ───

function main() {
  startup();

  const server = createServer((req, res) => {
    const startTime = Date.now();
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    // 预写日志的辅助函数（包裹原 res.end）
    const origEnd = res.end.bind(res);
    let bodySent = '';
    res.end = (chunk, encoding, cb) => {
      if (chunk) bodySent = chunk.toString('utf8').slice(0, 200);
      origEnd(chunk, encoding, cb);
      // 写访问日志
      const duration = Date.now() - startTime;
      accessLog(req.method, pathname, res.statusCode || 200, duration);
    };

    try {
      // SSE 端点
      if (pathname === '/api/queue/events' && req.method === 'GET') {
        sseHandler(req, res);
        accessLog('GET', '/api/queue/events', 200, Date.now() - startTime);
        return;
      }

      // 关闭端点——先响应再关闭
      if (pathname === '/api/shutdown' && req.method === 'POST') {
        handleRequest(req, res);
        setTimeout(() => gracefulShutdown('API'), 500);
        return;
      }

      // 静态文件（/public/*）
      if (pathname.startsWith('/public/')) {
        serveStatic(res, pathname);
        return;
      }

      // 首页
      if (pathname === '/' && req.method === 'GET') {
        serveStatic(res, '/');
        return;
      }

      // API 路由
      if (pathname.startsWith('/api/')) {
        handleRequest(req, res);
        return;
      }

      // 404
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: { code: 'ERR_03', message: 'Not Found' } }));
    } catch (err) {
      errorLog(err.code || 'ERR_44', err.message, err.stack);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: { code: err.code || 'ERR_44', message: '服务器内部错误' } }));
      }
    }
  });

  // 优雅关闭
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('uncaughtException', (err) => {
    errorLog('ERR_44', err.message, err.stack);
    console.error('[server] 未捕获异常:', err.message);
  });
  process.on('unhandledRejection', (reason) => {
    errorLog('ERR_44', String(reason));
    console.error('[server] 未捕获 Promise 拒绝:', reason);
  });

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[server] Resume Matcher 运行在 http://127.0.0.1:${PORT}`);
    autoOpenBrowser();
  });
}

main();
