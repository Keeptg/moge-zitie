import { buildManuscriptDoc } from './manuscript.js';

export const PAPER = { width: 210, height: 297 };

export const GRIDS = [
  { id: 'hui', label: '回字格', hint: '内外双框，便于定位' },
  { id: 'mi', label: '米字格', hint: '米字线，照顾撇捺角度' },
  { id: 'tian', label: '田字格', hint: '横竖中线，最常用' },
  { id: 'heng', label: '横线', hint: '横线练习纸' },
  { id: 'fang', label: '方格', hint: '空白方格' },
  { id: 'gao', label: '书稿稿纸', hint: '24×24 条格稿纸，行间留白' },
];

export const TRACE_STYLES = [
  { id: 'solid', label: '实心红字' },
  { id: 'hollow', label: '空心描红' },
  { id: 'soft', label: '淡红描摹' },
];

export function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function round2(value) {
  return Math.round(value * 100) / 100;
}

const PUNCT = new Set();
function addPunct(text) {
  for (const ch of text) PUNCT.add(ch);
}
addPunct('，。、；：？！“”‘’（）《》〈〉【】「」『』〔〕［］｛｝…—·～');
addPunct(',.;:?!()[]{}<>~');
addPunct(String.fromCharCode(34) + String.fromCharCode(39));

function isSpace(cp) {
  return cp <= 32 || cp === 0x3000 || cp === 0x00a0;
}

export function parseUnits(text, skipPunct) {
  const units = [];
  const source = String(text || '').split(String.fromCharCode(13)).join('');
  for (const ch of Array.from(source)) {
    if (ch === String.fromCharCode(10)) {
      units.push({ type: 'break' });
      continue;
    }
    const cp = ch.codePointAt(0);
    if (isSpace(cp)) continue;
    if (skipPunct && PUNCT.has(ch)) continue;
    units.push({ type: 'char', ch });
  }
  return units;
}

function titleText(state) {
  return String(state.title || '').trim();
}

function buildHead(state) {
  const margin = clamp(state.margin, 8, 32);
  let cursor = margin + 1;
  let title = null;
  let titleRule = null;
  let name = null;
  const text = titleText(state);
  if (state.showTitle && text) {
    title = { text, x: PAPER.width / 2, y: cursor + 6.5, size: 8 };
    titleRule = { y: cursor + 11.2, half: 27 };
    cursor += 14;
  }
  if (state.showNameLine) {
    const nameSize = 5.2;
    name = {
      y: cursor + 6,
      size: nameSize,
      leftLabel: '姓名',
      rightLabel: '日期',
      leftX: margin,
      rightX: PAPER.width - margin - 38,
      lineLen: 38,
    };
    cursor += 11;
  }
  const contentTop = cursor + 2.6;
  return { margin, contentTop, title, titleRule, name };
}

function makeRow(cols, cells) {
  const row = cells.slice();
  while (row.length < cols) row.push(null);
  return row;
}

function buildRows(state, cols) {
  const units = parseUnits(state.text, state.skipPunct);
  const mode = state.mode;
  const isLine = state.grid === 'heng';
  const perChar = !isLine && state.flow === 'perChar';
  const repeatBase = isLine || mode === 'copy' ? 1 : clamp(state.repeat, 1, 12);
  const repeat = perChar ? Math.min(repeatBase, cols) : repeatBase;
  const traceCount = clamp(state.traceCount, 1, repeat);
  const atomic = !perChar && repeat > 1 && repeat <= cols;
  const rows = [];
  let row = [];

  const cellOf = (ch, indexInGroup) => {
    if (mode === 'trace') return { ch, kind: 'trace' };
    if (mode === 'mixed') {
      return indexInGroup < traceCount ? { ch, kind: 'trace' } : { ch, kind: 'blank' };
    }
    return { ch, kind: 'blank' };
  };

  for (const unit of units) {
    if (unit.type === 'break') {
      if (row.length) {
        rows.push(makeRow(cols, row));
        row = [];
      } else {
        rows.push(makeRow(cols, []));
      }
      continue;
    }
    if (perChar) {
      const cells = [];
      for (let j = 0; j < repeat; j++) cells.push(cellOf(unit.ch, j));
      rows.push(makeRow(cols, cells));
      continue;
    }
    if (atomic && row.length && row.length + repeat > cols) {
      rows.push(makeRow(cols, row));
      row = [];
    }
    for (let j = 0; j < repeat; j++) {
      row.push(cellOf(unit.ch, j));
      if (row.length >= cols) {
        rows.push(makeRow(cols, row));
        row = [];
      }
    }
  }
  if (row.length) rows.push(makeRow(cols, row));
  while (rows.length && rows[rows.length - 1].every((cell) => cell === null)) rows.pop();
  return { rows, chars: units.filter((u) => u.type === 'char').length, repeat };
}

function linePositions(contentTop, contentBottom, spacing) {
  const availH = Math.max(0, contentBottom - contentTop);
  const count = Math.max(1, Math.floor(availH / spacing));
  const usedH = count * spacing;
  const offset = (availH - usedH) / 2;
  const lines = [];
  for (let i = 0; i < count; i++) lines.push(contentTop + offset + spacing * (i + 1));
  return lines;
}

export function buildDoc(state) {
  if (state && state.template === 'manuscript') return buildManuscriptDoc(state);
  const head = buildHead(state);
  const margin = head.margin;
  const availW = PAPER.width - margin * 2;
  const footerH = state.showPageNo ? 8 : 2;
  const contentBottom = PAPER.height - margin - footerH;
  const contentTop = head.contentTop;
  const contentH = Math.max(20, contentBottom - contentTop);
  const ratio = clamp(state.ratio, 0.4, 0.98);
  const isLine = state.grid === 'heng';
  const perCharMode = !isLine && state.flow === 'perChar';
  const requestedRepeat = isLine || state.mode === 'copy' ? 1 : clamp(state.repeat, 1, 12);

  let cols;
  let rows;
  let pageH;
  let geometry;
  let lineSpacing = 0;
  let step = 0;
  let startX = margin;

  if (isLine) {
    lineSpacing = clamp(state.lineSpacing, 6, 30);
    const charSize = lineSpacing * ratio;
    cols = Math.max(1, Math.floor(availW / charSize));
    step = charSize;
    rows = Math.max(1, Math.floor(contentH / lineSpacing));
    pageH = rows * lineSpacing;
    startX = margin + (availW - cols * step) / 2;
    geometry = { type: 'heng', startX, width: cols * step, lineSpacing, step, cols, rows, pageH };
  } else {
    cols = Math.round(clamp(state.cols, 3, 24));
    rows = Math.round(clamp(state.rows, 3, 30));
    const cell = Math.min(availW / cols, contentH / rows);
    const gridW = cell * cols;
    const gridH = cell * rows;
    startX = margin + (availW - gridW) / 2;
    geometry = {
      type: state.grid,
      startX,
      cell,
      gridW,
      gridH,
      cols,
      rows,
      startY: contentTop + (contentH - gridH) / 2,
    };
  }

  const built = buildRows(state, cols);
  const rowsPerPage = rows;
  const pageCount = Math.max(1, Math.ceil(built.rows.length / rowsPerPage));
  const pages = [];
  const showTitle = state.showTitle && titleText(state);

  for (let p = 0; p < pageCount; p++) {
    const pageRows = built.rows.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    const cells = [];
    if (isLine) {
      const lines = linePositions(contentTop, contentBottom, lineSpacing).slice(0, rows);
      geometry.lines = lines;
      for (let r = 0; r < pageRows.length && r < lines.length; r++) {
        const rowCells = pageRows[r];
        for (let c = 0; c < cols; c++) {
          const item = rowCells[c];
          if (!item) continue;
          const size = step;
          const dx = (Number(state.offsetX) || 0) / 100 * size;
          const dy = (Number(state.offsetY) || 0) / 100 * size;
          const x = round2(startX + (c + 0.5) * step + dx);
          const y = round2(lines[r] - size * 0.14 + (lineSpacing - size) * 0.1 + dy);
          if (item.kind === 'blank') {
            cells.push({
              ch: item.ch,
              kind: 'blank',
              ghost: Boolean(state.refShow),
              x,
              y,
              size: round2(size),
              anchor: 'start',
              middle: false,
            });
            continue;
          }
          cells.push({
            ch: item.ch,
            kind: item.kind,
            x,
            y,
            size: round2(size),
            anchor: 'start',
            middle: false,
          });
        }
      }
    } else {
      for (let r = 0; r < pageRows.length; r++) {
        const rowCells = pageRows[r];
        for (let c = 0; c < cols; c++) {
          const item = rowCells[c];
          if (!item) continue;
          const gsize = geometry.cell * ratio;
          const gdx = (Number(state.offsetX) || 0) / 100 * gsize;
          const gdy = (Number(state.offsetY) || 0) / 100 * gsize;
          const cx = round2(geometry.startX + (c + 0.5) * geometry.cell + gdx);
          const cy = round2(geometry.startY + (r + 0.5) * geometry.cell + gdy);
          if (item.kind === 'blank') {
            const refRatio = clamp(state.refSize, 0.15, 0.6);
            const refSize = geometry.cell * refRatio;
            const pad = geometry.cell * 0.12;
            cells.push({
              ch: item.ch,
              kind: 'blank',
              x: cx,
              y: cy,
              size: round2(gsize),
              anchor: 'middle',
              middle: true,
              ref: {
                x: round2(geometry.startX + c * geometry.cell + pad + refSize / 2 + gdx),
                y: round2(geometry.startY + r * geometry.cell + pad + refSize / 2 + gdy),
                size: round2(refSize),
              },
            });
            continue;
          }
          cells.push({
            ch: item.ch,
            kind: item.kind,
            x: cx,
            y: cy,
            size: round2(gsize),
            anchor: 'middle',
            middle: true,
          });
        }
      }
    }

    const titleOnPage = showTitle && (p === 0 || !state.titleFirstOnly);
    pages.push({
      index: p,
      isLine,
      geometry,
      cols,
      rows,
      cells,
      title: titleOnPage ? head.title : null,
      titleRule: titleOnPage ? head.titleRule : null,
      name: state.showNameLine ? head.name : null,
      pageNo: state.showPageNo
        ? { text: String(p + 1), x: PAPER.width / 2, y: PAPER.height - margin - 1, size: 3.6 }
        : null,
    });
  }

  const warnings = [];
  const cellMm = isLine ? step : geometry.cell;
  if (!isLine && geometry.cell < 9) warnings.push('格子只有 ' + round2(geometry.cell) + ' mm，字会很小，建议减少每行字数或每页行数。');
  if (isLine && lineSpacing < 9) warnings.push('行距偏小（' + lineSpacing + ' mm），建议调大。');
  if (pageCount > 24) warnings.push('共 ' + pageCount + ' 页，页数较多，可增大每页格子数。');
  if (perCharMode && requestedRepeat > cols) warnings.push('每字重复格数超过每行格数，已按每行 ' + cols + ' 格排版。');
  if (!built.chars) warnings.push('当前没有可排版的内容，已生成空白练习纸。');

  return {
    pages,
    meta: {
      pageCount,
      cols,
      rows,
      cellsPerPage: cols * rows,
      cellMm: round2(cellMm),
      charCount: built.chars,
      repeat: built.repeat,
      isLine,
      lineSpacing,
      gridId: state.grid,
      gridLabel: (GRIDS.find((g) => g.id === state.grid) || GRIDS[2]).label,
    },
    warnings,
  };
}

export function gridSegments(page) {
  const segs = [];
  const g = page.geometry;
  if (page.isLine) {
    const x1 = round2(g.startX);
    const x2 = round2(g.startX + g.width);
    for (const y of g.lines) {
      segs.push({ x1, y1: round2(y), x2, y2: round2(y), dash: false, kind: 'cell' });
    }
    return segs;
  }
  if (g.type === 'gao' || page.manuscript) {
    // 书稿稿纸：每一行是独立的方格条带，行与行之间留白。
    // 不画跨整页的外框，竖线只存在于各自行的格子高度内。
    const cell = g.cell;
    const pitch = g.pitch || (cell + (g.rowGap || 0));
    for (let r = 0; r < g.rows; r++) {
      const y = round2(g.startY + r * pitch);
      for (let c = 0; c < g.cols; c++) {
        const x = round2(g.startX + c * cell);
        const x2 = round2(x + cell);
        const y2 = round2(y + cell);
        segs.push({ x1: x, y1: y, x2: x2, y2: y, dash: false, kind: 'cell' });
        segs.push({ x1: x2, y1: y, x2: x2, y2: y2, dash: false, kind: 'cell' });
        segs.push({ x1: x, y1: y2, x2: x2, y2: y2, dash: false, kind: 'cell' });
        segs.push({ x1: x, y1: y, x2: x, y2: y2, dash: false, kind: 'cell' });
      }
    }
    return segs;
  }
  const cell = g.cell;
  const cols = g.cols;
  const rows = g.rows;
  const type = g.type;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = g.startX + c * cell;
      const y = g.startY + r * cell;
      segs.push({ x1: x, y1: y, x2: x + cell, y2: y, dash: false, kind: 'cell' });
      segs.push({ x1: x + cell, y1: y, x2: x + cell, y2: y + cell, dash: false, kind: 'cell' });
      segs.push({ x1: x, y1: y + cell, x2: x + cell, y2: y + cell, dash: false, kind: 'cell' });
      segs.push({ x1: x, y1: y, x2: x, y2: y + cell, dash: false, kind: 'cell' });
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      if (type === 'tian' || type === 'mi') {
        segs.push({ x1: cx, y1: y, x2: cx, y2: y + cell, dash: true, kind: 'aux' });
        segs.push({ x1: x, y1: cy, x2: x + cell, y2: cy, dash: true, kind: 'aux' });
      }
      if (type === 'mi') {
        segs.push({ x1: x, y1: y, x2: x + cell, y2: y + cell, dash: true, kind: 'aux' });
        segs.push({ x1: x + cell, y1: y, x2: x, y2: y + cell, dash: true, kind: 'aux' });
      }
      if (type === 'hui') {
        const inset = cell * 0.25;
        const ix = x + inset;
        const iy = y + inset;
        const iw = cell * 0.5;
        segs.push({ x1: ix, y1: iy, x2: ix + iw, y2: iy, dash: false, kind: 'aux' });
        segs.push({ x1: ix + iw, y1: iy, x2: ix + iw, y2: iy + iw, dash: false, kind: 'aux' });
        segs.push({ x1: ix, y1: iy + iw, x2: ix + iw, y2: iy + iw, dash: false, kind: 'aux' });
        segs.push({ x1: ix, y1: iy, x2: ix, y2: iy + iw, dash: false, kind: 'aux' });
      }
    }
  }
  const fx1 = g.startX;
  const fy1 = g.startY;
  const fx2 = g.startX + g.gridW;
  const fy2 = g.startY + g.gridH;
  segs.push({ x1: fx1, y1: fy1, x2: fx2, y2: fy1, dash: false, kind: 'frame' });
  segs.push({ x1: fx2, y1: fy1, x2: fx2, y2: fy2, dash: false, kind: 'frame' });
  segs.push({ x1: fx1, y1: fy2, x2: fx2, y2: fy2, dash: false, kind: 'frame' });
  segs.push({ x1: fx1, y1: fy1, x2: fx1, y2: fy2, dash: false, kind: 'frame' });
  return segs;
}
