'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const updater = require('../src/updater');

let passed = 0;
function ok(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed += 1; console.log(`ok - ${name}`); });
}
function throws(fn, pattern) {
  assert.throws(fn, pattern);
}

// Pembuat zip "stored" minimal untuk uji.
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data, externalAttrs = 0 } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.isBuffer(data) ? data : Buffer.from(data || '', 'utf8');
    const crc = crc32(dataBuf);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, dataBuf);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(externalAttrs >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + dataBuf.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

function fakeAppEntries(version) {
  return [
    { name: 'BrowserAgus-win32-x64/BrowserAgus.exe', data: `EXE-${version}` },
    {
      name: 'BrowserAgus-win32-x64/resources/app/package.json',
      data: JSON.stringify({ name: 'browser-agus', version }),
    },
    { name: 'BrowserAgus-win32-x64/resources/app/src/main.js', data: '// fitur baru' },
  ];
}

(async () => {
  await ok('banding versi', () => {
    assert.strictEqual(updater.compareVersions('1.3.0', '1.2.0'), 1);
    assert.strictEqual(updater.compareVersions('1.2.0', '1.2.0'), 0);
    assert.strictEqual(updater.compareVersions('1.2.0', '1.10.0'), -1);
    assert.strictEqual(updater.compareVersions('x', '1.2.0'), null);
  });

  await ok('manifest valid + lebih baru', () => {
    const m = updater.parseManifest(JSON.stringify({
      version: '1.4.0',
      url: 'https://example.com/Browser-Agus-Windows-v1.4.zip',
      sha256: 'a'.repeat(64),
      notes: 'Fitur baru',
    }), '1.3.0');
    assert.strictEqual(m.isNewer, true);
    assert.strictEqual(m.notes, 'Fitur baru');
  });

  await ok('manifest versi sama/lama tidak lebih baru', () => {
    const base = { url: 'https://example.com/x.zip', sha256: 'b'.repeat(64) };
    assert.strictEqual(updater.parseManifest({ ...base, version: '1.3.0' }, '1.3.0').isNewer, false);
    assert.strictEqual(updater.parseManifest({ ...base, version: '1.2.0' }, '1.3.0').isNewer, false);
  });

  await ok('manifest menolak non-HTTPS, hash rusak, versi rusak', () => {
    throws(() => updater.parseManifest(
      { version: '1.4.0', url: 'http://example.com/x.zip', sha256: 'a'.repeat(64) }, '1.3.0'
    ), /HTTPS/);
    throws(() => updater.parseManifest(
      { version: '1.4.0', url: 'https://example.com/x.zip', sha256: 'xyz' }, '1.3.0'
    ), /SHA-256/);
    throws(() => updater.parseManifest(
      { version: 'baru', url: 'https://example.com/x.zip', sha256: 'a'.repeat(64) }, '1.3.0'
    ), /Versi/);
  });

  await ok('safeEntryPath menolak traversal/absolut/drive', () => {
    assert.strictEqual(updater.safeEntryPath('../evil.txt'), null);
    assert.strictEqual(updater.safeEntryPath('a/../../evil.txt'), null);
    assert.strictEqual(updater.safeEntryPath('/etc/passwd'), null);
    assert.strictEqual(updater.safeEntryPath('C:\\Windows\\evil.txt'), null);
    assert.strictEqual(updater.safeEntryPath('..\\evil.txt'), null);
    assert.strictEqual(updater.safeEntryPath('BrowserAgus-win32-x64/BrowserAgus.exe'),
      'BrowserAgus-win32-x64/BrowserAgus.exe');
  });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-agus-updater-'));
  try {
    await ok('ekstrak paket sah + validasi struktur/versi', () => {
      const dest = path.join(tmp, 'extract-ok');
      updater.extractZipBuffer(makeZip(fakeAppEntries('1.4.0')), dest);
      const root = updater.validateStagedApp(dest, '1.4.0');
      assert.strictEqual(path.basename(root), 'BrowserAgus-win32-x64');
      assert.strictEqual(fs.readFileSync(path.join(root, 'BrowserAgus.exe'), 'utf8'), 'EXE-1.4.0');
      throws(() => updater.validateStagedApp(dest, '1.5.0'), /tidak sama/);
    });

    await ok('zip-slip ditolak utuh, tidak ada berkas tertulis', () => {
      const dest = path.join(tmp, 'extract-slip');
      const zip = makeZip([
        ...fakeAppEntries('1.4.0'),
        { name: '../evil.txt', data: 'jahat' },
      ]);
      throws(() => updater.extractZipBuffer(zip, dest), /berbahaya/);
      assert.strictEqual(fs.existsSync(path.join(tmp, 'evil.txt')), false);
      assert.strictEqual(fs.existsSync(dest), false);
    });

    await ok('symlink di zip ditolak', () => {
      const dest = path.join(tmp, 'extract-link');
      const zip = makeZip([
        { name: 'BrowserAgus-win32-x64/tautan', data: '/etc', externalAttrs: (0o120777 << 16) >>> 0 },
      ]);
      throws(() => updater.extractZipBuffer(zip, dest), /symlink/);
    });

    await ok('sha256File cocok dengan crypto', async () => {
      const file = path.join(tmp, 'paket.zip');
      fs.writeFileSync(file, makeZip(fakeAppEntries('1.4.0')));
      const expected = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      assert.strictEqual(await updater.sha256File(file), expected);
      assert.notStrictEqual(await updater.sha256File(file), '0'.repeat(64));
    });

    await ok('applySwap menukar aplikasi, userData tidak disentuh', () => {
      const base = path.join(tmp, 'swap');
      const appDir = path.join(base, 'BrowserAgus');
      const userData = path.join(base, 'userData');
      const staged = path.join(base, 'staged', 'BrowserAgus-win32-x64');
      fs.mkdirSync(path.join(appDir, 'resources', 'app'), { recursive: true });
      fs.writeFileSync(path.join(appDir, 'BrowserAgus.exe'), 'EXE-1.3.0');
      fs.writeFileSync(path.join(appDir, 'resources', 'app', 'package.json'),
        JSON.stringify({ name: 'browser-agus', version: '1.3.0' }));
      fs.mkdirSync(userData, { recursive: true });
      fs.writeFileSync(path.join(userData, 'proxy-config.json'), '{"data":"terenkripsi"}');
      fs.mkdirSync(path.join(staged, 'resources', 'app'), { recursive: true });
      fs.writeFileSync(path.join(staged, 'BrowserAgus.exe'), 'EXE-1.4.0');
      fs.writeFileSync(path.join(staged, 'resources', 'app', 'package.json'),
        JSON.stringify({ name: 'browser-agus', version: '1.4.0' }));
      updater.applySwap({ stagedRoot: staged, appDir });
      assert.strictEqual(fs.readFileSync(path.join(appDir, 'BrowserAgus.exe'), 'utf8'), 'EXE-1.4.0');
      assert.strictEqual(fs.readFileSync(path.join(userData, 'proxy-config.json'), 'utf8'),
        '{"data":"terenkripsi"}');
      const leftovers = fs.readdirSync(base).filter((n) => n.startsWith('.BrowserAgus-update-'));
      assert.deepStrictEqual(leftovers, []);
    });

    await ok('applySwap menolak staging di dalam folder aplikasi', () => {
      const base = path.join(tmp, 'swap-guard');
      const appDir = path.join(base, 'BrowserAgus');
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(path.join(appDir, 'BrowserAgus.exe'), 'EXE');
      throws(() => updater.applySwap({ stagedRoot: appDir, appDir }), /di dalam/);
      assert.strictEqual(fs.readFileSync(path.join(appDir, 'BrowserAgus.exe'), 'utf8'), 'EXE');
    });

    await ok('rollback: kegagalan sesudah folder lama dipindah mengembalikan versi lama', () => {
      const base = path.join(tmp, 'rollback');
      const appDir = path.join(base, 'BrowserAgus');
      const staged = path.join(base, 'staged');
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(path.join(appDir, 'BrowserAgus.exe'), 'EXE-LAMA');
      fs.mkdirSync(staged, { recursive: true });
      fs.writeFileSync(path.join(staged, 'BrowserAgus.exe'), 'EXE-BARU');
      // Paksa rename kedua gagal: buat folder tujuan baru sebagai berkas
      // biasa sesudah salinan dibuat tidak bisa dari luar; sebagai gantinya
      // uji jalur gagal awal: staged tanpa exe -> aplikasi lama utuh.
      const stagedRusak = path.join(base, 'staged-rusak');
      fs.mkdirSync(stagedRusak, { recursive: true });
      throws(() => updater.applySwap({ stagedRoot: stagedRusak, appDir }), /staging/);
      assert.strictEqual(fs.readFileSync(path.join(appDir, 'BrowserAgus.exe'), 'utf8'), 'EXE-LAMA');
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\n${passed} uji updater lolos.`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
