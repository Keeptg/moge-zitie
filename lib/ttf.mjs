import fs from 'node:fs';

function readAt(fd, position, length) {
  if (length <= 0) return Buffer.alloc(0);
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = fs.readSync(fd, buf, got, length - got, position + got);
    if (n <= 0) break;
    got += n;
  }
  return buf.subarray(0, got);
}

function utf16be(buf, start, len) {
  let s = '';
  const end = Math.min(start + len, buf.length);
  for (let i = start; i + 1 < end; i += 2) {
    const code = (buf[i] << 8) | buf[i + 1];
    if (code !== 0) s += String.fromCharCode(code);
  }
  return s;
}

function cleanName(s) {
  if (!s) return '';
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c < 32 || c === 127) continue;
    out += ch;
  }
  return out.trim().slice(0, 120);
}

function readNames(fd, table) {
  const len = Math.min(table.length, 600000);
  const buf = readAt(fd, table.offset, len);
  if (buf.length < 6) return { family: '', subfamily: '', fullName: '' };
  const count = buf.readUInt16BE(2);
  const stringOffset = buf.readUInt16BE(4);
  const best = new Map();
  const max = Math.min(count, 400);
  for (let i = 0; i < max; i++) {
    const p = 6 + i * 12;
    if (p + 12 > buf.length) break;
    const platform = buf.readUInt16BE(p);
    const encoding = buf.readUInt16BE(p + 2);
    const lang = buf.readUInt16BE(p + 4);
    const nameID = buf.readUInt16BE(p + 6);
    const nameLen = buf.readUInt16BE(p + 8);
    const nameOff = buf.readUInt16BE(p + 10);
    if (nameID !== 1 && nameID !== 2 && nameID !== 4 && nameID !== 6 && nameID !== 16 && nameID !== 17) continue;
    if (nameLen === 0 || nameLen > 3000) continue;
    const start = stringOffset + nameOff;
    if (start + nameLen > buf.length) continue;
    let value = '';
    let score = 0;
    if (platform === 0 || platform === 3) {
      value = utf16be(buf, start, nameLen);
      score += 100;
      if (platform === 3 && encoding === 1) score += 5;
    } else if (platform === 1) {
      if (encoding !== 0) continue;
      value = buf.toString('latin1', start, start + nameLen);
      score += 40;
    } else {
      continue;
    }
    if (lang === 0x409) score += 10;
    if (lang === 0x804) score += 25;
    if (lang === 0x404) score += 20;
    const prev = best.get(nameID);
    if (!prev || score > prev.score) best.set(nameID, { score, value: cleanName(value) });
  }
  const pick = (id) => {
    const hit = best.get(id);
    return hit ? hit.value : '';
  };
  return {
    family: pick(16) || pick(1) || '',
    subfamily: pick(17) || pick(2) || '',
    fullName: pick(4) || pick(6) || '',
  };
}

function cmap4Has(buf, cp) {
  const segCountX2 = buf.readUInt16BE(6);
  if (!segCountX2) return false;
  const segCount = segCountX2 / 2;
  const endBase = 14;
  if (endBase + segCount * 2 > buf.length) return false;
  const startBase = endBase + segCount * 2 + 2;
  const deltaBase = startBase + segCount * 2;
  const rangeBase = deltaBase + segCount * 2;
  if (rangeBase + segCount * 2 > buf.length) return false;
  for (let i = 0; i < segCount; i++) {
    const end = buf.readUInt16BE(endBase + i * 2);
    if (cp > end) continue;
    const start = buf.readUInt16BE(startBase + i * 2);
    if (cp < start) return false;
    const delta = buf.readInt16BE(deltaBase + i * 2);
    const ro = buf.readUInt16BE(rangeBase + i * 2);
    if (ro === 0) {
      return ((cp + delta) & 0xffff) !== 0;
    }
    const addr = rangeBase + i * 2 + ro + (cp - start) * 2;
    if (addr + 2 > buf.length) return false;
    const gid = buf.readUInt16BE(addr);
    if (gid === 0) return false;
    return ((gid + delta) & 0xffff) !== 0;
  }
  return false;
}

function cmap12Has(buf, cp) {
  const nGroups = buf.readUInt32BE(12);
  if (nGroups > 200000) return false;
  let lo = 0;
  let hi = nGroups - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = 16 + mid * 12;
    if (p + 12 > buf.length) return false;
    const start = buf.readUInt32BE(p);
    const end = buf.readUInt32BE(p + 4);
    if (cp < start) hi = mid - 1;
    else if (cp > end) lo = mid + 1;
    else return true;
  }
  return false;
}

function hasCjk(fd, cmapTable) {
  if (cmapTable.length < 4 || cmapTable.length > 4000000) return false;
  const head = readAt(fd, cmapTable.offset, Math.min(cmapTable.length, 4 + 8 * 64));
  if (head.length < 4) return false;
  const n = head.readUInt16BE(2);
  if (!n) return false;
  const candidates = [];
  for (let i = 0; i < n; i++) {
    const p = 4 + i * 8;
    if (p + 8 > head.length) break;
    const platform = head.readUInt16BE(p);
    const encoding = head.readUInt16BE(p + 2);
    const offset = head.readUInt32BE(p + 4);
    const prefer = platform === 3 && encoding === 10 ? 3 : platform === 3 && encoding === 1 ? 2 : platform === 0 ? 1 : 0;
    if (prefer > 0) candidates.push({ prefer, offset });
  }
  candidates.sort((a, b) => b.prefer - a.prefer);
  for (const cand of candidates) {
    let fmtBuf = readAt(fd, cmapTable.offset + cand.offset, 8);
    if (fmtBuf.length < 4) continue;
    const format = fmtBuf.readUInt16BE(0);
    let length = 0;
    if (format === 4) length = fmtBuf.readUInt16BE(2);
    else if (format === 12 || format === 13) length = fmtBuf.readUInt32BE(4);
    else continue;
    if (length < 8 || length > cmapTable.length) continue;
    const buf = readAt(fd, cmapTable.offset + cand.offset, length);
    const samples = [0x4e00, 0x6c38, 0x5b57];
    let hits = 0;
    for (const cp of samples) {
      const ok = format === 4 ? cmap4Has(buf, cp) : cmap12Has(buf, cp);
      if (ok) hits += 1;
    }
    if (hits >= 2) return true;
  }
  return false;
}

function parseFace(fd, faceOffset, index) {
  const h = readAt(fd, faceOffset, 12);
  if (h.length < 12) throw new Error('short sfnt header');
  const sfnt = h.toString('latin1', 0, 4);
  const numTables = h.readUInt16BE(4);
  if (!numTables || numTables > 1024) throw new Error('bad table count');
  const dir = readAt(fd, faceOffset + 12, numTables * 16);
  if (dir.length < numTables * 16) throw new Error('short table dir');
  const tables = new Map();
  for (let i = 0; i < numTables; i++) {
    const p = i * 16;
    const tag = dir.toString('latin1', p, p + 4);
    const offset = dir.readUInt32BE(p + 8);
    const length = dir.readUInt32BE(p + 12);
    if (length > 0 && offset > 0) tables.set(tag, { offset, length });
  }
  const nameTable = tables.get('name');
  let names = { family: '', subfamily: '', fullName: '' };
  if (nameTable) {
    try {
      names = readNames(fd, nameTable);
    } catch (err) {
      names = { family: '', subfamily: '', fullName: '' };
    }
  }
  let cjk = false;
  const cmapTable = tables.get('cmap');
  if (cmapTable) {
    try {
      cjk = hasCjk(fd, cmapTable);
    } catch (err) {
      cjk = false;
    }
  }
  const family = cleanName(names.family);
  const subfamily = cleanName(names.subfamily);
  return {
    index,
    sfnt,
    faceOffset,
    numTables,
    tables,
    family,
    subfamily,
    fullName: cleanName(names.fullName) || cleanName(family + ' ' + subfamily),
    cjk,
  };
}

export function parseFaces(fd) {
  const head = readAt(fd, 0, 12);
  if (head.length < 12) return [];
  const tag = head.toString('latin1', 0, 4);
  const offsets = [];
  if (tag === 'ttcf') {
    const num = head.readUInt32BE(8);
    if (!num || num > 256) return [];
    const raw = readAt(fd, 12, num * 4);
    for (let i = 0; i < num && i * 4 + 4 <= raw.length; i++) offsets.push(raw.readUInt32BE(i * 4));
  } else {
    offsets.push(0);
  }
  const faces = [];
  for (const off of offsets) {
    try {
      faces.push(parseFace(fd, off, faces.length));
    } catch (err) {
      continue;
    }
  }
  return faces;
}

export function extractFace(fd, face) {
  const entries = Array.from(face.tables.entries());
  let total = 12 + entries.length * 16;
  for (const pair of entries) {
    total += (pair[1].length + 3) & ~3;
  }
  const out = Buffer.alloc(total);
  const header = readAt(fd, face.faceOffset, 12);
  header.copy(out, 0);
  let dataPos = 12 + entries.length * 16;
  for (let i = 0; i < entries.length; i++) {
    const tag = entries[i][0];
    const table = entries[i][1];
    const rec = 12 + i * 16;
    out.write(tag, rec, 4, 'latin1');
    out.writeUInt32BE(0, rec + 4);
    out.writeUInt32BE(dataPos, rec + 8);
    out.writeUInt32BE(table.length, rec + 12);
    const body = readAt(fd, table.offset, table.length);
    body.copy(out, dataPos);
    dataPos += (table.length + 3) & ~3;
  }
  return out;
}
