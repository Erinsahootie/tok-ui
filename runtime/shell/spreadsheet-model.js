// Spreadsheet model (rustos UI R34): pure JS, ES5.
// Sparse sheets, A1 addressing, a small safe formula
// language (arithmetic, refs/ranges, SUM/AVERAGE/MIN/
// MAX/COUNT/COUNTA/ABS/ROUND/SQRT/IF), cycle and error
// values, sort, row/column insert+delete with reference
// rewriting, CSV in/out and copy/paste with relative-ref
// adjustment. No file claim: the host owns files and
// answers {type:"sheet-..."} intents. Deterministic,
// validation never throws, caps explicit. Snapshot keeps
// sheets; undo history never restores.
var SpreadsheetModel = (function () {
  var MAX_SHEETS = 16, MAX_CELLS = 100000;
  var MAX_ROW = 10000, MAX_COL = 256; // A..IV
  var MAX_TEXT = 2000, MAX_FORMULA = 1000;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 64;
  var FORMATS = ["general", "number", "currency",
    "percent", "date"];
  var EXPORT_FORMATS = ["csv", "xlsx", "ods", "pdf"];
  var FUNCTIONS = ["SUM", "AVERAGE", "MIN", "MAX",
    "COUNT", "COUNTA", "ABS", "ROUND", "SQRT", "IF"];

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

  // "BC12" -> {col:54, row:11} (0-based); null if bad.
  function parseAddress(addr) {
    if (typeof addr !== "string") return null;
    var m = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,6})$/
      .exec(addr.replace(/^\s+|\s+$/g, ""));
    if (!m) return null;
    var col = 0, letters = m[1].toUpperCase();
    for (var i = 0; i < letters.length; i++)
      col = col * 26 + (letters.charCodeAt(i) - 64);
    col -= 1;
    var row = parseInt(m[2], 10) - 1;
    if (col < 0 || col >= MAX_COL || row < 0 ||
        row >= MAX_ROW) return null;
    return { col: col, row: row };
  }
  // formatAddress: formats the address.
  function formatAddress(col, row) {
    var n = col + 1, letters = "";
    while (n > 0) {
      var rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return letters + (row + 1);
  }
  // parseRange: parses the range.
  function parseRange(text) {
    if (typeof text !== "string") return null;
    var parts = text.split(":");
    if (parts.length === 1) {
      var one = parseAddress(parts[0]);
      return one ? { from: one, to: one } : null;
    }
    if (parts.length !== 2) return null;
    var a = parseAddress(parts[0]), b = parseAddress(parts[1]);
    if (!a || !b) return null;
    return { from: { col: Math.min(a.col, b.col),
        row: Math.min(a.row, b.row) },
      to: { col: Math.max(a.col, b.col),
        row: Math.max(a.row, b.row) } };
  }
  // key: returns the key.
  function key(col, row) { return col + "," + row; }
  // isErrorValue: reports whether the error value condition holds.
  function isErrorValue(v) {
    return typeof v === "string" && v.charAt(0) === "#" &&
      v.charAt(v.length - 1) === "!";
  }

  // createSpreadsheet: creates the spreadsheet model with validated
  // state and intents.
  function createSpreadsheet(opts) {
    opts = opts || {};
    var title = clean(opts.title, 200) || "Untitled sheet";
    var sheets = [], activeId = null;
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty });
        } catch (e) { /* host listener bug */ }
      }
    }
    // sheetById: returns the sheet by id.
    function sheetById(id) {
      for (var i = 0; i < sheets.length; i++)
        if (sheets[i].id === id) return sheets[i];
      return null;
    }
    // active: returns the active entry.
    function active() { return sheetById(activeId); }
    // totalCells: returns the total cells.
    function totalCells() {
      var n = 0;
      sheets.forEach(function (s) {
        n += Object.keys(s.cells).length; });
      return n;
    }
    // state: returns the current state.
    function state() {
      return { title: title, sheets: clone(sheets),
        activeId: activeId, seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      title = s.title; sheets = clone(s.sheets);
      activeId = s.activeId; seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY)
        undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validateSheetName: validates the sheet name.
    function validateSheetName(name) {
      var n = clean(name, MAX_NAME);
      if (!n || /[\[\]:*?\/\\]/.test(n)) return null;
      return n;
    }
    // makeSheet: builds the sheet.
    function makeSheet(raw) {
      raw = raw || {};
      return { id: clean(raw.id, MAX_ID) ||
          "sheet" + (++seq),
        name: validateSheetName(raw.name) ||
          "Sheet" + (sheets.length + 1),
        cells: {}, colWidths: {}, rowHeights: {},
        frozenRows: clamp(Math.round(num(raw.frozenRows) ||
          0), 0, 20),
        frozenCols: clamp(Math.round(num(raw.frozenCols) ||
          0), 0, 20),
        selection: clean(raw.selection, 16) || "A1" };
    }

    // ---- formula evaluation ----
    // Recursive descent over the formula body (no leading
    // "="). Values: number | string | boolean | null |
    // error string "#...!". Ranges only inside functions.
    function evaluate(sheet, formula, visiting) {
      var src = formula, pos = 0;
      // peek: returns the peek.
      function peek() { return src.charAt(pos); }
      // skipWs: returns the skip ws.
      function skipWs() {
        while (pos < src.length && /\s/.test(src.charAt(pos)))
          pos++;
      }
      // cellValue: returns the cell value.
      function cellValue(col, row) {
        var cell = sheet.cells[key(col, row)];
        if (!cell) return null;
        if (cell.formula) {
          var k = key(col, row);
          if (visiting[k]) return "#CYCLE!";
          visiting[k] = 1;
          var v = evaluate(sheet, cell.formula.slice(1),
            visiting);
          delete visiting[k];
          return v;
        }
        return cell.value;
      }
      // rangeValues: returns the range values.
      function rangeValues(range) {
        var out = [];
        // count: counts.
        var count = (range.to.col - range.from.col + 1) *
          (range.to.row - range.from.row + 1);
        if (count > 20000) return null;
        for (var r = range.from.row; r <= range.to.row; r++)
          for (var c = range.from.col; c <= range.to.col; c++)
            out.push(cellValue(c, r));
        return out;
      }
      // asNumber: returns the as number.
      function asNumber(v) {
        if (v === null || v === undefined) return 0;
        if (typeof v === "boolean") return v ? 1 : 0;
        if (typeof v === "number") return v;
        if (isErrorValue(v)) return v;
        var n = Number(v);
        return isFinite(n) && String(v).replace(/^\s+|\s+$/g,
          "") !== "" ? n : "#VALUE!";
      }
      // parseExpr: parses the expr.
      function parseExpr() { return parseCompare(); }
      // parseCompare: parses the compare.
      function parseCompare() {
        var left = parseAdd();
        skipWs();
        var ops = ["<=", ">=", "<>", "=", "<", ">"];
        for (var i = 0; i < ops.length; i++) {
          if (src.substr(pos, ops[i].length) === ops[i]) {
            pos += ops[i].length;
            var right = parseAdd();
            if (isErrorValue(left)) return left;
            if (isErrorValue(right)) return right;
            var a = asNumber(left), b = asNumber(right);
            if (isErrorValue(a)) return a;
            if (isErrorValue(b)) return b;
            if (ops[i] === "=") return a === b;
            if (ops[i] === "<>") return a !== b;
            if (ops[i] === "<") return a < b;
            if (ops[i] === ">") return a > b;
            if (ops[i] === "<=") return a <= b;
            return a >= b;
          }
        }
        return left;
      }
      // parseAdd: parses the add.
      function parseAdd() {
        var left = parseMul();
        while (true) {
          skipWs();
          var c = peek();
          if (c !== "+" && c !== "-") return left;
          pos++;
          var right = parseMul();
          var a = asNumber(left), b = asNumber(right);
          if (isErrorValue(a)) return a;
          if (isErrorValue(b)) return b;
          left = c === "+" ? a + b : a - b;
        }
      }
      // parseMul: parses the mul.
      function parseMul() {
        var left = parsePower();
        while (true) {
          skipWs();
          var c = peek();
          if (c !== "*" && c !== "/" && c !== "%")
            return left;
          pos++;
          var right = parsePower();
          var a = asNumber(left), b = asNumber(right);
          if (isErrorValue(a)) return a;
          if (isErrorValue(b)) return b;
          if ((c === "/" || c === "%") && b === 0)
            return "#DIV/0!";
          left = c === "*" ? a * b : c === "/" ? a / b :
            a % b;
        }
      }
      // parsePower: parses the power.
      function parsePower() {
        var base = parseUnary();
        skipWs();
        if (peek() !== "^") return base;
        pos++;
        var exp = parsePower(); // right-assoc
        var a = asNumber(base), b = asNumber(exp);
        if (isErrorValue(a)) return a;
        if (isErrorValue(b)) return b;
        var v = Math.pow(a, b);
        return isFinite(v) ? v : "#VALUE!";
      }
      // parseUnary: parses the unary.
      function parseUnary() {
        skipWs();
        if (peek() === "-") {
          pos++;
          var v = asNumber(parseUnary());
          return isErrorValue(v) ? v : -v;
        }
        if (peek() === "+") { pos++; return parseUnary(); }
        return parsePrimary();
      }
      // parsePrimary: parses the primary.
      function parsePrimary() {
        skipWs();
        var c = peek();
        if (c === "(") {
          pos++;
          var inner = parseExpr();
          skipWs();
          if (peek() !== ")") return "#VALUE!";
          pos++;
          return inner;
        }
        if (c === "\"") {
          var end = src.indexOf("\"", pos + 1);
          if (end < 0) return "#VALUE!";
          var text = src.slice(pos + 1, end);
          pos = end + 1;
          return text;
        }
        var rest = src.slice(pos);
        var fn = /^([A-Za-z]+)\s*\(/.exec(rest);
        if (fn) {
          var name = fn[1].toUpperCase();
          pos += fn[0].length;
          return parseCall(name);
        }
        var ref = /^\$?[A-Za-z]{1,3}\$?[0-9]{1,6}/
          .exec(rest);
        if (ref && !/^[A-Za-z]+$/.test(ref[0])) {
          pos += ref[0].length;
          var at = parseAddress(ref[0]);
          if (!at) return "#REF!";
          return cellValue(at.col, at.row);
        }
        var number = /^[0-9]*\.?[0-9]+([eE][+-]?[0-9]+)?/
          .exec(rest);
        if (number) {
          pos += number[0].length;
          return parseFloat(number[0]);
        }
        var word = /^[A-Za-z]+/.exec(rest);
        if (word) {
          pos += word[0].length;
          var w = word[0].toUpperCase();
          if (w === "TRUE") return true;
          if (w === "FALSE") return false;
          return "#NAME!";
        }
        return "#VALUE!";
      }
      // parseCall: parses the call.
      function parseCall(name) {
        var args = [], ranges = [];
        skipWs();
        if (peek() === ")") { pos++; }
        else {
          while (true) {
            skipWs();
            // Range lookahead: REF:REF
            var rangeMatch =
              /^\$?[A-Za-z]{1,3}\$?[0-9]{1,6}\s*:\s*\$?[A-Za-z]{1,3}\$?[0-9]{1,6}/
                .exec(src.slice(pos));
            if (rangeMatch) {
              pos += rangeMatch[0].length;
              var range = parseRange(
                rangeMatch[0].replace(/\s+/g, ""));
              if (!range) return "#REF!";
              var values = rangeValues(range);
              if (!values) return "#VALUE!";
              args.push(values); ranges.push(true);
            } else {
              args.push(parseExpr()); ranges.push(false);
            }
            skipWs();
            if (peek() === ",") { pos++; continue; }
            if (peek() === ")") { pos++; break; }
            return "#VALUE!";
          }
        }
        if (!inList(FUNCTIONS, name)) return "#NAME!";
        // flatNumbers: returns the flat numbers.
        function flatNumbers() {
          var out = [], i, j;
          for (i = 0; i < args.length; i++) {
            if (ranges[i]) {
              for (j = 0; j < args[i].length; j++) {
                if (isErrorValue(args[i][j]))
                  return args[i][j];
                if (typeof args[i][j] === "number")
                  out.push(args[i][j]);
              }
            } else {
              if (isErrorValue(args[i])) return args[i];
              var n = asNumber(args[i]);
              if (isErrorValue(n)) return n;
              out.push(n);
            }
          }
          return out;
        }
        if (name === "IF") {
          if (args.length < 2) return "#VALUE!";
          if (isErrorValue(args[0])) return args[0];
          var cond = typeof args[0] === "boolean" ?
            args[0] : asNumber(args[0]);
          if (isErrorValue(cond)) return cond;
          return cond ? args[1] :
            (args.length > 2 ? args[2] : false);
        }
        if (name === "COUNTA") {
          var counted = 0;
          args.forEach(function (a, i) {
            if (ranges[i]) a.forEach(function (v) {
              if (v !== null && v !== "") counted++; });
            else if (a !== null && a !== "") counted++;
          });
          return counted;
        }
        var nums = flatNumbers();
        if (isErrorValue(nums)) return nums;
        if (name === "COUNT") return nums.length;
        if (name === "SUM")
          return nums.reduce(function (a, b) {
            return a + b; }, 0);
        if (name === "AVERAGE") {
          if (!nums.length) return "#DIV/0!";
          return nums.reduce(function (a, b) {
            return a + b; }, 0) / nums.length;
        }
        if (name === "MIN")
          return nums.length ? Math.min.apply(null, nums) : 0;
        if (name === "MAX")
          return nums.length ? Math.max.apply(null, nums) : 0;
        if (name === "ABS")
          return nums.length ? Math.abs(nums[0]) : "#VALUE!";
        if (name === "SQRT") {
          if (!nums.length || nums[0] < 0) return "#VALUE!";
          return Math.sqrt(nums[0]);
        }
        if (name === "ROUND") {
          if (!nums.length) return "#VALUE!";
          var places = clamp(Math.round(nums[1] || 0), -6, 10);
          var factor = Math.pow(10, places);
          return Math.round(nums[0] * factor) / factor;
        }
        return "#NAME!";
      }
      var value = parseExpr();
      skipWs();
      if (pos < src.length) return "#VALUE!";
      return value;
    }
    // computedValue: returns the computed value.
    function computedValue(sheet, cell) {
      if (!cell) return null;
      if (!cell.formula) return cell.value;
      var at = null;
      Object.keys(sheet.cells).forEach(function (k) {
        if (sheet.cells[k] === cell) at = k; });
      var visiting = {};
      if (at) visiting[at] = 1;
      return evaluate(sheet, cell.formula.slice(1), visiting);
    }
    // cellView: returns the cell view.
    function cellView(sheet, col, row) {
      var cell = sheet.cells[key(col, row)] || null;
      var value = computedValue(sheet, cell);
      return { address: formatAddress(col, row),
        col: col, row: row,
        input: cell ? cell.input : "",
        formula: cell ? cell.formula : null,
        value: value,
        display: formatValue(value,
          cell ? cell.format : "general"),
        format: cell ? cell.format : "general",
        error: isErrorValue(value) ? value : null };
    }
    // formatValue: formats the value.
    function formatValue(value, format) {
      if (value === null || value === undefined) return "";
      if (typeof value === "boolean")
        return value ? "TRUE" : "FALSE";
      if (typeof value !== "number") return String(value);
      if (format === "percent")
        return (Math.round(value * 10000) / 100) + "%";
      if (format === "currency")
        return (value < 0 ? "-$" : "$") +
          Math.abs(value).toFixed(2);
      if (format === "number") return value.toFixed(2);
      if (format === "date") {
        // Days since 1899-12-30, the usual sheet epoch.
        var d = new Date(Date.UTC(1899, 11, 30) +
          Math.round(value) * 86400000);
        return d.toISOString().slice(0, 10);
      }
      return String(Math.round(value * 1e10) / 1e10);
    }
    // sheetView: returns the sheet view.
    function sheetView(s) {
      var maxCol = -1, maxRow = -1;
      Object.keys(s.cells).forEach(function (k) {
        var parts = k.split(",");
        maxCol = Math.max(maxCol, +parts[0]);
        maxRow = Math.max(maxRow, +parts[1]);
      });
      return { id: s.id, name: s.name,
        cells: Object.keys(s.cells).length,
        maxCol: maxCol, maxRow: maxRow,
        usedRange: maxCol < 0 ? null :
          "A1:" + formatAddress(maxCol, maxRow),
        frozenRows: s.frozenRows, frozenCols: s.frozenCols,
        selection: s.selection,
        colWidths: clone(s.colWidths),
        rowHeights: clone(s.rowHeights),
        active: s.id === activeId };
    }
    // Shift refs in a formula for insert/delete/copy.
    // $ locks that axis. Deleted refs become #REF!.
    function rewriteFormula(formula, fn) {
      return formula.replace(
        /(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,6})/g,
        function (whole, colLock, letters, rowLock, digits,
            offset, src) {
          var after = src.charAt(offset + whole.length);
          if (after === "(") return whole; // function name
          var at = parseAddress(letters + digits);
          if (!at) return whole;
          var moved = fn(at, !!colLock, !!rowLock);
          if (!moved) return "#REF!";
          return (colLock ? "$" : "") +
            formatAddress(moved.col, moved.row)
              .replace(/([A-Z]+)([0-9]+)/,
                "$1" + (rowLock ? "$" : "") + "$2");
        });
    }

    var model = {
      // title: returns the title.
      title: function () { return title; },
      // setTitle: sets the title.
      setTitle: function (next) {
        var t = clean(next, 200);
        if (!t) return { ok: false, error: "bad-title" };
        pushUndo(); title = t; emit("title", null);
        return { ok: true, title: title };
      },
      // sheets: returns the sheets.
      sheets: function () { return sheets.map(sheetView); },
      // activeSheet: returns the active sheet.
      activeSheet: function () {
        var s = active();
        return s ? sheetView(s) : null;
      },
      // addSheet: adds the sheet.
      addSheet: function (name) {
        if (sheets.length >= MAX_SHEETS)
          return { ok: false, error: "sheets-full" };
        var valid = name === undefined ? null :
          validateSheetName(name);
        if (name !== undefined && !valid)
          return { ok: false, error: "bad-name" };
        if (valid && sheets.some(function (s) {
            return s.name.toLowerCase() ===
              valid.toLowerCase(); }))
          return { ok: false, error: "duplicate-name" };
        pushUndo();
        var s = makeSheet({ name: valid || undefined });
        sheets.push(s); activeId = s.id;
        emit("sheet", s.id);
        return { ok: true, sheet: sheetView(s) };
      },
      // renameSheet: renames the sheet.
      renameSheet: function (id, name) {
        var s = sheetById(id);
        if (!s) return { ok: false, error: "unknown-id" };
        var valid = validateSheetName(name);
        if (!valid) return { ok: false, error: "bad-name" };
        if (sheets.some(function (other) {
            return other.id !== id &&
              other.name.toLowerCase() ===
                valid.toLowerCase(); }))
          return { ok: false, error: "duplicate-name" };
        pushUndo(); s.name = valid; emit("sheet", id);
        return { ok: true, sheet: sheetView(s) };
      },
      // deleteSheet: deletes the sheet.
      deleteSheet: function (id) {
        var at = -1;
        sheets.forEach(function (s, i) {
          if (s.id === id) at = i; });
        if (at < 0) return { ok: false, error: "unknown-id" };
        if (sheets.length <= 1)
          return { ok: false, error: "last-sheet" };
        pushUndo();
        sheets.splice(at, 1);
        if (activeId === id)
          activeId = sheets[Math.min(at,
            sheets.length - 1)].id;
        emit("sheet", id);
        return { ok: true };
      },
      // duplicateSheet: returns the duplicate sheet.
      duplicateSheet: function (id) {
        var s = sheetById(id);
        if (!s) return { ok: false, error: "unknown-id" };
        if (sheets.length >= MAX_SHEETS)
          return { ok: false, error: "sheets-full" };
        pushUndo();
        var copy = clone(s);
        copy.id = "sheet" + (++seq);
        var base = s.name.slice(0, MAX_NAME - 8), n = 2;
        copy.name = base + " copy";
        while (sheets.some(function (other) {
            return other.name === copy.name; }))
          copy.name = base + " copy " + (n++);
        sheets.push(copy); activeId = copy.id;
        emit("sheet", copy.id);
        return { ok: true, sheet: sheetView(copy) };
      },
      // setActiveSheet: sets the active sheet.
      setActiveSheet: function (id) {
        if (!sheetById(id))
          return { ok: false, error: "unknown-id" };
        activeId = id; emit("sheet", id);
        return { ok: true, sheet: model.activeSheet() };
      },

      // ---- cells ----
      setCell: function (address, input, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        if (!s) return { ok: false, error: "unknown-sheet" };
        var at = parseAddress(address);
        if (!at) return { ok: false, error: "bad-address" };
        var k = key(at.col, at.row);
        if (input === null || input === undefined ||
            input === "") {
          if (!s.cells[k]) return { ok: true, cleared: false };
          pushUndo(); delete s.cells[k];
          emit("cell", s.id);
          return { ok: true, cleared: true,
            cell: cellView(s, at.col, at.row) };
        }
        if (!s.cells[k] && totalCells() >= MAX_CELLS)
          return { ok: false, error: "cells-full" };
        var cell;
        if (typeof input === "number") {
          if (!isFinite(input))
            return { ok: false, error: "bad-number" };
          cell = { input: String(input), value: input,
            formula: null, format: "general" };
        } else if (typeof input === "boolean") {
          cell = { input: input ? "TRUE" : "FALSE",
            value: input, formula: null, format: "general" };
        } else if (typeof input === "string") {
          var text = input.slice(0, MAX_TEXT);
          if (text.charAt(0) === "=") {
            if (text.length > MAX_FORMULA)
              return { ok: false, error: "formula-too-long" };
            cell = { input: text, value: null,
              formula: text, format: "general" };
          } else if (/^-?[0-9]*\.?[0-9]+$/.test(
              text.replace(/^\s+|\s+$/g, "")) &&
              text.replace(/^\s+|\s+$/g, "") !== "") {
            cell = { input: text,
              value: parseFloat(text), formula: null,
              format: "general" };
          } else if (/^(true|false)$/i.test(text)) {
            cell = { input: text.toUpperCase(),
              value: /^true$/i.test(text), formula: null,
              format: "general" };
          } else {
            cell = { input: text, value: text,
              formula: null, format: "general" };
          }
        } else {
          return { ok: false, error: "bad-input" };
        }
        if (s.cells[k]) cell.format = s.cells[k].format;
        pushUndo();
        s.cells[k] = cell;
        s.selection = formatAddress(at.col, at.row);
        emit("cell", s.id);
        return { ok: true, cell: cellView(s, at.col, at.row) };
      },
      // getCell: returns the cell.
      getCell: function (address, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        var at = parseAddress(address);
        if (!s || !at) return null;
        return cellView(s, at.col, at.row);
      },
      // setCellFormat: sets the cell format.
      setCellFormat: function (address, format, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        var at = parseAddress(address);
        if (!s || !at)
          return { ok: false, error: "bad-address" };
        if (!inList(FORMATS, format))
          return { ok: false, error: "bad-format" };
        var k = key(at.col, at.row);
        if (!s.cells[k])
          return { ok: false, error: "empty-cell" };
        pushUndo(); s.cells[k].format = format;
        emit("cell", s.id);
        return { ok: true, cell: cellView(s, at.col, at.row) };
      },
      // range: returns the range.
      range: function (rangeText, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        var range = parseRange(rangeText);
        if (!s || !range) return null;
        var rows = [];
        for (var r = range.from.row; r <= range.to.row; r++) {
          var row = [];
          for (var c = range.from.col; c <= range.to.col; c++)
            row.push(cellView(s, c, r));
          rows.push(row);
        }
        return rows;
      },
      // clearRange: clears the range.
      clearRange: function (rangeText, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        var range = parseRange(rangeText);
        if (!s || !range)
          return { ok: false, error: "bad-range" };
        pushUndo();
        var cleared = 0;
        for (var r = range.from.row; r <= range.to.row; r++)
          for (var c = range.from.col; c <= range.to.col; c++)
            if (s.cells[key(c, r)]) {
              delete s.cells[key(c, r)]; cleared++;
            }
        emit("cell", s.id);
        return { ok: true, cleared: cleared };
      },
      // copyRange: copies the range.
      copyRange: function (rangeText, destAddress, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        var range = parseRange(rangeText);
        var dest = parseAddress(destAddress);
        if (!s || !range || !dest)
          return { ok: false, error: "bad-range" };
        var dCol = dest.col - range.from.col;
        var dRow = dest.row - range.from.row;
        var writes = [];
        for (var r = range.from.row; r <= range.to.row; r++)
          for (var c = range.from.col; c <= range.to.col; c++) {
            var cell = s.cells[key(c, r)];
            if (!cell) continue;
            var nc = c + dCol, nr = r + dRow;
            if (nc < 0 || nc >= MAX_COL || nr < 0 ||
                nr >= MAX_ROW)
              return { ok: false, error: "out-of-bounds" };
            var copy = clone(cell);
            if (copy.formula) {
              copy.formula = rewriteFormula(copy.formula,
                function (at, colLock, rowLock) {
                  var moved = {
                    col: colLock ? at.col : at.col + dCol,
                    row: rowLock ? at.row : at.row + dRow };
                  return (moved.col < 0 ||
                    moved.col >= MAX_COL || moved.row < 0 ||
                    moved.row >= MAX_ROW) ? null : moved;
                });
              copy.input = copy.formula;
            }
            writes.push({ col: nc, row: nr, cell: copy });
          }
        pushUndo();
        writes.forEach(function (w) {
          s.cells[key(w.col, w.row)] = w.cell; });
        emit("cell", s.id);
        return { ok: true, copied: writes.length };
      },
      // sortRange: sorts the range.
      sortRange: function (rangeText, byCol, descending,
          sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        var range = parseRange(rangeText);
        if (!s || !range)
          return { ok: false, error: "bad-range" };
        var col = num(byCol) === null ? range.from.col :
          clamp(Math.round(byCol), range.from.col,
            range.to.col);
        var rows = [];
        for (var r = range.from.row; r <= range.to.row; r++) {
          var rowCells = [];
          for (var c = range.from.col; c <= range.to.col; c++)
            rowCells.push(s.cells[key(c, r)] ?
              clone(s.cells[key(c, r)]) : null);
          var sortCell = s.cells[key(col, r)];
          rows.push({ cells: rowCells,
            value: computedValue(s, sortCell) });
        }
        rows.sort(function (a, b) {
          var av = a.value, bv = b.value;
          if (av === null && bv === null) return 0;
          if (av === null) return 1; // blanks last
          if (bv === null) return -1;
          var cmp = (typeof av === "number" &&
            typeof bv === "number") ? av - bv :
            String(av).localeCompare(String(bv));
          return descending ? -cmp : cmp;
        });
        pushUndo();
        rows.forEach(function (row, i) {
          var rr = range.from.row + i;
          row.cells.forEach(function (cell, j) {
            var cc = range.from.col + j;
            if (cell) s.cells[key(cc, rr)] = cell;
            else delete s.cells[key(cc, rr)];
          });
        });
        emit("cell", s.id);
        return { ok: true, rows: rows.length };
      },
      // insertRows: inserts the rows.
      insertRows: function (atRow, count, sheetId) {
        return shiftAxis(sheetId, "row", atRow, count, 1);
      },
      // deleteRows: deletes the rows.
      deleteRows: function (atRow, count, sheetId) {
        return shiftAxis(sheetId, "row", atRow, count, -1);
      },
      // insertCols: inserts the cols.
      insertCols: function (atCol, count, sheetId) {
        return shiftAxis(sheetId, "col", atCol, count, 1);
      },
      // deleteCols: deletes the cols.
      deleteCols: function (atCol, count, sheetId) {
        return shiftAxis(sheetId, "col", atCol, count, -1);
      },
      // setFrozen: sets the frozen.
      setFrozen: function (rows, cols, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        if (!s) return { ok: false, error: "unknown-sheet" };
        s.frozenRows = clamp(Math.round(num(rows) || 0), 0, 20);
        s.frozenCols = clamp(Math.round(num(cols) || 0), 0, 20);
        emit("sheet", s.id);
        return { ok: true, sheet: sheetView(s) };
      },
      // setColWidth: sets the col width.
      setColWidth: function (col, width, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        if (!s || num(col) === null || num(width) === null)
          return { ok: false, error: "bad-width" };
        var c = clamp(Math.round(col), 0, MAX_COL - 1);
        s.colWidths[c] = clamp(Math.round(width), 24, 600);
        emit("sheet", s.id);
        return { ok: true, col: c, width: s.colWidths[c] };
      },
      // find: finds an entry by id.
      find: function (query) {
        var q = clean(query, 200);
        if (!q) return [];
        var needle = q.toLowerCase(), out = [];
        sheets.forEach(function (s) {
          Object.keys(s.cells).forEach(function (k) {
            var cell = s.cells[k];
            if (String(cell.input).toLowerCase()
                .indexOf(needle) >= 0 && out.length < 500) {
              var parts = k.split(",");
              out.push({ sheetId: s.id, sheetName: s.name,
                address: formatAddress(+parts[0], +parts[1]),
                input: cell.input });
            }
          });
        });
        return out;
      },

      // ---- CSV ----
      exportCsv: function (sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        if (!s) return null;
        var view = sheetView(s);
        if (view.maxRow < 0) return "";
        var lines = [];
        for (var r = 0; r <= view.maxRow; r++) {
          var fields = [];
          for (var c = 0; c <= view.maxCol; c++) {
            var cell = s.cells[key(c, r)];
            var value = computedValue(s, cell);
            var text = value === null ? "" : String(value);
            if (/[",\n]/.test(text))
              text = "\"" + text.replace(/"/g, "\"\"") + "\"";
            fields.push(text);
          }
          lines.push(fields.join(","));
        }
        return lines.join("\n");
      },
      // importCsv: imports the csv.
      importCsv: function (csv, sheetId) {
        var s = sheetId ? sheetById(sheetId) : active();
        if (!s || typeof csv !== "string")
          return { ok: false, error: "bad-csv" };
        var rows = parseCsv(csv.slice(0, 1000000));
        if (!rows) return { ok: false, error: "bad-csv" };
        if (rows.length > MAX_ROW)
          return { ok: false, error: "too-many-rows" };
        pushUndo();
        var written = 0;
        rows.forEach(function (row, r) {
          row.forEach(function (field, c) {
            if (c >= MAX_COL || field === "") return;
            var isNumber = /^-?[0-9]*\.?[0-9]+$/
              .test(field);
            s.cells[key(c, r)] = { input: field,
              value: isNumber ? parseFloat(field) : field,
              formula: null, format: "general" };
            written++;
          });
        });
        emit("cell", s.id);
        return { ok: true, rows: rows.length,
          cells: written };
      },

      // ---- save seam / undo / snapshot ----
      stats: function () {
        var formulas = 0, errors = 0;
        sheets.forEach(function (s) {
          Object.keys(s.cells).forEach(function (k) {
            var cell = s.cells[k];
            if (cell.formula) {
              formulas++;
              if (isErrorValue(computedValue(s, cell)))
                errors++;
            }
          });
        });
        return { sheets: sheets.length,
          cells: totalCells(), formulas: formulas,
          errors: errors, dirty: dirty, savedMs: savedMs };
      },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "sheet-save",
          title: title, sheets: sheets.length,
          cells: totalCells(),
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
      requestExport: function (format) {
        var f = String(format || "csv").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        return { ok: true, intent: { type: "sheet-export",
          format: f, title: title,
          content: f === "csv" ? model.exportCsv() : null } };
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
        dirty = true; emit("undo", null);
        return { ok: true, cells: totalCells() };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, cells: totalCells() };
      },
      // view: builds the read-only view of the current state.
      // UI: spreadsheet surface descriptor/view.
      view: function () {
        return { title: title, sheets: model.sheets(),
          activeSheet: model.activeSheet(),
          stats: model.stats(), canUndo: model.canUndo(),
          canRedo: model.canRedo() };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var s = state(); s.savedMs = savedMs; return s;
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !(snap.sheets instanceof Array) ||
            !snap.sheets.length)
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [];
        var nextSheets = [];
        snap.sheets.slice(0, MAX_SHEETS).forEach(
          function (raw, i) {
            if (!raw || typeof raw !== "object") {
              errors.push("bad-sheet:" + i); return;
            }
            var s = makeSheet(raw);
            if (nextSheets.some(function (other) {
                return other.id === s.id; }))
              s.id = "sheet" + (++seq);
            var cells = raw.cells || {};
            Object.keys(cells).forEach(function (k) {
              var parts = k.split(",");
              var col = +parts[0], row = +parts[1];
              var cell = cells[k];
              if (!(col >= 0 && col < MAX_COL && row >= 0 &&
                  row < MAX_ROW) || !cell ||
                  typeof cell !== "object") {
                errors.push("bad-cell:" + i + ":" + k);
                return;
              }
              var input = typeof cell.input === "string" ?
                cell.input.slice(0, MAX_TEXT) : "";
              s.cells[key(col, row)] = { input: input,
                value: (typeof cell.value === "number" ||
                  typeof cell.value === "string" ||
                  typeof cell.value === "boolean") ?
                  cell.value : null,
                formula: typeof cell.formula === "string" &&
                  cell.formula.charAt(0) === "=" ?
                  cell.formula.slice(0, MAX_FORMULA) : null,
                format: inList(FORMATS, cell.format) ?
                  cell.format : "general" };
            });
            s.colWidths = (raw.colWidths &&
              typeof raw.colWidths === "object") ?
              clone(raw.colWidths) : {};
            s.rowHeights = (raw.rowHeights &&
              typeof raw.rowHeights === "object") ?
              clone(raw.rowHeights) : {};
            nextSheets.push(s);
          });
        if (errors.length || !nextSheets.length) {
          applyState(prior);
          return { ok: false, errors: errors.length ?
            errors : ["no-sheets"] };
        }
        title = clean(snap.title, 200) || title;
        sheets = nextSheets;
        activeId = sheetById(snap.activeId) ? snap.activeId :
          sheets[0].id;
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

    // shiftAxis: returns the shift axis.
    function shiftAxis(sheetId, axis, at, count, direction) {
      var s = sheetId ? sheetById(sheetId) : active();
      if (!s) return { ok: false, error: "unknown-sheet" };
      var limit = axis === "row" ? MAX_ROW : MAX_COL;
      var start = Math.round(num(at) === null ? -1 : at);
      var n = clamp(Math.round(num(count) || 1), 1, 1000);
      if (start < 0 || start >= limit)
        return { ok: false, error: "bad-index" };
      pushUndo();
      var next = {};
      Object.keys(s.cells).forEach(function (k) {
        var parts = k.split(",");
        var col = +parts[0], row = +parts[1];
        var pos = axis === "row" ? row : col;
        if (direction < 0 && pos >= start && pos < start + n)
          return; // deleted band
        var moved = pos;
        if (direction > 0 && pos >= start) moved = pos + n;
        if (direction < 0 && pos >= start + n) moved = pos - n;
        var nc = axis === "row" ? col : moved;
        var nr = axis === "row" ? moved : row;
        if (nc >= MAX_COL || nr >= MAX_ROW) return;
        var cell = clone(s.cells[k]);
        if (cell.formula) {
          cell.formula = rewriteFormula(cell.formula,
            function (ref) {
              var p = axis === "row" ? ref.row : ref.col;
              if (direction < 0 && p >= start &&
                  p < start + n) return null;
              var mp = p;
              if (direction > 0 && p >= start) mp = p + n;
              if (direction < 0 && p >= start + n) mp = p - n;
              return axis === "row" ?
                { col: ref.col, row: mp } :
                { col: mp, row: ref.row };
            });
          cell.input = cell.formula;
        }
        next[key(nc, nr)] = cell;
      });
      s.cells = next;
      emit("cell", s.id);
      return { ok: true, axis: axis, at: start, count: n };
    }
    // parseCsv: parses the csv.
    function parseCsv(text) {
      var rows = [], row = [], field = "", quoted = false;
      for (var i = 0; i < text.length; i++) {
        var c = text.charAt(i);
        if (quoted) {
          if (c === "\"") {
            if (text.charAt(i + 1) === "\"") {
              field += "\""; i++;
            } else quoted = false;
          } else field += c;
        } else if (c === "\"" && field === "") {
          quoted = true;
        } else if (c === ",") {
          row.push(field); field = "";
        } else if (c === "\n" || c === "\r") {
          if (c === "\r" && text.charAt(i + 1) === "\n") i++;
          row.push(field); field = "";
          rows.push(row); row = [];
        } else field += c;
      }
      if (quoted) return null;
      if (field !== "" || row.length) {
        row.push(field); rows.push(row);
      }
      return rows;
    }

    var initial = opts.sheets instanceof Array &&
      opts.sheets.length ? opts.sheets : [{ name: "Sheet1" }];
    initial.slice(0, MAX_SHEETS).forEach(function (raw) {
      var s = makeSheet(raw);
      sheets.push(s);
      if (raw && raw.cells) {
        var snapCells = raw.cells;
        Object.keys(snapCells).forEach(function (addr) {
          var at = parseAddress(addr);
          if (at) {
            var wasActive = activeId;
            activeId = s.id;
            model.setCell(addr, snapCells[addr], s.id);
            activeId = wasActive;
          }
        });
      }
    });
    activeId = sheets[0].id;
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createSpreadsheet: createSpreadsheet,
    parseAddress: parseAddress,
    formatAddress: formatAddress, parseRange: parseRange,
    FORMATS: FORMATS.slice(0),
    FUNCTIONS: FUNCTIONS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SpreadsheetModel;
if (typeof globalThis !== "undefined")
  globalThis.SpreadsheetModel = SpreadsheetModel;
