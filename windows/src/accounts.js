'use strict';

// Daftar akun Browser Agus: 19 akun bawaan tetap (ID tidak pernah berubah,
// agar partisi login dan proxy lama tetap terbaca) + akun tambahan buatan
// Agus yang disimpan di userData/custom-accounts.json dengan ID unik stabil
// berawalan "custom-". Modul murni (tanpa Electron) agar bisa diuji otomatis.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BUILTIN_ACCOUNTS = [
  { id: 'agus-utama', name: 'Agus (Utama)', color: '#f5b301' },
  { id: 'nguyen-brenden', name: 'Nguyen Brenden', color: '#4da3ff' },
  { id: 'brando-setyawan', name: 'brando Setyawan', color: '#ff7a59' },
  { id: 'samuel-punki', name: 'Samuel Punki', color: '#7dd87d' },
  { id: 'budi-sempak', name: 'Budi Sempak', color: '#c792ea' },
  { id: 'yoga-kustro', name: 'Yoga Kustro', color: '#4dd0c4' },
  { id: 'slamet-purdi', name: 'Slamet Purdi', color: '#ffb74d' },
  { id: 'guding-martin', name: 'Guding Martin', color: '#f06292' },
  { id: 'kunto-wisnu', name: 'Kunto Wisnu', color: '#90a4ae' },
  { id: 'tomi-tomi', name: 'Tomi Tomi', color: '#aed581' },
  { id: 'second-numbers', name: 'Second Numbers', color: '#64b5f6' },
  { id: 'anam-anam', name: 'Anam Anam', color: '#ba68c8' },
  { id: 'bagus-wijaya', name: 'Bagus Wijaya', color: '#ffd54f' },
  { id: 'saipul-anwar', name: 'Saipul Anwar', color: '#81c784' },
  { id: 'riski-maulana', name: 'Riski Maulana', color: '#e57373' },
  { id: 'amat-alim', name: 'Amat Alim', color: '#4db6ac' },
  { id: 'febi-anto', name: 'Febi Anto', color: '#9575cd' },
  { id: 'ahmad-burhan', name: 'Ahmad Burhan', color: '#a1887f' },
  { id: 'bangsul', name: 'Bangsul', color: '#90caf9' },
];

const CUSTOM_ID_PATTERN = /^custom-[a-z0-9][a-z0-9-]{2,80}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_COLOR = '#4da3ff';
const MAX_NAME_LENGTH = 60;

function normalizeName(name) {
  return String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
}

function nameKey(name) {
  return normalizeName(name).toLocaleLowerCase('id-ID');
}

function normalizeColor(color) {
  const value = String(color == null ? '' : color).trim();
  return COLOR_PATTERN.test(value) ? value.toLowerCase() : DEFAULT_COLOR;
}

// Validasi nama akun baru/ganti nama terhadap semua akun yang ada.
// excludeId dipakai saat ganti nama (nama sendiri boleh dipertahankan).
function validateAccountName(accounts, rawName, excludeId) {
  const name = normalizeName(rawName);
  if (!name) {
    return { ok: false, error: 'Nama akun wajib diisi. Tulis nama akun Muse yang mau ditambahkan.' };
  }
  if (name.length > MAX_NAME_LENGTH) {
    return { ok: false, error: `Nama akun terlalu panjang (maksimal ${MAX_NAME_LENGTH} huruf).` };
  }
  const key = nameKey(name);
  const duplicate = accounts.find((a) => a.id !== excludeId && nameKey(a.name) === key);
  if (duplicate) {
    return {
      ok: false,
      error: `Nama "${duplicate.name}" sudah dipakai akun lain. Pakai nama yang berbeda agar tidak tertukar.`,
    };
  }
  return { ok: true, name };
}

function generateCustomId(existingIds) {
  const taken = new Set(existingIds);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const id = `custom-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    if (!taken.has(id)) return id;
  }
  throw new Error('Tidak bisa membuat ID akun unik. Coba lagi.');
}

// Buat akun tambahan baru. idFactory hanya untuk pengujian.
function createCustomAccount(accounts, rawName, rawColor, idFactory) {
  const verdict = validateAccountName(accounts, rawName, null);
  if (!verdict.ok) return verdict;
  const makeId = typeof idFactory === 'function'
    ? idFactory
    : () => generateCustomId(accounts.map((a) => a.id));
  const id = String(makeId() || '');
  if (!CUSTOM_ID_PATTERN.test(id) || accounts.some((a) => a.id === id)) {
    return { ok: false, error: 'ID akun tambahan tidak valid atau sudah dipakai. Coba lagi.' };
  }
  return {
    ok: true,
    account: {
      id,
      name: verdict.name,
      color: normalizeColor(rawColor),
      custom: true,
      createdAt: Date.now(),
    },
  };
}

// Edit nickname berlaku untuk semua akun (bawaan maupun tambahan).
// Hanya nama tampil yang berubah; ID/partisi/proxy/login tidak disentuh.
function editNickname(accounts, accountId, rawName) {
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return { ok: false, error: 'Akun tidak dikenal.' };
  const verdict = validateAccountName(accounts, rawName, accountId);
  if (!verdict.ok) return verdict;
  return { ok: true, account: { ...account, name: verdict.name }, nickname: verdict.name };
}

function renameCustomAccount(accounts, accountId, rawName) {
  return editNickname(accounts, accountId, rawName);
}

function removeAccount(accounts, accountId) {
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return { ok: false, error: 'Akun tidak dikenal.' };
  if (accounts.length <= 1) {
    return {
      ok: false,
      error: 'Akun terakhir tidak bisa dihapus. Minimal satu akun harus tersisa di aplikasi.',
    };
  }
  return { ok: true, removed: account, accounts: accounts.filter((a) => a.id !== accountId) };
}

function removeCustomAccount(accounts, accountId) {
  return removeAccount(accounts, accountId);
}

// Saring isi custom-accounts.json: hanya entri ber-ID custom- yang sah,
// tidak bertabrakan dengan akun bawaan, nama tidak kosong/duplikat.
// Entri rusak dilewati, bukan membuat aplikasi gagal dibuka.
function sanitizeCustomAccounts(rawList, deletedBuiltinIds) {
  const deleted = new Set(Array.isArray(deletedBuiltinIds) ? deletedBuiltinIds : []);
  const accepted = [];
  const seenIds = new Set(BUILTIN_ACCOUNTS.map((a) => a.id));
  const seenNames = new Set(
    BUILTIN_ACCOUNTS.filter((a) => !deleted.has(a.id)).map((a) => nameKey(a.name))
  );
  if (!Array.isArray(rawList)) return accepted;
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const id = String(entry.id || '');
    const name = normalizeName(entry.name);
    if (!CUSTOM_ID_PATTERN.test(id) || seenIds.has(id)) continue;
    if (!name || name.length > MAX_NAME_LENGTH || seenNames.has(nameKey(name))) continue;
    seenIds.add(id);
    seenNames.add(nameKey(name));
    accepted.push({
      id,
      name,
      color: normalizeColor(entry.color),
      custom: true,
      createdAt: Number(entry.createdAt) || null,
    });
  }
  return accepted;
}

function sanitizeDeletedBuiltinIds(rawList) {
  const builtinIds = new Set(BUILTIN_ACCOUNTS.map((a) => a.id));
  if (!Array.isArray(rawList)) return [];
  return [...new Set(rawList.map((id) => String(id || '')).filter((id) => builtinIds.has(id)))];
}

function baseAccounts(customAccounts, deletedBuiltinIds) {
  const deleted = new Set(sanitizeDeletedBuiltinIds(deletedBuiltinIds));
  return [
    ...BUILTIN_ACCOUNTS.filter((a) => !deleted.has(a.id)).map((a) => ({ ...a, custom: false })),
    ...sanitizeCustomAccounts(customAccounts, [...deleted]),
  ];
}

// Nickname tersimpan sebagai peta id -> nama tampil di berkas akun.
// Entri untuk akun yang sudah terhapus, nama kosong, atau nama yang
// bertabrakan dengan akun lain dilewati.
function sanitizeNicknames(rawNicknames, customAccounts, deletedBuiltinIds) {
  const base = baseAccounts(customAccounts, deletedBuiltinIds);
  const byId = new Map(base.map((a) => [a.id, a]));
  const displayNames = new Map(base.map((a) => [a.id, nameKey(a.name)]));
  const clean = {};
  if (!rawNicknames || typeof rawNicknames !== 'object' || Array.isArray(rawNicknames)) {
    return clean;
  }
  for (const [id, rawName] of Object.entries(rawNicknames)) {
    const account = byId.get(id);
    if (!account) continue;
    const name = normalizeName(rawName);
    if (!name || name.length > MAX_NAME_LENGTH) continue;
    const key = nameKey(name);
    let duplicate = false;
    for (const [otherId, otherKey] of displayNames.entries()) {
      if (otherId !== id && otherKey === key) { duplicate = true; break; }
    }
    if (duplicate) continue;
    if (key === nameKey(account.name)) continue; // sama dengan nama asal, tidak perlu disimpan
    clean[id] = name;
    displayNames.set(id, key);
  }
  return clean;
}

function mergeAccounts(customAccounts, deletedBuiltinIds, nicknames) {
  const base = baseAccounts(customAccounts, deletedBuiltinIds);
  const clean = sanitizeNicknames(nicknames, customAccounts, deletedBuiltinIds);
  return base.map((a) => (clean[a.id] ? { ...a, name: clean[a.id], nickname: clean[a.id] } : a));
}

function customAccountsFilePath(userDataDir) {
  return path.join(userDataDir, 'custom-accounts.json');
}

function loadAccountStore(userDataDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(customAccountsFilePath(userDataDir), 'utf8'));
    const deletedBuiltinIds = sanitizeDeletedBuiltinIds(parsed && parsed.deletedBuiltinIds);
    const customAccounts = sanitizeCustomAccounts(parsed && parsed.accounts, deletedBuiltinIds);
    return {
      customAccounts,
      deletedBuiltinIds,
      nicknames: sanitizeNicknames(parsed && parsed.nicknames, customAccounts, deletedBuiltinIds),
    };
  } catch (_) {
    return { customAccounts: [], deletedBuiltinIds: [], nicknames: {} };
  }
}

function loadCustomAccounts(userDataDir) {
  return loadAccountStore(userDataDir).customAccounts;
}

// Tulis atomik: berkas sementara lalu rename, agar mati listrik di tengah
// jalan tidak merusak daftar akun tambahan.
function saveAccountStore(userDataDir, store) {
  const deletedBuiltinIds = sanitizeDeletedBuiltinIds(store && store.deletedBuiltinIds);
  const clean = sanitizeCustomAccounts(store && store.customAccounts, deletedBuiltinIds);
  const nicknames = sanitizeNicknames(store && store.nicknames, clean, deletedBuiltinIds);
  const target = customAccountsFilePath(userDataDir);
  const tmp = `${target}.tmp-${process.pid}`;
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(
    tmp,
    JSON.stringify({ version: 2, accounts: clean, deletedBuiltinIds, nicknames }, null, 2),
    { mode: 0o600 }
  );
  fs.renameSync(tmp, target);
  return { customAccounts: clean, deletedBuiltinIds, nicknames };
}

function saveCustomAccounts(userDataDir, customAccounts, deletedBuiltinIds) {
  return saveAccountStore(userDataDir, { customAccounts, deletedBuiltinIds }).customAccounts;
}

module.exports = {
  BUILTIN_ACCOUNTS,
  CUSTOM_ID_PATTERN,
  DEFAULT_COLOR,
  MAX_NAME_LENGTH,
  normalizeName,
  normalizeColor,
  validateAccountName,
  generateCustomId,
  createCustomAccount,
  editNickname,
  renameCustomAccount,
  sanitizeNicknames,
  removeAccount,
  removeCustomAccount,
  sanitizeDeletedBuiltinIds,
  sanitizeCustomAccounts,
  mergeAccounts,
  customAccountsFilePath,
  loadAccountStore,
  saveAccountStore,
  loadCustomAccounts,
  saveCustomAccounts,
};
