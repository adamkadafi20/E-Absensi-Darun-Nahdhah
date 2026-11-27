# IMPLEMENTATION STATUS — E-Absensi & E-Learning Darun Nahdhah

Diperbarui: 2026-11-26

## Ringkasan audit (TAHAP 1)

Project ditemukan di `C:\xampp\htdocs\e-absensi-darun-nahdhah`.

### Yang sudah benar dan dipertahankan
- Stack React 18 + Vite 6 + Tailwind 3; backend Express 4; Prisma 6 + MySQL; React sudah memakai REST API (`src/api/client.js` dengan `credentials: 'include'`), bukan dummy di `App.jsx`.
- Login satu pintu, cookie httpOnly + JWT, role dibaca dari DB (`server/lib/auth.js`, `server/routes/auth.js`), bcrypt, logout, ganti password, rate limit, helmet, CORS.
- Scope role sudah ada: `studentScopeWhere`, `reportScopeWhere`, `attendanceScopeWhere`, `assertStudentAccess`, `assertBranchAccess`.
- Alur poin sudah atomik + dedupe (`server/lib/points.js`): saldo awal 500, transaksi hanya saat APPROVED, bonus pelapor setelah verifikasi, koreksi append-only, denda laporan palsu, audit log.
- Seed sumber sudah memuat 53 nama (22/26/5), 12 kegiatan, 37 pelanggaran + 111 level, 5 prestasi, 10 reward, 12 setting sesuai dokumen; idempotent via upsert.
- `npm run build` **berhasil** (baseline sebelum perubahan).
- `docs/seed-source/` berisi `.docx` **dan** `.txt` untuk kedua dokumen sumber — tidak perlu meminta dokumen tambahan.
- Terdapat migration awal `20261116034740_init` dan `migration_lock.toml`.

### Temuan masalah (prioritas)
1. **MySQL/XAMPP tidak berjalan** pada audit (127.0.0.1:3306 tertutup) → integrasi/test DB belum bisa diverifikasi.
2. `.env` **tidak memiliki `DATABASE_URL_TEST`**; `server/tests/setup-db.js` meng-hardcode URL test dan melakukan `DROP DATABASE` tiap `npm test` → melanggar aturan "jangan hapus database pengujian / jangan reset otomatis".
3. **Kandidat login gagal**: `upsertUser()` di `prisma/seed.js` tidak memperbarui `passwordHash` saat username sudah ada. Jika hash lama != `SEED_*_PASSWORD`, login 401 walaupun seed "sukses". Perlu diagnosis hash aktual (tanpa mencetak rahasia) dan perbaikan seed yang aman (tanpa mengarang password).
4. Seed mencetak **password plaintext** ke console; halaman login DEV juga menampilkan password development. Harus disembunyikan.
5. **8 halaman masih memakai `GenericPage.jsx` berisi data dummy/statistik palsu** (Hukuman, Reward, Asrama, Cabang, Laporan Poin, Pengguna, Audit Log, Pengaturan). Harus diganti API-backed.
6. `src/data/master.jsx` masih memuat santri/cabang/asrama/reward/hukuman/agenda fiktif; dipakai beberapa halaman dan import Excel. Harus dipisahkan: konstanta UI boleh tetap, data produksi dari API.
7. **E-Learning belum ada sama sekali**: tidak ada model Prisma, role SANTRI, endpoint, atau halaman frontend.
8. Role `SANTRI` belum ada di `RoleName` / seed / auth permissions.
9. **Admin Cabang dapat mereview laporan** (`/api/reports/:id/review`) dan **menyetujui penukaran reward** (`/api/rewards/.../review`) — harus menjadi kewenangan Super Admin saja; Admin Cabang hanya membuat laporan.
10. `POST /api/students/import` **tanpa transaksi DB**, duplikat dalam file baru terdeteksi saat create gagal; laporan baris gagal belum aman dari partial write.
11. `PATCH /api/students/:id` mengizinkan perubahan NIS (SOT: NIS tidak berubah saat edit).
12. Tahfidz: Admin Cabang belum dibatasi secara ketat pada santri yang benar-benar ditugaskan (baru cek cabang).
13. PDF laporan belum memakai logo resmi di header.
14. Belum ada endpoint **forgot password** (dan UI), belum ada validasi `DATABASE_URL` mengarah ke DB utama sebelum migrasi, belum ada pemeriksaan nama DB test.
15. `server/tmp-check.js`, `server/tmp-reset-users.js` adalah file sementara yang perlu diaudit/dibersihkan (belum dihapus).
16. Belum ada file `.bat` dan README belum menjelaskan cara menjalankan lokal.
17. Test integrasi ada (login 3 role, isolasi, alur poin, absensi, tahfidz, reward, PDF, dashboard) tetapi belum bisa dijalankan karena DB mati; belum menguji E-Learning, upload, dan email/forgot password.

## Rencana perubahan (TAHAP 2–10)

- **TAHAP 2**: perbaiki login (diagnosis hash via script redacted), seed password selaras dengan `.env` tanpa plaintext log, hapus password dari UI, tambah forgot password (token hashed di DB, endpoint + UI).
- **TAHAP 3**: tambah `DATABASE_URL_TEST` ke `.env`/`.env.example`; script `server/env.js` menolak DB test untuk server produksi; ubah `setup-db.js` menjadi non-destruktif + verifikasi suffix `_test`; migrasi baru untuk role SANTRI + 13 model E-Learning; seed idempotent tanpa data fiktif tambahan; guard nama DB sebelum migrate.
- **TAHAP 4**: API E-Learning lengkap + upload terproteksi + role/branch/student scoping; batasi approval report & redemption ke Super Admin; perbaiki import Excel transaksional; kunci NIS saat edit; perbaiki pembatasan Tahfidz; PDF header logo.
- **TAHAP 5–6**: rapikan modul E-Absensi & poin yang sudah ada tanpa menimpa yang benar.
- **TAHAP 7–8**: ganti 8 `GenericPage` dengan halaman API nyata; bangun portal E-Learning (Super Admin/Admin/Santri/Wali); sidebar role-aware; empty state.
- **TAHAP 9**: `start-absensi.bat`, `setup-absensi.bat`, `check-absensi.bat`, README.
- **TAHAP 10**: jalankan MySQL, migrasi aman, seed, `npm run build`, `npm test` (DB `_test`), tambah test E-Learning/upload/keamanan.

## Catatan konflik dokumen
`AGENTS.md` dan `SOT.md` menyatakan rilis frontend dengan data dummy dan tanpa backend. Instruksi master pengguna **menggantikan** batasan tersebut (integrasi DB/API penuh, tanpa data dummy produksi). Dokumen lama tidak dihapus; hanya statusnya yang dicatat di sini.

## Penyederhanaan role & diagnosis login (tambahan 2026-11-26)

Bagian TAHAP 1–10 di atas adalah catatan historis. Permintaan terbaru menyederhanakan login menjadi **tepat tiga role**:

- `SUPER_ADMIN`, `ADMIN` (label `Admin (Ustadz/Ustadzah)`), `WALI_MURID` (label `Wali Murid`).
- `ADMIN_CABANG` dipetakan ke `ADMIN`; `WALI_SANTRI` dipetakan ke `WALI_MURID`; `SANTRI` dihapus sebagai role login.
- Akun login Santri lama `dn-24001` dipindah ke `WALI_MURID`, `status = NONAKTIF`, `portalStudentId = null`. Akun dan seluruh `Student` tidak dihapus; relasi `guardian_students` tetap utuh.
- Migrasi aman `20261126140000_simplify_roles`: widen enum → pulihkan nama kosong → map role → nonaktifkan akun SANTRI → hapus role SANTRI → narrow enum. Tidak ada `DROP`/`TRUNCATE`/reset database.
- E-Learning tetap berfungsi tanpa login Santri. Super Admin/Admin mencatat submission dan hasil kuis atas nama santri yang terdaftar pada kelas; Wali Murid hanya membaca nilai/progres.
- Izin UI disesuaikan: Admin tidak lagi memiliki `reports:review`, `reports:correct`, `redemptions:review`, `audit:read`; Wali Murid tidak memiliki `reports:create:self`.

Diagnosis "Permintaan gagal":

- Penyebab: klien menggantikan error asli saat respons bukan JSON/transport gagal, dan CORS menolak `http://127.0.0.1:5173` karena `APP_ORIGIN` hanya `http://localhost:5173`.
- Perbaikan: `src/api/client.js` menampilkan pesan server asli + `requestId`; network error memiliki pesan eksplisit; CORS development mengizinkan origin `localhost`/`127.0.0.1`, production tetap hanya `APP_ORIGIN`.
- Logging aman: endpoint, method, status, durasi, `requestId`, dan `errorType`. Tidak ada body, cookie, JWT, password, `JWT_SECRET`, `DATABASE_URL`, atau isi `.env` yang dicatat.
- `npm run reset-password <username>` tersedia untuk reset lokal interaktif; password tidak dicetak dan hanya akun terpilih yang berubah.

## Status akhir — 2026-11-26 (setelah penyederhanaan role)

### Progres tahap
- [x] TAHAP 1 — audit struktur, dokumen, schema, seed, backend, frontend, dan build baseline.
- [x] TAHAP 2 — hash seed diselaraskan tanpa password acak; password tidak dicetak/ditampilkan; forgot/reset password dengan token SHA-256, SMTP opsional, dan `devToken` hanya di response development.
- [x] TAHAP 3 — `DATABASE_URL_TEST` ditambahkan; guard nama DB aktif; migrasi/test non-destruktif tanpa `DROP`/`CREATE`; migration E-Learning + portal + role `SANTRI`; seed idempotent sesuai dokumen sumber.
- [x] TAHAP 4 — API E-Learning lengkap, upload terproteksi, scope cabang/wali/santri di server, approval report/reward hanya Super Admin, import Excel transaksional, NIS bersifat tetap saat edit, pembatasan Tahfidz, dan PDF berlogo.
- [x] TAHAP 5–8 — semua modul operasional frontend memakai API; halaman demo lama tetap ada tetapi tidak dirender; tidak ada opsi “Semua Santri”.
- [x] TAHAP 9 — `start-absensi.bat`, `setup-absensi.bat`, `check-absensi.bat`, dan README lokal dibuat/diperbarui.
- [x] TAHAP 10 — MySQL aktif, migrasi aman pada DB utama dan DB uji, seed, build, dan seluruh pengujian integrasi lulus.
- [x] TAMBAHAN — Role disederhanakan menjadi 3, akun SANTRI lama dinonaktifkan, login/frontend/backend diuji ulang lewat proxy Vite, logging diagnostik aman, dan reset password lokal tersedia.

### Data utama setelah seed
| Entitas | Jumlah |
| --- | ---: |
| Role / user | 3 / 4 (3 aktif, 1 akun Santri lama nonaktif) |
| Cabang / asrama | 1 / 3 |
| Santri | 53 (Kobong A 22, Kobong B 26, Kobong C 5) |
| Kegiatan | 12 |
| Pelanggaran / level hukuman | 37 / 111 |
| Prestasi / reward | 5 / 10 |
| Poin awal per santri | 500 |

Akun development aktif: `superadmin` (Super Admin), `admin.cabang` (Admin Ustadz/Ustadzah), `wali.santri` (Wali Murid, terhubung ke Biyu). Akun `dn-24001` tetap ada tetapi **NONAKTIF** dan tidak dapat login. Kata sandi dibaca dari `SEED_*_PASSWORD` di `.env` dan sengaja tidak dicetak.

### Pengujian terakhir
- `npx prisma validate`: **LULUS**.
- `npm run build`: **LULUS** (vite 6.4.5, 1598 modul). Peringatan bundle >500 kB bersifat non-blocking.
- `npm test`: **24/24 LULUS** pada `e_absensi_darun_nahdhah_test` (migrasi `deploy` + seed non-destruktif; tanpa reset/drop). Terdiri dari 5 test path/klien API, 18 test integrasi, dan 1 smoke login lewat proxy Vite.
- Smoke frontend sungguhan: helper `withApiBase()` memetakan `/auth/login`, `/auth/logout`, `/auth/me` ke `/api/...` secara idempoten; `api.post()` tetap memakai `credentials: 'include'`. Body kosong ke `POST /api/auth/login` menghasilkan `422 VALIDATION_ERROR` dengan `X-Request-Id` dari Express. Login tiga role pada database uji `200`, cookie `HttpOnly` + `SameSite=Lax`, `/api/auth/me` `200`, sesi tetap `200` setelah refresh halaman, logout `200`, dan password salah `401 INVALID_CREDENTIALS`. Tidak ada password/token yang dicetak.
- Verifikasi port tetap: backend `http://localhost:4000` + Vite `http://localhost:5173` dijalankan ulang. `POST /api/auth/login` body kosong `422` (URL lama `/auth/login` `404` dari Vite); `admin.cabang` dan `wali.santri` login `200`, `me` `200`, sesi setelah refresh `200`, logout `200`, dan `me` tanpa cookie `401`. Log backend mencatat endpoint dengan prefix `/api` utuh. Akun `superadmin` pada database utama lokal tetap `401 INVALID_CREDENTIALS` karena hash lama tidak cocok dengan `SEED_SUPERADMIN_PASSWORD`; kata sandi tidak diubah sesuai instruksi, verifikasi Super Admin memakai database uji melalui proxy yang sama. Kedua server dihentikan setelah smoke.
- Cakupan test: health publik, seed & seeded count, tiga role kanonik + akun SANTRI lama nonaktif, import transaksional, NIS immutable, login tiga role, password salah/akun nonaktif/logout/cookie persisten, isolasi cabang/wali, proteksi endpoint, filter query lintas santri/cabang, alur laporan & bonus pelapor, dedupe absensi, Tahfidz & konflik jadwal, reward, audit log/notifikasi/pengaturan/PDF, dashboard per role, E-Learning tanpa login Santri (kelas, enroll, materi, tugas, submission oleh Admin/Super Admin, grade, kuis, attempt, nilai Wali, pengumuman, progres, file terproteksi), dan forgot/reset password dengan pengembalian password seed.
- `check-absensi.bat` mencakup nama database, `prisma validate`, `npm run build`, `npm test`, dan health backend bila aktif. Endpoint health tersedia tanpa sesi.

Catatan log: test import duplikat memicu pesan Prisma `Unique constraint failed` yang sudah ditangani menjadi response 422 `IMPORT_DUPLICATE_NIS`; pesan tersebut bukan secret dan transaksi tetap dibatalkan seluruhnya. Peringatan depresasi `package.json#prisma` juga non-blocking.

### File utama yang dibuat/diubah
- Konfigurasi & dokumentasi: `.env.example`, `README.md`, `docs/IMPLEMENTATION_STATUS.md`, `package.json`, `vite.config.js`, `.gitignore`.
- Database: `prisma/schema.prisma`, `prisma/seed.js`, `prisma/migrations/{20261116034740_init,20261126120000_elearning_santri_portal,20261126130000_fix_quiz_option_relation,20261126140000_simplify_roles}/migration.sql`.
- Backend: `server/app.js`, `server/env.js`, `server/db.js`, `server/lib/{auth,db-target,mailer,serialize,upload,points,validate}.js`, `server/routes/{auth,students,attendance,activities,tahfidz,reports,rewards,learning,dashboard,users,branches,dormitories,settings,notifications,audit,admin}.js`, `server/scripts/{migrate,reset-password,check-login,diagnose-login}.js`, `server/tests/{env-setup,setup-db,api-client-path.test,integration.test,frontend-proxy.test}.js`.
- Frontend: `src/App.jsx`, `src/ui.jsx`, `src/api/{client,hooks}.js`, `src/pages/{ApiModules,SantriExcelApi,ResourcePage,DashboardPage,LaporanPoinPage,RewardPage,PelanggaranPage,AsramaPage,CabangPage,PenggunaPage,AuditPage,PengaturanPage}.jsx`, `src/learning/{LearningPage,PortalPage}.jsx`, `src/lib/constants.js`, `src/kegiatan/ActivitiesPage.jsx`.
- Skrip Windows: `start-absensi.bat`, `setup-absensi.bat`, `check-absensi.bat`.
- File sementara berisiko `server/tmp-reset-users.js`, `server/tmp-check.js`, dan berkas `.tmp.mjs` diagnosa/login sudah dihapus; tidak ada perintah git reset/clean/commit/push/merge/deploy otomatis yang dijalankan.

### Cara menjalankan
1. Aktifkan MySQL XAMPP dan buat dua database secara manual (`e_absensi_darun_nahdhah`, `e_absensi_darun_nahdhah_test`).
2. Salin `.env.example` ke `.env`, isi `JWT_SECRET`, URL database, dan `SEED_*_PASSWORD`.
3. Jalankan `setup-absensi.bat`, lalu `start-absensi.bat`.
4. Buka `http://localhost:5173`; API di `http://localhost:4000` dan health di `/api/health`.
5. Jalankan `check-absensi.bat` untuk validasi akhir.

### Batasan yang masih berlaku
- Ini adalah rilis lokal/development, bukan rilis produksi/online. Secret, HTTPS, SMTP produksi, backup otomatis, object storage, deployment backend, dan audit eksternal belum termasuk dalam scope.
- Semua fitur memakai data DB nyata; halaman demo lama hanya dipertahankan sebagai referensi UI dan tidak dirender.
- Modul kategori santri tetap memakai gate Ikhwan/Akhwat tanpa opsi “Semua Santri”.
- `AGENTS.md`, `docs/SOT.md`, dan `docs/FEATURES.md` masih memuat istilah role lama. Dokumen kontrak tidak diubah tanpa persetujuan; implementasi mengikuti tiga role kanonik sesuai permintaan terbaru.
- Otorisasi sudah diverifikasi server untuk skenario lokal, tetapi tetap wajib ditinjau sebelum pemakaian publik.
