#!/usr/bin/env python3
"""Style audit: function comments, UI-link comments, personal names.

Usage: python3 tools/style_audit.py [path ...]
With no paths, audits the shipped source tree: Tok, Rust, C,
Objective-C, JavaScript, and Python, skipping generated files,
vendor/test-double headers, binaries, and previews. A directory
path audits every source file under it. Prints one line per file.
Exit status is non-zero when a personal name is found or a
function has no comment above it (Python: no docstring or
comment). UI-link comments start with "UI:" in any comment form.
Swirlbase Software 2027. GPL-3.0-or-later.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE_EXTS = {".tok", ".rs", ".c", ".h", ".m", ".js", ".py"}
SKIP_DIRS = {"dist", "__pycache__", "target", "node_modules"}
SKIP_FILES = {"font.tok", "sightline.tok"}  # generated glyph tables
NAME_RE = re.compile(
    r"\b(Erin|Joel|Skinner|Horrell|Erinsahootie|infektedpc|Hootie)\b")
FN_RES = [
    # Tok and Rust
    re.compile(r"\s*(export\s+)?(pub(\(crate\))?\s+)?"
               r"(unsafe\s+)?(async\s+)?fn\s+([A-Za-z_]\w*)"),
    # Python
    re.compile(r"\s*(async\s+)?def\s+(\w+)"),
    # JavaScript: declarations, assignments, object methods
    re.compile(r"\s*(export\s+)?(async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\("),
    re.compile(r"\s*(var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*"
               r"(async\s+)?(function\s*\(|\([^)]*\)\s*=>)"),
    re.compile(r"\s*([A-Za-z_$][\w$]*)\s*:\s*(async\s+)?function\s*\("),
    re.compile(r"\s*([A-Za-z_$][\w$]*\.)+([A-Za-z_$][\w$]*)\s*=\s*"
               r"(async\s+)?function\s*\("),
    # Objective-C methods
    re.compile(r"^[-+]\s*\([^)]*\)\s*([A-Za-z_]\w*)"),
]
# C definitions/declarations at column 0 (or static/extern), with
# the opening brace or semicolon on the same or a following line.
C_START = re.compile(
    r"^(static\s+|extern\s+|inline\s+)*[A-Za-z_][\w\s\*]*?"
    r"\b([A-Za-z_]\w*)\s*\(")
C_SKIP = {"if", "for", "while", "switch", "sizeof", "return",
          "typedef", "struct", "enum", "union"}


def is_function(lines, i, ext):
    """Report whether line i starts a function in this language."""
    line = lines[i]
    if ext in (".c", ".h", ".m"):
        if line.strip().startswith(("/*", "@", "#", "typedef")):
            return False
        m = C_START.match(line)
        if m and m.group(2) not in C_SKIP and \
                "=" not in line.split("(")[0]:
            sig = line
            j = i
            while "{" not in sig and ";" not in sig and j - i < 6 \
                    and j + 1 < len(lines):
                j += 1
                sig += " " + lines[j].strip()
            return "{" in sig or ";" in sig
        if ext == ".m" and FN_RES[-1].match(line):
            return True
        return False
    if ext in (".tok", ".rs"):
        m = FN_RES[0].match(line)
        # WGSL shader entry points live inside shader strings.
        return bool(m) and not re.search(
            r"fn\s+(vs_|fs_)", line)
    if ext == ".py":
        return bool(FN_RES[1].match(line))
    if ext == ".js":
        return any(r.match(line) for r in FN_RES[2:6])
    return False


def audit(path):
    """Return (functions, commented, ui_links, name_hits) for one file."""
    lines = open(path, errors="ignore").read().splitlines()
    ext = os.path.splitext(path)[1]
    functions = commented = ui_links = 0
    for i, line in enumerate(lines):
        if "UI:" in line and line.strip().startswith(
                ("//", "/*", "*", "#")):
            ui_links += 1
        if is_function(lines, i, ext):
            functions += 1
            prev = [x.strip() for x in lines[max(0, i - 4):i]]
            nxt = lines[i + 1].strip() if i + 1 < len(lines) else ""
            # A docstring or comment as the first body line also
            # counts (multi-line signatures, nested helpers).
            body = ""
            for k in range(i + 1, min(len(lines), i + 7)):
                if lines[k].strip().startswith(('"""', "'''")):
                    body = lines[k].strip()
                    break
            if any(x.startswith(("//", "#", "/*", "*"))
                   for x in prev) or nxt.startswith(
                       ('"""', "'''", "#")) or body.startswith(
                       ('"""', "'''")):
                commented += 1
    names = sum(1 for line in lines if NAME_RE.search(line))
    # The audit blocklist itself is not an attribution.
    if os.path.basename(path) == "style_audit.py":
        names = 0
    return functions, commented, ui_links, names


def collect(paths):
    """Expand directory paths to source files, skipping generated."""
    out = []
    for path in paths:
        if os.path.isdir(path):
            for base, dirs, files in os.walk(path):
                dirs[:] = [d for d in dirs if d not in SKIP_DIRS
                           and not d.startswith(".")]
                for name in sorted(files):
                    if os.path.splitext(name)[1] in SOURCE_EXTS and \
                            name not in SKIP_FILES:
                        out.append(os.path.join(base, name))
        else:
            out.append(path)
    return out


def main(argv):
    """Audit the named files/directories, or the whole source tree."""
    paths = collect(argv[1:] or [ROOT])
    bad = 0
    totals = [0, 0, 0, 0]
    for path in paths:
        functions, commented, ui_links, names = audit(path)
        for k, v in enumerate((functions, commented, ui_links, names)):
            totals[k] += v
        pct = round(100 * commented / functions) if functions else 100
        rel = os.path.relpath(path, ROOT)
        print(f"{rel}: functions={functions} commented={commented} "
              f"({pct}%) ui_links={ui_links} name_hits={names}")
        if names or commented < functions:
            bad = 1
    functions, commented, ui_links, names = totals
    pct = round(100 * commented / functions) if functions else 100
    print(f"TOTAL: functions={functions} commented={commented} "
          f"({pct}%) ui_links={ui_links} name_hits={names}")
    return bad


if __name__ == "__main__":
    sys.exit(main(sys.argv))
