@echo off
setlocal
cd /d "%~dp0"
set "ROOT=%~dp0"
title Start E-Absensi Darun Nahdhah

echo ============================================================
echo START E-ABSENSI DARUN NAHDHAH - LOKAL WINDOWS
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

if not exist node_modules (
  echo [ERROR] node_modules belum ada. Jalankan setup-absensi.bat terlebih dahulu.
  pause
  exit /b 1
)

echo Memulai backend Express di jendela terpisah...
start "E-Absensi API - port 4000" /D "%ROOT%" cmd /k "npm run server"

echo Memulai frontend Vite di jendela terpisah...
start "E-Absensi Web - port 5173" /D "%ROOT%" cmd /k "npm run dev:web"

echo.
echo Menunggu backend merespons...
timeout /t 4 /nobreak >nul
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:4000/api/health' -UseBasicParsing -TimeoutSec 3; Write-Host ('[HEALTH] HTTP ' + $r.StatusCode + ' ' + $r.Content) } catch { Write-Host '[HEALTH] Backend belum merespons. Periksa jendela E-Absensi API.' }"

echo.
echo ============================================================
echo Frontend : http://localhost:5173
echo Backend  : http://localhost:4000
echo Health   : http://localhost:4000/api/health
echo ============================================================
echo Login tersedia: superadmin / admin.cabang / wali.santri
echo Password dibaca dari SEED_*_PASSWORD di .env. Tidak ada login Santri.
echo Ganti password lokal: npm run reset-password ^<username^>
echo Tutup jendela API / Web untuk menghentikan aplikasi.
pause
exit /b 0
