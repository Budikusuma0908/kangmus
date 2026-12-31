'use strict';

// Pemetaan status proxy ke satu titik warna:
// hijau = terhubung, merah = gagal, putih = belum terhubung.
function proxyStatusFor(account) {
  const testStatus = account && account.test ? account.test.status : null;
  if (account && (account.blocked || testStatus === 'fail')) {
    return { color: 'red', label: 'Gagal' };
  }
  if (account && account.gateOpen && testStatus === 'ok') {
    return { color: 'green', label: 'Terhubung' };
  }
  return { color: 'white', label: 'Belum terhubung' };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { proxyStatusFor };
}
if (typeof window !== 'undefined') {
  window.proxyStatusFor = proxyStatusFor;
}
