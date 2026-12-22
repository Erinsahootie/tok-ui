# tok-ui real-host proof: Windows (MSVC).
# Compile-proves the Win32 host + contract tests on a real
# Windows machine, and links the demo when tokui_lib.obj
# is present (tokc tokui_lib.tok --lib --target
# x86_64-windows). Run from a Developer PowerShell, or:
#   powershell -ExecutionPolicy Bypass -File hosts\proof\proof-windows.ps1
# Evidence: whole output + photo of the demo window.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
function Fail($msg) {
  Write-Host "PROOF windows: $msg"
  Write-Host "COMPLETELY FAILED!!!"
  exit 1
}
Write-Host "PROOF windows: $([System.Environment]::OSVersion.VersionString)"
if (-not (Get-Command cl -ErrorAction SilentlyContinue)) {
  Fail "cl.exe not found (open Developer PowerShell / install MSVC)"
}
$Out = if ($env:TOKUI_PROOF_OUT) { $env:TOKUI_PROOF_OUT } else { "$env:TEMP\tokui-proof-windows" }
New-Item -ItemType Directory -Force -Path $Out | Out-Null
cl /O2 /W3 hosts\tests\host_contract_test.c /Fe:"$Out\host_contract_test.exe"
if ($LASTEXITCODE -ne 0) { Fail "contract test compile failed" }
& "$Out\host_contract_test.exe"
if ($LASTEXITCODE -ne 0) { Fail "contract tests failed" }
cl /O2 /W3 /c hosts\windows_win32.c /Fo:"$Out\windows_win32.obj"
if ($LASTEXITCODE -ne 0) { Fail "Win32 host compile failed" }
cl /O2 /W3 /c hosts\host_demo.c /Fo:"$Out\host_demo.obj"
if ($LASTEXITCODE -ne 0) { Fail "host demo compile failed" }
Write-Host "PROOF windows: host + contract compile OK"
if (Test-Path "tokui_lib.obj") {
  cl /O2 hosts\host_demo.c hosts\windows_win32.c tokui_lib.obj `
    user32.lib gdi32.lib /Fe:"$Out\tokui-demo.exe"
  if ($LASTEXITCODE -ne 0) { Fail "demo link failed" }
  Write-Host "PROOF windows: demo linked: $Out\tokui-demo.exe"
  Write-Host "PROOF windows: run it, click/type, Esc quits; photo the window"
} else {
  Write-Host "PROOF windows: no tokui_lib.obj -- compile proof only."
  Write-Host "PROOF windows: build one: tokc tokui_lib.tok --lib --target x86_64-windows"
  if ($env:TOKUI_PROOF_COMPILE_ONLY -ne "1") {
    Fail "demo not linked (set TOKUI_PROOF_COMPILE_ONLY=1 to accept compile-only proof)"
  }
}
Write-Host "COMPLETED SUCCESS!!!"
