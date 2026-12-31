#!/usr/bin/env node
// 无界面导出：把 TXT 文字稿按「书稿稿纸」模板排好，用本机 Chrome/Edge 写成 A4 矢量 PDF。
// 用法：node scripts/build-book.mjs <文字稿.txt> --out <字帖.pdf>

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildDoc } from '../public/layout.js';
import { pageSVG } from '../public/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FONT_FILE = path.join(ROOT, 'custom-fonts', 'MaokenYingBiKaiShuJ-Regular.ttf');
const FONT_FAMILY = 'MaokenYingBiKaiShuJ';
const KAI_FONT_FAMILY = 'MogeKaiAux';

function usage() {
  return [
    '用法：node scripts/build-book.mjs <文字稿.txt> [--out <字帖.pdf>] [--html <预览.html>] [--kai-font <楷体.ttf>]',
    '',
    '说明：',
    '  --out   输出 PDF 路径（默认：文字稿同目录下的「<文件名>-书稿字帖.pdf」）',
    '  --html  另外保留一份带内嵌字体的离线预览 HTML',
    '  --kai-font 数字、标点使用的楷体字体文件（默认自动查找系统楷体）',
    '  --help  显示本说明',
    '',
    '需要本机已安装 Chrome 或 Edge；可用环境变量 CHROME_PATH 指定浏览器可执行文件。',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { input: '', out: '', html: '', kaiFont: '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--out' || arg === '-o') opts.out = argv[++i] || '';
    else if (arg === '--html') opts.html = argv[++i] || '';
    else if (arg === '--kai-font') opts.kaiFont = argv[++i] || '';
    else if (!arg.startsWith('-') && !opts.input) opts.input = arg;
    else throw new Error('不认识的参数：' + arg);
  }
  return opts;
}

function findKaiFont(explicit) {
  const candidates = [];
  if (explicit) candidates.push(path.resolve(explicit));
  if (process.env.KAI_FONT_PATH) candidates.push(path.resolve(process.env.KAI_FONT_PATH));
  if (process.platform === 'win32') {
    const win = process.env.WINDIR || 'C:' + path.sep + 'Windows';
    candidates.push(path.join(win, 'Fonts', 'simkai.ttf'));
    candidates.push(path.join(win, 'Fonts', 'simkai.ttc'));
    candidates.push(path.join(win, 'Fonts', 'STKAITI.TTF'));
  } else if (process.platform === 'darwin') {
    candidates.push('/System/Library/Fonts/Supplemental/Kaiti.ttc');
    candidates.push('/Library/Fonts/Kaiti.ttf');
  } else {
    candidates.push('/usr/share/fonts/truetype/arphic/ukai.ttc');
    candidates.push('/usr/share/fonts/truetype/kaiti/KaiTi.ttf');
    candidates.push('/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc');
  }
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || '';
}

function findBrowser() {
  const envPath = process.env.CHROME_PATH || process.env.BROWSER_PATH;
  const candidates = [];
  if (envPath) candidates.push(envPath);
  if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) {
      if (!base) continue;
      candidates.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || '';
}

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function printHtml(doc, title, kaiFontFile) {
  if (!fs.existsSync(FONT_FILE)) throw new Error('缺少内置字体：' + FONT_FILE);
  const fontBase64 = fs.readFileSync(FONT_FILE).toString('base64');
  const kaiBase64 = fs.readFileSync(kaiFontFile).toString('base64');
  const kaiFormat = path.extname(kaiFontFile).toLowerCase() === '.otf' ? 'opentype' : 'truetype';
  const state = {
    template: 'manuscript', fontFamily: FONT_FAMILY, kaiFontFamily: KAI_FONT_FAMILY,
    cols: 24, rows: 24, ratio: 0.88, margin: 15,
    offsetX: 0, offsetY: 0, inkColor: '#373431', gridColor: '#6f6962', frameColor: '#6f6962',
    cellWidth: 0.22, frameWidth: 0.3, showPageNo: true,
  };
  const css = [
    "@font-face{font-family:'" + FONT_FAMILY + "';src:url(data:font/ttf;base64," + fontBase64 + ") format('truetype');font-weight:400;font-style:normal;}",
    "@font-face{font-family:'" + KAI_FONT_FAMILY + "';src:url(data:font/ttf;base64," + kaiBase64 + ") format('" + kaiFormat + "');font-weight:400;font-style:normal;}",
    '@page{size:A4 portrait;margin:0}',
    'html,body{margin:0;padding:0;background:#fff}',
    '.book{display:block}',
    '.page{width:210mm;height:297mm;overflow:hidden;break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always;margin:0;padding:0;background:#fff}',
    '.page:last-child{break-after:auto;page-break-after:auto}',
    '.page svg{display:block;width:210mm;height:297mm}',
    '@media screen{body{background:#d5d1ca}.book{display:flex;gap:22px;padding:22px;width:max-content}.page{box-shadow:0 4px 20px #0003;flex:none}}',
  ].join('\n');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + escapeHtml(title) +
    '</title><style>' + css + '</style></head><body><div class="book">' +
    doc.pages.map((page) => '<div class="page">' + pageSVG(page, state) + '</div>').join('') +
    '</div></body></html>';
}

function waitForFile(file, timeoutMs = 60000) {
  const start = Date.now();
  let lastSize = -1;
  let stable = 0;
  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(file)) {
      const size = fs.statSync(file).size;
      if (size > 0 && size === lastSize) stable += 1;
      else stable = 0;
      lastSize = size;
      if (stable >= 3) return;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
  throw new Error('等待浏览器写出 PDF 超时：' + file);
}

export function buildBookPdf(inputFile, outFile, options = {}) {
  const inputPath = path.resolve(inputFile);
  if (!fs.existsSync(inputPath)) throw new Error('找不到文字稿：' + inputPath);
  const outPath = path.resolve(outFile);
  const browser = findBrowser();
  if (!browser) throw new Error('未找到 Chrome/Edge，请先安装或设置环境变量 CHROME_PATH。');
  const kaiFontFile = findKaiFont(options.kaiFont);
  if (!kaiFontFile) throw new Error('未找到系统楷体字体；请用 --kai-font 指定用于数字和标点的楷体 TTF/TTC 文件。');
  const text = fs.readFileSync(inputPath, 'utf8').replace(/^\uFEFF/, '');
  const state = {
    template: 'manuscript', text, cols: 24, rows: 24, ratio: 0.88, margin: 15,
    offsetX: 0, offsetY: 0, showPageNo: true, inkColor: '#373431', gridColor: '#6f6962',
  };
  const doc = buildDoc(state);
  const title = path.basename(outPath, path.extname(outPath));
  const html = printHtml(doc, title, kaiFontFile);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moge-book-'));
  const htmlFile = options.html ? path.resolve(options.html) : path.join(workDir, 'book.html');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.mkdirSync(path.dirname(htmlFile), { recursive: true });
  fs.writeFileSync(htmlFile, html, 'utf8');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
  const profile = path.join(workDir, 'chrome-profile');
  const args = [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions', '--disable-background-networking',
    '--disable-component-update', '--no-first-run', '--no-default-browser-check', '--disable-lcd-text',
    '--user-data-dir=' + profile, '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=10000', '--print-to-pdf=' + outPath, pathToFileURL(htmlFile).href,
  ];
  const run = spawnSync(browser, args, { windowsHide: true, encoding: 'utf8', timeout: 120000 });
  if (run.error) throw run.error;
  if (run.status !== 0 && !fs.existsSync(outPath)) {
    throw new Error('浏览器导出失败（退出码 ' + run.status + '）：' + String(run.stderr || '').slice(-500));
  }
  waitForFile(outPath);
  if (!options.html) {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (err) { void err; }
  }
  return { doc, outPath, htmlFile, browser, kaiFontFile };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(err.message + '\n\n' + usage() + '\n');
    process.exitCode = 2;
    return;
  }
  if (opts.help || !opts.input) {
    process.stdout.write(usage() + '\n');
    if (!opts.help) process.exitCode = 2;
    return;
  }
  const inputPath = path.resolve(opts.input);
  const stem = path.basename(inputPath, path.extname(inputPath));
  const outPath = path.resolve(opts.out || path.join(path.dirname(inputPath), stem + '-书稿字帖.pdf'));
  process.stdout.write('正在排入 24×24 书稿稿纸…\n');
  const result = buildBookPdf(inputPath, outPath, { html: opts.html, kaiFont: opts.kaiFont });
  const meta = result.doc.meta;
  process.stdout.write('完成：' + (meta.markerCount ? '原稿 ' + meta.markerCount + ' 页 → ' : '自动分页 → ') +
    meta.pageCount + ' 页，' + meta.charCount + ' 字，' + (fs.statSync(outPath).size / 1024 / 1024).toFixed(1) + ' MB\n');
  process.stdout.write('字体：汉字 ' + path.basename(FONT_FILE) + ' · 数字标点 ' + path.basename(result.kaiFontFile) + '\n');
  process.stdout.write('PDF：' + outPath + '\n');
  if (opts.html) process.stdout.write('HTML：' + path.resolve(opts.html) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write('生成失败：' + (err && err.stack ? err.stack : String(err)) + '\n');
    process.exitCode = 1;
  });
}
