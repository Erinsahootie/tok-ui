// Pluto chrome adapter tests: BrowserModel <-> chrome
// seam props/intents. Run: node pluto-chrome.test.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const BrowserModel = require("./browser-model.js");
const PlutoChrome = require("./pluto-chrome.js");

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}
let clock = 1000;
const intents = [];
const browser = BrowserModel.createBrowser();
const chrome = PlutoChrome.createPlutoChrome({
  browser, now: () => clock += 10,
  onIntent: (i) => intents.push(i),
});

// Empty start: visible, no fake active tab.
let p = chrome.props();
check("empty tabs", p.tabs.length === 0 && p.active === -1);
check("empty address/loading",
  p.address === "" && p.loading === 0 && !p.canBack);
check("navigate with no tab refused visibly",
  !chrome.onNavigate("example.com").ok &&
  chrome.lastError() === "no-active-tab" &&
  intents.length === 0);

// New tab + navigate: intent reaches host, props follow.
check("new tab", chrome.onNewTab().ok);
p = chrome.props();
check("one active blank tab",
  p.tabs.length === 1 && p.active === 0 &&
  p.address === "about:blank" && !p.starred);
const nav = chrome.onNavigate("example.com");
check("navigate ok + host intent",
  nav.ok && nav.intent.type === "browser-navigate" &&
  nav.intent.url === "https://example.com" &&
  intents.length === 1);
p = chrome.props();
check("props after navigate: address + loading visible",
  p.address === "https://example.com" && p.loading === 1 &&
  p.canBack === true && p.canForward === false);

// Host reports title/progress/done; chrome shows truth.
const tabId = p.tabs[0].id;
chrome.reportLoad(tabId, { title: "Example", progress: 40 });
p = chrome.props();
check("reportLoad title+progress",
  p.tabs[0].title === "Example" && p.loading === 40);
chrome.reportLoad(tabId, { done: true });
check("done clears loading", chrome.props().loading === 0);

// Unsafe scheme refused, no intent, state untouched.
const before = intents.length;
const bad = chrome.onNavigate("javascript:alert(1)");
check("unsafe scheme refused visibly",
  !bad.ok && bad.error === "unsafe-scheme" &&
  chrome.status().includes("unsafe-scheme") &&
  intents.length === before &&
  chrome.props().address === "https://example.com");

// Search input goes through model normalisation.
const search = chrome.onNavigate("tok ui browser");
check("search navigate",
  search.ok && search.intent.kind === "search" &&
  search.intent.url.includes("duckduckgo.com"));

// Back/forward/reload intents + disabled honesty.
check("back", chrome.onNav("back").ok &&
  chrome.props().address === "https://example.com" &&
  chrome.props().canForward === true);
check("forward", chrome.onNav("forward").ok);
check("reload", chrome.onNav("reload").intent.kind === "reload");
check("unknown nav refused",
  !chrome.onNav("sideways").ok &&
  chrome.lastError() === "unknown-nav");
chrome.onNav("back"); chrome.onNav("back");
check("back past start refused, not silent",
  !chrome.onNav("back").ok &&
  chrome.lastError() === "no-back");

// Star toggles bookmark; props.starred follows.
chrome.onNavigate("example.com");
check("star on", chrome.onStar().ok && chrome.props().starred);
check("bookmark listed for chrome",
  chrome.props().bookmarks.length === 1 &&
  chrome.props().bookmarks[0].desc === "https://example.com");
check("star off", chrome.onStar().ok &&
  !chrome.props().starred &&
  chrome.props().bookmarks.length === 0);

// Bookmark click navigates active tab.
chrome.onAddBookmark();
chrome.onNewTab();
check("bookmark click navigates",
  chrome.onBookmark(0).ok &&
  chrome.props().address === "https://example.com");
check("remove bookmark", chrome.onRemoveBookmark(0).ok &&
  chrome.props().bookmarks.length === 0);
check("unknown bookmark refused",
  !chrome.onBookmark(9).ok &&
  chrome.lastError() === "unknown-bookmark");

// Tab select/close/cycle/reopen by chrome index.
check("two tabs", chrome.props().tabs.length === 2);
check("select tab 0", chrome.onTab(0).ok &&
  chrome.props().active === 0);
check("unknown tab refused", !chrome.onTab(7).ok);
check("cycle tab", chrome.cycleTab(1).ok &&
  chrome.props().active === 1);
check("close tab", chrome.onCloseTab(1).ok &&
  chrome.props().tabs.length === 1);
check("reopen closed", chrome.reopenClosed().ok &&
  chrome.props().tabs.length === 2);
chrome.onCloseTab(0); chrome.onCloseTab(0);
check("closed last tab status visible",
  chrome.props().tabs.length === 0 &&
  chrome.status().includes("no active tab"));

// Overflow beyond chrome's 12-handler dispatch cap is
// counted in props, never silently hidden.
for (let i = 0; i < 14; i++) chrome.onNewTab();
p = chrome.props();
check("overflow counted",
  p.tabs.length === 14 && p.overflow.tabs === 2 &&
  p.overflow.bookmarks === 0);

console.log(`pluto-chrome: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
