'use strict';

const els = {
  accounts: document.getElementById('accounts'),
  accountDot: document.getElementById('account-dot'),
  accountName: document.getElementById('account-name'),
  ipIndicator: document.getElementById('ip-indicator'),
  address: document.getElementById('address'),
  btnBack: document.getElementById('btn-back'),
  btnForward: document.getElementById('btn-forward'),
  btnReload: document.getElementById('btn-reload'),
  btnHome: document.getElementById('btn-home'),
  btnProxy: document.getElementById('btn-proxy'),
  content: document.getElementById('content'),
  panel: document.getElementById('panel'),
  panelTitle: document.getElementById('panel-title'),
  panelReason: document.getElementById('panel-reason'),
  proxyCurrent: document.getElementById('proxy-current'),
  proxyLine: document.getElementById('proxy-line'),
  proxyProtocol: document.getElementById('proxy-protocol'),
  btnSave: document.getElementById('btn-save-proxy'),
  btnTest: document.getElementById('btn-test-proxy'),
  btnRemove: document.getElementById('btn-remove-proxy'),
  btnOpen: document.getElementById('btn-open-account'),
  btnClosePanel: document.getElementById('btn-close-panel'),
  panelStatus: document.getElementById('panel-status'),
  configNote: document.getElementById('config-note'),
  slotsLine: document.getElementById('slots-line'),
  budgetText: document.getElementById('budget-text'),
  budgetFill: document.getElementById('budget-fill'),
  btnResetBudget: document.getElementById('btn-reset-budget'),
  updateText: document.getElementById('update-text'),
  btnInstallUpdate: document.getElementById('btn-install-update'),
  securityList: document.getElementById('security-list'),
  btnAddAccount: document.getElementById('btn-add-account'),
  addAccountForm: document.getElementById('add-account-form'),
  newAccountName: document.getElementById('new-account-name'),
  newAccountColor: document.getElementById('new-account-color'),
  btnSaveNewAccount: document.getElementById('btn-save-new-account'),
  btnCancelNewAccount: document.getElementById('btn-cancel-new-account'),
  addAccountStatus: document.getElementById('add-account-status'),
  sidebarStatus: document.getElementById('sidebar-status'),
};

let state = null;
let panelForcedOpen = false;
let localStatus = null; // { text, kind } pesan lokal, mis. hasil simpan
let editingAccountId = null;
let editingDraft = '';
let editingFocusPending = false;
let editingSaving = false;

function activeAccount() {
  if (!state) return null;
  return state.accounts.find((a) => a.id === state.activeAccountId) || null;
}

function badgeFor(account) {
  if (!account.proxyConfigured) {
    return account.standby
      ? { text: 'standby', cls: 'standby' }
      : { text: 'tanpa proxy', cls: 'none' };
  }
  if (account.blocked || account.test.status === 'fail') return { text: 'BLOCKED', cls: 'blocked' };
  if (account.test.status === 'ok') return { text: 'proxy OK', cls: 'ok' };
  if (account.test.status === 'testing') return { text: 'mengetes…', cls: 'testing' };
  return { text: 'belum dites', cls: 'untested' };
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

function render() {
  if (!state) return;
  const active = activeAccount();

  // Sidebar
  els.sidebarStatus.textContent = localStatus ? localStatus.text : '';
  els.sidebarStatus.className = localStatus ? localStatus.kind : '';
  els.accounts.innerHTML = '';
  for (const account of state.accounts) {
    const row = document.createElement('div');
    row.className = 'account-row';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = account.color;
    let main;
    if (editingAccountId === account.id) {
      main = document.createElement('div');
      main.className = 'account editing' + (account.id === state.activeAccountId ? ' active' : '');
      const input = document.createElement('input');
      input.className = 'inline-rename';
      input.type = 'text';
      input.maxLength = 60;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.value = editingDraft;
      input.title = 'Enter untuk simpan, Esc untuk batal';
      input.addEventListener('input', () => { editingDraft = input.value; });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); finishInlineRename(account, true); }
        if (event.key === 'Escape') { event.preventDefault(); finishInlineRename(account, false); }
      });
      input.addEventListener('blur', () => {
        if (editingAccountId === account.id && !editingSaving) finishInlineRename(account, true);
      });
      main.append(dot, input);
      if (editingFocusPending) {
        editingFocusPending = false;
        requestAnimationFrame(() => { input.focus(); input.select(); });
      }
    } else {
      main = document.createElement('button');
      main.className = 'account' + (account.id === state.activeAccountId ? ' active' : '');
      const badge = badgeFor(account);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = account.name;
      const badgeEl = document.createElement('span');
      badgeEl.className = `badge ${badge.cls}`;
      badgeEl.textContent = badge.text;
      main.append(dot, name, badgeEl);
      main.addEventListener('click', async () => {
        panelForcedOpen = false;
        localStatus = null;
        els.proxyLine.value = '';
        state = await window.api.selectAccount(account.id);
        render();
      });
    }
    const editButton = document.createElement('button');
    editButton.className = 'btn-icon btn-edit-nickname-row';
    editButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    editButton.title = `Edit nickname ${account.name}`;
    editButton.setAttribute('aria-label', `Edit nickname ${account.name}`);
    editButton.addEventListener('click', () => {
      editingAccountId = account.id;
      editingDraft = account.name;
      editingFocusPending = true;
      localStatus = null;
      render();
    });
    const deleteButton = document.createElement('button');
    deleteButton.className = 'btn-icon btn-delete-account-row';
    deleteButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
    deleteButton.title = `Hapus akun ${account.name}`;
    deleteButton.setAttribute('aria-label', `Hapus akun ${account.name}`);
    deleteButton.addEventListener('click', () => confirmDeleteAccount(account));
    row.append(main, editButton, deleteButton);
    els.accounts.appendChild(row);
  }

  // Slot proxy + anggaran kuota (perkiraan aplikasi, bukan angka Webshare)
  if (state.slots) {
    els.slotsLine.textContent = `Slot proxy terpakai: ${state.slots.used}/${state.slots.max}`;
  }
  if (state.budget) {
    const b = state.budget;
    let suffix = '';
    if (b.level === 'warn70') suffix = ' Peringatan: melewati 70% kuota.';
    if (b.level === 'warn85') suffix = ' Peringatan keras: melewati 85% kuota.';
    if (b.level === 'blocked') {
      suffix = ' Mencapai 95%: akun baru tidak bisa dibuka sampai anggaran direset manual atau bulan berganti.';
    }
    els.budgetText.textContent =
      `Kuota perkiraan bulan ${b.month}: ${formatMB(b.usedBytes)} dari ` +
      `${formatMB(b.quotaBytes)} (${String(b.percent).replace('.', ',')}%).${suffix}`;
    els.budgetText.className = b.level === 'blocked' ? 'blocked' : (b.level === 'ok' ? '' : 'warn');
    els.budgetFill.style.width = `${Math.min(100, b.percent)}%`;
    els.budgetFill.className = b.level === 'blocked' ? 'blocked' : (b.level === 'ok' ? '' : 'warn');
  }

  // Status update aplikasi (tanpa popup).
  if (state.update) {
    const u = state.update;
    els.updateText.textContent = `Versi ${state.version} · ${u.message}` +
      (u.status === 'ready' && u.notes ? ` ${u.notes}` : '');
    els.updateText.className = u.status === 'failed' ? 'blocked' : (u.status === 'ready' ? 'warn' : '');
    els.btnInstallUpdate.hidden = u.status !== 'ready';
  }

  // Bar atas: nama + warna akun aktif tampil besar.
  if (active) {
    els.accountDot.style.background = active.color;
    els.accountName.textContent = active.name;
    els.accountName.style.color = active.color;
    if (active.test.status === 'ok' && active.test.ip) {
      els.ipIndicator.textContent = `IP proxy: ${active.test.ip} (${active.test.ms} ms)`;
    } else if (active.proxyConfigured) {
      els.ipIndicator.textContent = `Proxy: ${active.proxyAddress} — belum lolos tes`;
      els.ipIndicator.style.color = '#ffe082';
    } else {
      els.ipIndicator.textContent = 'Belum ada proxy — akun terkunci';
      els.ipIndicator.style.color = '#ef9a9a';
    }
    if (active.test.status === 'ok') els.ipIndicator.style.color = '#a5d6a7';
  }

  // Navigasi
  els.btnBack.disabled = !state.viewOpen || !state.nav.canGoBack;
  els.btnForward.disabled = !state.viewOpen || !state.nav.canGoForward;
  els.btnReload.disabled = !state.viewOpen;
  els.btnHome.disabled = !state.viewOpen;
  els.address.disabled = !state.viewOpen;
  if (document.activeElement !== els.address) {
    els.address.value = state.nav.url || '';
  }

  // Panel proxy: tampil bila akun terkunci atau Agus membukanya manual.
  const showPanel = panelForcedOpen || !state.viewOpen;
  els.panel.style.display = showPanel ? 'block' : 'none';
  window.api.setViewVisible(!showPanel);

  if (active && showPanel) {
    if (!active.proxyConfigured && active.standby) {
      els.panelTitle.textContent = `${active.name} standby`;
      els.panelReason.textContent =
        'Slot proxy penuh (10/10), jadi akun ini standby dan tidak membuka ' +
        'muse.ai. Hapus proxy akun lain untuk melepas satu slot, baru akun ' +
        'ini bisa dipasang proxy sendiri.';
    } else if (!active.proxyConfigured) {
      els.panelTitle.textContent = `${active.name} belum bisa dibuka`;
      els.panelReason.textContent =
        'Akun ini belum punya proxy. Sesuai aturan Agus, proxy wajib per akun: ' +
        'tempel satu baris proxy Webshare di bawah, simpan, lalu tes. ' +
        'Selama belum lolos tes, muse.ai tidak dimuat sama sekali.';
    } else if (active.blocked || active.test.status === 'fail') {
      els.panelTitle.textContent = `${active.name} BLOCKED`;
      els.panelReason.textContent =
        'Proxy akun ini gagal atau mati, jadi akun dikunci. Aplikasi tidak ' +
        'pindah ke internet rumah dan tidak mengganti proxy otomatis. ' +
        'Periksa proxy-nya, lalu tekan Tes Proxy lagi.';
    } else if (active.test.status !== 'ok') {
      els.panelTitle.textContent = `${active.name} menunggu tes proxy`;
      els.panelReason.textContent =
        'Proxy sudah terpasang, tetapi belum lolos tes pada sesi aplikasi ini. ' +
        'Tekan Tes Proxy. Kalau berhasil, tombol Buka akun aktif.';
    } else {
      els.panelTitle.textContent = `Proxy ${active.name}`;
      els.panelReason.textContent =
        'Proxy akun ini sudah lolos tes. Agus bisa membuka akun, mengganti proxy, atau menghapusnya.';
    }

    els.proxyCurrent.textContent = active.proxyConfigured
      ? `Proxy terpasang: ${active.proxyAddress} (${active.protocol === 'http' ? 'HTTP' : 'SOCKS5'}). Username/password tersimpan terenkripsi dan tidak ditampilkan.`
      : 'Belum ada proxy terpasang untuk akun ini.';
    // Bawaan HTTP (terbukti jalan via curl di PC Agus). Protokol akun yang
    // sudah tersimpan ditampilkan apa adanya, tidak diubah diam-diam.
    els.proxyProtocol.value = active.protocol || 'http';
    els.btnTest.disabled = !active.proxyConfigured || active.test.status === 'testing';
    els.btnRemove.disabled = !active.proxyConfigured;
    els.btnOpen.disabled = !active.gateOpen || (state.budget && !state.budget.canOpenNewAccount);

    // Panel status keamanan per akun
    const sec = active.security || {};
    const yesNo = (value) => (value === null || value === undefined ? 'belum diperiksa' : (value ? 'ya' : 'TIDAK'));
    const items = [
      `Status: ${active.blocked ? 'BLOCKED' : (active.standby ? 'standby (tanpa slot)' : (active.gateOpen ? 'proxy OK, siap dibuka' : 'terkunci, menunggu tes'))}`,
      `Protokol proxy: ${active.proxyConfigured ? (active.protocol === 'http' ? 'HTTP' : 'SOCKS5') : 'belum terpasang'}`,
      `Rute muse.ai (resolveProxy): ${sec.resolvedProxy || 'belum diperiksa'} — sesuai proxy: ${yesNo(sec.resolveOk)}`,
      `IP hasil tes cocok dengan IP proxy: ${yesNo(sec.ipMatches)}`,
      'WebRTC dibatasi: UDP langsung dilarang, hanya lewat proxy',
      'Permission kamera/mikrofon/lokasi/notifikasi: ditolak otomatis',
    ];
    els.securityList.innerHTML = '';
    for (const text of items) {
      const li = document.createElement('li');
      li.textContent = text;
      els.securityList.appendChild(li);
    }
    els.btnClosePanel.style.display = state.viewOpen ? '' : 'none';

    if (localStatus) {
      els.panelStatus.textContent = localStatus.text;
      els.panelStatus.className = localStatus.kind;
    } else if (active.test.status === 'testing') {
      els.panelStatus.textContent = 'Mengetes proxy… mengambil IP publik lewat proxy akun ini.';
      els.panelStatus.className = '';
    } else if (active.test.status === 'ok') {
      els.panelStatus.textContent =
        `Tes berhasil: IP publik ${active.test.ip}, waktu ${active.test.ms} ms. ` +
        'Akun siap dibuka.';
      els.panelStatus.className = 'ok';
    } else if (active.test.status === 'fail') {
      els.panelStatus.textContent = active.test.error || 'Tes proxy gagal.';
      els.panelStatus.className = 'fail';
    } else {
      els.panelStatus.textContent = '';
      els.panelStatus.className = '';
    }
  }

  els.configNote.textContent = state.configNote || '';
  sendBounds();
}

function sendBounds() {
  const rect = els.content.getBoundingClientRect();
  window.api.sendContentBounds({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  });
}

new ResizeObserver(sendBounds).observe(els.content);
window.addEventListener('resize', sendBounds);

els.btnBack.addEventListener('click', async () => { state = await window.api.nav('back'); render(); });
els.btnForward.addEventListener('click', async () => { state = await window.api.nav('forward'); render(); });
els.btnReload.addEventListener('click', async () => { state = await window.api.nav('reload'); render(); });
els.btnHome.addEventListener('click', async () => { state = await window.api.nav('home'); render(); });
els.address.addEventListener('keydown', async (event) => {
  if (event.key === 'Enter') {
    state = await window.api.navigate(els.address.value);
    render();
  }
});

els.btnProxy.addEventListener('click', () => {
  panelForcedOpen = true;
  localStatus = null;
  render();
});
els.btnClosePanel.addEventListener('click', () => {
  panelForcedOpen = false;
  render();
});

els.btnSave.addEventListener('click', async () => {
  const active = activeAccount();
  if (!active) return;
  const result = await window.api.saveProxy(active.id, els.proxyLine.value, els.proxyProtocol.value);
  els.proxyLine.value = '';
  if (result.ok) {
    localStatus = {
      text: result.persisted
        ? 'Proxy tersimpan terenkripsi. Sekarang tekan Tes Proxy.'
        : 'Proxy terpasang untuk sesi ini saja (enkripsi sistem tidak tersedia). Sekarang tekan Tes Proxy.',
      kind: 'ok',
    };
  } else {
    localStatus = { text: result.error || 'Proxy tidak bisa disimpan.', kind: 'fail' };
  }
  state = await window.api.getState();
  render();
});

els.btnTest.addEventListener('click', async () => {
  const active = activeAccount();
  if (!active) return;
  localStatus = null;
  state = await window.api.testProxy(active.id);
  render();
});

els.btnRemove.addEventListener('click', async () => {
  const active = activeAccount();
  if (!active) return;
  localStatus = { text: 'Proxy dihapus. Akun terkunci lagi sampai proxy baru lolos tes.', kind: 'fail' };
  state = await window.api.removeProxy(active.id);
  render();
});

els.btnOpen.addEventListener('click', async () => {
  const active = activeAccount();
  if (!active) return;
  panelForcedOpen = false;
  localStatus = null;
  state = await window.api.openAccount(active.id);
  render();
});

async function finishInlineRename(account, save) {
  if (editingAccountId !== account.id || editingSaving) return;
  const draft = editingDraft;
  editingAccountId = null;
  editingDraft = '';
  if (!save || draft.trim() === account.name) { render(); return; }
  editingSaving = true;
  const result = await window.api.editNickname(account.id, draft);
  editingSaving = false;
  if (result && result.state) state = result.state;
  localStatus = result && result.ok
    ? { text: `Nickname diganti menjadi "${result.account.name}".`, kind: 'ok' }
    : { text: (result && result.error) || 'Nickname tidak bisa diganti.', kind: 'fail' };
  render();
}

async function confirmDeleteAccount(account) {
  if (state.accounts.length <= 1) {
    localStatus = { text: 'Akun terakhir tidak bisa dihapus.', kind: 'fail' };
    render();
    return;
  }
  const sure = window.confirm(
    `Hapus akun "${account.name}"? Proxy dan login akun ini ikut terhapus.`
  );
  if (!sure) return; // Batal: tidak ada yang berubah.
  const result = await window.api.deleteAccount(account.id);
  if (result && result.state) state = result.state;
  panelForcedOpen = false;
  localStatus = result && result.ok
    ? { text: `Akun "${account.name}" sudah dihapus.`, kind: 'ok' }
    : { text: (result && result.error) || 'Akun tidak bisa dihapus.', kind: 'fail' };
  render();
}

els.btnAddAccount.addEventListener('click', () => {
  els.addAccountForm.hidden = !els.addAccountForm.hidden;
  els.addAccountStatus.textContent = '';
  if (!els.addAccountForm.hidden) els.newAccountName.focus();
});

els.btnCancelNewAccount.addEventListener('click', () => {
  els.addAccountForm.hidden = true;
  els.newAccountName.value = '';
  els.addAccountStatus.textContent = '';
});

async function saveNewAccount() {
  const result = await window.api.addAccount(els.newAccountName.value, els.newAccountColor.value);
  if (result && result.state) state = result.state;
  if (result && result.ok) {
    els.addAccountForm.hidden = true;
    els.newAccountName.value = '';
    els.addAccountStatus.textContent = '';
    panelForcedOpen = false;
    localStatus = {
      text: `Akun "${result.account.name}" ditambahkan. Pasang proxy sendiri lalu Tes Proxy sebelum membuka muse.ai.`,
      kind: 'ok',
    };
  } else {
    els.addAccountStatus.textContent = (result && result.error) || 'Akun tidak bisa ditambahkan.';
    els.addAccountStatus.className = 'fail';
  }
  render();
}

els.btnSaveNewAccount.addEventListener('click', saveNewAccount);
els.newAccountName.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') saveNewAccount();
});

els.btnInstallUpdate.addEventListener('click', async () => {
  els.btnInstallUpdate.disabled = true;
  const result = await window.api.installUpdate();
  if (result && result.state) state = result.state;
  if (result && !result.ok) els.btnInstallUpdate.disabled = false;
  render();
});

els.btnResetBudget.addEventListener('click', async () => {
  const sure = window.confirm(
    'Reset anggaran kuota perkiraan ke nol?\n\n' +
    'Ini hanya mereset hitungan perkiraan di aplikasi, bukan kuota asli ' +
    'Webshare. Kuota asli tetap terpakai di sisi Webshare.'
  );
  if (!sure) return;
  state = await window.api.resetBudget();
  render();
});

window.api.onState((nextState) => {
  state = nextState;
  render();
});

(async () => {
  state = await window.api.getState();
  render();
})();
