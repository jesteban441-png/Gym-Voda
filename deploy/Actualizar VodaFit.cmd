@echo off
setlocal DisableDelayedExpansion
title VodaFit - Testing y Preview - Produccion bloqueada
set "VF_ROOT=%~dp0.."
if not exist "%VF_ROOT%\deploy\run.cjs" set "VF_ROOT=%USERPROFILE%\Documents\GitHub\Gym-Voda"
if not exist "%VF_ROOT%\deploy\run.cjs" (
  echo Motor no disponible en esta rama.
  pause
  exit /b 1
)
set "NODE_OPTIONS="
set "VF_PRODUCTION_READ_TOKEN="
set "GIT_TERMINAL_PROMPT=0"
set "GCM_INTERACTIVE=Never"
if /i "%~1"=="--configure-read" (
  "%ProgramFiles%\PowerShell\7\pwsh.exe" -NoProfile -File "%VF_ROOT%\deploy\access.ps1" production
) else if /i "%~1"=="--prepare" (
  node "%VF_ROOT%\deploy\run.cjs" --prepare
) else if /i "%~1"=="--configure" (
  node "%VF_ROOT%\deploy\run.cjs" --configure
) else if "%~1"=="" (
  node "%VF_ROOT%\deploy\run.cjs"
) else (
  echo PRODUCTION_DISABLED
  exit /b 1
)
set "rc=%errorlevel%"
if not "%rc%"=="0" echo Ensayo detenido. No publicar.
pause
exit /b %rc%
