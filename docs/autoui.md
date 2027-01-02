# Auto-UI

Auto-UI generates a form interface from plain program
functions, for quick program building and testing without
writing interface code first.

## Tok

Generate the form, HTML preview, and a native application
that calls the real functions:

```sh
python3 tools/autoui.py program.tok \
  --tui program.tui --app program-ui.tok \
  --html program.html
```

Or generate the form and preview in one step with the
compiler CLI:

```sh
tokui --auto-ui program.tok --tui program.tui \
  --html program.html --check
```

Each function (except `main`, `extern`, and `export`)
becomes a card: one field per parameter, a Run button, and
an output line. Parameter types choose the control:
`bool` becomes a checkbox; integer, float, and text types
become input fields. The generated native application
embeds the form, parses field values, calls the function,
and displays the return value. It supports `--selftest`,
which exercises every Run dispatch headlessly. Build it
with the same host pattern as `examples/all-elements.tok`
(compile with the Tok compiler, link the platform host).

## Rust

```sh
python3 tools/autoui.py program.rs \
  --tui program.tui --stub program_ui.rs \
  --html program.html
```

Public functions become cards (all functions when none are
public; `main` and tests are skipped). The wiring stub
exposes `autoui_dispatch(button_id, get)`, where `get`
returns field values by generated id (`f-<fn>-<param>`;
checkboxes send `"true"`/`"false"`). It parses values,
calls the function, and returns the output string for
`out-<fn>`. Adjust `crate::` paths if functions live in a
submodule.

## HTML

The generated form compiles to HTML with the standard
compiler path. Browser controls emit the usual tok-ui
events (`tokui-change`, button ids `run-<fn>`), so a host
page can wire Run buttons to `autoui_dispatch` equivalents
or a backend. Native Tok applications execute functions
directly with no host wiring.

## Limits

Signature parsing is syntactic: generics, trait objects,
closures, and complex nested types fall back to text
fields. Error returns (`!T` in Tok, `Result` in Rust) are
displayed as output values. Generated forms are a starting
point for testing, not a substitute for a designed
interface.

## IDE integration

An IDE can offer Auto-UI as a run configuration: generate
the form from the current file, build the native
application or stub, and open the preview. For RustyIDE,
the integration point is its run/build action for Tok and
Rust files, invoking `tools/autoui.py` and opening the
generated `.tui` in the form designer; that change belongs
to the RustyIDE lane and is not implemented here.
