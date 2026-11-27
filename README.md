# E-Absensi & E-Learning Darun Nahdhah — Versi Lokal (API + MySQL)

Aplikasi full-stack untuk pangkas data santri, absensi, tahfidz, pembinaan poin, dan E-Learning. Frontend React + Vite + Tailwind berbicara ke REST API Express + Prisma + MySQL/MariaDB XAMPP. Seluruh data operasional berasal dari database; tidak ada array dummy yang dipakai sebagai data produksi.

> Status: **siap dijalankan dan diuji di Windows/XAMPP (development)**. Belum merupakan rilis produksi/online: secret, SMTP, HTTPS, backup, dan deployment tidak termasuk dalam cakupan lokal ini.

## Arsitektur singkat

| Lapisan | Teknologi | Alamat lokal |
| --- | --- | --- |
| Frontend | React 18, Vite 6, Tailwind CSS 3, SheetJS, Lucide | `http://localhost:5173` |
| Backend | Express 4, Prisma 6, JWT cookie httpOnly, Multer, PDFKit | `http://localhost:4000` |
| Database utama | MySQL/MariaDB XAMPP | `e_absensi_darun_nahdhah` |
| Database uji | MySQL/MariaDB XAMPP | `e_absensi_darun_nahdhah_test` |
| Health check | GET | `http://localhost:4000/api/health` |

Vite mem-proxy `/api` ke port 4000 dengan `changeOrigin: true` dan tanpa menghapus prefix. Klien API menormalkan endpoint dengan `withApiBase()`: caller boleh menulis `/auth/login`, tetapi request yang dikirim tetap `/api/auth/login` (idempoten, tidak menjadi `/api/api/...`). URL login yang benar: <http://localhost:5173/api/auth/login>; backend langsung: <http://localhost:4000/api/auth/login>.

## Persyaratan

- Windows dengan XAMPP (Apache tidak wajib untuk API, MySQL/MariaDB wajib aktif).
- Node.js 18+ (disarankan 20 atau 22) dan npm.
- phpMyAdmin atau mysql CLI untuk membuat dua database secara manual.
- Port 3306 (MySQL), 4000 (API), dan 5173 (Vite) tidak dipakai aplikasi lain.

## Persiapan database (sekali)

1. Jalankan **MySQL** melalui XAMPP Control Panel.
2. Buat dua database melalui phpMyAdmin / mysql CLI:
   - `e_absensi_darun_nahdhah`
   - `e_absensi_darun_nahdhah_test`
3. Salin `.env.example` menjadi `.env`.
4. Isi/periksa nilai berikut di `.env`:
   - `DATABASE_URL` → database **utama** (tidak boleh berakhir `_test`).
   - `DATABASE_URL_TEST` → database **uji** (wajib berakhir `_test`).
   - `JWT_SECRET` → nilai acak minimal 32 karakter.
   - `SEED_*_PASSWORD` → kata sandi akun development.
   - SMTP opsional. Jika kosong dan `ALLOW_DEV_RESET_TOKEN=true`, token reset dikembalikan di response API untuk keperluan development; token tidak pernah ditulis ke log.
5. Jangan commit `.env`. Password, JWT, dan secret tidak ditampilkan oleh skrip maupun seed.

## Instalasi dan seed

Cara tercepat:

```bat
setup-absensi.bat
```

Skrip tersebut melakukan `npm install`, `npm run db:generate`, lalu `npm run db:setup` (migrasi aman + seed database utama). Skrip **tidak** melakukan `CREATE`, `DROP`, atau `RESET` database.

Manual:

```bash
npm install
npm run db:generate
npm run db:setup
```

Seed idempotent dan hanya menyelaraskan hash kata sandi jika tidak cocok dengan `SEED_*_PASSWORD`. Tidak ada password acak dan tidak ada password yang dicetak ke console.

## Menjalankan aplikasi

```bat
start-absensi.bat
```

Skrip membuka dua jendela terminal terpisah (API dan Vite), lalu memeriksa `/api/health`.

- Frontend: <http://localhost:5173>
- Login (frontend): <http://localhost:5173/api/auth/login>
- Backend: <http://localhost:4000>
- Health: <http://localhost:4000/api/health>

Tutup jendela **E-Absensi API** dan **E-Absensi Web** untuk menghentikan aplikasi. Jika ingin menjalankan manual:

```bash
npm run server       # backend port 4000
npm run dev:web      # frontend port 5173
```

Atau keduanya sekaligus dengan `npm run dev`.

## Akun development

Login memakai satu halaman yang sama untuk **tiga role kanonik**. Tidak ada login `SANTRI`; data santri tetap ada sebagai `Student`.

| Role | Username | Kata sandi |
| --- | --- | --- |
| Super Admin | `superadmin` | Nilai `SEED_SUPERADMIN_PASSWORD` di `.env` |
| Admin (Ustadz/Ustadzah) | `admin.cabang` | Nilai `SEED_ADMIN_PASSWORD` di `.env` |
| Wali Murid | `wali.santri` | Nilai `SEED_WALI_PASSWORD` di `.env` |

Akun Wali Murid hanya terhubung ke satu santri (**Biyu**, `DN-24001`). Akun login Santri lama `dn-24001` sengaja **dinonaktifkan**, bukan dihapus, dan tidak dapat login. Kata sandi sengaja tidak dicetak; ganti sebelum digunakan untuk data nyata.

Untuk mengganti kata sandi akun secara lokal tanpa mencetak kata sandi:

```bash
npm run reset-password superadmin
```

Perintah lain: `npm run reset-password admin.cabang` atau `npm run reset-password wali.santri`. Password diminta interaktif dan disimpan sebagai hash bcrypt; akun lain tidak diubah.

## Data awal hasil seed

Berdasarkan `docs/seed-source/DAFTAR NAMA santri.txt` dan `docs/seed-source/DRAFT SISTEM POIN.txt`:

- **53 santri**: Kobong A 22, Kobong B 26, Kobong C 5.
- 1 cabang, 3 asrama, 3 role, 4 user (3 aktif, 1 akun Santri lama nonaktif).
- 12 kegiatan, 37 pelanggaran, 111 level hukuman, 5 prestasi, 10 reward.
- Poin awal setiap santri: 500.
- Atribut tanpa sumber dokumen dibiarkan `null` / `Belum Ditentukan`; tidak ada santri fiktif tambahan.

## Fitur yang berfungsi

- Autentikasi lokal: login satu pintu, cookie httpOnly + JWT, logout, ganti password, lupa/reset password, rate limit login.
- Dashboard role-aware untuk Super Admin, Admin (Ustadz/Ustadzah), dan Wali Murid (Dashboard Wali menampilkan data satu santri yang terhubung).
- Modul API-backed: Data Santri, Absensi Sholat, Absensi Kegiatan, Tahfidz, Riwayat Setoran, Kegiatan, Hukuman, Reward, Asrama, Cabang, Laporan Poin, Pengguna, Audit Log, dan Pengaturan.
- Import/Export Excel Data Santri lewat API. Import bersifat transaksional: jika satu baris gagal (misalnya NIS duplikat), seluruh baris dibatalkan.
- Poin dan laporan: transaksi poin atomik, dedupe persetujuan, bonus pelapor setelah verifikasi, koreksi append-only, approval/review hanya Super Admin.
- E-Learning: kelas, pendaftaran, materi, tugas, pencatatan jawaban + penilaian, kuis + pencatatan hasil, pengumuman, progres, dan unduhan berkas terproteksi. Tidak ada login Santri: Super Admin/Admin mencatat submission atas nama santri yang terdaftar; kunci jawaban tidak dikirim ke Wali Murid.
- Progres Belajar Wali Murid: kelas anak, materi, tugas, nilai kuis, pengumuman, dan ringkasan personal. Wali Murid bersifat read-only.
- PDF laporan dengan logo; scope cabang dan wali divalidasi di server.
- Modul berbasis kategori santri mewajibkan pilih **Ikhwan** atau **Akhwat** terlebih dahulu; tidak ada opsi “Semua Santri” dan data tidak dicampur.
- Empty state, pencarian/filter, feedback toast, dan tampilan responsif desktop/mobile.

Halaman demo lama masih tersimpan di repository tetapi **tidak dirender**; modul operasional memakai komponen API-backed.

## Pengujian

Cara tercepat:

```bat
check-absensi.bat
```

Skrip memeriksa nama database (tanpa menampilkan secret), `prisma validate`, `npm run build`, `npm test` pada database `_test`, serta health backend bila sedang berjalan.

Manual:

```bash
npx prisma validate
npm run build
npm test
```

`npm test` memakai `DATABASE_URL_TEST`, melakukan migrasi `deploy` dan seed non-destruktif ke `e_absensi_darun_nahdhah_test`. Tidak ada `DROP DATABASE`, `CREATE DATABASE`, atau reset. Database utama tidak disentuh oleh pengujian.

Hasil terakhir: `npm run build` **lulus** dan `npm test` **24/24 lulus** (5 test path/klien API + 18 test integrasi + 1 smoke login lewat proxy Vite). Smoke test memakai HTTP sungguhan pada Vite, menguji `/auth/login → /api/auth/login`, body kosong `422 VALIDATION_ERROR` dengan `X-Request-Id` dari Express, login tiga role pada database uji, cookie `HttpOnly` + `SameSite=Lax`, `/api/auth/me`, sesi setelah refresh halaman, logout, dan password salah. Log backend mencatat `/api/auth/login`, `/api/auth/me`, dan `/api/auth/logout` dengan prefix utuh.

Verifikasi port tetap `5173 → 4000`: `POST http://localhost:5173/api/auth/login` dengan body kosong `422` (URL lama `/auth/login` masih `404` dari Vite), `admin.cabang` dan `wali.santri` login `200`, `me` `200`, sesi tetap `200` setelah refresh, logout `200`, dan `me` tanpa cookie `401`. Akun `superadmin` pada database utama lokal mengembalikan `401 INVALID_CREDENTIALS` karena hash kata sandi lama tidak cocok dengan `SEED_SUPERADMIN_PASSWORD`; kata sandi sengaja tidak diubah sesuai instruksi, sehingga verifikasi Super Admin dilakukan pada database uji melalui smoke proxy yang sama. Build masih memberi peringatan ukuran bundle >500 kB (bukan error).

Jika pesan login tampak generik, klien API kini menampilkan pesan asli dari server beserta `requestId` (tersedia pada header `X-Request-Id` dan body error). CORS development mengizinkan `localhost` dan `127.0.0.1`; production hanya `APP_ORIGIN`. Log server hanya memuat endpoint, status, durasi, `requestId`, dan jenis error — tidak pernah password, cookie, token, atau secret.

## Batasan dan fitur tertunda

- Aplikasi ini ditujukan untuk penggunaan lokal/development. Sebelum dipakai publik, lakukan audit keamanan produksi, ganti semua `SEED_*_PASSWORD` dan `JWT_SECRET`, aktifkan HTTPS, serta konfigurasikan SMTP sungguhan.
- Otorisasi sudah divalidasi server untuk skenario lokal, tetapi tetap wajib diverifikasi ulang pada fase produksi sesuai kebijakan pesantren.
- `devToken` pada lupa password hanya tersedia bila SMTP tidak dikonfigurasi dan `ALLOW_DEV_RESET_TOKEN=true`.
- Backup otomatis, notifikasi email/push produksi, deployment backend online, dan sertifikasi/audit eksternal belum termasuk scope.
- File upload disimpan lokal di `UPLOAD_DIR` dan dilayani melalui endpoint terproteksi; belum memakai object storage.
- `vercel.json` peninggalan preview frontend tidak dipakai untuk menjalankan backend/MySQL.
- `AGENTS.md`, `docs/SOT.md`, dan `docs/FEATURES.md` masih menyebut role lama (`Admin Cabang`, `Santri`). Sesuai SOT, dokumen kontrak tidak diubah tanpa persetujuan; implementasi mengikuti tiga role kanonik yang diminta (`SUPER_ADMIN`, `ADMIN`, `WALI_MURID`).

## Dokumen terkait

- `docs/SOT.md` — kontrak produk.
- `docs/FEATURES.md` — daftar fitur dan preview modul.
- `docs/IMPLEMENTATION_STATUS.md` — audit, keputusan konflik dokumen, dan status akhir implementasi.
- `AGENTS.md` — aturan pengembangan dan palet UI.
