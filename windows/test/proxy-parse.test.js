'use strict';

// Uji parsing baris proxy dengan contoh FIKTIF saja.
const assert = require('assert');
const { parseProxyLine, maskProxy } = require('../src/proxy-parse');

// Bentuk Webshare: ip:port:username:password
assert.deepStrictEqual(parseProxyLine('203.0.113.10:5803:contohuser:contohpass'), {
  host: '203.0.113.10',
  port: 5803,
  username: 'contohuser',
  password: 'contohpass',
});

// Spasi di ujung dibuang.
assert.deepStrictEqual(parseProxyLine('  198.51.100.7:8080:u:p  '), {
  host: '198.51.100.7',
  port: 8080,
  username: 'u',
  password: 'p',
});

// Password boleh mengandung titik dua.
assert.strictEqual(parseProxyLine('192.0.2.5:3128:user:pa:ss:word').password, 'pa:ss:word');

// Bentuk username:password@ip:port juga diterima.
assert.deepStrictEqual(parseProxyLine('contohuser:contohpass@203.0.113.10:5803'), {
  host: '203.0.113.10',
  port: 5803,
  username: 'contohuser',
  password: 'contohpass',
});

// Yang tidak valid harus ditolak.
for (const bad of [
  '',
  '   ',
  'hanya-ip',
  '203.0.113.10:5803:username', // tanpa password
  '203.0.113.10:bukanangka:user:pass',
  '203.0.113.10:0:user:pass',
  '203.0.113.10:70000:user:pass',
  '203.0.113.10:5803::pass',
  '203.0.113.10:5803:user:',
  '203.0.113.10: 5803:user:pass',
]) {
  assert.throws(() => parseProxyLine(bad), Error, `harus menolak: ${JSON.stringify(bad)}`);
}

// Masking tidak pernah menampilkan username/password.
assert.strictEqual(
  maskProxy({ host: '203.0.113.10', port: 5803, username: 'rahasia', password: 'rahasia' }),
  '203.0.113.10:5803'
);

console.log('proxy-parse: semua uji lolos');
