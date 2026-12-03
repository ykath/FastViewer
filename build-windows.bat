@echo off
chcp 65001 >nul
setlocal

echo ============================================
echo   LightPage Windows x64 Build Script
echo ============================================
echo.

set "PROJECT_ROOT=%~dp0"
set "MOBILE_APP=%PROJECT_ROOT%mobile-app"
set "CARGO_HTTP_MULTIPLEXING=false"

echo [1/5] Checking toolchain...
where node >nul 2>&1 || (echo ERROR: node not found & exit /b 1)
where npm >nul 2>&1 || (echo ERROR: npm not found & exit /b 1)
where rustc >nul 2>&1 || (echo ERROR: rustc not found & exit /b 1)
where cargo >nul 2>&1 || (echo ERROR: cargo not found & exit /b 1)
rustup target list --installed | findstr /c:"x86_64-pc-windows-msvc" >nul || (
  echo ERROR: Rust target x86_64-pc-windows-msvc is not installed
  exit /b 1
)
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" (
  echo ERROR: Visual Studio Installer vswhere.exe was not found
  exit /b 1
)
for /f "usebackq tokens=*" %%I in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS_PATH=%%I"
if not defined VS_PATH (
  echo ERROR: Microsoft Visual C++ x64 build tools are not installed
  exit /b 1
)
echo       Node, npm, Rust and Windows x64 target are ready.
echo       MSVC = %VS_PATH%
echo.

echo [2/5] Installing locked dependencies...
cd /d "%MOBILE_APP%"
call npm ci
if %errorlevel% neq 0 (echo ERROR: npm ci failed & exit /b 1)
node scripts\check-version.mjs
if %errorlevel% neq 0 (echo ERROR: version check failed & exit /b 1)
echo.

echo [3/5] Running frontend and Rust tests...
call npm run desktop:test
if %errorlevel% neq 0 (echo ERROR: desktop tests failed & exit /b 1)
echo.

echo [4/5] Building Windows executable and NSIS installer...
call npm run desktop:build
if %errorlevel% neq 0 (echo ERROR: Tauri build failed & exit /b 1)
echo.

echo [5/5] Collecting build artifacts...
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%MOBILE_APP%\scripts\collect-windows-artifacts.ps1"
if %errorlevel% neq 0 (echo ERROR: Windows artifacts could not be collected & exit /b 1)
echo ============================================
echo   BUILD SUCCESS - UNSIGNED WINDOWS BUILD
echo ============================================
echo NOTE: Unsigned builds may trigger Windows SmartScreen.

endlocal
