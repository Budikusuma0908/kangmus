'use strict';

// Parsing satu baris proxy format Webshare: ip:port:username:password
// Juga menerima bentuk username:password@ip:port.
// Password boleh mengandung titik dua pada bentuk pertama.

function parseProxyLine(line) {
  if (typeof line !== 'string') {
    throw new Error('Baris proxy kosong.');
  }
  const text = line.trim();
  if (!text) {
    throw new Error('Baris proxy kosong.');
  }
  if (/\s/.test(text)) {
    throw new Error('Baris proxy tidak boleh mengandung spasi.');
  }

  let host;
  let portText;
  let username;
  let password;

  if (text.includes('@')) {
    const at = text.lastIndexOf('@');
    const cred = text.slice(0, at);
    const hostPort = text.slice(at + 1);
    const credParts = cred.split(':');
    const hostParts = hostPort.split(':');
    if (credParts.length < 2 || hostParts.length !== 2) {
      throw new Error('Format proxy tidak dikenal. Pakai ip:port:username:password.');
    }
    username = credParts[0];
    password = credParts.slice(1).join(':');
    host = hostParts[0];
    portText = hostParts[1];
  } else {
    const parts = text.split(':');
    if (parts.length < 4) {
      throw new Error('Format proxy tidak lengkap. Pakai ip:port:username:password.');
    }
    host = parts[0];
    portText = parts[1];
    username = parts[2];
    password = parts.slice(3).join(':');
  }

  const port = Number(portText);
  if (!host) {
    throw new Error('Alamat IP/host proxy kosong.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port proxy tidak valid: harus angka 1-65535.');
  }
  if (!username) {
    throw new Error('Username proxy kosong.');
  }
  if (!password) {
    throw new Error('Password proxy kosong.');
  }

  return { host, port, username, password };
}

function maskProxy(proxy) {
  if (!proxy) return '';
  return `${proxy.host}:${proxy.port}`;
}

module.exports = { parseProxyLine, maskProxy };
