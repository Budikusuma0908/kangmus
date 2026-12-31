'use strict';

// Logika kebijakan Browser Agus v1.1 (murni, tanpa Electron, bisa diuji
// otomatis): batas 10 slot proxy, larangan proxy duplikat, anggaran kuota
// 1 GB, dan pemeriksaan kecocokan IP/resolveProxy untuk fail-closed.

const MAX_PROXY_SLOTS = 10;
const QUOTA_BYTES = 1024 * 1024 * 1024; // 1.024 MB, kuota total Webshare gratis
const WARN_70 = 0.7;
const WARN_85 = 0.85;
const BLOCK_95 = 0.95;

function proxyKey(proxy) {
  if (!proxy) return null;
  return `${String(proxy.host).toLowerCase()}:${Number(proxy.port)}`;
}

// existing: [{ accountId, host, port }] proxy yang sedang terpasang.
// Mengganti proxy akun sendiri selalu boleh (slotnya sama), kecuali
// proxy barunya sama persis dengan proxy akun lain.
function validateProxyAssignment(existing, accountId, candidate) {
  const key = proxyKey(candidate);
  for (const entry of existing) {
    if (entry.accountId !== accountId && proxyKey(entry) === key) {
      return {
        ok: false,
        error:
          'Proxy itu sudah dipakai akun lain. Satu proxy hanya boleh untuk ' +
          'satu akun; pakai baris proxy yang berbeda.',
      };
    }
  }
  const ownSlot = existing.some((entry) => entry.accountId === accountId);
  if (!ownSlot && existing.length >= MAX_PROXY_SLOTS) {
    return {
      ok: false,
      error:
        `Slot proxy penuh (${MAX_PROXY_SLOTS}/${MAX_PROXY_SLOTS}). ` +
        'Hapus proxy akun lain dulu untuk melepas satu slot; akun ini ' +
        'tetap standby dan tidak membuka muse.ai.',
    };
  }
  return { ok: true };
}

function monthKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Anggaran: bytes terhitung sejak awal bulan, resetOffset adalah titik
// reset manual Agus (pemakaian efektif = bytes - resetOffset).
function effectiveBytes(budget) {
  if (!budget) return 0;
  return Math.max(0, (Number(budget.bytes) || 0) - (Number(budget.resetOffset) || 0));
}

function evaluateBudget(budget) {
  const used = effectiveBytes(budget);
  const ratio = QUOTA_BYTES > 0 ? used / QUOTA_BYTES : 0;
  let level = 'ok';
  if (ratio >= BLOCK_95) level = 'blocked';
  else if (ratio >= WARN_85) level = 'warn85';
  else if (ratio >= WARN_70) level = 'warn70';
  return {
    usedBytes: used,
    quotaBytes: QUOTA_BYTES,
    ratio,
    percent: Math.floor(ratio * 1000) / 10,
    level,
    canOpenNewAccount: level !== 'blocked',
  };
}

// IP publik hasil tes harus sama persis dengan host/IP proxy yang dipasang.
// Host berupa nama (bukan IP) tidak bisa dicocokkan -> gagal, fail-closed.
function ipMatchesProxy(testIp, proxy) {
  if (!testIp || !proxy || !proxy.host) return false;
  const normalize = (value) => String(value).trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalize(testIp) === normalize(proxy.host);
}

// Hasil session.resolveProxy() Chromium berbentuk mis. "PROXY 1.2.3.4:5803",
// "SOCKS5 1.2.3.4:5803", "SOCKS 1.2.3.4:5803", atau "DIRECT".
// Boleh ada beberapa entri dipisah titik koma; entri pertama yang menentukan,
// dan tidak boleh ada DIRECT sama sekali.
function resolveProxyMatches(resolved, proxy) {
  if (!resolved || !proxy) return false;
  const entries = String(resolved)
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length === 0) return false;
  if (entries.some((entry) => /^DIRECT\b/i.test(entry))) return false;
  const first = entries[0].match(/^(?:PROXY|SOCKS5|SOCKS|HTTPS)\s+(\S+)$/i);
  if (!first) return false;
  return first[1].toLowerCase() === proxyKey(proxy);
}

// Jumlah byte dari header Content-Length respons (perkiraan bandwidth).
function contentLengthBytes(headers) {
  if (!headers) return 0;
  let total = 0;
  for (const [name, values] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'content-length') continue;
    for (const value of Array.isArray(values) ? values : [values]) {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) total += n;
    }
  }
  return total;
}

module.exports = {
  MAX_PROXY_SLOTS,
  QUOTA_BYTES,
  validateProxyAssignment,
  monthKey,
  effectiveBytes,
  evaluateBudget,
  ipMatchesProxy,
  resolveProxyMatches,
  contentLengthBytes,
  proxyKey,
};
