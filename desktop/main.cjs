const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');

const APP_ROOT = path.resolve(__dirname, '..');
const SERVER_ENTRY = path.join(APP_ROOT, 'server.mjs');
const DATA_DIR = process.env.MOGE_DATA_DIR || path.join(os.homedir(), '.local', 'share', 'moge-zitie');
const SMOKE = process.env.MOGE_SMOKE === '1';

let mainWindow = null;
let serverChild = null;
let serverUrl = '';
let quitting = false;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('本地服务启动超时'));
        return;
      }
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode === 200) resolve();
        else setTimeout(tick, 200);
      });
      req.on('error', () => setTimeout(tick, 200));
      req.setTimeout(1500, () => req.destroy());
    };
    tick();
  });
}

async function startServer() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const port = await freePort();
  serverUrl = 'http://127.0.0.1:' + port + '/';
  serverChild = spawn(process.execPath, [SERVER_ENTRY, '--port', String(port)], {
    env: Object.assign({}, process.env, {
      ELECTRON_RUN_AS_NODE: '1',
      MOGE_DATA_DIR: DATA_DIR,
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverChild.stdout.on('data', (chunk) => {
    process.stdout.write('[server] ' + String(chunk));
  });
  serverChild.stderr.on('data', (chunk) => {
    process.stderr.write('[server:err] ' + String(chunk));
  });
  serverChild.on('exit', (code) => {
    if (quitting) return;
    dialog.showErrorBox('墨格字帖', '本地服务异常退出（代码 ' + code + '），请重新启动应用。');
    app.quit();
  });
  await waitForServer(serverUrl, 20000);
}

function safeFileName(name) {
  const text = String(name || '字帖').trim() || '字帖';
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code < 32) continue;
    if (code === 47 || code === 92 || code === 58 || code === 42 || code === 63 || code === 34 || code === 60 || code === 62 || code === 124) {
      out += '_';
      continue;
    }
    out += ch;
  }
  return out || '字帖';
}

async function exportPdf(owner, suggestedName) {
  if (!owner) return { ok: false, error: '窗口不存在' };
  try {
    const buffer = await owner.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      preferCSSPageSize: true,
      margins: { marginType: 'none' },
    });
    const result = await dialog.showSaveDialog(owner, {
      title: '导出 PDF 字帖',
      defaultPath: path.join(app.getPath('documents'), safeFileName(suggestedName) + '.pdf'),
      filters: [{ name: 'PDF 文件', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(result.filePath, buffer);
    return { ok: true, path: result.filePath };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        {
          label: '打印…',
          accelerator: 'CmdOrCtrl+P',
          click: () => { if (mainWindow) mainWindow.webContents.print({ printBackground: true }); },
        },
        {
          label: '导出 PDF…',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => {
            if (mainWindow) exportPdf(mainWindow, '字帖').then((res) => {
              if (res && res.ok) console.log('PDF saved: ' + res.path);
            });
          },
        },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新载入' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    title: '墨格字帖',
    backgroundColor: '#f1eee8',
    autoHideMenuBar: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.indexOf('http://127.0.0.1:') !== 0 && url.indexOf('http://localhost:') !== 0) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.indexOf(serverUrl) !== 0) event.preventDefault();
  });
  if (SMOKE) {
    mainWindow.webContents.once('did-finish-load', async () => {
      console.log('SMOKE_OK ' + serverUrl);
      if (process.env.MOGE_SMOKE_PDF === '1') {
        try {
          for (let i = 0; i < 30; i++) {
            const ready = await mainWindow.webContents.executeJavaScript(
              "document.querySelectorAll('.page').length > 0"
            );
            if (ready) break;
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
          await new Promise((resolve) => setTimeout(resolve, 400));
          if (process.env.MOGE_SMOKE_SHOT === '1') {
            const image = await mainWindow.webContents.capturePage();
            fs.writeFileSync('/tmp/moge-window.png', image.toPNG());
            console.log('SMOKE_SHOT_OK');
          }
          const buffer = await mainWindow.webContents.printToPDF({
            printBackground: true,
            pageSize: 'A4',
            preferCSSPageSize: true,
            margins: { marginType: 'none' },
          });
          fs.writeFileSync('/tmp/moge-smoke.pdf', buffer);
          console.log('SMOKE_PDF_OK ' + buffer.length);
        } catch (err) {
          console.log('SMOKE_PDF_FAIL ' + (err && err.message ? err.message : String(err)));
        }
      }
      setTimeout(() => app.quit(), 500);
    });
  } else {
    mainWindow.once('ready-to-show', () => mainWindow.show());
  }
  await mainWindow.loadURL(serverUrl);
  return mainWindow;
}

ipcMain.handle('export-pdf', (event, suggestedName) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  return exportPdf(owner, suggestedName);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      await startServer();
      buildMenu();
      await createWindow();
    } catch (err) {
      dialog.showErrorBox('墨格字帖启动失败', (err && err.message) ? err.message : String(err));
      app.quit();
    }
  });

  app.on('before-quit', () => {
    quitting = true;
    if (serverChild) {
      try { serverChild.kill(); } catch (err) {}
    }
  });

  app.on('window-all-closed', () => app.quit());
}
