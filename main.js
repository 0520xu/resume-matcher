import { app, BrowserWindow, Tray, Menu, nativeImage } from 'electron';
import { existsSync, unlinkSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { fork } from 'child_process';
import http from 'http';

const __dirname = dirname(fileURLToPath(import.meta.url));

let mainWindow = null;
let tray = null;
let serverProcess = null;

const SERVER_URL = 'http://127.0.0.1:3456';
const HEALTH_URL = SERVER_URL + '/api/health';

// ─── 等待后端就绪 ───

function waitForServer(maxMs = 15000) {
  return new Promise((resolve, reject) => {
    const interval = 200;
    let elapsed = 0;

    const poll = () => {
      if (elapsed >= maxMs) return reject(new Error('后端启动超时'));

      const req = http.get(HEALTH_URL, (res) => {
        if (res.statusCode === 200) return resolve();
        res.resume();
        elapsed += interval;
        setTimeout(poll, interval);
      });
      req.on('error', () => {
        elapsed += interval;
        setTimeout(poll, interval);
      });
      req.setTimeout(1000, () => { req.destroy(); elapsed += interval; setTimeout(poll, interval); });
    };
    poll();
  });
}

// ─── 创建主窗口 ───

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
    show: false,
    icon: join(__dirname, 'public', 'icon.png'),
  });

  mainWindow.loadURL(SERVER_URL);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // 最小化到托盘而非退出
  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ─── 系统托盘 ───

function createTray() {
  // 使用 16x16 空白图标，Electron 需要至少一个图标文件
  const iconPath = join(__dirname, 'public', 'tray-icon.png');

  let trayIcon;
  try {
    trayIcon = nativeImage.createFromPath(iconPath);
    if (trayIcon.isEmpty()) {
      // 创建 16x16 绿色圆点作为默认图标
      trayIcon = nativeImage.createEmpty();
    }
  } catch {
    trayIcon = nativeImage.createEmpty();
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('简历岗位批量匹配分析工具');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示主窗口',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.isQuitting = true;
        quitServer();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  // 双击托盘显示窗口
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// ─── 退出清理 ───

function quitServer() {
  if (!serverProcess) {
    app.quit();
    return;
  }

  // 发送 SIGTERM
  serverProcess.kill('SIGTERM');

  // 等待最多 10s
  const timeout = setTimeout(() => {
    try {
      // 清理 .lock
      const lockFile = join(__dirname, 'data', '.lock');
      if (existsSync(lockFile)) unlinkSync(lockFile);
    } catch { /* ignore */ }
    // 强制 kill
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill('SIGKILL');
    }
    app.quit();
  }, 10000);

  serverProcess.on('exit', () => {
    clearTimeout(timeout);
    app.quit();
  });
}

// ─── 启动 ───

app.whenReady().then(async () => {
  // 1. 防多开
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  // 第二个实例尝试启动时聚焦已有窗口
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // 2. fork 后端
  const serverPath = join(process.resourcesPath, 'app.asar.unpacked', 'server.js');
  serverProcess = fork(serverPath, [], {
    stdio: ['pipe', 'inherit', 'inherit', 'ipc'],
  });

  // 3. 等待后端就绪
  try {
    await waitForServer();
  } catch (err) {
    console.error('[main] 后端启动失败:', err.message);
    app.quit();
    return;
  }

  // 4. 创建窗口
  createWindow();

  // 5. 系统托盘
  createTray();

  // 窗口全部关闭时不退出（后台继续运行）
  app.on('window-all-closed', () => {
    // 不退出，最小化到托盘
  });

  app.on('before-quit', () => {
    app.isQuitting = true;
  });

  // 进程退出时清理
  process.on('exit', () => {
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill();
    }
  });
});
