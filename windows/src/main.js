'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, WebContentsView, session, safeStorage, ipcMain, Menu, clipboard } = require('electron');
const { parseProxyLine, maskProxy } = require('./proxy-parse');
const { parseIpResponse, sanitizeErrorMessage } = require('./proxy-check');
const { loadIpCheckPage } = require('./ip-check-window');
const { spawn } = require('child_process');
const updater = require('./updater');
const accountsModule = require('./accounts');
const { allowPermissionRequest, allowPermissionCheck } = require('./permissions');
const {
  attachEditShortcuts,
  buildApplicationMenuTemplate,
  attachContextMenu,
} = require('./edit-menu');
const {
  MAX_PROXY_SLOTS,
  validateProxyAssignment,
  monthKey,
  evaluateBudget,
  ipMatchesProxy,
  resolveProxyMatches,
  contentLengthBytes,
} = require('./policy');

const HOME_URL = 'https://muse.ai';
const IP_TEST_URL = 'https://api.ipify.org?format=json';
const IP_TEST_TIMEOUT_MS = 20000;
// Pemeriksaan kesehatan proxy saat akun terbuka: permintaan IP kecil lewat
// session yang sama tiap 2 menit (respons ipify hanya puluhan byte plus
// header, jauh di bawah 1 KB per cek; ±30 cek/jam tidak berarti dibanding
// kuota 1 GB). Gagal = view ditutup dan akun dikunci (BLOCKED).
const HEALTH_CHECK_INTERVAL_MS = 2 * 60 * 1000;

// Cegah kebocoran IP rumah:
// - WebRTC hanya boleh UDP yang lewat proxy; UDP langsung dilarang agar
//   alamat IP rumah tidak terungkap lewat ICE candidate.
// - DNS prefetch dimatikan agar nama host tidak dicari di luar proxy.
app.commandLine.appendSwitch(
  'force-webrtc-ip-handling-policy',
  'disable_non_proxied_udp'
);
app.commandLine.appendSwitch('dns-prefetch-disable');

// Update senyap seluruh aplikasi (fitur baru, bukan hanya Chromium):
// aplikasi memeriksa manifest HTTPS saat dibuka dan tiap 6 jam, mengunduh
// paket versi baru di latar ke staging userData, memverifikasi SHA-256 dan
// struktur paket, lalu memasangnya saat Agus menekan tombol pasang atau
// menutup aplikasi. Tanpa popup mengganggu, tanpa restart paksa, dan
// folder userData (proxy/session/budget) tidak pernah disentuh updater.
// URL manifest di src/update-config.json; kosong = belum terhubung ke
// server update mana pun dan aplikasi berjalan normal.
let UPDATE_MANIFEST_URL = '';
try {
  UPDATE_MANIFEST_URL = String(require('./update-config.json').manifestUrl || '').trim();
} catch (_) { /* konfigurasi update tidak terbaca: anggap belum terhubung */ }
if (process.env.BROWSER_AGUS_UPDATE_MANIFEST_URL) {
  UPDATE_MANIFEST_URL = process.env.BROWSER_AGUS_UPDATE_MANIFEST_URL.trim();
}
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

// 19 akun bawaan (ID tetap, data lama tetap terbaca) + akun tambahan
// buatan Agus dari userData/custom-accounts.json (dimuat saat aplikasi
// dibuka, sebelum proxy dibaca, agar proxy akun tambahan ikut terbaca).
let customAccounts = [];
let deletedBuiltinIds = [];
let nicknames = {};
let ACCOUNTS = accountsModule.mergeAccounts(customAccounts, deletedBuiltinIds, nicknames);

// Keadaan per akun selama aplikasi berjalan.
// proxy: { host, port, username, password, protocol } | null
// test:  { status: 'none'|'testing'|'ok'|'fail', ip, ms, at, error }
// blocked: true bila akun dikunci karena proxy gagal/mati (BLOCKED).
// security: hasil pemeriksaan terakhir untuk panel status keamanan.
const runtime = new Map();

function ensureRuntime(accountId) {
  if (!runtime.has(accountId)) {
    runtime.set(accountId, {
      proxy: null,
      test: { status: 'none', ip: null, ms: null, at: null, error: null },
      blocked: false,
      security: { resolvedProxy: null, resolveOk: null, ipMatches: null, checkedAt: null },
      lastUrl: HOME_URL,
    });
  }
  return runtime.get(accountId);
}

for (const account of ACCOUNTS) ensureRuntime(account.id);

function refreshAccounts() {
  ACCOUNTS = accountsModule.mergeAccounts(customAccounts, deletedBuiltinIds, nicknames);
  for (const account of ACCOUNTS) ensureRuntime(account.id);
}

function loadCustomAccountsFromDisk() {
  const store = accountsModule.loadAccountStore(app.getPath('userData'));
  customAccounts = store.customAccounts;
  deletedBuiltinIds = store.deletedBuiltinIds;
  nicknames = store.nicknames || {};
  refreshAccounts();
  if (ACCOUNTS.length === 0) {
    // Pengaman: minimal satu akun harus tersisa.
    deletedBuiltinIds = deletedBuiltinIds.filter((id) => id !== 'agus-utama');
    refreshAccounts();
  }
}

function saveCustomAccountsToDisk() {
  const store = accountsModule.saveAccountStore(app.getPath('userData'), {
    customAccounts,
    deletedBuiltinIds,
    nicknames,
  });
  customAccounts = store.customAccounts;
  deletedBuiltinIds = store.deletedBuiltinIds;
  nicknames = store.nicknames || {};
  refreshAccounts();
}

let mainWindow = null;
let activeAccountId = ACCOUNTS[0].id;
let activeView = null;
let viewVisible = true;
let contentBounds = { x: 248, y: 104, width: 900, height: 600 };
let configNote = null;

function accountById(id) {
  return ACCOUNTS.find((a) => a.id === id) || null;
}

function partitionFor(accountId) {
  return `persist:account-${accountId}`;
}

const hardenedSessions = new WeakSet();

function sessionFor(accountId) {
  const ses = session.fromPartition(partitionFor(accountId));
  if (!hardenedSessions.has(ses)) {
    hardenedSessions.add(ses);
    // Mikrofon (audio saja) + clipboard hanya untuk muse.ai agar voice
    // dan salin teks bisa dipakai.
    // Kamera, lokasi, notifikasi, berbagi layar, dan situs lain ditolak.
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      callback(allowPermissionRequest(permission, details));
    });
    if (typeof ses.setPermissionCheckHandler === 'function') {
      ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) =>
        allowPermissionCheck(permission, requestingOrigin, details));
    }
    if (typeof ses.setDisplayMediaRequestHandler === 'function') {
      ses.setDisplayMediaRequestHandler((request, callback) => callback({}));
    }
    // Perkiraan bandwidth: jumlahkan Content-Length respons yang lewat
    // session akun ini. Ini PERKIRAAN aplikasi, bukan angka resmi Webshare
    // (header, unggahan, dan respons tanpa Content-Length tidak terhitung).
    ses.webRequest.onHeadersReceived((details, callback) => {
      addBudgetBytes(contentLengthBytes(details.responseHeaders));
      callback({});
    });
  }
  return ses;
}

// ---------- Anggaran kuota 1 GB (perkiraan) ----------

let budget = { month: monthKey(new Date()), bytes: 0, resetOffset: 0 };
let budgetSaveTimer = null;

function budgetFilePath() {
  return path.join(app.getPath('userData'), 'budget.json');
}

function loadBudget() {
  try {
    const stored = JSON.parse(fs.readFileSync(budgetFilePath(), 'utf8'));
    if (stored && typeof stored.month === 'string') {
      budget = {
        month: stored.month,
        bytes: Number(stored.bytes) || 0,
        resetOffset: Number(stored.resetOffset) || 0,
      };
    }
  } catch (_) { /* belum ada berkas anggaran */ }
  rolloverBudgetIfNeeded();
}

function saveBudget() {
  try {
    fs.writeFileSync(budgetFilePath(), JSON.stringify(budget), { mode: 0o600 });
  } catch (_) { /* anggaran tidak boleh mengganggu pemakaian */ }
}

function rolloverBudgetIfNeeded() {
  const now = monthKey(new Date());
  if (budget.month !== now) {
    budget = { month: now, bytes: 0, resetOffset: 0 };
    saveBudget();
  }
}

function currentBudget() {
  rolloverBudgetIfNeeded();
  return { month: budget.month, ...evaluateBudget(budget) };
}

function addBudgetBytes(bytes) {
  if (!bytes || bytes <= 0) return;
  rolloverBudgetIfNeeded();
  budget.bytes += bytes;
  // Simpan paling sering tiap 5 detik agar tidak menulis berkas terus.
  if (!budgetSaveTimer) {
    budgetSaveTimer = setTimeout(() => {
      budgetSaveTimer = null;
      saveBudget();
      pushState();
    }, 5000);
  }
}

function resetBudget() {
  rolloverBudgetIfNeeded();
  budget.resetOffset = budget.bytes;
  saveBudget();
  pushState();
  return currentBudget();
}

// ---------- Penyimpanan proxy terenkripsi ----------

function configFilePath() {
  return path.join(app.getPath('userData'), 'proxy-config.json');
}

function loadProxyConfig() {
  try {
    const raw = fs.readFileSync(configFilePath(), 'utf8');
    const stored = JSON.parse(raw);
    if (!stored || typeof stored.data !== 'string') return;
    if (!safeStorage.isEncryptionAvailable()) {
      configNote = 'Enkripsi sistem tidak tersedia; proxy tersimpan tidak bisa dibaca.';
      return;
    }
    const plain = safeStorage.decryptString(Buffer.from(stored.data, 'base64'));
    const parsed = JSON.parse(plain);
    const accepted = [];
    let dropped = 0;
    for (const account of ACCOUNTS) {
      const entry = parsed[account.id];
      if (entry && entry.host && entry.port && entry.username && entry.password) {
        const candidate = {
          host: String(entry.host),
          port: Number(entry.port),
          username: String(entry.username),
          password: String(entry.password),
          protocol: entry.protocol === 'http' ? 'http' : 'socks5',
        };
        // Aturan v1.1 juga berlaku untuk config lama: maks 10 slot dan
        // satu proxy satu akun. Kelebihan/duplikat tidak dimuat.
        const verdict = validateProxyAssignment(accepted, account.id, candidate);
        if (!verdict.ok) {
          dropped += 1;
          continue;
        }
        accepted.push({ accountId: account.id, host: candidate.host, port: candidate.port });
        runtime.get(account.id).proxy = candidate;
      }
    }
    if (dropped > 0) {
      configNote =
        `${dropped} proxy tersimpan tidak dimuat karena aturan 10 slot / ` +
        'satu proxy satu akun. Akun itu standby sampai slot dilepas.';
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      configNote = 'Berkas pengaturan proxy tidak bisa dibaca; mulai tanpa proxy tersimpan.';
    }
  }
}

function saveProxyConfig() {
  const data = {};
  for (const account of ACCOUNTS) {
    const proxy = runtime.get(account.id).proxy;
    if (proxy) data[account.id] = proxy;
  }
  if (!safeStorage.isEncryptionAvailable()) {
    // Jangan pernah menulis kredensial sebagai teks biasa.
    configNote = 'Enkripsi sistem tidak tersedia; proxy hanya berlaku selama aplikasi terbuka.';
    return false;
  }
  const encrypted = safeStorage.encryptString(JSON.stringify(data));
  fs.writeFileSync(
    configFilePath(),
    JSON.stringify({ version: 1, data: encrypted.toString('base64') }),
    { mode: 0o600 }
  );
  configNote = null;
  return true;
}

// ---------- Proxy ----------

async function applyProxy(accountId) {
  const state = runtime.get(accountId);
  const ses = sessionFor(accountId);
  if (!state.proxy) {
    await ses.setProxy({ mode: 'direct' });
  } else {
    const scheme = state.proxy.protocol === 'http' ? 'http' : 'socks5';
    await ses.setProxy({
      proxyRules: `${scheme}://${state.proxy.host}:${state.proxy.port}`,
      // Hanya alamat lokal yang boleh lewat langsung; muse.ai dan situs lain
      // wajib lewat proxy (fail-closed, tidak ada jalan pintas ke internet rumah).
      proxyBypassRules: '<local>',
    });
  }
  // Tutup koneksi lama agar tidak ada sambungan sisa dari pengaturan
  // proxy sebelumnya (atau tanpa proxy) yang masih hidup.
  if (typeof ses.closeAllConnections === 'function') {
    try {
      await ses.closeAllConnections();
    } catch (_) { /* abaikan */ }
  }
}

function gateOpen(accountId) {
  const state = runtime.get(accountId);
  return Boolean(state.proxy) && state.test.status === 'ok' && !state.blocked;
}

function installedProxies() {
  const list = [];
  for (const account of ACCOUNTS) {
    const proxy = runtime.get(account.id).proxy;
    if (proxy) list.push({ accountId: account.id, host: proxy.host, port: proxy.port });
  }
  return list;
}

function slotsUsed() {
  return installedProxies().length;
}

function lockAccount(accountId, error) {
  const state = runtime.get(accountId);
  state.blocked = true;
  state.test = {
    status: 'fail',
    ip: state.test.ip,
    ms: state.test.ms,
    at: Date.now(),
    error,
  };
  if (accountId === activeAccountId) destroyActiveView();
  pushState();
}

// Pemeriksaan proxy lengkap, fail-closed:
// 1. pasang proxy + tutup koneksi lama
// 2. resolveProxy(muse.ai) harus menunjuk proxy yang terpasang, bukan DIRECT
// 3. IP publik harus sama persis dengan host/IP proxy; tidak sama = GAGAL
//    dan akun tetap terkunci.
// IP publik diambil lewat jendela tersembunyi dengan session partition akun
// yang sama (v1.2), BUKAN session.fetch: session.fetch tidak mempunyai
// webContents sehingga event 'login' autentikasi proxy tidak terpicu dan
// username/password tidak pernah terkirim (tes v1.1 selalu gagal di PC Agus
// walau proxy terbukti hidup lewat curl).
async function performProxyCheck(accountId, options = {}) {
  const reapply = options.reapply !== false;
  const state = runtime.get(accountId);
  if (!state.proxy) {
    state.test = { status: 'fail', ip: null, ms: null, at: Date.now(), error: 'Proxy belum terpasang.' };
    state.blocked = true;
    pushState();
    return state.test;
  }
  const wasOk = state.test.status === 'ok';
  if (!wasOk) {
    state.test = { status: 'testing', ip: null, ms: null, at: null, error: null };
    pushState();
  }
  // Health-check tidak memasang ulang proxy: menutup semua koneksi tiap
  // 2 menit akan memutus sambungan muse.ai yang sedang sehat.
  if (reapply) await applyProxy(accountId);
  const ses = sessionFor(accountId);
  const started = Date.now();
  try {
    const resolved = await ses.resolveProxy(HOME_URL);
    const resolveOk = resolveProxyMatches(resolved, state.proxy);
    state.security.resolvedProxy = resolved || null;
    state.security.resolveOk = resolveOk;
    state.security.checkedAt = Date.now();
    if (!resolveOk) {
      throw new Error(
        'Pemeriksaan rute gagal: muse.ai tidak diarahkan ke proxy yang ' +
        'terpasang. Akun tetap terkunci (BLOCKED), tidak dibuka lewat ' +
        'internet rumah.'
      );
    }
    const { text } = await loadIpCheckPage({
      BrowserWindow,
      partition: partitionFor(accountId),
      url: IP_TEST_URL,
      timeoutMs: IP_TEST_TIMEOUT_MS,
    });
    const ip = parseIpResponse(text);
    if (!ip) {
      throw new Error(
        'Jawaban layanan cek IP tidak berisi alamat IP yang bisa dibaca. ' +
        'Proxy mungkin menolak sambungan atau kuota habis.'
      );
    }
    const matches = ipMatchesProxy(ip, state.proxy);
    state.security.ipMatches = matches;
    state.security.checkedAt = Date.now();
    if (!matches) {
      throw new Error(
        `IP publik hasil tes (${ip}) tidak sama dengan IP proxy yang ` +
        'dipasang. Tes GAGAL dan akun tetap terkunci (BLOCKED) agar ' +
        'tidak bocor lewat jalur lain.'
      );
    }
    state.blocked = false;
    state.test = { status: 'ok', ip, ms: Date.now() - started, at: Date.now(), error: null };
  } catch (err) {
    // Tampilkan kesalahan sebenarnya (sudah disanitasi: username/password
    // proxy tidak pernah ikut) agar diagnosis jelas, bukan pesan umum saja.
    const detail = sanitizeErrorMessage(err, [
      state.proxy && state.proxy.username,
      state.proxy && state.proxy.password,
      state.proxy && `${state.proxy.username}:${state.proxy.password}`,
    ]);
    const message = /Pemeriksaan rute|IP publik/.test(detail)
      ? detail
      : `Tes proxy gagal: ${detail} Akun terkunci (BLOCKED). ` +
        'Periksa protokol (HTTP adalah cara yang terbukti jalan), ' +
        'baris proxy, dan kuota Webshare, lalu Tes Proxy lagi.';
    state.blocked = true;
    state.test = { status: 'fail', ip: null, ms: Date.now() - started, at: Date.now(), error: message };
    if (accountId === activeAccountId && activeView) destroyActiveView();
  }
  pushState();
  return state.test;
}

async function testProxy(accountId) {
  return performProxyCheck(accountId);
}

// Health-check berkala saat akun terbuka. Gagal = tutup view + kunci akun.
let healthChecking = false;
async function healthCheck() {
  if (healthChecking || !activeView) return;
  const accountId = activeAccountId;
  if (!gateOpen(accountId)) return;
  healthChecking = true;
  try {
    const result = await performProxyCheck(accountId, { reapply: false });
    if (result.status !== 'ok') {
      // performProxyCheck sudah menutup view dan menandai BLOCKED.
      pushState();
    }
  } finally {
    healthChecking = false;
  }
}

// Autentikasi proxy: cocokkan host/port permintaan dengan proxy akun.
app.on('login', (event, webContents, request, authInfo, callback) => {
  if (!authInfo.isProxy) return;
  for (const account of ACCOUNTS) {
    const proxy = runtime.get(account.id).proxy;
    if (proxy && proxy.host === authInfo.host && Number(proxy.port) === Number(authInfo.port)) {
      event.preventDefault();
      callback(proxy.username, proxy.password);
      return;
    }
  }
  // Tidak ada proxy yang cocok: batalkan, jangan menebak kredensial.
  event.preventDefault();
  callback();
});

// ---------- View akun aktif (hanya satu yang hidup) ----------

function destroyActiveView() {
  if (!activeView) return;
  try {
    mainWindow.contentView.removeChildView(activeView);
  } catch (_) { /* abaikan */ }
  try {
    activeView.webContents.close();
  } catch (_) { /* abaikan */ }
  activeView = null;
}

function layoutView() {
  if (!activeView) return;
  activeView.setBounds({
    x: Math.round(contentBounds.x),
    y: Math.round(contentBounds.y),
    width: Math.max(0, Math.round(contentBounds.width)),
    height: Math.max(0, Math.round(contentBounds.height)),
  });
  activeView.setVisible(viewVisible);
}

function openAccountView(accountId) {
  destroyActiveView();
  if (!gateOpen(accountId)) {
    // Fail-closed: tanpa proxy yang lolos tes, muse.ai tidak dimuat sama sekali.
    pushState();
    return false;
  }
  if (!currentBudget().canOpenNewAccount) {
    // Anggaran perkiraan mencapai 95% kuota 1 GB: tolak membuka akun
    // baru sampai Agus reset anggaran manual atau bulan berganti.
    pushState();
    return false;
  }
  const state = runtime.get(accountId);
  const view = new WebContentsView({
    webPreferences: {
      partition: partitionFor(accountId),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  activeView = view;
  mainWindow.contentView.addChildView(view);
  layoutView();
  // Copy-paste di halaman akun: Ctrl+C/V/X/A/Z/Y + klik kanan
  // Salin/Tempel/Potong/Pilih semua (v1.9.0).
  attachEditShortcuts(view.webContents);
  attachContextMenu(view.webContents, Menu, clipboard);

  view.webContents.setWindowOpenHandler(({ url }) => {
    // Tautan jendela baru dimuat di ruang akun yang sama.
    if (/^https?:\/\//i.test(url)) view.webContents.loadURL(url);
    return { action: 'deny' };
  });
  const onNav = () => {
    state.lastUrl = view.webContents.getURL() || state.lastUrl;
    pushState();
  };
  view.webContents.on('did-navigate', onNav);
  view.webContents.on('did-navigate-in-page', onNav);
  view.webContents.on('page-title-updated', () => pushState());
  view.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame && errorCode !== -3) {
      // Gagal jaringan/proxy saat akun terbuka: tutup view, tandai
      // BLOCKED, tidak ada fallback internet rumah dan tidak ganti
      // proxy otomatis.
      lockAccount(
        accountId,
        `Halaman gagal dimuat lewat proxy (${errorDescription || errorCode}). ` +
        'Akun BLOCKED dan berhenti; tidak dialihkan ke internet rumah ' +
        'dan proxy tidak diganti otomatis. Tes Proxy lagi untuk membuka.'
      );
    }
  });

  view.webContents.loadURL(state.lastUrl || HOME_URL);
  pushState();
  return true;
}

// ---------- Keadaan untuk renderer (tanpa kredensial) ----------

function publicState() {
  const used = slotsUsed();
  const accounts = ACCOUNTS.map((account) => {
    const state = runtime.get(account.id);
    return {
      id: account.id,
      name: account.name,
      color: account.color,
      custom: Boolean(account.custom),
      proxyConfigured: Boolean(state.proxy),
      proxyAddress: state.proxy ? maskProxy(state.proxy) : null,
      protocol: state.proxy ? state.proxy.protocol : null,
      test: state.test,
      blocked: state.blocked,
      // Standby: belum punya proxy dan slot sudah penuh.
      standby: !state.proxy && used >= MAX_PROXY_SLOTS,
      security: {
        resolvedProxy: state.security.resolvedProxy,
        resolveOk: state.security.resolveOk,
        ipMatches: state.security.ipMatches,
        checkedAt: state.security.checkedAt,
        webrtcLimited: true,
      },
      gateOpen: gateOpen(account.id),
    };
  });
  let nav = { url: '', title: '', canGoBack: false, canGoForward: false, loading: false };
  if (activeView && !activeView.webContents.isDestroyed()) {
    const wc = activeView.webContents;
    const history = wc.navigationHistory;
    nav = {
      url: wc.getURL(),
      title: wc.getTitle(),
      canGoBack: history ? history.canGoBack() : wc.canGoBack(),
      canGoForward: history ? history.canGoForward() : wc.canGoForward(),
      loading: wc.isLoading(),
    };
  }
  return {
    accounts,
    activeAccountId,
    viewOpen: Boolean(activeView),
    nav,
    configNote,
    homeUrl: HOME_URL,
    slots: { used, max: MAX_PROXY_SLOTS },
    budget: currentBudget(),
    version: app.getVersion(),
    update: { ...updateState },
  };
}

function pushState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state', publicState());
  }
}

// ---------- Update senyap seluruh aplikasi ----------

const updateState = {
  status: UPDATE_MANIFEST_URL ? 'idle' : 'not-connected',
  // idle | checking | downloading | ready | installing | failed | not-connected
  message: UPDATE_MANIFEST_URL
    ? 'Update otomatis terhubung.'
    : 'Update otomatis belum terhubung ke server update.',
  availableVersion: null,
  notes: '',
  lastCheckedAt: null,
};
let updateBusy = false;
let updateInstalling = false;

function updateDir() {
  return path.join(app.getPath('userData'), 'update');
}

function pendingUpdatePath() {
  return path.join(updateDir(), 'pending.json');
}

function setUpdateState(patch) {
  Object.assign(updateState, patch);
  pushState();
}

function readPendingUpdate() {
  try {
    const pending = JSON.parse(fs.readFileSync(pendingUpdatePath(), 'utf8'));
    if (pending && pending.version && pending.stagedRoot) return pending;
  } catch (_) { /* belum ada update siap pasang */ }
  return null;
}

// Pulihkan keadaan update siap pasang dari sesi sebelumnya, atau bersihkan
// staging bila versi itu sudah terpasang.
function restorePendingUpdate() {
  const pending = readPendingUpdate();
  if (!pending) return;
  const cmp = updater.compareVersions(pending.version, app.getVersion());
  if (cmp !== null && cmp > 0 && fs.existsSync(path.join(pending.stagedRoot, 'BrowserAgus.exe'))) {
    updateState.status = 'ready';
    updateState.availableVersion = pending.version;
    updateState.notes = pending.notes || '';
    updateState.message = `Versi ${pending.version} sudah terunduh dan siap dipasang.`;
  } else {
    try { fs.rmSync(updateDir(), { recursive: true, force: true }); } catch (_) { /* abaikan */ }
    if (UPDATE_MANIFEST_URL) {
      updateState.status = 'idle';
      updateState.message = 'Update otomatis terhubung.';
    }
  }
}

async function checkForUpdate() {
  if (updateBusy || updateInstalling) return;
  if (!UPDATE_MANIFEST_URL) {
    setUpdateState({ status: 'not-connected', message: 'Update otomatis belum terhubung ke server update.' });
    return;
  }
  if (!updater.isHttpsUrl(UPDATE_MANIFEST_URL)) {
    setUpdateState({ status: 'failed', message: 'Alamat manifest update wajib HTTPS.' });
    return;
  }
  const existing = readPendingUpdate();
  if (existing && updateState.status === 'ready') return;
  updateBusy = true;
  setUpdateState({ status: 'checking', message: 'Memeriksa update…' });
  try {
    const raw = await updater.httpsGetBuffer(UPDATE_MANIFEST_URL, updater.MAX_MANIFEST_BYTES);
    const manifest = updater.parseManifest(raw.toString('utf8'), app.getVersion());
    updateState.lastCheckedAt = Date.now();
    if (!manifest.isNewer) {
      setUpdateState({ status: 'idle', message: 'Sudah versi terbaru.', availableVersion: null });
      return;
    }
    setUpdateState({
      status: 'downloading',
      message: `Mengunduh versi ${manifest.version} di latar…`,
      availableVersion: manifest.version,
      notes: manifest.notes,
    });
    const dir = updateDir();
    fs.mkdirSync(dir, { recursive: true });
    const partPath = path.join(dir, `download-${manifest.version}.zip.part`);
    const zipPath = path.join(dir, `download-${manifest.version}.zip`);
    await updater.httpsDownloadToFile(manifest.url, partPath, updater.MAX_PACKAGE_BYTES);
    const digest = await updater.sha256File(partPath);
    if (digest !== manifest.sha256) {
      try { fs.rmSync(partPath, { force: true }); } catch (_) { /* abaikan */ }
      throw new Error('SHA-256 paket update tidak cocok; paket ditolak dan tidak dipasang.');
    }
    fs.renameSync(partPath, zipPath);
    const extractDir = path.join(dir, `staged-${manifest.version}`);
    fs.rmSync(extractDir, { recursive: true, force: true });
    // Ekstrak aman: path traversal/zip-slip/symlink ditolak utuh.
    updater.extractZipBuffer(fs.readFileSync(zipPath), extractDir);
    const stagedRoot = updater.validateStagedApp(extractDir, manifest.version);
    fs.writeFileSync(
      pendingUpdatePath(),
      JSON.stringify({ version: manifest.version, notes: manifest.notes, stagedRoot, at: Date.now() }),
      { mode: 0o600 }
    );
    setUpdateState({
      status: 'ready',
      message: `Versi ${manifest.version} sudah terunduh dan siap dipasang.`,
      availableVersion: manifest.version,
      notes: manifest.notes,
    });
  } catch (err) {
    setUpdateState({
      status: 'failed',
      message: `Update gagal: ${err && err.message ? err.message : err} Aplikasi tetap berjalan seperti biasa.`,
    });
  } finally {
    updateBusy = false;
  }
}

function appInstallDir() {
  return path.dirname(process.execPath);
}

// Pasang update siap: helper adalah exe versi baru dari folder staging.
// Helper menunggu proses ini keluar, menukar folder aplikasi (backup +
// rollback), lalu membuka aplikasi lagi hanya bila diminta (tombol pasang).
// Data di userData tidak disentuh.
function installReadyUpdate(relaunch) {
  const pending = readPendingUpdate();
  if (!pending || updateInstalling) return { ok: false, error: 'Belum ada update yang siap dipasang.' };
  if (!app.isPackaged) {
    return { ok: false, error: 'Mode pengembangan: pemasangan update hanya untuk aplikasi terpaket.' };
  }
  const appDir = appInstallDir();
  try {
    fs.accessSync(appDir, fs.constants.W_OK);
    fs.accessSync(path.dirname(appDir), fs.constants.W_OK);
  } catch (_) {
    const message =
      'Folder aplikasi tidak bisa ditulis, jadi update tidak bisa dipasang sendiri. ' +
      'Pindahkan folder Browser Agus ke tempat yang bisa ditulis (mis. Dokumen), ' +
      'lalu coba lagi. Data akun/proxy/login tidak hilang.';
    setUpdateState({ status: 'failed', message });
    return { ok: false, error: message };
  }
  const helperExe = path.join(pending.stagedRoot, 'BrowserAgus.exe');
  if (!fs.existsSync(helperExe)) {
    return { ok: false, error: 'Berkas update siap pasang tidak ditemukan; periksa update lagi.' };
  }
  updateInstalling = true;
  setUpdateState({ status: 'installing', message: `Memasang versi ${pending.version}…` });
  const helperUserData = path.join(updateDir(), 'helper-userdata');
  fs.mkdirSync(helperUserData, { recursive: true });
  const child = spawn(helperExe, [
    '--apply-update',
    `--pid=${process.pid}`,
    `--staged=${pending.stagedRoot}`,
    `--app-dir=${appDir}`,
    `--relaunch=${relaunch ? '1' : '0'}`,
    `--result=${path.join(updateDir(), 'last-result.json')}`,
  ], {
    cwd: pending.stagedRoot,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, BROWSER_AGUS_USERDATA: helperUserData, BROWSER_AGUS_UPDATER_HELPER: '1' },
  });
  child.unref();
  return { ok: true };
}

// Mode helper updater: berjalan dari folder staging, bukan membuka UI,
// tidak membaca proxy/session Agus (userData helper terpisah).
async function runUpdaterHelper(argv) {
  const arg = (name) => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : '';
  };
  const pid = Number(arg('pid'));
  const stagedRoot = arg('staged');
  const appDir = arg('app-dir');
  const relaunch = arg('relaunch') === '1';
  const resultPath = arg('result');
  const writeResult = (ok, message) => {
    try {
      fs.mkdirSync(path.dirname(resultPath), { recursive: true });
      fs.writeFileSync(resultPath, JSON.stringify({ ok, message, at: Date.now() }));
    } catch (_) { /* abaikan */ }
  };
  try {
    if (pid) {
      const exited = await updater.waitForPidExit(pid);
      if (!exited) throw new Error('Aplikasi lama tidak keluar; update dibatalkan, versi lama tetap utuh.');
    }
    updater.applySwap({ stagedRoot, appDir });
    writeResult(true, 'Update terpasang.');
    if (relaunch) {
      const exe = path.join(appDir, 'BrowserAgus.exe');
      const env = { ...process.env };
      delete env.BROWSER_AGUS_USERDATA;
      delete env.BROWSER_AGUS_UPDATER_HELPER;
      spawn(exe, [], { cwd: appDir, detached: true, stdio: 'ignore', env }).unref();
    }
    app.exit(0);
  } catch (err) {
    writeResult(false, `Update gagal dan versi lama dipertahankan: ${err && err.message ? err.message : err}`);
    if (relaunch) {
      // Buka lagi versi lama agar Agus tidak kehilangan aplikasi.
      try {
        const exe = path.join(appDir, 'BrowserAgus.exe');
        const env = { ...process.env };
        delete env.BROWSER_AGUS_USERDATA;
        delete env.BROWSER_AGUS_UPDATER_HELPER;
        spawn(exe, [], { cwd: appDir, detached: true, stdio: 'ignore', env }).unref();
      } catch (_) { /* abaikan */ }
    }
    app.exit(1);
  }
}

// ---------- Akun tambahan buatan Agus ----------

async function addCustomAccount(rawName, rawColor) {
  const verdict = accountsModule.createCustomAccount(ACCOUNTS, rawName, rawColor);
  if (!verdict.ok) return verdict;
  customAccounts = [...customAccounts, verdict.account];
  try {
    saveCustomAccountsToDisk();
  } catch (err) {
    customAccounts = customAccounts.filter((a) => a.id !== verdict.account.id);
    refreshAccounts();
    return { ok: false, error: `Akun tidak bisa disimpan: ${err && err.message ? err.message : err}` };
  }
  ensureRuntime(verdict.account.id);
  // Akun baru mulai terkunci tanpa proxy (fail-closed), sama seperti
  // akun lain: pasang proxy sendiri lalu Tes Proxy sebelum membuka.
  await applyProxy(verdict.account.id);
  activeAccountId = verdict.account.id;
  viewVisible = true;
  destroyActiveView();
  pushState();
  return { ok: true, account: verdict.account };
}

function editNickname(accountId, rawName) {
  const verdict = accountsModule.editNickname(ACCOUNTS, accountId, rawName);
  if (!verdict.ok) return verdict;
  const previous = nicknames;
  // Hanya nama tampil yang disimpan; ID, partisi login, proxy, session,
  // dan status akun tidak berubah.
  nicknames = { ...nicknames, [accountId]: verdict.nickname };
  try {
    saveCustomAccountsToDisk();
  } catch (err) {
    nicknames = previous;
    refreshAccounts();
    return { ok: false, error: `Nickname tidak bisa disimpan: ${err && err.message ? err.message : err}` };
  }
  pushState();
  return { ok: true, account: accountById(accountId) };
}

async function deleteAccount(accountId) {
  const verdict = accountsModule.removeAccount(ACCOUNTS, accountId);
  if (!verdict.ok) return verdict;
  const previousCustom = customAccounts;
  const previousDeleted = deletedBuiltinIds;
  const previousNicknames = nicknames;
  nicknames = { ...nicknames };
  delete nicknames[accountId];
  if (verdict.removed.custom) {
    customAccounts = customAccounts.filter((a) => a.id !== accountId);
  } else {
    // Akun bawaan yang dihapus dicatat ID-nya di userData agar tidak
    // muncul lagi sesudah aplikasi ditutup/dibuka atau update.
    deletedBuiltinIds = [...deletedBuiltinIds, accountId];
  }
  try {
    saveCustomAccountsToDisk();
  } catch (err) {
    customAccounts = previousCustom;
    deletedBuiltinIds = previousDeleted;
    nicknames = previousNicknames;
    refreshAccounts();
    return { ok: false, error: `Akun tidak bisa dihapus: ${err && err.message ? err.message : err}` };
  }
  if (accountId === activeAccountId) {
    destroyActiveView();
    activeAccountId = ACCOUNTS[0].id;
  }
  // Lepas proxy akun ini (slot bebas dipakai akun lain) dan simpan ulang
  // config tanpa dia. Proxy/login/budget akun lain tidak disentuh.
  runtime.delete(accountId);
  saveProxyConfig();
  // Hapus ruang login akun ini saja (partisinya sendiri).
  try {
    const ses = session.fromPartition(partitionFor(accountId));
    await ses.clearStorageData();
    if (typeof ses.clearCache === 'function') await ses.clearCache();
  } catch (_) { /* akun sudah terhapus dari daftar; sisa cache tidak membuka apa pun */ }
  pushState();
  return { ok: true, removed: verdict.removed };
}

// ---------- IPC (whitelist sempit) ----------

function registerIpc() {
  ipcMain.handle('get-state', () => publicState());

  ipcMain.handle('select-account', async (event, accountId) => {
    if (!accountById(accountId)) return publicState();
    activeAccountId = accountId;
    viewVisible = true;
    await applyProxy(accountId);
    openAccountView(accountId);
    return publicState();
  });

  ipcMain.handle('open-account', async (event, accountId) => {
    if (!accountById(accountId)) return publicState();
    activeAccountId = accountId;
    viewVisible = true;
    await applyProxy(accountId);
    openAccountView(accountId);
    return publicState();
  });

  ipcMain.handle('save-proxy', async (event, accountId, line, protocol) => {
    if (!accountById(accountId)) return { ok: false, error: 'Akun tidak dikenal.' };
    let parsed;
    try {
      parsed = parseProxyLine(line);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    const verdict = validateProxyAssignment(installedProxies(), accountId, parsed);
    if (!verdict.ok) return { ok: false, error: verdict.error };
    const state = runtime.get(accountId);
    state.proxy = { ...parsed, protocol: protocol === 'http' ? 'http' : 'socks5' };
    state.test = { status: 'none', ip: null, ms: null, at: null, error: null };
    state.blocked = false;
    state.security = { resolvedProxy: null, resolveOk: null, ipMatches: null, checkedAt: null };
    const persisted = saveProxyConfig();
    await applyProxy(accountId);
    if (accountId === activeAccountId) destroyActiveView();
    pushState();
    return { ok: true, persisted };
  });

  ipcMain.handle('remove-proxy', async (event, accountId) => {
    if (!accountById(accountId)) return publicState();
    const state = runtime.get(accountId);
    state.proxy = null;
    state.test = { status: 'none', ip: null, ms: null, at: null, error: null };
    state.blocked = false;
    state.security = { resolvedProxy: null, resolveOk: null, ipMatches: null, checkedAt: null };
    saveProxyConfig();
    await applyProxy(accountId);
    if (accountId === activeAccountId) destroyActiveView();
    pushState();
    return publicState();
  });

  ipcMain.handle('test-proxy', async (event, accountId) => {
    if (!accountById(accountId)) return publicState();
    await testProxy(accountId);
    return publicState();
  });

  ipcMain.handle('add-account', async (event, name, color) => {
    const result = await addCustomAccount(name, color);
    return { ...result, state: publicState() };
  });

  ipcMain.handle('edit-nickname', (event, accountId, name) => {
    const result = editNickname(accountId, name);
    return { ...result, state: publicState() };
  });

  ipcMain.handle('delete-account', async (event, accountId) => {
    const result = await deleteAccount(accountId);
    return { ...result, state: publicState() };
  });

  ipcMain.handle('install-update', () => {
    const result = installReadyUpdate(true);
    if (result.ok) {
      // Keluar agar helper bisa menukar folder aplikasi; helper membuka
      // aplikasi lagi sesudah update terpasang.
      setTimeout(() => app.quit(), 300);
    }
    return { ...result, state: publicState() };
  });

  ipcMain.handle('check-update', async () => {
    await checkForUpdate();
    return publicState();
  });

  ipcMain.handle('reset-budget', () => {
    resetBudget();
    return publicState();
  });

  ipcMain.handle('nav', (event, action) => {
    if (!activeView || activeView.webContents.isDestroyed()) return publicState();
    const wc = activeView.webContents;
    if (action === 'back') {
      if (wc.navigationHistory) wc.navigationHistory.goBack(); else wc.goBack();
    } else if (action === 'forward') {
      if (wc.navigationHistory) wc.navigationHistory.goForward(); else wc.goForward();
    } else if (action === 'reload') {
      wc.reload();
    } else if (action === 'home') {
      wc.loadURL(HOME_URL);
    }
    return publicState();
  });

  ipcMain.handle('navigate', (event, rawUrl) => {
    if (!activeView || activeView.webContents.isDestroyed()) return publicState();
    let url = String(rawUrl || '').trim();
    if (!url) return publicState();
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return publicState();
      activeView.webContents.loadURL(parsed.toString());
    } catch (_) { /* alamat tidak valid, abaikan */ }
    return publicState();
  });

  ipcMain.on('content-bounds', (event, bounds) => {
    if (bounds && Number.isFinite(bounds.width) && Number.isFinite(bounds.height)) {
      contentBounds = bounds;
      layoutView();
    }
  });

  ipcMain.on('view-visible', (event, visible) => {
    viewVisible = Boolean(visible);
    layoutView();
  });
}

// ---------- Jendela utama ----------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 980,
    minHeight: 620,
    title: 'Browser Agus',
    backgroundColor: '#17191d',
    // Menu Edit tersembunyi (buka dengan Alt) agar tampilan tidak berubah;
    // accelerator copy-paste tetap bekerja.
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Copy-paste di kolom isian sidebar (proxy, nickname, tambah akun).
  attachEditShortcuts(mainWindow.webContents);
  attachContextMenu(mainWindow.webContents, Menu, clipboard);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    destroyActiveView();
    mainWindow = null;
  });
}

if (process.env.BROWSER_AGUS_USERDATA) {
  app.setPath('userData', process.env.BROWSER_AGUS_USERDATA);
}

const IS_UPDATER_HELPER = process.argv.includes('--apply-update');

app.on('before-quit', () => {
  // Update siap pasang dipasang saat Agus sendiri menutup aplikasi,
  // tanpa membuka lagi dan tanpa restart paksa di tengah pemakaian.
  if (!IS_UPDATER_HELPER && !updateInstalling && updateState.status === 'ready') {
    installReadyUpdate(false);
  }
});

app.whenReady().then(async () => {
  if (IS_UPDATER_HELPER) {
    await runUpdaterHelper(process.argv);
    return;
  }
  loadCustomAccountsFromDisk();
  loadProxyConfig();
  loadBudget();
  registerIpc();
  for (const account of ACCOUNTS) {
    // Pasang proxy tersimpan ke session masing-masing sejak awal.
    // eslint-disable-next-line no-await-in-loop
    await applyProxy(account.id);
  }
  restorePendingUpdate();
  // Menu Edit standar (undo/redo/cut/copy/paste/selectAll + accelerator).
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildApplicationMenuTemplate()));
  createWindow();
  // Periksa update sesudah jendela tampil, lalu tiap 6 jam. Unduhan di
  // latar tidak mengganggu browsing/proxy.
  setTimeout(checkForUpdate, 5000);
  setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
  setInterval(healthCheck, HEALTH_CHECK_INTERVAL_MS);

  if (process.env.BROWSER_AGUS_SMOKE === '1') {
    setTimeout(() => {
      console.log(
        `SMOKE_OK accounts=${ACCOUNTS.length} ` +
        `custom=${ACCOUNTS.filter((a) => a.custom).map((a) => `${a.id}:${a.name}`).join(',')}`
      );
      app.quit();
    }, 1500);
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
