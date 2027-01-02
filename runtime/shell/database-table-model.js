// Database/table browser model (rustos UI R38): pure
// JS, ES5. Typed tables (columns, primary key, unique /
// not-null, simple foreign-key check), row insert /
// update / delete, filtered+sorted+paged query,
// aggregates/group-by, CSV in/out, a transaction seam
// (begin/commit/rollback over model state) and a
// read-only SQL intent guard. No database, SQL engine
// or file claim: the host owns storage and answers
// {type:"db-..."} intents; this model owns schema and
// rows in memory only. Deterministic, validation never
// throws, caps explicit. Snapshot keeps tables; undo
// history and any open transaction never restore.
var DatabaseTableModel = (function () {
  var MAX_TABLES = 64, MAX_COLUMNS = 64;
  var MAX_ROWS = 10000, MAX_TOTAL_ROWS = 50000;
  var MAX_INDEXES = 32, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 80, MAX_TEXT = 10000;
  var TYPES = ["integer", "real", "text", "boolean",
    "date"];
  var OPS = ["eq", "ne", "lt", "le", "gt", "ge",
    "contains", "starts", "is-null", "not-null"];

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
  // validName: reports whether it is valid the name.
  function validName(s) {
    return typeof s === "string" &&
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) &&
      s.length <= MAX_NAME;
  }
  // validDate: reports whether it is valid the date.
  function validDate(s) {
    if (typeof s !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split("-"), y = +p[0], m = +p[1], d = +p[2];
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    // leap: returns the leap.
    var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    var days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31,
      31, 30, 31, 30, 31];
    return d <= days[m - 1];
  }
  // Coerce/validate one cell. Returns {value} or {error}.
  function coerce(type, value) {
    if (value === null || value === undefined)
      return { value: null };
    if (type === "integer") {
      if (typeof value === "string" &&
          /^-?\d+$/.test(value.replace(/^\s+|\s+$/g, "")))
        value = parseInt(value, 10);
      if (num(value) === null || Math.round(value) !== value)
        return { error: "bad-integer" };
      return { value: value };
    }
    if (type === "real") {
      if (typeof value === "string" && value.trim() !== "" &&
          isFinite(Number(value))) value = Number(value);
      if (num(value) === null) return { error: "bad-real" };
      return { value: value };
    }
    if (type === "boolean") {
      if (value === "true" || value === 1) value = true;
      if (value === "false" || value === 0) value = false;
      if (typeof value !== "boolean")
        return { error: "bad-boolean" };
      return { value: value };
    }
    if (type === "date") {
      if (!validDate(value)) return { error: "bad-date" };
      return { value: value };
    }
    if (typeof value !== "string")
      return { error: "bad-text" };
    if (value.length > MAX_TEXT) return { error: "text-too-long" };
    return { value: value.replace(/\x00/g, "") };
  }
  // compare: compares.
  function compare(a, b) {
    if (a === null && b === null) return 0;
    if (a === null) return -1;
    if (b === null) return 1;
    if (typeof a === "boolean" && typeof b === "boolean")
      return a === b ? 0 : (a ? 1 : -1);
    if (typeof a === "number" && typeof b === "number")
      return a < b ? -1 : (a > b ? 1 : 0);
    var sa = String(a), sb = String(b);
    return sa < sb ? -1 : (sa > sb ? 1 : 0);
  }
  // csvCell: returns the csv cell.
  function csvCell(v) {
    if (v === null || v === undefined) return "";
    var s = String(v);
    return /[",\n]/.test(s) ?
      '"' + s.replace(/"/g, '""') + '"' : s;
  }
  // parseCsv: parses the csv.
  function parseCsv(text) {
    var rows = [], row = [], cell = "", quoted = false;
    var s = String(text).replace(/\r\n?/g, "\n");
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (quoted) {
        if (ch === '"' && s.charAt(i + 1) === '"') {
          cell += '"'; i++;
        } else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n") {
        row.push(cell); cell = ""; rows.push(row); row = [];
      } else cell += ch;
    }
    if (cell !== "" || row.length) {
      row.push(cell); rows.push(row);
    }
    return rows.filter(function (r) {
      return r.length > 1 || r[0] !== ""; });
  }

  // createDatabase: creates the database model with validated state and
  // intents.
  function createDatabase(opts) {
    opts = opts || {};
    var name = clean(opts.name, MAX_NAME) || "database";
    var tables = [], activeTableId = null, seq = 0;
    var dirty = false, savedMs = null, transaction = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, activeTableId: activeTableId,
            inTransaction: !!transaction });
        } catch (e) { /* host listener bug */ }
      }
    }
    // tableIndex: indexes the table.
    function tableIndex(id) {
      for (var i = 0; i < tables.length; i++)
        if (tables[i].id === id) return i;
      return -1;
    }
    // tableById: returns the table by id.
    function tableById(id) {
      var i = tableIndex(id);
      return i < 0 ? null : tables[i];
    }
    // tableByName: returns the table by name.
    function tableByName(n) {
      var found = null;
      tables.forEach(function (t) {
        if (t.name.toLowerCase() === String(n).toLowerCase())
          found = t;
      });
      return found;
    }
    // activeTable: returns the active table.
    function activeTable() { return tableById(activeTableId); }
    // totalRows: returns the total rows.
    function totalRows() {
      var n = 0;
      tables.forEach(function (t) { n += t.rows.length; });
      return n;
    }
    // columnOf: returns the column of.
    function columnOf(t, colName) {
      var found = null;
      t.columns.forEach(function (c) {
        if (c.name === colName) found = c; });
      return found;
    }
    // state: returns the current state.
    function state() {
      return { name: name, tables: clone(tables),
        activeTableId: activeTableId, seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      name = s.name; tables = clone(s.tables);
      activeTableId = s.activeTableId; seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      if (transaction) { dirty = true; return; }
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validateColumn: validates the column.
    function validateColumn(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      if (!validName(raw.name)) return { error: "bad-column" };
      var type = raw.type || "text";
      if (!inList(TYPES, type)) return { error: "bad-type" };
      var col = { name: raw.name, type: type,
        primaryKey: !!raw.primaryKey,
        notNull: !!raw.notNull || !!raw.primaryKey,
        unique: !!raw.unique || !!raw.primaryKey,
        references: null, defaultValue: null };
      if (raw.references) {
        var ref = raw.references;
        if (!validName(ref.table) || !validName(ref.column))
          return { error: "bad-reference" };
        col.references = { table: ref.table,
          column: ref.column };
      }
      if (raw.defaultValue !== undefined &&
          raw.defaultValue !== null) {
        var d = coerce(type, raw.defaultValue);
        if (d.error) return d;
        col.defaultValue = d.value;
      }
      return { column: col };
    }
    // validateRow: validates the row.
    function validateRow(t, raw, ignoreRowId) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var keys = Object.keys(raw);
      for (var k = 0; k < keys.length; k++)
        if (keys[k] !== "_rowId" && !columnOf(t, keys[k]))
          return { error: "unknown-column:" + keys[k] };
      var row = {};
      for (var i = 0; i < t.columns.length; i++) {
        var col = t.columns[i];
        var value = raw[col.name] === undefined ?
          col.defaultValue : raw[col.name];
        var c = coerce(col.type, value);
        if (c.error) return { error: c.error + ":" + col.name };
        if (c.value === null && col.notNull)
          return { error: "not-null:" + col.name };
        row[col.name] = c.value;
      }
      // Unique / primary-key / foreign-key checks.
      for (var j = 0; j < t.columns.length; j++) {
        var cc = t.columns[j], v = row[cc.name];
        if (v === null) continue;
        if (cc.unique) {
          var dup = t.rows.some(function (r) {
            return r._rowId !== ignoreRowId &&
              r[cc.name] === v; });
          if (dup) return { error: "duplicate:" + cc.name };
        }
        if (cc.references) {
          var target = tableByName(cc.references.table);
          if (!target) return { error: "bad-reference" };
          if (!columnOf(target, cc.references.column))
            return { error: "bad-reference" };
          var exists = target.rows.some(function (r) {
            return r[cc.references.column] === v; });
          if (!exists)
            return { error: "foreign-key:" + cc.name };
        }
      }
      return { row: row };
    }
    // validateTable: validates the table.
    function validateTable(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      if (!validName(raw.name)) return { error: "bad-name" };
      if (!(raw.columns instanceof Array) ||
          !raw.columns.length)
        return { error: "bad-columns" };
      if (raw.columns.length > MAX_COLUMNS)
        return { error: "too-many-columns" };
      var columns = [], seen = {}, pks = 0;
      for (var i = 0; i < raw.columns.length; i++) {
        var v = validateColumn(raw.columns[i]);
        if (v.error) return v;
        if (seen[v.column.name.toLowerCase()])
          return { error: "duplicate-column" };
        seen[v.column.name.toLowerCase()] = 1;
        if (v.column.primaryKey) pks++;
        columns.push(v.column);
      }
      if (pks > 1) return { error: "multiple-primary-keys" };
      var indexes = [];
      if (raw.indexes instanceof Array) {
        if (raw.indexes.length > MAX_INDEXES)
          return { error: "too-many-indexes" };
        for (var j = 0; j < raw.indexes.length; j++) {
          var ix = raw.indexes[j] || {};
          if (!validName(ix.name) ||
              !(ix.columns instanceof Array) ||
              !ix.columns.length)
            return { error: "bad-index" };
          for (var q = 0; q < ix.columns.length; q++)
            if (!columns.some(function (c) {
                return c.name === ix.columns[q]; }))
              return { error: "bad-index" };
          indexes.push({ name: ix.name,
            columns: ix.columns.slice(0),
            unique: !!ix.unique });
        }
      }
      return { table: {
        id: clean(raw.id, MAX_ID) || "table" + (++seq),
        name: raw.name, columns: columns, indexes: indexes,
        rows: [] } };
    }
    // tableView: returns the table view.
    function tableView(t, index) {
      return { id: t.id, index: index, name: t.name,
        columns: clone(t.columns),
        indexes: clone(t.indexes), rows: t.rows.length,
        primaryKey: (t.columns.filter(function (c) {
          return c.primaryKey; })[0] || {}).name || null,
        active: t.id === activeTableId };
    }
    // resolveTable: resolves the table.
    function resolveTable(id) {
      var t = id ? (tableById(id) || tableByName(id)) :
        activeTable();
      return t || null;
    }

    var model = {
      // name: returns the name.
      name: function () { return name; },
      // tables: returns the tables.
      tables: function () { return tables.map(tableView); },
      // table: returns the table.
      table: function (id) {
        var t = resolveTable(id);
        return t ? tableView(t, tableIndex(t.id)) : null;
      },
      // activeTable: returns the active table.
      activeTable: function () {
        var t = activeTable();
        return t ? tableView(t, tableIndex(t.id)) : null;
      },
      // setActiveTable: sets the active table.
      setActiveTable: function (id) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        activeTableId = t.id; emit("table", t.id);
        return { ok: true, table: model.activeTable() };
      },
      // addTable: adds the table.
      addTable: function (raw) {
        var v = validateTable(raw);
        if (v.error) return { ok: false, error: v.error };
        if (tableByName(v.table.name))
          return { ok: false, error: "duplicate-name" };
        if (tableIndex(v.table.id) >= 0)
          return { ok: false, error: "duplicate-id" };
        if (tables.length >= MAX_TABLES)
          return { ok: false, error: "tables-full" };
        // Rows may ride along (snapshot/import path).
        var staged = v.table, rawRows =
          raw.rows instanceof Array ? raw.rows : [];
        if (rawRows.length > MAX_ROWS ||
            totalRows() + rawRows.length > MAX_TOTAL_ROWS)
          return { ok: false, error: "rows-full" };
        tables.push(staged); // FK self-refs resolve
        for (var i = 0; i < rawRows.length; i++) {
          var r = validateRow(staged, rawRows[i], null);
          if (r.error) {
            tables.pop();
            return { ok: false, error: r.error };
          }
          r.row._rowId = clean(rawRows[i]._rowId, MAX_ID) ||
            "row" + (++seq);
          staged.rows.push(r.row);
        }
        tables.pop();
        pushUndo(); tables.push(staged);
        activeTableId = staged.id; emit("table", staged.id);
        return { ok: true,
          table: tableView(staged, tables.length - 1) };
      },
      // dropTable: handles dropping the table.
      dropTable: function (id, confirm) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        var referenced = tables.some(function (other) {
          return other.id !== t.id && other.columns.some(
            function (c) {
              return c.references &&
                c.references.table.toLowerCase() ===
                  t.name.toLowerCase(); });
        });
        if (referenced)
          return { ok: false, error: "table-referenced" };
        if (t.rows.length && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        tables.splice(tableIndex(t.id), 1);
        if (activeTableId === t.id)
          activeTableId = tables.length ? tables[0].id : null;
        emit("table", t.id);
        return { ok: true };
      },
      // addColumn: adds the column.
      addColumn: function (id, raw) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        var v = validateColumn(raw);
        if (v.error) return { ok: false, error: v.error };
        if (columnOf(t, v.column.name))
          return { ok: false, error: "duplicate-column" };
        if (t.columns.length >= MAX_COLUMNS)
          return { ok: false, error: "too-many-columns" };
        if (v.column.primaryKey && t.columns.some(
            function (c) { return c.primaryKey; }))
          return { ok: false,
            error: "multiple-primary-keys" };
        if (v.column.notNull &&
            v.column.defaultValue === null && t.rows.length)
          return { ok: false, error: "not-null-needs-default" };
        pushUndo(); t.columns.push(v.column);
        t.rows.forEach(function (r) {
          r[v.column.name] = v.column.defaultValue; });
        emit("table", t.id);
        return { ok: true, table: model.table(t.id) };
      },
      // dropColumn: handles dropping the column.
      dropColumn: function (id, colName, confirm) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        var col = columnOf(t, colName);
        if (!col) return { ok: false, error: "unknown-column" };
        if (col.primaryKey)
          return { ok: false, error: "primary-key" };
        if (t.columns.length <= 1)
          return { ok: false, error: "last-column" };
        if (t.rows.length && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        t.columns = t.columns.filter(function (c) {
          return c.name !== colName; });
        t.rows.forEach(function (r) { delete r[colName]; });
        t.indexes = t.indexes.filter(function (ix) {
          return ix.columns.indexOf(colName) < 0; });
        emit("table", t.id);
        return { ok: true, table: model.table(t.id) };
      },
      // addIndex: adds the index.
      addIndex: function (id, raw) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        raw = raw || {};
        if (!validName(raw.name) ||
            !(raw.columns instanceof Array) ||
            !raw.columns.length)
          return { ok: false, error: "bad-index" };
        if (t.indexes.some(function (ix) {
            return ix.name === raw.name; }))
          return { ok: false, error: "duplicate-index" };
        if (t.indexes.length >= MAX_INDEXES)
          return { ok: false, error: "too-many-indexes" };
        for (var i = 0; i < raw.columns.length; i++)
          if (!columnOf(t, raw.columns[i]))
            return { ok: false, error: "unknown-column" };
        if (raw.unique) {
          var seen = {};
          for (var j = 0; j < t.rows.length; j++) {
            var key = raw.columns.map(function (c) {
              return String(t.rows[j][c]); }).join("\x01");
            if (seen[key])
              return { ok: false, error: "duplicate-index-key" };
            seen[key] = 1;
          }
        }
        pushUndo();
        var index = { name: raw.name,
          columns: raw.columns.slice(0), unique: !!raw.unique };
        t.indexes.push(index); emit("table", t.id);
        return { ok: true, index: clone(index) };
      },

      // ---- rows ----
      insertRow: function (id, raw) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        if (t.rows.length >= MAX_ROWS ||
            totalRows() >= MAX_TOTAL_ROWS)
          return { ok: false, error: "rows-full" };
        var v = validateRow(t, raw, null);
        if (v.error) return { ok: false, error: v.error };
        pushUndo();
        v.row._rowId = "row" + (++seq);
        t.rows.push(v.row); emit("row", t.id);
        return { ok: true, row: clone(v.row) };
      },
      // updateRow: updates the row.
      updateRow: function (id, rowId, patch) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        var existing = null;
        t.rows.forEach(function (r) {
          if (r._rowId === rowId) existing = r; });
        if (!existing)
          return { ok: false, error: "unknown-row" };
        var merged = clone(existing);
        Object.keys(patch || {}).forEach(function (k) {
          merged[k] = patch[k]; });
        var v = validateRow(t, merged, rowId);
        if (v.error) return { ok: false, error: v.error };
        pushUndo();
        v.row._rowId = rowId;
        t.rows[t.rows.indexOf(existing)] = v.row;
        emit("row", t.id);
        return { ok: true, row: clone(v.row) };
      },
      // deleteRow: deletes the row.
      deleteRow: function (id, rowId, confirm) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        var at = -1;
        t.rows.forEach(function (r, i) {
          if (r._rowId === rowId) at = i; });
        if (at < 0) return { ok: false, error: "unknown-row" };
        if (confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo(); t.rows.splice(at, 1); emit("row", t.id);
        return { ok: true };
      },
      // rows: returns the rows.
      rows: function (id) {
        var t = resolveTable(id);
        return t ? clone(t.rows) : [];
      },
      // filter: [{column, op, value}]; sort {column, dir};
      // limit/offset paging. Deterministic tie-break _rowId.
      query: function (id, opts) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        opts = opts || {};
        var filters = opts.filters instanceof Array ?
          opts.filters : [];
        for (var i = 0; i < filters.length; i++) {
          if (!columnOf(t, filters[i].column))
            return { ok: false, error: "unknown-column" };
          if (!inList(OPS, filters[i].op || "eq"))
            return { ok: false, error: "bad-op" };
        }
        if (opts.sort && !columnOf(t, opts.sort.column))
          return { ok: false, error: "unknown-column" };
        var out = t.rows.filter(function (r) {
          return filters.every(function (f) {
            var v = r[f.column], target = f.value;
            switch (f.op || "eq") {
              case "eq": return v === target;
              case "ne": return v !== target;
              case "lt": return compare(v, target) < 0;
              case "le": return compare(v, target) <= 0;
              case "gt": return compare(v, target) > 0;
              case "ge": return compare(v, target) >= 0;
              case "contains":
                return v !== null &&
                  String(v).toLowerCase().indexOf(
                    String(target).toLowerCase()) >= 0;
              case "starts":
                return v !== null &&
                  String(v).toLowerCase().indexOf(
                    String(target).toLowerCase()) === 0;
              case "is-null": return v === null;
              case "not-null": return v !== null;
            }
            return false;
          });
        });
        var total = out.length;
        if (opts.sort) {
          var dir = opts.sort.dir === "desc" ? -1 : 1;
          var col = opts.sort.column;
          out.sort(function (a, b) {
            var c = compare(a[col], b[col]);
            if (c) return c * dir;
            return a._rowId < b._rowId ? -1 : 1;
          });
        }
        var offset = clamp(Math.round(num(opts.offset) || 0),
          0, total);
        var limit = num(opts.limit) === null ? total :
          clamp(Math.round(opts.limit), 0, MAX_ROWS);
        return { ok: true, total: total, offset: offset,
          rows: clone(out.slice(offset, offset + limit)) };
      },
      // aggregate: returns the aggregate.
      aggregate: function (id, opts) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        opts = opts || {};
        var fn = opts.fn || "count";
        if (!inList(["count", "sum", "avg", "min", "max"], fn))
          return { ok: false, error: "bad-aggregate" };
        if (fn !== "count" && !columnOf(t, opts.column))
          return { ok: false, error: "unknown-column" };
        if (opts.groupBy && !columnOf(t, opts.groupBy))
          return { ok: false, error: "unknown-column" };
        // compute: computes.
        function compute(rows) {
          if (fn === "count") return rows.length;
          var values = rows.map(function (r) {
            return r[opts.column]; }).filter(function (v) {
            return typeof v === "number"; });
          if (!values.length) return null;
          var sum = values.reduce(function (a, b) {
            return a + b; }, 0);
          if (fn === "sum") return sum;
          if (fn === "avg") return sum / values.length;
          if (fn === "min") return Math.min.apply(null, values);
          return Math.max.apply(null, values);
        }
        if (!opts.groupBy)
          return { ok: true, fn: fn, value: compute(t.rows) };
        var groups = {}, order = [];
        t.rows.forEach(function (r) {
          var key = String(r[opts.groupBy]);
          if (!groups[key]) {
            groups[key] = { key: r[opts.groupBy], rows: [] };
            order.push(key);
          }
          groups[key].rows.push(r);
        });
        order.sort();
        return { ok: true, fn: fn, groups: order.map(
          function (key) {
            return { key: groups[key].key,
              value: compute(groups[key].rows) };
          }) };
      },

      // ---- CSV / transaction / SQL intent seam ----
      exportCsv: function (id) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        var lines = [t.columns.map(function (c) {
          return csvCell(c.name); }).join(",")];
        t.rows.forEach(function (r) {
          lines.push(t.columns.map(function (c) {
            return csvCell(r[c.name]); }).join(","));
        });
        return { ok: true, csv: lines.join("\n") };
      },
      // importCsv: imports the csv.
      importCsv: function (id, text, opts) {
        var t = resolveTable(id);
        if (!t) return { ok: false, error: "unknown-table" };
        if (typeof text !== "string" || !text)
          return { ok: false, error: "bad-csv" };
        opts = opts || {};
        var parsed = parseCsv(text);
        if (!parsed.length)
          return { ok: false, error: "bad-csv" };
        var header = opts.header === false ?
          t.columns.map(function (c) { return c.name; }) :
          parsed[0];
        var body = opts.header === false ? parsed :
          parsed.slice(1);
        for (var i = 0; i < header.length; i++)
          if (!columnOf(t, header[i]))
            return { ok: false,
              error: "unknown-column:" + header[i] };
        if (t.rows.length + body.length > MAX_ROWS)
          return { ok: false, error: "rows-full" };
        // Validate all before inserting any (atomic import).
        var priorRows = t.rows;
        var staged = priorRows.slice();
        t.rows = staged;
        for (var j = 0; j < body.length; j++) {
          var raw = {};
          header.forEach(function (colName, k) {
            raw[colName] = body[j][k] === "" ||
              body[j][k] === undefined ? null : body[j][k];
          });
          var v = validateRow(t, raw, null);
          if (v.error) {
            t.rows = priorRows;
            return { ok: false, error: v.error, row: j };
          }
          v.row._rowId = "row" + (++seq);
          staged.push(v.row);
        }
        var imported = staged.length - priorRows.length;
        t.rows = priorRows;
        pushUndo();
        t.rows = staged;
        emit("row", t.id);
        return { ok: true, imported: imported };
      },
      // beginTransaction: begins the transaction.
      beginTransaction: function () {
        if (transaction)
          return { ok: false, error: "already-in-transaction" };
        transaction = state();
        emit("transaction", null);
        return { ok: true };
      },
      // commitTransaction: commits the transaction.
      commitTransaction: function () {
        if (!transaction)
          return { ok: false, error: "no-transaction" };
        undoStack.push(transaction);
        if (undoStack.length > MAX_HISTORY) undoStack.shift();
        redoStack = []; transaction = null; dirty = true;
        emit("transaction", null);
        return { ok: true };
      },
      // rollbackTransaction: returns the rollback transaction.
      rollbackTransaction: function () {
        if (!transaction)
          return { ok: false, error: "no-transaction" };
        applyState(transaction); transaction = null;
        emit("transaction", null);
        return { ok: true };
      },
      // inTransaction: returns the in transaction.
      inTransaction: function () { return !!transaction; },
      // Host executes; model only guards read-only shape:
      // single SELECT/WITH, no statement separator, no
      // write keywords. Not a SQL parser claim.
      requestQuery: function (sql) {
        if (typeof sql !== "string" || !sql.trim())
          return { ok: false, error: "bad-sql" };
        var s = sql.trim().replace(/;$/, "");
        if (s.indexOf(";") >= 0 ||
            !/^(select|with)\b/i.test(s) ||
            /\b(insert|update|delete|drop|alter|create|replace|truncate|attach|pragma)\b/i
              .test(s))
          return { ok: false, error: "not-read-only" };
        if (s.length > 10000)
          return { ok: false, error: "sql-too-long" };
        return { ok: true, intent: { type: "db-query",
          database: name, sql: s } };
      },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "db-save",
          database: name, tables: tables.length,
          rows: totalRows(),
          atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (nowMs) {
        dirty = false;
        savedMs = Math.round(num(nowMs) || 0);
        emit("saved", null);
        return { ok: true, savedMs: savedMs };
      },
      // requestExport: asks the host to export data via an intent.
      requestExport: function (format, id) {
        var f = String(format || "csv").toLowerCase();
        if (!inList(["csv", "json", "sql"], f))
          return { ok: false, error: "bad-format" };
        var t = id ? resolveTable(id) : null;
        if (id && !t)
          return { ok: false, error: "unknown-table" };
        return { ok: true, intent: { type: "db-export",
          format: f, database: name,
          table: t ? t.name : null, rows: totalRows() } };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { tables: tables.length, rows: totalRows(),
          columns: tables.reduce(function (n, t) {
            return n + t.columns.length; }, 0),
          inTransaction: !!transaction,
          dirty: dirty, savedMs: savedMs };
      },
      // canUndo: reports whether undo is available.
      canUndo: function () { return undoStack.length > 0; },
      // canRedo: reports whether redo is available.
      canRedo: function () { return redoStack.length > 0; },
      // undo: undoes the last change.
      undo: function () {
        if (transaction)
          return { ok: false, error: "in-transaction" };
        if (!undoStack.length)
          return { ok: false, error: "nothing-to-undo" };
        redoStack.push(state());
        applyState(undoStack.pop());
        dirty = true; emit("undo", null);
        return { ok: true, tables: tables.length,
          rows: totalRows() };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (transaction)
          return { ok: false, error: "in-transaction" };
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, tables: tables.length,
          rows: totalRows() };
      },
      // view: builds the read-only view of the current state.
      // UI: database table surface descriptor/view.
      view: function () {
        return { name: name, tables: model.tables(),
          activeTable: model.activeTable(),
          stats: model.stats(),
          canUndo: model.canUndo(), canRedo: model.canRedo() };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var s = state(); s.savedMs = savedMs; return s;
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !(snap.tables instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [];
        // Rebuild through addTable on a clean slate so FK
        // and unique checks run; roll back on any error.
        name = clean(snap.name, MAX_NAME) || name;
        tables = []; activeTableId = null;
        transaction = null;
        if (snap.tables.length > MAX_TABLES)
          errors.push("tables-full");
        snap.tables.slice(0, MAX_TABLES).forEach(
          function (raw, i) {
            var r = model.addTable(raw);
            if (!r.ok) errors.push(r.error + ":table:" + i);
          });
        if (errors.length) {
          applyState(prior);
          return { ok: false, errors: errors };
        }
        activeTableId = tableById(snap.activeTableId) ?
          snap.activeTableId :
          (tables.length ? tables[0].id : null);
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = []; dirty = false;
        savedMs = num(snap.savedMs) === null ? null :
          Math.round(snap.savedMs);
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

    if (opts.tables instanceof Array)
      opts.tables.slice(0, MAX_TABLES).forEach(function (raw) {
        model.addTable(raw);
      });
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createDatabase: createDatabase,
    validDate: validDate, TYPES: TYPES.slice(0),
    OPS: OPS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DatabaseTableModel;
if (typeof globalThis !== "undefined")
  globalThis.DatabaseTableModel = DatabaseTableModel;
