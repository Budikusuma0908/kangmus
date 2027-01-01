'use strict';

// Izin perangkat: mikrofon (audio saja) dan clipboard hanya untuk
// muse.ai agar voice dan salin teks bisa dipakai. Kamera, lokasi,
// notifikasi, dan semua situs lain ditolak. Sebelum v1.9.0 izin
// clipboard ikut ditolak sehingga tombol salin muse.ai
// (navigator.clipboard.writeText) gagal: "failed to copy text".

const VOICE_ORIGIN = 'https://muse.ai';
const CLIPBOARD_PERMISSIONS = new Set(['clipboard-read', 'clipboard-sanitized-write']);

function isVoiceOrigin(urlOrOrigin) {
  try {
    return new URL(urlOrOrigin).origin === VOICE_ORIGIN;
  } catch (_) {
    return false;
  }
}

// Untuk setPermissionRequestHandler: details.mediaTypes berisi
// ['audio'], ['video'], atau keduanya untuk permission 'media';
// details.requestingUrl adalah URL halaman peminta.
function allowPermissionRequest(permission, details) {
  if (!details || !isVoiceOrigin(details.requestingUrl)) return false;
  if (CLIPBOARD_PERMISSIONS.has(permission)) return true;
  if (permission !== 'media') return false;
  const types = Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
  return types.length > 0 && types.every((t) => t === 'audio');
}

// Untuk setPermissionCheckHandler: details.mediaType 'audio'/'video'
// untuk 'media'; clipboard tidak membawa mediaType.
function allowPermissionCheck(permission, requestingOrigin, details) {
  if (!isVoiceOrigin(requestingOrigin)) return false;
  if (CLIPBOARD_PERMISSIONS.has(permission)) return true;
  if (permission !== 'media') return false;
  return Boolean(details) && details.mediaType === 'audio';
}

module.exports = { VOICE_ORIGIN, allowPermissionRequest, allowPermissionCheck };
