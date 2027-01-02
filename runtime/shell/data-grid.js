// Data table / grid virtualization model
// (tok-ui 0.99.27): pure JS, ES5, require()s
// nothing. The host owns the data; this model
// owns the window maths. Two modes share one
// window contract: local rows (capped, sorted /
// filtered / selected here, stable and
// deterministic) and remote rows (a total count
// up to ten million, the model asks for the
// visible range with data-grid-fetch and the
// host feeds that range back). Row heights are
// fixed by default; measured heights for
// variable rows are cached under a cap and
// window lookup binary-searches prefix sums.
// Scroll, sort, filter, selection, cursor and
// column layout are model state; row data never
// snapshots. No clock or RNG reads: nowMs is
// passed in for intent timestamps only.
var DataGrid = (function () {
  var MAX_COLUMNS = 64;
  var MAX_LOCAL_ROWS = 10000;
  var MAX_TOTAL_ROWS = 10000000;
  var MAX_MEASURED = 2048;
  var MAX_CELL_TEXT = 512;
  var MAX_SELECTION = 10000;
  var COLUMN_TYPES = ["string", "number",
    "boolean"];
  var ALIGNS = ["left", "center", "right"];
  var FILTER_OPS = ["contains", "eq", "gte",
    "lte"];
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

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
    return Math.max(lo, Math.min(hi, v));
  }
  // text: returns display text for a value.
  function text(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap || 96);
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
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, base) {
    var out = { rowHeight: 28, overscan: 4,
      multiSelect: true, frozenColumns: 0 };
    if (base) Object.keys(out).forEach(function (k) {
      out[k] = base[k];
    });
    if (raw === undefined)
      return { settings: out, errors: [] };
    if (!isObj(raw) || hasSecret(raw, 0))
      return { settings: null,
        errors: ["bad-settings"] };
    var errors = [];
    Object.keys(raw).forEach(function (k) {
      var v = raw[k];
      if (k === "rowHeight") {
        if (num(v) !== null && v >= 8 && v <= 512)
          out[k] = Math.floor(v);
        else errors.push("out-of-range:" + k);
      } else if (k === "overscan") {
        if (num(v) !== null && v >= 0 && v <= 64 &&
            Math.floor(v) === v) out[k] = v;
        else errors.push("out-of-range:" + k);
      } else if (k === "multiSelect") {
        if (typeof v === "boolean") out[k] = v;
        else errors.push("bad-multiSelect");
      } else if (k === "frozenColumns") {
        if (num(v) !== null && v >= 0 &&
            v <= MAX_COLUMNS &&
            Math.floor(v) === v) out[k] = v;
        else errors.push("out-of-range:" + k);
      } else errors.push("unknown-setting:" + k);
    });
    return { settings: errors.length ? null : out,
      errors: errors };
  }

  // createDataGrid: creates the data grid model with validated state and
  // intents.
  function createDataGrid(opts) {
    opts = isObj(opts) ? opts : {};
    var checked = validateSettings(opts.settings,
      null);
    var settings = checked.settings ||
      validateSettings(undefined, null).settings;
    var columns = Object.create(null);
    var columnOrder = [];
    var rows = [];        // local mode row objects
    var rowIndex = Object.create(null); // id -> row
    var remoteTotal = null; // remote mode count
    var loadedRange = null; // {start, end} fed back
    var sort = null;      // {columnId, direction}
    var query = "";
    var filters = [];     // {columnId, op, value}
    var selection = Object.create(null);
    var selectionOrder = [];
    var cursor = 0;       // index into display rows
    var anchor = null;    // range-select anchor idx
    var scrollTop = 0;
    var viewportHeight = 0;
    var measured = Object.create(null); // idx -> h
    var measuredCount = 0;
    var stats = { windows: 0, fetches: 0, sorts: 0,
      selections: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // cloneColumn: returns the clone column.
    function cloneColumn(c) {
      return { id: c.id, title: c.title,
        width: c.width, minWidth: c.minWidth,
        maxWidth: c.maxWidth, sortable: c.sortable,
        searchable: c.searchable, align: c.align,
        columnType: c.columnType, hidden: c.hidden };
    }
    // normalizeColumn: normalizes the column.
    function normalizeColumn(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id)) return null;
      var width = raw.width === undefined ? 120
        : num(raw.width);
      var minWidth = raw.minWidth === undefined ? 32
        : num(raw.minWidth);
      var maxWidth = raw.maxWidth === undefined ? 1200
        : num(raw.maxWidth);
      if (width === null || minWidth === null ||
          maxWidth === null || minWidth < 8 ||
          maxWidth < minWidth || maxWidth > 4000)
        return null;
      var columnType = raw.columnType === undefined
        ? "string" : raw.columnType;
      var align = raw.align === undefined
        ? "left" : raw.align;
      if (COLUMN_TYPES.indexOf(columnType) < 0 ||
          ALIGNS.indexOf(align) < 0) return null;
      return { id: id,
        title: text(raw.title, 96) || id,
        width: clamp(Math.floor(width), minWidth,
          maxWidth),
        minWidth: Math.floor(minWidth),
        maxWidth: Math.floor(maxWidth),
        sortable: raw.sortable !== false,
        searchable: raw.searchable !== false,
        align: align, columnType: columnType,
        hidden: !!raw.hidden };
    }
    // addColumn: adds the column.
    function addColumn(raw) {
      var c = normalizeColumn(raw);
      if (!c) return { ok: false, error: "bad-column" };
      if (columns[c.id])
        return { ok: false, error: "duplicate-id",
          id: c.id };
      if (columnOrder.length >= MAX_COLUMNS)
        return { ok: false, error: "too-many-columns",
          cap: MAX_COLUMNS };
      columns[c.id] = c;
      columnOrder.push(c.id);
      return { ok: true, column: cloneColumn(c) };
    }
    // setSettings: applies validated settings.
    function setSettings(raw) {
      var v = validateSettings(raw, settings);
      if (!v.settings)
        return { ok: false, errors: v.errors };
      settings = v.settings;
      return { ok: true, settings: view().settings,
        intents: [] };
    }

    // cleanCell: returns the clean cell.
    function cleanCell(v) {
      if (v === null || v === undefined) return null;
      if (typeof v === "number")
        return isFinite(v) ? v : null;
      if (typeof v === "boolean") return v;
      if (typeof v === "string")
        return v.slice(0, MAX_CELL_TEXT);
      return null; // objects never enter the grid
    }
    // normalizeRow: normalizes the row.
    function normalizeRow(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 128);
      if (!id) return null;
      var cells = {};
      var src = isObj(raw.cells) ? raw.cells : raw;
      columnOrder.forEach(function (cid) {
        if (src[cid] !== undefined)
          cells[cid] = cleanCell(src[cid]);
      });
      return { id: id, cells: cells };
    }
    // setRows: sets the rows.
    function setRows(rawRows) {
      if (!Array.isArray(rawRows))
        return { ok: false, error: "bad-rows" };
      if (rawRows.length > MAX_LOCAL_ROWS)
        return { ok: false, error: "too-many-rows",
          cap: MAX_LOCAL_ROWS,
          count: rawRows.length };
      var next = [], index = Object.create(null),
        dropped = 0;
      rawRows.forEach(function (raw) {
        var r = normalizeRow(raw);
        if (!r || index[r.id]) { dropped++; return; }
        index[r.id] = r;
        next.push(r);
      });
      rows = next;
      rowIndex = index;
      remoteTotal = null;
      loadedRange = null;
      cursor = clamp(cursor, 0,
        Math.max(0, displayRows().length - 1));
      return { ok: true, rows: rows.length,
        dropped: dropped };
    }
    // Remote mode: host owns rows, model owns the
    // count and the window. Feeding a range back
    // is bookkeeping only; cells stay host-side.
    function setRemoteTotal(raw) {
      raw = isObj(raw) ? raw : {};
      var total = num(raw.total);
      if (total === null || total < 0 ||
          total > MAX_TOTAL_ROWS ||
          Math.floor(total) !== total)
        return { ok: false, error: "bad-total",
          cap: MAX_TOTAL_ROWS };
      remoteTotal = total;
      rows = [];
      rowIndex = Object.create(null);
      loadedRange = null;
      return { ok: true, total: total };
    }
    // reportLoadedRange: reports the loaded range.
    function reportLoadedRange(raw) {
      raw = isObj(raw) ? raw : {};
      var start = num(raw.start), end = num(raw.end);
      if (start === null || end === null ||
          start < 0 || end < start)
        return { ok: false, error: "bad-range" };
      loadedRange = { start: Math.floor(start),
        end: Math.floor(end) };
      return { ok: true, loadedRange: loadedRange };
    }

    // cellText: returns the cell text.
    function cellText(row, cid) {
      var v = row.cells[cid];
      return v === null || v === undefined
        ? "" : String(v);
    }
    // rowMatches: returns the row matches.
    function rowMatches(row) {
      if (query) {
        var hit = false;
        columnOrder.forEach(function (cid) {
          if (columns[cid].searchable &&
              cellText(row, cid).toLowerCase()
                .indexOf(query) >= 0) hit = true;
        });
        if (!hit) return false;
      }
      for (var i = 0; i < filters.length; i++) {
        var f = filters[i];
        var v = row.cells[f.columnId];
        if (f.op === "contains") {
          if (cellText(row, f.columnId).toLowerCase()
              .indexOf(String(f.value).toLowerCase())
              < 0) return false;
        } else if (f.op === "eq") {
          if (v !== f.value) return false;
        } else if (f.op === "gte") {
          if (typeof v !== "number" || v < f.value)
            return false;
        } else if (f.op === "lte") {
          if (typeof v !== "number" || v > f.value)
            return false;
        }
      }
      return true;
    }
    // compareCells: compares the cells.
    function compareCells(a, b, columnType) {
      // Nulls last in both directions (the caller
      // flips only non-null comparisons).
      var av = a, bv = b;
      if (av === null || av === undefined)
        return (bv === null || bv === undefined)
          ? 0 : 1;
      if (bv === null || bv === undefined) return -1;
      if (columnType === "number")
        return Number(av) - Number(bv);
      if (columnType === "boolean")
        return (av ? 1 : 0) - (bv ? 1 : 0);
      var as = String(av).toLowerCase();
      var bs = String(bv).toLowerCase();
      return as < bs ? -1 : as > bs ? 1 : 0;
    }
    // Display rows: filtered, then stable-sorted
    // (insertion index breaks ties, so equal keys
    // never shuffle between calls).
    function displayRows() {
      var out = [];
      rows.forEach(function (row, i) {
        if (rowMatches(row))
          out.push({ row: row, index: i });
      });
      if (sort) {
        var cid = sort.columnId;
        var dir = sort.direction === "desc" ? -1 : 1;
        var type = columns[cid].columnType;
        out.sort(function (a, b) {
          var av = a.row.cells[cid];
          var bv = b.row.cells[cid];
          var c = compareCells(av, bv, type);
          var aNull = av === null || av === undefined;
          var bNull = bv === null || bv === undefined;
          if (c !== 0 && !aNull && !bNull) c *= dir;
          return c !== 0 ? c : a.index - b.index;
        });
      }
      return out.map(function (e) { return e.row; });
    }
    // displayCount: counts the display.
    function displayCount() {
      return remoteTotal !== null ? remoteTotal
        : displayRows().length;
    }
    // setSort: sets the sort.
    function setSort(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      if (raw.columnId === null) {
        sort = null;
      } else {
        var c = columns[raw.columnId];
        if (!c || !c.sortable)
          return { ok: false, error: "bad-sort",
            intents: [] };
        var direction = raw.direction;
        if (direction === undefined) {
          // Toggle cycle: asc -> desc -> none.
          if (!sort || sort.columnId !== c.id)
            direction = "asc";
          else if (sort.direction === "asc")
            direction = "desc";
          else direction = null;
        }
        if (direction === null) sort = null;
        else if (direction === "asc" ||
            direction === "desc")
          sort = { columnId: c.id,
            direction: direction };
        else return { ok: false, error: "bad-sort",
          intents: [] };
      }
      stats.sorts++;
      cursor = 0;
      scrollTop = 0;
      var intents = [{ type: "data-grid-sort",
        sort: sort ? { columnId: sort.columnId,
          direction: sort.direction } : null,
        atMs: nowMs }];
      if (remoteTotal !== null)
        intents.push(fetchIntent(nowMs));
      return { ok: true, sort: view().sort,
        intents: intents };
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var nextQuery = raw.query === undefined
        ? query : text(raw.query, 256).toLowerCase();
      var nextFilters = filters;
      if (raw.filters !== undefined) {
        if (!Array.isArray(raw.filters) ||
            raw.filters.length > MAX_COLUMNS)
          return { ok: false, error: "bad-filter",
            intents: [] };
        nextFilters = [];
        for (var i = 0; i < raw.filters.length; i++) {
          var f = raw.filters[i];
          if (!isObj(f) || !columns[f.columnId] ||
              FILTER_OPS.indexOf(f.op) < 0 ||
              cleanCell(f.value) === null)
            return { ok: false, error: "bad-filter",
              intents: [] };
          nextFilters.push({ columnId: f.columnId,
            op: f.op, value: cleanCell(f.value) });
        }
      }
      query = nextQuery;
      filters = nextFilters;
      cursor = 0;
      scrollTop = 0;
      var intents = [];
      if (remoteTotal !== null)
        intents.push(fetchIntent(nowMs));
      return { ok: true, query: query,
        filters: filters.slice(), intents: intents };
    }

    // rowHeightAt: returns the row height at.
    function rowHeightAt(index) {
      var h = measured[index];
      return h === undefined ? settings.rowHeight : h;
    }
    // totalHeight: returns the total height.
    function totalHeight(count) {
      if (!measuredCount)
        return count * settings.rowHeight;
      var total = count * settings.rowHeight;
      Object.keys(measured).forEach(function (k) {
        if (Number(k) < count)
          total += measured[k] - settings.rowHeight;
      });
      return total;
    }
    // offsetOf: returns the offset of.
    function offsetOf(index) {
      if (!measuredCount)
        return index * settings.rowHeight;
      var offset = index * settings.rowHeight;
      Object.keys(measured).forEach(function (k) {
        if (Number(k) < index)
          offset += measured[k] - settings.rowHeight;
      });
      return offset;
    }
    // First row whose bottom edge is below y.
    // Fixed heights divide; measured heights walk
    // the (capped) measured set around the guess.
    function indexAtOffset(y, count) {
      if (count <= 0) return 0;
      var guess = clamp(Math.floor(y /
        settings.rowHeight), 0, count - 1);
      if (!measuredCount) return guess;
      var i = guess;
      while (i > 0 && offsetOf(i) > y) i--;
      while (i < count - 1 &&
          offsetOf(i) + rowHeightAt(i) <= y) i++;
      return i;
    }
    // computeWindow: computes the window.
    function computeWindow() {
      var count = displayCount();
      var height = totalHeight(count);
      var top = clamp(scrollTop, 0,
        Math.max(0, height - viewportHeight));
      var first = indexAtOffset(top, count);
      var last = viewportHeight > 0
        ? indexAtOffset(top + viewportHeight - 1,
            count)
        : first;
      var start = Math.max(0, first -
        settings.overscan);
      var end = Math.min(count, last + 1 +
        settings.overscan);
      if (count === 0) { start = 0; end = 0; }
      return { start: start, end: end, count: count,
        offsetY: offsetOf(start),
        totalHeight: height,
        spacerBottom: height - offsetOf(end),
        firstVisible: count ? first : null,
        lastVisible: count ? last : null };
    }
    // fetchIntent: fetches the intent.
    function fetchIntent(nowMs) {
      var w = computeWindow();
      stats.fetches++;
      return { type: "data-grid-fetch",
        start: w.start, end: w.end, total: w.count,
        sort: sort ? { columnId: sort.columnId,
          direction: sort.direction } : null,
        query: query, filters: filters.slice(),
        atMs: nowMs };
    }
    // windowIntent: returns the window intent.
    function windowIntent(nowMs) {
      var w = computeWindow();
      stats.windows++;
      var ids = null;
      if (remoteTotal === null) {
        var display = displayRows();
        ids = display.slice(w.start, w.end)
          .map(function (r) { return r.id; });
      }
      return { type: "data-grid-window",
        start: w.start, end: w.end, count: w.count,
        offsetY: w.offsetY,
        totalHeight: w.totalHeight,
        spacerBottom: w.spacerBottom,
        rowIds: ids, atMs: nowMs };
    }
    // setScroll: sets the scroll.
    function setScroll(raw) {
      raw = isObj(raw) ? raw : {};
      var top = num(raw.scrollTop);
      var height = num(raw.viewportHeight);
      var nowMs = num(raw.nowMs);
      if (top === null || top < 0 ||
          (height !== null && height < 0))
        return { ok: false, error: "bad-scroll",
          intents: [] };
      scrollTop = top;
      if (height !== null) viewportHeight = height;
      var w = computeWindow();
      scrollTop = clamp(scrollTop, 0,
        Math.max(0, w.totalHeight - viewportHeight));
      var intents = [windowIntent(nowMs)];
      // Remote: fetch when the window leaves the
      // range the host last fed back.
      if (remoteTotal !== null &&
          (!loadedRange || w.start < loadedRange.start ||
            w.end > loadedRange.end))
        intents.push(fetchIntent(nowMs));
      return { ok: true, window: computeWindow(),
        intents: intents };
    }
    // scrollToIndex: scrolls the to index.
    function scrollToIndex(raw) {
      raw = isObj(raw) ? raw : {};
      var index = num(raw.index);
      var nowMs = num(raw.nowMs);
      if (index === null)
        return { ok: false, error: "bad-index",
          intents: [] };
      var count = displayCount();
      var i = clamp(Math.floor(index), 0,
        Math.max(0, count - 1));
      cursor = i;
      return setScroll({ scrollTop: offsetOf(i),
        viewportHeight: viewportHeight,
        nowMs: nowMs });
    }
    // setMeasuredHeight: sets the measured height.
    function setMeasuredHeight(raw) {
      raw = isObj(raw) ? raw : {};
      var index = num(raw.index);
      var height = num(raw.height);
      if (index === null || index < 0 ||
          height === null || height < 8 ||
          height > 4096)
        return { ok: false, error: "bad-height" };
      var key = Math.floor(index);
      if (measured[key] === undefined) {
        if (measuredCount >= MAX_MEASURED)
          return { ok: false,
            error: "too-many-measured",
            cap: MAX_MEASURED };
        measuredCount++;
      }
      measured[key] = Math.floor(height);
      return { ok: true, index: key,
        height: measured[key] };
    }

    // selectionIntent: returns the selection intent.
    function selectionIntent(nowMs) {
      stats.selections++;
      return { type: "data-grid-selection",
        selected: selectionOrder.slice(),
        cursor: cursor, atMs: nowMs };
    }
    // setSelection: sets the selection.
    function setSelection(ids, nowMs) {
      selection = Object.create(null);
      selectionOrder = [];
      ids.slice(0, MAX_SELECTION)
        .forEach(function (id) {
          if (typeof id === "string" && id &&
              !selection[id]) {
            selection[id] = true;
            selectionOrder.push(id);
          }
        });
      return { ok: true,
        selected: selectionOrder.slice(),
        intents: [selectionIntent(nowMs)] };
    }
    // select: selects an entry by id.
    function select(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var display = remoteTotal === null
        ? displayRows() : null;
      if (raw.all) {
        if (!display)
          return { ok: false,
            error: "remote-select-all",
            intents: [] };
        return setSelection(display.map(
          function (r) { return r.id; }), nowMs);
      }
      if (raw.clear) return setSelection([], nowMs);
      var index = num(raw.index);
      var id = text(raw.id, 128);
      if (display && index !== null) {
        var i = clamp(Math.floor(index), 0,
          Math.max(0, display.length - 1));
        if (!display.length)
          return { ok: false, error: "empty",
            intents: [] };
        cursor = i;
        id = display[i].id;
        if (raw.range && anchor !== null &&
            settings.multiSelect) {
          var lo = Math.min(anchor, i);
          var hi = Math.max(anchor, i);
          return setSelection(display.slice(lo,
            hi + 1).map(function (r) {
              return r.id;
            }), nowMs);
        }
        anchor = i;
      }
      if (!id)
        return { ok: false, error: "bad-select",
          intents: [] };
      if (raw.toggle && selection[id]) {
        return setSelection(selectionOrder.filter(
          function (s) { return s !== id; }), nowMs);
      }
      if (settings.multiSelect && raw.extend &&
          !selection[id])
        return setSelection(
          selectionOrder.concat([id]), nowMs);
      return setSelection([id], nowMs);
    }
    // moveCursor: moves the cursor by a delta, clamped to the list.
    function moveCursor(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var count = displayCount();
      if (!count)
        return { ok: false, error: "empty",
          intents: [] };
      var page = Math.max(1, Math.floor(
        viewportHeight / settings.rowHeight));
      var next = cursor;
      if (raw.key === "down") next = cursor + 1;
      else if (raw.key === "up") next = cursor - 1;
      else if (raw.key === "page-down")
        next = cursor + page;
      else if (raw.key === "page-up")
        next = cursor - page;
      else if (raw.key === "home") next = 0;
      else if (raw.key === "end") next = count - 1;
      else return { ok: false, error: "bad-key",
        intents: [] };
      cursor = clamp(next, 0, count - 1);
      var intents = [];
      // Keep the cursor inside the window.
      var top = offsetOf(cursor);
      if (top < scrollTop)
        intents = setScroll({ scrollTop: top,
          nowMs: nowMs }).intents;
      else if (viewportHeight > 0 &&
          top + rowHeightAt(cursor) >
            scrollTop + viewportHeight)
        intents = setScroll({ scrollTop: top +
          rowHeightAt(cursor) - viewportHeight,
          nowMs: nowMs }).intents;
      if (raw.select) {
        var display = remoteTotal === null
          ? displayRows() : null;
        if (display && display[cursor]) {
          var sel = select({ index: cursor,
            range: !!raw.range, nowMs: nowMs });
          intents = intents.concat(sel.intents);
        }
      }
      return { ok: true, cursor: cursor,
        intents: intents };
    }
    // activate: activates.
    // UI: data grid element events.
    function activate(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var display = remoteTotal === null
        ? displayRows() : null;
      var index = num(raw.index);
      var i = index === null ? cursor
        : Math.floor(index);
      var id = text(raw.id, 128);
      if (display) {
        if (i < 0 || i >= display.length)
          return { ok: false, error: "bad-index",
            intents: [] };
        id = display[i].id;
        cursor = i;
      }
      if (!id && remoteTotal !== null)
        return { ok: false, error: "bad-activate",
          intents: [] };
      return { ok: true, id: id, index: i,
        intents: [{ type: "data-grid-activate",
          id: id, index: i, atMs: nowMs }] };
    }
    // setColumn: sets the column.
    function setColumn(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var c = columns[raw.id];
      if (!c) return { ok: false,
        error: "unknown-column", intents: [] };
      if (raw.width !== undefined) {
        var w = num(raw.width);
        if (w === null)
          return { ok: false, error: "bad-width",
            intents: [] };
        c.width = clamp(Math.floor(w), c.minWidth,
          c.maxWidth);
      }
      if (raw.hidden !== undefined)
        c.hidden = !!raw.hidden;
      if (raw.moveTo !== undefined) {
        var to = num(raw.moveTo);
        if (to === null)
          return { ok: false, error: "bad-move",
            intents: [] };
        var from = columnOrder.indexOf(c.id);
        columnOrder.splice(from, 1);
        columnOrder.splice(clamp(Math.floor(to), 0,
          columnOrder.length), 0, c.id);
      }
      return { ok: true, column: cloneColumn(c),
        intents: [{ type: "data-grid-columns",
          columns: columnOrder.map(function (id) {
            return cloneColumn(columns[id]);
          }),
          frozenColumns: settings.frozenColumns,
          atMs: nowMs }] };
    }

    // view: builds the read-only view of the current state.
    // UI: data grid surface descriptor/view.
    function view() {
      var s = {};
      Object.keys(settings).forEach(function (k) {
        s[k] = settings[k];
      });
      return { settings: s,
        columns: columnOrder.map(function (id) {
          return cloneColumn(columns[id]);
        }),
        mode: remoteTotal !== null ? "remote"
          : "local",
        count: displayCount(),
        sort: sort ? { columnId: sort.columnId,
          direction: sort.direction } : null,
        query: query, filters: filters.slice(),
        selected: selectionOrder.slice(),
        cursor: cursor, scrollTop: scrollTop,
        viewportHeight: viewportHeight,
        window: computeWindow(),
        stats: { windows: stats.windows,
          fetches: stats.fetches, sorts: stats.sorts,
          selections: stats.selections } };
    }

    return {
      addColumn: addColumn,
      setSettings: setSettings,
      setRows: setRows,
      setRemoteTotal: setRemoteTotal,
      reportLoadedRange: reportLoadedRange,
      setSort: setSort,
      setFilter: setFilter,
      setScroll: setScroll,
      scrollToIndex: scrollToIndex,
      setMeasuredHeight: setMeasuredHeight,
      select: select,
      moveCursor: moveCursor,
      activate: activate,
      setColumn: setColumn,
      // displayRows: returns the display rows.
      displayRows: function () {
        return displayRows().map(function (r) {
          var cells = {};
          Object.keys(r.cells).forEach(function (k) {
            cells[k] = r.cells[k];
          });
          return { id: r.id, cells: cells };
        });
      },
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: data grid surface descriptor/view.
      descriptor: function () {
        var w = computeWindow();
        var kids = [{ kind: "label",
          label: "Grid " + w.count + " rows, showing " +
            w.start + "-" + w.end,
          dim: !w.count }];
        columnOrder.slice(0, 8).forEach(function (id) {
          var c = columns[id];
          kids.push({ kind: "label",
            label: c.title + " " + c.width + "px" +
              (sort && sort.columnId === id
                ? " (" + sort.direction + ")" : ""),
            dim: c.hidden });
        });
        return { kind: "panel", id: "data-grid",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var heights = {};
        Object.keys(measured).forEach(function (k) {
          heights[k] = measured[k];
        });
        return { version: 1,
          settings: view().settings,
          columns: view().columns,
          sort: view().sort, query: query,
          filters: filters.slice(),
          selected: selectionOrder.slice(),
          cursor: cursor, scrollTop: scrollTop,
          viewportHeight: viewportHeight,
          measured: heights, stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var v = validateSettings(snap.settings, null);
        if (!v.settings)
          return { ok: false, errors: v.errors };
        settings = v.settings;
        columns = Object.create(null);
        columnOrder = [];
        var dropped = 0;
        (Array.isArray(snap.columns)
          ? snap.columns : [])
          .slice(0, MAX_COLUMNS)
          .forEach(function (raw) {
            if (!addColumn(raw).ok) dropped++;
          });
        sort = null;
        if (isObj(snap.sort) &&
            columns[snap.sort.columnId] &&
            (snap.sort.direction === "asc" ||
              snap.sort.direction === "desc"))
          sort = { columnId: snap.sort.columnId,
            direction: snap.sort.direction };
        query = text(snap.query, 256).toLowerCase();
        filters = [];
        (Array.isArray(snap.filters)
          ? snap.filters : [])
          .slice(0, MAX_COLUMNS)
          .forEach(function (f) {
            if (isObj(f) && columns[f.columnId] &&
                FILTER_OPS.indexOf(f.op) >= 0 &&
                cleanCell(f.value) !== null)
              filters.push({ columnId: f.columnId,
                op: f.op, value: cleanCell(f.value) });
            else dropped++;
          });
        selection = Object.create(null);
        selectionOrder = [];
        (Array.isArray(snap.selected)
          ? snap.selected : [])
          .slice(0, MAX_SELECTION)
          .forEach(function (id) {
            if (typeof id === "string" && id &&
                !selection[id]) {
              selection[id] = true;
              selectionOrder.push(id);
            }
          });
        var cur = num(snap.cursor);
        cursor = cur === null || cur < 0 ? 0
          : Math.floor(cur);
        var top = num(snap.scrollTop);
        scrollTop = top === null || top < 0 ? 0 : top;
        var vh = num(snap.viewportHeight);
        viewportHeight = vh === null || vh < 0
          ? 0 : vh;
        measured = Object.create(null);
        measuredCount = 0;
        if (isObj(snap.measured))
          Object.keys(snap.measured)
            .slice(0, MAX_MEASURED)
            .forEach(function (k) {
              var h = num(snap.measured[k]);
              if (/^\d+$/.test(k) && h !== null &&
                  h >= 8 && h <= 4096) {
                measured[k] = Math.floor(h);
                measuredCount++;
              }
            });
        // Row data never restores: the host feeds
        // rows (or a remote total) back in.
        rows = [];
        rowIndex = Object.create(null);
        remoteTotal = null;
        loadedRange = null;
        anchor = null;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dropped: dropped,
          columns: columnOrder.length,
          needsRows: true };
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

  return { createDataGrid: createDataGrid,
    MAX_COLUMNS: MAX_COLUMNS,
    MAX_LOCAL_ROWS: MAX_LOCAL_ROWS,
    MAX_TOTAL_ROWS: MAX_TOTAL_ROWS,
    MAX_MEASURED: MAX_MEASURED };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DataGrid;
if (typeof globalThis !== "undefined")
  globalThis.DataGrid = DataGrid;
