'use strict';

// Memuat URL cek IP lewat jendela tersembunyi dengan session partition akun
// yang sama. Ini perbaikan inti v1.2: session.fetch tidak mempunyai
// webContents, sehingga event app 'login' untuk autentikasi proxy tidak
// pernah terpicu dan username/password proxy tidak terkirim (tes selalu
// gagal walau proxy hidup, terbukti di PC Agus 31 Des 2026). Dengan
// webContents sungguhan, Chromium meminta autentikasi proxy dan handler
// 'login' di main.js bisa menjawabnya.

function loadIpCheckPage({ BrowserWindow, partition, url, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const win = new BrowserWindow({
      show: false,
      width: 420,
      height: 300,
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    const cleanup = () => {
      clearTimeout(timer);
      try {
        if (!win.isDestroyed()) win.destroy();
      } catch (_) { /* abaikan */ }
    };
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    const timer = setTimeout(() => {
      const err = new Error(
        `Tes proxy kehabisan waktu (${Math.round(timeoutMs / 1000)} detik) ` +
        'menunggu jawaban layanan cek IP lewat proxy.'
      );
      err.code = 'PROXY_CHECK_TIMEOUT';
      finish(reject, err);
    }, timeoutMs);

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return; // -3 = dibatalkan
      const err = new Error(
        `Gagal memuat layanan cek IP lewat proxy: ${errorDescription || 'kesalahan jaringan'} ` +
        `(kode ${errorCode}).`
      );
      err.code = errorCode;
      err.description = errorDescription || null;
      finish(reject, err);
    });

    win.webContents.on('did-finish-load', async () => {
      try {
        const text = await win.webContents.executeJavaScript(
          'document.body ? document.body.innerText : ""',
          true
        );
        finish(resolve, { text: String(text || '') });
      } catch (err) {
        finish(reject, err);
      }
    });

    win.loadURL(url).catch((err) => {
      // did-fail-load biasanya sudah menangani; ini jaring pengaman.
      if (!settled) finish(reject, err);
    });
  });
}

module.exports = { loadIpCheckPage };
