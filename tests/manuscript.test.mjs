import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoc, gridSegments } from '../public/layout.js';
import { pageSVG } from '../public/render.js';

const sampleText = [
  '\uFEFF手写书稿文字整理',
  '',
  '整理说明：以下内容不属于书稿正文。',
  '',
  '【第1页】',
  '第一篇　示例篇',
  '第一章　总则',
  '一、开始',
  '　　正文从此处开始。',
  '',
  '【第2页】',
  '接上页的正文。',
  '（1）第一条；',
  '（2）第二条。',
].join('\r\n');

const manuscriptState = {
  template: 'manuscript',
  text: sampleText,
  fontFamily: 'ManuscriptTest',
  kaiFontFamily: 'KaiManuscriptTest',
  fontId: 'font-under-test',
  cols: 24,
  rows: 24,
  ratio: 0.88,
  margin: 15,
  offsetX: 0,
  offsetY: 0,
  grid: 'gao',
  mode: 'trace',
  traceStyle: 'solid',
  inkColor: '#373431',
  gridColor: '#6f6962',
  frameColor: '#6f6962',
  cellWidth: 0.22,
  frameWidth: 0.3,
  showPageNo: true,
  showTitle: false,
  showNameLine: false,
  title: '',
  titleFirstLine: false,
  textFileInput: null,
  refShow: false,
  skipPunct: false,
  flow: 'continuous',
  repeat: 1,
  traceCount: 1,
};

test('书稿解析：按【第N页】拆页，去掉转写说明与空行', async () => {
  const { parseManuscript } = await import('../public/manuscript.js');
  const parsed = parseManuscript(sampleText);
  assert.equal(parsed.hasMarkers, true);
  assert.deepEqual(parsed.pages.map((page) => page.number), [1, 2]);
  assert.deepEqual(parsed.pages[0].lines, ['第一篇　示例篇', '第一章　总则', '一、开始', '正文从此处开始。']);
  assert.deepEqual(parsed.pages[1].lines, ['接上页的正文。', '（1）第一条；', '（2）第二条。']);
  assert.match(parsed.prefix, /手写书稿文字整理/);
  assert.match(parsed.prefix, /不属于书稿正文/);
  assert.deepEqual(parsed.pages.map((page) => page.label), ['1', '2']);
});

test('书稿解析：没有页码标记的普通文字保留为一篇连续内容', async () => {
  const { parseManuscript } = await import('../public/manuscript.js');
  const parsed = parseManuscript('\n　春眠不觉晓，\r\n处处闻啼鸟。\n\n');
  assert.equal(parsed.hasMarkers, false);
  assert.deepEqual(parsed.pages.map((page) => page.number), [null]);
  assert.deepEqual(parsed.pages[0].lines, ['春眠不觉晓，', '处处闻啼鸟。']);
  assert.equal(parsed.prefix, '');
});

test('普通文字稿：没有页码标记时按每页格子自动续页，内容与原顺序一致', async () => {
  const { buildManuscriptDoc } = await import('../public/manuscript.js');
  const lines = Array.from({ length: 30 }, () => '春眠不觉晓，处处闻啼鸟。');
  const doc = buildManuscriptDoc({ ...manuscriptState, text: lines.join('\n'), cols: 16, rows: 4 });
  assert.equal(doc.meta.markerCount, 0);
  assert.equal(doc.meta.pageCount, 8);
  assert.deepEqual(doc.pages.map((page) => page.pageNo.text), Array.from({ length: 8 }, (_, i) => String(i + 1)));
  assert.equal(doc.pages.every((page) => page.cells.every((cell) => cell.row < 4 && cell.col < 16)), true);
  assert.equal(doc.pages[0].cells.filter((cell) => cell.role === 'base').length, 48);
  assert.equal(doc.pages.at(-1).cells.length, 24);
  assert.equal(doc.meta.charCount, 360);
  assert.equal(doc.warnings.some((line) => line.includes('自动续页')), false);
});

test('稿纸排版：标题居中、段落缩进两格，长句按每行 24 格折行', async () => {
  const { layoutManuscriptPage } = await import('../public/manuscript.js');
  const lines = [
    '第一篇　示例篇',
    '一、开始',
    '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥',
  ];
  const laidOut = layoutManuscriptPage(lines, { cols: 24, rows: 24 });
  assert.equal(laidOut.fits, true);
  assert.equal(laidOut.usedRows, 4);
  assert.equal(laidOut.rows.length, 4);
  assert.equal(laidOut.rows[0].join(''), '　'.repeat(8) + '第一篇　示例篇' + '　'.repeat(9));
  assert.equal(laidOut.rows[1].join(''), '　　' + '一、开始' + '　'.repeat(18));
  assert.equal(laidOut.rows[2].join(''), '　　' + '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑');
  assert.equal(laidOut.rows[3].join(''), '寅卯辰巳午未申酉戌亥' + '　'.repeat(14));
  for (const row of laidOut.rows) assert.equal(row.length, 24);
});

test('稿纸排版：为守住 24 行会把短条目接排，正文不丢字、顺序不变', async () => {
  const { layoutManuscriptPage } = await import('../public/manuscript.js');
  const lines = [
    '十九、创造性的培养',
    '1.创设环境',
    '（1）宽松的心理环境；',
    '（2）充分选择的余地；',
    '（3）改革考试制度；',
    '2.塑造个性',
    '（1）保护好奇心；',
    '（2）解除恐惧心理；',
    '（3）鼓励创新精神；',
    '（4）重视非逻辑思维。',
  ];
  const laidOut = layoutManuscriptPage(lines, { cols: 24, rows: 7 });
  assert.equal(laidOut.fits, true);
  assert.ok(laidOut.usedRows <= 7);
  assert.ok(laidOut.joins.length >= 1, '应接排至少一处短条目');
  assert.equal(
    laidOut.rows.map((row) => row.join('')).join('').replace(/\u3000/g, ''),
    lines.join(''),
  );
  assert.equal(laidOut.rows[0].join('').includes('十九、创造性的培养'), true);
  assert.equal(laidOut.rows[0].join('').includes('创设环境'), false);
  assert.equal(laidOut.rows.every((row) => row.length === 24), true);
});

test('稿纸排版：标点另占一格、与汉字同样居中，并归入楷体', async () => {
  const { layoutManuscriptPage } = await import('../public/manuscript.js');
  const laidOut = layoutManuscriptPage(['一二三，四。'], { cols: 10, rows: 2 });
  assert.equal(laidOut.usedRows, 1);
  assert.equal(laidOut.rows[0].slice(0, 7).join('|'), '一|二|三|，|四|。|　');
  const glyphs = laidOut.glyphs;
  assert.equal(glyphs.map((glyph) => glyph.ch).join(''), '一二三，四。');
  assert.deepEqual(glyphs.map((glyph) => glyph.col), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(glyphs.map((glyph) => glyph.role), Array(6).fill('base'));
  assert.deepEqual(glyphs.map((glyph) => glyph.font), ['main', 'main', 'main', 'kai', 'main', 'kai']);
});

test('稿纸排版：仅 1. 这种序号合占一格；括号、分母数字和普通句读各占一格', async () => {
  const { layoutManuscriptPage } = await import('../public/manuscript.js');
  const lines = ['1.第一项；', '2.第二项。', '（1）括号；', '达到150%：'];
  const laidOut = layoutManuscriptPage(lines, { cols: 16, rows: 10 });
  assert.equal(laidOut.usedRows, 4);
  assert.equal(laidOut.rows[0].slice(0, 6).join('|'), '1.|第|一|项|；|　');
  assert.equal(laidOut.rows[1].slice(0, 7).join('|'), '　|　|2.|第|二|项|。');
  assert.equal(laidOut.rows[2].slice(0, 9).join('|'), '　|　|（|1|）|括|号|；|　');
  assert.equal(laidOut.rows[3].slice(0, 9).join('|'), '　|　|达|到|1|5|0|%|：');
  const ordinal = laidOut.glyphs.find((glyph) => glyph.ch === '1.');
  assert.equal(ordinal.col, 0);
  assert.equal(ordinal.font, 'kai');
  for (const glyph of laidOut.glyphs) {
    if ('，。；：？！（）、》】”’%'.includes(glyph.ch) || /[0-9.%]/.test(glyph.ch) || glyph.ch === '1.') {
      assert.equal(glyph.font, 'kai', glyph.ch + ' 应为楷体');
    }
    if ('第项括达号为'.includes(glyph.ch)) assert.equal(glyph.font, 'main');
  }
  assert.equal(laidOut.glyphs.some((glyph) => glyph.ch === '；' && glyph.col === 4), true);
  assert.equal(laidOut.glyphs.filter((glyph) => glyph.ch === '1' && glyph.row === 2).length, 1);
  assert.equal(laidOut.glyphs.filter((glyph) => glyph.ch === '）').length, 1);
});

test('稿纸排版：句读不孤零零落到行首，左引号也不留在行尾', async () => {
  const { layoutManuscriptPage } = await import('../public/manuscript.js');
  const comma = layoutManuscriptPage(['一二三四五，六。'], { cols: 5, rows: 3 });
  assert.equal(comma.usedRows, 2);
  assert.equal(comma.rows[0].join(''), '一二三四　');
  assert.equal(comma.rows[1].join(''), '五，六。　');
  assert.equal(comma.rows.map((row) => row.join('')).join('').includes('，六。'), true);

  const quote = layoutManuscriptPage(['一二三四“五六”'], { cols: 5, rows: 3 });
  assert.equal(quote.usedRows, 2);
  assert.equal(quote.rows[0].join(''), '一二三四　');
  assert.equal(quote.rows[1].join(''), '“五六”　');
});

test('稿纸统计：数字序号合占一格，字数仍按 1 和 . 分别计数', async () => {
  const { buildManuscriptDoc } = await import('../public/manuscript.js');
  const doc = buildManuscriptDoc({ ...manuscriptState, text: '【第1页】\n1.第一条；\n2.第二条。' });
  assert.equal(doc.meta.pageCount, 1);
  assert.equal(doc.pages[0].cells.length, 10, '两个序号各合占一格，一共占 10 个格');
  assert.equal(doc.meta.charCount, 12, '字数仍按实际字符计算');
});

test('稿纸渲染：24×24 条格每行留白，字居中放在格内', async () => {
  const doc = buildDoc(manuscriptState);
  assert.equal(doc.meta.template, 'manuscript');
  assert.equal(doc.meta.pageCount, 2);
  assert.equal(doc.meta.cols, 24);
  assert.equal(doc.meta.rows, 24);

  const page = doc.pages[0];
  assert.equal(page.manuscript, true);
  assert.equal(page.geometry.type, 'gao');
  assert.equal(page.cells.length, 6 + 5 + 4 + 8);
  assert.equal(page.title, null);
  assert.equal(page.name, null);
  assert.equal(page.pageNo.text, '1');
  assert.equal(page.pageNo.plain, true);
  assert.ok(page.pageNo.y > page.geometry.startY + page.geometry.gridH, '页码应紧跟在稿纸下方');
  assert.ok(page.geometry.rowGap > page.geometry.cell * 0.35);
  assert.ok(page.geometry.rowGap < page.geometry.cell * 0.55);
  assert.equal(page.geometry.gridW <= 180.001, true);
  assert.equal(page.geometry.startX + page.geometry.gridW <= 210 - 14.99, true);

  const close = (a, b) => Math.abs(a - b) < 0.011;
  const rows = new Set();
  for (const cell of page.cells) {
    const { col, row } = cell;
    assert.equal(Number.isInteger(col) && col >= 0 && col < 24, true);
    assert.equal(Number.isInteger(row) && row >= 0 && row < 24, true);
    rows.add(row);
    const cellLeft = page.geometry.startX + col * page.geometry.cell;
    const cellTop = page.geometry.startY + row * page.geometry.pitch;
    assert.equal(cell.role, 'base');
    assert.ok(cell.x > cellLeft && cell.x < cellLeft + page.geometry.cell, '字不能跨出自己的格');
    assert.ok(cell.y > cellTop && cell.y < cellTop + page.geometry.cell, '字不能落到下一行');
    assert.ok(close(cell.x, cellLeft + page.geometry.cell / 2));
    assert.ok(close(cell.y, cellTop + page.geometry.cell / 2));
    assert.ok(cell.size < page.geometry.cell, '字要留在格子内');
  }
  assert.equal(page.cells.find((cell) => cell.ch === '、').size, page.cells.find((cell) => cell.ch === '文').size);
  assert.equal(page.cells.find((cell) => cell.ch === '、').font, 'kai');
  assert.equal(page.cells.find((cell) => cell.ch === '第').font, 'main');
  assert.equal(page.pageNo.font, 'kai');
  assert.equal([...rows].every((row) => Number.isInteger(row) && row >= 0 && row < 24), true);
});

test('稿纸格线：每一行都是独立方格条带，行间没有贯通竖线或外框', async () => {
  const doc = buildDoc(manuscriptState);
  const page = doc.pages[0];
  const segs = gridSegments(page);
  const g = page.geometry;
  const topY = new Set(segs.filter((seg) => seg.y1 === seg.y2).map((seg) => seg.y1));
  const pitch = g.pitch;
  for (let r = 0; r < g.rows; r++) {
    assert.ok(topY.has(Number((g.startY + r * pitch).toFixed(2))), `第 ${r + 1} 行上沿缺失`);
    assert.ok(topY.has(Number((g.startY + r * pitch + g.cell).toFixed(2))), `第 ${r + 1} 行下沿缺失`);
  }
  const gap = g.rowGap;
  for (let r = 0; r < g.rows - 1; r++) {
    const gapMiddle = g.startY + r * pitch + g.cell + gap / 2;
    const throughGap = segs.filter((seg) => seg.x1 === seg.x2 &&
      seg.y1 < gapMiddle && seg.y2 > gapMiddle);
    assert.equal(throughGap.length, 0, `第 ${r + 1}、${r + 2} 行之间不应有竖向格线穿过`);
  }
  assert.equal(segs.filter((seg) => seg.kind === 'frame').length, 0, '不应加贯通整页的外框');
});

test('稿纸 SVG：汉字用硬笔楷书，标点与数字（含页码）用楷体', async () => {
  const doc = buildDoc(manuscriptState);
  const svg = pageSVG(doc.pages[0], { ...manuscriptState, fontFamily: 'ManuscriptTest', kaiFontFamily: 'KaiManuscriptTest' });
  assert.equal((svg.match(/<svg /g) || []).length, 1);
  assert.match(svg, /width="210mm" height="297mm"/);
  assert.match(svg, /text-anchor="middle"[^>]*>第<\/text>/, '标题首字应居中渲染');
  assert.match(svg, /fill="#373431"[^>]*>第<\/text>/, '手稿正文用墨色实心字');
  assert.match(svg, /font-family="ManuscriptTest"[^>]*>第<\/text>/);
  assert.match(svg, /font-family="KaiManuscriptTest"[^>]*>、<\/text>/);
  assert.match(svg, /font-family="KaiManuscriptTest"[^>]*>1<\/text>/, '页码数字用楷体');
  assert.doesNotMatch(svg, /font-family="ManuscriptTest"[^>]*>、<\/text>/);
  assert.doesNotMatch(svg, /fill="#d5533f"/);
  assert.doesNotMatch(svg, /- 1 -/);
});
