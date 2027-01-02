// File manager dual-pane model (rustos UI R45): pure
// JS, ES5. Two panes (left/right), each with tabs,
// caller-driven navigation history, host-supplied
// directory listings, sorting/filtering/search,
// cursor + multi-selection (replace/toggle/range),
// bookmarks, host-reported places/volumes, split
// ratio, and intents for the host filesystem seam:
// list, open, preview, properties, copy/move to the
// other pane, trash, rename and new-folder. This
// model touches no filesystem and reads no file
// content; the host lists directories, executes
// operations (R14 files-ops is the natural queue
// behind copy/move/trash/rename) and reports back
// fresh listings. Transfer conflicts are previewed
// against the destination pane's current listing
// when it has one; the host still re-checks.
// Deterministic: callers pass nowMs, nothing reads a
// clock, validation never throws, caps explicit.
// Snapshot keeps panes/tabs/listings/bookmarks/
// places/settings; a listing that was loading
// restores stale (host must re-list), undo history
// never restores, a bad restore rolls back.
var FileManagerModel = (function () {
  var MAX_TABS = 12, MAX_ENTRIES = 5000;
  var MAX_BOOKMARKS = 200, MAX_PLACES = 128;
  var MAX_HISTORY = 50, MAX_UNDO = 100;
  var MAX_ID = 64, MAX_NAME = 255, MAX_PATH = 1024;
  var PANES = ["left", "right"];
  var KINDS = ["file", "dir", "symlink", "other"];
  var VIEW_MODES = ["list", "grid", "details", "columns"];
  var SORT_COLUMNS = ["name", "size", "modified",
    "kind", "extension"];
  var POLICIES = ["fail", "skip", "replace", "rename"];
  var PLACE_KINDS = ["disk", "removable", "network",
    "cloud", "trash", "other"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // inList: reports whether a value is in an allowed list.
  function inList(list, v) { return list.indexOf(v) >= 0; }
  // clone: deep-clones a plain data value.
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  // normalizePath: normalises a path, resolving dot segments.
  function normalizePath(p) {
    if (typeof p !== "string" || p.charAt(0) !== "/" ||
        p.length > MAX_PATH ||
        /[\x00-\x1f\x7f]/.test(p)) return null;
    var parts = p.split("/"), out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (!s || s === ".") continue;
      if (s === "..") out.pop();
      else out.push(s);
    }
    return "/" + out.join("/");
  }
  // basename: returns the basename.
  function basename(p) {
    return p === "/" ? "/" :
      p.slice(p.lastIndexOf("/") + 1);
  }
  // dirname: returns the dirname.
  function dirname(p) {
    var at = p.lastIndexOf("/");
    return at <= 0 ? "/" : p.slice(0, at);
  }
  // join: joins.
  function join(dir, name) {
    return dir === "/" ? "/" + name : dir + "/" + name;
  }
  // inside: reports whether it is inside.
  function inside(p, dir) {
    return dir === "/" || p === dir ||
      p.indexOf(dir + "/") === 0;
  }
  // validName: reports whether it is valid the name.
  function validName(name) {
    return typeof name === "string" && name.length > 0 &&
      name.length <= MAX_NAME && name !== "." &&
      name !== ".." && name.indexOf("/") < 0 &&
      !/[\x00-\x1f\x7f]/.test(name) &&
      name.replace(/^\s+|\s+$/g, "") === name;
  }
  // extension: returns the extension.
  function extension(name) {
    var dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  }
  // Extension -> tok-ui fixed-set icon name. Compound
  // archive suffixes (.tar.gz and friends) resolve as
  // archive; anything unrecognised is "unknown".
  var EXT_ICONS = {
    "7z": "archive", a: "library", aac: "audio", apk: "apk",
    app: "app", appimage: "appimage", avi: "video", bash: "script",
    bat: "script", bin: "bin", bmp: "image-file", bz2: "archive",
    c: "code", cer: "certificate", cfg: "config", cmd: "script",
    com: "exe", conf: "config", cpp: "code", crt: "certificate",
    css: "css", csv: "csv", db: "database", deb: "deb",
    desktop: "app", dll: "library", dmg: "dmg", doc: "word",
    docx: "word", dylib: "library", env: "config", epub: "epub",
    exe: "exe", fish: "script", flac: "audio", flatpak: "flatpak",
    flatpakref: "flatpak", gif: "image-file", go: "code", gz: "archive",
    h: "code", hpp: "code", htm: "html", html: "html",
    ico: "image-file", img: "disk", ini: "config", iso: "iso",
    jar: "jar", java: "code", jpeg: "image-file", jpg: "image-file",
    js: "code", json: "json", jsonl: "json", key: "key",
    log: "log", lua: "code", m4a: "audio", m4v: "video",
    markdown: "markdown", md: "markdown", mjs: "code", mkv: "video",
    mobi: "epub", mov: "video", mp3: "audio", mp4: "video",
    msi: "msi", odp: "presentation", ods: "spreadsheet", odt: "word",
    ogg: "audio", opus: "audio", otf: "font", p12: "certificate",
    pdf: "pdf", pem: "key", pfx: "certificate", php: "code",
    pkg: "pkg", png: "image-file", ppt: "presentation", pptx: "presentation",
    ps1: "script", py: "code", qcow2: "disk", rar: "archive",
    rb: "code", rpm: "rpm", rs: "code", rtf: "word",
    run: "bin", scss: "css", sh: "script", snap: "snap",
    so: "library", sql: "database", sqlite: "database", sqlite3: "database",
    svg: "image-file", tar: "archive", text: "text", tgz: "archive",
    tif: "image-file", tiff: "image-file", tok: "tok", toml: "config",
    torrent: "torrent", ts: "code", tsv: "csv", ttf: "font",
    txt: "text", vdi: "disk", vmdk: "disk", war: "jar",
    wav: "audio", webm: "video", webp: "image-file", woff: "font",
    woff2: "font", xls: "spreadsheet", xlsx: "spreadsheet", xml: "xml",
    xz: "archive", yaml: "config", yml: "config", zip: "archive",
    zsh: "script", zst: "archive"
  };
  // iconForName: returns the icon for name.
  function iconForName(name, kind) {
    if (kind === "dir") return "folder";
    if (typeof name !== "string" || !name) return "unknown";
    var lower = name.toLowerCase();
    if (/\.(tar\.(gz|xz|bz2|zst)|tgz)$/.test(lower))
      return "archive";
    var ext = extension(lower);
    return EXT_ICONS[ext] || "unknown";
  }

  // createFileManager: creates the file manager model with validated
  // state and intents.
  function createFileManager(opts) {
    opts = opts || {};
    var root = opts.root ? normalizePath(opts.root) : "/";
    if (!root) root = "/";
    var seq = 0, requestSeq = 0;
    var settings = {
      showHidden: !!opts.showHidden,
      dirsFirst: opts.dirsFirst !== false,
      confirmTrash: opts.confirmTrash !== false,
      viewMode: inList(VIEW_MODES, opts.viewMode) ?
        opts.viewMode : "details",
      sortColumn: inList(SORT_COLUMNS, opts.sortColumn) ?
        opts.sortColumn : "name",
      sortDir: opts.sortDir === "desc" ? "desc" : "asc",
      splitRatio: clamp(num(opts.splitRatio) === null ?
        0.5 : opts.splitRatio, 0.2, 0.8)
    };
    var activePane = "left";
    var panes = { left: null, right: null };
    var bookmarks = [], places = [];
    var lastOperation = null;
    var undoStack = [], redoStack = [], listeners = [];

    // pathOk: returns the path ok.
    function pathOk(p) {
      var n = normalizePath(p);
      return n && inside(n, root) ? n : null;
    }
    // makeTab: builds the tab.
    function makeTab(path) {
      return { id: "tab" + (++seq), path: path,
        history: [path], historyIndex: 0,
        entries: [], selection: [], cursor: 0,
        anchor: null, search: "",
        sortColumn: settings.sortColumn,
        sortDir: settings.sortDir,
        viewMode: settings.viewMode,
        loading: false, stale: true, error: null,
        loadedMs: null, requestId: null };
    }
    // initPane: initialises the pane.
    function initPane(path) {
      var tab = makeTab(pathOk(path) || root);
      return { tabs: [tab], activeTabId: tab.id };
    }
    panes.left = initPane(opts.leftPath || root);
    panes.right = initPane(opts.rightPath || root);

    // emit: notifies subscribers of a state change.
    function emit(kind, pane) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, pane: pane || null,
            activePane: activePane });
        } catch (e) { /* host listener bug */ }
      }
    }
    // paneObj: returns the pane obj.
    function paneObj(pane) {
      return inList(PANES, pane) ? panes[pane] : null;
    }
    // tabOf: returns the tab of.
    function tabOf(pane, tabId) {
      var p = paneObj(pane);
      if (!p) return null;
      var id = tabId || p.activeTabId;
      for (var i = 0; i < p.tabs.length; i++)
        if (p.tabs[i].id === id) return p.tabs[i];
      return null;
    }
    // other: returns the other.
    function other(pane) {
      return pane === "left" ? "right" : "left";
    }
    // state: returns the current state.
    function state() {
      return { root: root, settings: clone(settings),
        activePane: activePane, panes: clone(panes),
        bookmarks: clone(bookmarks),
        places: clone(places), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      settings = clone(s.settings);
      activePane = s.activePane;
      panes = clone(s.panes);
      bookmarks = clone(s.bookmarks);
      places = clone(s.places);
      seq = Math.max(seq, s.seq || 0);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack = [];
    }
    // validateEntry: validates the entry.
    function validateEntry(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      if (!validName(raw.name)) return { error: "bad-name" };
      var kind = raw.kind || "file";
      if (!inList(KINDS, kind)) return { error: "bad-kind" };
      var size = raw.sizeBytes === undefined ? 0 :
        num(raw.sizeBytes);
      if (size === null || size < 0)
        return { error: "bad-size" };
      var modified = raw.modifiedMs === undefined ? null :
        num(raw.modifiedMs);
      if (raw.modifiedMs !== undefined &&
          raw.modifiedMs !== null && modified === null)
        return { error: "bad-modified" };
      var target = null;
      if (raw.targetPath !== undefined &&
          raw.targetPath !== null) {
        target = pathOk(raw.targetPath);
        if (!target) return { error: "bad-target" };
      }
      return { entry: {
        name: raw.name, kind: kind,
        sizeBytes: Math.round(size),
        modifiedMs: modified === null ? null :
          Math.round(modified),
        hidden: raw.hidden !== undefined ? !!raw.hidden :
          raw.name.charAt(0) === ".",
        mime: clean(raw.mime, 120) || "",
        owner: clean(raw.owner, 80) || "",
        permissions: clean(raw.permissions, 16) || "",
        readOnly: !!raw.readOnly,
        targetPath: target,
        targetKind: inList(KINDS, raw.targetKind) ?
          raw.targetKind : null } };
    }
    // validateListing: validates the listing.
    function validateListing(rawList) {
      if (!(rawList instanceof Array))
        return { error: "not-a-list" };
      if (rawList.length > MAX_ENTRIES)
        return { error: "too-many-entries" };
      var entries = [], seen = {};
      for (var i = 0; i < rawList.length; i++) {
        var v = validateEntry(rawList[i]);
        if (v.error) return { error: v.error + ":" + i };
        if (seen[v.entry.name])
          return { error: "duplicate-name:" + i };
        seen[v.entry.name] = true;
        entries.push(v.entry);
      }
      return { entries: entries };
    }
    // entryView: returns the entry view.
    function entryView(tab, e) {
      return { name: e.name, kind: e.kind,
        path: join(tab.path, e.name),
        sizeBytes: e.sizeBytes,
        modifiedMs: e.modifiedMs, hidden: e.hidden,
        mime: e.mime, owner: e.owner,
        permissions: e.permissions,
        readOnly: e.readOnly, targetPath: e.targetPath,
        targetKind: e.targetKind,
        extension: extension(e.name),
        selected: tab.selection.indexOf(e.name) >= 0 };
    }
    // compareEntries: compares the entries.
    function compareEntries(tab, a, b) {
      if (settings.dirsFirst) {
        var ad = a.kind === "dir" ? 0 : 1;
        var bd = b.kind === "dir" ? 0 : 1;
        if (ad !== bd) return ad - bd;
      }
      var r = 0;
      if (tab.sortColumn === "size")
        r = a.sizeBytes - b.sizeBytes;
      else if (tab.sortColumn === "modified")
        r = (a.modifiedMs || 0) - (b.modifiedMs || 0);
      else if (tab.sortColumn === "kind")
        r = a.kind < b.kind ? -1 : (a.kind > b.kind ? 1 : 0);
      else if (tab.sortColumn === "extension") {
        var ae = extension(a.name), be = extension(b.name);
        r = ae < be ? -1 : (ae > be ? 1 : 0);
      }
      if (!r) {
        var an = a.name.toLowerCase(), bn = b.name.toLowerCase();
        r = an < bn ? -1 : (an > bn ? 1 : 0);
        if (!r) r = a.name < b.name ? -1 :
          (a.name > b.name ? 1 : 0);
      }
      return tab.sortDir === "desc" ? -r : r;
    }
    // visible: reports whether it is visible.
    function visible(tab) {
      var q = tab.search.toLowerCase();
      var list = tab.entries.filter(function (e) {
        if (e.hidden && !settings.showHidden) return false;
        if (!q) return true;
        return e.name.toLowerCase().indexOf(q) >= 0 ||
          e.mime.toLowerCase().indexOf(q) >= 0 ||
          e.kind.indexOf(q) >= 0;
      });
      list.sort(function (a, b) {
        return compareEntries(tab, a, b);
      });
      return list;
    }
    // fixCursor: returns the fix cursor.
    function fixCursor(tab) {
      var list = visible(tab);
      if (!list.length) { tab.cursor = 0; return list; }
      tab.cursor = clamp(Math.round(tab.cursor || 0),
        0, list.length - 1);
      return list;
    }
    // breadcrumbs: returns the breadcrumbs.
    function breadcrumbs(path) {
      var out = [{ name: basename(root) || "/", path: root }];
      if (path === root) return out;
      var rel = root === "/" ? path.slice(1) :
        path.slice(root.length + 1);
      var parts = rel.split("/"), cur = root;
      for (var i = 0; i < parts.length; i++) {
        cur = join(cur, parts[i]);
        out.push({ name: parts[i], path: cur });
      }
      return out;
    }
    // tabView: returns the tab view.
    function tabView(pane, tab, page) {
      var list = fixCursor(tab);
      page = page || {};
      var offset = clamp(Math.round(num(page.offset) || 0),
        0, list.length);
      var limit = clamp(Math.round(
        num(page.limit) === null ? 200 : page.limit),
        1, MAX_ENTRIES);
      var selectedBytes = 0, selectedCount = 0;
      tab.entries.forEach(function (e) {
        if (tab.selection.indexOf(e.name) >= 0) {
          selectedCount++;
          if (e.kind === "file") selectedBytes += e.sizeBytes;
        }
      });
      return { pane: pane, tabId: tab.id, path: tab.path,
        breadcrumbs: breadcrumbs(tab.path),
        canBack: tab.historyIndex > 0,
        canForward: tab.historyIndex <
          tab.history.length - 1,
        loading: tab.loading, stale: tab.stale,
        error: tab.error, loadedMs: tab.loadedMs,
        search: tab.search, sortColumn: tab.sortColumn,
        sortDir: tab.sortDir, viewMode: tab.viewMode,
        cursor: tab.cursor,
        cursorName: list.length ?
          list[tab.cursor].name : null,
        total: tab.entries.length, visible: list.length,
        offset: offset,
        entries: list.slice(offset, offset + limit)
          .map(function (e) { return entryView(tab, e); }),
        selection: tab.selection.slice(0),
        selectedCount: selectedCount,
        selectedBytes: selectedBytes };
    }
    // paneView: returns the pane view.
    function paneView(pane, page) {
      var p = paneObj(pane);
      if (!p) return null;
      return { pane: pane, active: pane === activePane,
        activeTabId: p.activeTabId,
        tabs: p.tabs.map(function (t) {
          return { id: t.id, path: t.path,
            title: basename(t.path),
            active: t.id === p.activeTabId,
            loading: t.loading, stale: t.stale,
            entries: t.entries.length,
            selected: t.selection.length };
        }),
        current: tabView(pane, tabOf(pane), page) };
    }
    // listIntent: returns the list intent.
    function listIntent(pane, tab) {
      tab.requestId = "list" + (++requestSeq);
      tab.loading = true; tab.error = null;
      return { type: "file-list", pane: pane,
        tabId: tab.id, path: tab.path,
        requestId: tab.requestId };
    }
    // goTo: returns the go to.
    function goTo(pane, tab, path, pushHistory) {
      tab.path = path;
      tab.entries = []; tab.selection = [];
      tab.cursor = 0; tab.anchor = null; tab.search = "";
      tab.stale = true; tab.loadedMs = null;
      if (pushHistory) {
        tab.history = tab.history.slice(0,
          tab.historyIndex + 1);
        if (tab.history[tab.history.length - 1] !== path)
          tab.history.push(path);
        while (tab.history.length > MAX_HISTORY)
          tab.history.shift();
        tab.historyIndex = tab.history.length - 1;
      }
      var intent = listIntent(pane, tab);
      emit("navigate", pane);
      return { ok: true, pane: pane, tabId: tab.id,
        path: path, intent: intent };
    }
    // selectedEntries: returns the selected entries.
    function selectedEntries(tab) {
      return tab.entries.filter(function (e) {
        return tab.selection.indexOf(e.name) >= 0;
      });
    }
    // validateBookmark: validates the bookmark.
    function validateBookmark(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var path = pathOk(raw.path);
      if (!path) return { error: "bad-path" };
      var name = clean(raw.name, 80) || basename(path);
      return { bookmark: {
        id: clean(raw.id, MAX_ID) || "bookmark" + (++seq),
        name: name, path: path } };
    }
    // validatePlace: validates the place.
    function validatePlace(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var path = pathOk(raw.path);
      var name = clean(raw.name, 80);
      if (!path) return { error: "bad-path" };
      if (!name) return { error: "bad-name" };
      var total = num(raw.totalBytes);
      var free = num(raw.freeBytes);
      if (total !== null && total < 0)
        return { error: "bad-size" };
      if (free !== null && (free < 0 ||
          (total !== null && free > total)))
        return { error: "bad-free" };
      return { place: {
        id: clean(raw.id, MAX_ID) || "place" + (++seq),
        name: name, path: path,
        kind: inList(PLACE_KINDS, raw.kind) ?
          raw.kind : "other",
        totalBytes: total === null ? null :
          Math.round(total),
        freeBytes: free === null ? null : Math.round(free),
        mounted: raw.mounted !== false,
        removable: !!raw.removable,
        readOnly: !!raw.readOnly } };
    }
    // placeView: places the view.
    function placeView(p) {
      var used = p.totalBytes !== null &&
        p.freeBytes !== null ?
        p.totalBytes - p.freeBytes : null;
      return { id: p.id, name: p.name, path: p.path,
        kind: p.kind, totalBytes: p.totalBytes,
        freeBytes: p.freeBytes, usedBytes: used,
        usedPct: used !== null && p.totalBytes ?
          Math.round(1000 * used / p.totalBytes) / 10 :
          null,
        mounted: p.mounted, removable: p.removable,
        readOnly: p.readOnly };
    }

    var model = {
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch) {
        patch = patch || {};
        var next = clone(settings);
        if (patch.showHidden !== undefined)
          next.showHidden = !!patch.showHidden;
        if (patch.dirsFirst !== undefined)
          next.dirsFirst = !!patch.dirsFirst;
        if (patch.confirmTrash !== undefined)
          next.confirmTrash = !!patch.confirmTrash;
        if (patch.viewMode !== undefined) {
          if (!inList(VIEW_MODES, patch.viewMode))
            return { ok: false, error: "bad-view-mode" };
          next.viewMode = patch.viewMode;
        }
        if (patch.sortColumn !== undefined) {
          if (!inList(SORT_COLUMNS, patch.sortColumn))
            return { ok: false, error: "bad-sort" };
          next.sortColumn = patch.sortColumn;
        }
        if (patch.sortDir !== undefined) {
          if (!inList(["asc", "desc"], patch.sortDir))
            return { ok: false, error: "bad-sort" };
          next.sortDir = patch.sortDir;
        }
        if (patch.splitRatio !== undefined) {
          if (num(patch.splitRatio) === null)
            return { ok: false, error: "bad-split" };
          next.splitRatio = clamp(patch.splitRatio, 0.2, 0.8);
        }
        pushUndo(); settings = next;
        emit("settings", null);
        return { ok: true, settings: clone(settings) };
      },
      // activePane: returns the active pane.
      activePane: function () { return activePane; },
      // setActivePane: sets the active pane.
      setActivePane: function (pane) {
        if (!paneObj(pane))
          return { ok: false, error: "bad-pane" };
        activePane = pane; emit("active-pane", pane);
        return { ok: true, activePane: activePane };
      },
      // pane: returns the pane.
      pane: function (pane, page) {
        return paneView(pane || activePane, page);
      },
      // view: builds the read-only view of the current state.
      // UI: file manager surface descriptor/view.
      view: function (page) {
        return { root: root, settings: clone(settings),
          activePane: activePane,
          left: paneView("left", page),
          right: paneView("right", page),
          bookmarks: clone(bookmarks),
          places: places.map(placeView),
          lastOperation: clone(lastOperation),
          canUndo: model.canUndo(),
          canRedo: model.canRedo() };
      },
      // addTab: adds the tab.
      addTab: function (pane, path) {
        pane = pane || activePane;
        var p = paneObj(pane);
        if (!p) return { ok: false, error: "bad-pane" };
        if (p.tabs.length >= MAX_TABS)
          return { ok: false, error: "tabs-full" };
        var target = path === undefined ?
          tabOf(pane).path : pathOk(path);
        if (!target) return { ok: false, error: "bad-path" };
        pushUndo();
        var tab = makeTab(target);
        p.tabs.push(tab); p.activeTabId = tab.id;
        activePane = pane;
        var intent = listIntent(pane, tab);
        emit("tab-added", pane);
        return { ok: true, pane: pane, tabId: tab.id,
          path: target, intent: intent };
      },
      // selectTab: selects the tab.
      selectTab: function (pane, tabId) {
        var p = paneObj(pane);
        if (!p || !tabOf(pane, tabId))
          return { ok: false, error: "unknown-tab" };
        p.activeTabId = tabId; activePane = pane;
        emit("tab-selected", pane);
        return { ok: true, pane: pane, tabId: tabId,
          current: tabView(pane, tabOf(pane)) };
      },
      // closeTab: closes the tab.
      closeTab: function (pane, tabId) {
        var p = paneObj(pane);
        if (!p) return { ok: false, error: "bad-pane" };
        if (p.tabs.length <= 1)
          return { ok: false, error: "last-tab" };
        var at = -1;
        for (var i = 0; i < p.tabs.length; i++)
          if (p.tabs[i].id === (tabId || p.activeTabId))
            at = i;
        if (at < 0) return { ok: false, error: "unknown-tab" };
        pushUndo();
        var closed = p.tabs.splice(at, 1)[0];
        if (p.activeTabId === closed.id)
          p.activeTabId =
            p.tabs[Math.min(at, p.tabs.length - 1)].id;
        emit("tab-closed", pane);
        return { ok: true, pane: pane,
          closedTabId: closed.id,
          activeTabId: p.activeTabId };
      },
      // navigate: navigates to a location.
      navigate: function (pane, path) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        var target = pathOk(path);
        if (!target) return { ok: false, error: "bad-path" };
        activePane = pane;
        if (target === tab.path && !tab.stale)
          return { ok: true, pane: pane, tabId: tab.id,
            path: target, intent: null };
        return goTo(pane, tab, target, true);
      },
      // refresh: refreshes.
      refresh: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        tab.stale = true;
        var intent = listIntent(pane, tab);
        emit("refresh", pane);
        return { ok: true, pane: pane, tabId: tab.id,
          path: tab.path, intent: intent };
      },
      // goParent: returns the go parent.
      goParent: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        if (tab.path === root)
          return { ok: false, error: "at-root" };
        return model.navigate(pane, dirname(tab.path));
      },
      // goBack: returns the go back.
      goBack: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        if (tab.historyIndex <= 0)
          return { ok: false, error: "no-back" };
        tab.historyIndex--;
        activePane = pane;
        return goTo(pane, tab,
          tab.history[tab.historyIndex], false);
      },
      // goForward: returns the go forward.
      goForward: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        if (tab.historyIndex >= tab.history.length - 1)
          return { ok: false, error: "no-forward" };
        tab.historyIndex++;
        activePane = pane;
        return goTo(pane, tab,
          tab.history[tab.historyIndex], false);
      },
      // reportListing: reports the listing.
      reportListing: function (pane, entries, nowMs,
          requestId) {
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        if (requestId !== undefined && requestId !== null &&
            tab.requestId && requestId !== tab.requestId)
          return { ok: false, error: "stale-listing" };
        var v = validateListing(entries);
        if (v.error) return { ok: false, error: v.error };
        tab.entries = v.entries;
        tab.selection = tab.selection.filter(function (n) {
          return v.entries.some(function (e) {
            return e.name === n;
          });
        });
        tab.loading = false; tab.stale = false;
        tab.error = null; tab.requestId = null;
        tab.loadedMs = Math.round(num(nowMs) || 0);
        fixCursor(tab);
        emit("listing", pane);
        return { ok: true, pane: pane, tabId: tab.id,
          path: tab.path, entries: tab.entries.length,
          visible: visible(tab).length };
      },
      // reportListingError: reports the listing error.
      reportListingError: function (pane, error, nowMs) {
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        tab.loading = false; tab.stale = true;
        tab.error = clean(error, 200) || "list-failed";
        tab.requestId = null;
        emit("listing-error", pane);
        return { ok: true, pane: pane, path: tab.path,
          error: tab.error,
          atMs: Math.round(num(nowMs) || 0) };
      },
      // setSearch: sets the search.
      setSearch: function (pane, search) {
        var tab = tabOf(pane || activePane);
        if (!tab) return { ok: false, error: "bad-pane" };
        tab.search = clean(search, 200) || "";
        tab.cursor = 0; tab.anchor = null;
        emit("search", pane || activePane);
        return { ok: true, search: tab.search,
          visible: visible(tab).length };
      },
      // setSort: sets the sort.
      setSort: function (pane, column, dir) {
        var tab = tabOf(pane || activePane);
        if (!tab) return { ok: false, error: "bad-pane" };
        if (!inList(SORT_COLUMNS, column))
          return { ok: false, error: "bad-sort" };
        if (dir !== undefined &&
            !inList(["asc", "desc"], dir))
          return { ok: false, error: "bad-sort" };
        // Same column with no dir toggles direction.
        if (dir === undefined && tab.sortColumn === column)
          dir = tab.sortDir === "asc" ? "desc" : "asc";
        tab.sortColumn = column;
        tab.sortDir = dir || "asc";
        tab.cursor = 0;
        emit("sort", pane || activePane);
        return { ok: true, sortColumn: column,
          sortDir: tab.sortDir };
      },
      // setViewMode: sets the view mode.
      setViewMode: function (pane, mode) {
        var tab = tabOf(pane || activePane);
        if (!tab) return { ok: false, error: "bad-pane" };
        if (!inList(VIEW_MODES, mode))
          return { ok: false, error: "bad-view-mode" };
        tab.viewMode = mode;
        emit("view-mode", pane || activePane);
        return { ok: true, viewMode: mode };
      },
      // select: selects an entry by id.
      select: function (pane, name, mode) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        var list = visible(tab), at = -1;
        for (var i = 0; i < list.length; i++)
          if (list[i].name === name) at = i;
        if (at < 0)
          return { ok: false, error: "unknown-entry" };
        mode = mode || "replace";
        if (!inList(["replace", "toggle", "range"], mode))
          return { ok: false, error: "bad-mode" };
        tab.cursor = at;
        if (mode === "replace") {
          tab.selection = [name]; tab.anchor = name;
        } else if (mode === "toggle") {
          var s = tab.selection.indexOf(name);
          if (s >= 0) tab.selection.splice(s, 1);
          else tab.selection.push(name);
          tab.anchor = name;
        } else {
          var anchorAt = at;
          for (var j = 0; j < list.length; j++)
            if (list[j].name === tab.anchor) anchorAt = j;
          var lo = Math.min(anchorAt, at);
          var hi = Math.max(anchorAt, at);
          tab.selection = list.slice(lo, hi + 1)
            .map(function (e) { return e.name; });
        }
        emit("selection", pane);
        return { ok: true, pane: pane,
          selection: tab.selection.slice(0),
          cursor: tab.cursor, cursorName: name };
      },
      // selectAll: selects the all.
      selectAll: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        tab.selection = visible(tab).map(function (e) {
          return e.name;
        });
        emit("selection", pane);
        return { ok: true, selection:
          tab.selection.slice(0) };
      },
      // invertSelection: returns the invert selection.
      invertSelection: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        tab.selection = visible(tab).filter(function (e) {
          return tab.selection.indexOf(e.name) < 0;
        }).map(function (e) { return e.name; });
        emit("selection", pane);
        return { ok: true, selection:
          tab.selection.slice(0) };
      },
      // clearSelection: clears the selection.
      clearSelection: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        tab.selection = []; tab.anchor = null;
        emit("selection", pane);
        return { ok: true, selection: [] };
      },
      // moveCursor: moves the cursor by a delta, clamped to the list.
      moveCursor: function (pane, delta, extend) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        var list = fixCursor(tab);
        if (!list.length)
          return { ok: false, error: "empty" };
        if (num(delta) === null)
          return { ok: false, error: "bad-delta" };
        if (!extend || !tab.anchor)
          tab.anchor = list[tab.cursor].name;
        tab.cursor = clamp(tab.cursor + Math.round(delta),
          0, list.length - 1);
        var name = list[tab.cursor].name;
        if (extend) {
          var anchorAt = tab.cursor;
          for (var i = 0; i < list.length; i++)
            if (list[i].name === tab.anchor) anchorAt = i;
          tab.selection = list.slice(
            Math.min(anchorAt, tab.cursor),
            Math.max(anchorAt, tab.cursor) + 1)
            .map(function (e) { return e.name; });
        } else {
          tab.selection = [name]; tab.anchor = name;
        }
        emit("cursor", pane);
        return { ok: true, pane: pane, cursor: tab.cursor,
          cursorName: name,
          selection: tab.selection.slice(0) };
      },
      // selection: returns the selection.
      selection: function (pane) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return [];
        return tab.selection.map(function (name) {
          var found = null;
          tab.entries.forEach(function (e) {
            if (e.name === name) found = e;
          });
          return found ? entryView(tab, found) : null;
        }).filter(function (e) { return !!e; });
      },
      // bookmarks: returns the bookmarks.
      bookmarks: function () { return clone(bookmarks); },
      // addBookmark: adds the bookmark.
      addBookmark: function (raw) {
        if (bookmarks.length >= MAX_BOOKMARKS)
          return { ok: false, error: "bookmarks-full" };
        var v = validateBookmark(raw || {});
        if (v.error) return { ok: false, error: v.error };
        for (var i = 0; i < bookmarks.length; i++) {
          if (bookmarks[i].id === v.bookmark.id)
            return { ok: false, error: "duplicate-id" };
          if (bookmarks[i].path === v.bookmark.path)
            return { ok: false, error: "already-bookmarked",
              bookmark: clone(bookmarks[i]) };
        }
        pushUndo(); bookmarks.push(v.bookmark);
        emit("bookmark-added", null);
        return { ok: true, bookmark: clone(v.bookmark) };
      },
      // renameBookmark: renames the bookmark.
      renameBookmark: function (id, name) {
        var cleanName = clean(name, 80);
        if (!cleanName)
          return { ok: false, error: "bad-name" };
        for (var i = 0; i < bookmarks.length; i++)
          if (bookmarks[i].id === id) {
            pushUndo(); bookmarks[i].name = cleanName;
            emit("bookmark-renamed", null);
            return { ok: true,
              bookmark: clone(bookmarks[i]) };
          }
        return { ok: false, error: "unknown-bookmark" };
      },
      // removeBookmark: removes the bookmark.
      removeBookmark: function (id) {
        for (var i = 0; i < bookmarks.length; i++)
          if (bookmarks[i].id === id) {
            pushUndo();
            var gone = bookmarks.splice(i, 1)[0];
            emit("bookmark-removed", null);
            return { ok: true, bookmark: clone(gone) };
          }
        return { ok: false, error: "unknown-bookmark" };
      },
      // navigateBookmark: navigates to the bookmark.
      navigateBookmark: function (pane, id) {
        for (var i = 0; i < bookmarks.length; i++)
          if (bookmarks[i].id === id)
            return model.navigate(pane || activePane,
              bookmarks[i].path);
        return { ok: false, error: "unknown-bookmark" };
      },
      // reportPlaces: reports the places.
      reportPlaces: function (rawList) {
        if (!(rawList instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (rawList.length > MAX_PLACES)
          return { ok: false, error: "too-many-places" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var v = validatePlace(rawList[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.place.id])
            return { ok: false, error: "duplicate-id:" + i };
          seen[v.place.id] = true;
          next.push(v.place);
        }
        places = next;
        emit("places", null);
        return { ok: true, places: places.map(placeView) };
      },
      // places: returns the places.
      places: function () { return places.map(placeView); },
      // swapPanes: returns the swap panes.
      swapPanes: function () {
        pushUndo();
        var tmp = panes.left;
        panes.left = panes.right; panes.right = tmp;
        activePane = other(activePane);
        emit("swap", null);
        return { ok: true, activePane: activePane,
          leftPath: tabOf("left").path,
          rightPath: tabOf("right").path };
      },
      // syncPanes: returns the sync panes.
      syncPanes: function () {
        var target = other(activePane);
        return model.navigate(target,
          tabOf(activePane).path);
      },
      // openEntry: opens the entry.
      openEntry: function (pane, name) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        var entry = null;
        tab.entries.forEach(function (e) {
          if (e.name === name) entry = e;
        });
        if (!entry)
          return { ok: false, error: "unknown-entry" };
        var path = join(tab.path, entry.name);
        if (entry.kind === "dir")
          return model.navigate(pane, path);
        if (entry.kind === "symlink" && entry.targetPath &&
            entry.targetKind === "dir")
          return model.navigate(pane, entry.targetPath);
        return { ok: true, pane: pane,
          intent: { type: "file-open", pane: pane,
            path: entry.targetPath || path,
            name: entry.name, kind: entry.kind,
            mime: entry.mime } };
      },
      // requestPreview: requests the preview.
      requestPreview: function (pane, name) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        var entry = null;
        tab.entries.forEach(function (e) {
          if (e.name === name) entry = e;
        });
        if (!entry)
          return { ok: false, error: "unknown-entry" };
        if (entry.kind === "dir")
          return { ok: false, error: "is-directory" };
        return { ok: true, intent: {
          type: "file-preview", pane: pane,
          path: join(tab.path, entry.name),
          name: entry.name, kind: entry.kind,
          mime: entry.mime, sizeBytes: entry.sizeBytes } };
      },
      // requestProperties: requests the properties.
      requestProperties: function (pane, name) {
        pane = pane || activePane;
        var tab = tabOf(pane);
        if (!tab) return { ok: false, error: "bad-pane" };
        var entry = null;
        tab.entries.forEach(function (e) {
          if (e.name === name) entry = e;
        });
        if (!entry)
          return { ok: false, error: "unknown-entry" };
        return { ok: true,
          entry: entryView(tab, entry),
          intent: { type: "file-properties", pane: pane,
            path: join(tab.path, entry.name) } };
      },
      // requestTransfer: requests the transfer.
      requestTransfer: function (kind, opts) {
        opts = opts || {};
        if (!inList(["copy", "move"], kind))
          return { ok: false, error: "bad-kind" };
        var policy = opts.policy || "fail";
        if (!inList(POLICIES, policy))
          return { ok: false, error: "bad-policy" };
        var from = activePane, to = other(from);
        var srcTab = tabOf(from), dstTab = tabOf(to);
        var chosen = selectedEntries(srcTab);
        if (!chosen.length)
          return { ok: false, error: "empty-selection" };
        if (dstTab.path === srcTab.path)
          return { ok: false, error: "same-directory" };
        var items = [], conflicts = [];
        for (var i = 0; i < chosen.length; i++) {
          var src = join(srcTab.path, chosen[i].name);
          if (chosen[i].kind === "dir" &&
              inside(dstTab.path, src))
            return { ok: false,
              error: "dest-inside-source", path: src };
          var dst = join(dstTab.path, chosen[i].name);
          var clash = !dstTab.stale && dstTab.entries
            .some(function (e) {
              return e.name === chosen[i].name;
            });
          if (clash) conflicts.push(dst);
          items.push({ src: src, dst: dst,
            name: chosen[i].name, kind: chosen[i].kind,
            conflict: clash });
        }
        var intent = { type: "file-" + kind, from: from,
          to: to, sourceDir: srcTab.path,
          destDir: dstTab.path, policy: policy,
          items: items, conflicts: conflicts,
          destListingStale: dstTab.stale };
        emit("transfer-requested", from);
        return { ok: true, blocked:
          conflicts.length > 0 && policy === "fail",
          conflicts: conflicts, intent: intent };
      },
      // requestTrash: requests the trash.
      requestTrash: function (opts) {
        opts = opts || {};
        var tab = tabOf(activePane);
        var chosen = selectedEntries(tab);
        if (!chosen.length)
          return { ok: false, error: "empty-selection" };
        if (settings.confirmTrash && opts.confirmed !== true)
          return { ok: false, error: "confirm-required",
            count: chosen.length };
        var items = chosen.map(function (e) {
          return { src: join(tab.path, e.name),
            name: e.name, kind: e.kind };
        });
        emit("trash-requested", activePane);
        return { ok: true, intent: { type: "file-trash",
          pane: activePane, dir: tab.path, items: items } };
      },
      // requestRename: requests the rename.
      requestRename: function (name, newName) {
        var tab = tabOf(activePane);
        if (!validName(newName))
          return { ok: false, error: "bad-name" };
        var found = false, clash = false;
        tab.entries.forEach(function (e) {
          if (e.name === name) found = true;
          if (e.name === newName && newName !== name)
            clash = true;
        });
        if (!found)
          return { ok: false, error: "unknown-entry" };
        if (clash) return { ok: false, error: "name-exists" };
        if (newName === name)
          return { ok: false, error: "same-name" };
        emit("rename-requested", activePane);
        return { ok: true, intent: { type: "file-rename",
          pane: activePane,
          src: join(tab.path, name),
          dst: join(tab.path, newName),
          name: name, newName: newName } };
      },
      // requestNewFolder: requests the new folder.
      requestNewFolder: function (name) {
        var tab = tabOf(activePane);
        if (!validName(name))
          return { ok: false, error: "bad-name" };
        var clash = tab.entries.some(function (e) {
          return e.name === name;
        });
        if (clash && !tab.stale)
          return { ok: false, error: "name-exists" };
        emit("new-folder-requested", activePane);
        return { ok: true, intent: {
          type: "file-new-folder", pane: activePane,
          dir: tab.path, path: join(tab.path, name),
          name: name } };
      },
      // reportOperation: reports the operation.
      reportOperation: function (report, nowMs) {
        report = report || {};
        var type = clean(report.type, 64);
        if (!type) return { ok: false, error: "bad-type" };
        lastOperation = { type: type,
          ok: report.ok !== false,
          error: report.ok === false ?
            clean(report.error, 200) || "failed" : null,
          atMs: Math.round(num(nowMs) || 0) };
        // Both panes may have changed; host re-lists.
        var intents = [model.refresh("left").intent,
          model.refresh("right").intent];
        emit("operation", null);
        return { ok: true,
          operation: clone(lastOperation),
          intents: intents };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var out = { activePane: activePane,
          bookmarks: bookmarks.length,
          places: places.length, panes: {} };
        PANES.forEach(function (pane) {
          var p = panes[pane], tab = tabOf(pane);
          out.panes[pane] = { tabs: p.tabs.length,
            path: tab.path, entries: tab.entries.length,
            visible: visible(tab).length,
            selected: tab.selection.length,
            stale: tab.stale, loading: tab.loading };
        });
        return out;
      },
      // canUndo: reports whether undo is available.
      canUndo: function () { return undoStack.length > 0; },
      // canRedo: reports whether redo is available.
      canRedo: function () { return redoStack.length > 0; },
      // undo: undoes the last change.
      undo: function () {
        if (!undoStack.length)
          return { ok: false, error: "nothing-to-undo" };
        redoStack.push(state());
        applyState(undoStack.pop());
        emit("undo", null);
        return { ok: true, activePane: activePane };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        emit("redo", null);
        return { ok: true, activePane: activePane };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () { return state(); },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !snap.panes || typeof snap.panes !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [];
        if (snap.root !== undefined &&
            normalizePath(snap.root) !== root)
          errors.push("root-mismatch");
        var nextSettings = clone(settings);
        var rawSettings = snap.settings || {};
        if (rawSettings.viewMode !== undefined &&
            !inList(VIEW_MODES, rawSettings.viewMode))
          errors.push("bad-view-mode");
        if (rawSettings.sortColumn !== undefined &&
            !inList(SORT_COLUMNS, rawSettings.sortColumn))
          errors.push("bad-sort");
        if (!errors.length) {
          nextSettings = {
            showHidden: !!rawSettings.showHidden,
            dirsFirst: rawSettings.dirsFirst !== false,
            confirmTrash: rawSettings.confirmTrash !== false,
            viewMode: inList(VIEW_MODES,
              rawSettings.viewMode) ?
              rawSettings.viewMode : "details",
            sortColumn: inList(SORT_COLUMNS,
              rawSettings.sortColumn) ?
              rawSettings.sortColumn : "name",
            sortDir: rawSettings.sortDir === "desc" ?
              "desc" : "asc",
            splitRatio: clamp(num(rawSettings.splitRatio) ===
              null ? 0.5 : rawSettings.splitRatio, 0.2, 0.8)
          };
        }
        var nextPanes = {};
        PANES.forEach(function (pane) {
          var rawPane = snap.panes[pane];
          if (!rawPane || !(rawPane.tabs instanceof Array) ||
              !rawPane.tabs.length) {
            errors.push("bad-pane:" + pane);
            nextPanes[pane] = panes[pane];
            return;
          }
          if (rawPane.tabs.length > MAX_TABS)
            errors.push("tabs-full:" + pane);
          var tabs = [], seenTabs = {};
          rawPane.tabs.slice(0, MAX_TABS).forEach(
            function (raw, ti) {
              var path = raw && pathOk(raw.path);
              if (!path) {
                errors.push("bad-path:" + pane + ":" + ti);
                return;
              }
              var id = clean(raw.id, MAX_ID) ||
                "tab" + (++seq);
              if (seenTabs[id]) {
                errors.push("duplicate-tab:" + pane + ":" + ti);
                return;
              }
              seenTabs[id] = true;
              var listing = validateListing(
                raw.entries || []);
              if (listing.error) {
                errors.push(listing.error + ":" + pane +
                  ":" + ti);
                return;
              }
              var history = [];
              if (raw.history instanceof Array) {
                raw.history.slice(-MAX_HISTORY).forEach(
                  function (h) {
                    var hp = pathOk(h);
                    if (hp) history.push(hp);
                  });
              }
              if (!history.length) history = [path];
              var historyIndex = clamp(Math.round(
                num(raw.historyIndex) === null ?
                  history.length - 1 : raw.historyIndex),
                0, history.length - 1);
              var names = {};
              listing.entries.forEach(function (e) {
                names[e.name] = true;
              });
              var selection = [];
              if (raw.selection instanceof Array)
                raw.selection.forEach(function (n) {
                  if (names[n] &&
                      selection.indexOf(n) < 0)
                    selection.push(n);
                });
              tabs.push({ id: id, path: path,
                history: history,
                historyIndex: historyIndex,
                entries: listing.entries,
                selection: selection,
                cursor: Math.round(num(raw.cursor) || 0),
                anchor: names[raw.anchor] ? raw.anchor : null,
                search: clean(raw.search, 200) || "",
                sortColumn: inList(SORT_COLUMNS,
                  raw.sortColumn) ? raw.sortColumn : "name",
                sortDir: raw.sortDir === "desc" ?
                  "desc" : "asc",
                viewMode: inList(VIEW_MODES, raw.viewMode) ?
                  raw.viewMode : "details",
                // Loading never restores as loading: the
                // listing is stale until the host re-lists.
                loading: false,
                stale: raw.stale !== false || !!raw.loading,
                error: null,
                loadedMs: num(raw.loadedMs) === null ? null :
                  Math.round(raw.loadedMs),
                requestId: null });
            });
          var activeTabId = rawPane.activeTabId;
          if (!tabs.some(function (t) {
              return t.id === activeTabId;
            }))
            activeTabId = tabs.length ? tabs[0].id : null;
          nextPanes[pane] = { tabs: tabs,
            activeTabId: activeTabId };
        });
        var nextBookmarks = [], seenBookmarks = {};
        var rawBookmarks = snap.bookmarks || [];
        if (!(rawBookmarks instanceof Array)) {
          errors.push("bad-bookmarks");
          rawBookmarks = [];
        }
        if (rawBookmarks.length > MAX_BOOKMARKS)
          errors.push("bookmarks-full");
        rawBookmarks.slice(0, MAX_BOOKMARKS).forEach(
          function (raw, i) {
            var v = validateBookmark(raw);
            if (v.error) {
              errors.push(v.error + ":bookmark:" + i);
              return;
            }
            if (seenBookmarks[v.bookmark.id]) {
              errors.push("duplicate-id:bookmark:" + i);
              return;
            }
            seenBookmarks[v.bookmark.id] = true;
            nextBookmarks.push(v.bookmark);
          });
        var nextPlaces = [], seenPlaces = {};
        var rawPlaces = snap.places || [];
        if (!(rawPlaces instanceof Array)) {
          errors.push("bad-places");
          rawPlaces = [];
        }
        if (rawPlaces.length > MAX_PLACES)
          errors.push("too-many-places");
        rawPlaces.slice(0, MAX_PLACES).forEach(
          function (raw, i) {
            var v = validatePlace(raw);
            if (v.error) {
              errors.push(v.error + ":place:" + i);
              return;
            }
            if (seenPlaces[v.place.id]) {
              errors.push("duplicate-id:place:" + i);
              return;
            }
            seenPlaces[v.place.id] = true;
            nextPlaces.push(v.place);
          });
        if (errors.length)
          return { ok: false, errors: errors };
        settings = nextSettings;
        panes = nextPanes;
        bookmarks = nextBookmarks;
        places = nextPlaces;
        activePane = inList(PANES, snap.activePane) ?
          snap.activePane : "left";
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        lastOperation = null;
        PANES.forEach(function (pane) {
          fixCursor(tabOf(pane));
        });
        emit("restore", null);
        return { ok: true, errors: [] };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
    return model;
  }

  return { createFileManager: createFileManager,
    iconForName: iconForName,
    EXT_ICONS: clone(EXT_ICONS),
    PANES: PANES.slice(0), KINDS: KINDS.slice(0),
    VIEW_MODES: VIEW_MODES.slice(0),
    SORT_COLUMNS: SORT_COLUMNS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FileManagerModel;
if (typeof globalThis !== "undefined")
  globalThis.FileManagerModel = FileManagerModel;
