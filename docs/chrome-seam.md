# Browser chrome prototype seam (Round 17, 0.21.0)

Status: **seam/demo in tok-ui only. Not Pluto.**
Erin, 2026-12-21: the Pluto bookmark dock is "just a
mockup idea for now" — do not implement it in real
Pluto until she says otherwise. This round does not
touch the Pluto tree, fetch pages, or own browser
state. It proves, inside tok-ui, the component shape
a host would drive if/when she orders chrome work:
tabs, address bar, bookmark dock, loading line, page
slot. `runtime/demo/chrome-demo.js` plays the host.

## Ownership (the seam)

| Side | Owns |
|---|---|
| Host (Pluto later / rustos shell / test) | tabs, history, bookmarks, page pixels, network, loading progress, favicons, persistence |
| Chrome component (`runtime/demo/chrome.{tui,js}`) | view only + ephemeral state: dock open/edit mode, address draft while typing |

Chrome never navigates, never mutates a tab, never
saves a bookmark. It emits **intents**; the host
answers by mutating its own state and pushing the new
truth back with `instance.setProps({...})`. A click
that the host ignores therefore changes nothing —
by design, and the demo's status line names every
intent so a dead click is visible, not silent.

## Props in (host -> chrome)

```js
ui.embed("chrome.tui", {
  key: "chrome",
  tabs: [{title, url}, ...],   // horizontal tab strip
  active: 0,                    // selected tab index
  bookmarks: [{title, desc, url}, ...],
  address: "https://...",       // active tab's URL
  loading: 0,                   // 0 idle, 1..100 percent
  canBack: false, canForward: false,
  starred: false,               // current page bookmarked
  slots: { page: "..." },       // optional host page source
  // intent callbacks, all optional:
  onTab(i), onCloseTab(i), onNewTab(),
  onNavigate(url), onBookmark(i),
  onAddBookmark(), onRemoveBookmark(i),
  onNav("back" | "forward" | "reload"), onStar()
})
```

## Behaviour proven by the demo + tests

- Tabs horizontal (Erin's settled mockup layout),
  selected tab `sel`, per-tab close `x`, `+` new tab.
- Address field: click to edit, draft starts from
  `props.address`, typing/Backspace edit the draft,
  Enter or Go emits `onNavigate(draft)`, Escape
  cancels back to `props.address`. Keystrokes only
  land while chrome is focused *and* editing, so tab
  or bookmark clicks never leak typing into the field.
- Back/forward render `disabled` from
  `canBack`/`canForward` and do not dispatch while
  disabled; Reload and Star always dispatch.
- Bookmark dock: vertical column of icon-only buttons
  (initial-letter badge — no favicon fetch in a seam;
  the host would supply favicon images), tooltip =
  `title - desc`, Hide/Show simulates the auto-hide
  (edge hover/focus reappear is a host pointer seam).
  First star button toggles Bookmarks (edit)/(save);
  edit mode adds a remove `x` per bookmark and a
  trailing `+` Add bookmark, and bookmark buttons do
  not navigate while editing.
- Loading: `loading > 0` shows a bottom
  `Loading NN%` label + progress. The real Pluto
  indicator (Firefox-style semi-transparent bottom
  overlay, text-width only, gone when done) is
  host-composited over page pixels; a component
  cannot float over pixels it does not own, so the
  seam carries the data and the host owns the overlay.
  Same for the address-bar gradient fill while
  loading: host paint, not chrome state.
- Page slot: `ui.slot("page", fallback)` splices
  host-supplied `.tui` source with host ids intact;
  without it, a labelled placeholder panel shows
  where the host paints.

## Honest partials

- Caps: click handlers pre-register for 12 tabs and
  12 bookmarks. More entries render but do not
  dispatch. The host's lists are never truncated —
  this is a demo dispatch cap, stated here, and the
  first thing a real host integration would lift
  (dynamic handler registration in the prelude).
- No favicon fetch/cache, no drag-reorder tabs or
  bookmarks, no tab overflow menu, no address
  autocomplete/history dropdown, no find bar, no
  context menus. All host data/services, none of
  them chrome view state.
- Dock tooltips are delayed (`delay=600`, hover/focus
  only); when shown natively the bubble ellipsizes in
  the narrow dock column (it cannot float over the
  page from inside the component). HTML output
  carries the full `title - desc` text. A real host
  floats the tooltip like the loading overlay.
- Slot page source is static per embed (re-embed or
  declarative children block for dynamic content);
  a real host paints the page itself and would not
  use the slot at all.
- Window controls (settled 2026-12-22 evening: blue
  rocket / Violet square / double-ring restore / red
  pixel-delete B) belong to the host window, not chrome;
  the demo's `window` primitive already paints them.

## Host adapter: pluto-chrome.js (2026-12-23)

Erin priority: Pluto onto tok-ui, chrome (tabs/
toolbar) first, canvas later. `runtime/shell/
pluto-chrome.js` is the host side of this seam,
wiring `BrowserModel` (tabs/history/bookmarks/
loading truth) to the chrome component:
`props()` shapes model truth into the props above
(plus `overflow` counting tabs/bookmarks beyond
chrome's 12-handler dispatch cap, so the cap is
visible, not silent), the `on*` handlers answer
chrome intents by mutating the model and forwarding
page-load intents (`browser-navigate`/`browser-stop`)
to the real host via `opts.onIntent`, and
`reportLoad(tabId, {title, progress, done})` takes
host truth back. Refusals (unsafe scheme, unknown
tab, no active tab) return `{ok:false, error}` and
set `status()`/`lastError()` — never a silent
nothing, never forwarded to the host. Tests:
`runtime/shell/pluto-chrome.test.mjs` (30 checks).
Still not Pluto: no Pluto tree touched, no page
fetch, dock remains mockup-only there.

## If Erin orders real Pluto chrome later

The host side is the work: Pluto supplies tabs/
bookmarks/loading from its own state, answers the
intents above, composites chrome + page + loading
overlay + dock tooltips, and supplies favicons.
Nothing in this seam needs Pluto internals, and
nothing here should be copied into Pluto as-is
without her word — especially the dock.
