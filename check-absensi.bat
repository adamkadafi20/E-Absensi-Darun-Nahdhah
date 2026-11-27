@echo off
setlocal
cd /d "%~dp0"
title Cek Kesehatan E-Absensi Darun Nahdhah

echo ============================================================
echo CEK KESEHATAN E-ABSENSI DARUN NAHDHAH
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang.
  pause
  exit /b 1
)

if not exist .env (
  echo [ERROR] .env belum ada. Jalankan setup-absensi.bat terlebih dahulu.
  pause
  exit /b 1
)

echo [1/5] Memeriksa nama database (nilai rahasia tidak ditampilkan)...
node -e "import('dotenv/config').then(()=>import('./server/lib/db-target.js')).then(m=>{const primary=m.databaseNameFromUrl(process.env.DATABASE_URL);const test=m.databaseNameFromUrl(process.env.DATABASE_URL_TEST);m.assertPrimaryDatabase(process.env.DATABASE_URL);m.assertTestDatabase(process.env.DATABASE_URL_TEST);console.log('DB utama : '+primary);console.log('DB uji    : '+test)}).catch(e=>{console.error('[ERROR] '+e.message);process.exit(1)})"
if errorlevel 1 goto gagal

echo.
echo [2/5] Validasi skema Prisma...
call npx prisma validate
if errorlevel 1 goto gagal

echo.
echo [3/5] Build frontend...
call npm run build
if errorlevel 1 goto gagal

echo.
echo [4/5] Pengujian integrasi + smoke login Vite proxy pada database _test...
call npm test
if errorlevel 1 goto gagal

echo.
echo [5/5] Health backend (jika sedang berjalan)...
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:4000/api/health' -UseBasicParsing -TimeoutSec 3; Write-Host ('HTTP ' + $r.StatusCode + ' ' + $r.Content) } catch { Write-Host 'Backend belum berjalan. Jalankan start-absensi.bat.' }"

echo.
echo [SELESAI] Semua pemeriksaan lokal lulus.
echo Termasuk login 3 role lewat proxy Vite, cookie session, dan password salah.
echo Database utama tidak direset atau dihapus selama pemeriksaan.
pause
exit /b 0

:gagal
echo.
echo [GAGAL] Pemeriksaan berhenti. Perbaiki error di atas lalu ulangi.
pause
exit /b 1
