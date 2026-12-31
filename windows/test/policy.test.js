'use strict';

// Uji logika v1.1 tanpa jaringan asli; semua contoh fiktif.
const assert = require('assert');
const {
  MAX_PROXY_SLOTS,
  QUOTA_BYTES,
  validateProxyAssignment,
  monthKey,
  evaluateBudget,
  ipMatchesProxy,
  resolveProxyMatches,
  contentLengthBytes,
} = require('../src/policy');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const fake = (n) => ({ host: `203.0.113.${n}`, port: 5800 + n });

// Batas 10 slot
check('akun ke-11 ditolak saat 10 slot penuh', () => {
  const existing = Array.from({ length: MAX_PROXY_SLOTS }, (_, i) => ({
    accountId: `akun-${i}`,
    ...fake(i + 1),
  }));
  const result = validateProxyAssignment(existing, 'akun-baru', fake(99));
  assert.strictEqual(result.ok, false);
  assert.match(result.error, /Slot proxy penuh/);
});

check('slot ke-10 masih boleh', () => {
  const existing = Array.from({ length: 9 }, (_, i) => ({
    accountId: `akun-${i}`,
    ...fake(i + 1),
  }));
  assert.strictEqual(validateProxyAssignment(existing, 'akun-baru', fake(99)).ok, true);
});

check('mengganti proxy akun sendiri boleh walau slot penuh', () => {
  const existing = Array.from({ length: MAX_PROXY_SLOTS }, (_, i) => ({
    accountId: `akun-${i}`,
    ...fake(i + 1),
  }));
  assert.strictEqual(validateProxyAssignment(existing, 'akun-0', fake(99)).ok, true);
});

// Duplikat proxy
check('proxy sama untuk dua akun ditolak', () => {
  const existing = [{ accountId: 'akun-0', ...fake(1) }];
  const result = validateProxyAssignment(existing, 'akun-1', fake(1));
  assert.strictEqual(result.ok, false);
  assert.match(result.error, /sudah dipakai akun lain/);
});

check('host sama port beda boleh', () => {
  const existing = [{ accountId: 'akun-0', host: '203.0.113.1', port: 5801 }];
  const candidate = { host: '203.0.113.1', port: 5802 };
  assert.strictEqual(validateProxyAssignment(existing, 'akun-1', candidate).ok, true);
});

// Anggaran kuota
check('anggaran di bawah 70% aman', () => {
  const result = evaluateBudget({ bytes: QUOTA_BYTES * 0.5, resetOffset: 0 });
  assert.strictEqual(result.level, 'ok');
  assert.strictEqual(result.canOpenNewAccount, true);
});

check('peringatan 70% dan 85%', () => {
  assert.strictEqual(evaluateBudget({ bytes: QUOTA_BYTES * 0.7 }).level, 'warn70');
  assert.strictEqual(evaluateBudget({ bytes: QUOTA_BYTES * 0.85 }).level, 'warn85');
  assert.strictEqual(evaluateBudget({ bytes: QUOTA_BYTES * 0.85 }).canOpenNewAccount, true);
});

check('95% memblokir akun baru, reset manual membuka lagi', () => {
  const full = { bytes: QUOTA_BYTES * 0.96, resetOffset: 0 };
  assert.strictEqual(evaluateBudget(full).level, 'blocked');
  assert.strictEqual(evaluateBudget(full).canOpenNewAccount, false);
  const afterReset = { bytes: full.bytes, resetOffset: full.bytes };
  assert.strictEqual(evaluateBudget(afterReset).level, 'ok');
  assert.strictEqual(evaluateBudget(afterReset).canOpenNewAccount, true);
});

check('monthKey format YYYY-MM', () => {
  assert.strictEqual(monthKey(new Date(2026, 11, 31)), '2026-12');
  assert.strictEqual(monthKey(new Date(2027, 0, 1)), '2027-01');
});

// Kecocokan IP hasil tes
check('IP hasil tes sama dengan host proxy = cocok', () => {
  assert.strictEqual(ipMatchesProxy('203.0.113.7', { host: '203.0.113.7', port: 5803 }), true);
});

check('IP hasil tes beda = gagal (fail-closed)', () => {
  assert.strictEqual(ipMatchesProxy('198.51.100.9', { host: '203.0.113.7', port: 5803 }), false);
  assert.strictEqual(ipMatchesProxy('', { host: '203.0.113.7', port: 5803 }), false);
  assert.strictEqual(ipMatchesProxy('203.0.113.7', null), false);
});

// resolveProxy
check('resolveProxy sesuai proxy terpasang', () => {
  const proxy = { host: '203.0.113.7', port: 5803 };
  assert.strictEqual(resolveProxyMatches('PROXY 203.0.113.7:5803', proxy), true);
  assert.strictEqual(resolveProxyMatches('SOCKS5 203.0.113.7:5803', proxy), true);
  assert.strictEqual(resolveProxyMatches('SOCKS 203.0.113.7:5803', proxy), true);
});

check('resolveProxy DIRECT atau proxy lain = gagal', () => {
  const proxy = { host: '203.0.113.7', port: 5803 };
  assert.strictEqual(resolveProxyMatches('DIRECT', proxy), false);
  assert.strictEqual(resolveProxyMatches('PROXY 203.0.113.7:5803; DIRECT', proxy), false);
  assert.strictEqual(resolveProxyMatches('PROXY 198.51.100.9:5803', proxy), false);
  assert.strictEqual(resolveProxyMatches('', proxy), false);
});

// Content-Length
check('contentLengthBytes menjumlah header', () => {
  assert.strictEqual(contentLengthBytes({ 'Content-Length': ['1234'] }), 1234);
  assert.strictEqual(contentLengthBytes({ 'content-length': '500' }), 500);
  assert.strictEqual(contentLengthBytes({ 'x-lain': ['999'] }), 0);
  assert.strictEqual(contentLengthBytes(null), 0);
});

console.log(`\n${passed} uji policy lolos.`);
