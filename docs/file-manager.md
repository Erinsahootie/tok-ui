# File manager

SPDX-License-Identifier: GPL-3.0-or-later

The tok-ui file manager is a native Tok application
(`examples/file-manager.tok`) with a thin C host shim
(`examples/file_manager_host.c`) over the Wayland host.
There is no browser and no HTML in the native program;
`examples/file-manager.tui` is the static layout contract
and compiles to HTML on its own for preview purposes.

## Build and run

Prerequisites (Debian): `python3`, `clang`, `pkg-config`,
`libwayland-dev`, `libxkbcommon-dev`, `wayland-protocols`,
`libwayland-bin`, and a tok-lang checkout beside tok-ui
(or `TOK_LANG=/path/to/tok-lang`).

```sh
sh examples/build-file-manager.sh
./file-manager            # home folder
./file-manager /some/dir  # start in a folder
./file-manager --list /some/dir
./file-manager --ppm /tmp/files.ppm /some/dir
./file-manager --selftest /path/to/fixture
```

Preview renders accept `--size 1440x900`,
`--view details|list|icons`,
`--split thumbnails|list|details`, `--info` and
`--select <name>`; the same options set the initial
window state for a normal run.

The build uses `--arena-mib 128`: the tok-ui pools alone
use most of the default 64 MiB arena, and the file
manager needs headroom for its path pools.

`--selftest` drives the real event path against a
fixture folder and performs real filesystem operations
inside it (create, rename, copy, cut, paste, trash,
undo, permanent delete, drag and drop), cleaning up
after itself. It never launches a real application: the
default opener is substituted with `true`. Point
`FM_TRASH_DIR` and `FM_CONFIG_DIR` at scratch folders to
isolate the trash and bookmarks during a selftest run.

## Features

- Dolphin layout: centred title (`<folder> - Files`),
  then one location row: back, forward, view mode,
  breadcrumb location bar (path-entry mode with Ctrl+L
  and `~` expansion), Split, search and the hamburger
  menu. Folder tabs appear in a tab row under the
  location row only when more than one tab is open.
  Search and filter rows appear only while open.
- Flat sidebar in Dolphin order: Places (Home,
  Desktop, Applications, Pictures, Videos, Trash,
  Downloads, Music, Documents), Remote (Network),
  Recent (Recent Files, Recent Locations, persistent
  bookmarks) and Devices (Root). Recent items and
  Network have no configured locations and say so in
  the status bar rather than showing placeholder data.
- No File/Edit/View menu bar and no toolbar above the
  folder view: the hamburger menu is the only menu and
  carries every action in Dolphin order with submenus
  (Create New, Select All, Edit, Undo Trash, Filter,
  New Tab, Open Terminal, Show Hidden Files, Sort By,
  View Mode, Zoom, Show Panels, Open, Go, Configure,
  Help, Quit). LibreOffice items appear under Create
  New only when the matching desktop entry is
  installed. Share copies the selected paths to the
  system clipboard as text. Extract is enabled for a
  selected archive and reports that archive extraction
  is not supported yet.
- Right-click menu: Open, Open With, Share, Cut, Copy,
  Paste, Rename, Undo, Move to Trash, Delete, New
  Folder, New File, Add Bookmark, Find, Open Terminal
  Here (starts in the current folder), Run in
  Terminal, Properties and Refresh.
- A single pane by default in icon view over a slim
  status bar. Details, list and icon views over the
  same entries; sorting by name, size, date or type
  with a reverse toggle; name filter.
- Properties dialog with three tabs: General,
  Sharing & Security (owner, group, permissions and
  the Run as program executable toggle) and Customize.
- Optional split pane: the Split menu adds a second
  pane in thumbnails, list or details view behind a
  draggable divider. Each pane has its own folder,
  history, folder tabs, view, sort, filter, search,
  selection and status bar; the active pane is marked
  in its header, clicking a pane activates it, and the
  sidebar, location row and hamburger menu act on the
  active pane. The clipboard, undo, bookmarks, theme
  and thumbnail cache are shared, so copy/cut in one
  pane pastes into the other, and dragging entries
  onto the other pane (or a folder in it) moves them
  there, with Ctrl to copy. Closing the split returns
  to the single pane.
- Optional details pane (Show Panels > Details Pane): a right-side
  pane with a large thumbnail preview and metadata
  (name, type, size, modified date, path, permissions,
  owner and the remaining property lines) for the
  active pane's selection, updating as the selection
  changes. It is distinct from the split pane and
  toggling it off returns the full width to the
  entries.
- Recursive name search (case-insensitive substring,
  depth cap 16, symlinked folders are not descended).
- Multi-selection: Ctrl+click, Shift+click range,
  Ctrl+A, arrow/Home/End/Page keys with Shift to extend,
  Space toggles, type-ahead prefix search.
- Cut, copy and paste with a name-conflict dialog
  (overwrite, keep both with automatic renaming, skip,
  cancel). Copy and move are recursive, preserve modes
  and timestamps on a best-effort basis, refuse to
  overwrite silently, and refuse a destination inside
  the source. Moves across filesystems fall back to
  copy-then-delete.
- Rename, new folder and new file prompts with name
  validation; conflicts are refused, never overwritten.
- Move to Trash with confirmation, using the
  freedesktop trash layout (`files/` plus `info/`
  `.trashinfo` records), and Ctrl+Z / Undo restore of
  the last trashed batch. Permanent delete
  (Shift+Delete) asks for confirmation separately and
  cannot be undone. The filesystem root and the home
  directory itself are refused as targets.
- Open with the default application (`xdg-open`), or
  Open With: installed applications discovered from
  `.desktop` files, plus a custom command (split on
  whitespace, no shell). Spawn failures are reported.
- Multiple folder tabs (maximum 8) per pane, each with
  its own navigation history; Ctrl+T, Ctrl+W, Ctrl+Tab.
- Status bar per pane: item count, selection count and
  size (or the single selected item), clipboard state,
  free space on the current filesystem, and truncation
  notices.
- Properties: type, size, modification date, path,
  permissions, owner, group, inode, link count, access
  and change dates, symlink target, and recursive
  contents count/size for folders (capped). Multiple
  selections report count and total file size.
- Drag and drop inside the window: drop a selection on
  a folder entry, tree folder, place, bookmark,
  breadcrumb, another tab or the other split pane to
  move it; hold Ctrl to copy.
- Keyboard shortcuts: Ctrl+C/X/V/A/Z/T/W/N/L/F/H,
  Ctrl+Shift+N (new folder), F2 rename, F5 refresh,
  Delete / Shift+Delete, Backspace (up), Alt+Left/
  Right/Up, Enter (open), Escape (close dialog, clear
  type-ahead/search), arrows, Home/End, Page Up/Down,
  type-ahead.
- Picture thumbnails in the thumbnail-grid view, the
  details pane and the properties sheet: files show a preview of themselves. Decoding
  uses system tools detected at runtime — ffmpeg,
  ImageMagick, gdk-pixbuf-thumbnailer, and format tools
  (djxl for JPEG XL, dwebp, rsvg-convert for SVG,
  heif-convert, avifdec, dcraw/exiftool embedded
  previews for camera RAW) — covering JPEG, PNG, GIF,
  BMP, TIFF, WebP (lossy, lossless and animated first
  frame), SVG, AVIF, HEIC/HEIF, ICO, PPM/PNM, TGA,
  QOI, JPEG XL (`.jxl`, `.jpegplus`) and RAW embedded
  previews where a decoder exists. Thumbnails are
  generated lazily for visible cells and cached in the
  XDG thumbnail cache
  (`$XDG_CACHE_HOME/thumbnails/normal/`, MD5-of-URI
  names with `Thumb::URI`/`Thumb::MTime` PNG text
  chunks; failures leave a `fail/tok-ui/` marker).
  With no decoder available, a small PNG/JPEG/GIF/PPM/
  lossless-WebP previews from the original via the
  toolkit's native decoder; anything else shows the
  generic image icon, never a fake preview.
  `FM_THUMB_DIR` overrides the cache root and
  `FM_THUMB_TOOLS=none` disables external decoders.
- Bookmarks persist to
  `$XDG_CONFIG_HOME/tok-ui/file-manager-bookmarks`
  (default `~/.config/tok-ui/file-manager-bookmarks`),
  one absolute path per line, written atomically.
  Copy/cut also places the selected paths on the system
  clipboard as text when the host supports it.

Environment overrides (documented test hooks, off by
default): `FM_TRASH_DIR`, `FM_CONFIG_DIR`, `FM_XDG_OPEN`.

## Limits

- A folder listing reads at most 512 entries and shows
  at most 128; search returns at most 512 results. The
  status bar states when a listing is truncated.
- Batch operations (clipboard, trash, undo) hold at
  most 64 paths; bookmarks at most 32; folder tabs at
  most 8; history at most 64 entries per tab.
- Paths are handled up to 2048 bytes.

## Known gaps relative to a mature file manager

- No video thumbnails, no archive creation/extraction
  (Extract reports this), no bulk rename, no custom
  actions, no volume mounting, cloud drives or network
  locations (SMB/SFTP), no tags, no file-content
  search, and no per-folder view settings. The split
  pane is a single optional second pane, not an
  arbitrary pane tree, and the details pane width is
  fixed.
- Drag and drop works inside the window only; there is
  no drag to or from other applications, and the file
  clipboard is internal (other applications receive the
  paths as plain text, not a `text/uri-list` file
  clipboard).
- Undo covers the last trash batch only, not rename,
  move, copy or permanent delete.
- The trash view is the trash `files/` folder itself:
  items can be restored with Undo right after trashing,
  or moved out manually, but there is no dedicated
  restore/empty-trash interface and original locations
  are not shown in the listing.
- Properties are read-only: permissions and ownership
  cannot be changed, and there is no emblem/icon
  customisation.
- Open With lists installed applications but does not
  mark the default for a type, remember a choice, or
  filter by MIME type.
- Search matches names only, includes hidden files,
  and does not descend into symlinked folders.
- Dialogs open as a full-window sheet rather than a
  floating overlay, a layout constraint of the current
  toolkit version.
- Long operations run synchronously; there is no
  progress dialog or cancellation for large copies.
