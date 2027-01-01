'use strict';

const assert = require('assert');
const {
  decideEditCommand,
  attachEditShortcuts,
  buildApplicationMenuTemplate,
  buildContextMenuTemplate,
  attachContextMenu,
} = require('../src/edit-menu');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const key = (k, extra) => ({ type: 'keyDown', key: k, control: false, meta: false, shift: false, alt: false, ...extra });

check('Ctrl+C/V/X/A/Z/Y jadi perintah edit', () => {
  assert.strictEqual(decideEditCommand(key('c', { control: true })), 'copy');
  assert.strictEqual(decideEditCommand(key('V', { control: true })), 'paste');
  assert.strictEqual(decideEditCommand(key('x', { control: true })), 'cut');
  assert.strictEqual(decideEditCommand(key('a', { control: true })), 'selectAll');
  assert.strictEqual(decideEditCommand(key('z', { control: true })), 'undo');
  assert.strictEqual(decideEditCommand(key('z', { control: true, shift: true })), 'redo');
  assert.strictEqual(decideEditCommand(key('y', { control: true })), 'redo');
  assert.strictEqual(decideEditCommand(key('c', { meta: true })), 'copy');
  assert.strictEqual(decideEditCommand(key('Insert', { control: true })), 'copy');
  assert.strictEqual(decideEditCommand(key('Insert', { shift: true })), 'paste');
});

check('tombol biasa/Alt/keyUp bukan perintah edit', () => {
  assert.strictEqual(decideEditCommand(key('c')), null);
  assert.strictEqual(decideEditCommand(key('v', { control: true, alt: true })), null);
  assert.strictEqual(decideEditCommand(key('c', { control: true, meta: true })), null);
  assert.strictEqual(decideEditCommand({ ...key('c', { control: true }), type: 'keyUp' }), null);
  assert.strictEqual(decideEditCommand(key('Enter', { control: true })), null);
  assert.strictEqual(decideEditCommand(null), null);
});

function stubWebContents() {
  const calls = [];
  const handlers = {};
  const wc = { calls, handlers };
  for (const cmd of ['copy', 'paste', 'cut', 'selectAll', 'undo', 'redo']) {
    wc[cmd] = () => calls.push(cmd);
  }
  wc.on = (event, fn) => { handlers[event] = fn; };
  return wc;
}

check('attachEditShortcuts menjalankan perintah + preventDefault sekali', () => {
  const wc = stubWebContents();
  assert.strictEqual(attachEditShortcuts(wc), true);
  let prevented = 0;
  const event = { preventDefault: () => { prevented += 1; } };
  wc.handlers['before-input-event'](event, key('v', { control: true }));
  wc.handlers['before-input-event'](event, key('c', { control: true }));
  wc.handlers['before-input-event'](event, key('a'));
  assert.deepStrictEqual(wc.calls, ['paste', 'copy']);
  assert.strictEqual(prevented, 2);
  assert.strictEqual(attachEditShortcuts(null), false);
});

check('menu Edit aplikasi: role + accelerator standar lengkap', () => {
  const template = buildApplicationMenuTemplate();
  assert.strictEqual(template.length, 1);
  assert.strictEqual(template[0].label, 'Edit');
  const items = template[0].submenu.filter((i) => i.role);
  assert.deepStrictEqual(
    items.map((i) => [i.role, i.accelerator]),
    [
      ['undo', 'CmdOrCtrl+Z'],
      ['redo', 'CmdOrCtrl+Y'],
      ['cut', 'CmdOrCtrl+X'],
      ['copy', 'CmdOrCtrl+C'],
      ['paste', 'CmdOrCtrl+V'],
      ['selectAll', 'CmdOrCtrl+A'],
    ]
  );
});

check('menu klik kanan aktif sesuai konteks editable + seleksi', () => {
  const wc = stubWebContents();
  const template = buildContextMenuTemplate(wc, {
    isEditable: true,
    selectionText: 'halo',
    editFlags: { canUndo: true, canRedo: false, canCut: true, canCopy: true, canPaste: true, canSelectAll: true },
  });
  const byLabel = Object.fromEntries(template.filter((i) => i.label).map((i) => [i.label, i]));
  assert.strictEqual(byLabel.Salin.enabled, true);
  assert.strictEqual(byLabel.Tempel.enabled, true);
  assert.strictEqual(byLabel.Potong.enabled, true);
  assert.strictEqual(byLabel.Ulangi.enabled, false);
  byLabel.Tempel.click();
  byLabel.Salin.click();
  assert.deepStrictEqual(wc.calls, ['paste', 'copy']);
});

check('menu klik kanan tanpa seleksi/bukan editable: tempel+potong mati, salin mati', () => {
  const wc = stubWebContents();
  const template = buildContextMenuTemplate(wc, {
    isEditable: false,
    selectionText: '',
    editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: false, canSelectAll: true },
  });
  const byLabel = Object.fromEntries(template.filter((i) => i.label).map((i) => [i.label, i]));
  assert.strictEqual(byLabel.Salin.enabled, false);
  assert.strictEqual(byLabel.Tempel.enabled, false);
  assert.strictEqual(byLabel.Potong.enabled, false);
  assert.strictEqual(byLabel['Pilih semua'].enabled, true);
});

check('menu klik kanan tautan: Salin alamat tautan menulis clipboard', () => {
  const wc = stubWebContents();
  const written = [];
  const template = buildContextMenuTemplate(
    wc,
    { isEditable: false, selectionText: '', linkURL: 'https://muse.ai/chat', editFlags: {} },
    (text) => written.push(text)
  );
  const linkItem = template.find((i) => i.label === 'Salin alamat tautan');
  assert.ok(linkItem);
  linkItem.click();
  assert.deepStrictEqual(written, ['https://muse.ai/chat']);
});

check('attachContextMenu memasang handler dan popup menu', () => {
  const wc = stubWebContents();
  let built = null;
  let popped = false;
  const Menu = {
    buildFromTemplate: (template) => {
      built = template;
      return { popup: () => { popped = true; } };
    },
  };
  assert.strictEqual(attachContextMenu(wc, Menu, { writeText: () => {} }), true);
  wc.handlers['context-menu']({}, { isEditable: true, selectionText: 'x', editFlags: { canCopy: true } });
  assert.ok(Array.isArray(built) && built.some((i) => i.label === 'Salin' && i.enabled));
  assert.strictEqual(popped, true);
  assert.strictEqual(attachContextMenu(null, Menu, null), false);
});

console.log(`\n${passed} uji edit-menu lolos.`);
