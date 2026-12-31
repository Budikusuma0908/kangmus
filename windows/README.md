# Browser Agus

Browser desktop buatan sendiri untuk membuka 19 akun Muse Agus:
**Agus (Utama)** dan 18 akun lain (Nguyen Brenden, brando Setyawan,
Samuel Punki, Budi Sempak, Yoga Kustro, Slamet Purdi, Guding Martin,
Kunto Wisnu, Tomi Tomi, Second Numbers, Anam Anam, Bagus Wijaya,
Saipul Anwar, Riski Maulana, Amat Alim, Febi Anto, Ahmad Burhan, Bangsul).

Mesinnya Chromium (lewat Electron), sama seperti mesin Chrome, jadi
muse.ai berjalan normal. Kulit/tampilannya buatan sendiri.

## Perubahan versi 1.4.0 (tambah, edit nickname, dan hapus akun Muse)

- **Tombol "+ Tambah akun Muse"** di sidebar. Isi nama akun (wajib,
  tidak boleh sama dengan akun yang sudah ada) dan pilih warna
  penanda, lalu tekan **Tambah akun**. Akun baru langsung muncul di
  sidebar dengan ruang login terpisah sendiri.
- Akun tambahan tersimpan permanen di folder data
  (`custom-accounts.json` di userData/AppData), jadi tetap ada
  sesudah aplikasi ditutup/dibuka dan sesudah update aplikasi.
  Data 19 akun lama, proxy, login, dan anggaran kuota tetap terbaca;
  tidak perlu memasukkan ulang. **Jangan menghapus folder data
  Browser Agus di AppData.**
- Akun tambahan sama seperti akun lain: wajib proxy sendiri, tekan
  **Tes Proxy** sampai lolos baru muse.ai bisa dibuka (fail-closed).
  Aturan maksimal 10 slot proxy dan satu proxy satu akun tetap
  berlaku; bila slot penuh akun baru standby.
- **Edit nickname**: setiap akun, bawaan maupun tambahan, punya
  tombol **Edit** di sidebar dan form **Edit nickname akun ini** di
  panel (**Kelola akun ini**). Ubah nickname lalu tekan **Simpan
  nickname**, atau **Batal** bila tidak jadi (tidak ada yang
  berubah). Nickname kosong atau sama dengan akun lain ditolak.
  Nickname baru langsung tampil di sidebar dan bar atas, tersimpan
  permanen di folder data, dan tetap sesudah tutup-buka/update.
  Mengubah nickname tidak mengubah ID akun, ruang login, proxy,
  session/login, atau status BLOCKED akun itu.
- **Hapus akun**: setiap akun di sidebar punya tombol **Hapus**, dan
  panel akun juga punya tombol **Hapus akun** — termasuk akun bawaan
  dan akun utama. Selalu ada konfirmasi yang menyebut nama akun dan
  bahwa proxy serta login akun itu akan dihapus dari aplikasi;
  menekan Batal berarti tidak ada yang berubah. Sesudah dihapus,
  akun hilang dari sidebar dan tidak muncul lagi sesudah
  tutup-buka/update, slot proxy-nya bebas dipakai akun lain, dan
  ruang loginnya dibersihkan. Data akun lain tidak berubah.
  Satu-satunya pengecualian: **akun terakhir tidak bisa dihapus**,
  minimal satu akun harus tersisa di aplikasi.
- Cara memasang v1.4 sekali ini: ekstrak zip v1.4 ke folder baru,
  jalankan `BrowserAgus.exe` dari folder itu. Server update masih
  belum terhubung, jadi v1.4 ini masih dipasang manual sekali dari
  zip; fitur berikutnya baru bisa masuk otomatis sesudah alamat
  update diterbitkan Muse.

## Perubahan versi 1.3.0 (siap update otomatis seluruh aplikasi)

- **Updater sungguhan untuk seluruh aplikasi**, bukan hanya Chromium:
  fitur baru, tampilan baru, akun baru, atau aturan proxy baru yang Agus
  minta ke Muse bisa masuk sebagai versi baru tanpa Agus mengunduh,
  mengekstrak, atau memasang manual lagi.
- Aplikasi memeriksa manifest update HTTPS saat dibuka dan tiap 6 jam,
  mengunduh paket versi baru di latar, memverifikasi SHA-256 dan
  struktur paketnya, lalu memasangnya saat Agus menekan tombol
  **Pasang update sekarang** atau saat Agus sendiri menutup aplikasi.
  Tanpa popup mengganggu, tanpa restart paksa.
- Status update tampil sederhana di sidebar: versi sekarang dan
  keadaan update (belum terhubung / memeriksa / siap dipasang / gagal).
- **Data lama tetap terbaca.** Nama aplikasi dan folder data
  (userData di AppData) sama persis dengan versi sebelumnya, jadi proxy
  terenkripsi, session/login per akun, dan anggaran kuota yang sudah
  Agus masukkan tetap ada. Updater hanya menukar folder aplikasi dan
  tidak menyentuh folder data. **Jangan menghapus folder data Browser
  Agus di AppData.**
- Jujur: **server update belum terhubung** (alamat manifest di
  `src/update-config.json` masih kosong), jadi update otomatis belum
  hidup sampai Muse menerbitkan alamat manifest + paket HTTPS dan
  mengujinya di PC Agus. Selama belum terhubung, aplikasi berjalan
  normal dan statusnya tertulis "belum terhubung".

Cara memasang v1.3 sekali ini: ekstrak zip v1.3 ke folder baru, jalankan
`BrowserAgus.exe` dari folder itu. Data yang sudah Agus masukkan di
versi sebelumnya tetap terbaca; tidak perlu memasukkan proxy/login
ulang.

## Perubahan versi 1.2.0 (perbaikan bug Tes Proxy)

Di PC Agus, versi 1.1 selalu gagal Tes Proxy (SOCKS5 maupun HTTP) dan
akun BLOCKED, padahal proxy yang sama terbukti hidup lewat uji curl.
Penyebabnya: tes lama memakai cara ambil data tanpa jendela browser,
sehingga username/password proxy tidak pernah terkirim.

- **Tes Proxy dan pemeriksaan kesehatan diperbaiki.** Sekarang IP publik
  diambil lewat jendela tersembunyi dengan ruang session akun yang sama,
  sehingga autentikasi proxy benar-benar terkirim. Pemeriksaan rute
  (resolveProxy) dan syarat IP hasil tes sama persis dengan IP proxy
  tetap berlaku; tidak sama = BLOCKED.
- **Pesan kesalahan sebenarnya ditampilkan** di panel (kode/teks error,
  sudah dibersihkan dari username/password), bukan hanya pesan umum.
  Bila tes masih gagal, kirim screenshot pesan barunya ke Muse.
- **Protokol bawaan sekarang HTTP**, cara yang terbukti jalan dari PC
  Agus. SOCKS5 tetap ada, tetapi autentikasi username/password-nya
  mungkin tidak didukung Chromium. Protokol akun yang sudah tersimpan
  tidak diubah diam-diam; periksa pilihan protokolnya saat menyimpan
  ulang.

Cara uji ulang sesudah update: ekstrak zip v1.2 ke folder baru, jalankan
`BrowserAgus.exe` dari folder itu. Proxy dan session login yang sudah
tersimpan tetap ada karena tempat penyimpanannya sama. Pilih akun utama,
pastikan protokolnya **HTTP** (tempel ulang baris proxy dan Simpan proxy
bila perlu mengganti protokol), lalu tekan **Tes Proxy** lagi.

## Perubahan versi 1.1.0 (sesuai kritik ChatGPT)

- **Fail-closed lebih keras.** Sesudah proxy dipasang, koneksi lama
  ditutup. Tes Proxy memeriksa rute muse.ai (resolveProxy) harus
  menunjuk proxy yang terpasang, dan IP publik hasil tes harus sama
  persis dengan IP proxy. Tidak sama = tes gagal, akun tetap terkunci.
- **Pemeriksaan kesehatan berkala.** Saat akun terbuka, proxy dicek
  ringan tiap 2 menit (permintaan IP kecil, jauh di bawah 1 KB per cek).
  Gagal = jendela akun ditutup dan akun ditandai **BLOCKED**. Tidak ada
  pindah diam-diam ke internet rumah dan proxy tidak diganti otomatis.
  Halaman yang gagal dimuat karena jaringan/proxy juga membuat akun
  BLOCKED.
- **Anti bocor.** WebRTC dibatasi (UDP langsung dilarang, hanya lewat
  proxy) agar IP rumah tidak terungkap. Permintaan izin kamera,
  mikrofon, lokasi, dan notifikasi ditolak otomatis. DNS prefetch
  dimatikan. Panel **Status keamanan akun ini** menampilkan hasil
  pemeriksaan rute, kecocokan IP, protokol, dan status BLOCKED/standby.
- **Model 10 slot + 9 standby.** Maksimal 10 akun boleh punya proxy
  terpasang bersamaan, sesuai jumlah proxy gratis Webshare. Akun ke-11
  ditolak sampai satu slot dilepas (hapus proxy akun lain); akun tanpa
  slot berstatus **standby** dan tidak membuka muse.ai. Satu proxy
  (IP:port) tidak boleh dipakai dua akun. Sidebar menampilkan hitungan
  slot terpakai x/10.
- **Anggaran kuota 1 GB.** Aplikasi menghitung **perkiraan** pemakaian
  bandwidth sejak awal bulan (dari ukuran respons yang lewat) dan
  menampilkannya di sidebar. Peringatan di 70% dan 85%. Di 95% aplikasi
  menolak membuka akun baru sampai Agus menekan **Reset anggaran**
  (dengan konfirmasi) atau bulan berganti. Angka ini perkiraan aplikasi,
  **bukan angka resmi Webshare**; reset hanya mereset hitungan aplikasi,
  bukan kuota asli di Webshare.
- **Mesin lebih baru.** Electron dinaikkan ke versi stabil terbaru saat
  versi ini dibuat.

## Cara menjalankan di Windows

1. Unduh `Browser-Agus-Windows-v1.4.zip`, lalu ekstrak
   (klik kanan → Extract All).
2. Buka folder hasil ekstrak, jalankan **`BrowserAgus.exe`**.
3. Windows mungkin menampilkan peringatan SmartScreen karena aplikasi ini
   belum ditandatangani digital. Klik **More info** lalu **Run anyway**
   bila Agus yakin berkasnya dari Muse.
4. Tidak perlu memasang apa pun. Jangan memindahkan `BrowserAgus.exe`
   sendirian keluar foldernya; berkas lain di folder itu dibutuhkan.

## Cara uji 1 akun dengan urutan aman (akun utama)

1. Buka dashboard Webshare, masuk ke **Proxy List**. Pilih satu baris
   proxy dan salin barisnya dalam format `ip:port:username:password`.
   Jangan kirim baris itu ke chat atau situs mana pun — itu seperti
   kata sandi.
2. Di Browser Agus, klik **Agus (Utama)** di sidebar kiri, klik tombol
   **Proxy**, tempel baris proxy itu, pilih protokol **HTTP** (bawaan
   aplikasi dan cara yang sudah terbukti jalan dari PC Agus lewat uji
   curl; SOCKS5 autentikasi username/password-nya mungkin tidak
   didukung Chromium), lalu klik **Simpan proxy**.
3. Klik **Tes Proxy**. Tes lolos hanya bila rute muse.ai menunjuk proxy
   itu **dan** IP publik hasil tes sama persis dengan IP proxy.
   - Berhasil: muncul IP publik dan waktu tempuhnya, status keamanan
     menunjukkan kecocokan IP "ya", tombol **Buka akun** aktif.
   - Gagal: akun **BLOCKED** dan tetap terkunci, muse.ai tidak dibuka.
     Jangan mengatasi kegagalan dengan ganti-ganti IP berulang kali.
4. Klik **Buka akun**, lalu login muse.ai manual seperti biasa. Karena
   terlihat masuk dari negara proxy (Amerika/Inggris/Jerman), Muse
   mungkin meminta verifikasi tambahan — itu yang sedang diuji.
5. Tutup aplikasi, buka lagi, pilih akun yang sama, **Tes Proxy** lagi,
   lalu **Buka akun**. Session login seharusnya bertahan tanpa login
   ulang. Itu bukti ruang akunnya bekerja.
6. Akun lain caranya sama, masing-masing proxy sendiri, maksimal 10
   akun berproxy; sisanya standby.

Satu proxy dipakai satu akun tetap, jangan dipindah-pindah antar akun
dan jangan ganti negara, supaya tiap akun selalu terlihat dari IP yang
sama.

## Arti status

- **proxy OK** — proxy terpasang dan lolos tes pada sesi aplikasi ini.
- **belum dites** — proxy terpasang, tetapi Tes Proxy belum dijalankan
  sejak aplikasi dibuka.
- **BLOCKED** — proxy gagal/mati/IP tidak cocok; akun dikunci, tidak
  dibuka lewat internet rumah, proxy tidak diganti otomatis.
- **standby** — akun belum punya proxy dan slot 10/10 sudah penuh;
  lepas satu slot dulu (hapus proxy akun lain) untuk mengaktifkannya.
- **tanpa proxy** — akun belum punya proxy dan slot masih tersedia.

## Aturan fail-closed (proxy wajib)

- Akun **tidak bisa** membuka muse.ai sebelum proxy-nya terpasang dan
  lolos **Tes Proxy** pada sesi aplikasi itu, termasuk pemeriksaan rute
  dan kecocokan IP. Setiap aplikasi dibuka lagi, tes diulang sekali
  per akun yang mau dipakai.
- Kalau proxy mati atau gagal di tengah jalan, akun **berhenti**
  (BLOCKED) dengan pesan jelas. Aplikasi tidak diam-diam pindah ke
  internet rumah.
- Tiap akun punya ruang terpisah: cookies, session login, dan tab tidak
  tercampur antar akun. Nama dan warna akun aktif tampil besar di bar
  atas supaya tidak salah kirim perintah.
- Hanya akun yang sedang dibuka yang dimuat; akun lain ditidurkan agar
  RAM hemat. Session login tiap akun tetap tersimpan.
- Username dan password proxy disimpan **terenkripsi** di PC Agus
  (enkripsi bawaan Windows) dan tidak pernah ditampilkan lagi.

## Soal DNS dan pagar terkuat (Windows Firewall)

Untuk SOCKS5, pencarian nama host dilakukan lewat proxy. Untuk proxy
HTTP, nama host diserahkan ke proxy saat menyambung. DNS prefetch juga
dimatikan. Tetapi aplikasi **tidak bisa membuktikan kebocoran DNS nol**
tanpa uji eksternal, dan pagar terkuatnya — aturan Windows Firewall
yang melarang aplikasi ini menyambung kecuali ke proxy — **tidak
dipasang otomatis**, karena mengubah pengaturan PC butuh persetujuan
Agus terpisah.

Panduan manual opsional (hanya bila Agus sendiri yang mau, aplikasi
tidak menjalankannya): buka **Windows Defender Firewall with Advanced
Security** → **Outbound Rules** → **New Rule** → **Program** → pilih
`BrowserAgus.exe` → **Block the connection** untuk semua profil, lalu
buat aturan **Allow** khusus untuk alamat IP proxy yang dipakai
(Remote IP address). Uji dulu dengan satu akun; bila muse.ai tidak bisa
dibuka, hapus kedua aturan itu untuk kembali seperti semula. Aturan ini
perlu diperbarui setiap kali IP proxy berubah.

## Update

Sesuai keputusan Agus: **update senyap, tanpa popup dan tanpa restart
paksa**, untuk seluruh aplikasi termasuk fitur baru.

Alurnya sesudah server update terhubung:

1. Agus minta fitur/perubahan ke Muse.
2. Muse membangun versi baru, menerbitkan paket zip-nya dan manifest
   update di alamat HTTPS.
3. Aplikasi di PC Agus memeriksa manifest saat dibuka dan tiap 6 jam,
   mengunduh paket baru di latar ke folder staging, memverifikasi
   SHA-256 dan struktur paket (hash beda, URL bukan HTTPS, versi tidak
   lebih baru, atau path berbahaya di dalam zip = ditolak).
4. Update dipasang saat Agus menekan **Pasang update sekarang** di
   sidebar atau saat Agus sendiri menutup aplikasi. Pemasang menunggu
   aplikasi keluar, membuat cadangan versi lama, menukar folder
   aplikasi, dan mengembalikan versi lama bila gagal (rollback).
5. Data akun, proxy, session/login, dan anggaran kuota tetap ada
   karena tersimpan di folder data terpisah yang tidak disentuh
   updater. Jangan menghapus folder data Browser Agus di AppData.

Format manifest (contoh lengkap di `update-manifest.example.json`):

```json
{
  "version": "1.4.0",
  "url": "https://server-update/Browser-Agus-Windows-v1.4.zip",
  "sha256": "<sha256 berkas zip, 64 huruf hex>",
  "notes": "Fitur baru yang ditambahkan di versi ini."
}
```

Alamat manifest diatur di `src/update-config.json` (`manifestUrl`)
saat Muse membangun versi yang terhubung ke server update. Saat ini
alamat itu **masih kosong**: server update belum ada, jadi update
otomatis belum hidup dan status di sidebar tertulis "belum
terhubung". Bila folder aplikasi tidak bisa ditulis, update tidak
dipasang dan aplikasi menampilkan pesan jelas; pindahkan folder
Browser Agus ke tempat yang bisa ditulis (mis. Dokumen).

## Batasan jujur

- Versi 1.1 sudah jalan di PC Agus (proxy terpasang, pengunci
  fail-closed bekerja), tetapi Tes Proxy-nya gagal karena bug yang
  diperbaiki di v1.2. Perbaikan v1.2 terbukti di uji integrasi lokal
  server Muse dengan proxy fiktif berpassword, tetapi **belum terbukti
  di PC Agus**. Login muse.ai lewat proxy Webshare juga **belum
  terbukti** diterima atau kena verifikasi; itu baru ketahuan sesudah
  Agus menguji v1.2.
- Kebocoran DNS belum diuji secara eksternal, dan aturan Windows
  Firewall belum dipasang di PC Agus.
- Proxy gratis Webshare hanya **10 buah** untuk 19 akun (karena itu
  modelnya 10 slot + 9 standby), kuotanya **1 GB per bulan total**
  untuk semuanya, dan IP-nya IP pusat data bersama pelanggan lain di
  Amerika Serikat/Inggris/Jerman — bukan Indonesia. Itu bisa memicu
  verifikasi, dan kuotanya cepat habis bila banyak akun dibuka tiap
  hari. Anggaran di aplikasi hanya perkiraan, bukan angka resmi.
- Login pertama tiap akun dilakukan manual sekali. Session tidak
  disalin dari Chrome. Kartu persetujuan Muse tetap muncul seperti
  biasa; browser ini tidak melewatinya.
- Aplikasi belum ditandatangani digital (SmartScreen mungkin memberi
  peringatan). Kode update otomatis v1.3 lolos uji di server Muse
  (manifest, hash, anti zip-slip, penukaran folder + rollback), tetapi
  server update belum terhubung dan pemasangan update senyap **belum
  teruji di PC Agus**. Pakai khusus untuk muse.ai, jangan untuk
  perbankan/browsing umum.
- Ekstensi Chrome tidak didukung. Tidak ada sinkronisasi kata sandi
  Google seperti Chrome asli.
- Ukuran aplikasi sekitar 360 MB sesudah diekstrak karena membawa mesin Chromium sendiri,
  dan pemakaian RAM per tab mirip Chrome.
