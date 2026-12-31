'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const accounts = require('../src/accounts');
const { validateProxyAssignment, MAX_PROXY_SLOTS } = require('../src/policy');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
function hashFile(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

const builtin = accounts.mergeAccounts([]);
check('19 akun bawaan, ID lama tidak berubah', () => {
  assert.strictEqual(builtin.length, 19);
  assert.strictEqual(builtin[0].id, 'agus-utama');
  assert.strictEqual(builtin[18].id, 'bangsul');
  assert.ok(builtin.every((a) => a.custom === false));
});

check('nama kosong ditolak', () => {
  const r = accounts.createCustomAccount(builtin, '   ', '#ff0000');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /wajib diisi/);
});

check('nama duplikat ditolak (tidak peka huruf besar/kecil)', () => {
  const r = accounts.createCustomAccount(builtin, '  agus   (utama) ', '#ff0000');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /sudah dipakai/);
});

let created;
check('tambah akun: ID custom unik, nama dirapikan, warna tersimpan', () => {
  const r = accounts.createCustomAccount(builtin, '  Akun   Baru Saya ', '#AABBCC');
  assert.strictEqual(r.ok, true);
  created = r.account;
  assert.match(created.id, /^custom-/);
  assert.ok(!builtin.some((a) => a.id === created.id));
  assert.strictEqual(created.name, 'Akun Baru Saya');
  assert.strictEqual(created.color, '#aabbcc');
  assert.strictEqual(created.custom, true);
  const r2 = accounts.createCustomAccount([...builtin, created], 'Akun Lain', 'bukan-warna');
  assert.strictEqual(r2.ok, true);
  assert.notStrictEqual(r2.account.id, created.id);
  assert.strictEqual(r2.account.color, accounts.DEFAULT_COLOR);
});

check('edit nickname akun tambahan + bawaan, kosong/duplikat ditolak, ID tetap', () => {
  const all = [...builtin, created];
  const ok = accounts.editNickname(all, created.id, 'Nama Baru');
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.account.id, created.id);
  assert.strictEqual(ok.account.name, 'Nama Baru');
  const okBuiltin = accounts.editNickname(all, 'bangsul', 'Bangsul Keren');
  assert.strictEqual(okBuiltin.ok, true);
  assert.strictEqual(okBuiltin.account.id, 'bangsul');
  assert.strictEqual(accounts.editNickname(all, created.id, '').ok, false);
  assert.strictEqual(accounts.editNickname(all, created.id, '   ').ok, false);
  assert.strictEqual(accounts.editNickname(all, created.id, 'bangsul').ok, false);
  assert.strictEqual(accounts.editNickname(all, 'bangsul', 'Agus (Utama)').ok, false);
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-agus-accounts-'));
const proxyFile = path.join(dir, 'proxy-config.json');
const budgetFile = path.join(dir, 'budget.json');
fs.writeFileSync(proxyFile, JSON.stringify({ version: 1, data: 'DATA-LAMA-TERENKRIPSI' }));
fs.writeFileSync(budgetFile, JSON.stringify({ month: '2026-12', bytes: 12345, resetOffset: 0 }));
const proxyHashBefore = hashFile(proxyFile);
const budgetHashBefore = hashFile(budgetFile);

check('akun tambahan tersimpan dan terbaca sesudah restart simulasi, ID stabil', () => {
  accounts.saveAccountStore(dir, { customAccounts: [created], deletedBuiltinIds: [] });
  const store = accounts.loadAccountStore(dir);
  assert.strictEqual(store.customAccounts.length, 1);
  assert.strictEqual(store.customAccounts[0].id, created.id);
  assert.strictEqual(store.customAccounts[0].name, created.name);
  const merged = accounts.mergeAccounts(store.customAccounts, store.deletedBuiltinIds);
  assert.strictEqual(merged.length, 20);
  assert.strictEqual(merged[19].id, created.id);
});

check('data lama proxy/budget tidak disentuh penyimpanan akun', () => {
  assert.strictEqual(hashFile(proxyFile), proxyHashBefore);
  assert.strictEqual(hashFile(budgetFile), budgetHashBefore);
});

check('proxy akun tambahan: slot 10 dan duplikat tetap berlaku, hapus membebaskan slot', () => {
  const existing = [];
  for (let i = 0; i < MAX_PROXY_SLOTS - 1; i += 1) {
    existing.push({ accountId: builtin[i].id, host: `10.0.0.${i + 1}`, port: 8000 + i });
  }
  // Slot terakhir untuk akun tambahan boleh.
  assert.strictEqual(
    validateProxyAssignment(existing, created.id, { host: '10.0.0.99', port: 9000 }).ok,
    true
  );
  existing.push({ accountId: created.id, host: '10.0.0.99', port: 9000 });
  // Slot penuh: akun lain ditolak.
  assert.strictEqual(
    validateProxyAssignment(existing, 'bangsul', { host: '10.0.0.100', port: 9001 }).ok,
    false
  );
  // Proxy sama dengan akun tambahan ditolak untuk akun lain.
  assert.strictEqual(
    validateProxyAssignment(existing, 'bangsul', { host: '10.0.0.99', port: 9000 }).ok,
    false
  );
  // Sesudah akun tambahan dihapus, proxy-nya dilepas dan slot bebas.
  const afterDelete = existing.filter((e) => e.accountId !== created.id);
  assert.strictEqual(afterDelete.length, MAX_PROXY_SLOTS - 1);
  assert.strictEqual(
    validateProxyAssignment(afterDelete, 'bangsul', { host: '10.0.0.99', port: 9000 }).ok,
    true
  );
});

check('hapus akun tambahan tidak kembali sesudah restart simulasi', () => {
  const all = accounts.mergeAccounts([created], []);
  const r = accounts.removeAccount(all, created.id);
  assert.strictEqual(r.ok, true);
  accounts.saveAccountStore(dir, { customAccounts: [], deletedBuiltinIds: [] });
  const store = accounts.loadAccountStore(dir);
  assert.ok(!accounts.mergeAccounts(store.customAccounts, store.deletedBuiltinIds)
    .some((a) => a.id === created.id));
});

check('hapus akun bawaan tidak kembali sesudah restart simulasi, akun lain utuh', () => {
  const all = accounts.mergeAccounts([], []);
  const r = accounts.removeAccount(all, 'bangsul');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.accounts.length, 18);
  accounts.saveAccountStore(dir, { customAccounts: [], deletedBuiltinIds: ['bangsul'] });
  const store = accounts.loadAccountStore(dir);
  const merged = accounts.mergeAccounts(store.customAccounts, store.deletedBuiltinIds);
  assert.strictEqual(merged.length, 18);
  assert.ok(!merged.some((a) => a.id === 'bangsul'));
  assert.strictEqual(merged[0].id, 'agus-utama');
  assert.strictEqual(hashFile(proxyFile), proxyHashBefore);
  assert.strictEqual(hashFile(budgetFile), budgetHashBefore);
});

check('akun terakhir tidak bisa dihapus', () => {
  const only = [builtin[0]];
  const r = accounts.removeAccount(only, 'agus-utama');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /terakhir/);
});

check('entri rusak di berkas akun dilewati, bukan menggagalkan aplikasi', () => {
  const clean = accounts.sanitizeCustomAccounts([
    null,
    { id: 'agus-utama', name: 'Peniru' },
    { id: 'custom-abc123', name: '' },
    { id: 'custom-abc123', name: 'Sah' },
    { id: 'custom-abc123', name: 'Duplikat ID' },
    { id: 'custom-def456', name: 'sah' },
  ]);
  assert.strictEqual(clean.length, 1);
  assert.strictEqual(clean[0].name, 'Sah');
});

check('nickname bawaan+tambahan tetap sesudah restart simulasi, data lain utuh', () => {
  accounts.saveAccountStore(dir, {
    customAccounts: [created],
    deletedBuiltinIds: [],
    nicknames: { 'agus-utama': 'Bos Agus', [created.id]: 'Akun Baru Keren' },
  });
  const store = accounts.loadAccountStore(dir);
  const merged = accounts.mergeAccounts(store.customAccounts, store.deletedBuiltinIds, store.nicknames);
  assert.strictEqual(merged.find((a) => a.id === 'agus-utama').name, 'Bos Agus');
  assert.strictEqual(merged.find((a) => a.id === created.id).name, 'Akun Baru Keren');
  assert.strictEqual(merged.find((a) => a.id === 'bangsul').name, 'Bangsul');
  assert.strictEqual(hashFile(proxyFile), proxyHashBefore);
  assert.strictEqual(hashFile(budgetFile), budgetHashBefore);
  // Nickname duplikat / akun terhapus dibersihkan saat dimuat.
  const clean = accounts.sanitizeNicknames(
    { 'agus-utama': 'Bos Agus', bangsul: 'Bos Agus', 'tidak-ada': 'Hantu' },
    [created],
    []
  );
  assert.deepStrictEqual(clean, { 'agus-utama': 'Bos Agus' });
});

check('UI simpel: ikon pensil/sampah, rename inline, konfirmasi hapus singkat, tanpa panel duplikat', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const renderer = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  assert.ok(html.includes('+ Tambah akun Muse'));
  assert.ok(!html.includes('account-manage'));
  assert.ok(!html.includes('Edit nickname akun ini'));
  assert.ok(!html.includes('Simpan nickname'));
  assert.ok(renderer.includes('btn-icon btn-edit-nickname-row'));
  assert.ok(renderer.includes('btn-icon btn-delete-account-row'));
  assert.ok(renderer.includes('<svg'));
  assert.ok(!renderer.includes("editButton.textContent = 'Edit'"));
  assert.ok(!renderer.includes("deleteButton.textContent = 'Hapus'"));
  assert.ok(renderer.includes("input.className = 'inline-rename'"));
  assert.ok(renderer.includes("event.key === 'Enter'"));
  assert.ok(renderer.includes("event.key === 'Escape'"));
  assert.ok(renderer.includes("input.addEventListener('blur'"));
  assert.ok(renderer.includes('Proxy dan login akun ini ikut terhapus.'));
  assert.ok(renderer.includes('Akun terakhir tidak bisa dihapus.'));
  assert.ok(renderer.includes('if (!sure) return; // Batal: tidak ada yang berubah.'));
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`accounts: ${passed} uji lolos`);
