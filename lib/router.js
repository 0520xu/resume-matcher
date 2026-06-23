import * as auth from './auth.js';
import * as cfg from '../handlers/config.js';
import * as resumes from '../handlers/resumes.js';
import * as jobs from '../handlers/jobs.js';
import * as queue from '../handlers/queue.js';
import * as results from '../handlers/results.js';
import * as sys from '../handlers/system.js';
import * as exp from '../handlers/export.js';
import * as monitor from '../handlers/monitor.js';
import * as enterprise from '../handlers/enterprise.js';

// ═══════════════════════════════════════════
// 白名单（7.2 节 —— 始终跳过鉴权）
// ═══════════════════════════════════════════

const WHITELIST = new Set([
  'GET /api/status',
  'GET /api/config/api-key/status',
  'GET /api/config/providers',
  'GET /api/config/provider/current',
  'GET /api/health',
  'GET /',
  'GET /api/queue/events',
  'POST /api/resumes/upload',
  'POST /api/jobs/upload',
]);

// 首次引导白名单：仅在未设密码时跳过鉴权
const INIT_WHITELIST = new Set([
  'POST /api/config/api-key',
  'POST /api/config/access-password',
]);

// ═══════════════════════════════════════════
// 路由表
// ═══════════════════════════════════════════

const ROUTES = [];

function route(method, path, handler) {
  const parts = path.split('/').filter(Boolean);
  ROUTES.push({ method, parts, handler });
}

// ── 7.2 / 7.8 系统状态 ──
route('GET', '/api/status',        (_p, _b, _q) => sys.status());
route('GET', '/api/health',        (_p, _b, _q) => ({ status: 'ok' }));
route('GET', '/',                  (_p, _b, _q) => ({ status: 'ok', message: 'Resume Matcher API' }));
route('GET', '/api/queue/events',  (_p, _b, _q) => null);  // SSE – server.js 接管
route('POST', '/api/shutdown',     ()            => sys.shutdown());

// ── 7.3 配置 ──
route('GET',   '/api/config',                      ()                => cfg.list());
route('GET',   '/api/config/providers',             ()                => cfg.listProviders());
route('GET',   '/api/config/provider/current',      ()                => cfg.currentProvider());
route('GET',   '/api/config/usage-limit',           ()                => cfg.getUsageLimit());
route('GET',   '/api/config/balance',               ()                => cfg.getBalanceConfig());
route('GET',   '/api/config/pricing',               ()                => cfg.getPricing());
route('GET',   '/api/config/api-key/status',        (_p, _b, _q)      => cfg.apiKeyStatus());
route('GET',   '/api/config/:key',                  (p)               => cfg.get(p.key));
route('PUT',   '/api/config/:key',                  (p, b)            => cfg.update(p.key, b));
route('POST',  '/api/config/api-key',               (_p, b)           => cfg.setApiKey(b));
route('POST',  '/api/config/access-password',       (_p, b)           => cfg.setAccessPassword(b));
route('POST',  '/api/config/provider/select',       (_p, b)           => cfg.selectProvider(b));
route('POST',  '/api/config/provider/custom',       (_p, b)           => cfg.setCustomProvider(b));
route('POST',  '/api/config/usage-limit',           (_p, b)           => cfg.setUsageLimit(b));
route('POST',  '/api/config/balance',               (_p, b)           => cfg.setBalanceConfig(b));
route('POST',  '/api/config/initialization',        ()                => cfg.resetConfig());
route('POST',  '/api/config/pricing',               (_p, b)           => cfg.setPricing(b));

// ── 7.4 简历 ──
route('POST',   '/api/resumes',                     (_p, b)          => resumes.create(b));
route('POST',   '/api/resumes/parse',               (_p, b)          => resumes.createAndParse(b));
route('GET',    '/api/resumes',                     (_p, _b, q)      => resumes.list(q));
route('GET',    '/api/resumes/:id',                 (p)              => resumes.get(p.id));
route('PUT',    '/api/resumes/:id',                 (p, b)           => resumes.update(p.id, b));
route('DELETE', '/api/resumes/:id',                 (p)              => resumes.remove(p.id));
route('POST',   '/api/resumes/:id/parse',           (p)              => resumes.submitParse(p.id));
route('POST',   '/api/resumes/batch-parse',         (_p, b)          => resumes.batchParse(b));
route('POST',   '/api/resumes/batch-delete',        (_p, b)          => resumes.batchRemove(b));
route('POST',   '/api/resumes/upload',              (_p, b)          => resumes.upload(b));
route('POST',   '/api/resumes/:id/optimize',        (p, b)           => resumes.optimize(p.id, b));

// ── 7.5 岗位 ──
route('POST',   '/api/jobs',                        (_p, b)          => jobs.create(b));
route('POST',   '/api/jobs/batch',                  (_p, b)          => jobs.batchCreate(b));
route('GET',    '/api/jobs',                        (_p, _b, q)      => jobs.list(q));
route('GET',    '/api/jobs/:id',                    (p)              => jobs.get(p.id));
route('PUT',    '/api/jobs/:id',                    (p, b)           => jobs.update(p.id, b));
route('DELETE', '/api/jobs/:id',                    (p)              => jobs.remove(p.id));
route('POST',   '/api/jobs/upload',                 (_p, b)          => jobs.upload(b));
route('POST',   '/api/jobs/batch-delete',           (_p, b)          => jobs.batchRemove(b));
route('POST',   '/api/jobs/batch-analyze-company',  (_p, b)          => jobs.batchAnalyzeCompany(b));
route('POST',   '/api/jobs/:id/analyze-company',    (p)              => jobs.analyzeCompany(p));
route('POST',   '/api/jobs/resync-companies',       ()               => jobs.resyncCompanies());
route('PUT',    '/api/jobs/:id/status',             (p, b)           => jobs.updateStatus(p.id, b));

// ── 7.6 队列 ──
route('POST',   '/api/queue/add',                   (_p, b)          => queue.add(b));
route('POST',   '/api/queue/add-batch',             (_p, b)          => queue.addBatch(b));
route('GET',    '/api/queue/status',                ()               => queue.getStatus());
route('POST',   '/api/queue/start',                 ()               => queue.start());
route('POST',   '/api/queue/pause',                 ()               => queue.pause());
route('POST',   '/api/queue/resume',                ()               => queue.resume());
route('POST',   '/api/queue/unfreeze',              ()               => queue.unfreeze());
route('POST',   '/api/queue/cancel/:taskId',        (p, b)           => queue.cancel(b, p));
route('POST',   '/api/queue/retry/:taskId',         (p)              => queue.retry(p));
route('DELETE', '/api/queue/pending',               ()               => queue.clearPending());
route('POST',   '/api/queue/resync-counters',       ()               => queue.resyncCounters());

// ── 7.7 匹配结果 ──
route('GET',    '/api/results',                          (_p, _b, q)      => results.list(q));
route('GET',    '/api/results/:id',                      (p)              => results.get(p.id));
route('DELETE', '/api/results/:id',                      (p)              => results.remove(p.id));
route('POST',   '/api/results/match-report/:resumeId',   (p, b)           => results.generateReport(p.resumeId, b));

// ── 7.9 导出 ──
route('GET',   '/api/export/csv',                           (_p, _b, q)      => exp.csv(q));
route('GET',   '/api/export/json',                          (_p, _b, q)      => exp.json(q));
route('GET',   '/api/export/report',                        (_p, _b, q)      => exp.report(q));
route('GET',   '/api/export/resume-optimization/:id',       (p, _b, q)       => exp.resumeOptimization(p, _b, q));
route('GET',   '/api/export/match-analysis/:resumeId',      (p, _b, q)       => exp.matchAnalysis(p, _b, q));

// ── 7.10 监控 ──
route('GET',   '/api/monitor/task-stats',           ()               => monitor.taskStats());
route('GET',   '/api/monitor/db-stats',             ()               => monitor.dbStats());
route('GET',   '/api/monitor/usage-stats',          ()               => monitor.usageStats());
route('GET',   '/api/monitor/balance',              ()               => monitor.balance());

// ── 7.12 企业搜索 ──
route('GET',   '/api/enterprise/config',            ()               => enterprise.getConfig());
route('POST',  '/api/enterprise/config',            (_p, b)          => enterprise.setConfig(b));
route('POST',  '/api/enterprise/test',              ()               => enterprise.testSearchConfig());


// ═══════════════════════════════════════════
// 路由匹配
// ═══════════════════════════════════════════

function matchRoute(method, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  for (const entry of ROUTES) {
    if (entry.method !== method) continue;
    if (entry.parts.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < entry.parts.length; i++) {
      if (entry.parts[i].startsWith(':')) {
        params[entry.parts[i].slice(1)] = decodeURIComponent(parts[i]);
      } else if (entry.parts[i] !== parts[i]) {
        ok = false; break;
      }
    }
    if (ok) return { handler: entry.handler, params };
  }
  return null;
}


// ═══════════════════════════════════════════
// CORS
// ═══════════════════════════════════════════

function originAllowed(origin) {
  if (!origin) return false;
  try { const u = new URL(origin); return u.hostname === 'localhost' || u.hostname === '127.0.0.1'; }
  catch { return false; }
}


// ═══════════════════════════════════════════
// 错误码 → HTTP 状态（文档 13 章）
// ═══════════════════════════════════════════

const ERR_HTTP = {
  ERR_01: 400, ERR_02: 400, ERR_03: 404, ERR_04: 409, ERR_05: 409, ERR_06: 409,
  ERR_10: 403, ERR_11: 401, ERR_12: 504, ERR_13: 429, ERR_14: 402,
  ERR_15: 502, ERR_20: 401, ERR_21: 403, ERR_22: 429,
  ERR_30: 409, ERR_31: 409, ERR_32: 409, ERR_35: 500, ERR_36: 409,
  ERR_37: 507, ERR_38: 409, ERR_39: 409,
  ERR_40: 400, ERR_41: 503, ERR_42: 409, ERR_43: 409, ERR_44: 502,
  ERR_50: 400, ERR_51: 400, ERR_52: 413,
};

function statusFromError(err) {
  return err.httpStatus || ERR_HTTP[err.code] || 500;
}


// ═══════════════════════════════════════════
// 请求体解析（JSON only）
// ═══════════════════════════════════════════

function readBody(req) {
  return new Promise((resolve) => {
    if (req.method === 'GET' || req.method === 'DELETE') return resolve(null);
    const ch = [];
    req.on('data', c => ch.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(ch).toString('utf8');
      if (!raw) return resolve(null);
      try { resolve(JSON.parse(raw)); } catch { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}


// ═══════════════════════════════════════════
// 响应写入
// ═══════════════════════════════════════════

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}


// ═══════════════════════════════════════════
// 入口
// ═══════════════════════════════════════════

export async function handleRequest(req, res) {
  // 1. CORS 头
  const origin = req.headers['origin'];
  if (origin) {
    if (originAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
    } else {
      return json(res, 403, { success: false, error: { code: 'ERR_21', message: '跨域来源不被允许' } });
    }
  }

  // 2. OPTIONS
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  // 3. URL & pathname
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  // 4. public/ 静态资源 —— server.js 接管
  if (pathname.startsWith('/public/') || pathname === '/public') {
    return json(res, 404, { success: false, error: { code: 'ERR_03', message: '静态文件未找到' } });
  }

  // 5. 路由匹配
  const match = matchRoute(req.method, pathname);
  if (!match) {
    return json(res, 404, { success: false, error: { code: 'ERR_03', message: '接口不存在' } });
  }

  // 6. 鉴权（已取消密码登录，所有接口放行）
  // 保留空鉴权块便于日后恢复
  /*
  const routeKey = `${req.method} ${pathname}`;
  const isWhitelisted = WHITELIST.has(routeKey);
  const isInitRoute = INIT_WHITELIST.has(routeKey);

  if (!isWhitelisted) {
    // 首次引导路由：仅当未设密码时跳过鉴权
    if (isInitRoute && !auth.status().hasPassword) {
      // 跳过鉴权
    } else {
      const ah = req.headers['authorization'] || '';
      const password = ah.startsWith('Bearer ') ? ah.slice(7).trim() : '';
      if (!auth.verify(password)) {
        return json(res, 401, { success: false, error: { code: 'ERR_20', message: '鉴权失败，密码错误或未提供' } });
      }
    }
  }
  */

  // 7. Body + query
  let body;
  try { body = await readBody(req); } catch { body = null; }
  const qs = Object.fromEntries(url.searchParams.entries());

  // 8. 派发
  try {
    const data = await match.handler(match.params, body, qs);
    json(res, 200, { success: true, data: data ?? null });
  } catch (err) {
    const st = statusFromError(err);
    json(res, st, {
      success: false,
      error: { code: err.code || 'ERR_44', message: err.message || '服务器内部错误' },
    });
  }
}
