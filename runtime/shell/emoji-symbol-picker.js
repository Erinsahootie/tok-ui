// Emoji / symbol picker model (tok-ui 0.99.34):
// pure JS, ES5, require()s nothing. A capped
// built-in catalog (smileys, animals, food,
// objects, symbols, arrows, math, currency,
// punctuation) plus host-added entries, ranked
// deterministic search, category filter, skin-
// tone modifiers for toneable emoji, grid cursor
// keys, capped recents/favourites, and an insert
// intent the host pastes at the caret. No font or
// rendering claim: glyphs are plain strings and
// codepoints are reported for the host. Query,
// category, cursor and open state never snapshot.
var EmojiSymbolPicker = (function () {
  var MAX_ENTRIES = 512, MAX_RECENT = 32,
    MAX_FAVORITES = 64;
  var TONES = { none: "", light: "\uD83C\uDFFB",
    "medium-light": "\uD83C\uDFFC",
    medium: "\uD83C\uDFFD",
    "medium-dark": "\uD83C\uDFFE",
    dark: "\uD83C\uDFFF" };
  // [id, glyph, name, category, keywords, toneable]
  var CATALOG = [
    ["grinning", "😀", "grinning face", "smileys", "happy smile", 0],
    ["joy", "😂", "face with tears of joy", "smileys", "laugh cry funny", 0],
    ["heart-eyes", "😍", "smiling face with heart-eyes", "smileys", "love crush", 0],
    ["thinking", "🤔", "thinking face", "smileys", "hmm consider", 0],
    ["sunglasses", "😎", "smiling face with sunglasses", "smileys", "cool", 0],
    ["sleepy", "😴", "sleepy face", "smileys", "tired sleep", 0],
    ["rocket", "🚀", "rocket", "travel", "launch space ship", 0],
    ["sparkles", "✨", "sparkles", "symbols", "shine magic stars", 0],
    ["fire", "🔥", "fire", "objects", "hot flame lit", 0],
    ["party", "🎉", "party popper", "objects", "celebrate tada", 0],
    ["thumbs-up", "👍", "thumbs up", "people", "yes approve like", 1],
    ["thumbs-down", "👎", "thumbs down", "people", "no disapprove", 1],
    ["clap", "👏", "clapping hands", "people", "applause bravo", 1],
    ["wave", "👋", "waving hand", "people", "hello hi bye", 1],
    ["ok-hand", "👌", "ok hand", "people", "perfect okay", 1],
    ["raised-hand", "✋", "raised hand", "people", "stop high five", 1],
    ["owl", "🦉", "owl", "animals", "bird wise hoot", 0],
    ["cat", "🐱", "cat face", "animals", "kitten pet", 0],
    ["dog", "🐶", "dog face", "animals", "puppy pet", 0],
    ["fox", "🦊", "fox", "animals", "clever", 0],
    ["bee", "🐝", "honeybee", "animals", "buzz insect", 0],
    ["butterfly", "🦋", "butterfly", "animals", "insect flutter", 0],
    ["apple", "🍎", "red apple", "food", "fruit", 0],
    ["pizza", "🍕", "pizza", "food", "slice cheese", 0],
    ["coffee", "☕", "hot beverage", "food", "coffee tea cup", 0],
    ["cake", "🎂", "birthday cake", "food", "celebrate sweet", 0],
    ["taco", "🌮", "taco", "food", "mexican", 0],
    ["guitar", "🎸", "guitar", "activity", "music rock", 0],
    ["game", "🎮", "video game", "activity", "controller play", 0],
    ["trophy", "🏆", "trophy", "activity", "win award cup", 0],
    ["ball", "⚽", "soccer ball", "activity", "football sport", 0],
    ["car", "🚗", "automobile", "travel", "drive road", 0],
    ["plane", "✈️", "airplane", "travel", "flight fly", 0],
    ["house", "🏠", "house", "travel", "home building", 0],
    ["star", "⭐", "star", "travel", "favourite rating", 0],
    ["moon", "🌙", "crescent moon", "travel", "night sleep", 0],
    ["sun", "☀️", "sun", "travel", "day bright weather", 0],
    ["bulb", "💡", "light bulb", "objects", "idea bright", 0],
    ["book", "📖", "open book", "objects", "read study", 0],
    ["pencil", "✏️", "pencil", "objects", "write edit", 0],
    ["scissors", "✂️", "scissors", "objects", "cut", 0],
    ["lock", "🔒", "locked", "objects", "secure private", 0],
    ["key", "🔑", "key", "objects", "unlock password", 0],
    ["gear", "⚙️", "gear", "objects", "settings cog", 0],
    ["heart", "❤️", "red heart", "symbols", "love like", 0],
    ["violet-heart", "💜", "purple heart", "symbols", "love violet", 0],
    ["blue-heart", "💙", "blue heart", "symbols", "love blue", 0],
    ["check", "✅", "check mark button", "symbols", "done yes ok", 0],
    ["cross", "❌", "cross mark", "symbols", "no wrong delete", 0],
    ["warning", "⚠️", "warning", "symbols", "alert caution", 0],
    ["info", "ℹ️", "information", "symbols", "info help", 0],
    ["copyright", "©", "copyright sign", "symbols", "legal rights", 0],
    ["trademark", "™", "trade mark sign", "symbols", "legal brand", 0],
    ["degree", "°", "degree sign", "symbols", "temperature angle", 0],
    ["arrow-right", "→", "rightwards arrow", "arrows", "next forward", 0],
    ["arrow-left", "←", "leftwards arrow", "arrows", "back previous", 0],
    ["arrow-up", "↑", "upwards arrow", "arrows", "north increase", 0],
    ["arrow-down", "↓", "downwards arrow", "arrows", "south decrease", 0],
    ["arrow-both", "↔", "left right arrow", "arrows", "horizontal swap", 0],
    ["plus", "+", "plus sign", "math", "add sum", 0],
    ["minus", "−", "minus sign", "math", "subtract", 0],
    ["multiply", "×", "multiplication sign", "math", "times product", 0],
    ["divide", "÷", "division sign", "math", "divide", 0],
    ["approx", "≈", "almost equal to", "math", "approximately", 0],
    ["not-equal", "≠", "not equal to", "math", "different", 0],
    ["less-equal", "≤", "less than or equal to", "math", "at most", 0],
    ["greater-equal", "≥", "greater than or equal to", "math", "at least", 0],
    ["infinity", "∞", "infinity", "math", "forever endless", 0],
    ["pi", "π", "greek small letter pi", "math", "circle constant", 0],
    ["dollar", "$", "dollar sign", "currency", "money usd", 0],
    ["euro", "€", "euro sign", "currency", "money eur", 0],
    ["pound", "£", "pound sign", "currency", "money gbp", 0],
    ["yen", "¥", "yen sign", "currency", "money jpy", 0],
    ["cent", "¢", "cent sign", "currency", "money coins", 0],
    ["bullet", "•", "bullet", "punctuation", "dot list", 0],
    ["ellipsis", "…", "horizontal ellipsis", "punctuation", "dots more", 0],
    ["em-dash", "—", "em dash", "punctuation", "dash", 0],
    ["section", "§", "section sign", "punctuation", "legal paragraph", 0],
    ["pilcrow", "¶", "pilcrow sign", "punctuation", "paragraph", 0]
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
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return null;
    var s = v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s && s.length <= cap ? s : null;
  }
  // codepoints: returns the codepoints.
  function codepoints(glyph) {
    var out = [];
    for (var i = 0; i < glyph.length; i++) {
      var c = glyph.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff &&
          i + 1 < glyph.length) {
        var d = glyph.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) {
          out.push(0x10000 + ((c - 0xd800) << 10) +
            (d - 0xdc00));
          i++;
          continue;
        }
      }
      out.push(c);
    }
    return out;
  }
  // validGlyph: reports whether it is valid the glyph.
  function validGlyph(g) {
    if (typeof g !== "string" || !g ||
        g.length > 16) return false;
    var cps = codepoints(g);
    if (cps.length > 8) return false;
    for (var i = 0; i < cps.length; i++)
      if (cps[i] < 0x20 || cps[i] === 0x7f)
        return false;
    return true;
  }
  // stripTone: returns the strip tone.
  function stripTone(glyph) {
    var mods = ["\uD83C\uDFFB", "\uD83C\uDFFC",
      "\uD83C\uDFFD", "\uD83C\uDFFE",
      "\uD83C\uDFFF"];
    for (var i = 0; i < mods.length; i++)
      glyph = glyph.split(mods[i]).join("");
    return glyph;
  }
  // applyTone: applies the tone.
  function applyTone(entry, tone) {
    var glyph = stripTone(entry.glyph);
    if (!entry.toneable || tone === "none" ||
        !TONES[tone]) return glyph;
    var first = glyph.charCodeAt(0);
    var len = first >= 0xd800 && first <= 0xdbff
      ? 2 : 1;
    return glyph.slice(0, len) + TONES[tone] +
      glyph.slice(len);
  }
  // cleanEntry: returns the clean entry.
  function cleanEntry(raw, custom) {
    if (!isObj(raw) || hasSecret(raw, 0)) return null;
    var id = typeof raw.id === "string" ? raw.id : "";
    var name = cleanText(raw.name, 64);
    var category = typeof raw.category === "string"
      ? raw.category : "";
    if (!ID_RE.test(id) || !validGlyph(raw.glyph) ||
        !name || !ID_RE.test(category)) return null;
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
    return { id: id, glyph: raw.glyph, name: name,
      category: category, keywords: keywords,
      toneable: !!raw.toneable, custom: !!custom };
  }

  // createEmojiSymbolPicker: creates the emoji symbol picker model with
  // validated state and intents.
  function createEmojiSymbolPicker(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var entries = [], byId = Object.create(null);
    var favorites = [], recent = [];
    var tone = Object.prototype.hasOwnProperty
      .call(TONES, opts.tone) ? opts.tone : "none";
    var columns = num(opts.columns);
    columns = columns !== null &&
      Math.floor(columns) === columns &&
      columns >= 4 && columns <= 16 ? columns : 8;
    var query = "", category = null, cursor = 0;
    var open = false;
    var stats = { inserts: 0, searches: 0,
      invalid: 0 };
    var listeners = [];

    // addEntry: adds the entry.
    function addEntry(entry) {
      if (!entry || byId[entry.id] ||
          entries.length >= MAX_ENTRIES) return false;
      entries.push(entry);
      byId[entry.id] = entry;
      return true;
    }
    CATALOG.forEach(function (row) {
      addEntry(cleanEntry({ id: row[0], glyph: row[1],
        name: row[2], category: row[3],
        keywords: row[4], toneable: !!row[5] },
        false));
    });
    (Array.isArray(opts.entries) ? opts.entries : [])
      .forEach(function (raw) {
        addEntry(cleanEntry(raw, true));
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

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "emoji-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // present: returns the present.
    function present(entry) {
      var glyph = applyTone(entry, tone);
      return { id: entry.id, glyph: glyph,
        baseGlyph: entry.glyph, name: entry.name,
        category: entry.category,
        keywords: entry.keywords.slice(),
        toneable: entry.toneable,
        custom: entry.custom,
        favorite: favorites.indexOf(entry.id) >= 0,
        codepoints: codepoints(glyph) };
    }
    // score: returns the score.
    function score(entry, tokens) {
      var name = entry.name.toLowerCase();
      var words = name.split(/\s+/);
      var total = 0;
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i], best = 0;
        if (name === t) best = 100;
        else if (name.indexOf(t) === 0) best = 60;
        else if (words.some(function (w) {
          return w.indexOf(t) === 0;
        })) best = 40;
        else if (entry.keywords.indexOf(t) >= 0)
          best = 30;
        else if (entry.id.indexOf(t) >= 0 ||
            name.indexOf(t) >= 0) best = 10;
        else if (entry.keywords.some(function (w) {
          return w.indexOf(t) === 0;
        })) best = 5;
        if (!best) return -1;
        total += best;
      }
      return total;
    }
    // filtered: returns the filtered.
    function filtered() {
      var tokens = query.toLowerCase()
        .split(/\s+/).filter(Boolean).slice(0, 8);
      var rows = [];
      entries.forEach(function (entry, index) {
        if (category && entry.category !== category)
          return;
        var s = tokens.length
          ? score(entry, tokens) : 0;
        if (s < 0) return;
        rows.push({ entry: entry, score: s,
          index: index });
      });
      if (tokens.length)
        rows.sort(function (a, b) {
          return b.score - a.score ||
            a.index - b.index;
        });
      return rows.map(function (r) {
        return present(r.entry);
      });
    }
    // categories: returns the categories.
    function categories() {
      var seen = Object.create(null), out = [];
      entries.forEach(function (e) {
        if (!seen[e.category]) {
          seen[e.category] = 0;
          out.push(e.category);
        }
        seen[e.category]++;
      });
      return out.map(function (c) {
        return { id: c, count: seen[c] };
      });
    }
    // filterIntent: filters the intent.
    function filterIntent(nowMs) {
      stats.searches++;
      var rows = filtered();
      if (cursor >= rows.length)
        cursor = Math.max(0, rows.length - 1);
      return { ok: true, count: rows.length,
        entries: rows,
        intents: [{ type: "emoji-filter",
          query: query, category: category,
          tone: tone, count: rows.length,
          atMs: num(nowMs) }] };
    }
    // setQuery: sets the search query.
    function setQuery(raw) {
      raw = isObj(raw) ? raw : {};
      query = typeof raw.query === "string"
        ? raw.query.slice(0, 64) : "";
      cursor = 0;
      return filterIntent(raw.nowMs);
    }
    // setCategory: sets the category.
    function setCategory(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.category !== null &&
          raw.category !== undefined &&
          !categories().some(function (c) {
            return c.id === raw.category;
          }))
        return invalid("bad-category", raw.category,
          raw.nowMs);
      category = raw.category || null;
      cursor = 0;
      return filterIntent(raw.nowMs);
    }
    // setTone: sets the tone.
    function setTone(raw) {
      raw = isObj(raw) ? raw : {};
      if (!Object.prototype.hasOwnProperty
          .call(TONES, raw.tone))
        return invalid("bad-tone", raw.tone,
          raw.nowMs);
      tone = raw.tone;
      return filterIntent(raw.nowMs);
    }
    // insert: inserts.
    function insert(raw) {
      raw = isObj(raw) ? raw : {};
      var rows = filtered();
      var entry = raw.id ? byId[raw.id]
        : rows[cursor] ? byId[rows[cursor].id] : null;
      if (!entry) return invalid("bad-entry", raw.id,
        raw.nowMs);
      var glyph = applyTone(entry, tone);
      stats.inserts++;
      var at = recent.indexOf(entry.id);
      if (at >= 0) recent.splice(at, 1);
      recent.unshift(entry.id);
      if (recent.length > MAX_RECENT)
        recent.length = MAX_RECENT;
      return { ok: true, glyph: glyph,
        entry: present(entry),
        intents: [{ type: "emoji-insert",
          id: entry.id, glyph: glyph,
          name: entry.name, category: entry.category,
          tone: entry.toneable ? tone : "none",
          codepoints: codepoints(glyph),
          atMs: num(raw.nowMs) }] };
    }
    // moveCursor: moves the cursor by a delta, clamped to the list.
    function moveCursor(raw) {
      raw = isObj(raw) ? raw : {};
      var rows = filtered();
      if (!rows.length)
        return { ok: false, error: "empty",
          intents: [] };
      if (raw.key === "left") cursor -= 1;
      else if (raw.key === "right") cursor += 1;
      else if (raw.key === "up") cursor -= columns;
      else if (raw.key === "down") cursor += columns;
      else if (raw.key === "home") cursor = 0;
      else if (raw.key === "end")
        cursor = rows.length - 1;
      else if (raw.key === "activate")
        return insert(raw);
      else return { ok: false, error: "bad-key",
        intents: [] };
      cursor = Math.max(0,
        Math.min(rows.length - 1, cursor));
      return { ok: true, cursor: cursor,
        entry: rows[cursor], intents: [] };
    }
    // toggleFavorite: toggles the favorite.
    function toggleFavorite(raw) {
      raw = isObj(raw) ? raw : {};
      var entry = byId[raw.id];
      if (!entry) return invalid("bad-entry", raw.id,
        raw.nowMs);
      var at = favorites.indexOf(entry.id);
      var favorite;
      if (at >= 0) {
        favorites.splice(at, 1);
        favorite = false;
      } else {
        if (favorites.length >= MAX_FAVORITES)
          return invalid("favorites-full", raw.id,
            raw.nowMs);
        favorites.push(entry.id);
        favorite = true;
      }
      return { ok: true, favorite: favorite,
        intents: [{ type: "emoji-favorite",
          id: entry.id, favorite: favorite,
          count: favorites.length,
          atMs: num(raw.nowMs) }] };
    }
    // addEntries: adds the entries.
    function addEntries(raw) {
      raw = isObj(raw) ? raw : {};
      var list = Array.isArray(raw.entries)
        ? raw.entries.slice(0, MAX_ENTRIES) : [];
      var added = 0, dropped = 0;
      list.forEach(function (item) {
        if (addEntry(cleanEntry(item, true))) added++;
        else dropped++;
      });
      return { ok: true, added: added,
        dropped: dropped, count: entries.length,
        intents: [] };
    }
    // setOpen: sets whether the surface is open.
    function setOpen(raw) {
      raw = isObj(raw) ? raw : {};
      open = raw.open === undefined ? !open
        : !!raw.open;
      return { ok: true, open: open,
        intents: [{ type: "emoji-open", open: open,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: emoji symbol picker surface descriptor/view.
    function view() {
      var rows = filtered();
      return { open: open, query: query,
        category: category, tone: tone,
        columns: columns, cursor: cursor,
        count: rows.length, total: entries.length,
        categories: categories(),
        entries: rows,
        favorites: favorites.slice(),
        recent: recent.slice(),
        stats: { inserts: stats.inserts,
          searches: stats.searches,
          invalid: stats.invalid } };
    }
    return {
      setQuery: setQuery, setCategory: setCategory,
      setTone: setTone, insert: insert,
      moveCursor: moveCursor,
      toggleFavorite: toggleFavorite,
      addEntries: addEntries, setOpen: setOpen,
      entries: filtered, categories: categories,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: emoji symbol picker surface descriptor/view.
      descriptor: function () {
        var rows = filtered().slice(0, columns * 2);
        var kids = [{ kind: "label",
          label: "Emoji & symbols (" + rows.length +
            " shown)" }];
        rows.forEach(function (e) {
          kids.push({ kind: "button",
            id: "emoji:" + e.id,
            label: e.glyph + " " + e.name,
            ghost: true });
        });
        kids.push({ kind: "button", id: "emoji:toggle",
          label: open ? "Close" : "Open",
          icon: "smile", ghost: true });
        return { kind: "panel",
          id: "emoji-symbol-picker",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, tone: tone,
          columns: columns,
          favorites: favorites.slice(),
          recent: recent.slice(),
          custom: entries.filter(function (e) {
            return e.custom;
          }).map(function (e) {
            return { id: e.id, glyph: e.glyph,
              name: e.name, category: e.category,
              keywords: e.keywords.slice(),
              toneable: e.toneable };
          }),
          // query/category/cursor/open never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createEmojiSymbolPicker({
          tone: snap.tone, columns: snap.columns,
          entries: snap.custom,
          favorites: snap.favorites,
          recent: snap.recent });
        var fs = fresh.snapshot();
        // Adopt by rebuilding this instance's state
        // from the validated fresh snapshot.
        entries = entries.filter(function (e) {
          return !e.custom;
        });
        byId = Object.create(null);
        entries.forEach(function (e) {
          byId[e.id] = e;
        });
        fs.custom.forEach(function (raw) {
          addEntry(cleanEntry(raw, true));
        });
        tone = fs.tone; columns = fs.columns;
        favorites = fs.favorites;
        recent = fs.recent;
        query = ""; category = null; cursor = 0;
        open = false;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, total: entries.length };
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
  return { createEmojiSymbolPicker:
      createEmojiSymbolPicker,
    TONES: Object.keys(TONES),
    CATALOG_SIZE: CATALOG.length,
    codepoints: codepoints };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = EmojiSymbolPicker;
if (typeof globalThis !== "undefined")
  globalThis.EmojiSymbolPicker = EmojiSymbolPicker;
