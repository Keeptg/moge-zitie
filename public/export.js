import { PAPER } from './layout.js';
import { drawPage } from './render.js';

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function safeFileName(value) {
  const text = String(value || '字帖').trim() || '字帖';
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

export async function exportPagesPng(pages, state) {
  const count = Math.max(1, pages.length);
  const preferred = 300 / 25.4;
  const maxHeightPx = 30000;
  const perImage = Math.max(1, Math.floor(maxHeightPx / (PAPER.height * preferred)));
  const groups = [];
  for (let i = 0; i < pages.length; i += perImage) groups.push(pages.slice(i, i + perImage));
  const base = safeFileName(state.title);
  const names = [];
  for (let g = 0; g < groups.length; g++) {
    const chunk = groups[g];
    const width = Math.round(PAPER.width * preferred);
    const height = Math.round(PAPER.height * preferred * chunk.length);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建画布');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < chunk.length; i++) {
      ctx.save();
      ctx.translate(0, Math.round(i * PAPER.height * preferred));
      drawPage(ctx, chunk[i], state, preferred);
      ctx.restore();
    }
    const name = groups.length > 1
      ? base + '-' + (g + 1) + '（第' + (g * perImage + 1) + '-' + (g * perImage + chunk.length) + '页）.png'
      : base + '-' + count + '页.png';
    await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('图片编码失败'));
          return;
        }
        downloadBlob(blob, name);
        names.push(name);
        resolve();
      }, 'image/png');
    });
    if (groups.length > 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return names;
}
