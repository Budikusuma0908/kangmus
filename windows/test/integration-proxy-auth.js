'use strict';

// Uji integrasi lokal v1.2 (dijalankan manual dengan Electron, bukan bagian
// dari `npm test`): proxy HTTP fiktif di localhost yang mewajibkan
// username/password, lalu loadIpCheckPage memuat URL cek IP lewat proxy itu
// dengan jendela tersembunyi. Membuktikan event app 'login' terpicu dan
// autentikasi proxy terkirim — jalur yang gagal di v1.1 karena session.fetch
// tidak mempunyai webContents. Semua kredensial di sini fiktif.

const http = require('http');
const { app, BrowserWindow, session } = require('electron');
const { loadIpCheckPage } = require('../src/ip-check-window');
const { parseIpResponse } = require('../src/proxy-check');

const FAKE_USER = 'pengguna-fiktif';
const FAKE_PASS = 'sandi-fiktif-123';
const EXPECTED_IP = '127.0.0.1';

let authSeen = false;
let proxyPort = null;

const proxyServer = http.createServer((req, res) => {
  const header = req.headers['proxy-authorization'] || '';
  const expected = `Basic ${Buffer.from(`${FAKE_USER}:${FAKE_PASS}`).toString('base64')}`;
  if (header !== expected) {
    res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="proxy"' });
    res.end('Proxy Authentication Required');
    return;
  }
  authSeen = true;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ip: EXPECTED_IP }));
});

app.on('login', (event, webContents, request, authInfo, callback) => {
  if (!authInfo.isProxy) return;
  if (authInfo.host === '127.0.0.1' && Number(authInfo.port) === proxyPort) {
    event.preventDefault();
    callback(FAKE_USER, FAKE_PASS);
    return;
  }
  event.preventDefault();
  callback();
});

app.whenReady().then(async () => {
  await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  proxyPort = proxyServer.address().port;
  const partition = 'persist:integration-test';
  const ses = session.fromPartition(partition);
  await ses.setProxy({
    proxyRules: `http://127.0.0.1:${proxyPort}`,
    proxyBypassRules: '<local>',
  });
  try {
    const { text } = await loadIpCheckPage({
      BrowserWindow,
      partition,
      url: 'http://ip-check.test/',
      timeoutMs: 15000,
    });
    const ip = parseIpResponse(text);
    if (!authSeen) throw new Error('Autentikasi proxy tidak pernah terkirim.');
    if (ip !== EXPECTED_IP) throw new Error(`IP hasil tes tidak cocok: ${ip}`);
    console.log('INTEGRATION_OK auth proxy terkirim, IP terbaca:', ip);
    proxyServer.close();
    app.exit(0);
  } catch (err) {
    console.error('INTEGRATION_FAIL', err && err.message);
    proxyServer.close();
    app.exit(1);
  }
});
