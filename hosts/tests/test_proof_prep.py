#!/usr/bin/env python3
"""Round 18 proof-prep static tests + Round 17 seam docs.

These tests claim NO real host: they check the proof
scripts/checklists exist, are executable and syntax-
clean, carry verdict lines and honest blockers, and
that the chrome seam doc keeps the Pluto boundary.
Real proof happens on real hardware (hosts/proof/).

Run: python3 hosts/tests/test_proof_prep.py
"""
import os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(
    os.path.dirname(os.path.abspath(__file__))))
PROOF = os.path.join(ROOT, "hosts", "proof")
passed = failed = 0
failures = []

def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
    else:
        failed += 1
        failures.append(f"{name}: {detail}")

def read(*parts):
    p = os.path.join(ROOT, *parts)
    return open(p).read() if os.path.exists(p) else ""

SH = ["proof-linux-hd4600.sh", "proof-macos.sh",
      "proof-android.sh", "proof-ios.sh"]
for name in SH:
    p = os.path.join(PROOF, name)
    src = read("hosts", "proof", name)
    check(f"proof/{name} exists+executable",
          os.path.isfile(p) and os.access(p, os.X_OK))
    r = subprocess.run(["sh", "-n", p],
                       capture_output=True, text=True)
    check(f"proof/{name} sh -n clean", r.returncode == 0,
          r.stderr.strip())
    check(f"proof/{name} verdict lines",
          "COMPLETED SUCCESS!!!" in src
          and "COMPLETELY FAILED!!!" in src)
    check(f"proof/{name} checks prerequisites first",
          "command -v" in src or "uname" in src)

hd = read("hosts", "proof", "proof-linux-hd4600.sh")
check("proof/hd4600 requires adapter by name",
      "HD Graphics 4600" in hd and "GPU painter:" in hd)
check("proof/hd4600 rejects software adapters",
      "llvmpipe" in hd and "NO ADAPTER" in hd
      and "SwiftShader" in hd or "swiftshader" in hd)
check("proof/hd4600 paints via wgpu example",
      "paint_tdl" in hd and "cargo test" in hd)

and_src = read("hosts", "proof", "proof-android.sh")
check("proof/android real NDK, aarch64 blocker named",
      "ANDROID_NDK_HOME" in and_src
      and "aarch64" in and_src and "BLOCKED" in and_src)
ios = read("hosts", "proof", "proof-ios.sh")
check("proof/ios real SDK, signing blocker named",
      "iphoneos" in ios and "iphonesimulator" in ios
      and "signing team" in ios and "BLOCKED" in ios)
mac = read("hosts", "proof", "proof-macos.sh")
check("proof/macos Darwin + Cocoa + contract",
      "Darwin" in mac and "macos_cocoa.m" in mac
      and "host_contract_test" in mac)
win = read("hosts", "proof", "proof-windows.ps1")
check("proof/windows MSVC + verdicts + demo obj",
      "cl /O2" in win and "windows_win32.c" in win
      and "COMPLETED SUCCESS!!!" in win
      and "COMPLETELY FAILED!!!" in win
      and "tokui_lib.obj" in win)
check("proof/windows cmd wrapper",
      "proof-windows.ps1" in
      read("hosts", "proof", "proof-windows.cmd"))
for src, name in ((and_src, "android"), (ios, "ios"),
                  (mac, "macos"), (win, "windows")):
    check(f"proof/{name} compile-only is opt-in labelled",
          "TOKUI_PROOF_COMPILE_ONLY" in src)

readme = read("hosts", "proof", "README.md")
check("proof/readme matrix covers five hosts",
      all(s in readme for s in
          ("HD 4600", "macOS", "Windows", "Android",
           "iOS")))
check("proof/readme sandbox failure is honest",
      "expected" in readme and "without a GPU" in readme
      and "not a defect" in readme)
checklist = read("hosts", "proof", "CHECKLISTS.md")
check("proof/checklists cover five hosts + evidence",
      all(s in checklist for s in
          ("HD 4600", "macOS", "Windows", "Android",
           "iOS", "Evidence")))
check("proof/checklist adapter line + blockers",
      "Adapter line observed" in checklist
      and "Blocked" in checklist)

seam = read("docs", "chrome-seam.md")
check("chrome/seam doc keeps Pluto boundary",
      "Not integrated" in seam and "prototype" in seam
      and "does not" in seam)
check("chrome/seam doc props + intents contract",
      "onNavigate" in seam and "onBookmark" in seam
      and "setProps" in seam)
chrome = read("runtime", "demo", "chrome.js")
check("chrome/component caps stated, no fetch",
      "MAX_TABS = 12" in chrome
      and "fetch(" not in chrome
      and "services.call" not in chrome)
check("chrome/demo host simulation present",
      "host simulation" in
      read("runtime", "demo", "chrome-demo.js"))

print(f"proof-prep tests: {passed} passed, {failed} failed")
for f in failures:
    print("FAIL", f)
sys.exit(1 if failed else 0)
