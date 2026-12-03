const loaded = new Map();
const pinned = new Set();
const queue = [];
const loading = new Map();
let active = 0;
const MAX_ACTIVE = 4;
const MAX_CACHE = 90;
let cache = { fonts: [], stats: null };

export function familyName(id) {
  return 'mz' + id;
}

export async function fetchFonts() {
  const res = await fetch('/api/fonts', { cache: 'no-store' });
  if (!res.ok) throw new Error('字体库接口不可用（' + res.status + '）');
  const data = await res.json();
  cache.fonts = Array.isArray(data.fonts) ? data.fonts : [];
  cache.stats = data.stats || null;
  return cache;
}

export function allFonts() {
  return cache.fonts;
}

export function stats() {
  return cache.stats;
}

export function findFont(id) {
  return cache.fonts.find((f) => f.id === id) || null;
}

export function pinFont(id) {
  pinned.clear();
  if (id) pinned.add(id);
}

export function ensureFont(id, pin) {
  if (!id) return Promise.resolve(null);
  if (pin) pinned.add(id);
  const hit = loaded.get(id);
  if (hit) {
    loaded.delete(id);
    loaded.set(id, hit);
    return Promise.resolve(hit.family);
  }
  const pending = loading.get(id);
  if (pending) return pending;
  const promise = new Promise((resolve) => {
    queue.push({ id, resolve });
    pump();
  });
  loading.set(id, promise);
  promise.then(() => loading.delete(id), () => loading.delete(id));
  return promise;
}

function pump() {
  while (active < MAX_ACTIVE && queue.length) {
    const job = queue.shift();
    active += 1;
    const family = familyName(job.id);
    let face;
    try {
      face = new FontFace(family, 'url(/api/font/' + job.id + ')');
    } catch (err) {
      active -= 1;
      job.resolve(null);
      continue;
    }
    face.load().then((loadedFace) => {
      document.fonts.add(loadedFace);
      loaded.set(job.id, { family, face: loadedFace, at: Date.now() });
      evict();
      job.resolve(family);
    }).catch(() => {
      job.resolve(null);
    }).finally(() => {
      active -= 1;
      pump();
    });
  }
}

function evict() {
  if (loaded.size <= MAX_CACHE) return;
  for (const pair of Array.from(loaded.entries())) {
    if (loaded.size <= MAX_CACHE) break;
    const id = pair[0];
    const rec = pair[1];
    if (pinned.has(id)) continue;
    try {
      document.fonts.delete(rec.face);
    } catch (err) {
      void err;
    }
    loaded.delete(id);
  }
}
