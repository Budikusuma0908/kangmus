'use strict';

// Updater Browser Agus (Windows portable).
//
// Alur: manifest HTTPS -> unduh zip versi baru ke staging di userData ->
// verifikasi SHA-256 + struktur paket -> ekstrak aman (anti zip-slip) ->
// helper (exe versi baru dari folder staging) menunggu aplikasi keluar,
// menukar folder aplikasi dengan backup + rollback bila gagal.
// Folder userData (proxy terenkripsi, session/login, budget) TIDAK pernah
// disentuh updater.

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const zlib = require('zlib');

const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_PACKAGE_BYTES = 700 * 1024 * 1024;
const MAX_ENTRIES = 20000;
const MAX_TOTAL_UNCOMPRESSED = 2 * 1024 * 1024 * 1024;

function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function isHttpsUrl(u) {
  try {
    return new URL(String(u)).protocol === 'https:';
  } catch (_) {
    return false;
  }
}

// Manifest: { version, url, sha256, notes }
function parseManifest(raw, currentVersion) {
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (_) {
    throw new Error('Manifest update bukan JSON yang valid.');
  }
  if (!data || typeof data !== 'object') throw new Error('Manifest update kosong.');
  const version = String(data.version || '').trim();
  if (!parseVersion(version)) throw new Error(`Versi di manifest tidak valid: ${version || '(kosong)'}`);
  if (!isHttpsUrl(data.url)) throw new Error('URL paket update wajib HTTPS.');
  const sha256 = String(data.sha256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('SHA-256 di manifest tidak valid.');
  const cmp = compareVersions(version, currentVersion);
  if (cmp === null) throw new Error('Versi aplikasi sekarang tidak valid.');
  return {
    version,
    url: String(data.url),
    sha256,
    notes: typeof data.notes === 'string' ? data.notes.slice(0, 2000) : '',
    isNewer: cmp > 0,
  };
}

// Nama entri zip aman bila relatif, tanpa "..", tanpa drive/absolut,
// tanpa backslash traversal. Mengembalikan path relatif ternormalisasi
// (pemisah "/") atau null bila berbahaya.
function safeEntryPath(name) {
  if (!name || typeof name !== 'string') return null;
  const normalized = name.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;
  const parts = normalized.split('/').filter((p) => p !== '' && p !== '.');
  if (parts.length === 0) return null;
  if (parts.some((p) => p === '..')) return null;
  return parts.join('/');
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function httpsGetBuffer(url, maxBytes, timeoutMs = 30000, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (!isHttpsUrl(url)) return reject(new Error('URL wajib HTTPS.'));
    const req = https.get(url, { headers: { 'User-Agent': 'BrowserAgus-Updater' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects >= 3) return reject(new Error('Terlalu banyak pengalihan unduhan.'));
        const next = new URL(res.headers.location, url).toString();
        if (!isHttpsUrl(next)) return reject(new Error('Pengalihan unduhan bukan HTTPS.'));
        return resolve(httpsGetBuffer(next, maxBytes, timeoutMs, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Server update menjawab HTTP ${res.statusCode}.`));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          req.destroy(new Error('Berkas update melebihi batas ukuran.'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Unduhan update kehabisan waktu.')));
    req.on('error', reject);
  });
}

function httpsDownloadToFile(url, destPath, maxBytes, timeoutMs = 10 * 60 * 1000, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (!isHttpsUrl(url)) return reject(new Error('URL paket wajib HTTPS.'));
    const req = https.get(url, { headers: { 'User-Agent': 'BrowserAgus-Updater' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects >= 3) return reject(new Error('Terlalu banyak pengalihan unduhan.'));
        const next = new URL(res.headers.location, url).toString();
        if (!isHttpsUrl(next)) return reject(new Error('Pengalihan unduhan bukan HTTPS.'));
        return resolve(httpsDownloadToFile(next, destPath, maxBytes, timeoutMs, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Server paket update menjawab HTTP ${res.statusCode}.`));
      }
      const declared = Number(res.headers['content-length'] || 0);
      if (declared > maxBytes) {
        res.resume();
        return reject(new Error('Paket update melebihi batas ukuran.'));
      }
      let total = 0;
      const out = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          req.destroy(new Error('Paket update melebihi batas ukuran.'));
          out.destroy();
        }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(total)));
      out.on('error', reject);
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Unduhan paket update kehabisan waktu.')));
    req.on('error', reject);
  });
}

// --- Pembaca zip minimal (store + deflate), anti zip-slip & symlink ---

function readZipEntries(buffer) {
  // Cari End Of Central Directory.
  let eocd = -1;
  const minPos = Math.max(0, buffer.length - 22 - 65536);
  for (let i = buffer.length - 22; i >= minPos; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Paket update bukan berkas zip yang valid.');
  const count = buffer.readUInt16LE(eocd + 10);
  if (count > MAX_ENTRIES) throw new Error('Paket update berisi terlalu banyak berkas.');
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  let totalUncompressed = 0;
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Struktur zip paket update rusak.');
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const externalAttrs = buffer.readUInt32LE(offset + 38);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLen);
    if (flags & 0x1) throw new Error('Paket update terenkripsi tidak didukung.');
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('Paket update zip64 tidak didukung.');
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) throw new Error('Paket update terlalu besar sesudah diekstrak.');
    entries.push({ name, method, compressedSize, uncompressedSize, externalAttrs, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipBuffer(buffer, destDir) {
  const entries = readZipEntries(buffer);
  // Validasi semua nama dulu sebelum menulis apa pun (zip-slip = tolak utuh).
  const plan = [];
  for (const entry of entries) {
    const isDir = entry.name.endsWith('/') || entry.name.endsWith('\\');
    const safe = safeEntryPath(entry.name);
    if (!safe) throw new Error(`Paket update berisi path berbahaya: ${entry.name}`);
    const unixMode = (entry.externalAttrs >>> 16) & 0xffff;
    if ((unixMode & 0o170000) === 0o120000) throw new Error(`Paket update berisi symlink: ${entry.name}`);
    plan.push({ ...entry, safe, isDir });
  }
  fs.mkdirSync(destDir, { recursive: true });
  const destRoot = path.resolve(destDir);
  for (const entry of plan) {
    const target = path.resolve(destRoot, ...entry.safe.split('/'));
    if (target !== destRoot && !target.startsWith(destRoot + path.sep)) {
      throw new Error(`Paket update berisi path berbahaya: ${entry.name}`);
    }
    if (entry.isDir) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    if (buffer.readUInt32LE(entry.localOffset) !== 0x04034b50) throw new Error('Struktur zip paket update rusak.');
    const localNameLen = buffer.readUInt16LE(entry.localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(entry.localOffset + 28);
    const dataStart = entry.localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buffer.subarray(dataStart, dataStart + entry.compressedSize);
    let data;
    if (entry.method === 0) data = Buffer.from(compressed);
    else if (entry.method === 8) data = zlib.inflateRawSync(compressed);
    else throw new Error(`Metode kompresi zip tidak didukung: ${entry.method}`);
    if (data.length !== entry.uncompressedSize) throw new Error(`Berkas rusak di paket update: ${entry.name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  return plan.map((e) => e.safe);
}

// Cari root aplikasi di hasil ekstrak: BrowserAgus.exe di root, atau di
// satu folder teratas (mis. BrowserAgus-win32-x64/BrowserAgus.exe).
function findAppRoot(extractDir) {
  if (fs.existsSync(path.join(extractDir, 'BrowserAgus.exe'))) return extractDir;
  const children = fs.readdirSync(extractDir, { withFileTypes: true })
    .filter((d) => d.isDirectory());
  for (const child of children) {
    const candidate = path.join(extractDir, child.name);
    if (fs.existsSync(path.join(candidate, 'BrowserAgus.exe'))) return candidate;
  }
  return null;
}

// Validasi struktur paket + versi di resources/app/package.json sama
// dengan versi manifest. Mengembalikan root aplikasi.
function validateStagedApp(extractDir, expectedVersion) {
  const root = findAppRoot(extractDir);
  if (!root) throw new Error('Paket update tidak berisi BrowserAgus.exe.');
  const pkgPath = path.join(root, 'resources', 'app', 'package.json');
  if (!fs.existsSync(pkgPath)) throw new Error('Paket update tidak berisi resources/app/package.json.');
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch (_) {
    throw new Error('package.json di paket update rusak.');
  }
  if (pkg.name !== 'browser-agus') throw new Error('Paket update bukan Browser Agus.');
  if (expectedVersion && pkg.version !== expectedVersion) {
    throw new Error(`Versi paket (${pkg.version}) tidak sama dengan manifest (${expectedVersion}).`);
  }
  return root;
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
    // Symlink dan jenis lain diabaikan: paket resmi tidak memuatnya.
  }
}

function removeDirSync(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

// Tukar folder aplikasi dengan versi staging. Backup versi lama dibuat
// sebagai folder saudara; gagal di tengah = rollback. userData tidak
// disentuh sama sekali (folder berbeda, di luar appDir).
function applySwap({ stagedRoot, appDir }) {
  const resolvedApp = path.resolve(appDir);
  const resolvedStaged = path.resolve(stagedRoot);
  if (!fs.existsSync(path.join(resolvedApp, 'BrowserAgus.exe'))) {
    throw new Error('Folder aplikasi sekarang tidak berisi BrowserAgus.exe; update dibatalkan.');
  }
  if (!fs.existsSync(path.join(resolvedStaged, 'BrowserAgus.exe'))) {
    throw new Error('Folder staging tidak berisi BrowserAgus.exe; update dibatalkan.');
  }
  if (resolvedStaged === resolvedApp || resolvedStaged.startsWith(resolvedApp + path.sep)) {
    throw new Error('Folder staging tidak boleh di dalam folder aplikasi.');
  }
  const parent = path.dirname(resolvedApp);
  const stamp = Date.now();
  const newDir = path.join(parent, `.BrowserAgus-update-new-${stamp}`);
  const backupDir = path.join(parent, `.BrowserAgus-update-backup-${stamp}`);
  // Salin dulu ke folder saudara (volume sama) agar penukaran sesudahnya
  // hanya rename cepat.
  copyDirSync(resolvedStaged, newDir);
  let oldMoved = false;
  try {
    fs.renameSync(resolvedApp, backupDir);
    oldMoved = true;
    fs.renameSync(newDir, resolvedApp);
    if (!fs.existsSync(path.join(resolvedApp, 'BrowserAgus.exe'))) {
      throw new Error('BrowserAgus.exe hilang sesudah penukaran.');
    }
  } catch (err) {
    // Rollback: kembalikan versi lama.
    try { removeDirSync(resolvedApp); } catch (_) { /* abaikan */ }
    if (oldMoved && fs.existsSync(backupDir)) {
      try { fs.renameSync(backupDir, resolvedApp); } catch (_) { /* abaikan */ }
    }
    try { removeDirSync(newDir); } catch (_) { /* abaikan */ }
    throw err;
  }
  removeDirSync(backupDir);
  return { appDir: resolvedApp };
}

function waitForPidExit(pid, timeoutMs = 120000) {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch (err) {
        alive = err && err.code === 'EPERM';
      }
      if (!alive) return resolve(true);
      if (Date.now() - started > timeoutMs) return resolve(false);
      setTimeout(tick, 300);
    };
    tick();
  });
}

module.exports = {
  MAX_MANIFEST_BYTES,
  MAX_PACKAGE_BYTES,
  parseVersion,
  compareVersions,
  isHttpsUrl,
  parseManifest,
  safeEntryPath,
  sha256File,
  httpsGetBuffer,
  httpsDownloadToFile,
  readZipEntries,
  extractZipBuffer,
  findAppRoot,
  validateStagedApp,
  copyDirSync,
  applySwap,
  waitForPidExit,
};
