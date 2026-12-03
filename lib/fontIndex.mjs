import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseFaces, extractFace } from './ttf.mjs';

const CACHE_VERSION = 3;
const FONT_EXT = new Set(['.ttf', '.otf', '.ttc', '.otc']);

export function defaultFontDirs() {
  const home = os.homedir();
  const dirs = [];
  if (process.platform === 'win32') {
    const win = process.env.WINDIR || 'C:' + path.sep + 'Windows';
    dirs.push(path.join(win, 'Fonts'));
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
  } else if (process.platform === 'darwin') {
    dirs.push('/System/Library/Fonts');
    dirs.push('/System/Library/Fonts/Supplemental');
    dirs.push('/Library/Fonts');
    dirs.push(path.join(home, 'Library', 'Fonts'));
  } else {
    dirs.push('/usr/share/fonts');
    dirs.push('/usr/local/share/fonts');
    dirs.push(path.join(home, '.fonts'));
    dirs.push(path.join(home, '.local', 'share', 'fonts'));
    dirs.push(path.join(home, '字体'));
  }
  return dirs;
}

function hashId(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 14);
}

function walk(dir, depth, out, seenReal) {
  if (depth > 10) return;
  let real;
  try {
    real = fs.realpathSync(dir);
  } catch (err) {
    return;
  }
  if (seenReal.has(real)) return;
  seenReal.add(real);
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        const st = fs.statSync(full);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch (err) {
        continue;
      }
    }
    if (isDir) {
      walk(full, depth + 1, out, seenReal);
    } else if (isFile) {
      const ext = path.extname(entry.name).toLowerCase();
      if (FONT_EXT.has(ext)) out.push(full);
    }
  }
}

function readFacesFile(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    return parseFaces(fd);
  } catch (err) {
    return [];
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch (err) {
        void err;
      }
    }
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return fallback;
  }
}

function writeJson(file, value) {
  try {
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
  } catch (err) {
    void err;
  }
}

export class FontIndex {
  constructor(root, dataDir) {
    this.root = root;
    this.dataDir = dataDir || root;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
    } catch (err) {
      void err;
    }
    this.customDir = path.join(this.dataDir, 'custom-fonts');
    this.configPath = path.join(this.dataDir, 'font-dirs.json');
    this.cachePath = path.join(this.dataDir, '.font-cache.json');
    this.entries = [];
    this.byId = new Map();
    this.extracted = new Map();
    this.scanInfo = { at: 0, ms: 0, files: 0 };
    try {
      fs.mkdirSync(this.customDir, { recursive: true });
    } catch (err) {
      void err;
    }
    const cfg = readJson(this.configPath, { dirs: [] });
    this.config = { dirs: Array.isArray(cfg.dirs) ? cfg.dirs.filter((d) => typeof d === 'string') : [] };
    const cache = readJson(this.cachePath, { version: CACHE_VERSION, faces: {} });
    this.cache = cache && cache.version === CACHE_VERSION && cache.faces ? cache.faces : {};
  }

  userDirs() {
    return this.config.dirs.filter((dir) => {
      try {
        return fs.statSync(dir).isDirectory();
      } catch (err) {
        return false;
      }
    });
  }

  allDirs() {
    const list = [];
    const seen = new Set();
    const push = (dir) => {
      if (!dir) return;
      const norm = path.resolve(dir);
      if (seen.has(norm)) return;
      try {
        if (!fs.statSync(norm).isDirectory()) return;
      } catch (err) {
        return;
      }
      seen.add(norm);
      list.push(norm);
    };
    for (const dir of defaultFontDirs()) push(dir);
    for (const dir of this.config.dirs) push(dir);
    push(this.customDir);
    return list;
  }

  addDir(dir) {
    if (typeof dir !== 'string' || !dir.trim()) return { ok: false, error: '请填写文件夹路径' };
    let abs = path.resolve(dir.trim().replace(/^~/, os.homedir()));
    let st;
    try {
      st = fs.statSync(abs);
    } catch (err) {
      return { ok: false, error: '路径不存在：' + abs };
    }
    if (!st.isDirectory()) return { ok: false, error: '不是文件夹：' + abs };
    if (!this.config.dirs.includes(abs)) {
      this.config.dirs.push(abs);
      writeJson(this.configPath, this.config);
    }
    return { ok: true, dir: abs };
  }

  removeDir(dir) {
    const before = this.config.dirs.length;
    this.config.dirs = this.config.dirs.filter((d) => d !== dir);
    if (this.config.dirs.length !== before) writeJson(this.configPath, this.config);
    return { ok: true };
  }

  scan() {
    const started = Date.now();
    const files = [];
    const seenReal = new Set();
    for (const dir of this.allDirs()) walk(dir, 0, files, seenReal);
    const cache = {};
    const entries = [];
    const seenIds = new Set();
    for (const file of files) {
      let st;
      try {
        st = fs.statSync(file);
      } catch (err) {
        continue;
      }
      if (!st.isFile() || st.size < 512) continue;
      const key = file + '|' + st.size + '|' + Math.round(st.mtimeMs);
      let faces = this.cache[key];
      if (!faces) {
        faces = readFacesFile(file);
      }
      if (!faces || !faces.length) continue;
      cache[key] = faces.map((face) => ({
        index: face.index,
        family: face.family,
        subfamily: face.subfamily,
        fullName: face.fullName,
        cjk: face.cjk,
      }));
      const ext = path.extname(file).toLowerCase();
      const fileName = path.basename(file);
      const fallback = fileName.replace(/\.(ttf|otf|ttc|otc)$/i, '');
      const source = file.startsWith(this.customDir) ? 'upload' : this.config.dirs.includes(path.dirname(file)) || this.isUnderUserDir(file) ? 'user' : 'system';
      for (const face of cache[key]) {
        const id = hashId(file + '#' + face.index);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        entries.push({
          id,
          family: face.family || fallback,
          subfamily: face.subfamily || '',
          fullName: face.fullName || (face.family || fallback),
          cjk: Boolean(face.cjk),
          file,
          fileName,
          faceIndex: face.index,
          format: ext.replace('.', ''),
          collection: ext === '.ttc' || ext === '.otc',
          size: st.size,
          mtime: st.mtimeMs,
          source,
        });
      }
    }
    entries.sort((a, b) => {
      if (a.cjk !== b.cjk) return a.cjk ? -1 : 1;
      const fa = a.family.toLowerCase();
      const fb = b.family.toLowerCase();
      if (fa !== fb) return fa < fb ? -1 : 1;
      return a.subfamily < b.subfamily ? -1 : 1;
    });
    this.entries = entries;
    this.byId = new Map(entries.map((e) => [e.id, e]));
    this.cache = cache;
    this.scanInfo = { at: Date.now(), ms: Date.now() - started, files: files.length };
    writeJson(this.cachePath, { version: CACHE_VERSION, faces: cache });
    return this.stats();
  }

  isUnderUserDir(file) {
    for (const dir of this.config.dirs) {
      if (file.startsWith(dir + path.sep)) return true;
    }
    return false;
  }

  stats() {
    const cjk = this.entries.filter((e) => e.cjk).length;
    return {
      total: this.entries.length,
      cjk,
      files: this.scanInfo.files,
      ms: this.scanInfo.ms,
      at: this.scanInfo.at,
      dirs: this.allDirs(),
      userDirs: this.config.dirs,
      customDir: this.customDir,
      dataDir: this.dataDir,
      platform: process.platform,
    };
  }

  list() {
    return {
      fonts: this.entries.map((e) => ({
        id: e.id,
        family: e.family,
        subfamily: e.subfamily,
        fullName: e.fullName,
        cjk: e.cjk,
        source: e.source,
        format: e.format,
        collection: e.collection,
        faceIndex: e.faceIndex,
        size: e.size,
      })),
      stats: this.stats(),
    };
  }

  find(id) {
    return this.byId.get(id) || null;
  }

  faceBuffer(id) {
    const hit = this.extracted.get(id);
    if (hit) {
      this.extracted.delete(id);
      this.extracted.set(id, hit);
      return hit;
    }
    const entry = this.byId.get(id);
    if (!entry) return null;
    let fd;
    let buffer = null;
    try {
      fd = fs.openSync(entry.file, 'r');
      const faces = parseFaces(fd);
      const face = faces[entry.faceIndex] || faces[0];
      if (face) buffer = extractFace(fd, face);
    } catch (err) {
      buffer = null;
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch (err) {
          void err;
        }
      }
    }
    if (buffer) {
      this.extracted.set(id, buffer);
      while (this.extracted.size > 2) {
        const first = this.extracted.keys().next().value;
        this.extracted.delete(first);
      }
    }
    return buffer;
  }

  contentType(entry) {
    if (entry.format === 'otf') return 'font/otf';
    if (entry.format === 'ttc' || entry.format === 'otc') return 'font/collection';
    return 'font/ttf';
  }
}
