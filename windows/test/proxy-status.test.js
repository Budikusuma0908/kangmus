'use strict';

const assert = require('node:assert/strict');
const { proxyStatusFor } = require('../src/renderer/proxy-status');

let passed = 0;
function check(name, account, color, label) {
  assert.deepEqual(proxyStatusFor(account), { color, label }, name);
  passed += 1;
}

check('terhubung hijau',
  { proxyConfigured: true, gateOpen: true, blocked: false, test: { status: 'ok' } },
  'green', 'Terhubung');
check('tes gagal merah',
  { proxyConfigured: true, gateOpen: false, blocked: false, test: { status: 'fail' } },
  'red', 'Gagal');
check('blocked merah walau tes lama ok',
  { proxyConfigured: true, gateOpen: false, blocked: true, test: { status: 'ok' } },
  'red', 'Gagal');
check('tanpa proxy putih',
  { proxyConfigured: false, gateOpen: false, blocked: false, standby: false, test: { status: 'untested' } },
  'white', 'Belum terhubung');
check('standby putih',
  { proxyConfigured: false, gateOpen: false, blocked: false, standby: true, test: { status: 'untested' } },
  'white', 'Belum terhubung');
check('belum dites putih',
  { proxyConfigured: true, gateOpen: false, blocked: false, test: { status: 'untested' } },
  'white', 'Belum terhubung');
check('sedang mengetes putih',
  { proxyConfigured: true, gateOpen: false, blocked: false, test: { status: 'testing' } },
  'white', 'Belum terhubung');
check('tes ok tetapi gate tertutup putih',
  { proxyConfigured: true, gateOpen: false, blocked: false, test: { status: 'ok' } },
  'white', 'Belum terhubung');

console.log(`proxy-status: ${passed} uji lolos`);
