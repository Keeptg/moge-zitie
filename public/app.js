import { buildDoc, GRIDS, clamp, parseUnits } from './layout.js';
import { pageSVG } from './render.js';
import { exportPagesPng } from './export.js';
import { fetchFonts, ensureFont, pinFont, findFont, stats as libStats, allFonts } from './fonts.js';
import { parseManuscript } from './manuscript.js';

const STORAGE_KEY = 'moge.zitie.v1';
const FAV_KEY = 'moge.zitie.favs.v1';
const DEFAULT_TEXT = '床前明月光，疑是地上霜。举头望明月，低头思故乡。';

const DEFAULTS = {
  template: 'copybook',
  text: DEFAULT_TEXT,
  title: '静夜思',
  showTitle: true,
  titleFirstOnly: false,
  showNameLine: true,
  showPageNo: true,
  fontId: '',
  kaiFontId: '',
  mode: 'mixed',
  traceStyle: 'solid',
  repeat: 5,
  traceCount: 2,
  flow: 'continuous',
  skipPunct: true,
  grid: 'hui',
  cols: 10,
  rows: 14,
  ratio: 0.76,
  lineSpacing: 14,
  margin: 15,
  frameColor: '#b3402f',
  frameWidth: 0.45,
  gridColor: '#c9524a',
  cellWidth: 0.22,
  auxColor: '#dd9a90',
  auxWidth: 0.16,
  inkColor: '#d5533f',
  refShow: true,
  refSize: 0.3,
  refColor: '#b5aea2',
  offsetX: 0,
  offsetY: 0,
  zoom: 0.55,
  zoomAuto: true,
};

let state = {};
let favs = [];
let fontFilter = 'cjk';
let fontListCache = [];
let currentDoc = null;
let renderTimer = 0;
let renderToken = 0;
let sampleObserver = null;
let searchTimer = 0;
let toastTimer = 0;
let resizeTimer = 0;
let copybookSnapshot = null;
let manuscriptAutoFont = '';

function manuscriptPreset() {
  return {
    template: 'manuscript',
    grid: 'gao',
    mode: 'trace',
    traceStyle: 'solid',
    repeat: 1,
    traceCount: 1,
    flow: 'continuous',
    skipPunct: false,
    cols: 24,
    rows: 24,
    ratio: 0.88,
    margin: 15,
    frameColor: '#6f6962',
    frameWidth: 0.3,
    gridColor: '#6f6962',
    cellWidth: 0.22,
    auxColor: '#6f6962',
    auxWidth: 0.16,
    inkColor: '#373431',
    refShow: false,
    refSize: 0.3,
    refColor: '#b5aea2',
    showTitle: false,
    title: '',
    titleFirstOnly: false,
    showNameLine: false,
    showPageNo: true,
    offsetX: 0,
    offsetY: 0,
  };
}

function pickManuscriptFont() {
  const preferred = fontListCache.find((f) => f.cjk && /maoken|猫啃|硬笔楷书/i.test(f.family + ' ' + f.fullName));
  if (preferred) return preferred;
  const kai = fontListCache.find((f) => f.cjk && /(kai|楷)/i.test(f.family + ' ' + f.fullName));
  return kai || null;
}

function pickKaiFont() {
  const candidates = fontListCache.filter((f) => f.cjk);
  const exact = candidates.find((f) => /^(楷体|kaiti|kai ti)$/i.test(f.family.trim()));
  if (exact) return exact;
  const scored = candidates.map((f) => {
    const name = f.family + ' ' + f.fullName;
    let score = 0;
    if (/楷体|楷體|kaiti|stkaiti/i.test(name)) score += 10;
    if (/gb2312|gbk/i.test(f.subfamily + ' ' + f.fullName)) score += 2;
    if (/maoken|硬笔|猫啃/i.test(name)) score -= 20;
    if (f.id === state.fontId) score -= 5;
    return { font: f, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
  return scored[0] ? scored[0].font : null;
}

function ensureKaiSelection() {
  if (state.template !== 'manuscript') return;
  if (state.kaiFontId && findFont(state.kaiFontId)) return;
  const kai = pickKaiFont();
  state.kaiFontId = kai ? kai.id : '';
}

function $(id) {
  return document.getElementById(id);
}

function esc(text) {
  return String(text)
    .split('&').join('&amp;')
    .split('<').join('&lt;')
    .split('>').join('&gt;')
    .split('"').join('&quot;');
}

function clampNum(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/* ---------------- state ---------------- */

function loadState() {
  state = { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        state = { ...DEFAULTS, ...saved };
        if (saved.cellWidth === undefined && saved.lineWidth !== undefined) {
          const legacy = Number(saved.lineWidth);
          state.cellWidth = legacy === 0.16 ? 0.15 : legacy === 0.3 ? 0.3 : 0.22;
        }
      }
    }
    const rawFav = localStorage.getItem(FAV_KEY);
    if (rawFav) {
      const savedFav = JSON.parse(rawFav);
      if (Array.isArray(savedFav)) favs = savedFav.filter((id) => typeof id === 'string');
    }
  } catch (err) {
    state = { ...DEFAULTS };
  }
  sanitizeState();
}

function normalizeColor(value, fallback) {
  const text = String(value || '');
  const ok = text.length === 7 && text.charAt(0) === '#' && Array.from(text.slice(1)).every((ch) => '0123456789abcdefABCDEF'.indexOf(ch) >= 0);
  return ok ? text.toLowerCase() : fallback;
}

function sanitizeState() {
  state.template = state.template === 'manuscript' ? 'manuscript' : 'copybook';
  state.kaiFontId = typeof state.kaiFontId === 'string' ? state.kaiFontId : '';
  state.text = String(state.text || '');
  state.title = String(state.title || '');
  state.frameColor = normalizeColor(state.frameColor, '#b3402f');
  state.gridColor = normalizeColor(state.gridColor, '#c9524a');
  state.auxColor = normalizeColor(state.auxColor, '#dd9a90');
  state.inkColor = normalizeColor(state.inkColor, '#d5533f');
  state.refColor = normalizeColor(state.refColor, '#b5aea2');
  const frameWidths = [0.3, 0.45, 0.6, 0.8];
  const cellWidths = [0.15, 0.22, 0.3, 0.4];
  const auxWidths = [0.1, 0.16, 0.25, 0.36];
  state.frameWidth = frameWidths.includes(Number(state.frameWidth)) ? Number(state.frameWidth) : 0.45;
  state.cellWidth = cellWidths.includes(Number(state.cellWidth)) ? Number(state.cellWidth) : 0.22;
  state.auxWidth = auxWidths.includes(Number(state.auxWidth)) ? Number(state.auxWidth) : 0.16;
  state.refShow = state.refShow !== false;
  state.refSize = clampNum(state.refSize, 0.15, 0.6);
  delete state.lineWidth;
  state.mode = ['trace', 'mixed', 'copy'].includes(state.mode) ? state.mode : 'mixed';
  state.traceStyle = ['solid', 'hollow', 'soft'].includes(state.traceStyle) ? state.traceStyle : 'solid';
  state.flow = ['continuous', 'perChar'].includes(state.flow) ? state.flow : 'continuous';
  if (!GRIDS.some((g) => g.id === state.grid)) state.grid = 'hui';
  state.cols = Math.round(clampNum(state.cols, 4, 20));
  state.rows = Math.round(clampNum(state.rows, 4, 24));
  state.repeat = Math.round(clampNum(state.repeat, 1, 12));
  state.traceCount = Math.round(clampNum(state.traceCount, 1, state.repeat));
  state.ratio = clampNum(state.ratio, 0.5, 0.98);
  state.lineSpacing = Math.round(clampNum(state.lineSpacing, 8, 24));
  state.margin = Math.round(clampNum(state.margin, 8, 28));
  state.lineWidth = [0.16, 0.22, 0.3].includes(Number(state.lineWidth)) ? Number(state.lineWidth) : 0.22;
  state.offsetX = Math.round(clampNum(state.offsetX, -15, 15));
  state.offsetY = Math.round(clampNum(state.offsetY, -15, 15));
  state.zoom = clampNum(state.zoom, 0.25, 1.6);
  state.showTitle = Boolean(state.showTitle);
  state.titleFirstOnly = Boolean(state.titleFirstOnly);
  state.showNameLine = Boolean(state.showNameLine);
  state.showPageNo = Boolean(state.showPageNo);
  state.skipPunct = Boolean(state.skipPunct);
  state.zoomAuto = Boolean(state.zoomAuto);
  if (state.template === 'manuscript') {
    state.grid = 'gao';
    state.mode = 'trace';
    state.traceStyle = 'solid';
    state.cols = 24;
    state.rows = 24;
    state.refShow = false;
    state.showTitle = false;
    state.titleFirstOnly = false;
    state.showNameLine = false;
    state.skipPunct = false;
  }
}

function saveState() {
  try {
    const payload = { ...state };
    delete payload.fontFamily;
    delete payload.kaiFontFamily;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    void err;
  }
}

/* ---------------- labels & controls ---------------- */

function syncControls() {
  $('text').value = state.text;
  $('title').value = state.title;
  $('mode').value = state.mode;
  $('traceStyle').value = state.traceStyle;
  $('flow').value = state.flow;
  $('skipPunct').checked = state.skipPunct;
  $('repeat').value = String(state.repeat);
  $('traceCount').value = String(state.traceCount);
  $('cols').value = String(state.cols);
  $('rows').value = String(state.rows);
  $('ratio').value = String(Math.round(state.ratio * 100));
  $('lineSpacing').value = String(state.lineSpacing);
  $('margin').value = String(state.margin);
  $('offsetX').value = String(state.offsetX);
  $('offsetY').value = String(state.offsetY);
  $('frameColor').value = state.frameColor;
  $('frameWidth').value = String(state.frameWidth);
  $('gridColor').value = state.gridColor;
  $('cellWidth').value = String(state.cellWidth);
  $('auxColor').value = state.auxColor;
  $('auxWidth').value = String(state.auxWidth);
  $('inkColor').value = state.inkColor;
  $('refColor').value = state.refColor;
  $('refShow').checked = state.refShow;
  $('refSize').value = String(Math.round(state.refSize * 100));
  $('showTitle').checked = state.showTitle;
  $('titleFirstOnly').checked = state.titleFirstOnly;
  $('showNameLine').checked = state.showNameLine;
  $('showPageNo').checked = state.showPageNo;
  syncLabels();
}

function syncLabels() {
  $('repeatVal').textContent = String(state.repeat);
  $('traceCount').value = String(state.traceCount);
  $('traceCountVal').textContent = String(state.traceCount);
  $('colsVal').textContent = String(state.cols);
  $('rowsVal').textContent = String(state.rows);
  $('ratioVal').textContent = String(Math.round(state.ratio * 100));
  $('lineSpacingVal').textContent = String(state.lineSpacing);
  $('marginVal').textContent = String(state.margin);
  $('offsetXVal').textContent = (state.offsetX > 0 ? '+' : '') + state.offsetX;
  $('offsetYVal').textContent = (state.offsetY > 0 ? '+' : '') + state.offsetY;
  $('charCount').textContent = countChars() + ' 字';
  $('zoomVal').textContent = Math.round(state.zoom * 100) + '%';
  $('repeat').disabled = state.mode === 'copy';
  const isLine = state.grid === 'heng';
  const manuscript = state.template === 'manuscript';
  for (const btn of $('templatePicker').querySelectorAll('.template-opt')) {
    btn.classList.toggle('active', btn.dataset.template === state.template);
    btn.setAttribute('aria-pressed', btn.dataset.template === state.template ? 'true' : 'false');
  }
  $('copybookPractice').hidden = manuscript;
  $('manuscriptNote').hidden = !manuscript;
  $('inkColorLabel').textContent = manuscript ? '字迹颜色' : '描红颜色';
  for (const el of document.querySelectorAll('.classic-only')) el.hidden = manuscript;
  $('repeatRow').hidden = state.mode === 'copy' || isLine;
  $('traceCountRow').hidden = state.mode !== 'mixed' || isLine;
  $('flow').parentElement.hidden = isLine;
  $('gridHint').hidden = !isLine || manuscript;
  $('gridPicker').hidden = manuscript;
  $('manuscriptGridNote').hidden = !manuscript;
  $('traceStyle').parentElement.hidden = state.mode === 'copy';
  $('refShow').checked = state.refShow;
  $('refShow').closest('.check').hidden = state.mode === 'trace';
  $('refSize').value = String(Math.round(state.refSize * 100));
  $('refSizeVal').textContent = String(Math.round(state.refSize * 100));
  $('refSizeRow').hidden = !state.refShow || state.mode === 'trace' || isLine;
  $('traceCount').max = String(state.repeat);
  $('colsRow').hidden = state.grid === 'heng' || manuscript;
  $('rowsRow').hidden = state.grid === 'heng' || manuscript;
  $('lineSpacingRow').hidden = state.grid !== 'heng';
  $('lineRowFrame').hidden = isLine || manuscript;
  $('lineRowAux').hidden = isLine || state.grid === 'fang' || manuscript;
  const picker = $('gridPicker');
  for (const btn of picker.querySelectorAll('.grid-opt')) {
    btn.classList.toggle('active', btn.dataset.grid === state.grid);
  }
}

function countChars() {
  return parseUnits(state.text, state.skipPunct).filter((unit) => unit.type === 'char').length;
}

function persist(immediate) {
  saveState();
  if (immediate) {
    render();
  } else {
    scheduleRender();
  }
}

/* ---------------- rendering ---------------- */

function scheduleRender() {
  if (renderTimer) clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    renderTimer = 0;
    render();
  }, 90);
}

async function render() {
  const token = ++renderToken;
  let fam = null;
  if (state.fontId) {
    try {
      fam = await ensureFont(state.fontId, true);
    } catch (err) {
      fam = null;
    }
  }
  state.fontFamily = fam ? fam + ', serif' : 'serif';
  let kaiFam = null;
  if (state.template === 'manuscript' && state.kaiFontId) {
    try {
      kaiFam = await ensureFont(state.kaiFontId, true);
    } catch (err) {
      kaiFam = null;
    }
  }
  state.kaiFontFamily = kaiFam ? kaiFam + ', serif' : '';
  const doc = buildDoc(state);
  if (token !== renderToken) return;
  currentDoc = doc;
  const html = doc.pages
    .map((page) => '<div class="page">' + pageSVG(page, state) + '</div>')
    .join('');
  $('pages').innerHTML = html;
  updateMeta(doc);
  applyZoom();
}

function updateMeta(doc) {
  const meta = doc.meta;
  const countText = Number(meta.charCount).toLocaleString('zh-CN');
  if (meta.template === 'manuscript') {
    $('docMeta').textContent = '书稿字帖 · ' + meta.pageCount + ' 页 · ' + countText + ' 字';
    $('pagesMeta').textContent = '成书 ' + meta.pageCount + ' 页';
    $('cellMeta').textContent = '书稿稿纸 · ' + meta.cols + ' × ' + meta.rows + ' 格 · 每格 ' + meta.cellMm + ' mm';
    $('charCount').textContent = countText + ' 字';
    if (meta.markerCount) {
      $('manuscriptStats').textContent = '已识别原稿 ' + meta.markerCount + ' 页 → 成书 ' + meta.pageCount + ' 页 · ' + countText + ' 字' +
        (meta.ignoredPrefix ? ' · 已略去转写说明' : '');
      $('textSourceHint').textContent = '已识别 ' + meta.markerCount + ' 个原稿页码';
    } else {
      $('manuscriptStats').textContent = '未检测到【第N页】标记，按每页 ' + meta.cols + '×' + meta.rows + ' 格自动分页 · ' + countText + ' 字。';
      $('textSourceHint').textContent = '普通文字稿将自动分页';
    }
  } else {
    $('docMeta').textContent = '共 ' + meta.pageCount + ' 页 · ' + meta.charCount + ' 字';
    $('pagesMeta').textContent = '共 ' + meta.pageCount + ' 页';
    $('manuscriptStats').textContent = '';
    $('textSourceHint').textContent = '支持 TXT，可识别【第N页】';
  }
  if (meta.isLine) {
    $('cellMeta').textContent = '行距 ' + meta.lineSpacing + ' mm · 字高约 ' + meta.cellMm + ' mm';
  } else if (meta.template !== 'manuscript') {
    $('cellMeta').textContent = meta.cols + ' × ' + meta.rows + ' 格 · 格子 ' + meta.cellMm + ' mm';
  }
  $('warnBox').textContent = doc.warnings.join('    ');
  const font = findFont(state.fontId);
  if (meta.template === 'manuscript' && font) {
    const kai = findFont(state.kaiFontId);
    $('fontMeta').textContent = '汉字：' + font.family + (kai ? ' · 数字标点：' + kai.family : '');
  } else {
    $('fontMeta').textContent = font ? '字体：' + font.family : '未选择字体';
  }
}

function applyZoom() {
  $('pages').style.zoom = String(state.zoom);
  $('zoomVal').textContent = Math.round(state.zoom * 100) + '%';
}

function fitZoom() {
  const wrap = $('pagesWrap');
  const width = wrap.clientWidth - 76;
  const height = wrap.clientHeight - 76;
  const pageW = 210 * 96 / 25.4;
  const pageH = 297 * 96 / 25.4;
  const fit = Math.min(width / pageW, height / pageH);
  state.zoom = Math.round(clampNum(fit, 0.25, 1.15) * 100) / 100;
  state.zoomAuto = true;
  applyZoom();
  saveState();
}

/* ---------------- font library ---------------- */

async function loadFontLibrary() {
  try {
    const data = await fetchFonts();
    fontListCache = data.fonts;
    if (!state.fontId || !findFont(state.fontId)) state.fontId = pickFallbackFont();
    ensureKaiSelection();
    pinFont(state.fontId);
    if (fontListCache.length && !fontListCache.some((f) => f.cjk) && fontFilter === 'cjk') {
      fontFilter = 'all';
      for (const chip of $('fontFilter').querySelectorAll('.chip')) {
        chip.classList.toggle('active', chip.dataset.filter === 'all');
      }
    }
    updateFontCounts();
    renderFontList();
    updateCurrentFont();
    renderDirs();
    updateFontHint();
    await ensureFont(state.fontId, true);
    await render();
    if (state.zoomAuto) fitZoom();
  } catch (err) {
    $('fontList').innerHTML = '<div class="font-more">无法连接本地字体服务<br>请运行 start.sh 或 node server.mjs 后访问页面</div>';
    $('fontHint').textContent = '字体服务未连接，当前仅以系统兜底字体预览。';
    await render();
  }
}

async function refreshFonts() {
  try {
    const data = await fetchFonts();
    fontListCache = data.fonts;
    if (!state.fontId || !findFont(state.fontId)) state.fontId = pickFallbackFont();
    ensureKaiSelection();
    pinFont(state.fontId);
    updateFontCounts();
    renderFontList();
    updateCurrentFont();
    renderDirs();
    updateFontHint();
    scheduleRender();
  } catch (err) {
    toast('字体库刷新失败：' + err.message);
  }
}

function pickDefaultFont() {
  const scored = fontListCache.filter((f) => f.cjk).map((f) => {
    const name = (f.family + ' ' + f.subfamily).toLowerCase();
    let score = 0;
    if (name.indexOf('kai') >= 0 || f.family.indexOf('楷') >= 0) score += 8;
    if (name.indexOf('cn') >= 0 || name.indexOf('sc') >= 0 || name.indexOf('gb') >= 0 || f.family.indexOf('简') >= 0) score += 3;
    if (name.indexOf('ukai') >= 0 || name.indexOf('kaiti') >= 0) score += 2;
    if (name.indexOf('big5') >= 0 || name.indexOf('tw') >= 0 || name.indexOf('hk') >= 0) score -= 5;
    return { id: f.id, score };
  });
  scored.sort((a, b) => b.score - a.score);
  if (scored.length) return scored[0].id;
  return fontListCache[0] ? fontListCache[0].id : '';
}

function pickFallbackFont() {
  if (state.template === 'manuscript') {
    const preferred = pickManuscriptFont();
    if (preferred) return preferred.id;
  }
  return pickDefaultFont();
}

async function switchTemplate(template, options = {}) {
  if (!['copybook', 'manuscript'].includes(template) || template === state.template) return;
  if (state.template === 'copybook') copybookSnapshot = { ...state };
  if (template === 'manuscript') {
    Object.assign(state, manuscriptPreset());
    const preferred = pickManuscriptFont();
    if (preferred) {
      state.fontId = preferred.id;
      manuscriptAutoFont = preferred.id;
      pinFont(preferred.id);
    }
    ensureKaiSelection();
  } else {
    const source = copybookSnapshot
      ? { ...copybookSnapshot }
      : { ...DEFAULTS, text: state.text, title: state.title, fontId: state.fontId };
    const keepFontId = state.fontId && state.fontId !== manuscriptAutoFont ? state.fontId : source.fontId;
    state = { ...source, template: 'copybook', text: state.text, fontId: keepFontId || source.fontId };
    copybookSnapshot = null;
  }
  state.zoomAuto = true;
  sanitizeState();
  syncControls();
  saveState();
  renderFontList();
  updateCurrentFont();
  if (state.fontId) await ensureFont(state.fontId, true).catch(() => null);
  await render();
  if (state.zoomAuto) fitZoom();
  if (!options.silent) {
    toast(template === 'manuscript' ? '已切换到书稿稿纸，可直接导入 TXT 文字稿' : '已切换到常规字帖');
  }
}

async function importTextFile(file) {
  if (!file) return;
  if (file.size > 12 * 1024 * 1024) {
    toast('文字稿过大（上限 12 MB）');
    return;
  }
  try {
    const raw = String(await file.text()).replace(/^\uFEFF/, '');
    const parsed = parseManuscript(raw);
    state.text = raw;
    if (parsed.hasMarkers && state.template !== 'manuscript') {
      await switchTemplate('manuscript', { silent: true });
      toast('已导入《' + file.name + '》：识别 ' + parsed.pages.length + ' 页原稿，已切换书稿稿纸');
      return;
    }
    syncControls();
    saveState();
    await render();
    if (parsed.hasMarkers) {
      toast('已导入《' + file.name + '》：识别 ' + parsed.pages.length + ' 页原稿');
    } else {
      toast('已导入《' + file.name + '》：' + state.text.length.toLocaleString('zh-CN') + ' 字符');
    }
  } catch (err) {
    toast('导入失败：' + err.message);
  }
}

function updateFontCounts() {
  const all = libStats();
  const total = fontListCache.length;
  const cjk = fontListCache.filter((f) => f.cjk).length;
  $('fontStat').textContent = cjk + ' 中文 / ' + total + ' 字面';
  $('countCjk').textContent = String(cjk);
  $('countAll').textContent = String(total);
  $('countFav').textContent = String(favs.length);
  $('fontMeta').textContent = all ? '字体库 ' + total + ' 个字面' : '';
}

function updateFontHint() {
  const st = libStats();
  if (!st) return;
  const dirCount = (st.dirs || []).length;
  $('fontHint').textContent = '已扫描 ' + dirCount + ' 个字体目录（含 ' + (st.userDirs || []).length + ' 个自定义目录），共 ' + st.total + ' 个字面。上传的字体保存在 custom-fonts 文件夹。';
}

function fontRowHTML(font) {
  const active = font.id === state.fontId ? ' active' : '';
  const starred = favs.includes(font.id) ? ' on' : '';
  const tags = [];
  if (font.cjk) tags.push('中文');
  if (font.collection) tags.push('字体集');
  if (font.source === 'upload') tags.push('已上传');
  if (font.source === 'user') tags.push('自定义');
  const sub = (font.subfamily ? font.subfamily + ' · ' : '') + (tags.length ? tags.join(' · ') : '西文');
  return '<button type="button" class="font-row' + active + '" data-id="' + font.id + '">' +
    '<span class="fz-sample" data-sample="' + font.id + '">永</span>' +
    '<span class="fz-text"><span class="fz-name">' + esc(font.family) + '</span>' +
    '<span class="fz-sub">' + esc(sub) + '</span></span>' +
    '<span class="fz-star' + starred + '" data-star="' + font.id + '" title="收藏字体">★</span>' +
    '</button>';
}

function computeFiltered() {
  const query = $('fontSearch').value.trim().toLowerCase();
  let list = fontListCache;
  if (fontFilter === 'cjk') list = list.filter((f) => f.cjk);
  else if (fontFilter === 'fav') list = list.filter((f) => favs.includes(f.id));
  if (query) {
    list = list.filter((f) => (f.family + ' ' + f.subfamily + ' ' + f.fullName).toLowerCase().indexOf(query) >= 0);
  }
  return list;
}

function renderFontList() {
  const list = computeFiltered();
  const cap = 300;
  const shown = list.slice(0, cap);
  const parts = shown.map(fontRowHTML);
  if (list.length > cap) {
    parts.push('<div class="font-more">已显示前 ' + cap + ' 个，共 ' + list.length + ' 个，请输入关键词筛选</div>');
  }
  if (!list.length) {
    parts.push('<div class="font-more">没有匹配的字体</div>');
  }
  $('fontList').innerHTML = parts.join('');
  observeSamples();
  updateFontCounts();
}

function observeSamples() {
  if (sampleObserver) sampleObserver.disconnect();
  const container = $('fontList');
  sampleObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      sampleObserver.unobserve(el);
      const id = el.dataset.sample;
      ensureFont(id, false).then((family) => {
        if (family) el.style.fontFamily = '"' + family + '", serif';
      });
    }
  }, { root: container, rootMargin: '180px 0px' });
  for (const el of container.querySelectorAll('.fz-sample')) sampleObserver.observe(el);
}

function markActiveRows() {
  for (const row of $('fontList').querySelectorAll('.font-row')) {
    row.classList.toggle('active', row.dataset.id === state.fontId);
  }
}

async function selectFont(id) {
  if (!id || id === state.fontId) return;
  state.fontId = id;
  pinFont(id);
  saveState();
  markActiveRows();
  updateCurrentFont();
  await ensureFont(id, true);
  scheduleRender();
}

function updateCurrentFont() {
  const box = $('currentFont');
  const font = findFont(state.fontId);
  if (!font) {
    box.innerHTML = '<span class="cf-char">字</span><span class="cf-meta"><b>未选择字体</b><small>从左侧字体库中选择</small></span>';
    return;
  }
  const tags = [];
  if (font.cjk) tags.push('中文字形');
  if (font.collection) tags.push('字体集第 ' + (font.faceIndex + 1) + ' 款');
  if (font.source === 'upload') tags.push('已上传');
  if (font.source === 'user') tags.push('自定义目录');
  box.innerHTML = '<span class="cf-char" style="font-family:&quot;mz' + font.id + '&quot;, serif">永</span>' +
    '<span class="cf-meta"><b>' + esc(font.family) + '</b><small>' + esc(tags.join(' · ') || '西文字体') + '</small></span>';
  ensureFont(font.id, false).then((family) => {
    if (!family) return;
    const el = box.querySelector('.cf-char');
    if (el) el.style.fontFamily = '"' + family + '", serif';
  });
}

function toggleFav(id) {
  const index = favs.indexOf(id);
  if (index >= 0) favs.splice(index, 1);
  else favs.push(id);
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(favs));
  } catch (err) {
    void err;
  }
  updateFontCounts();
  if (fontFilter === 'fav') {
    renderFontList();
  } else {
    const el = document.querySelector('.fz-star[data-star="' + id + '"]');
    if (el) el.classList.toggle('on', favs.includes(id));
  }
}

/* ---------------- font management ---------------- */

async function uploadFonts(files) {
  if (!files.length) return;
  const before = new Set(fontListCache.map((f) => f.id));
  toast('正在导入 ' + files.length + ' 个字体…');
  let ok = 0;
  for (const file of files) {
    try {
      if (file.size > 80 * 1024 * 1024) {
        toast('字体文件过大（上限 80MB）：' + file.name);
        continue;
      }
      const res = await fetch('/api/upload?name=' + encodeURIComponent(file.name), { method: 'POST', body: file });
      if (res.ok) {
        ok += 1;
      } else {
        const data = await res.json().catch(() => ({}));
        toast(data.error || ('导入失败：' + file.name));
      }
    } catch (err) {
      toast('导入失败：' + file.name);
    }
  }
  await refreshFonts();
  const added = fontListCache.filter((f) => !before.has(f.id));
  if (added.length) {
    await selectFont(added[0].id);
    toast('已导入 ' + ok + ' 个字体，已切换到「' + added[0].family + '」');
  } else {
    toast('已导入 ' + ok + ' 个字体文件');
  }
}

function openAddDir() {
  showModal('添加字体文件夹', '<p>把字体文件（.ttf / .otf / .ttc）放在任意文件夹，填写该文件夹的绝对路径即可加入字体库。</p>' +
    '<p class="hint">例如：/home/用户名/字体 或 D:/fonts</p>' +
    '<input type="text" id="dirInput" placeholder="文件夹绝对路径">', [
    { label: '取消', onClick: closeModal },
    { label: '添加并扫描', primary: true, onClick: submitDir },
  ]);
  const input = document.getElementById('dirInput');
  if (input) {
    input.focus();
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') submitDir();
    });
  }
}

async function submitDir() {
  const input = document.getElementById('dirInput');
  if (!input) return;
  const dir = input.value.trim();
  if (!dir) {
    toast('请填写文件夹路径');
    return;
  }
  try {
    const res = await fetch('/api/dirs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || '添加失败');
      return;
    }
    closeModal();
    await refreshFonts();
    toast('已添加目录，字体库共 ' + data.stats.total + ' 个字面');
  } catch (err) {
    toast('添加失败：' + err.message);
  }
}

async function removeDir(dir) {
  try {
    const res = await fetch('/api/dirs?dir=' + encodeURIComponent(dir), { method: 'DELETE' });
    if (!res.ok) {
      toast('移除失败');
      return;
    }
    await refreshFonts();
    toast('已移除该目录');
  } catch (err) {
    toast('移除失败：' + err.message);
  }
}

function renderDirs() {
  const box = $('dirsBox');
  box.innerHTML = '';
  const st = libStats();
  if (!st) return;
  for (const dir of st.userDirs || []) {
    const row = document.createElement('div');
    row.className = 'dir-item';
    const label = document.createElement('span');
    label.textContent = dir;
    label.title = dir;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.title = '移除该目录';
    remove.addEventListener('click', () => removeDir(dir));
    row.appendChild(label);
    row.appendChild(remove);
    box.appendChild(row);
  }
}

/* ---------------- modal & toast ---------------- */

function showModal(title, bodyHTML, actions) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = bodyHTML;
  const box = $('modalActions');
  box.innerHTML = '';
  for (const action of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn' + (action.primary ? ' primary' : '');
    btn.textContent = action.label;
    btn.addEventListener('click', action.onClick);
    box.appendChild(btn);
  }
  $('modal').classList.remove('hidden');
}

function closeModal() {
  $('modal').classList.add('hidden');
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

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

/* ---------------- operations ---------------- */

function printSheet() {
  if (!currentDoc) return;
  if (window.mogeDesktop && window.mogeDesktop.exportPdf) {
    const title = String(state.title || '字帖').trim() || '字帖';
    toast('正在生成 PDF…');
    window.mogeDesktop.exportPdf(title).then((result) => {
      if (result && result.ok) toast('已保存 PDF：' + result.path);
      else if (result && result.error) toast('导出失败：' + result.error);
    }).catch((err) => {
      toast('导出失败：' + err.message);
    });
    return;
  }
  toast('打印时请选择 A4、缩放 100%、边距「无」，并勾选「背景图形」');
  setTimeout(() => window.print(), 160);
}

async function exportPng() {
  if (!currentDoc) {
    toast('还没有生成字帖');
    return;
  }
  try {
    if (state.fontId) await ensureFont(state.fontId, true);
    toast('正在合成图片…');
    await new Promise((resolve) => setTimeout(resolve, 40));
    const names = await exportPagesPng(currentDoc.pages, state);
    if (names.length > 1) toast('已导出 ' + names.length + ' 张图片（共 ' + currentDoc.pages.length + ' 页）');
    else if (names.length) toast('已导出 ' + names[0]);
  } catch (err) {
    toast('导出失败：' + err.message);
  }
}

function saveConfig() {
  const payload = {
    app: 'moge-zitie',
    version: 1,
    savedAt: new Date().toISOString(),
    state: { ...state },
    favs,
  };
  delete payload.state.fontFamily;
  delete payload.state.kaiFontFamily;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, '字帖方案.json');
  toast('方案已下载');
}

function loadConfig(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result || '{}'));
      const incoming = data && data.state ? data.state : data;
      if (!incoming || typeof incoming !== 'object') throw new Error('文件内容不是字帖方案');
      state = { ...DEFAULTS, ...incoming };
      if (incoming.cellWidth === undefined && incoming.lineWidth !== undefined) {
        const legacy = Number(incoming.lineWidth);
        state.cellWidth = legacy === 0.16 ? 0.15 : legacy === 0.3 ? 0.3 : 0.22;
      }
      if (Array.isArray(data.favs)) favs = data.favs.filter((id) => typeof id === 'string');
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(favs));
      } catch (err) {
        void err;
      }
      sanitizeState();
      if (!findFont(state.fontId)) state.fontId = pickFallbackFont();
      ensureKaiSelection();
      copybookSnapshot = null;
      manuscriptAutoFont = '';
      pinFont(state.fontId);
      syncControls();
      saveState();
      renderFontList();
      updateCurrentFont();
      scheduleRender();
      toast('方案已载入');
    } catch (err) {
      toast('载入失败：' + err.message);
    }
  };
  reader.readAsText(file);
}

function resetAll() {
  showModal('恢复默认设置', '<p>将重置文字、格子与页面设置，字体选择会保留。</p>', [
    { label: '取消', onClick: closeModal },
    {
      label: '确认重置',
      primary: true,
      onClick: () => {
        const keepFont = state.fontId;
        state = { ...DEFAULTS };
        state.fontId = keepFont;
        state.zoomAuto = true;
        copybookSnapshot = null;
        manuscriptAutoFont = '';
        sanitizeState();
        syncControls();
        saveState();
        closeModal();
        renderFontList();
        scheduleRender();
        fitZoom();
        toast('已恢复默认设置');
      },
    },
  ]);
}

function showHelp() {
  const isDesktop = Boolean(window.mogeDesktop && window.mogeDesktop.isDesktop);
  showModal('使用说明', '<p><b>书稿稿纸模板</b><br>在右侧顶部点击「书稿稿纸」，再点「导入文字稿」选择 TXT。若含「【第N页】」标记，会按原稿页码自动分页，每页排成 24×24 格，标题居中、段落缩进。标点各自占一格，只有“1.”这类数字序号合占一格；汉字自动用随附的「猫啃硬笔楷书」，数字和标点自动用本机「楷体」。标记前的整理说明不会排入。</p>' +
    '<p><b>一、选择字体</b><br>左侧会自动读取系统已安装字体（可按「中文」筛选、按名称搜索）。如果字体不在系统中，点击「上传字体」直接导入 .ttf / .otf / .ttc 文件，或用「添加字体目录」指向存放字体的文件夹。</p>' +
    '<p><b>二、输入内容</b><br>在右侧输入要练习的文字。标点与空格默认忽略，换行会另起一行。选择练习方式：整篇描红、描红+临写，或整篇临写。</p>' +
    '<p><b>三、选格子</b><br>回字格、米字格、田字格、横线、方格；可调每行字数、每页行数、字号占格。线条分三组独立调节：<b>外框线</b>（整块格子最外框）、<b>格子线</b>（内部网格）、<b>辅助线</b>（田字格十字、米字格斜线、回字格内框），颜色与粗细都可以分别设置。</p>' +
    '<p><b>四、描红与临写</b><br>整篇描红、描红+临写、整篇临写三种方式；勾选「临写格显示参照字」后，空白练习格里会出现浅色小字参照（横线模式为淡灰整字），参照字大小与颜色可调。</p>' +
    (isDesktop
      ? '<p><b>五、导出与打印</b><br>点击「导出 PDF」会直接保存 A4 矢量 PDF；也可以使用菜单「文件 → 打印…」调出系统打印对话框。</p>'
      : '<p><b>五、打印</b><br>点击「打印 / PDF」，在系统打印窗口中选择 A4 纸张、缩放 100%、页边距「无」，并勾选「背景图形」，即得到与预览一致的矢量 PDF。</p>') +
    '<p><b>六、导出图片</b><br>「导出图片」会按所有页生成高清长图（页数较多时自动拆成多张），便于发送到手机或班级群。</p>' +
    '<p><b>小提示</b><br>设置自动保存在本机浏览器；「保存方案」可导出 JSON 备份，换电脑后「载入方案」即可还原。</p>', [
    { label: '知道了', primary: true, onClick: closeModal },
  ]);
}

/* ---------------- bindings ---------------- */

function bindUI() {
  $('templatePicker').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.template-opt');
    if (!btn) return;
    switchTemplate(btn.dataset.template).catch((err) => toast('切换失败：' + err.message));
  });
  $('textFile').addEventListener('change', (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    importTextFile(file);
  });
  $('text').addEventListener('input', () => {
    state.text = $('text').value;
    $('charCount').textContent = countChars() + ' 字';
    persist(false);
  });
  $('title').addEventListener('input', () => {
    state.title = $('title').value;
    persist(false);
  });

  $('mode').addEventListener('change', () => {
    state.mode = $('mode').value;
    syncLabels();
    persist(true);
  });
  $('traceStyle').addEventListener('change', () => {
    state.traceStyle = $('traceStyle').value;
    persist(true);
  });
  $('flow').addEventListener('change', () => {
    state.flow = $('flow').value;
    persist(true);
  });
  $('skipPunct').addEventListener('change', () => {
    state.skipPunct = $('skipPunct').checked;
    persist(true);
  });

  bindRange('repeat', 'repeat');
  bindRange('traceCount', 'traceCount');
  bindRange('cols', 'cols');
  bindRange('rows', 'rows');
  bindRange('lineSpacing', 'lineSpacing');
  bindRange('margin', 'margin');
  bindRange('offsetX', 'offsetX');
  bindRange('offsetY', 'offsetY');
  $('ratio').addEventListener('input', () => {
    state.ratio = Number($('ratio').value) / 100;
    syncLabels();
    persist(false);
  });

  $('frameWidth').addEventListener('change', () => {
    state.frameWidth = Number($('frameWidth').value);
    persist(true);
  });
  $('cellWidth').addEventListener('change', () => {
    state.cellWidth = Number($('cellWidth').value);
    persist(true);
  });
  $('auxWidth').addEventListener('change', () => {
    state.auxWidth = Number($('auxWidth').value);
    persist(true);
  });
  $('frameColor').addEventListener('input', () => {
    state.frameColor = $('frameColor').value;
    persist(false);
  });
  $('gridColor').addEventListener('input', () => {
    state.gridColor = $('gridColor').value;
    persist(false);
  });
  $('auxColor').addEventListener('input', () => {
    state.auxColor = $('auxColor').value;
    persist(false);
  });
  $('inkColor').addEventListener('input', () => {
    state.inkColor = $('inkColor').value;
    persist(false);
  });
  $('refColor').addEventListener('input', () => {
    state.refColor = $('refColor').value;
    persist(false);
  });
  $('refShow').addEventListener('change', () => {
    state.refShow = $('refShow').checked;
    syncLabels();
    persist(true);
  });
  $('refSize').addEventListener('input', () => {
    state.refSize = Number($('refSize').value) / 100;
    syncLabels();
    persist(false);
  });

  $('showTitle').addEventListener('change', () => {
    state.showTitle = $('showTitle').checked;
    persist(true);
  });
  $('titleFirstOnly').addEventListener('change', () => {
    state.titleFirstOnly = $('titleFirstOnly').checked;
    persist(true);
  });
  $('showNameLine').addEventListener('change', () => {
    state.showNameLine = $('showNameLine').checked;
    persist(true);
  });
  $('showPageNo').addEventListener('change', () => {
    state.showPageNo = $('showPageNo').checked;
    persist(true);
  });

  $('gridPicker').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.grid-opt');
    if (!btn) return;
    state.grid = btn.dataset.grid;
    syncLabels();
    persist(true);
  });

  $('fontSearch').addEventListener('input', () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = 0;
      renderFontList();
    }, 120);
  });

  $('fontFilter').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.chip');
    if (!btn) return;
    fontFilter = btn.dataset.filter;
    for (const chip of $('fontFilter').querySelectorAll('.chip')) {
      chip.classList.toggle('active', chip === btn);
    }
    renderFontList();
  });

  $('fontList').addEventListener('click', (ev) => {
    const star = ev.target.closest('.fz-star');
    if (star) {
      ev.stopPropagation();
      toggleFav(star.dataset.star);
      return;
    }
    const row = ev.target.closest('.font-row');
    if (row) selectFont(row.dataset.id);
  });

  $('fontFile').addEventListener('change', (ev) => {
    const files = Array.from(ev.target.files || []);
    ev.target.value = '';
    uploadFonts(files);
  });
  $('btnAddDir').addEventListener('click', openAddDir);
  $('btnRescan').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/rescan', { method: 'POST' });
      if (!res.ok) throw new Error('扫描失败');
      await refreshFonts();
      const st = libStats();
      toast('扫描完成，共 ' + (st ? st.total : 0) + ' 个字面');
    } catch (err) {
      toast('扫描失败：' + err.message);
    }
  });

  $('btnPrint').addEventListener('click', printSheet);
  $('btnPng').addEventListener('click', exportPng);
  $('btnHelp').addEventListener('click', showHelp);
  $('btnReset').addEventListener('click', resetAll);
  $('btnSaveCfg').addEventListener('click', saveConfig);
  $('cfgFile').addEventListener('change', (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (file) loadConfig(file);
  });

  $('zoomIn').addEventListener('click', () => {
    state.zoomAuto = false;
    state.zoom = clampNum(state.zoom + 0.08, 0.25, 1.6);
    applyZoom();
    saveState();
  });
  $('zoomOut').addEventListener('click', () => {
    state.zoomAuto = false;
    state.zoom = clampNum(state.zoom - 0.08, 0.25, 1.6);
    applyZoom();
    saveState();
  });
  $('zoomFit').addEventListener('click', fitZoom);

  $('modal').addEventListener('click', (ev) => {
    if (ev.target === $('modal')) closeModal();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeModal();
  });
  window.addEventListener('resize', () => {
    if (!state.zoomAuto) return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = 0;
      fitZoom();
    }, 220);
  });
}

function bindRange(id, key) {
  $(id).addEventListener('input', () => {
    state[key] = Number($(id).value);
    if (key === 'repeat' && state.traceCount > state.repeat) state.traceCount = state.repeat;
    syncLabels();
    persist(false);
  });
}

/* ---------------- boot ---------------- */

async function boot() {
  loadState();
  bindUI();
  syncControls();
  if (window.mogeDesktop && window.mogeDesktop.isDesktop) {
    $('btnPrint').textContent = '导出 PDF';
    $('btnPrint').title = '保存 A4 矢量 PDF（打印可用菜单「文件 → 打印…」）';
  }
  $('fontList').innerHTML = '<div class="font-more">正在扫描本地字体…</div>';
  await loadFontLibrary();
}

boot();
