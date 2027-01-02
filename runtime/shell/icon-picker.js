// Icon picker / library model (tok-ui 0.99.36):
// pure JS, ES5, require()s nothing. The Bright &
// Cool icon library as data: original symbolic
// line-work identities with the Vibrant Blue ->
// Indigo -> Violet gradient and turquoise
// orbit-dot, full-colour for apps/places/devices/
// mimetypes and symbolic only for tray/status
// (never mixed in one area -- a violating style
// request is coerced and named, not honoured).
// Window controls carry the maintainer's settled glyphs
// (blue rocket minimize, double-ring maximize,
// double-ring restore, pixel-delete close).
// Capped catalog + host-added icons (relative
// .svg/.png paths only, no traversal or schemes),
// search/filter, sizes, dark/light symbolic
// variants, favourites/recents. The host owns
// the actual artwork files and paint. Query,
// category and open state never snapshot.
var IconPicker = (function () {
  var MAX_ICONS = 512, MAX_RECENT = 32,
    MAX_FAVORITES = 64;
  var SIZES = [16, 24, 32, 48, 64, 128];
  var STYLES = ["full-color", "symbolic"];
  var VARIANTS = ["auto", "dark", "light"];
  var GRADIENT = ["#0339F8", "#3C40C6", "#8F00FF"];
  var ORBIT_DOT = "#40E0D0";
  // Categories pinned to one style (Bright & Cool
  // consistency rule); others accept either.
  var PINNED = { apps: "full-color",
    places: "full-color", devices: "full-color",
    mimetypes: "full-color", status: "symbolic",
    tray: "symbolic" };
  // [id, label, category, keywords, glyph]
  var CATALOG = [
    ["files", "Files", "apps", "folder documents browse", "folder"],
    ["terminal", "Terminal", "apps", "console shell prompt", "terminal"],
    ["browser", "Browser", "apps", "web internet pluto", "globe"],
    ["mail", "Mail", "apps", "email messages inbox", "envelope"],
    ["calendar", "Calendar", "apps", "dates schedule events", "calendar"],
    ["music", "Music", "apps", "audio songs player", "note"],
    ["photos", "Photos", "apps", "gallery images pictures", "image"],
    ["settings", "Settings", "apps", "preferences configure gear", "gear"],
    ["store", "Software Store", "apps", "install packages apps", "bag"],
    ["editor", "Editor", "apps", "write code text", "pencil"],
    ["home", "Home", "places", "house user folder", "house"],
    ["downloads", "Downloads", "places", "saved files incoming", "download"],
    ["trash", "Trash", "places", "deleted bin recycle", "trash"],
    ["desktop", "Desktop", "places", "screen workspace", "monitor"],
    ["network", "Network", "places", "servers shared lan", "network"],
    ["drive", "Drive", "devices", "disk storage volume", "drive"],
    ["usb", "USB Device", "devices", "removable stick", "usb"],
    ["printer", "Printer", "devices", "print paper", "printer"],
    ["camera", "Camera", "devices", "photo capture webcam", "camera"],
    ["headphones", "Headphones", "devices", "audio listen", "headphones"],
    ["text-file", "Text File", "mimetypes", "document plain txt", "file-text"],
    ["image-file", "Image File", "mimetypes", "png jpg picture", "file-image"],
    ["archive", "Archive", "mimetypes", "zip tar compressed", "archive"],
    ["audio-file", "Audio File", "mimetypes", "mp3 wav sound", "file-audio"],
    ["search", "Search", "actions", "find magnifier look", "magnifier"],
    ["add", "Add", "actions", "new plus create", "plus"],
    ["remove", "Remove", "actions", "delete minus", "minus"],
    ["edit", "Edit", "actions", "pencil change modify", "pencil"],
    ["save", "Save", "actions", "disk store keep", "save"],
    ["share", "Share", "actions", "send export link", "share"],
    ["star", "Star", "actions", "favourite bookmark rating", "star"],
    ["heart", "Heart", "actions", "like love favourite", "heart"],
    ["wifi", "Wi-Fi", "status", "wireless network signal", "wifi"],
    ["battery", "Battery", "status", "power charge level", "battery"],
    ["volume", "Volume", "status", "sound speaker audio", "speaker"],
    ["bluetooth", "Bluetooth", "status", "wireless pairing", "bluetooth"],
    ["notifications", "Notifications", "tray", "alerts bell messages", "bell"],
    ["clock", "Clock", "tray", "time date", "clock"],
    ["power", "Power", "tray", "shutdown restart session", "power"],
    ["user", "User", "tray", "account profile person", "person"],
    ["window-minimize", "Minimize", "window", "rocket hide lower", "rocket"],
    ["window-maximize", "Maximize", "window", "square enlarge full", "violet-square"],
    ["window-restore", "Restore", "window", "double ring planets unmaximize", "double-ring"],
    ["window-close", "Close", "window", "pixel delete dismiss x", "pixel-delete"]
  ];
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return typeof v === "number" && isFinite(v)
      ? v : null;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 6) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // validPath: reports whether it is valid the path.
  function validPath(p) {
    if (p === undefined || p === null) return null;
    if (typeof p !== "string" || !p ||
        p.length > 256) return false;
    if (p.charAt(0) === "/" || p.indexOf("..") >= 0 ||
        p.indexOf(":") >= 0 || p.indexOf("\\") >= 0 ||
        /[\u0000-\u001f\u007f]/.test(p))
      return false;
    return /\.(svg|png)$/i.test(p) ? p : false;
  }
  // cleanIcon: returns the clean icon.
  function cleanIcon(raw, custom) {
    if (!isObj(raw) || hasSecret(raw, 0)) return null;
    var id = typeof raw.id === "string" ? raw.id : "";
    var label = typeof raw.label === "string"
      ? raw.label.replace(/[\u0000-\u001f\u007f]/g,
          " ").replace(/\s+/g, " ")
          .replace(/^\s+|\s+$/g, "") : "";
    var category = typeof raw.category === "string"
      ? raw.category : "";
    var glyph = typeof raw.glyph === "string" &&
      ID_RE.test(raw.glyph) ? raw.glyph : id;
    var path = validPath(raw.path);
    if (!ID_RE.test(id) || !label ||
        label.length > 64 || !ID_RE.test(category) ||
        path === false) return null;
    var keywords = [];
    var kw = Array.isArray(raw.keywords)
      ? raw.keywords.join(" ")
      : typeof raw.keywords === "string"
        ? raw.keywords : "";
    kw.toLowerCase().split(/\s+/).slice(0, 8)
      .forEach(function (w) {
        if (/^[a-z0-9-]{1,24}$/.test(w) &&
            keywords.indexOf(w) < 0) keywords.push(w);
      });
    return { id: id, label: label,
      category: category, glyph: glyph, path: path,
      keywords: keywords, custom: !!custom };
  }
  // cloneIcon: returns the clone icon.
  function cloneIcon(icon) {
    return { id: icon.id, label: icon.label,
      category: icon.category, glyph: icon.glyph,
      path: icon.path, keywords: icon.keywords.slice(),
      custom: icon.custom };
  }
  // resolveStyle: resolves the style.
  function resolveStyle(category, requested) {
    var pinned = PINNED[category];
    if (pinned)
      return { style: pinned,
        coercedFrom: requested && requested !== pinned
          ? requested : null };
    return { style: STYLES.indexOf(requested) >= 0
        ? requested : "full-color",
      coercedFrom: null };
  }

  // createIconPicker: creates the icon picker model with validated state
  // and intents.
  function createIconPicker(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var icons = [], byId = Object.create(null);
    var favorites = [], recent = [];
    var selectedId = null;
    var size = SIZES.indexOf(opts.size) >= 0
      ? opts.size : 32;
    var style = STYLES.indexOf(opts.style) >= 0
      ? opts.style : "full-color";
    var variant = VARIANTS.indexOf(opts.variant) >= 0
      ? opts.variant : "auto";
    var query = "", category = null, open = false;
    var stats = { selects: 0, searches: 0,
      invalid: 0, coerced: 0 };
    var listeners = [];

    // addIcon: adds the icon.
    function addIcon(icon) {
      if (!icon || byId[icon.id] ||
          icons.length >= MAX_ICONS) return false;
      icons.push(icon);
      byId[icon.id] = icon;
      return true;
    }
    CATALOG.forEach(function (row) {
      addIcon(cleanIcon({ id: row[0], label: row[1],
        category: row[2], keywords: row[3],
        glyph: row[4] }, false));
    });
    (Array.isArray(opts.icons) ? opts.icons : [])
      .forEach(function (raw) {
        addIcon(cleanIcon(raw, true));
      });
    // seedIds: returns the seed ids.
    function seedIds(list, cap) {
      var out = [];
      (Array.isArray(list) ? list : [])
        .slice(0, cap).forEach(function (id) {
          if (byId[id] && out.indexOf(id) < 0)
            out.push(id);
        });
      return out;
    }
    favorites = seedIds(opts.favorites,
      MAX_FAVORITES);
    recent = seedIds(opts.recent, MAX_RECENT);
    if (byId[opts.selectedId])
      selectedId = opts.selectedId;

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "icon-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // present: returns the present.
    function present(icon) {
      var resolved = resolveStyle(icon.category,
        style);
      var c = cloneIcon(icon);
      c.style = resolved.style;
      c.coercedFrom = resolved.coercedFrom;
      c.size = size;
      c.variant = resolved.style === "symbolic"
        ? variant : "auto";
      c.gradient = resolved.style === "full-color"
        ? GRADIENT.slice() : null;
      c.orbitDot = resolved.style === "full-color"
        ? ORBIT_DOT : null;
      c.favorite = favorites.indexOf(icon.id) >= 0;
      c.selected = icon.id === selectedId;
      return c;
    }
    // categories: returns the categories.
    function categories() {
      var seen = Object.create(null), out = [];
      icons.forEach(function (icon) {
        if (!seen[icon.category]) {
          seen[icon.category] = 0;
          out.push(icon.category);
        }
        seen[icon.category]++;
      });
      return out.map(function (c) {
        return { id: c, count: seen[c],
          pinnedStyle: PINNED[c] || null };
      });
    }
    // filtered: returns the filtered.
    function filtered() {
      var tokens = query.toLowerCase()
        .split(/\s+/).filter(Boolean).slice(0, 8);
      var rows = [];
      icons.forEach(function (icon, index) {
        if (category && icon.category !== category)
          return;
        var score = 0;
        for (var i = 0; i < tokens.length; i++) {
          var t = tokens[i];
          if (icon.label.toLowerCase()
              .indexOf(t) === 0) score += 60;
          else if (icon.id.indexOf(t) >= 0)
            score += 40;
          else if (icon.keywords.indexOf(t) >= 0)
            score += 30;
          else if (icon.label.toLowerCase()
              .indexOf(t) >= 0 ||
              icon.category.indexOf(t) >= 0)
            score += 10;
          else return;
        }
        rows.push({ icon: icon, score: score,
          index: index });
      });
      if (tokens.length)
        rows.sort(function (a, b) {
          return b.score - a.score ||
            a.index - b.index;
        });
      return rows.map(function (r) {
        return present(r.icon);
      });
    }
    // select: selects an entry by id.
    function select(raw) {
      raw = isObj(raw) ? raw : {};
      var icon = byId[raw.id];
      if (!icon) return invalid("bad-icon", raw.id,
        raw.nowMs);
      if (raw.size !== undefined) {
        if (SIZES.indexOf(raw.size) < 0)
          return invalid("bad-size", null, raw.nowMs);
        size = raw.size;
      }
      if (raw.style !== undefined) {
        if (STYLES.indexOf(raw.style) < 0)
          return invalid("bad-style", raw.style,
            raw.nowMs);
        style = raw.style;
      }
      if (raw.variant !== undefined) {
        if (VARIANTS.indexOf(raw.variant) < 0)
          return invalid("bad-variant", raw.variant,
            raw.nowMs);
        variant = raw.variant;
      }
      selectedId = icon.id;
      stats.selects++;
      var shown = present(icon);
      if (shown.coercedFrom) stats.coerced++;
      var at = recent.indexOf(icon.id);
      if (at >= 0) recent.splice(at, 1);
      recent.unshift(icon.id);
      if (recent.length > MAX_RECENT)
        recent.length = MAX_RECENT;
      return { ok: true, icon: shown,
        intents: [{ type: "icon-select",
          id: icon.id, label: icon.label,
          category: icon.category, glyph: icon.glyph,
          style: shown.style,
          coercedFrom: shown.coercedFrom,
          size: size, variant: shown.variant,
          gradient: shown.gradient,
          orbitDot: shown.orbitDot,
          atMs: num(raw.nowMs) }] };
    }
    // setAppearance: sets the appearance.
    function setAppearance(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.size !== undefined &&
          SIZES.indexOf(raw.size) < 0)
        return invalid("bad-size", null, raw.nowMs);
      if (raw.style !== undefined &&
          STYLES.indexOf(raw.style) < 0)
        return invalid("bad-style", raw.style,
          raw.nowMs);
      if (raw.variant !== undefined &&
          VARIANTS.indexOf(raw.variant) < 0)
        return invalid("bad-variant", raw.variant,
          raw.nowMs);
      if (raw.size !== undefined) size = raw.size;
      if (raw.style !== undefined) style = raw.style;
      if (raw.variant !== undefined)
        variant = raw.variant;
      return { ok: true, size: size, style: style,
        variant: variant,
        intents: [{ type: "icon-change", size: size,
          style: style, variant: variant,
          selectedId: selectedId,
          atMs: num(raw.nowMs) }] };
    }
    // setQuery: sets the search query.
    function setQuery(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.category !== undefined &&
          raw.category !== null &&
          !categories().some(function (c) {
            return c.id === raw.category;
          }))
        return invalid("bad-category", raw.category,
          raw.nowMs);
      query = typeof raw.query === "string"
        ? raw.query.slice(0, 64) : query;
      if (raw.category !== undefined)
        category = raw.category;
      stats.searches++;
      var rows = filtered();
      return { ok: true, count: rows.length,
        icons: rows, intents: [] };
    }
    // toggleFavorite: toggles the favorite.
    function toggleFavorite(raw) {
      raw = isObj(raw) ? raw : {};
      if (!byId[raw.id])
        return invalid("bad-icon", raw.id, raw.nowMs);
      var at = favorites.indexOf(raw.id);
      var favorite;
      if (at >= 0) {
        favorites.splice(at, 1);
        favorite = false;
      } else {
        if (favorites.length >= MAX_FAVORITES)
          return invalid("favorites-full", raw.id,
            raw.nowMs);
        favorites.push(raw.id);
        favorite = true;
      }
      return { ok: true, favorite: favorite,
        intents: [{ type: "icon-favorite",
          id: raw.id, favorite: favorite,
          count: favorites.length,
          atMs: num(raw.nowMs) }] };
    }
    // libraryOp: returns the library op.
    function libraryOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.action === "remove") {
        var icon = byId[raw.id];
        if (!icon || !icon.custom)
          return invalid("bad-icon", raw.id,
            raw.nowMs);
        icons = icons.filter(function (x) {
          return x.id !== raw.id;
        });
        delete byId[raw.id];
        favorites = favorites.filter(function (id) {
          return id !== raw.id;
        });
        recent = recent.filter(function (id) {
          return id !== raw.id;
        });
        if (selectedId === raw.id) selectedId = null;
        return { ok: true, count: icons.length,
          intents: [{ type: "icon-library",
            action: "remove", id: raw.id,
            count: icons.length,
            atMs: num(raw.nowMs) }] };
      }
      var next = cleanIcon(raw.icon || raw, true);
      if (!next) return invalid("bad-icon", raw.id,
        raw.nowMs);
      if (!addIcon(next))
        return invalid(byId[next.id]
          ? "duplicate-id" : "icons-full", next.id,
          raw.nowMs);
      return { ok: true, icon: present(next),
        count: icons.length,
        intents: [{ type: "icon-library",
          action: "add", id: next.id,
          count: icons.length,
          atMs: num(raw.nowMs) }] };
    }
    // setOpen: sets whether the surface is open.
    function setOpen(raw) {
      raw = isObj(raw) ? raw : {};
      open = raw.open === undefined ? !open
        : !!raw.open;
      return { ok: true, open: open,
        intents: [{ type: "icon-open", open: open,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: icon picker surface descriptor/view.
    function view() {
      return { open: open, query: query,
        category: category, size: size,
        style: style, variant: variant,
        selected: selectedId && byId[selectedId]
          ? present(byId[selectedId]) : null,
        icons: filtered(), total: icons.length,
        categories: categories(),
        favorites: favorites.slice(),
        recent: recent.slice(),
        gradient: GRADIENT.slice(),
        orbitDot: ORBIT_DOT,
        stats: { selects: stats.selects,
          searches: stats.searches,
          invalid: stats.invalid,
          coerced: stats.coerced } };
    }
    return {
      select: select, setAppearance: setAppearance,
      setQuery: setQuery,
      toggleFavorite: toggleFavorite,
      libraryOp: libraryOp,
      // addIcon: adds the icon.
      addIcon: function (raw) {
        raw = isObj(raw) ? raw : {};
        raw.action = "add"; return libraryOp(raw);
      },
      // removeIcon: removes the icon.
      removeIcon: function (raw) {
        raw = isObj(raw) ? raw : {};
        raw.action = "remove"; return libraryOp(raw);
      },
      setOpen: setOpen, icons: filtered,
      categories: categories, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: icon picker surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: "Bright & Cool icons (" +
            filtered().length + " shown, " + size +
            "px)" }];
        filtered().slice(0, 12).forEach(function (i) {
          kids.push({ kind: "button",
            id: "icon:" + i.id, label: i.label,
            icon: i.glyph, ghost: true });
        });
        kids.push({ kind: "button", id: "icon:toggle",
          label: open ? "Close" : "Open",
          icon: "grid", ghost: true });
        return { kind: "panel", id: "icon-picker",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, selectedId: selectedId,
          size: size, style: style, variant: variant,
          favorites: favorites.slice(),
          recent: recent.slice(),
          custom: icons.filter(function (i) {
            return i.custom;
          }).map(cloneIcon),
          // query/category/open never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createIconPicker({
          icons: snap.custom, size: snap.size,
          style: snap.style, variant: snap.variant,
          favorites: snap.favorites,
          recent: snap.recent,
          selectedId: snap.selectedId });
        var fs = fresh.snapshot();
        icons = icons.filter(function (i) {
          return !i.custom;
        });
        byId = Object.create(null);
        icons.forEach(function (i) {
          byId[i.id] = i;
        });
        fs.custom.forEach(function (raw) {
          addIcon(cleanIcon(raw, true));
        });
        selectedId = fs.selectedId;
        size = fs.size; style = fs.style;
        variant = fs.variant;
        favorites = fs.favorites;
        recent = fs.recent;
        query = ""; category = null; open = false;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, total: icons.length,
          selectedId: selectedId };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        if (typeof fn !== "function")
          return function () {};
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
  }
  return { createIconPicker: createIconPicker,
    SIZES: SIZES.slice(), STYLES: STYLES.slice(),
    GRADIENT: GRADIENT.slice(), ORBIT_DOT: ORBIT_DOT,
    CATALOG_SIZE: CATALOG.length,
    resolveStyle: resolveStyle };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = IconPicker;
if (typeof globalThis !== "undefined")
  globalThis.IconPicker = IconPicker;
