// 书稿稿纸排版：24×24 条格、按原稿页码分页、标题居中、段落缩进。
// 这个模块不依赖 DOM，浏览器界面、Node 导出脚本和测试共用同一套结果。

const PAPER = { width: 210, height: 297 };
const BLANK = '\u3000';
const PAGE_MARK = /【第\s*(\d+)\s*页】/g;
const ORDINAL_PREFIX = /^\d+\.(?!\d)/;
const HAN = /\p{Script=Han}/u;
const INDENT_BONUS = 4;
const NO_LINE_START = new Set(Array.from('，。、；：？！）》】〕］｝」』〉”’…—·～%,.;:?!)]}>~-'));
const NO_LINE_END = new Set(Array.from('（《【〔［｛「『〈“‘([{<'));

function round2(value) {
  return Math.round(value * 100) / 100;
}

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function normalizeText(text) {
  return String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function cleanLine(line) {
  return String(line || '').replace(/\t/g, ' ').replace(/ {2,}/g, ' ').trim();
}

function cleanLines(lines) {
  return lines.map(cleanLine).filter(Boolean);
}

/**
 * 识别手稿文字稿的分页标记。标记之前的整理说明不算正文。
 * 没有标记时，把全文作为一篇普通文字交给后续自动分页。
 */
export function parseManuscript(text) {
  const source = normalizeText(text);
  const marks = [];
  PAGE_MARK.lastIndex = 0;
  let match;
  while ((match = PAGE_MARK.exec(source))) {
    marks.push({ index: match.index, end: PAGE_MARK.lastIndex, number: Number(match[1]), label: match[1] });
  }
  if (!marks.length) {
    const lines = cleanLines(source.split('\n'));
    return {
      hasMarkers: false,
      prefix: '',
      pages: [{ number: null, label: '', lines }],
    };
  }
  const pages = marks.map((mark, i) => {
    const next = i + 1 < marks.length ? marks[i + 1].index : source.length;
    const lines = cleanLines(source.slice(mark.end, next).split('\n'));
    return { number: mark.number, label: mark.label, lines };
  });
  return {
    hasMarkers: true,
    prefix: source.slice(0, marks[0].index).trim(),
    pages,
  };
}

function isCenteredHeading(text) {
  return /^第[〇零一二三四五六七八九十百千两\d]+[篇章节]/.test(text);
}

function keepWeight(text) {
  if (isCenteredHeading(text)) return 100000;
  if (/^[〇零一二三四五六七八九十百千两]+、/.test(text)) return 40;
  if (/^（[〇零一二三四五六七八九十百千两]+）/.test(text)) return 30;
  const enumerated = /^(?:[（(]\d+[）)]|[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]|(?:\d+|[A-Za-z])[.．、])/.test(text);
  // 带句读的编号条目可以互相接排；不带句读的短行是小标题，保持独占一行。
  if (enumerated && /[；。！？;!?][”’」』）)]*$/.test(text)) return 1;
  if (enumerated) return 15;
  return 5;
}

function breakReward(previous, block) {
  if (!previous) return 0;
  let reward = block.weight;
  // 尽量不把正文或条目粘到大、小标题的后面；实在排不下时才付出这个代价。
  if (previous.weight > 5) reward += 20;
  if (block.weight > 5) reward += 20;
  return reward;
}

/**
 * 一个字/标点占一个格，只有行首的「1.」「2.」这类数字序号合占一格。
 * 汉字走主字体（随附硬笔楷书），数字、字母与标点都走辅助楷体。
 */
function tokenizeLine(text) {
  const chars = Array.from(text);
  const tokens = [];
  let index = 0;
  const ordinal = ORDINAL_PREFIX.exec(text);
  if (ordinal) {
    tokens.push({ ch: ordinal[0], font: 'kai' });
    index = Array.from(ordinal[0]).length;
  }
  for (; index < chars.length; index++) {
    const ch = chars[index];
    if (ch === ' ' || ch === '\u3000' || ch === '\t') {
      tokens.push({ ch: BLANK, font: 'main', blank: true });
    } else {
      tokens.push({ ch, font: HAN.test(ch) ? 'main' : 'kai' });
    }
  }
  return tokens;
}

function makeBlock(text, index, cols) {
  const tokens = tokenizeLine(text);
  const isTitle = isCenteredHeading(text);
  const width = tokens.length;
  return {
    text,
    tokens,
    width,
    index,
    isTitle,
    indent: isTitle || index === 0 ? 0 : 2,
    weight: keepWeight(text),
    titlePad: isTitle ? Math.max(0, Math.floor((cols - width) / 2)) : 0,
  };
}

function addRowTransition(map, key, previous, newUsed, newCol, value) {
  const old = map.get(key);
  if (!old || value.score > old.score) {
    map.set(key, { ...value, used: newUsed, col: newCol, prevKey: previous });
  }
}

/**
 * 句读禁则：标点虽然各占一格，但不让句读孤零零落在下一行开头，
 * 也不把左括号/左引号留在行尾。必要时把末格汉字一起带到下一行。
 */
function fixLineBreaks(inputRows, cols) {
  const rows = inputRows.map((row) => row.slice());
  const takeFromBefore = (rowIndex, count) => {
    const moved = [];
    let r = rowIndex - 1;
    while (moved.length < count && r >= 0) {
      for (let c = cols - 1; c >= 0 && moved.length < count; c--) {
        if (rows[r][c] !== BLANK) {
          moved.unshift(rows[r][c]);
          rows[r][c] = BLANK;
        }
      }
      r -= 1;
    }
    return moved;
  };
  const prepend = (rowIndex, tokens) => {
    let carry = tokens.slice();
    let r = rowIndex;
    while (carry.length) {
      if (r >= rows.length) rows.push(new Array(cols).fill(BLANK));
      const combined = carry.concat(rows[r]);
      for (let c = 0; c < cols; c++) rows[r][c] = combined[c] === undefined ? BLANK : combined[c];
      carry = combined.slice(cols).filter((cell) => cell !== BLANK);
      r += 1;
    }
  };

  for (let pass = 0; pass < inputRows.length + 4; pass++) {
    let changed = false;
    // 行首是句读/右括号：从上一行末尾带一个汉字下来陪它。
    for (let r = 1; r < rows.length; r++) {
      let count = 0;
      while (count < cols && rows[r][count] !== BLANK &&
        Array.from(rows[r][count]).every((ch) => NO_LINE_START.has(ch))) count += 1;
      if (!count) continue;
      const moved = takeFromBefore(r, count);
      if (moved.length) {
        prepend(r, moved);
        changed = true;
      }
    }
    // 行尾是左括号/左引号：把它挪到下一行开头，和后面的字待在一起。
    for (let r = 0; r < rows.length; r++) {
      let c = cols - 1;
      while (c >= 0 && rows[r][c] === BLANK) c -= 1;
      const tail = [];
      while (c >= 0 && rows[r][c] !== BLANK && NO_LINE_END.has(rows[r][c])) {
        tail.unshift(rows[r][c]);
        rows[r][c] = BLANK;
        c -= 1;
      }
      if (tail.length) {
        prepend(r + 1, tail);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return rows;
}

function glyphsFromRows(rows) {
  const glyphs = [];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const ch = rows[r][c];
      if (ch === BLANK || !ch) continue;
      glyphs.push({ ch, row: r, col: c, role: 'base', font: HAN.test(Array.from(ch)[0]) ? 'main' : 'kai' });
    }
  }
  return glyphs;
}

function placeBlocks(blocks, cols, choices) {
  const rows = [];
  let row = -1;
  let cursor = cols;
  const ensureRow = (r) => {
    while (rows.length <= r) rows.push(new Array(cols).fill(BLANK));
  };
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const choice = choices[i];
    if (choice === 'new' || choice === 'flush' || choice === 'indent1') {
      row += 1;
      ensureRow(row);
      cursor = block.isTitle ? block.titlePad : choice === 'flush' ? 0 : choice === 'indent1' ? 1 : block.indent;
    } else if (choice !== 'flow' && row >= 0) {
      // inline：紧接上一块的末格，保持 cursor 不变。
    } else if (row < 0) {
      row = 0;
      ensureRow(row);
      cursor = 0;
    }
    for (const token of block.tokens) {
      if (cursor >= cols) {
        row += 1;
        cursor = 0;
      }
      ensureRow(row);
      if (!token.blank) {
        rows[row][cursor] = token.ch;
      }
      cursor += 1;
    }
  }
  const fixedRows = fixLineBreaks(rows, cols);
  return { rows: fixedRows, glyphs: glyphsFromRows(fixedRows) };
}

function flowFallback(blocks, cols) {
  return placeBlocks(blocks, cols, blocks.map(() => 'flow'));
}

/**
 * 排一页文字。先尽量保留每个原稿逻辑段的另起一行和两格缩进；
 * 超过页容量时，动态规划按代价先用掉段首缩进，再择优接排短条目，优先保住标题独占一行。
 */
export function layoutManuscriptPage(inputLines, options = {}) {
  const cols = Math.max(4, Math.min(40, Math.round(Number(options.cols) || 24)));
  const rowsLimit = Math.max(1, Math.min(200, Math.round(Number(options.rows) || 24)));
  const targetRows = options._targetRows || rowsLimit;
  const lines = cleanLines(Array.isArray(inputLines) ? inputLines : String(inputLines || '').split('\n'));
  if (!lines.length) return { rows: [], glyphs: [], usedRows: 0, fits: true, joins: [], flushes: [] };

  const blocks = lines.map((line, i) => makeBlock(line, i, cols));
  let layer = new Map();
  layer.set('0:0', { score: 0, used: 0, col: 0, prevKey: null, choice: 'new' });
  const trail = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const previous = i > 0 ? blocks[i - 1] : null;
    const next = new Map();
    for (const [key, state] of layer) {
      // 另起一行：标题居中；普通段落从第一行开始顶格，其余缩进两格。
      const start = block.isTitle ? block.titlePad : block.indent;
      const span = start + block.width;
      const addedRows = Math.max(1, Math.ceil(span / cols));
      const newUsed = state.used + addedRows;
      if (newUsed <= rowsLimit) {
        const newCol = span % cols === 0 ? cols : span % cols;
        addRowTransition(next, `${newUsed}:${newCol}`, key, newUsed, newCol, {
          score: state.score + breakReward(previous, block) + (block.indent ? INDENT_BONUS : 0),
          choice: 'new',
        });
      }
      // 页格不够时先让出段首缩进（仍另起一行），代价比把正文粘到标题后低。
      if (block.indent && !block.isTitle) {
        const flushUsed = state.used + Math.max(1, Math.ceil(block.width / cols));
        if (flushUsed <= rowsLimit) {
          const flushCol = block.width % cols === 0 ? cols : block.width % cols;
          addRowTransition(next, `${flushUsed}:${flushCol}`, key, flushUsed, flushCol, {
            score: state.score + breakReward(previous, block),
            choice: 'flush',
          });
        }
        const oneUsed = state.used + Math.max(1, Math.ceil((block.width + 1) / cols));
        if (oneUsed <= rowsLimit) {
          const oneCol = (block.width + 1) % cols === 0 ? cols : (block.width + 1) % cols;
          addRowTransition(next, `${oneUsed}:${oneCol}`, key, oneUsed, oneCol, {
            score: state.score + breakReward(previous, block) + 2,
            choice: 'indent1',
          });
        }
      }
      // 接排：居中大标题不接排；其他块仅在排不下时按代价由低到高接排。
      if (previous && !previous.isTitle && !block.isTitle && state.col > 0 && state.col < cols) {
        const total = state.col + block.width;
        const added = Math.floor((total - 1) / cols);
        const inlineUsed = state.used + added;
        if (inlineUsed <= rowsLimit) {
          const inlineCol = total - added * cols;
          addRowTransition(next, `${inlineUsed}:${inlineCol}`, key, inlineUsed, inlineCol, {
            score: state.score,
            choice: 'inline',
          });
        }
      }
    }
    trail.push(next);
    layer = next;
  }

  let bestKey = '';
  let best = null;
  for (const [key, state] of layer) {
    if (!best || state.score > best.score || (state.score === best.score && state.used < best.used)) {
      best = state;
      bestKey = key;
    }
  }

  if (!best) {
    // 字实在太多，退回到只按格折行；调用方会把超出的行续到下一页。
    const fallback = flowFallback(blocks, cols);
    return {
      rows: fallback.rows,
      glyphs: fallback.glyphs,
      usedRows: fallback.rows.length,
      fits: fallback.rows.length <= targetRows,
      joins: blocks.slice(1).map((block) => block.index),
      flushes: [],
    };
  }

  const choices = new Array(blocks.length).fill('new');
  let cursorKey = bestKey;
  for (let i = blocks.length - 1; i >= 1; i--) {
    const node = trail[i].get(cursorKey);
    choices[i] = node.choice;
    cursorKey = node.prevKey;
  }
  const laidOut = placeBlocks(blocks, cols, choices);
  if (laidOut.rows.length > targetRows && rowsLimit > 1) {
    // 禁则处理可能让某些行把末字带到下一行；少用一行重新分配断行，给句读留出余地。
    const nextLimit = Math.max(1, rowsLimit - (laidOut.rows.length - targetRows));
    if (nextLimit < rowsLimit) {
      return layoutManuscriptPage(inputLines, { ...options, rows: nextLimit, _targetRows: targetRows });
    }
  }
  return {
    rows: laidOut.rows,
    glyphs: laidOut.glyphs,
    usedRows: laidOut.rows.length,
    fits: laidOut.rows.length <= targetRows,
    joins: choices.map((choice, i) => (choice === 'inline' ? i : -1)).filter((i) => i >= 0),
    flushes: choices.map((choice, i) => (choice === 'flush' ? i : -1)).filter((i) => i >= 0),
  };
}

function geometryFor(state, cols, rows) {
  const margin = clamp(state.margin, 8, 28);
  const gapRatio = 0.43;
  const top = Math.max(8, margin - 3);
  const availW = PAPER.width - margin * 2;
  const availH = PAPER.height - top - 12;
  const rawCell = Math.min(availW / cols, availH / (rows + (rows - 1) * gapRatio));
  const cell = Math.floor(rawCell * 100 + 1e-7) / 100;
  const rowGap = round2(cell * gapRatio);
  const pitch = round2(cell + rowGap);
  const gridW = round2(cols * cell);
  const gridH = round2(rows * cell + (rows - 1) * rowGap);
  const startX = round2((PAPER.width - gridW) / 2);
  return {
    type: 'gao',
    startX,
    startY: round2(top),
    cell,
    rowGap,
    pitch,
    cols,
    rows,
    gridW,
    gridH,
  };
}

function cellsFor(glyphs, geometry, state) {
  const cells = [];
  const ratio = clamp(state.ratio, 0.5, 0.98);
  const fullSize = round2(geometry.cell * ratio);
  const dx = ((Number(state.offsetX) || 0) / 100) * fullSize;
  const dy = ((Number(state.offsetY) || 0) / 100) * fullSize;
  for (const glyph of glyphs) {
    cells.push({
      ch: glyph.ch,
      kind: 'ink',
      role: 'base',
      font: glyph.font,
      row: glyph.row,
      col: glyph.col,
      x: round2(geometry.startX + (glyph.col + 0.5) * geometry.cell + dx),
      y: round2(geometry.startY + glyph.row * geometry.pitch + geometry.cell / 2 + dy),
      size: fullSize,
      anchor: 'middle',
      middle: true,
    });
  }
  return cells;
}

function makePage(glyphs, geometry, state, index, label) {
  const gridBottom = geometry.startY + geometry.gridH;
  const pageNoSize = 4.2;
  return {
    index,
    isLine: false,
    manuscript: true,
    geometry,
    cols: geometry.cols,
    rows: geometry.rows,
    cells: cellsFor(glyphs, geometry, state),
    title: null,
    titleRule: null,
    name: null,
    pageNo: state.showPageNo === false ? null : {
      text: String(label),
      x: PAPER.width / 2,
      y: round2(gridBottom + Math.max(6, pageNoSize * 1.5)),
      size: pageNoSize,
      plain: true,
      color: '#4b4742',
      font: 'kai',
    },
  };
}

function paginateUnmarked(lines, cols, rows) {
  if (!lines.length) return { pages: [{ glyphs: [], number: null, label: '' }], joins: [] };
  // 无页码标记：保留每段另起一行、标题居中，排出的行按页切片。
  // 不用有行数上限的动态规划，任意长度的普通文字稿也能即时排完。
  const blocks = lines.map((line, i) => makeBlock(line, i, cols));
  const laidOut = placeBlocks(blocks, cols, blocks.map(() => 'new'));
  const out = [];
  for (let offset = 0, part = 0; offset < Math.max(1, laidOut.rows.length); offset += rows, part++) {
    const pageGlyphs = laidOut.glyphs
      .filter((glyph) => glyph.row >= offset && glyph.row < offset + rows)
      .map((glyph) => ({ ...glyph, row: glyph.row - offset }));
    if (pageGlyphs.length || part === 0) {
      out.push({ glyphs: pageGlyphs, number: null, label: String(out.length + 1) });
    }
  }
  return { pages: out, joins: [] };
}

/**
 * 构造与常规字帖 buildDoc 相同形状的文档，交给同一个 SVG / Canvas 渲染器。
 * 有【第N页】时保持原稿页码；每页内容只在这 24×24 格内重排，不丢字。
 */
export function buildManuscriptDoc(state) {
  const cols = Math.round(clamp(state.cols, 4, 30));
  const rows = Math.round(clamp(state.rows, 4, 36));
  const parsed = parseManuscript(state.text);
  const geometry = geometryFor(state, cols, rows);
  const pages = [];
  const warnings = [];
  const joins = [];

  if (!parsed.hasMarkers) {
    const pagesOfText = paginateUnmarked(parsed.pages[0].lines, cols, rows);
    pagesOfText.pages.forEach((page, i) => {
      pages.push(makePage(page.glyphs, geometry, state, i, i + 1));
    });
  } else {
    parsed.pages.forEach((sourcePage) => {
      const laidOut = layoutManuscriptPage(sourcePage.lines, { cols, rows });
      joins.push(laidOut.joins.length);
      for (let offset = 0, part = 0; offset < Math.max(1, laidOut.rows.length); offset += rows, part++) {
        const label = part === 0 ? sourcePage.label : sourcePage.label + '（续）';
        const pageGlyphs = laidOut.glyphs
          .filter((glyph) => glyph.row >= offset && glyph.row < offset + rows)
          .map((glyph) => ({ ...glyph, row: glyph.row - offset }));
        pages.push(makePage(pageGlyphs, geometry, state, pages.length, label));
      }
      if (!laidOut.fits && laidOut.rows.length > rows) {
        warnings.push('原稿第 ' + sourcePage.label + ' 页内容超过 ' + cols + '×' + rows + ' 格，已续排到下一页。');
      }
    });
  }

  if (!pages.length) pages.push(makePage([], geometry, state, 0, 1));
  // 「1.」这类序号合占一格，但字数仍按实际字符数统计（1 和 . 都算）。
  const charCount = pages.reduce((sum, page) => sum +
    page.cells.reduce((n, cell) => n + Array.from(cell.ch).length, 0), 0);
  const markerCount = parsed.hasMarkers ? parsed.pages.length : 0;
  if (!charCount) warnings.push('当前没有可排版的文字，已生成空白稿纸。');
  if (markerCount && pages.length > markerCount) {
    warnings.push('共 ' + pages.length + ' 页（原稿 ' + markerCount + ' 页）；超出 24×24 格的内容已自动续页。');
  }

  return {
    pages,
    warnings,
    meta: {
      pageCount: pages.length,
      cols,
      rows,
      cellsPerPage: cols * rows,
      cellMm: geometry.cell,
      charCount,
      repeat: 1,
      isLine: false,
      lineSpacing: 0,
      gridId: 'gao',
      gridLabel: '书稿稿纸',
      template: 'manuscript',
      markerCount,
      ignoredPrefix: Boolean(parsed.prefix),
      joins: joins.reduce((sum, n) => sum + n, 0),
    },
  };
}
