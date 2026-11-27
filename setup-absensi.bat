@echo off
setlocal
cd /d "%~dp0"
title Setup E-Absensi Darun Nahdhah

echo ============================================================
echo SETUP E-ABSENSI DARUN NAHDHAH - LOKAL WINDOWS / XAMPP
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang. Install Node.js 20 atau 22, lalu jalankan ulang berkas ini.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm belum tersedia. Install Node.js lengkap lalu jalankan ulang.
  pause
  exit /b 1
)

echo [1/5] Memeriksa file project...
if not exist package.json (
  echo [ERROR] package.json tidak ditemukan. Jalankan berkas ini dari folder project.
  pause
  exit /b 1
)

if not exist .env (
  copy /Y .env.example .env >nul
  echo [INFO] .env dibuat dari .env.example.
  echo [PENTING] Buka .env dan ganti JWT_SECRET serta SEED_*_PASSWORD sebelum pemakaian nyata.
) else (
  echo [INFO] .env sudah ada dan TIDAK ditimpa.
)

echo.
echo [2/5] Pastikan XAMPP MySQL berjalan dan kedua database ini sudah dibuat manual
echo       melalui phpMyAdmin / mysql CLI:
echo         - e_absensi_darun_nahdhah
echo         - e_absensi_darun_nahdhah_test
echo       Skrip ini TIDAK melakukan CREATE, DROP, atau RESET database.
echo.
pause

echo [3/5] npm install ...
call npm install
if errorlevel 1 goto gagal

echo.
echo [4/5] Prisma generate ...
call npm run db:generate
if errorlevel 1 goto gagal

echo.
echo [5/5] Migrasi aman + seed database utama ...
call npm run db:setup
if errorlevel 1 goto gagal

echo.
echo [SELESAI] Setup berhasil.
echo Role yang dibuat: SUPER_ADMIN, ADMIN (Ustadz/Ustadzah), WALI_MURID.
echo Akun Santri lama dinonaktifkan, bukan dihapus; data santri tetap utuh.
echo Jalankan start-absensi.bat untuk menyalakan backend dan frontend.
pause
exit /b 0

:gagal
echo.
echo [GAGAL] Setup berhenti. Perbaiki pesan error di atas lalu ulangi.
echo Tidak ada database yang dihapus atau di-reset oleh skrip ini.
pause
exit /b 1
