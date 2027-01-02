// Search / filter / sort bar model (tok-ui
// 0.99.48): pure JS, ES5, require()s nothing.
// The bar above a list as data: a debounced query
// on the caller clock with MRU history and ranked
// suggestions, typed filter fields (text/select/
// number/bool) validated against their declared
// options and ranges, single-key sort with
// direction toggle, saved views, and a pure
// apply() that runs query+filters+sort over
// capped primitive rows deterministically (stable,
// nulls last). The host fetches/renders; this
// model only decides the current question.
// Pending debounce never snapshots.
var SearchFilterSortBar = (function () {
  var MAX_BARS = 16, MAX_FIELDS = 16;
  var MAX_SORTS = 16, MAX_OPTIONS = 64;
  var MAX_HISTORY = 10, MAX_VIEWS = 16;
  var MAX_ROWS = 1000;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var FIELD_KINDS = { text: 1, select: 1,
    number: 1, bool: 1 };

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
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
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
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  // createSearchFilterSortBar: creates the search filter sort bar model
  // with validated state and intents.
  function createSearchFilterSortBar(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var bars = [];
    var barById = Object.create(null);
    var stats = { queries: 0, filterChanges: 0,
      sortChanges: 0, clears: 0, viewsSaved: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "search-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // cleanFields: returns the clean fields.
    function cleanFields(raw) {
      if (raw === undefined) return [];
      if (!Array.isArray(raw) ||
          raw.length > MAX_FIELDS) return null;
      var out = [], seen = Object.create(null);
      for (var i = 0; i < raw.length; i++) {
        var f = raw[i];
        if (!isObj(f) || !ID_RE.test(f.id || "") ||
            seen[f.id] || !FIELD_KINDS[f.kind])
          return null;
        seen[f.id] = true;
        var options = [];
        if (f.kind === "select") {
          if (!Array.isArray(f.options) ||
              !f.options.length ||
              f.options.length > MAX_OPTIONS)
            return null;
          for (var j = 0; j < f.options.length; j++) {
            var o = f.options[j];
            var ov = isObj(o) ? o.value : o;
            if (typeof ov !== "string" || !ov ||
                options.some(function (x) {
                  return x.value === ov;
                }))
              return null;
            options.push({ value: ov.slice(0, 64),
              label: cleanText(isObj(o) ? o.label : o,
                64) || ov });
          }
        }
        out.push({ id: f.id,
          label: cleanText(f.label, 64) || f.id,
          kind: f.kind, options: options,
          min: num(f.min), max: num(f.max) });
      }
      return out;
    }
    // cleanSorts: returns the clean sorts.
    function cleanSorts(raw) {
      if (raw === undefined) return [];
      if (!Array.isArray(raw) ||
          raw.length > MAX_SORTS) return null;
      var out = [], seen = Object.create(null);
      for (var i = 0; i < raw.length; i++) {
        var s = raw[i];
        var id = isObj(s) ? s.id : s;
        if (!ID_RE.test(id || "") || seen[id])
          return null;
        seen[id] = true;
        out.push({ id: id,
          label: cleanText(isObj(s) ? s.label : s,
            64) || id });
      }
      return out;
    }
    // defineBar: returns the define bar.
    function defineBar(raw) {
      raw = isObj(raw) ? raw : {};
      var fields = cleanFields(raw.fields);
      var sorts = cleanSorts(raw.sortOptions);
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) || !fields || !sorts)
        return invalid("bad-bar", raw.id, raw.nowMs);
      if (!barById[raw.id] && bars.length >= MAX_BARS)
        return invalid("bars-full", raw.id, raw.nowMs);
      var terms = [];
      (Array.isArray(raw.terms) ? raw.terms : [])
        .slice(0, 128).forEach(function (t) {
          var v = cleanText(t, 64);
          if (v && terms.indexOf(v) < 0)
            terms.push(v);
        });
      var sortId = sorts.some(function (s) {
        return s.id === raw.defaultSort;
      }) ? raw.defaultSort
        : sorts.length ? sorts[0].id : null;
      var row = { id: raw.id,
        label: cleanText(raw.label, 64),
        fields: fields, sortOptions: sorts,
        terms: terms,
        debounceMs: clamp(Math.floor(
          num(raw.debounceMs) === null ? 250
            : raw.debounceMs), 0, 5000),
        query: cleanText(raw.query, 128),
        pendingQuery: null, pendingDueMs: null,
        filters: {}, sortId: sortId,
        direction: raw.direction === "desc"
          ? "desc" : "asc",
        history: [], savedViews: [],
        disabled: !!raw.disabled };
      if (barById[row.id]) {
        for (var i = 0; i < bars.length; i++)
          if (bars[i].id === row.id) bars[i] = row;
      } else bars.push(row);
      barById[row.id] = row;
      return { ok: true, id: row.id, intents: [] };
    }
    // activeFilters: returns the active filters.
    function activeFilters(bar) {
      return bar.fields.filter(function (f) {
        return bar.filters[f.id] !== undefined;
      }).map(function (f) {
        return { fieldId: f.id, label: f.label,
          kind: f.kind, value: bar.filters[f.id] };
      });
    }
    // barView: returns the bar view.
    function barView(bar) {
      return { id: bar.id, label: bar.label,
        query: bar.query,
        pendingQuery: bar.pendingQuery,
        filters: activeFilters(bar),
        filterCount: activeFilters(bar).length,
        sortId: bar.sortId,
        direction: bar.direction,
        history: bar.history.slice(),
        savedViews: bar.savedViews.map(
          function (v) { return v.name; }),
        debounceMs: bar.debounceMs,
        disabled: bar.disabled,
        isDefault: !bar.query &&
          !activeFilters(bar).length };
    }
    // remember: remembers.
    function remember(bar, q) {
      if (!q) return;
      bar.history = bar.history.filter(
        function (h) { return h !== q; });
      bar.history.unshift(q);
      bar.history = bar.history.slice(0, MAX_HISTORY);
    }
    // commitQuery: commits the query.
    function commitQuery(bar, q, via, nowMs) {
      var from = bar.query;
      bar.query = q;
      bar.pendingQuery = null;
      bar.pendingDueMs = null;
      remember(bar, q);
      stats.queries++;
      return { ok: true, id: bar.id, query: q,
        from: from,
        intents: [{ type: "search-query",
          id: bar.id, query: q, from: from,
          filterCount: activeFilters(bar).length,
          sortId: bar.sortId,
          direction: bar.direction,
          via: via || "program",
          atMs: num(nowMs) }] };
    }
    // setQuery: sets the search query.
    function setQuery(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      if (!bar || bar.disabled)
        return invalid("bad-bar", raw.id, raw.nowMs);
      var q = cleanText(raw.query, 128);
      if (raw.commit || bar.debounceMs === 0 ||
          num(raw.nowMs) === null)
        return commitQuery(bar, q,
          raw.via || "typing", raw.nowMs);
      bar.pendingQuery = q;
      bar.pendingDueMs = raw.nowMs + bar.debounceMs;
      return { ok: true, id: bar.id, query: bar.query,
        pendingQuery: q,
        dueMs: bar.pendingDueMs, intents: [] };
    }
    // tick: advances time-based state to the caller-supplied time.
    function tick(nowMs) {
      if (num(nowMs) === null)
        return { ok: false, error: "bad-clock",
          intents: [] };
      var intents = [];
      bars.forEach(function (bar) {
        if (bar.pendingQuery !== null &&
            bar.pendingDueMs !== null &&
            bar.pendingDueMs <= nowMs) {
          var res = commitQuery(bar, bar.pendingQuery,
            "debounce", nowMs);
          intents = intents.concat(res.intents);
        }
      });
      return { ok: true, intents: intents };
    }
    // suggest: returns the suggest.
    function suggest(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      if (!bar) return { ok: false,
        error: "bad-bar", suggestions: [] };
      var q = cleanText(raw.query !== undefined
        ? raw.query : bar.pendingQuery !== null
          ? bar.pendingQuery : bar.query, 128)
        .toLowerCase();
      var pool = bar.history.concat(bar.terms
        .filter(function (t) {
          return bar.history.indexOf(t) < 0;
        }));
      if (!q) return { ok: true, id: bar.id,
        suggestions: pool.slice(0, 8) };
      var prefix = [], inside = [];
      pool.forEach(function (s) {
        var low = s.toLowerCase();
        if (low === q) return;
        if (low.indexOf(q) === 0) prefix.push(s);
        else if (low.indexOf(q) > 0) inside.push(s);
      });
      return { ok: true, id: bar.id,
        suggestions: prefix.concat(inside)
          .slice(0, 8) };
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      if (!bar || bar.disabled)
        return invalid("bad-bar", raw.id, raw.nowMs);
      var field = null;
      bar.fields.forEach(function (f) {
        if (f.id === raw.fieldId) field = f;
      });
      if (!field)
        return invalid("bad-field", raw.fieldId,
          raw.nowMs);
      var value = raw.value;
      if (value === null || value === undefined ||
          value === "") {
        delete bar.filters[field.id];
      } else if (field.kind === "select") {
        if (!field.options.some(function (o) {
          return o.value === value;
        }))
          return invalid("bad-filter", raw.fieldId,
            raw.nowMs);
        bar.filters[field.id] = value;
      } else if (field.kind === "number") {
        var n = num(value) !== null ? value
          : typeof value === "string" &&
              value.trim() !== "" &&
              isFinite(Number(value))
            ? Number(value) : null;
        if (n === null ||
            (field.min !== null && n < field.min) ||
            (field.max !== null && n > field.max))
          return invalid("bad-filter", raw.fieldId,
            raw.nowMs);
        bar.filters[field.id] = n;
      } else if (field.kind === "bool") {
        if (typeof value !== "boolean")
          return invalid("bad-filter", raw.fieldId,
            raw.nowMs);
        bar.filters[field.id] = value;
      } else {
        bar.filters[field.id] =
          cleanText(value, 128);
        if (!bar.filters[field.id])
          delete bar.filters[field.id];
      }
      stats.filterChanges++;
      return { ok: true, id: bar.id,
        fieldId: field.id,
        value: bar.filters[field.id] === undefined
          ? null : bar.filters[field.id],
        filters: activeFilters(bar),
        intents: [{ type: "search-filter",
          id: bar.id, fieldId: field.id,
          value: bar.filters[field.id] === undefined
            ? null : bar.filters[field.id],
          filterCount: activeFilters(bar).length,
          query: bar.query, atMs: num(raw.nowMs) }] };
    }
    // setSort: sets the sort.
    function setSort(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      if (!bar || bar.disabled)
        return invalid("bad-bar", raw.id, raw.nowMs);
      var sortId = raw.sortId || bar.sortId;
      if (!bar.sortOptions.some(function (s) {
        return s.id === sortId;
      }))
        return invalid("bad-sort", raw.sortId,
          raw.nowMs);
      var from = bar.sortId;
      var fromDir = bar.direction;
      if (raw.direction === "asc" ||
          raw.direction === "desc")
        bar.direction = raw.direction;
      else if (sortId === bar.sortId && raw.toggle)
        bar.direction = bar.direction === "asc"
          ? "desc" : "asc";
      else if (sortId !== bar.sortId)
        bar.direction = "asc";
      bar.sortId = sortId;
      stats.sortChanges++;
      return { ok: true, id: bar.id, sortId: sortId,
        direction: bar.direction,
        intents: [{ type: "search-sort",
          id: bar.id, sortId: sortId, from: from,
          direction: bar.direction,
          fromDirection: fromDir,
          atMs: num(raw.nowMs) }] };
    }
    // clearBar: clears the bar.
    function clearBar(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      if (!bar)
        return invalid("bad-bar", raw.id, raw.nowMs);
      var scope = raw.scope === "query" ||
          raw.scope === "filters" ? raw.scope : "all";
      if (scope !== "filters") {
        bar.query = "";
        bar.pendingQuery = null;
        bar.pendingDueMs = null;
      }
      if (scope !== "query") bar.filters = {};
      stats.clears++;
      return { ok: true, id: bar.id, scope: scope,
        query: bar.query,
        filterCount: activeFilters(bar).length,
        intents: [{ type: "search-clear",
          id: bar.id, scope: scope, query: bar.query,
          filterCount: activeFilters(bar).length,
          atMs: num(raw.nowMs) }] };
    }
    // saveView: saves the view.
    function saveView(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      var name = cleanText(raw.name, 64);
      if (!bar || !name)
        return invalid("bad-view", raw.name,
          raw.nowMs);
      var existing = null;
      bar.savedViews.forEach(function (v) {
        if (v.name === name) existing = v;
      });
      if (!existing &&
          bar.savedViews.length >= MAX_VIEWS)
        return invalid("views-full", raw.name,
          raw.nowMs);
      var entry = { name: name, query: bar.query,
        filters: clone(bar.filters),
        sortId: bar.sortId, direction: bar.direction };
      if (existing) {
        bar.savedViews[bar.savedViews.indexOf(
          existing)] = entry;
      } else bar.savedViews.push(entry);
      stats.viewsSaved++;
      return { ok: true, id: bar.id, name: name,
        intents: [{ type: "search-view",
          id: bar.id, name: name, action: "save",
          query: bar.query,
          filterCount: activeFilters(bar).length,
          sortId: bar.sortId,
          direction: bar.direction,
          atMs: num(raw.nowMs) }] };
    }
    // loadView: loads the view.
    function loadView(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      var name = cleanText(raw.name, 64);
      var entry = null;
      if (bar) bar.savedViews.forEach(function (v) {
        if (v.name === name) entry = v;
      });
      if (!bar || !entry)
        return invalid("bad-view", raw.name,
          raw.nowMs);
      bar.query = entry.query;
      bar.pendingQuery = null;
      bar.pendingDueMs = null;
      bar.filters = clone(entry.filters);
      bar.sortId = entry.sortId;
      bar.direction = entry.direction;
      return { ok: true, id: bar.id, name: name,
        query: bar.query,
        filters: activeFilters(bar),
        sortId: bar.sortId,
        direction: bar.direction,
        intents: [{ type: "search-view",
          id: bar.id, name: name, action: "load",
          query: bar.query,
          filterCount: activeFilters(bar).length,
          sortId: bar.sortId,
          direction: bar.direction,
          atMs: num(raw.nowMs) }] };
    }
    // deleteView: deletes the view.
    function deleteView(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      var name = cleanText(raw.name, 64);
      if (!bar || !bar.savedViews.some(
          function (v) { return v.name === name; }))
        return invalid("bad-view", raw.name,
          raw.nowMs);
      bar.savedViews = bar.savedViews.filter(
        function (v) { return v.name !== name; });
      return { ok: true, id: bar.id, name: name,
        intents: [{ type: "search-view",
          id: bar.id, name: name, action: "delete",
          query: bar.query,
          filterCount: activeFilters(bar).length,
          sortId: bar.sortId,
          direction: bar.direction,
          atMs: num(raw.nowMs) }] };
    }
    // Pure local application over primitive rows:
    // query tokens must all appear in some string
    // field; filters match exactly (text contains,
    // case-insensitive); sort is stable with nulls
    // last in both directions.
    function apply(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      if (!bar || !Array.isArray(raw.rows))
        return { ok: false, error: "bad-bar",
          rows: [], ids: [] };
      var rows = raw.rows.slice(0, MAX_ROWS)
        .filter(isObj);
      var tokens = bar.query.toLowerCase()
        .split(/\s+/).filter(Boolean);
      var filters = activeFilters(bar);
      var matched = rows.filter(function (r) {
        var hay = Object.keys(r).map(function (k) {
          return typeof r[k] === "string" ? r[k]
            : "";
        }).join(" ").toLowerCase();
        if (!tokens.every(function (t) {
          return hay.indexOf(t) >= 0;
        })) return false;
        return filters.every(function (f) {
          var v = r[f.fieldId];
          if (f.kind === "text")
            return typeof v === "string" &&
              v.toLowerCase().indexOf(
                String(f.value).toLowerCase()) >= 0;
          return v === f.value;
        });
      });
      var key = bar.sortId;
      var dir = bar.direction === "desc" ? -1 : 1;
      var indexed = matched.map(function (r, i) {
        return { r: r, i: i };
      });
      if (key) indexed.sort(function (a, b) {
        var av = a.r[key], bv = b.r[key];
        var aNull = av === null || av === undefined;
        var bNull = bv === null || bv === undefined;
        if (aNull && bNull) return a.i - b.i;
        if (aNull) return 1;
        if (bNull) return -1;
        var cmp = typeof av === "number" &&
            typeof bv === "number" ? av - bv
          : String(av) < String(bv) ? -1
          : String(av) > String(bv) ? 1 : 0;
        return cmp * dir || a.i - b.i;
      });
      var out = indexed.map(function (x) {
        return x.r;
      });
      return { ok: true, id: bar.id,
        total: rows.length, matched: out.length,
        rows: out,
        ids: out.map(function (r) {
          return r.id === undefined ? null : r.id;
        }) };
    }
    // keyBar: returns the key bar.
    function keyBar(raw) {
      raw = isObj(raw) ? raw : {};
      var bar = barById[raw.id];
      if (!bar)
        return invalid("bad-bar", raw.id, raw.nowMs);
      if (raw.key === "enter")
        return commitQuery(bar,
          bar.pendingQuery !== null
            ? bar.pendingQuery : bar.query,
          "keyboard", raw.nowMs);
      if (raw.key === "escape")
        return clearBar({ id: raw.id, scope: "query",
          nowMs: raw.nowMs });
      return invalid("bad-key", raw.key, raw.nowMs);
    }

    (Array.isArray(opts.bars) ? opts.bars : [])
      .forEach(defineBar);

    // view: builds the read-only view of the current state.
    // UI: search filter sort bar surface descriptor/view.
    function view() {
      return { bars: bars.map(barView),
        stats: clone(stats) };
    }
    return {
      defineBar: defineBar, setQuery: setQuery,
      tick: tick, suggest: suggest,
      setFilter: setFilter, setSort: setSort,
      clearBar: clearBar, saveView: saveView,
      loadView: loadView, deleteView: deleteView,
      apply: apply, keyBar: keyBar, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: search filter sort bar surface descriptor/view.
      descriptor: function () {
        var v = view(), kids = [];
        v.bars.forEach(function (b) {
          kids.push({ kind: "label",
            label: (b.label || b.id) + ": \"" +
              b.query + "\" " + b.filterCount +
              " filters, sort " + (b.sortId || "-") +
              " " + b.direction });
          b.filters.slice(0, 12).forEach(
            function (f) {
              kids.push({ kind: "button",
                id: "filter:" + b.id + ":" + f.fieldId,
                label: f.label + ": " + f.value,
                icon: "star", ghost: true,
                disabled: b.disabled });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No search bars" });
        return { kind: "panel",
          id: "search-filter-sort-bar",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          bars: bars.map(function (bar) {
            return { id: bar.id, label: bar.label,
              fields: clone(bar.fields),
              sortOptions: clone(bar.sortOptions),
              terms: bar.terms.slice(),
              debounceMs: bar.debounceMs,
              query: bar.query,
              filters: clone(bar.filters),
              sortId: bar.sortId,
              direction: bar.direction,
              history: bar.history.slice(),
              savedViews: clone(bar.savedViews),
              disabled: bar.disabled };
          }),
          stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.bars))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createSearchFilterSortBar();
        snap.bars.forEach(function (b) {
          if (!isObj(b)) return;
          var res = fresh.defineBar({
            id: b.id, label: b.label,
            fields: b.fields,
            sortOptions: b.sortOptions,
            terms: b.terms,
            debounceMs: b.debounceMs,
            query: b.query, direction: b.direction,
            disabled: b.disabled });
          if (!res.ok) return;
          if (isObj(b.filters))
            Object.keys(b.filters).forEach(
              function (fieldId) {
                fresh.setFilter({ id: b.id,
                  fieldId: fieldId,
                  value: b.filters[fieldId] });
              });
          if (b.sortId)
            fresh.setSort({ id: b.id,
              sortId: b.sortId,
              direction: b.direction });
          // History/saved views replay through the
          // public doors where possible.
          (Array.isArray(b.history) ? b.history : [])
            .slice().reverse().forEach(function (q) {
              fresh.setQuery({ id: b.id, query: q,
                commit: true });
            });
          if (b.query)
            fresh.setQuery({ id: b.id,
              query: b.query, commit: true });
        });
        var fs = fresh.snapshot();
        // Saved views have no replay door that keeps
        // their stored state, so carry them from
        // the (validated-shape) snapshot directly.
        fs.bars.forEach(function (fb, i) {
          var src = snap.bars[i];
          if (isObj(src) &&
              Array.isArray(src.savedViews))
            fb.savedViews = src.savedViews
              .filter(function (v) {
                return isObj(v) &&
                  cleanText(v.name, 64);
              }).slice(0, MAX_VIEWS).map(
              function (v) {
                return { name: cleanText(v.name, 64),
                  query: cleanText(v.query, 128),
                  filters: isObj(v.filters)
                    ? clone(v.filters) : {},
                  sortId: v.sortId || null,
                  direction: v.direction === "desc"
                    ? "desc" : "asc" };
              });
        });
        bars = [];
        barById = Object.create(null);
        fs.bars.forEach(function (b) {
          defineBar({ id: b.id, label: b.label,
            fields: b.fields,
            sortOptions: b.sortOptions,
            terms: b.terms,
            debounceMs: b.debounceMs,
            query: b.query, direction: b.direction,
            disabled: b.disabled });
          var bar = barById[b.id];
          if (!bar) return;
          Object.keys(b.filters).forEach(
            function (fieldId) {
              setFilter({ id: b.id,
                fieldId: fieldId,
                value: b.filters[fieldId] });
            });
          if (b.sortId)
            setSort({ id: b.id, sortId: b.sortId,
              direction: b.direction });
          bar.history = b.history.slice(
            0, MAX_HISTORY);
          bar.savedViews = clone(b.savedViews);
          bar.query = b.query;
          bar.pendingQuery = null;
          bar.pendingDueMs = null;
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, bars: bars.length };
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
  return { createSearchFilterSortBar:
    createSearchFilterSortBar };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SearchFilterSortBar;
if (typeof globalThis !== "undefined")
  globalThis.SearchFilterSortBar =
    SearchFilterSortBar;
