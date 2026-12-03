import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { FontIndex } from './lib/fontIndex.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const NL = String.fromCharCode(10);
const argv = process.argv.slice(2);
let port = Number(process.env.PORT || 8787);
let openBrowser = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--port' && argv[i + 1]) port = Number(argv[i + 1]);
  if (argv[i] === '--open') openBrowser = true;
}

let VERSION = '1.1.1';
try {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (meta.version) VERSION = meta.version;
} catch (err) {
  void err;
}
if (argv.includes('--version') || argv.includes('-v')) {
  process.stdout.write('moge-zitie ' + VERSION + NL);
  process.exit(0);
}
if (argv.includes('--help') || argv.includes('-h')) {
  process.stdout.write('墨格字帖 ' + VERSION + NL + NL);
  process.stdout.write('用法：node server.mjs [选项]' + NL);
  process.stdout.write('  --port <端口>   监听端口（默认 8787，被占用则自动顺延）' + NL);
  process.stdout.write('  --open          启动后自动打开浏览器' + NL);
  process.stdout.write('  --version       显示版本' + NL);
  process.stdout.write('  --help          显示帮助' + NL + NL);
  process.stdout.write('数据目录：环境变量 MOGE_DATA_DIR（默认与程序同目录）' + NL);
  process.exit(0);
}

const DATA_DIR = process.env.MOGE_DATA_DIR ? path.resolve(process.env.MOGE_DATA_DIR) : ROOT;
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (err) {
  void err;
}
const index = new FontIndex(ROOT, DATA_DIR);
process.stdout.write('正在扫描本地字体...');
const firstStats = index.scan();
process.stdout.write(' 完成：' + firstStats.total + ' 个字面，其中中文 ' + firstStats.cjk + ' 个（' + firstStats.ms + 'ms）' + String.fromCharCode(10));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function sendJson(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, code, message) {
  sendJson(res, code, { error: message });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let overflow = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        overflow = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (overflow) {
        const err = new Error('请求内容过大');
        err.statusCode = 413;
        reject(err);
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

function hostNameOf(value) {
  const host = String(value || '').toLowerCase();
  if (!host) return '';
  if (host.charAt(0) === '[') {
    const end = host.indexOf(']');
    return end > 0 ? host.slice(0, end + 1) : host;
  }
  const colon = host.indexOf(':');
  return colon >= 0 ? host.slice(0, colon) : host;
}

function isLocalHost(value) {
  const host = hostNameOf(value);
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1';
}

function safeFileName(name) {
  const raw = String(name || 'font.ttf');
  let base = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0);
    if (code < 32) continue;
    if (code === 47 || code === 92 || code === 58 || code === 42 || code === 63 || code === 34 || code === 60 || code === 62 || code === 124) continue;
    base += ch;
  }
  base = base.trim();
  if (!base) base = 'font.ttf';
  if (base.length > 120) base = base.slice(base.length - 120);
  return base;
}

async function route(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = url.pathname;
  const method = req.method || 'GET';

  if (!isLocalHost(req.headers.host)) {
    sendError(res, 403, '禁止访问');
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    let originOk = false;
    try {
      originOk = isLocalHost(new URL(origin).host);
    } catch (err) {
      originOk = false;
    }
    if (!originOk) {
      sendError(res, 403, '禁止跨站访问');
      return;
    }
  }
  if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
    sendError(res, 405, '不支持的请求方法');
    return;
  }

  if (pathname === '/api/fonts' && req.method === 'GET') {
    sendJson(res, 200, index.list());
    return;
  }
  if (pathname === '/api/rescan' && req.method === 'POST') {
    const stats = index.scan();
    sendJson(res, 200, { ok: true, stats });
    return;
  }
  if (pathname === '/api/dirs' && req.method === 'GET') {
    sendJson(res, 200, { dirs: index.config.dirs, defaults: index.allDirs(), stats: index.stats() });
    return;
  }
  if (pathname === '/api/dirs' && req.method === 'POST') {
    let payload = {};
    try {
      payload = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8'));
    } catch (err) {
      sendError(res, 400, '请求格式错误');
      return;
    }
    const result = index.addDir(payload.dir);
    if (!result.ok) {
      sendError(res, 400, result.error);
      return;
    }
    index.scan();
    sendJson(res, 200, { ok: true, dir: result.dir, stats: index.stats() });
    return;
  }
  if (pathname === '/api/dirs' && req.method === 'DELETE') {
    const dir = url.searchParams.get('dir') || '';
    if (!index.config.dirs.includes(dir)) {
      sendError(res, 404, '该目录不在自定义字体目录列表中');
      return;
    }
    index.removeDir(dir);
    index.scan();
    sendJson(res, 200, { ok: true, stats: index.stats() });
    return;
  }
  if (pathname === '/api/upload' && req.method === 'POST') {
    const name = safeFileName(url.searchParams.get('name'));
    const ext = path.extname(name).toLowerCase();
    if (!['.ttf', '.otf', '.ttc', '.otc'].includes(ext)) {
      sendError(res, 400, '只支持 .ttf / .otf / .ttc / .otc 字体文件');
      return;
    }
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > 80 * 1024 * 1024) {
      req.resume();
      sendError(res, 413, '字体文件过大（上限 80MB）');
      return;
    }
    let body;
    try {
      body = await readBody(req, 80 * 1024 * 1024);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { error: err.message || '读取上传内容失败' });
      return;
    }
    if (!body.length) {
      sendError(res, 400, '文件为空');
      return;
    }
    let target = path.join(index.customDir, name);
    if (fs.existsSync(target)) {
      const stem = name.slice(0, name.length - ext.length);
      target = path.join(index.customDir, stem + '-' + Date.now().toString().slice(-6) + ext);
    }
    try {
      fs.writeFileSync(target, body);
    } catch (err) {
      sendError(res, 500, '保存字体失败：' + err.message);
      return;
    }
    const stats = index.scan();
    sendJson(res, 200, { ok: true, file: path.basename(target), stats });
    return;
  }
  if (pathname.startsWith('/api/font/')) {
    let id = '';
    try {
      id = decodeURIComponent(pathname.slice('/api/font/'.length));
    } catch (err) {
      sendError(res, 404, '字体地址无效');
      return;
    }
    const entry = index.find(id);
    if (!entry) {
      sendError(res, 404, '字体不存在');
      return;
    }
    const etag = '"' + entry.id + '-' + String(Math.round(entry.mtime || 0)) + '"';
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.headers['if-none-match'] === etag) {
      res.statusCode = 304;
      res.end();
      return;
    }
    if (entry.collection) {
      const buf = index.faceBuffer(id);
      if (!buf) {
        sendError(res, 500, '字体集合解析失败');
        return;
      }
      const magic = buf.length >= 4 ? buf.toString('latin1', 0, 4) : '';
      res.setHeader('Content-Type', magic === 'OTTO' ? 'font/otf' : 'font/ttf');
      res.setHeader('Content-Length', String(buf.length));
      res.end(buf);
      return;
    }
    res.setHeader('Content-Type', index.contentType(entry));
    res.setHeader('Content-Length', String(entry.size));
    const stream = fs.createReadStream(entry.file);
    stream.on('error', () => {
      if (!res.headersSent) sendError(res, 500, '读取字体失败');
      else res.destroy();
    });
    stream.pipe(res);
    return;
  }

  if (method !== 'GET') {
    sendError(res, 405, '不支持的请求方法');
    return;
  }
  let rel = pathname;
  if (rel === '/') rel = '/index.html';
  let decoded = rel;
  try {
    decoded = decodeURIComponent(rel);
  } catch (err) {
    decoded = rel;
  }
  const full = path.resolve(PUBLIC_DIR, '.' + decoded);
  if (!full.startsWith(PUBLIC_DIR + path.sep)) {
    sendError(res, 403, '禁止访问');
    return;
  }
  let st;
  try {
    st = fs.statSync(full);
  } catch (err) {
    sendError(res, 404, '文件不存在');
    return;
  }
  if (!st.isFile()) {
    sendError(res, 404, '文件不存在');
    return;
  }
  const ext = path.extname(full).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': st.size,
    'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-store' : 'public, max-age=3600',
  });
  fs.createReadStream(full).pipe(res);
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    process.stderr.write('请求处理失败：' + (err && err.stack ? err.stack : String(err)) + String.fromCharCode(10));
    if (!res.headersSent) sendError(res, 500, '服务器内部错误');
    else res.end();
  });
});

function openUrl(url) {
  let cmd = 'xdg-open';
  let cmdArgs = [url];
  if (process.platform === 'darwin') {
    cmd = 'open';
  } else if (process.platform === 'win32') {
    cmd = 'cmd';
    cmdArgs = ['/c', 'start', '', url];
  }
  try {
    const child = spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch (err) {
    void err;
  }
}

function listen(attempt) {
  const onError = (err) => {
    server.removeListener('error', onError);
    if (err.code === 'EADDRINUSE' && attempt < 20) {
      port += 1;
      listen(attempt + 1);
      return;
    }
    process.stderr.write('启动失败：' + err.message + String.fromCharCode(10));
    process.exit(1);
  };
  server.once('error', onError);
  server.listen(port, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + port + '/';
    process.stdout.write(String.fromCharCode(10));
    process.stdout.write('  墨格字帖 · 本地字帖生成器 v' + VERSION + String.fromCharCode(10));
    process.stdout.write('  已启动：' + url + String.fromCharCode(10));
    process.stdout.write('  字体：' + index.entries.length + ' 个字面（中文 ' + index.entries.filter((e) => e.cjk).length + '）' + String.fromCharCode(10));
    process.stdout.write('  数据目录：' + DATA_DIR + String.fromCharCode(10));
    process.stdout.write('  退出：Ctrl+C' + String.fromCharCode(10) + String.fromCharCode(10));
    if (openBrowser) openUrl(url);
  });
}
listen(0);

process.on('SIGINT', () => {
  process.exit(0);
});
