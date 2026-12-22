@echo off
setlocal DisableDelayedExpansion
title VodaFit - Actualizador protegido
set "VF_ROOT=%~dp0.."
if not exist "%VF_ROOT%\deploy\run.cjs" set "VF_ROOT=%USERPROFILE%\Documents\GitHub\Gym-Voda"
if not exist "%VF_ROOT%\deploy\run.cjs" (
  echo Motor no disponible en esta rama.
  pause
  exit /b 1
)
set "NODE_OPTIONS="
set "VF_PRODUCTION_READ_TOKEN="
set "VF_TESTING_READ_TOKEN="
set "VF_PREVIEW_AUTOMATION="
set "NODE_TLS_REJECT_UNAUTHORIZED="
set "GIT_SSL_NO_VERIFY="
set "GIT_TERMINAL_PROMPT=0"
set "GCM_INTERACTIVE=Never"
cd /d "%VF_ROOT%" || exit /b 1
if /i "%~1"=="--acceptance" (
  node "deploy\acceptance.cjs"
  if errorlevel 1 exit /b 1
  exit /b 0
)
if /i "%~1"=="--audit" (
  node "deploy\recurring.cjs" --audit
) else if /i "%~1"=="--resolve" (
  node "deploy\recurring.cjs" --resolve
) else if /i "%~1"=="--configure-read" (
  "%ProgramFiles%\PowerShell\7\pwsh.exe" -NoProfile -File "%VF_ROOT%\deploy\access.ps1" production
) else if /i "%~1"=="--prepare" (
  node "%VF_ROOT%\deploy\run.cjs" --prepare
) else if /i "%~1"=="--configure" (
  "%ProgramFiles%\PowerShell\7\pwsh.exe" -NoProfile -File "%VF_ROOT%\deploy\access.ps1" configure
) else if "%~1"=="" (
  node "%VF_ROOT%\deploy\recurring.cjs"
) else (
  echo PRODUCTION_DISABLED
  exit /b 1
)
set "rc=%errorlevel%"
if not "%rc%"=="0" echo Actualizacion detenida. Revisar el diagnostico.
pause
exit /b %rc%
