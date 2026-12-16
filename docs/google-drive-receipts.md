# Nota pengeluaran di Google Drive

Secerca Ops bisa menyimpan bukti pengeluaran (foto nota / invoice) di Google Drive milik pemilik bisnis.
File tidak pernah dibuat publik: server hanya meminta potongan file lewat bridge yang ditandatangani HMAC,
lalu menyusunnya kembali di browser menjadi tautan lokal sementara.

## Ringkasan alur

1. Browser memecah file menjadi potongan 1 MB dan mengirimkannya ke `/api/trpc/ops.expenses.receiptUpload*`.
2. Server menandatangani setiap permintaan dengan `DRIVE_HMAC_SECRET` lalu memanggil Apps Script Web App.
3. Apps Script menyimpan file ke folder privat di Drive pemilik dan mengembalikan `fileId`.
4. Saat nota dibuka, server meminta potongan file ke Apps Script; browser menyusunnya menjadi blob sementara.
5. Kolom `expenses.receiptKey` menyimpan referensi `gdrive:v1|<fileId>|<size>|<mimeType>`.

## Setup sekali jalan (pemilik Google Drive)

1. Buka https://script.google.com → **New project**.
2. Ganti isi `Code.gs` dengan file [`drive-bridge/Code.gs`](../drive-bridge/Code.gs) dari repo ini,
   dan `appsscript.json` dengan [`drive-bridge/appsscript.json`](../drive-bridge/appsscript.json)
   (aktifkan **Show appsscript.json** di Project Settings).
3. Project Settings → **Script properties**, tambahkan:
   - `DRIVE_HMAC_SECRET` — string acak panjang (minimal 32 karakter, hanya huruf/angka). Simpan di password manager.
   - `DRIVE_FOLDER_ID` — dibiarkan kosong dulu.
4. Jalankan fungsi `setupDriveFolder` sekali dari editor (izinkan akses Drive). Fungsi ini membuat folder
   **"Secerca Ops - Bukti Pengeluaran"** dan menyimpan ID-nya ke `DRIVE_FOLDER_ID`.
5. **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone** (wajib, karena server Cloudflare memanggil tanpa akun Google;
     keamanan dijaga oleh tanda tangan HMAC + nonce + batas waktu 5 menit)
   - Salin URL yang berakhiran `/exec`.
6. Di Cloudflare Pages → project `secerca-ops` → Settings → Variables and Secrets:
   - `DRIVE_APPS_SCRIPT_URL` = URL `/exec` (plain text)
   - `DRIVE_HMAC_SECRET` = secret yang sama dengan Script Properties (**Secret**)
   - `RECEIPT_STORAGE_MODE` = `google_drive`
7. Deploy ulang (push ke `main`) agar konfigurasi baru dipakai.

## Catatan operasional

- Batas ukuran nota 6 MB; tipe yang diterima JPG, PNG, WebP, PDF.
- Jika `RECEIPT_STORAGE_MODE=google_drive` tetapi bridge belum lengkap, semua operasi nota gagal tertutup
  dengan pesan "Penyimpanan Google Drive belum dikonfigurasi" — tidak ada fallback diam-diam.
- Nota Supabase lama (referensi `receipts/<uuid>`) tetap bisa dibuka walau mode aktif adalah Drive,
  selama `SUPABASE_*` masih dikonfigurasi.
- Menghapus baris pengeluaran tidak menghapus file di Drive; bersihkan manual dari folder Drive bila perlu.
- Upload Drive dan penulisan database belum atomik: jika insert gagal, server mencoba menghapus file
  Drive yang sudah terunggah (best effort).
