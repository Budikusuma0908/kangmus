'use strict';

const assert = require('assert');
const { allowPermissionRequest, allowPermissionCheck } = require('../src/permissions');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

check('muse.ai audio diizinkan (voice)', () => {
  assert.strictEqual(allowPermissionRequest('media', {
    requestingUrl: 'https://muse.ai/chat', mediaTypes: ['audio'],
  }), true);
  assert.strictEqual(allowPermissionCheck('media', 'https://muse.ai', { mediaType: 'audio' }), true);
});

check('muse.ai video ditolak, audio+video juga ditolak', () => {
  assert.strictEqual(allowPermissionRequest('media', {
    requestingUrl: 'https://muse.ai/chat', mediaTypes: ['video'],
  }), false);
  assert.strictEqual(allowPermissionRequest('media', {
    requestingUrl: 'https://muse.ai/chat', mediaTypes: ['audio', 'video'],
  }), false);
  assert.strictEqual(allowPermissionCheck('media', 'https://muse.ai', { mediaType: 'video' }), false);
});

check('situs lain audio ditolak, termasuk subdomain dan http', () => {
  for (const url of [
    'https://example.com/',
    'https://www.muse.ai/',
    'https://api.muse.ai/',
    'http://muse.ai/',
    'https://muse.ai.evil.com/',
  ]) {
    assert.strictEqual(allowPermissionRequest('media', {
      requestingUrl: url, mediaTypes: ['audio'],
    }), false, url);
    assert.strictEqual(allowPermissionCheck('media', url, { mediaType: 'audio' }), false, url);
  }
});

check('kamera/lokasi/notifikasi/display-capture ditolak di muse.ai', () => {
  for (const permission of ['geolocation', 'notifications', 'display-capture', 'mediaKeySystem', 'unknown']) {
    assert.strictEqual(allowPermissionRequest(permission, {
      requestingUrl: 'https://muse.ai/', mediaTypes: ['audio'],
    }), false, permission);
    assert.strictEqual(allowPermissionCheck(permission, 'https://muse.ai', { mediaType: 'audio' }), false, permission);
  }
});

check('details kosong/tidak dikenal ditolak', () => {
  assert.strictEqual(allowPermissionRequest('media', null), false);
  assert.strictEqual(allowPermissionRequest('media', { requestingUrl: 'https://muse.ai/' }), false);
  assert.strictEqual(allowPermissionRequest('media', { requestingUrl: 'bukan-url', mediaTypes: ['audio'] }), false);
  assert.strictEqual(allowPermissionCheck('media', 'https://muse.ai', null), false);
  assert.strictEqual(allowPermissionCheck('media', 'https://muse.ai', {}), false);
});

check('clipboard muse.ai diizinkan (salin teks tidak lagi failed to copy)', () => {
  for (const permission of ['clipboard-read', 'clipboard-sanitized-write']) {
    assert.strictEqual(allowPermissionRequest(permission, {
      requestingUrl: 'https://muse.ai/chat',
    }), true, permission);
    assert.strictEqual(allowPermissionCheck(permission, 'https://muse.ai', {}), true, permission);
    assert.strictEqual(allowPermissionCheck(permission, 'https://muse.ai', null), true, permission);
  }
});

check('clipboard situs lain ditolak, termasuk subdomain dan http', () => {
  for (const url of [
    'https://example.com/',
    'https://www.muse.ai/',
    'http://muse.ai/',
    'https://muse.ai.evil.com/',
  ]) {
    for (const permission of ['clipboard-read', 'clipboard-sanitized-write']) {
      assert.strictEqual(allowPermissionRequest(permission, { requestingUrl: url }), false, `${permission} ${url}`);
      assert.strictEqual(allowPermissionCheck(permission, url, {}), false, `${permission} ${url}`);
    }
  }
  assert.strictEqual(allowPermissionRequest('clipboard-sanitized-write', null), false);
  assert.strictEqual(allowPermissionRequest('clipboard-read', {}), false);
});

console.log(`\n${passed} uji permissions lolos.`);
