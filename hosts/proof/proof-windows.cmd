@echo off
rem tok-ui Windows proof wrapper (see proof-windows.ps1).
rem Run from a Developer Command Prompt so cl.exe is on PATH:
rem   hosts\proof\proof-windows.cmd
powershell -ExecutionPolicy Bypass -File "%~dp0proof-windows.ps1"
exit /b %ERRORLEVEL%
