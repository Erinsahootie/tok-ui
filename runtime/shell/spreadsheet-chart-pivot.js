// Spreadsheet chart + pivot model (tok-ui
// 0.99.57): pure JS, ES5, require()s nothing.
// Sits beside spreadsheet-model (cells/formulas)
// and chart-graph (paint): this is the analysis
// layer -- capped source rows, a pivot definition
// (row/column fields, one value field with an
// aggregation, filters, sort, top-N, totals and
// percent-of), deterministic result grids,
// drill-down to the source rows behind a cell, a
// chart spec derived from the grid for the host
// to paint, and CSV/TSV export text. Definitions
// and source rows snapshot; drill/selection do
// not. No clock or randomness: caller nowMs only.
var SpreadsheetChartPivot = (function () {
  var MAX_PIVOTS = 8, MAX_ROWS = 2000;
  var MAX_FIELDS = 32, MAX_KEYS = 256;
  var MAX_FILTERS = 16, MAX_DRILL = 200;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var AGGS = { sum: 1, count: 1, avg: 1, min: 1,
    max: 1 };
  var OPS = { eq: 1, neq: 1, gt: 1, gte: 1, lt: 1,
    lte: 1, "in": 1, contains: 1, blank: 1,
    notblank: 1 };
  var CHARTS = { bar: 1, column: 1, line: 1,
    area: 1, pie: 1 };
  var PERCENT = { none: 1, total: 1, row: 1,
    col: 1 };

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
  // round4: rounds a number to four decimal places.
  function round4(v) {
    return Math.round(v * 10000) / 10000;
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
  // Cell values are primitives only; anything else
  // reads as blank rather than being stringified
  // into a surprise key.
  function cellValue(v) {
    if (typeof v === "number" && isFinite(v))
      return v;
    if (typeof v === "boolean") return v;
    if (typeof v === "string")
      return cleanText(v, 128) || null;
    return null;
  }
  // keyOf: returns the key of.
  function keyOf(v) {
    if (v === null || v === undefined) return "(blank)";
    return String(v);
  }
  // Deterministic key order: numbers numerically
  // first, then strings by code point, blank last.
  function compareKeys(a, b) {
    if (a === "(blank)") return b === a ? 0 : 1;
    if (b === "(blank)") return -1;
    var na = Number(a), nb = Number(b);
    var aNum = a !== "" && isFinite(na);
    var bNum = b !== "" && isFinite(nb);
    if (aNum && bNum) return na - nb;
    if (aNum !== bNum) return aNum ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  // createSpreadsheetChartPivot: creates the spreadsheet chart pivot
  // model with validated state and intents.
  function createSpreadsheetChartPivot(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var pivots = [];
    var byId = Object.create(null);
    var stats = { defines: 0, computes: 0,
      drills: 0, charts: 0, exports: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "pivot-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // fieldList: returns the field list.
    function fieldList(raw, fields) {
      if (!Array.isArray(raw)) return null;
      var out = [], seen = Object.create(null);
      for (var i = 0; i < raw.length; i++) {
        if (!FIELD_RE.test(raw[i] || "") ||
            !fields[raw[i]] || seen[raw[i]])
          return null;
        seen[raw[i]] = 1;
        out.push(raw[i]);
      }
      return out.length <= 4 ? out : null;
    }
    // cleanFilter: filters the clean.
    function cleanFilter(raw, fields) {
      raw = isObj(raw) ? raw : {};
      if (!FIELD_RE.test(raw.field || "") ||
          !fields[raw.field] || !OPS[raw.op])
        return null;
      var value = raw.value;
      if (raw.op === "in") {
        if (!Array.isArray(value) || !value.length ||
            value.length > 64) return null;
        value = value.map(cellValue);
        if (value.indexOf(null) >= 0 &&
            raw.allowBlank !== true) return null;
      } else if (raw.op !== "blank" &&
          raw.op !== "notblank") {
        value = cellValue(value);
        if (value === null) return null;
      } else value = null;
      return { field: raw.field, op: raw.op,
        value: value };
    }
    // definePivot: returns the define pivot.
    function definePivot(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) ||
          !Array.isArray(raw.rows) ||
          raw.rows.length > MAX_ROWS)
        return invalid("bad-pivot", raw.id, raw.nowMs);
      if (!byId[raw.id] && pivots.length >= MAX_PIVOTS)
        return invalid("pivots-full", raw.id,
          raw.nowMs);
      // Fields come from the union of row keys,
      // capped; a field past the cap is refused by
      // name, never silently dropped.
      var fields = Object.create(null);
      var fieldOrder = [];
      var rows = [];
      for (var i = 0; i < raw.rows.length; i++) {
        var src = raw.rows[i];
        if (!isObj(src))
          return invalid("bad-row", raw.id, raw.nowMs);
        var row = {};
        var keys = Object.keys(src);
        for (var j = 0; j < keys.length; j++) {
          var k = keys[j];
          if (!FIELD_RE.test(k))
            return invalid("bad-field", k, raw.nowMs);
          if (!fields[k]) {
            if (fieldOrder.length >= MAX_FIELDS)
              return invalid("fields-full", k,
                raw.nowMs);
            fields[k] = 1;
            fieldOrder.push(k);
          }
          row[k] = cellValue(src[k]);
        }
        rows.push(row);
      }
      var rowFields = fieldList(
        raw.rowFields || [], fields);
      var colFields = fieldList(
        raw.colFields || [], fields);
      if (!rowFields || !colFields ||
          (!rowFields.length && !colFields.length))
        return invalid("bad-fields", raw.id, raw.nowMs);
      var overlap = rowFields.filter(function (f) {
        return colFields.indexOf(f) >= 0;
      });
      if (overlap.length)
        return invalid("field-overlap", overlap[0],
          raw.nowMs);
      var agg = AGGS[raw.agg] ? raw.agg : "sum";
      var valueField = raw.valueField || null;
      if (agg !== "count" &&
          (!FIELD_RE.test(valueField || "") ||
           !fields[valueField]))
        return invalid("bad-value-field", valueField,
          raw.nowMs);
      var filters = [];
      var rawFilters = Array.isArray(raw.filters)
        ? raw.filters : [];
      if (rawFilters.length > MAX_FILTERS)
        return invalid("bad-filter", raw.id, raw.nowMs);
      for (var f = 0; f < rawFilters.length; f++) {
        var cf = cleanFilter(rawFilters[f], fields);
        if (!cf)
          return invalid("bad-filter",
            isObj(rawFilters[f])
              ? rawFilters[f].field : null, raw.nowMs);
        filters.push(cf);
      }
      var p = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        rows: rows, fields: fieldOrder,
        rowFields: rowFields, colFields: colFields,
        valueField: valueField, agg: agg,
        filters: filters,
        sortBy: raw.sortBy === "value" ? "value"
          : "key",
        sortDir: raw.sortDir === "desc" ? "desc"
          : "asc",
        topN: clamp(Math.floor(num(raw.topN) || 0),
          0, MAX_KEYS),
        showTotals: raw.showTotals !== false,
        percentOf: PERCENT[raw.percentOf]
          ? raw.percentOf : "none",
        chartKind: CHARTS[raw.chartKind]
          ? raw.chartKind : "column",
        stacked: raw.stacked === true,
        drill: null, selected: null };
      if (byId[p.id]) {
        for (var m = 0; m < pivots.length; m++)
          if (pivots[m].id === p.id) pivots[m] = p;
      } else pivots.push(p);
      byId[p.id] = p;
      stats.defines++;
      return { ok: true, pivotId: p.id,
        rows: rows.length, fields: fieldOrder.slice(),
        intents: [{ type: "pivot-configure",
          pivotId: p.id, action: "define",
          rowFields: rowFields.slice(),
          colFields: colFields.slice(),
          valueField: valueField, agg: agg,
          filters: filters.length,
          atMs: num(raw.nowMs) }] };
    }
    // pivotOf: returns the pivot of.
    function pivotOf(raw) {
      return byId[isObj(raw) ? raw.pivotId : null];
    }
    // passes: returns the passes.
    function passes(p, row) {
      for (var i = 0; i < p.filters.length; i++) {
        var f = p.filters[i];
        var v = row[f.field];
        if (v === undefined) v = null;
        if (f.op === "blank") {
          if (v !== null) return false;
        } else if (f.op === "notblank") {
          if (v === null) return false;
        } else if (f.op === "eq") {
          if (keyOf(v) !== keyOf(f.value)) return false;
        } else if (f.op === "neq") {
          if (keyOf(v) === keyOf(f.value)) return false;
        } else if (f.op === "in") {
          var hit = false;
          f.value.forEach(function (cand) {
            if (keyOf(v) === keyOf(cand)) hit = true;
          });
          if (!hit) return false;
        } else if (f.op === "contains") {
          if (String(v === null ? "" : v)
              .toLowerCase().indexOf(
                String(f.value).toLowerCase()) < 0)
            return false;
        } else {
          var a = num(v), b = num(f.value);
          if (a === null || b === null) return false;
          if (f.op === "gt" && !(a > b)) return false;
          if (f.op === "gte" && !(a >= b)) return false;
          if (f.op === "lt" && !(a < b)) return false;
          if (f.op === "lte" && !(a <= b)) return false;
        }
      }
      return true;
    }
    // tupleKey: returns the tuple key.
    function tupleKey(p, row, fields) {
      return fields.map(function (f) {
        return keyOf(row[f] === undefined
          ? null : row[f]);
      }).join("\u0001");
    }
    // newBucket: returns the new bucket.
    function newBucket() {
      return { sum: 0, count: 0, n: 0, min: null,
        max: null, rowIds: [] };
    }
    // addTo: adds the to.
    function addTo(bucket, p, row, index) {
      bucket.count++;
      if (bucket.rowIds.length < MAX_DRILL)
        bucket.rowIds.push(index);
      var v = p.valueField ? num(row[p.valueField])
        : null;
      if (v !== null) {
        bucket.sum += v;
        bucket.n++;
        if (bucket.min === null || v < bucket.min)
          bucket.min = v;
        if (bucket.max === null || v > bucket.max)
          bucket.max = v;
      }
    }
    // bucketValue: returns the bucket value.
    function bucketValue(p, bucket) {
      if (!bucket) return null;
      if (p.agg === "count") return bucket.count;
      if (!bucket.n) return null;
      if (p.agg === "sum") return round4(bucket.sum);
      if (p.agg === "avg")
        return round4(bucket.sum / bucket.n);
      if (p.agg === "min") return bucket.min;
      return bucket.max;
    }
    // The whole computation, pure over the stored
    // definition: same rows in, same grid out.
    function computeGrid(p) {
      var cells = Object.create(null);
      var rowKeys = Object.create(null);
      var colKeys = Object.create(null);
      var grand = newBucket();
      var matched = 0;
      p.rows.forEach(function (row, index) {
        if (!passes(p, row)) return;
        matched++;
        var rk = p.rowFields.length
          ? tupleKey(p, row, p.rowFields) : "(all)";
        var ck = p.colFields.length
          ? tupleKey(p, row, p.colFields) : "(all)";
        rowKeys[rk] = 1;
        colKeys[ck] = 1;
        var id = rk + "\u0002" + ck;
        if (!cells[id]) cells[id] = newBucket();
        addTo(cells[id], p, row, index);
        addTo(grand, p, row, index);
      });
      var rowList = Object.keys(rowKeys);
      var colList = Object.keys(colKeys);
      if (rowList.length > MAX_KEYS ||
          colList.length > MAX_KEYS)
        return { error: "keys-full",
          rowKeys: rowList.length,
          colKeys: colList.length };
      // sortKeys: sorts the keys.
      function sortKeys(list, isRow) {
        var totals = Object.create(null);
        list.forEach(function (k) {
          var b = newBucket();
          Object.keys(cells).forEach(function (id) {
            var parts = id.split("\u0002");
            if ((isRow ? parts[0] : parts[1]) !== k)
              return;
            var cell = cells[id];
            b.count += cell.count;
            b.sum += cell.sum;
            b.n += cell.n;
          });
          totals[k] = bucketValue(p, b);
        });
        list.sort(function (a, b) {
          var cmp;
          if (p.sortBy === "value") {
            var va = totals[a] === null ? -Infinity
              : totals[a];
            var vb = totals[b] === null ? -Infinity
              : totals[b];
            cmp = va - vb;
            if (!cmp) cmp = compareKeys(
              a.split("\u0001")[0],
              b.split("\u0001")[0]);
          } else {
            var pa = a.split("\u0001");
            var pb = b.split("\u0001");
            cmp = 0;
            for (var i = 0; i < pa.length && !cmp; i++)
              cmp = compareKeys(pa[i], pb[i]);
          }
          return p.sortDir === "desc" ? -cmp : cmp;
        });
        return totals;
      }
      var rowTotals = sortKeys(rowList, true);
      var colTotals = sortKeys(colList, false);
      var truncated = 0;
      if (p.topN && rowList.length > p.topN) {
        truncated = rowList.length - p.topN;
        rowList = rowList.slice(0, p.topN);
      }
      var grandValue = bucketValue(p, grand);
      // present: returns the present.
      function present(value, rk, ck) {
        if (value === null || p.percentOf === "none")
          return value;
        var base = p.percentOf === "total"
          ? grandValue
          : p.percentOf === "row" ? rowTotals[rk]
          : colTotals[ck];
        if (!base) return null;
        return round4(value / base * 100);
      }
      var grid = rowList.map(function (rk) {
        return { key: rk.split("\u0001"),
          cells: colList.map(function (ck) {
            return present(bucketValue(p,
              cells[rk + "\u0002" + ck]), rk, ck);
          }),
          total: p.showTotals
            ? present(rowTotals[rk], rk, null) : null };
      });
      return { matched: matched, grid: grid,
        rowKeys: rowList.map(function (k) {
          return k.split("\u0001");
        }),
        colKeys: colList.map(function (k) {
          return k.split("\u0001");
        }),
        colTotals: p.showTotals ? colList.map(
          function (ck) {
            return present(colTotals[ck], null, ck);
          }) : [],
        grandTotal: p.showTotals
          ? present(grandValue, null, null) : null,
        truncated: truncated, cells: cells,
        rowList: rowList, colList: colList };
    }
    // compute: computes.
    function compute(raw) {
      raw = isObj(raw) ? raw : {};
      var p = pivotOf(raw);
      if (!p) return invalid("bad-pivot", raw.pivotId,
        raw.nowMs);
      var g = computeGrid(p);
      if (g.error)
        return invalid(g.error, p.id, raw.nowMs);
      stats.computes++;
      return { ok: true, pivotId: p.id,
        matched: g.matched, rowKeys: g.rowKeys,
        colKeys: g.colKeys, grid: g.grid,
        colTotals: g.colTotals,
        grandTotal: g.grandTotal,
        truncated: g.truncated,
        percentOf: p.percentOf,
        intents: [{ type: "pivot-result",
          pivotId: p.id, matched: g.matched,
          rowCount: g.rowKeys.length,
          colCount: g.colKeys.length,
          grandTotal: g.grandTotal, agg: p.agg,
          atMs: num(raw.nowMs) }] };
    }
    // drill: returns the drill.
    function drill(raw) {
      raw = isObj(raw) ? raw : {};
      var p = pivotOf(raw);
      if (!p || !Array.isArray(raw.rowKey) ||
          !Array.isArray(raw.colKey))
        return invalid("bad-drill", raw.pivotId,
          raw.nowMs);
      var g = computeGrid(p);
      if (g.error)
        return invalid(g.error, p.id, raw.nowMs);
      var rk = raw.rowKey.map(keyOf).join("\u0001");
      var ck = raw.colKey.map(keyOf).join("\u0001");
      var bucket = g.cells[rk + "\u0002" + ck];
      if (!bucket)
        return invalid("bad-cell", rk, raw.nowMs);
      p.drill = { rowKey: raw.rowKey.slice(),
        colKey: raw.colKey.slice() };
      p.selected = p.drill;
      stats.drills++;
      return { ok: true, pivotId: p.id,
        rowKey: p.drill.rowKey,
        colKey: p.drill.colKey,
        count: bucket.count,
        value: bucketValue(p, bucket),
        rowIds: bucket.rowIds.slice(),
        rows: bucket.rowIds.map(function (i) {
          return clone(p.rows[i]);
        }),
        truncated: bucket.count > bucket.rowIds.length,
        intents: [{ type: "pivot-drill",
          pivotId: p.id, rowKey: p.drill.rowKey,
          colKey: p.drill.colKey,
          count: bucket.count,
          atMs: num(raw.nowMs) }] };
    }
    // Chart spec from the grid: categories are row
    // keys, one series per column key. Pie uses the
    // first series only and says so.
    function chartSpec(raw) {
      raw = isObj(raw) ? raw : {};
      var p = pivotOf(raw);
      if (!p) return invalid("bad-pivot", raw.pivotId,
        raw.nowMs);
      var kind = CHARTS[raw.chartKind]
        ? raw.chartKind : p.chartKind;
      var g = computeGrid(p);
      if (g.error)
        return invalid(g.error, p.id, raw.nowMs);
      var categories = g.rowKeys.map(function (k) {
        return k.join(" / ");
      });
      var series = g.colKeys.map(function (ck, ci) {
        return { name: ck.join(" / "),
          values: g.grid.map(function (row) {
            return row.cells[ci];
          }) };
      });
      var notes = [];
      if (kind === "pie" && series.length > 1) {
        series = series.slice(0, 1);
        notes.push("pie-first-series-only");
      }
      if (g.truncated)
        notes.push("top-n-truncated:" + g.truncated);
      var max = null, min = null;
      series.forEach(function (s) {
        s.values.forEach(function (v) {
          if (v === null) return;
          if (max === null || v > max) max = v;
          if (min === null || v < min) min = v;
        });
      });
      stats.charts++;
      return { ok: true, pivotId: p.id,
        chartKind: kind, stacked: p.stacked &&
          kind !== "pie" && kind !== "line",
        categories: categories, series: series,
        valueLabel: (p.agg === "count" ? "count"
          : p.agg + " of " + p.valueField) +
          (p.percentOf === "none" ? ""
            : " (% of " + p.percentOf + ")"),
        domain: { min: min, max: max }, notes: notes,
        intents: [{ type: "pivot-chart",
          pivotId: p.id, chartKind: kind,
          categories: categories.length,
          series: series.length,
          stacked: p.stacked, atMs: num(raw.nowMs) }] };
    }
    // csvCell: returns the csv cell.
    function csvCell(v, sep) {
      if (v === null || v === undefined) return "";
      var s = String(v);
      if (s.indexOf(sep) >= 0 || s.indexOf('"') >= 0 ||
          s.indexOf("\n") >= 0)
        return '"' + s.replace(/"/g, '""') + '"';
      return s;
    }
    // exportGrid: exports the grid.
    function exportGrid(raw) {
      raw = isObj(raw) ? raw : {};
      var p = pivotOf(raw);
      if (!p) return invalid("bad-pivot", raw.pivotId,
        raw.nowMs);
      var format = raw.format === "tsv" ? "tsv" : "csv";
      var sep = format === "tsv" ? "\t" : ",";
      var g = computeGrid(p);
      if (g.error)
        return invalid(g.error, p.id, raw.nowMs);
      var lines = [];
      var head = p.rowFields.slice();
      g.colKeys.forEach(function (ck) {
        head.push(ck.join(" / "));
      });
      if (p.showTotals) head.push("Total");
      lines.push(head.map(function (h) {
        return csvCell(h, sep);
      }).join(sep));
      g.grid.forEach(function (row) {
        var cells = row.key.slice();
        row.cells.forEach(function (v) {
          cells.push(v);
        });
        if (p.showTotals) cells.push(row.total);
        lines.push(cells.map(function (c) {
          return csvCell(c, sep);
        }).join(sep));
      });
      if (p.showTotals) {
        var foot = ["Total"];
        for (var i = 1; i < p.rowFields.length; i++)
          foot.push("");
        g.colTotals.forEach(function (v) {
          foot.push(v);
        });
        foot.push(g.grandTotal);
        lines.push(foot.map(function (c) {
          return csvCell(c, sep);
        }).join(sep));
      }
      stats.exports++;
      return { ok: true, pivotId: p.id,
        format: format, text: lines.join("\n"),
        lines: lines.length,
        intents: [{ type: "pivot-export",
          pivotId: p.id, format: format,
          lines: lines.length,
          atMs: num(raw.nowMs) }] };
    }
    // removePivot: removes the pivot.
    function removePivot(raw) {
      raw = isObj(raw) ? raw : {};
      var p = pivotOf(raw);
      if (!p) return invalid("bad-pivot", raw.pivotId,
        raw.nowMs);
      pivots.splice(pivots.indexOf(p), 1);
      delete byId[p.id];
      return { ok: true, pivotId: p.id,
        intents: [{ type: "pivot-configure",
          pivotId: p.id, action: "remove",
          rowFields: p.rowFields.slice(),
          colFields: p.colFields.slice(),
          valueField: p.valueField, agg: p.agg,
          filters: p.filters.length,
          atMs: num(raw.nowMs) }] };
    }
    // pivotView: returns the pivot view.
    function pivotView(p) {
      var g = computeGrid(p);
      return { id: p.id, label: p.label,
        fields: p.fields.slice(),
        rowFields: p.rowFields.slice(),
        colFields: p.colFields.slice(),
        valueField: p.valueField, agg: p.agg,
        filters: clone(p.filters),
        sortBy: p.sortBy, sortDir: p.sortDir,
        topN: p.topN, showTotals: p.showTotals,
        percentOf: p.percentOf,
        chartKind: p.chartKind, stacked: p.stacked,
        sourceRows: p.rows.length,
        matched: g.error ? null : g.matched,
        error: g.error || null,
        rowKeys: g.error ? [] : g.rowKeys,
        colKeys: g.error ? [] : g.colKeys,
        grid: g.error ? [] : g.grid,
        grandTotal: g.error ? null : g.grandTotal,
        drill: clone(p.drill) };
    }

    (Array.isArray(opts.pivots)
      ? opts.pivots : []).forEach(definePivot);

    // view: builds the read-only view of the current state.
    // UI: spreadsheet chart pivot surface descriptor/view.
    function view() {
      return { pivots: pivots.map(pivotView),
        stats: clone(stats) };
    }
    return {
      definePivot: definePivot, compute: compute,
      drill: drill, chartSpec: chartSpec,
      exportGrid: exportGrid,
      removePivot: removePivot, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: spreadsheet chart pivot surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().pivots.forEach(function (p) {
          kids.push({ kind: "label",
            label: p.label + ": " + p.agg + " by " +
              p.rowFields.join(", ") });
          p.grid.slice(0, 8).forEach(function (row) {
            kids.push({ kind: "button",
              id: "pivot:" + p.id + ":" +
                row.key.join("/"),
              label: row.key.join(" / ") + " = " +
                row.total, icon: "chart",
              ghost: true });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No pivots" });
        return { kind: "panel",
          id: "spreadsheet-chart-pivot",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          pivots: pivots.map(function (p) {
            return { id: p.id, label: p.label,
              rows: clone(p.rows),
              rowFields: p.rowFields.slice(),
              colFields: p.colFields.slice(),
              valueField: p.valueField, agg: p.agg,
              filters: clone(p.filters),
              sortBy: p.sortBy, sortDir: p.sortDir,
              topN: p.topN, showTotals: p.showTotals,
              percentOf: p.percentOf,
              chartKind: p.chartKind,
              stacked: p.stacked };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.pivots))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createSpreadsheetChartPivot();
        snap.pivots.slice(0, MAX_PIVOTS)
          .forEach(function (p) {
            if (isObj(p)) fresh.definePivot(p);
          });
        var fs = fresh.snapshot();
        pivots = [];
        byId = Object.create(null);
        fs.pivots.forEach(function (p) {
          definePivot(p);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, pivots: pivots.length };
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
  return { createSpreadsheetChartPivot:
    createSpreadsheetChartPivot };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SpreadsheetChartPivot;
if (typeof globalThis !== "undefined")
  globalThis.SpreadsheetChartPivot =
    SpreadsheetChartPivot;
