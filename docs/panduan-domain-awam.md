# Panduan Pasang Domain `ops-secerca.work` — Versi Bahasa Awam

Panduan ini untuk siapa pun yang memegang akun Namecheap dan Cloudflare, tanpa
latar belakang teknis. Ikuti dari atas ke bawah. Tidak perlu buru-buru.

Waktu total: sekitar 15 menit kerja, lalu menunggu 30 menit–24 jam untuk
penyebaran. Anda tidak harus menunggu di depan layar.

---

## Dulu: apa yang sedang terjadi

Bayangkan domain itu **alamat rumah**, dan server itu **rumahnya**.

Sekarang `ops-secerca.work` sudah dibeli — jadi alamatnya sudah ada di kantor
catatan sipil (itu yang namanya Namecheap). Masalahnya, alamat itu belum
menunjuk ke rumah yang benar. Namecheap saat ini memasang **papan penunjuk arah
sementara** yang berbunyi "kalau ada yang datang, suruh ke alamat lain"
(yaitu `secerca-ops.pages.dev`).

Papan sementara itu punya empat kekurangan:

1. **Tidak ada pintu HTTPS.** Orang yang mengetik `https://ops-secerca.work`
   akan menunggu lalu gagal. Ini yang paling terasa.
2. **Alamat halaman dibuang.** Kalau staf menyimpan tautan `/faktur?id=3`,
   mereka dilempar ke halaman depan, bukan ke halaman faktur.
3. **Alamat di layar berubah.** Setelah dialihkan, yang muncul di address bar
   adalah `secerca-ops.pages.dev`, bukan domain Anda. Branding hilang.
4. **Tidak ada penjaga.** Cloudflare tidak ikut campur sama sekali, jadi tidak
   ada penyaring bot, tidak ada proteksi serangan.

Yang akan kita lakukan: **memindahkan papan penunjuk arah itu ke Cloudflare**,
supaya Cloudflare yang mengatur alamat dan sekaligus menjadi penjaga di depan
rumah. Ini seperti memindahkan kantor pos dari pos kecil ke kantor pos besar
yang punya satpam, kamera, dan sistem pelacakan.

Aman? Ya. Situs lama Anda (`secerca-ops.pages.dev`) tidak dihapus, jadi kalau
ada yang salah, akses masih bisa lewat sana. Tidak ada data yang berpindah.

---

## Bagian 1 — Buat "kunci" untuk saya (sekali saja)

Saya butuh izin terbatas untuk mengerjakan bagian Cloudflare. Izin ini seperti
**kunci duplikat yang hanya bisa membuka dua pintu**: pintu pengaturan alamat,
dan pintu pengaturan keamanan. Kunci ini tidak bisa dipakai untuk hal lain, dan
Anda bisa mencabutnya kapan saja.

1. Buka: **https://dash.cloudflare.com/profile/api-tokens**
2. Klik **Create Token**
3. Cari dan pilih **Create Custom Token** (bukan template yang sudah jadi)
4. Isi nama: `secerca-ops-domain` (nama bebas, untuk Anda ingat saja)
5. Di bagian **Permissions**, tambahkan **empat** baris ini satu per satu:

   | Baris | Pilih ini | Akses |
   |---|---|---|
   | 1 | `Account` → `Cloudflare Pages` | **Edit** |
   | 2 | `Zone` → `DNS` | **Edit** |
   | 3 | `Zone` → `Zone` | **Edit** |
   | 4 | `Zone` → `Zone Settings` | **Edit** |

6. Di **Account Resources**: pilih `Include` → nama akun Anda
7. Di **Zone Resources**: pilih `Include` → **All zones from an account** →
   akun yang sama
8. Klik **Continue to summary**, lalu **Create Token**
9. Token akan muncul **sekali saja**. Bentuknya deretan huruf dan angka acak.

**Jangan kirim token itu ke chat.** Simpan begini — buka aplikasi Terminal,
tempel baris di bawah, ganti `TEMPEL_TOKEN` dengan token Anda, tekan Enter:

```bash
printf '%s' 'TEMPEL_TOKEN' > ~/.cloudflare-token && chmod 600 ~/.cloudflare-token
```

Baris itu menyimpan token ke file yang hanya bisa dibaca oleh akun Anda sendiri
di komputer ini. Setelah itu bilang ke saya: **"token siap"**.

Kalau Anda ragu soal keamanan token: setelah semuanya selesai, buka kembali
halaman API Tokens dan klik **Delete** pada token `secerca-ops-domain`.
Domain tetap jalan normal setelah token dihapus — token hanya dipakai untuk
pemasangan.

---

## Bagian 2 — Saya yang kerjakan

Setelah bilang "token siap", Anda tidak perlu melakukan apa pun. Saya akan:

1. Mendaftarkan `ops-secerca.work` ke Cloudflare
2. Menyalakan pengaturan keamanan (HTTPS paksa, TLS ketat, penyaring bot, WAF,
   DNSSEC)
3. Memberi Anda **dua baris alamat** yang bentuknya seperti
   `contoh.ns.cloudflare.com`
4. Menunggu sampai semua siap
5. Memasang domain sebagai alamat resmi aplikasi, dan menunggu sertifikat HTTPS
   terbit
6. Menguji sendiri hasilnya, lalu melaporkan apa adanya

Saya akan berhenti di tengah untuk menyerahkan **dua baris alamat** itu ke Anda,
karena hanya Anda yang punya akses Namecheap.

---

## Bagian 3 — Anda ubah di Namecheap

Ini bagian yang **hanya bisa Anda lakukan**. Sekitar 2 menit.

### 3a. Arahkan domain ke Cloudflare

1. Buka **https://ap.www.namecheap.com/domains/list/**
2. Cari `ops-secerca.work` → klik **Manage**
3. Cari bagian **Nameservers**
4. Pilih **Custom DNS** (bukan "Namecheap BasicDNS" atau "Web Hosting DNS")
5. Di kotak yang tersedia, **tempel dua baris alamat** yang saya berikan
6. Klik tanda centang ✓ untuk menyimpan

### 3b. Hapus pengalihan lama

Ini penting. Kalau tidak dihapus, dua pengaturan akan saling bertabrakan dan
hasilnya bisa tidak menentu.

1. Masih di halaman Manage, klik tab **Advanced DNS**
2. Cari baris bertanda **URL Redirect Record** → klik ikon tempat sampah
3. Cari baris **A Record** dengan isi `162.255.119.80` → hapus
4. Cari baris **TXT Record** yang isinya `v=spf1 include:spf.efwd.registrar-servers.com ~all`
   → hapus (itu sisa dari pengalihan tadi, tidak dipakai lagi)

Setelah itu bilang ke saya: **"sudah diubah"**.

### Kalau tampilan Namecheap berbeda dari panduan ini

Tampilan Namecheap kadang berubah, dan kadang berbeda antara akun lama dan baru.
Yang penting Anda temukan dua hal ini:

- Tempat mengisi **Nameservers** (kadang di tab "Domain", kadang menu terpisah
  bernama "Nameservers")
- Tempat melihat **daftar record DNS** (biasanya tab "Advanced DNS")

Kalau bingung, kirim tangkapan layar ke saya — saya tunjukkan bagian mana yang
perlu diklik.

---

## Bagian 4 — Menunggu (tidak perlu diawasi)

Setelah nameserver diubah, perubahan itu menyebar ke seluruh internet. Ini
seperti mengubah nomor telepon: nomor barunya langsung berlaku, tapi sebagian
orang masih memakai buku telepon lama sampai beberapa jam.

- Biasanya selesai **di bawah 30 menit**
- Paling lama **24 jam** (jarang)
- Anda tidak perlu menunggu di depan layar. Saya bisa memantau otomatis.

---

## Bagian 5 — Cara tahu semuanya sudah berhasil

Buka `https://ops-secerca.work` di HP atau komputer. Yang seharusnya terlihat:

| Yang dicek | Hasil yang benar |
|---|---|
| Alamat di address bar | tetap `ops-secerca.work`, **tidak** berubah jadi `pages.dev` |
| Ikon gembok di sebelah alamat | muncul, tanpa tanda peringatan merah |
| Halaman yang tampil | halaman login Secerca Ops |
| Coba buka `https://ops-secerca.work/faktur?id=3` | tetap di halaman itu, tidak dilempar ke depan |
| Login dengan akun Anda | berhasil, tidak logout sendiri |

Kalau kelima hal itu benar, selesai.

---

## Kalau ada yang tidak beres

**"Situs tidak bisa diakses" atau "connection timed out"**
Masih dalam masa penyebaran. Tunggu 30 menit lagi. Kalau sudah 24 jam tetap
begitu, beri tahu saya.

**Ikon gembok tidak muncul / "Not secure"**
Sertifikat HTTPS belum terbit. Biasanya Cloudflare menerbitkannya otomatis
dalam beberapa menit setelah nama domain aktif. Beri tahu saya, nanti saya cek.

**Muncul halaman aneh dari Namecheap atau "domain for sale"**
Berarti pengalihan lama (Bagian 3b) belum terhapus. Ulangi Bagian 3b.

**Login berhasil tapi tiba-tiba logout sendiri**
Ini bisa terjadi kalau domain diakses lewat dua alamat berbeda (misalnya
sebagian lewat `pages.dev`). Beri tahu saya — perlu penyesuaian kecil.

**Ingin kembali seperti semula**
Di Namecheap, kembalikan Nameservers ke **Namecheap BasicDNS**. Situs
`secerca-ops.pages.dev` tetap hidup selama proses ini, jadi tidak ada yang hilang.

---

## Hal-hal yang perlu Anda tahu (tanpa istilah rumit)

**Apakah ini mengganggu email?**
Tidak. Domain ini belum punya email. Jadi tidak ada yang perlu diselamatkan.
Kalau nanti Anda mau email `@ops-secerca.work`, itu dibuat belakangan dan tidak
bertabrakan dengan panduan ini.

**Apakah ada biaya tambahan?**
Tidak. Cloudflare paket gratis sudah mencakup semua yang dipakai di panduan ini:
HTTPS, penyaring bot, WAF, dan DNSSEC. Yang berbayar hanya hal-hal yang tidak
Anda butuhkan sekarang.

**Apakah situs lama masih bisa dibuka?**
Ya. `secerca-ops.pages.dev` tetap hidup sebagai pintu darurat. Jangan dihapus
sampai semuanya terbukti stabil beberapa hari.

**Berapa lama domain ini berlaku?**
Sampai 16 Desember 2027. Perpanjang di Namecheap sebelum tanggal itu, biasanya
sudah bisa diperpanjang setahun sebelumnya.

**Siapa yang harus memegang akun Namecheap dan Cloudflare?**
Pemilik usaha, bukan staf. Aktifkan verifikasi dua langkah (2FA) di kedua akun.
Kalau staf yang memegang dan kemudian keluar, domain bisa hilang.

**Apakah saya perlu menghafal istilah teknis?**
Tidak. Yang perlu Anda ingat hanya tiga hal: (1) tempel token di Terminal,
(2) ganti Nameservers di Namecheap, (3) hapus tiga record lama di Advanced DNS.

---

## Ringkasan satu halaman

```
ANDA                          SAYA
────                          ────
1. Buat token Cloudflare
2. Simpan ke Terminal
3. Bilang "token siap"    →   4. Daftarkan domain ke Cloudflare
                              5. Nyalakan keamanan
                          ←   6. Terima 2 baris NS
7. Ganti Nameservers
8. Hapus 3 record lama
9. Bilang "sudah diubah"  →   10. Pasang domain resmi
                              11. Tunggu sertifikat
                              12. Uji & lapor
13. Buka domain, cek gembok
```

Selesai. Setelah ini `ops-secerca.work` jadi alamat resmi Secerca Ops, dengan
Cloudflare sebagai penjaga di depannya.
