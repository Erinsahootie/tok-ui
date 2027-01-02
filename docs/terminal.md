# Terminal

The terminal example (`examples/terminal.tok` with the
`examples/terminal_host.c` host shim, layout contract in
`examples/terminal.tui`) is a native Tok application over
the Wayland host. There is no browser and no HTML in the
native path; the generated HTML is a layout preview only.

Each tab is a real shell session (`$SHELL` when executable,
otherwise `/bin/sh`) on a pseudo-terminal via `forkpty`
when available, with a labelled plain-pipe fallback. It is
a command-at-a-time terminal, not a full terminal
emulator: one command line runs at a time, ANSI escape
sequences are stripped from output (shell-integration
sequences are captured, see below), full-screen and
interactive programs are not supported, and a command
running past the 20 second timeout is interrupted, with
the session restarted and labelled if it does not recover.

## Features

- Tabs: up to eight independent shell sessions, each with
  its own scrollback, history, working directory, window
  title and last exit status. New tab opens in the current
  directory. Tab labels show the shell-reported title (or
  directory) and a non-zero exit status. `exit` closes the
  tab when another tab remains.
- Scrollback search: literal, case-insensitive, with match
  count, previous/next navigation with wrap-around, match
  highlighting, and scroll-to-match. `Ctrl+Shift+F` opens
  it; Escape closes it.
- Selection, copy and paste: drag over scrollback lines,
  `Ctrl+Shift+A` selects all, `Ctrl+Shift+Up`/`Down`
  extend the selection by keyboard, `Ctrl+Shift+C` copies
  the selection (or the whole scrollback when nothing is
  selected), `Ctrl+Shift+V` and middle-click paste.
  Paste is inserted into the command input and never run;
  a multi-line paste is cut to its first line and the
  status line says so. Selection is line-granular.
- Font: two house font families (Tok Mono, Sightline) and
  four sizes (the `size=` glyph scale, 1 to 4). System
  fonts are not loaded.
- Colour schemes: Midnight, Daylight, Solarized Dark,
  Solarized Light, Forest and Amber, applied live to the
  whole window including selection, search and link
  colours.
- Bell: a BEL in command output raises a visual `BELL`
  indicator when the visual bell is on, and writes BEL to
  the controlling terminal when the audible bell is on.
  Both are independent toggles in Preferences.
- Resize reflow: scrollback lines rewrap at the new width,
  the scroll position keeps its fraction of the
  scrollback, and the new column/row count is reported to
  the pseudo-terminal (`TIOCSWINSZ`, so `stty size` and
  full-width output agree with the window). Pipe sessions
  have no size to report.
- Shell integration: the working directory and exit status
  are reported after every command; OSC 0/2 window titles
  and OSC 7 directory reports are captured and shown in
  the tab label and session line. The shell environment
  carries `TERM_PROGRAM=tok-ui-terminal` and
  `TOK_UI_TERMINAL=1`.
- Preferences persist to
  `$XDG_CONFIG_HOME/tok-ui/terminal.conf` (otherwise
  `~/.config/tok-ui/terminal.conf`;
  `TOK_UI_TERM_CONFIG` overrides the path). The file is
  plain `key=value` text (`scheme`, `font`, `size`,
  `bell_visual`, `bell_audible`), written atomically with
  mode `0600`. Unknown keys are ignored on load.
- Keyboard shortcuts: `Ctrl+Shift+T` new tab,
  `Ctrl+Shift+W` close tab, `Ctrl+PageUp`/`Ctrl+PageDown`
  switch tab, `Ctrl+Shift+F` find, `Ctrl+Shift+C` copy,
  `Ctrl+Shift+V` paste, `Ctrl+Shift+A` select all,
  `Ctrl+Shift+Up`/`Down` extend selection, `Ctrl+L` clear
  scrollback, `Ctrl+C` clear the input line, `Ctrl+U`
  clear the input line, Up/Down history recall.
  Shortcuts are fixed, not configurable.
- Right-click menu: copy, paste, select all, find, open
  link on the selected line, new tab, close tab, clear
  scrollback.
- Link detection: `http://`, `https://` and `mailto:`
  links in scrollback are coloured; Ctrl+click opens one
  with `xdg-open`, as does the context menu entry. Other
  schemes are refused before any process starts.
- Transparency is not available: the host paints an opaque
  window buffer and has no alpha surface contract. The
  preferences panel states this; no transparency setting
  is offered.

## Assistant

The assistant panel is local-first: explain the last
error, suggest a command, summarize the last output, and
draft a command from a plain-language request. With no
endpoint configured these are deterministic local
heuristics, labelled as such, and nothing is sent
anywhere. Setting `TOK_UI_AI_URL` (and optionally
`TOK_UI_AI_KEY`, a bearer token read from the environment
only, never compiled in, displayed, or logged) enables an
endpoint that is contacted only when the user explicitly
asks the assistant for help; `https://` endpoints need a
libcurl build. On any endpoint failure the local heuristic
result is shown, labelled with the failure. A suggestion
is never run automatically: reviewing or drafting one
opens a confirmation dialog showing the exact command,
with a warning for destructive-looking commands, and only
its Run button executes it. Edit fills the input without
running; Cancel does nothing.

## Feature comparison with xfce4-terminal

| Feature | This terminal | xfce4-terminal |
| --- | --- | --- |
| Multiple tabs, independent shells | Yes, up to 8 | Yes, unlimited |
| Tab detach, reorder, manual rename | No | Yes |
| Split panes | No | No (single pane per tab) |
| Scrollback | 1024 lines per tab, 220 shown | Configurable, default 1000 |
| Scrollback search | Literal, case-insensitive, highlight, prev/next | Literal/regex options, highlight |
| Text selection | Line-granular drag and keyboard | Character and rectangular |
| Copy / paste | Yes, incl. middle-click paste; multi-line paste cut to first line | Yes, with paste-safety dialog |
| Font family | Two built-in families | Any system font |
| Font size | Four sizes | Any size |
| Colour schemes | Six built-in schemes | Presets plus full palette editing |
| ANSI SGR / 256-colour / truecolour rendering | No, sequences are stripped | Yes |
| Full-screen programs (vim, top, less) | No | Yes |
| Cursor addressing, alternate screen, mouse reporting | No | Yes |
| Visual and audible bell | Yes, independent toggles | Yes |
| Resize reflow, PTY size reporting | Yes | Yes |
| Shell integration (cwd, title, exit) | Yes, OSC 0/2/7 plus per-command report | Title/cwd via OSC; no exit badge |
| Preferences persistence | Yes, key=value file | Yes, xfconf |
| Keyboard shortcuts | Fixed set incl. Ctrl+Shift+T/W/C/V/F | Configurable |
| Right-click menu | Yes | Yes |
| Link detection and open | Yes, Ctrl+click or menu | Yes, Ctrl+click |
| Transparency / background image | No, opaque host buffer | Yes |
| Drop-down (quake) mode | No | Yes |
| Encoding selection, cursor shape/blink settings | No | Yes |
| Assistant (explain/suggest/summarize/draft, confirm-before-run) | Yes, local-first | No |

The honest summary: the everyday feature set (tabs,
search, selection, copy/paste, fonts, schemes, bell,
reflow, shell integration, preferences, shortcuts, menu,
links) is present and tested, and the assistant is an
addition xfce4-terminal does not have. It is not a
drop-in replacement for a VT emulator: programs that need
a cell grid, SGR colour, or interactive input do not work
in it, and that limitation is stated in the window, the
help text, and this document.

## Build and headless proofs

Build on Linux/Wayland (prerequisites in
`examples/build-terminal.sh`):

```sh
sh examples/build-terminal.sh
./terminal
```

The build uses `--arena-mib 96`: the tok-ui pools alone
use most of the default 64 MiB arena, and eight tab
scrollbacks need the headroom. The resulting binary is
about 1.7 MB; the 96 MiB arena is virtual BSS, touched
only as pools are used.

Headless proofs, no window:

```sh
./terminal --selftest
./terminal --run "echo hello"
./terminal --draft "list files"
./terminal --explain "some-command"
./terminal --show
./terminal --ppm /tmp/terminal.ppm
```

`--selftest` drives the real event path against real
shells in a fixture directory, with local heuristics
forced, a scratch preferences file, and link opening
reduced to validation, so it never contacts an endpoint,
rewrites user configuration, or opens a browser. An
optional path argument is the starting directory (or the
self-test fixture).

Licence: GPL-3.0-or-later (see `../LICENSE`).
