#!/usr/bin/env python3
"""Auto-UI generator tests: Tok + Rust parsing and output."""
import os, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import autoui

fails = []
def check(name, cond):
    """Records one test check result."""
    print(('ok ' if cond else 'FAIL ') + name)
    if not cond: fails.append(name)

tok = open(os.path.join(ROOT, 'examples/autoui-demo.tok')).read()
fns = autoui.parse_tok(tok)
check('tok fns', [f['name'] for f in fns] ==
      ['add', 'area', 'greet', 'is_even'])
check('tok params', fns[0]['params'] == [('a', 'i64'), ('b', 'i64')])
check('tok ret', fns[1]['ret'] == 'f64' and fns[3]['ret'] == 'bool')
tui = autoui.gen_tui(fns, 'demo')
check('tui buttons', all(f'id=run-{f["name"]}' in tui for f in fns))
check('tui checkbox bool', 'checkbox "loud" id=f-greet-loud' in tui)
check('tui fields', 'id=f-add-a' in tui and 'id=out-add' in tui)
app = autoui.gen_tok_app(fns, tok, tui, 'demo')
check('app dispatch', 'au_activate' in app and 'add(au_parse_i64' in app)
check('app main stripped', app.count('fn main') == 1)

rs = open(os.path.join(ROOT, 'examples/autoui-demo.rs')).read()
rfns = autoui.parse_rust(rs)
check('rust pub fns', [f['name'] for f in rfns] ==
      ['add', 'greet', 'scale'])
stub = autoui.gen_rust_stub(rfns, 'autoui-demo.rs')
check('rust stub', 'autoui_dispatch' in stub and
      'crate::greet' in stub and 'f-greet-loud' in stub)
rtui = autoui.gen_tui(rfns, 'demo')
check('rust tui', 'id=run-scale' in rtui)

with tempfile.TemporaryDirectory() as d:
    out = os.path.join(d, 'x.tui')
    r = subprocess.run([sys.executable,
                        os.path.join(ROOT, 'tools/autoui.py'),
                        os.path.join(ROOT, 'examples/autoui-demo.tok'),
                        '--tui', out], capture_output=True, text=True)
    check('cli generates', r.returncode == 0 and os.path.exists(out))

print(f'autoui tests: {13 - len(fails)}/13')
sys.exit(1 if fails else 0)
