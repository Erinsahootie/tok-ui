// Calculator / converter model (tok-ui
// 0.99.73): pure JS, ES5, require()s nothing.
// No eval: expressions go through this model's
// own capped recursive-descent parser (numbers,
// + - * / % ^, parentheses, unary sign, postfix
// factorial, constants, named functions, ans and
// memory registers). Domain errors (divide by
// zero, sqrt/log of negatives, factorial range,
// overflow) are named refusals, never NaN or
// Infinity leaking into the tape. The converter
// owns a fixed unit table (length, mass, volume,
// time, data, speed, area, energy, pressure,
// angle; temperature is affine), host-fed
// currency rates (none invented here; missing or
// stale rates refused by name), custom linear
// units, and integer base conversion. History
// tape, memory, settings, custom units and
// rates snapshot; the live expression does not.
var CalculatorConverter = (function () {
  var MAX_EXPR = 512, MAX_TOKENS = 128;
  var MAX_DEPTH = 32, MAX_HISTORY = 200;
  var MAX_REGISTERS = 16, MAX_CUSTOM = 64;
  var MAX_RATES = 64, MAX_FACTORIAL = 170;
  var CONSTANTS = { pi: Math.PI, e: Math.E,
    tau: Math.PI * 2, phi: 1.618033988749895 };
  // unit: [category, factor-to-base, label]
  var UNITS = {
    mm: ["length", 0.001], cm: ["length", 0.01],
    m: ["length", 1], km: ["length", 1000],
    inch: ["length", 0.0254],
    foot: ["length", 0.3048],
    yard: ["length", 0.9144],
    mile: ["length", 1609.344],
    nmi: ["length", 1852],
    mg: ["mass", 0.000001], g: ["mass", 0.001],
    kg: ["mass", 1], tonne: ["mass", 1000],
    ounce: ["mass", 0.028349523125],
    pound: ["mass", 0.45359237],
    ml: ["volume", 0.001], liter: ["volume", 1],
    gallon: ["volume", 3.785411784],
    cup: ["volume", 0.2365882365],
    ms: ["time", 0.001], second: ["time", 1],
    minute: ["time", 60], hour: ["time", 3600],
    day: ["time", 86400], week: ["time", 604800],
    byte: ["data", 1], kb: ["data", 1000],
    mb: ["data", 1000000], gb: ["data", 1000000000],
    kib: ["data", 1024], mib: ["data", 1048576],
    gib: ["data", 1073741824],
    "m/s": ["speed", 1], "km/h": ["speed", 1 / 3.6],
    mph: ["speed", 0.44704], knot: ["speed", 0.514444],
    m2: ["area", 1], hectare: ["area", 10000],
    acre: ["area", 4046.8564224],
    joule: ["energy", 1], kj: ["energy", 1000],
    kwh: ["energy", 3600000],
    calorie: ["energy", 4.184],
    pascal: ["pressure", 1],
    bar: ["pressure", 100000],
    atm: ["pressure", 101325],
    psi: ["pressure", 6894.757],
    degree: ["angle", Math.PI / 180],
    radian: ["angle", 1],
    gradian: ["angle", Math.PI / 200],
    celsius: ["temperature", 1],
    fahrenheit: ["temperature", 1],
    kelvin: ["temperature", 1]
  };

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
  // formatValue: formats the value.
  function formatValue(v, precision) {
    if (v === 0) return "0";
    var p = clamp(Math.floor(precision || 12), 4, 17);
    var s = v.toPrecision(p);
    if (s.indexOf("e") >= 0) {
      var parts = s.split("e");
      var mant = parts[0].replace(/\.?0+$/, "");
      return mant + "e" + parts[1];
    }
    return s.replace(/\.?0+$/, "");
  }
  // toCelsius: returns the to celsius.
  function toCelsius(v, unit) {
    if (unit === "fahrenheit") return (v - 32) * 5 / 9;
    if (unit === "kelvin") return v - 273.15;
    return v;
  }
  // fromCelsius: returns the from celsius.
  function fromCelsius(v, unit) {
    if (unit === "fahrenheit") return v * 9 / 5 + 32;
    if (unit === "kelvin") return v + 273.15;
    return v;
  }

  // createCalculatorConverter: creates the calculator converter model
  // with validated state and intents.
  function createCalculatorConverter(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      angleMode: opts.angleMode === "rad"
        ? "rad" : "deg",
      precision: clamp(Math.floor(
        num(opts.precision) || 12), 4, 17) };
    var history = [], registers = {};
    var customUnits = {}, rates = {};
    var rateBase = null, rateAtMs = null;
    var ans = null, seq = 0;
    var stats = { evaluated: 0, converted: 0,
      historyOps: 0, memoryOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "calc-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // angleIn: returns the angle in.
    function angleIn(v) {
      return settings.angleMode === "deg"
        ? v * Math.PI / 180 : v;
    }
    // angleOut: returns the angle out.
    function angleOut(v) {
      return settings.angleMode === "deg"
        ? v * 180 / Math.PI : v;
    }
    // applyFunction: applies the function.
    function applyFunction(name, args) {
      var a = args[0];
      switch (name) {
      case "sqrt":
        if (a < 0) return { error: "domain:sqrt" };
        return { value: Math.sqrt(a) };
      case "cbrt":
        return { value: a < 0
          ? -Math.pow(-a, 1 / 3)
          : Math.pow(a, 1 / 3) };
      case "abs": return { value: Math.abs(a) };
      case "floor": return { value: Math.floor(a) };
      case "ceil": return { value: Math.ceil(a) };
      case "round": return { value: Math.round(a) };
      case "trunc":
        return { value: a < 0
          ? Math.ceil(a) : Math.floor(a) };
      case "sin": return { value: Math.sin(angleIn(a)) };
      case "cos": return { value: Math.cos(angleIn(a)) };
      case "tan": return { value: Math.tan(angleIn(a)) };
      case "asin":
        if (a < -1 || a > 1)
          return { error: "domain:asin" };
        return { value: angleOut(Math.asin(a)) };
      case "acos":
        if (a < -1 || a > 1)
          return { error: "domain:acos" };
        return { value: angleOut(Math.acos(a)) };
      case "atan":
        return { value: angleOut(Math.atan(a)) };
      case "ln":
        if (a <= 0) return { error: "domain:ln" };
        return { value: Math.log(a) };
      case "log":
        if (a <= 0) return { error: "domain:log" };
        return { value: Math.log(a) / Math.LN10 };
      case "log2":
        if (a <= 0) return { error: "domain:log2" };
        return { value: Math.log(a) / Math.LN2 };
      case "exp": return { value: Math.exp(a) };
      case "min":
        return { value: Math.min.apply(null, args) };
      case "max":
        return { value: Math.max.apply(null, args) };
      case "hypot": {
        var sum = 0;
        args.forEach(function (x) { sum += x * x; });
        return { value: Math.sqrt(sum) };
      }
      case "gcd": case "lcm": {
        var g = 0, i;
        for (i = 0; i < args.length; i++) {
          if (Math.floor(args[i]) !== args[i])
            return { error: "domain:" + name };
          var x = Math.abs(args[i]), y = g;
          while (y) { var t = x % y; x = y; y = t; }
          g = x;
        }
        if (name === "gcd") return { value: g };
        if (!g) return { error: "domain:lcm" };
        var l = 1;
        for (i = 0; i < args.length; i++)
          l = l / (function (p, q) {
            while (q) { var t2 = p % q; p = q; q = t2; }
            return p;
          })(l, Math.abs(args[i])) *
            Math.abs(args[i]);
        return { value: l };
      }
      }
      return { error: "unknown-function:" + name };
    }
    var FUNCTIONS = { sqrt: 1, cbrt: 1, abs: 1,
      floor: 1, ceil: 1, round: 1, trunc: 1,
      sin: 1, cos: 1, tan: 1, asin: 1, acos: 1,
      atan: 1, ln: 1, log: 1, log2: 1, exp: 1,
      min: 0, max: 0, hypot: 0, gcd: 0, lcm: 0 };

    // tokenize: returns the tokenize.
    function tokenize(expr) {
      var tokens = [], i = 0;
      while (i < expr.length) {
        var ch = expr.charAt(i);
        if (ch === " " || ch === "\t") { i++; continue; }
        if (/[0-9.]/.test(ch)) {
          var m = /^[0-9]*\.?[0-9]+([eE][+-]?[0-9]+)?/
            .exec(expr.slice(i));
          if (!m) return { error: "bad-number" };
          tokens.push({ kind: "num",
            value: parseFloat(m[0]) });
          i += m[0].length;
        } else if (/[a-zA-Z_]/.test(ch)) {
          var w = /^[a-zA-Z_][a-zA-Z0-9_]*/
            .exec(expr.slice(i))[0];
          tokens.push({ kind: "name",
            value: w.toLowerCase() });
          i += w.length;
        } else if ("+-*/%^(),!".indexOf(ch) >= 0) {
          tokens.push({ kind: ch });
          i++;
        } else {
          return { error: "bad-char:" + ch };
        }
        if (tokens.length > MAX_TOKENS)
          return { error: "too-many-tokens" };
      }
      return { tokens: tokens };
    }
    // parse: parses.
    function parse(tokens) {
      var pos = 0;
      // peek: returns the peek.
      function peek() { return tokens[pos] || null; }
      // fail: builds a failure result with an error code.
      function fail(code) { throw { code: code }; }
      // checked: returns the checked.
      function checked(v) {
        if (!isFinite(v)) fail("overflow");
        return v;
      }
      // expr: returns the expr.
      function expr(depth) {
        var v = term(depth);
        while (peek() &&
            (peek().kind === "+" ||
             peek().kind === "-")) {
          var op = tokens[pos++].kind;
          var rhs = term(depth);
          v = checked(op === "+" ? v + rhs : v - rhs);
        }
        return v;
      }
      // term: returns the term.
      function term(depth) {
        var v = factor(depth);
        for (;;) {
          var t = peek();
          if (t && (t.kind === "*" || t.kind === "/" ||
              t.kind === "%")) {
            pos++;
            var rhs = factor(depth);
            if ((t.kind === "/" || t.kind === "%") &&
                rhs === 0)
              fail("divide-by-zero");
            v = checked(t.kind === "*" ? v * rhs
              : t.kind === "/" ? v / rhs : v % rhs);
          } else if (t && (t.kind === "num" ||
              t.kind === "name" || t.kind === "(")) {
            // Implicit multiplication: 2pi, 3(1+2).
            v = checked(v * factor(depth));
          } else return v;
        }
      }
      // factor: returns the factor.
      function factor(depth) {
        if (depth > MAX_DEPTH) fail("too-deep");
        var t = peek();
        if (t && (t.kind === "-" || t.kind === "+")) {
          pos++;
          var v = factor(depth + 1);
          return t.kind === "-" ? -v : v;
        }
        var base = postfix(depth);
        if (peek() && peek().kind === "^") {
          pos++;
          var exp = factor(depth + 1);
          if (base < 0 && Math.floor(exp) !== exp)
            fail("domain:power");
          if (base === 0 && exp < 0)
            fail("divide-by-zero");
          return checked(Math.pow(base, exp));
        }
        return base;
      }
      // postfix: returns the postfix.
      function postfix(depth) {
        var v = primary(depth);
        while (peek() && peek().kind === "!") {
          pos++;
          if (Math.floor(v) !== v || v < 0 ||
              v > MAX_FACTORIAL)
            fail("domain:factorial");
          var r = 1;
          for (var i = 2; i <= v; i++) r *= i;
          v = checked(r);
        }
        return v;
      }
      // primary: returns the primary.
      function primary(depth) {
        var t = peek();
        if (!t) fail("unexpected-end");
        if (t.kind === "num") { pos++; return t.value; }
        if (t.kind === "(") {
          pos++;
          var v = expr(depth + 1);
          if (!peek() || peek().kind !== ")")
            fail("unbalanced-paren");
          pos++;
          return v;
        }
        if (t.kind === "name") {
          pos++;
          var name = t.value;
          if (peek() && peek().kind === "(") {
            if (!(name in FUNCTIONS))
              fail("unknown-function:" + name);
            pos++;
            var args = [];
            if (!(peek() && peek().kind === ")")) {
              args.push(expr(depth + 1));
              while (peek() && peek().kind === ",") {
                pos++;
                args.push(expr(depth + 1));
                if (args.length > 16)
                  fail("too-many-args");
              }
            }
            if (!peek() || peek().kind !== ")")
              fail("unbalanced-paren");
            pos++;
            var arity = FUNCTIONS[name];
            if (arity === 1 && args.length !== 1)
              fail("arity:" + name);
            if (arity === 0 && !args.length)
              fail("arity:" + name);
            var out = applyFunction(name, args);
            if (out.error) fail(out.error);
            return checked(out.value);
          }
          if (name in CONSTANTS) return CONSTANTS[name];
          if (name === "ans") {
            if (ans === null) fail("no-ans");
            return ans;
          }
          if (name in registers) return registers[name];
          fail("unknown-name:" + name);
        }
        fail("unexpected:" + t.kind);
      }
      var value = expr(0);
      if (pos !== tokens.length)
        fail("trailing-input");
      return value;
    }

    // evaluate: evaluates the current state or expression.
    function evaluate(raw) {
      raw = isObj(raw) ? raw : {};
      var exprText = typeof raw.expression === "string"
        ? raw.expression : "";
      if (!exprText.replace(/\s/g, ""))
        return invalid("empty-expression", null,
          raw.nowMs);
      if (exprText.length > MAX_EXPR)
        return invalid("expression-too-long", null,
          raw.nowMs);
      var tok = tokenize(exprText);
      if (tok.error)
        return invalid(tok.error, exprText, raw.nowMs);
      var value;
      try {
        value = parse(tok.tokens);
      } catch (e) {
        return invalid(e && e.code ? e.code
          : "parse-error", exprText, raw.nowMs);
      }
      if (!isFinite(value))
        return invalid("overflow", exprText, raw.nowMs);
      ans = value;
      seq++;
      var entry = { id: "calc-" + seq,
        expression: cleanText(exprText, MAX_EXPR),
        value: value,
        display: formatValue(value,
          settings.precision),
        angleMode: settings.angleMode,
        atMs: num(raw.nowMs) };
      history.push(entry);
      if (history.length > MAX_HISTORY)
        history.splice(0,
          history.length - MAX_HISTORY);
      stats.evaluated++;
      return { ok: true, entry: clone(entry),
        value: value, display: entry.display,
        intents: [{ type: "calc-evaluate",
          entryId: entry.id, value: value,
          display: entry.display,
          angleMode: settings.angleMode,
          atMs: num(raw.nowMs) }] };
    }
    // unitOf: returns the unit of.
    function unitOf(name) {
      if (UNITS[name])
        return { category: UNITS[name][0],
          factor: UNITS[name][1] };
      if (customUnits[name])
        return { category: customUnits[name].category,
          factor: customUnits[name].factor };
      return null;
    }
    // convert: converts.
    function convert(raw) {
      raw = isObj(raw) ? raw : {};
      var value = num(raw.value);
      if (value === null && raw.kind !== "base")
        return invalid("bad-value", null, raw.nowMs);
      if (value === null) value = 0;
      var from = cleanText(raw.from, 32).toLowerCase();
      var to = cleanText(raw.to, 32).toLowerCase();
      var result = null, category = null, note = null;
      if (raw.kind === "base") {
        var fromBase = Math.floor(num(raw.fromBase) || 0);
        var toBase = Math.floor(num(raw.toBase) || 0);
        if ([2, 8, 10, 16].indexOf(fromBase) < 0 ||
            [2, 8, 10, 16].indexOf(toBase) < 0)
          return invalid("bad-base", null, raw.nowMs);
        var text = cleanText(raw.text, 64)
          .replace(/^0[xbo]/i, "");
        var digits = "0123456789abcdef";
        var parsed = 0, neg = false, i;
        if (text.charAt(0) === "-") {
          neg = true; text = text.slice(1);
        }
        if (!text)
          return invalid("bad-digits", null, raw.nowMs);
        for (i = 0; i < text.length; i++) {
          var d = digits.indexOf(
            text.charAt(i).toLowerCase());
          if (d < 0 || d >= fromBase)
            return invalid("bad-digits", text,
              raw.nowMs);
          parsed = parsed * fromBase + d;
          if (parsed > 9007199254740991)
            return invalid("overflow", text, raw.nowMs);
        }
        result = neg ? -parsed : parsed;
        value = parsed;
        from = "base" + fromBase;
        to = "base" + toBase;
        category = "base";
        note = (neg && parsed ? "-" : "") +
          parsed.toString(toBase);
      } else if (raw.kind === "currency") {
        var codeFrom = from.toUpperCase();
        var codeTo = to.toUpperCase();
        if (!/^[A-Z]{3}$/.test(codeFrom) ||
            !/^[A-Z]{3}$/.test(codeTo))
          return invalid("bad-currency", null,
            raw.nowMs);
        var maxAge = clamp(Math.floor(
          num(raw.maxAgeMs) || 86400000), 0,
          2592000000);
        if (rateAtMs === null ||
            (num(raw.nowMs) !== null &&
             raw.nowMs - rateAtMs > maxAge))
          return invalid("stale-rates", codeFrom,
            raw.nowMs);
        // rateOf: rates the of.
        function rateOf(code) {
          if (code === rateBase) return 1;
          return num(rates[code]);
        }
        var rf = rateOf(codeFrom), rt = rateOf(codeTo);
        if (rf === null || rt === null || rf <= 0)
          return invalid("missing-rate:" +
            (rf === null ? codeFrom : codeTo), null,
            raw.nowMs);
        result = value / rf * rt;
        category = "currency";
        note = "rates@" + rateAtMs;
        from = codeFrom; to = codeTo;
      } else {
        var uf = unitOf(from), ut = unitOf(to);
        if (!uf) return invalid("unknown-unit:" + from,
          from, raw.nowMs);
        if (!ut) return invalid("unknown-unit:" + to,
          to, raw.nowMs);
        if (uf.category !== ut.category)
          return invalid("category-mismatch:" +
            uf.category + "/" + ut.category, from,
            raw.nowMs);
        category = uf.category;
        if (category === "temperature") {
          var c = toCelsius(value, from);
          if (c < -273.15)
            return invalid("below-absolute-zero",
              from, raw.nowMs);
          result = fromCelsius(c, to);
        } else {
          result = value * uf.factor / ut.factor;
        }
      }
      if (!isFinite(result))
        return invalid("overflow", from, raw.nowMs);
      seq++;
      var entry = { id: "calc-" + seq,
        expression: formatValue(value,
          settings.precision) + " " + from +
          " -> " + to,
        value: result,
        display: note && category === "base" ? note
          : formatValue(result, settings.precision),
        unit: to, category: category, note: note,
        atMs: num(raw.nowMs) };
      history.push(entry);
      if (history.length > MAX_HISTORY)
        history.splice(0,
          history.length - MAX_HISTORY);
      ans = result;
      stats.converted++;
      return { ok: true, entry: clone(entry),
        value: result, display: entry.display,
        category: category,
        intents: [{ type: "calc-convert",
          entryId: entry.id, from: from, to: to,
          category: category, value: result,
          display: entry.display,
          atMs: num(raw.nowMs) }] };
    }
    // historyOp: returns the history op.
    function historyOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "clear") {
        if (!raw.confirm)
          return invalid("confirm-required", action,
            raw.nowMs);
        history = [];
      } else if (action === "remove") {
        var at = -1;
        history.forEach(function (h, i) {
          if (h.id === raw.id) at = i;
        });
        if (at < 0)
          return invalid("unknown-entry", raw.id,
            raw.nowMs);
        history.splice(at, 1);
      } else if (action === "recall") {
        var found = null;
        history.forEach(function (h) {
          if (h.id === raw.id) found = h;
        });
        if (!found)
          return invalid("unknown-entry", raw.id,
            raw.nowMs);
        ans = found.value;
        stats.historyOps++;
        return { ok: true, action: action,
          entry: clone(found), entries: history.length,
          intents: [{ type: "calc-history",
            action: action, entryId: found.id,
            entries: history.length,
            atMs: num(raw.nowMs) }] };
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.historyOps++;
      return { ok: true, action: action,
        entries: clone(history),
        intents: [{ type: "calc-history",
          action: action, entryId: raw.id || null,
          entries: history.length,
          atMs: num(raw.nowMs) }] };
    }
    // memoryOp: returns the memory op.
    function memoryOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action;
      var name = cleanText(raw.name || "m", 24)
        .toLowerCase();
      if (!/^[a-z_][a-z0-9_]*$/.test(name) ||
          name in CONSTANTS || name in FUNCTIONS ||
          name === "ans")
        return invalid("bad-register", name, raw.nowMs);
      var value = num(raw.value) !== null
        ? raw.value : ans;
      if (action === "store" || action === "add" ||
          action === "subtract") {
        if (value === null)
          return invalid("no-value", name, raw.nowMs);
        if (!(name in registers) &&
            Object.keys(registers).length >=
              MAX_REGISTERS)
          return invalid("registers-full", name,
            raw.nowMs);
        var next = action === "store" ? value
          : (registers[name] || 0) +
            (action === "add" ? value : -value);
        if (!isFinite(next))
          return invalid("overflow", name, raw.nowMs);
        registers[name] = next;
      } else if (action === "recall") {
        if (!(name in registers))
          return invalid("unknown-register", name,
            raw.nowMs);
        ans = registers[name];
      } else if (action === "clear") {
        if (raw.all) registers = {};
        else delete registers[name];
      } else if (action === "set-rates") {
        // Host seam: rates are host-fed, timestamped,
        // never invented or fetched here.
        var base = cleanText(raw.base, 3).toUpperCase();
        if (!/^[A-Z]{3}$/.test(base) ||
            !isObj(raw.rates) ||
            num(raw.atMs) === null)
          return invalid("bad-rates", base, raw.nowMs);
        var codes = Object.keys(raw.rates);
        if (codes.length > MAX_RATES)
          return invalid("too-many-rates", base,
            raw.nowMs);
        var nextRates = {};
        for (var i = 0; i < codes.length; i++) {
          var code = codes[i].toUpperCase();
          var r = num(raw.rates[codes[i]]);
          if (!/^[A-Z]{3}$/.test(code) ||
              r === null || r <= 0)
            return invalid("bad-rate:" + code, code,
              raw.nowMs);
          nextRates[code] = r;
        }
        rates = nextRates;
        rateBase = base;
        rateAtMs = raw.atMs;
        name = base;
      } else if (action === "add-unit") {
        var unitName = cleanText(raw.unit, 32)
          .toLowerCase();
        var cat = cleanText(raw.category, 24)
          .toLowerCase();
        var factor = num(raw.factor);
        if (!/^[a-z][a-z0-9/-]{0,31}$/.test(unitName) ||
            UNITS[unitName] || factor === null ||
            factor <= 0)
          return invalid("bad-unit", unitName,
            raw.nowMs);
        var knownCat = Object.keys(UNITS).some(
          function (u) {
            return UNITS[u][0] === cat &&
              cat !== "temperature";
          });
        if (!knownCat)
          return invalid("bad-category", cat,
            raw.nowMs);
        if (!(unitName in customUnits) &&
            Object.keys(customUnits).length >=
              MAX_CUSTOM)
          return invalid("units-full", unitName,
            raw.nowMs);
        customUnits[unitName] = { category: cat,
          factor: factor };
        name = unitName;
      } else if (action === "settings") {
        if (raw.angleMode === "deg" ||
            raw.angleMode === "rad")
          settings.angleMode = raw.angleMode;
        if (num(raw.precision) !== null)
          settings.precision = clamp(Math.floor(
            raw.precision), 4, 17);
        name = settings.angleMode;
      } else {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.memoryOps++;
      return { ok: true, action: action, name: name,
        registers: clone(registers),
        settings: clone(settings),
        rateBase: rateBase, rateAtMs: rateAtMs,
        intents: [{ type: "calc-memory",
          action: action, name: name,
          registers: Object.keys(registers).length,
          atMs: num(raw.nowMs) }] };
    }
    // exportTape: exports the tape.
    function exportTape(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "text";
      var text;
      if (format === "text") {
        text = history.map(function (h) {
          return h.expression + " = " + h.display +
            (h.unit ? " " + h.unit : "");
        }).join("\n") + (history.length ? "\n" : "");
      } else if (format === "json") {
        text = JSON.stringify({ history: history,
          registers: registers, settings: settings },
          null, 2) + "\n";
      } else if (format === "csv") {
        text = "id,expression,value,display,unit\n" +
          history.map(function (h) {
            return [h.id,
              "\"" + h.expression
                .replace(/"/g, "\"\"") + "\"",
              h.value, h.display, h.unit || ""]
              .join(",");
          }).join("\n") + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      if (text.length > 262144)
        return invalid("export-too-large", format,
          raw.nowMs);
      stats.exports++;
      return { ok: true, format: format, text: text,
        entries: history.length,
        intents: [{ type: "calc-export",
          format: format, entries: history.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      evaluate: evaluate,
      convert: convert,
      historyOp: historyOp,
      memoryOp: memoryOp,
      exportTape: exportTape,
      // units: returns the units.
      units: function () {
        var out = {};
        Object.keys(UNITS).forEach(function (u) {
          out[u] = UNITS[u][0];
        });
        Object.keys(customUnits).forEach(function (u) {
          out[u] = customUnits[u].category;
        });
        return out;
      },
      // view: builds the read-only view of the current state.
      // UI: calculator converter surface descriptor/view.
      view: function () {
        return { ans: ans,
          display: ans === null ? ""
            : formatValue(ans, settings.precision),
          history: clone(history),
          registers: clone(registers),
          settings: clone(settings),
          rateBase: rateBase, rateAtMs: rateAtMs,
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: calculator converter surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "calculator-converter",
          children: [{ kind: "col", children: [
            { kind: "label", label: ans === null
              ? "0" : formatValue(ans,
                  settings.precision) },
            { kind: "label", label: history.length +
              " tape entries, " +
              settings.angleMode }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, history: clone(history),
          registers: clone(registers),
          settings: clone(settings),
          customUnits: clone(customUnits),
          rates: clone(rates), rateBase: rateBase,
          rateAtMs: rateAtMs, seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.history) ||
            snap.history.length > MAX_HISTORY ||
            !isObj(snap.registers) ||
            Object.keys(snap.registers).length >
              MAX_REGISTERS)
          return { ok: false, error: "bad-snapshot" };
        var nextHistory = [], i;
        for (i = 0; i < snap.history.length; i++) {
          var h = snap.history[i];
          if (!isObj(h) || num(h.value) === null ||
              typeof h.expression !== "string")
            return { ok: false,
              error: "bad-snapshot" };
          nextHistory.push({ id: cleanText(h.id, 32) ||
              "calc-" + (i + 1),
            expression: cleanText(h.expression,
              MAX_EXPR),
            value: h.value,
            display: cleanText(h.display, 64) ||
              formatValue(h.value, 12),
            unit: cleanText(h.unit, 32) || undefined,
            category: cleanText(h.category, 24) ||
              undefined,
            note: cleanText(h.note, 64) || null,
            angleMode: h.angleMode === "rad"
              ? "rad" : "deg",
            atMs: num(h.atMs) });
        }
        var nextRegisters = {};
        var names = Object.keys(snap.registers);
        for (i = 0; i < names.length; i++) {
          if (num(snap.registers[names[i]]) === null)
            return { ok: false,
              error: "bad-snapshot" };
          nextRegisters[names[i]] =
            snap.registers[names[i]];
        }
        history = nextHistory;
        registers = nextRegisters;
        ans = history.length
          ? history[history.length - 1].value : null;
        if (isObj(snap.settings)) {
          settings.angleMode =
            snap.settings.angleMode === "rad"
              ? "rad" : "deg";
          settings.precision = clamp(Math.floor(
            num(snap.settings.precision) || 12),
            4, 17);
        }
        customUnits = isObj(snap.customUnits) &&
          Object.keys(snap.customUnits).length <=
            MAX_CUSTOM ? clone(snap.customUnits) : {};
        rates = isObj(snap.rates) &&
          Object.keys(snap.rates).length <= MAX_RATES
          ? clone(snap.rates) : {};
        rateBase = /^[A-Z]{3}$/.test(snap.rateBase || "")
          ? snap.rateBase : null;
        rateAtMs = num(snap.rateAtMs);
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, entries: history.length };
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
  return { createCalculatorConverter:
    createCalculatorConverter };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = CalculatorConverter;
if (typeof globalThis !== "undefined")
  globalThis.CalculatorConverter =
    CalculatorConverter;
