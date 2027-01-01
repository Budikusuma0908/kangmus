'use strict';

// Izin perangkat: mikrofon (audio saja) hanya untuk muse.ai agar voice
// bisa dipakai. Kamera, lokasi, notifikasi, dan semua situs lain ditolak.

const VOICE_ORIGIN = 'https://muse.ai';

function isVoiceOrigin(urlOrOrigin) {
  try {
    return new URL(urlOrOrigin).origin === VOICE_ORIGIN;
  } catch (_) {
    return false;
  }
}

// Untuk setPermissionRequestHandler: details.mediaTypes berisi
// ['audio'], ['video'], atau keduanya untuk permission 'media'.
function allowPermissionRequest(permission, details) {
  if (permission !== 'media' || !details) return false;
  if (!isVoiceOrigin(details.requestingUrl)) return false;
  const types = Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
  return types.length > 0 && types.every((t) => t === 'audio');
}

// Untuk setPermissionCheckHandler: details.mediaType 'audio'/'video'.
function allowPermissionCheck(permission, requestingOrigin, details) {
  if (permission !== 'media') return false;
  if (!isVoiceOrigin(requestingOrigin)) return false;
  return Boolean(details) && details.mediaType === 'audio';
}

module.exports = { VOICE_ORIGIN, allowPermissionRequest, allowPermissionCheck };
