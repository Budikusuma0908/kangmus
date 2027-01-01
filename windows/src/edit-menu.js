'use strict';

// Copy-paste (v1.9.0): sebelumnya aplikasi tidak memasang menu Edit,
// accelerator, maupun menu klik kanan sama sekali, sehingga Ctrl+C/Ctrl+V
// dan klik kanan Salin/Tempel tidak bekerja di halaman akun maupun kolom
// isian sidebar. Modul ini murni (tanpa require electron) agar bisa diuji
// di server; main.js yang memasangnya ke Menu dan tiap webContents.

// Perintah edit dari input keyboard mentah (event before-input-event).
// Mengembalikan 'copy'|'paste'|'cut'|'selectAll'|'undo'|'redo'|null.
function decideEditCommand(input) {
  if (!input || input.type !== 'keyDown') return null;
  if (input.alt) return null;
  const key = String(input.key || '').toLowerCase();
  const mod = Boolean(input.control) !== Boolean(input.meta); // Ctrl ATAU Cmd, bukan keduanya
  if (mod) {
    switch (key) {
      case 'c': return 'copy';
      case 'v': return 'paste';
      case 'x': return 'cut';
      case 'a': return 'selectAll';
      case 'z': return input.shift ? 'redo' : 'undo';
      case 'y': return 'redo';
      case 'insert': return 'copy';
      default: return null;
    }
  }
  if (input.shift && !input.control && !input.meta && key === 'insert') return 'paste';
  return null;
}

// Pasang handler keyboard copy-paste ke satu webContents (halaman akun
// WebContentsView maupun renderer sidebar). preventDefault mencegah
// accelerator menu ikut menembak, jadi tempel tidak terjadi dua kali.
function attachEditShortcuts(webContents) {
  if (!webContents || typeof webContents.on !== 'function') return false;
  webContents.on('before-input-event', (event, input) => {
    const command = decideEditCommand(input);
    if (!command) return;
    if (typeof webContents[command] !== 'function') return;
    event.preventDefault();
    webContents[command]();
  });
  return true;
}

// Template menu Edit aplikasi (role standar Electron + accelerator).
// Menu disembunyikan (autoHideMenuBar) agar tampilan tidak berubah;
// accelerator tetap bekerja dan menu bisa dibuka dengan Alt.
function buildApplicationMenuTemplate() {
  return [
    {
      label: 'Edit',
      submenu: [
        { label: 'Urungkan', role: 'undo', accelerator: 'CmdOrCtrl+Z' },
        { label: 'Ulangi', role: 'redo', accelerator: 'CmdOrCtrl+Y' },
        { type: 'separator' },
        { label: 'Potong', role: 'cut', accelerator: 'CmdOrCtrl+X' },
        { label: 'Salin', role: 'copy', accelerator: 'CmdOrCtrl+C' },
        { label: 'Tempel', role: 'paste', accelerator: 'CmdOrCtrl+V' },
        { type: 'separator' },
        { label: 'Pilih semua', role: 'selectAll', accelerator: 'CmdOrCtrl+A' },
      ],
    },
  ];
}

// Template menu klik kanan untuk satu webContents. Item aktif mengikuti
// konteks (editFlags dari Electron); klik menjalankan perintah langsung
// ke webContents itu, jadi benar juga di dalam WebContentsView akun.
// clipboardWriteText opsional untuk "Salin alamat tautan".
function buildContextMenuTemplate(webContents, params, clipboardWriteText) {
  const p = params || {};
  const flags = p.editFlags || {};
  const hasSelection = Boolean(p.selectionText);
  const editable = Boolean(p.isEditable);
  const can = {
    undo: flags.canUndo !== undefined ? Boolean(flags.canUndo) : editable,
    redo: flags.canRedo !== undefined ? Boolean(flags.canRedo) : editable,
    cut: flags.canCut !== undefined ? Boolean(flags.canCut) : editable && hasSelection,
    copy: flags.canCopy !== undefined ? Boolean(flags.canCopy) : hasSelection,
    paste: flags.canPaste !== undefined ? Boolean(flags.canPaste) : editable,
    selectAll: flags.canSelectAll !== undefined ? Boolean(flags.canSelectAll) : true,
  };
  const item = (label, command, accelerator) => ({
    label,
    accelerator,
    enabled: can[command],
    click: () => {
      if (webContents && typeof webContents[command] === 'function') {
        webContents[command]();
      }
    },
  });
  const template = [
    item('Urungkan', 'undo', 'CmdOrCtrl+Z'),
    item('Ulangi', 'redo', 'CmdOrCtrl+Y'),
    { type: 'separator' },
    item('Potong', 'cut', 'CmdOrCtrl+X'),
    item('Salin', 'copy', 'CmdOrCtrl+C'),
    item('Tempel', 'paste', 'CmdOrCtrl+V'),
    { type: 'separator' },
    item('Pilih semua', 'selectAll', 'CmdOrCtrl+A'),
  ];
  if (p.linkURL && typeof clipboardWriteText === 'function') {
    template.push(
      { type: 'separator' },
      {
        label: 'Salin alamat tautan',
        click: () => clipboardWriteText(String(p.linkURL)),
      }
    );
  }
  return template;
}

// Pasang menu klik kanan ke satu webContents. Menu = modul Menu Electron,
// clipboard = modul clipboard Electron (keduanya disuntik dari main.js).
function attachContextMenu(webContents, Menu, clipboard) {
  if (!webContents || typeof webContents.on !== 'function' || !Menu) return false;
  webContents.on('context-menu', (event, params) => {
    const template = buildContextMenuTemplate(
      webContents,
      params,
      clipboard && typeof clipboard.writeText === 'function'
        ? (text) => clipboard.writeText(text)
        : null
    );
    Menu.buildFromTemplate(template).popup();
  });
  return true;
}

module.exports = {
  decideEditCommand,
  attachEditShortcuts,
  buildApplicationMenuTemplate,
  buildContextMenuTemplate,
  attachContextMenu,
};
