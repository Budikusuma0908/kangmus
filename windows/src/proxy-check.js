'use strict';

// Logika murni pemeriksaan proxy v1.2 (tanpa Electron, bisa diuji otomatis):
// membaca IP dari respons layanan cek IP dan membersihkan pesan kesalahan
// agar username/password proxy tidak pernah bocor ke panel/log.

function isValidIpv4(value) {
  const parts = String(value).split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const n = Number(part);
    return n >= 0 && n <= 255 && String(n) === String(Number(part));
  });
}

// Respons cek IP bisa berupa JSON {"ip":"1.2.3.4"}, teks IP polos, atau
// halaman browser yang membungkus JSON itu (innerText). Ambil IPv4 sah
// pertama; tidak ada = null (tes gagal, fail-closed).
function parseIpResponse(text) {
  if (!text) return null;
  const raw = String(text).trim();
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.ip === 'string' && isValidIpv4(parsed.ip.trim())) {
      return parsed.ip.trim();
    }
  } catch (_) { /* bukan JSON murni, lanjut cari pola IP */ }
  const matches = raw.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) || [];
  for (const candidate of matches) {
    if (isValidIpv4(candidate)) return candidate;
  }
  return null;
}

// Bersihkan pesan kesalahan sebelum ditampilkan: hapus username/password
// proxy (termasuk bentuk ter-encode di URL), kredensial di URL, dan batasi
// panjangnya. Kode error Chromium (mis. ERR_TUNNEL_CONNECTION_FAILED)
// dipertahankan agar diagnosis jelas.
function sanitizeErrorMessage(error, secrets) {
  let message = '';
  if (error) {
    if (typeof error === 'string') message = error;
    else if (error.message) message = String(error.message);
    else message = String(error);
  }
  if (!message) message = 'Kesalahan tidak dikenal.';
  for (const secret of secrets || []) {
    if (!secret) continue;
    const value = String(secret);
    if (value.length < 2) continue;
    message = message.split(value).join('***');
    try {
      const encoded = encodeURIComponent(value);
      if (encoded !== value) message = message.split(encoded).join('***');
    } catch (_) { /* abaikan */ }
    // Bentuk Basic base64 username:password juga jangan sampai tampil.
    try {
      const b64 = Buffer.from(value, 'utf8').toString('base64');
      if (b64.length >= 4) message = message.split(b64).join('***');
    } catch (_) { /* abaikan */ }
  }
  // Kredensial apa pun yang menempel di URL: skema://user:pass@host
  message = message.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1***@');
  message = message.replace(/\s+/g, ' ').trim();
  if (message.length > 300) message = `${message.slice(0, 297)}...`;
  return message;
}

module.exports = { parseIpResponse, sanitizeErrorMessage, isValidIpv4 };
