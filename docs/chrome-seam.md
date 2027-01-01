# Browser chrome prototype interface (0.21.0)

Status: **prototype interface in tok-ui. Not integrated
into Pluto.** The Pluto bookmark dock is a prototype
concept and must not be implemented in production Pluto
without maintainer approval. This component does not
modify the Pluto tree, fetch pages, or own browser
state. It validates, within tok-ui, the component
structure a host would drive if production chrome work
is approved: tabs, address bar, bookmark dock, loading
indicator, and page slot. `runtime/demo/chrome-demo.js`
provides the test host.

## Ownership and interface boundary

| Component | Responsibilities |
|---|---|
| Host (future Pluto integration / rustos shell / test host) | tabs, history, bookmarks, page pixels, network, loading progress, favicons, persistence |
| Chrome component (`runtime/demo/chrome.{tui,js}`) | view and ephemeral state only: dock open/edit mode, address draft while typing |

Chrome never navigates, never mutates a tab, never
saves a bookmark. It emits **intents**; the host
answers by mutating its own state and pushing the new
authoritative state back with
`instance.setProps({...})`. A click that the host ignores
therefore changes nothing, by design. The prototype
status line names every intent so that an unhandled
interaction is reported rather than failing silently.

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

## Behaviour validated by the prototype and tests

- Tabs horizontal (specified prototype layout),
  selected tab `sel`, per-tab close `x`, `+` new tab.
- Address field: click to edit, draft starts from
  `props.address`, typing/Backspace edit the draft,
  Enter or Go emits `onNavigate(draft)`, Escape
  cancels back to `props.address`. Keystrokes are accepted only
  while chrome is focused *and* editing, so tab
  or bookmark clicks do not enter text into the field.
- Back/forward render `disabled` from
  `canBack`/`canForward` and do not dispatch while
  disabled; Reload and Star always dispatch.
- Bookmark dock: vertical column of icon-only buttons
  (initial-letter badge — no favicon fetch in the
  prototype interface; the host would supply favicon
  images), tooltip =
  `title - desc`, Hide/Show simulates the auto-hide
  (edge hover/focus reappear is a host pointer interface).
  First star button toggles Bookmarks (edit)/(save);
  edit mode adds a remove `x` per bookmark and a
  trailing `+` Add bookmark, and bookmark buttons do
  not navigate while editing.
- Loading: `loading > 0` shows a bottom
  `Loading NN%` label and progress. The production Pluto
  indicator (Firefox-style semi-transparent bottom
  overlay, text-width only, removed on completion) is
  host-composited over page pixels; a component
  cannot float over pixels it does not own, so the
  component carries the data and the host owns the overlay.
  The same applies to the address-bar gradient fill while
  loading: host rendering, not chrome state.
- Page slot: `ui.slot("page", fallback)` splices
  host-supplied `.tui` source with host ids intact;
  without it, a labelled placeholder panel shows
  where the host paints.

## Known limitations

- Caps: click handlers pre-register for 12 tabs and
  12 bookmarks. More entries render but do not
  dispatch. The host's lists are never truncated —
  this is a prototype dispatch cap. Production host
  integration would need to remove it through dynamic
  handler registration in the prelude.
- No favicon fetch/cache, no drag-reorder tabs or
  bookmarks, no tab overflow menu, no address
  autocomplete/history dropdown, no find bar, no
  context menus. All host data/services, none of
  them chrome view state.
- Dock tooltips are delayed (`delay=600`, hover/focus
  only); when shown natively the bubble ellipsizes in
  the narrow dock column (it cannot float over the
  page from inside the component). HTML output
  carries the full `title - desc` text. A production host
  positions the tooltip as an overlay, as with the loading
  indicator.
- Slot page source is static per embed (re-embed or
  declarative children block for dynamic content);
  a production host renders the page itself and would not
  require the slot.
- Window controls (specified design: blue rocket / Violet
  square / double-ring restore / red pixel-delete B)
  belong to the host window, not chrome; the prototype
  `window` primitive renders them.

## Host adapter: pluto-chrome.js

Integration priority is Pluto adoption of tok-ui,
beginning with chrome (tabs/toolbar), with canvas
deferred. `runtime/shell/pluto-chrome.js` is the host
side of this interface,
connecting `BrowserModel` (tabs/history/bookmarks/
loading state) to the chrome component:
`props()` shapes model state into the props above
(plus `overflow` counting tabs/bookmarks beyond
chrome's 12-handler dispatch cap, so the cap is
reported rather than hidden), the `on*` handlers answer
chrome intents by mutating the model and forwarding
page-load intents (`browser-navigate`/`browser-stop`)
to the production host via `opts.onIntent`, and
`reportLoad(tabId, {title, progress, done})` receives
host authoritative state. Refusals (unsafe scheme, unknown
tab, no active tab) return `{ok:false, error}` and
set `status()`/`lastError()`; failures are reported
explicitly and are not forwarded to the host. Tests:
`runtime/shell/pluto-chrome.test.mjs` (30 checks).
Integration status: the Pluto tree is not modified, no
pages are fetched, and the dock remains prototype-only
in that context.

## Future production Pluto chrome integration

Host integration comprises the following work: Pluto
supplies tabs, bookmarks, and loading state from its own
state, answers the intents above, composites chrome,
page, loading overlay, and dock tooltips, and supplies
favicons.
This interface has no dependency on Pluto internals.
Production adoption, particularly of the dock, requires
maintainer approval and integration review; prototype
code should not be copied into Pluto without that review.
