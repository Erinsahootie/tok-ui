#!/usr/bin/env python3
"""Auto-UI: generate a tok-ui form from Tok or Rust functions.

Usage:
  python3 tools/autoui.py PROGRAM.tok [--tui OUT.tui]
      [--app OUT.tok] [--html OUT.html] [--ppm OUT.ppm]
  python3 tools/autoui.py PROGRAM.rs  [--tui OUT.tui]
      [--stub OUT.rs] [--html OUT.html]

Functions become cards with one field per parameter (type
chooses the control), a Run button, and an output line.
For Tok, --app emits a native program that embeds the form
and calls the real functions. For Rust, --stub emits wiring
that parses field values and calls the real functions; the
host supplies field values and displays the returned string.
HTML is produced by the tokui compiler when available; it is
the same form for browser preview and event wiring.
"""
import argparse, os, re, subprocess, sys

# strip_noise: strip noise.
def strip_noise(src, rust=False):
    """Strips comments and strings that would confuse parsing."""
    src = re.sub(r'//[^\n]*', '', src)
    src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)
    src = re.sub(r'"(?:\\.|[^"\\])*"', '""', src)
    return src

# split_top: split top.
def split_top(s):
    """Splits at top-level commas, respecting nesting."""
    out, depth, cur = [], 0, ''
    for c in s:
        if c in '([<': depth += 1
        elif c in ')]>': depth -= 1
        if c == ',' and depth == 0:
            out.append(cur); cur = ''
        else: cur += c
    if cur.strip(): out.append(cur)
    return [x.strip() for x in out if x.strip()]

# parse_tok: parse tok.
def parse_tok(src):
    """Parses Tok function signatures for auto-UI generation."""
    clean = strip_noise(src)
    fns = []
    for m in re.finditer(r'(?m)^(export\s+|extern\s+)?fn\s+(\w+)\s*\(', clean):
        if m.group(1): continue
        name = m.group(2)
        if name == 'main': continue
        i = m.end() - 1; depth = 0; j = i
        while j < len(clean):
            if clean[j] == '(': depth += 1
            elif clean[j] == ')':
                depth -= 1
                if depth == 0: break
            j += 1
        params = []
        for p in split_top(clean[i+1:j]):
            if ':' in p:
                n, t = p.split(':', 1); params.append((n.strip(), t.strip()))
        rest = clean[j+1:j+120]
        rm = re.match(r'\s*->\s*([^\s{!]+(?:\[[^\]]*\]\w*)?|!\w+|\[\]\w+)', rest)
        ret = rm.group(1) if rm else ''
        fns.append(dict(name=name, params=params, ret=ret, lang='tok'))
    return fns

# parse_rust: parse rust.
def parse_rust(src):
    """Parses Rust function signatures for auto-UI generation."""
    clean = strip_noise(src, rust=True)
    fns = []
    pat = re.compile(r'(?m)^\s*(pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(')
    for m in pat.finditer(clean):
        name = m.group(2)
        if name in ('main',) or name.startswith('test_'): continue
        i = m.end() - 1; depth = 0; j = i
        while j < len(clean):
            if clean[j] == '(': depth += 1
            elif clean[j] == ')':
                depth -= 1
                if depth == 0: break
            j += 1
        params = []
        for p in split_top(clean[i+1:j]):
            if p in ('self', '&self', '&mut self'): continue
            if ':' in p:
                n, t = p.split(':', 1)
                params.append((n.strip().replace('mut ', ''), t.strip()))
        rest = clean[j+1:j+160]
        rm = re.match(r'\s*->\s*([^{]+?)\s*(?:where|\{)', rest)
        ret = rm.group(1).strip() if rm else ''
        fns.append(dict(name=name, params=params, ret=ret,
                        lang='rust', pub=bool(m.group(1))))
    pub = [f for f in fns if f['pub']]
    return pub or fns

# kind: kind.
def kind(typ, lang):
    """Classifies a parameter or return type for the generated interface."""
    t = typ.replace(' ', '')
    if t in ('bool',): return 'checkbox'
    if t in ('i64','i32','i16','i8','u64','u32','u16','u8','usize','isize'):
        return 'int'
    if t in ('f64','f32'): return 'float'
    if t in ('[]u8','String','&str','&String','str'): return 'text'
    return 'text'

# esc: esc.
# esc: escapes text for the generated interface source.
def esc(s): return s.replace('\\', '\\\\').replace('"', '\\"')
# fid: fid.
# fid: builds the element id for a generated control UI: element id for a generated control..
def fid(fn, p): return f"f-{fn}-{p}"

# gen_tui: gen tui.
# UI: links to the generated form elements.
def gen_tui(fns, title):
    """Generates interface source from parsed functions UI: generated controls, one per parsed function."""
    lines = [f'window "{esc(title)}" {{',
             '  col pad=4 gap=3 grow=1 {',
             f'    heading "{esc(title)}"',
             '    label "Generated form. Run calls the function." dim',
             '    scroll id=auto-scroll grow=1 {',
             '      col gap=3 pad=2 {']
    for f in fns:
        lines.append('        card {')
        lines.append('          col gap=2 pad=3 {')
        sig = f"{f['name']}({', '.join(n+': '+t for n,t in f['params'])})"
        if f['ret']: sig += f" -> {f['ret']}"
        lines.append(f'            heading "{esc(f["name"])}"')
        lines.append(f'            label "{esc(sig)}" dim')
        for n, t in f['params']:
            k = kind(t, f['lang'])
            if k == 'checkbox':
                lines.append(f'            checkbox "{esc(n)}" id={fid(f["name"],n)}')
            else:
                ph = {'int':'0','float':'0.0','text':''}[k]
                lines.append(f'            input "{esc(n)} ({esc(t)})" '
                             f'id={fid(f["name"],n)} placeholder="{ph}"')
        lines.append(f'            button "Run {esc(f["name"])}" primary '
                     f'id=run-{f["name"]}')
        lines.append(f'            label "output: " id=out-{f["name"]}')
        lines += ['          }', '        }']
    lines += ['      }', '    }', '  }', '}']
    return '\n'.join(lines) + '\n'

# strip_tok_main: strip tok main.
def strip_tok_main(src):
    """Removes the main function from Tok source for embedding."""
    m = re.search(r'(?m)^fn\s+main\s*\(', src)
    if not m: return src
    i = src.find('{', m.end()); depth = 0; j = i
    while j < len(src):
        if src[j] == '{': depth += 1
        elif src[j] == '}':
            depth -= 1
            if depth == 0: break
        j += 1
    return src[:m.start()] + src[j+1:]

TOK_HELPERS = '''
fn au_cat(a:[]u8, b:[]u8) -> []u8 {
  out := alloc(u8, len(a) + len(b))
  for i in 0..len(a) { out[i] = a[i] }
  for i in 0..len(b) { out[len(a) + i] = b[i] }
  ret out
}
fn au_parse_i64(s:[]u8) -> i64 {
  n := 0; neg := false; i := 0
  if len(s) > 0 && s[0] == '-' { neg = true; i = 1 }
  for i < len(s) {
    if s[i] < '0' || s[i] > '9' { break }
    n = n * 10 + i64(s[i] - '0'); i += 1
  }
  if neg { ret 0 - n }
  ret n
}
fn au_parse_f64(s:[]u8) -> f64 {
  neg := false; i := 0; whole := 0.0; frac := 0.0; div := 1.0
  if len(s) > 0 && s[0] == '-' { neg = true; i = 1 }
  for i < len(s) && s[i] != '.' {
    if s[i] < '0' || s[i] > '9' { break }
    whole = whole * 10.0 + f64(s[i] - '0'); i += 1
  }
  if i < len(s) && s[i] == '.' {
    i += 1
    for i < len(s) {
      if s[i] < '0' || s[i] > '9' { break }
      div = div * 10.0
      frac = frac + f64(s[i] - '0') / div; i += 1
    }
  }
  if neg { ret 0.0 - whole - frac }
  ret whole + frac
}
fn au_fmt_i64(n:i64) -> []u8 {
  if n == 0 { ret "0" }
  neg := n < 0; if neg { n = 0 - n }
  buf := alloc(u8, 24); i := 24
  for n > 0 { i -= 1; buf[i] = u8(i64('0') + n % 10); n = n / 10 }
  if neg { i -= 1; buf[i] = '-' }
  ret sub(buf, i, 24)
}
fn au_fmt_f64(v:f64) -> []u8 {
  neg := v < 0.0; if neg { v = 0.0 - v }
  whole := i64(v)
  milli := i64((v - f64(whole)) * 1000.0 + 0.5)
  if milli >= 1000 { whole += 1; milli -= 1000 }
  ms := au_fmt_i64(milli)
  for len(ms) < 3 { ms = au_cat("0", ms) }
  out := au_cat(au_cat(au_fmt_i64(whole), "."), ms)
  if neg { ret au_cat("-", out) }
  ret out
}
fn au_fmt_bool(v:bool) -> []u8 { if v { ret "true" } ret "false" }
'''

# tok_arg: tok arg.
def tok_arg(fn, n, t):
    """Builds a Tok argument expression for a generated control."""
    k = kind(t, 'tok'); i = fid(fn, n)
    if k == 'checkbox': return f'(tu_checked("{i}") == 1)'
    if k == 'int': return f'au_parse_i64(tu_value("{i}"))'
    if k == 'float': return f'au_parse_f64(tu_value("{i}"))'
    return f'tu_value("{i}")'

# tok_fmt: tok fmt.
def tok_fmt(ret, expr):
    """Builds a Tok format expression for a result value."""
    t = ret.replace(' ', '')
    if t == '': return f'{expr}\n      tu_set_text(OUTID, "output: done")'
    if t.startswith('!'):
        inner = t[1:]
        return (f'r := {expr}\n'
                f'      tu_set_text(OUTID, au_cat("output: ", '
                f'{tok_fmt_expr(inner, "r")}))')
    return f'tu_set_text(OUTID, au_cat("output: ", {tok_fmt_expr(t, expr)}))'

# tok_fmt_expr: tok fmt expr.
def tok_fmt_expr(t, e):
    """Builds a Tok format expression for a typed value."""
    if t == 'bool': return f'au_fmt_bool({e})'
    if t in ('f64','f32'): return f'au_fmt_f64({e})'
    if t in ('[]u8',): return e
    return f'au_fmt_i64({e})'

# gen_tok_app: gen tok app.
# UI: links to the generated form elements.
def gen_tok_app(fns, src, tui, title):
    """Generates the token application."""
    body = strip_tok_main(src)
    body = re.sub(r'(?m)^use\s+"[^"]*"\s*$', '', body)
    dispatch = []
    for f in fns:
        args = ', '.join(tok_arg(f['name'], n, t) for n, t in f['params'])
        call = f"{f['name']}({args})"
        stmt = tok_fmt(f['ret'], call).replace('OUTID', f'"out-{f["name"]}"')
        dispatch.append(f'    if eq(id, "run-{f["name"]}") {{\n'
                        f'      {stmt}\n      ret true\n    }}')
    tui_esc = tui.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')
    return f'''// Generated by tools/autoui.py: native auto-UI app.
// Build with examples/build-autoui.sh pattern: compile this
// file with tokc and link examples/all_elements_host.c +
// hosts/linux_wayland.c. --selftest exercises dispatch.
use "tokui.tok"
extern fn ae_host_run(title:[]u8, w:i64, h:i64) -> i64 !io
extern fn ae_host_quit() -> i64 !io
extern fn ae_host_minimize() -> i64 !io
extern fn ae_host_maximize_toggle() -> i64 !io
extern fn ae_memcpy(dst:i64, src:[]u8) -> i64 !io
{body}
{TOK_HELPERS}
au_src := "{tui_esc}"
au_w := 720
au_h := 760
au_compiled := false
au_down := ""
fn au_compile() -> bool !io {{
  if tu_compile(au_src, "autoui.tui", au_w, au_h) != 0 {{
    eprint("autoui: "); eprint(tu_error()); eprint("\\n")
    ret false
  }}
  au_compiled = true
  ret true
}}
fn au_activate(id:[]u8) -> bool {{
{chr(10).join(dispatch)}
  ret false
}}
export fn ae_app_render(w:i64, h:i64, rgba:i64, stride:i64) -> i64 !io {{
  if w != au_w || h != au_h || !au_compiled {{
    au_w = w; au_h = h
    if !au_compile() {{ ret 1 }}
  }}
  tu_paint()
  y := 0
  for y < au_h {{
    rows := au_h - y
    if rows > 64 {{ rows = 64 }}
    data := tu_rgba_rows(y, rows)
    r := 0
    for r < rows {{
      ae_memcpy(rgba + (y + r) * stride,
                sub(data, r * au_w * 4, (r + 1) * au_w * 4))
      r += 1
    }}
    y += rows
  }}
  ret 0
}}
export fn ae_app_resize(w:i64, h:i64) -> i64 !io {{
  au_w = w; au_h = h; au_compiled = false; ret 1
}}
export fn ae_app_event(etype:i64, x:i64, y:i64, a:i64, b:i64) -> i64 !io {{
  if !au_compiled {{ if !au_compile() {{ ret 0 }} }}
  if etype == 3 {{ if tu_pointer_move(x, y) {{ ret 1 }} ret 0 }}
  if etype == 4 {{
    au_down = ""
    if tu_hit_test(x, y) {{
      au_down = tu_hit_id()
      ctl := tu_hit_control()
      if ctl == 1 {{ ae_host_minimize(); ret 1 }}
      if ctl == 2 {{ ae_host_maximize_toggle(); ret 1 }}
      if ctl == 3 {{ ae_host_quit(); ret 1 }}
    }}
    tu_pointer_down(x, y); ret 1
  }}
  if etype == 5 {{
    dirty := tu_pointer_up(x, y)
    if len(au_down) > 0 && tu_hit_test(x, y) &&
       eq(tu_hit_id(), au_down) {{
      if au_activate(au_down) {{ dirty = true }}
    }}
    au_down = ""
    if dirty {{ ret 1 }}
    ret 0
  }}
  if etype == 6 {{ tu_pointer_scroll(x, y, b); ret 1 }}
  ret 0
}}
fn main() -> i64 !io {{
  tu_init()
  if nargs() > 1 && eq(arg(1), "--selftest") {{
    if !au_compile() {{ ret 1 }}
    ok := true
{chr(10).join(f'    if !au_activate("run-{f["name"]}") {{ ok = false }}' for f in fns)}
    if ok {{ print("autoui selftest ok\\n"); ret 0 }}
    eprint("autoui selftest FAILED\\n"); ret 1
  }}
  ret ae_host_run("{esc(title)}", au_w, au_h)
}}
'''

# rust_arg: rust arg.
def rust_arg(fn, n, t):
    """Returns the rust argument."""
    i = fid(fn, n); tt = t.replace(' ', '')
    if tt == 'bool': return f'get("{i}") == "true"'
    if tt in ('String',): return f'get("{i}").to_string()'
    if tt in ('&str',): return f'get("{i}")'
    if tt in ('f64','f32'): return f'get("{i}").parse().unwrap_or(0.0)'
    return f'get("{i}").parse().unwrap_or_default()'

# gen_rust_stub: gen rust stub.
# UI: links to the generated form elements.
def gen_rust_stub(fns, src_name):
    """Generates the rust stub."""
    arms = []
    for f in fns:
        args = ', '.join(rust_arg(f['name'], n, t) for n, t in f['params'])
        call = f"crate::{f['name']}({args})"
        if f['ret']:
            body = f'format!("output: {{:?}}", {call})'
        else:
            body = f'{{ {call}; "output: done".to_string() }}'
        arms.append(f'        "run-{f["name"]}" => {body},')
    return f'''// Generated by tools/autoui.py from {src_name}.
// Wiring stub: include beside the source module, feed field
// values by generated id (f-<fn>-<param>), display the
// returned output string in out-<fn>. Checkbox fields send
// "true"/"false". Adjust crate:: paths if functions live in
// a submodule.
pub fn autoui_dispatch(
    button_id: &str,
    get: &dyn Fn(&str) -> &str,
) -> Option<String> {{
    Some(match button_id {{
{chr(10).join(arms)}
        _ => return None,
    }})
}}
'''

# main: main.
def main():
    """Program entry point."""
    ap = argparse.ArgumentParser(description='Generate tok-ui form from Tok/Rust functions')
    ap.add_argument('program')
    ap.add_argument('--tui'); ap.add_argument('--app')
    ap.add_argument('--stub'); ap.add_argument('--html')
    ap.add_argument('--ppm'); ap.add_argument('--title')
    a = ap.parse_args()
    src = open(a.program).read()
    rust = a.program.endswith('.rs')
    fns = parse_rust(src) if rust else parse_tok(src)
    if not fns:
        print(f'autoui: no functions found in {a.program}', file=sys.stderr)
        return 1
    title = a.title or os.path.splitext(os.path.basename(a.program))[0]
    tui = gen_tui(fns, title)
    tui_path = a.tui or (os.path.splitext(a.program)[0] + '.autoui.tui')
    open(tui_path, 'w').write(tui)
    print(f'autoui: {len(fns)} functions -> {tui_path}')
    if a.app:
        if rust:
            print('autoui: --app is Tok-only; use --stub for Rust', file=sys.stderr)
            return 2
        open(a.app, 'w').write(gen_tok_app(fns, src, tui, title))
        print(f'autoui: native app -> {a.app}')
    if a.stub:
        if not rust:
            print('autoui: --stub is Rust-only; use --app for Tok', file=sys.stderr)
            return 2
        open(a.stub, 'w').write(gen_rust_stub(fns, os.path.basename(a.program)))
        print(f'autoui: rust wiring stub -> {a.stub}')
    if a.html or a.ppm:
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        tokui = os.path.join(here, 'tokui')
        cmd = [tokui, tui_path, '--w', '720', '--h', '760']
        if a.html: cmd += ['--html', a.html]
        if a.ppm: cmd += ['--ppm', a.ppm]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print(r.stderr or r.stdout, file=sys.stderr); return r.returncode
        print('autoui: html/ppm via tokui compiler')
    return 0

if __name__ == '__main__':
    sys.exit(main())
