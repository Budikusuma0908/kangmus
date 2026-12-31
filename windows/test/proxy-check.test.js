'use strict';

// Uji logika v1.2 tanpa jaringan asli; semua contoh fiktif.
const assert = require('assert');
const { parseIpResponse, sanitizeErrorMessage, isValidIpv4 } = require('../src/proxy-check');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// Parsing respons cek IP
check('JSON ipify terbaca', () => {
  assert.strictEqual(parseIpResponse('{"ip":"203.0.113.7"}'), '203.0.113.7');
});

check('teks IP polos terbaca', () => {
  assert.strictEqual(parseIpResponse('203.0.113.7\n'), '203.0.113.7');
});

check('JSON terbungkus halaman browser terbaca', () => {
  assert.strictEqual(
    parseIpResponse('{"ip": "198.51.100.9"}'),
    '198.51.100.9'
  );
});

check('respons tanpa IP sah = null (fail-closed)', () => {
  assert.strictEqual(parseIpResponse(''), null);
  assert.strictEqual(parseIpResponse(null), null);
  assert.strictEqual(parseIpResponse('Proxy Authentication Required'), null);
  assert.strictEqual(parseIpResponse('{"ip":"999.1.1.1"}'), null);
});

check('isValidIpv4 menolak oktet tidak sah', () => {
  assert.strictEqual(isValidIpv4('203.0.113.7'), true);
  assert.strictEqual(isValidIpv4('203.0.113.256'), false);
  assert.strictEqual(isValidIpv4('203.0.113'), false);
  assert.strictEqual(isValidIpv4('bukan-ip'), false);
});

// Sanitasi pesan error
const fakeUser = 'pengguna-fiktif';
const fakePass = 'sandi-fiktif-123';

check('password tidak bocor di pesan error', () => {
  const err = new Error(`Gagal login proxy ${fakeUser}:${fakePass} ditolak`);
  const clean = sanitizeErrorMessage(err, [fakeUser, fakePass, `${fakeUser}:${fakePass}`]);
  assert.ok(!clean.includes(fakePass), 'password masih tampil');
  assert.ok(!clean.includes(fakeUser), 'username masih tampil');
  assert.match(clean, /\*\*\*/);
});

check('kredensial di URL dibersihkan', () => {
  const clean = sanitizeErrorMessage(
    `ERR_PROXY_CONNECTION_FAILED http://${fakeUser}:${fakePass}@203.0.113.7:6014`,
    []
  );
  assert.ok(!clean.includes(fakePass));
  assert.ok(!clean.includes(fakeUser));
  assert.match(clean, /ERR_PROXY_CONNECTION_FAILED/);
});

check('bentuk base64 kredensial dibersihkan', () => {
  const b64 = Buffer.from(`${fakeUser}:${fakePass}`, 'utf8').toString('base64');
  const clean = sanitizeErrorMessage(
    `Proxy-Authorization: Basic ${b64}`,
    [`${fakeUser}:${fakePass}`]
  );
  assert.ok(!clean.includes(b64), 'base64 kredensial masih tampil');
});

check('kode error Chromium dipertahankan untuk diagnosis', () => {
  const clean = sanitizeErrorMessage(
    new Error('Gagal memuat layanan cek IP lewat proxy: ERR_TUNNEL_CONNECTION_FAILED (kode -111).'),
    [fakeUser, fakePass]
  );
  assert.match(clean, /ERR_TUNNEL_CONNECTION_FAILED/);
  assert.match(clean, /-111/);
});

check('pesan kosong menjadi pesan jelas dan panjang dibatasi', () => {
  assert.match(sanitizeErrorMessage(null, []), /tidak dikenal/);
  const long = sanitizeErrorMessage('x'.repeat(1000), []);
  assert.ok(long.length <= 300);
});

console.log(`\n${passed} uji proxy-check lolos.`);
