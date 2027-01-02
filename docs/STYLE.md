# Code and design style

Swirlbase Software 2027. GPL-3.0-or-later.

This guide is the shared style for every project in the family.
Documentation, comments, commit messages, package metadata, and
anything else published use corporate style and contain no personal
names. Package author and maintainer fields use the publisher name
above.

## Design

- One visual language across applications: neutral surfaces by
  default, inset wells for view panes, raised surfaces for popovers,
  dialogs, menus, and resting controls.
- Every main window carries its application icon at the top left.
  Tabs sit in the title bar after that icon. Window controls sit at
  the right: rocket minimize, double-ring maximize/restore, and a
  red square disintegrating close.
- Toolbar buttons are icon-only with tooltips by default. Visible
  labels are a toggleable view option.
- Settings and menus are plain, opaque, readable, and functional.
- Responsive behaviour is declared once and applies on every
  target: narrow widths stack panes, move sidebars into drawers,
  and enlarge touch targets.
- The same interface renders natively and in a browser. Only the
  available resolution changes.

## Code

- Small, lean, deterministic code. No heavy dependencies, bloated
  frameworks, or unnecessary heap allocation.
- Complete, compilable code only. No placeholder stubs.
- One solid fix per bug. When a fix fails, remove the old attempt
  before trying the next.
- Consistent naming within a project: a short module prefix, then
  a verb, then the subject (`fm_open_folder`, `tu_paint_node`).
- Four-space indentation in Tok, Rust, Python, and C. Generated
  files state that they are generated and name their generator.

## Comments

- Every function carries a comment directly above it stating what
  the function does, in one plain sentence:
  `// fm_open_folder: file manager — opens a folder.`
  The same rule applies in every language in the tree: Tok, Rust
  (`///` for public items), C and Objective-C (`/* ... */`),
  JavaScript, and Python (a docstring). A comment that only
  restates the function name does not count; say what it returns,
  changes, or guarantees.
- A function that drives or responds to a user-interface element
  also carries a link comment naming the element it connects to:
  `// UI: links to sidebar, breadcrumb, pane-list.`
  The names are the element ids used in the `.tui` source, so a
  reader can jump from code to interface and back. Where there is
  no single id, name the element kind, the event, or the host seam
  instead: `// UI: scroll element, addressed by element id.` or
  `// UI: host seam — window events and frame rendering.` Pure
  helpers (encoders, classifiers, arithmetic) carry no UI link.
- Section headers group related functions and state the boundary
  with neighbouring modules and host seams.
- Comments explain intent and invariants, not line-by-line
  mechanics. No personal names, no attribution quotes, no dates
  tied to a person.
- `tools/style_audit.py` reports function-comment coverage,
  UI-link comments, and personal-name hits across the source
  tree. New code keeps coverage at 100 percent for the files it
  touches.

Canonical family guide: `swirlbase-style/` (STYLE-GUIDE.md,
BRAND.md, CODE-STYLE.md, CHECKLIST.md, tokens.json). Where this
file and the family guide differ, the family guide wins and this
file is updated in the same change.
