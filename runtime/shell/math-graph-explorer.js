// Math graph/function explorer model (tok-ui
// 0.99.98): pure JS, ES5, require()s nothing.
// A safe expression parser (never eval): numbers,
// x, parameters a-d, constants, common functions,
// + - * / % ^, parentheses and implicit
// multiplication. Deterministic sampling with
// discontinuity breaks, numeric derivative,
// Simpson integral, scan+bisection roots/extrema
// and intersections. Numeric, not symbolic/CAS:
// results carry their step/scan resolution and
// can miss features narrower than that scan.
// Caps reported; secrets refused.
var MathGraphExplorer = (function () {
  var MAX_FUNCTIONS = 16, MAX_POINTS = 2000;
  var MAX_EXPR = 256, MAX_DEPTH = 32;
  var MAX_TABLE = 200, MAX_ROOTS = 64;
  var FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos,
    atan: Math.atan, sinh: Math.sinh,
    cosh: Math.cosh, tanh: Math.tanh,
    exp: Math.exp, log: Math.log,
    // log10: returns the log10.
    log10: function (v) {
      return Math.log(v) / Math.LN10;
    },
    sqrt: Math.sqrt, abs: Math.abs,
    floor: Math.floor, ceil: Math.ceil,
    round: Math.round,
    // sign: returns the sign.
    sign: function (v) {
      return v > 0 ? 1 : v < 0 ? -1 : 0;
    }
  };
  var CONSTS = { pi: Math.PI, e: Math.E,
    tau: Math.PI * 2 };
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
  // intIn: returns an integer in an inclusive range, or null.
  function intIn(v, lo, hi, fallback) {
    var n = num(v);
    return n === null ? fallback
      : clamp(Math.floor(n), lo, hi);
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(
      /[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
      .slice(0, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // slug: builds a slug id from display text.
  function slug(v) {
    return cleanText(v, 64).toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // round: rounds a number to the model precision.
  function round(v, places) {
    if (!isFinite(v)) return null;
    var f = Math.pow(10, places);
    return Math.round(v * f) / f;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    if (!isObj(raw)) return null;
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }

  // Recursive-descent parser -> AST. Throws only
  // internally; parse() converts to {ok:false}.
  function tokenize(src) {
    var tokens = [], i = 0;
    while (i < src.length) {
      var c = src.charAt(i);
      if (c === " " || c === "\t") { i++; continue; }
      if (/[0-9.]/.test(c)) {
        var m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/
          .exec(src.slice(i));
        if (!m) throw new Error("bad-number");
        tokens.push({ kind: "number",
          value: parseFloat(m[0]) });
        i += m[0].length;
        continue;
      }
      if (/[a-zA-Z_]/.test(c)) {
        var w = /^[a-zA-Z_][a-zA-Z0-9_]*/
          .exec(src.slice(i))[0].toLowerCase();
        tokens.push({ kind: "name", value: w });
        i += w.length;
        continue;
      }
      if ("+-*/%^(),".indexOf(c) >= 0) {
        tokens.push({ kind: c, value: c });
        i++;
        continue;
      }
      throw new Error("bad-character:" + c);
    }
    tokens.push({ kind: "end", value: "" });
    return tokens;
  }
  // parse: parses.
  function parse(src) {
    if (typeof src !== "string" ||
        !cleanText(src, MAX_EXPR) ||
        src.length > MAX_EXPR)
      return { ok: false, error: "bad-expression" };
    try {
      var tokens = tokenize(src), pos = 0;
      // peek: returns the peek.
      function peek() { return tokens[pos]; }
      // next: returns the next entry.
      function next() { return tokens[pos++]; }
      // expect: returns the expect.
      function expect(kind) {
        if (peek().kind !== kind)
          throw new Error("expected-" + kind);
        next();
      }
      // expr: returns the expr.
      function expr(depth) {
        if (depth > MAX_DEPTH)
          throw new Error("too-deep");
        var node = term(depth);
        while (peek().kind === "+" ||
            peek().kind === "-") {
          var op = next().kind;
          node = { op: op, a: node,
            b: term(depth) };
        }
        return node;
      }
      // term: returns the term.
      function term(depth) {
        var node = factor(depth);
        for (;;) {
          var k = peek().kind;
          if (k === "*" || k === "/" || k === "%") {
            next();
            node = { op: k, a: node,
              b: factor(depth) };
          } else if (k === "number" ||
              k === "name" || k === "(") {
            // Implicit multiplication: 2x, 2(x+1).
            node = { op: "*", a: node,
              b: factor(depth) };
          } else return node;
        }
      }
      // factor: returns the factor.
      function factor(depth) {
        var node = unary(depth);
        if (peek().kind === "^") {
          next();
          // Right-associative; exponent may be
          // signed (x^-2).
          node = { op: "^", a: node,
            b: factor(depth + 1) };
        }
        return node;
      }
      // unary: returns the unary.
      function unary(depth) {
        if (peek().kind === "-") {
          next();
          return { op: "neg",
            a: unary(depth + 1) };
        }
        if (peek().kind === "+") {
          next();
          return unary(depth + 1);
        }
        return primary(depth);
      }
      // primary: returns the primary.
      function primary(depth) {
        var t = next();
        if (t.kind === "number")
          return { op: "number", value: t.value };
        if (t.kind === "(") {
          var inner = expr(depth + 1);
          expect(")");
          return inner;
        }
        if (t.kind === "name") {
          if (t.value === "x")
            return { op: "x" };
          if ("abcd".indexOf(t.value) >= 0 &&
              t.value.length === 1)
            return { op: "param", name: t.value };
          if (CONSTS[t.value] !== undefined &&
              peek().kind !== "(")
            return { op: "number",
              value: CONSTS[t.value] };
          if (FUNCS[t.value]) {
            expect("(");
            var arg = expr(depth + 1);
            expect(")");
            return { op: "call", name: t.value,
              a: arg };
          }
          throw new Error("unknown-name:" + t.value);
        }
        throw new Error("unexpected-" + t.kind);
      }
      var ast = expr(0);
      if (peek().kind !== "end")
        throw new Error("trailing-input");
      return { ok: true, ast: ast };
    } catch (err) {
      return { ok: false,
        error: String(err && err.message || err) };
    }
  }
  // evaluateAst: returns the evaluate ast.
  function evaluateAst(node, x, params) {
    switch (node.op) {
      case "number": return node.value;
      case "x": return x;
      case "param": return params[node.name];
      case "neg":
        return -evaluateAst(node.a, x, params);
      case "call":
        return FUNCS[node.name](
          evaluateAst(node.a, x, params));
      case "+": return evaluateAst(node.a, x,
        params) + evaluateAst(node.b, x, params);
      case "-": return evaluateAst(node.a, x,
        params) - evaluateAst(node.b, x, params);
      case "*": return evaluateAst(node.a, x,
        params) * evaluateAst(node.b, x, params);
      case "/": return evaluateAst(node.a, x,
        params) / evaluateAst(node.b, x, params);
      case "%": return evaluateAst(node.a, x,
        params) % evaluateAst(node.b, x, params);
      case "^": return Math.pow(
        evaluateAst(node.a, x, params),
        evaluateAst(node.b, x, params));
    }
    return NaN;
  }
  var PRESETS = {
    "parabola": "x^2",
    "sine-wave": "sin(x)",
    "damped-oscillation": "exp(-0.3x)*sin(3x)",
    "gaussian": "exp(-x^2)",
    "reciprocal": "1/x",
    "cubic": "x^3-3x",
    "logistic": "1/(1+exp(-x))"
  };

  // createMathGraphExplorer: creates the math graph explorer model with
  // validated state and intents.
  function createMathGraphExplorer(opts) {
    opts = isObj(opts) ? opts : {};
    var functions = [], seq = 0;
    var params = { a: 1, b: 1, c: 0, d: 0 };
    var viewport = { xMin: -10, xMax: 10,
      yMin: -10, yMax: 10 };
    var trace = null;
    var stats = { functionOps: 0, graphOps: 0,
      analysisOps: 0, paramOps: 0, exports: 0,
      invalid: 0, evaluations: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "math-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findFn: finds the fn.
    function findFn(id) {
      var key = slug(id), found = null;
      functions.forEach(function (f) {
        if (f.id === key) found = f;
      });
      return found;
    }
    // fnView: returns the fn view.
    function fnView(f) {
      return { id: f.id, name: f.name,
        expression: f.expression,
        visible: f.visible, color: f.color };
    }
    // addFunction: adds the function.
    function addFunction(raw) {
      if (!isObj(raw)) return null;
      var expression = cleanText(
        raw.expression || raw.expr, MAX_EXPR);
      var parsed = parse(expression);
      if (!parsed.ok) return { error: parsed.error };
      var id = slug(raw.id || raw.name) ||
        "f" + (++seq);
      if (findFn(id)) id = id + "-" + (++seq);
      var f = { id: id,
        name: cleanText(raw.name, 48) || id,
        expression: expression, ast: parsed.ast,
        visible: raw.visible !== false,
        color: cleanText(raw.color, 24) || null };
      functions.push(f);
      return f;
    }
    // valueAt: returns the value at.
    function valueAt(f, x) {
      stats.evaluations++;
      var v = evaluateAst(f.ast, x, params);
      return typeof v === "number" && isFinite(v)
        ? v : null;
    }
    // rangeOf: returns the range of.
    function rangeOf(raw) {
      var xMin = num(raw.xMin) === null
        ? viewport.xMin : raw.xMin;
      var xMax = num(raw.xMax) === null
        ? viewport.xMax : raw.xMax;
      if (xMax <= xMin ||
          xMax - xMin > 1e9) return null;
      return { xMin: xMin, xMax: xMax };
    }
    addFunction({ id: "f", name: "f",
      expression: "sin(x)" });

    // functionOp: returns the function op.
    function functionOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.functionOps++;
      var fn = null;
      if (action === "add") {
        if (functions.length >= MAX_FUNCTIONS)
          return invalid("function-cap", action,
            raw.nowMs);
        fn = addFunction(raw.function || raw);
        if (!fn || fn.error)
          return invalid(fn ? fn.error
            : "bad-function", raw.expression,
            raw.nowMs);
      } else if (action === "preset") {
        var name = cleanText(raw.preset, 48);
        if (!PRESETS[name])
          return invalid("unknown-preset", name,
            raw.nowMs);
        if (functions.length >= MAX_FUNCTIONS)
          return invalid("function-cap", action,
            raw.nowMs);
        fn = addFunction({ id: name, name: name,
          expression: PRESETS[name] });
      } else if (action === "remove") {
        fn = findFn(raw.functionId || raw.id);
        if (!fn)
          return invalid("unknown-function",
            raw.functionId, raw.nowMs);
        functions = functions.filter(function (f) {
          return f !== fn;
        });
      } else if (action === "visibility") {
        fn = findFn(raw.functionId || raw.id);
        if (!fn)
          return invalid("unknown-function",
            raw.functionId, raw.nowMs);
        fn.visible = raw.visible === undefined
          ? !fn.visible : !!raw.visible;
      } else if (action === "clear") {
        functions = []; trace = null;
      } else if (action !== "list" &&
          action !== "presets") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        function: fn ? fnView(fn) : null,
        functions: functions.map(fnView),
        presets: Object.keys(PRESETS),
        caps: { functions: MAX_FUNCTIONS,
          expressionChars: MAX_EXPR },
        intents: [{ type: "math-function",
          action: action,
          functionId: fn ? fn.id : null,
          functions: functions.length,
          atMs: num(raw.nowMs) }] };
    }
    // sample: samples.
    function sample(f, range, points) {
      var segments = [], current = [];
      var prevY = null;
      var span = range.xMax - range.xMin;
      for (var i = 0; i < points; i++) {
        var x = range.xMin +
          span * i / (points - 1);
        var y = valueAt(f, x);
        // Break on non-finite or a jump larger
        // than the viewport height (asymptote).
        var jump = y !== null && prevY !== null &&
          Math.abs(y - prevY) >
            (viewport.yMax - viewport.yMin) * 2;
        if (y === null || jump) {
          if (current.length > 1)
            segments.push(current);
          current = [];
          prevY = y;
          if (y === null) continue;
        }
        current.push({ x: round(x, 6),
          y: round(y, 6) });
        prevY = y;
      }
      if (current.length > 1) segments.push(current);
      return segments;
    }
    // graphOp: returns the graph op.
    function graphOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "sample";
      stats.graphOps++;
      if (action === "viewport") {
        var xMin = num(raw.xMin), xMax = num(raw.xMax);
        var yMin = num(raw.yMin), yMax = num(raw.yMax);
        if (xMin !== null && xMax !== null) {
          if (xMax <= xMin)
            return invalid("bad-viewport", action,
              raw.nowMs);
          viewport.xMin = xMin;
          viewport.xMax = xMax;
        }
        if (yMin !== null && yMax !== null) {
          if (yMax <= yMin)
            return invalid("bad-viewport", action,
              raw.nowMs);
          viewport.yMin = yMin;
          viewport.yMax = yMax;
        }
        if (num(raw.zoom) !== null &&
            raw.zoom > 0) {
          var cx = (viewport.xMin +
            viewport.xMax) / 2;
          var cy = (viewport.yMin +
            viewport.yMax) / 2;
          var hx = (viewport.xMax -
            viewport.xMin) / 2 / raw.zoom;
          var hy = (viewport.yMax -
            viewport.yMin) / 2 / raw.zoom;
          viewport = { xMin: cx - hx, xMax: cx + hx,
            yMin: cy - hy, yMax: cy + hy };
        }
        if (num(raw.panX) !== null) {
          viewport.xMin += raw.panX;
          viewport.xMax += raw.panX;
        }
        if (num(raw.panY) !== null) {
          viewport.yMin += raw.panY;
          viewport.yMax += raw.panY;
        }
      } else if (action === "trace") {
        var x = num(raw.x);
        if (x === null)
          return invalid("bad-x", action, raw.nowMs);
        trace = { x: x, values: functions
          .filter(function (f) { return f.visible; })
          .map(function (f) {
            var y = valueAt(f, x);
            return { functionId: f.id,
              y: y === null ? null : round(y, 6) };
          }) };
      } else if (action !== "sample" &&
          action !== "view") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var points = intIn(raw.points, 2,
        MAX_POINTS, 401);
      var series = functions
        .filter(function (f) { return f.visible; })
        .map(function (f) {
          var segs = sample(f, viewport, points);
          var count = 0;
          segs.forEach(function (s) {
            count += s.length;
          });
          return { functionId: f.id,
            expression: f.expression,
            segments: segs, points: count };
        });
      var total = 0;
      series.forEach(function (s) {
        total += s.points;
      });
      return { ok: true, action: action,
        viewport: clone(viewport), series: series,
        trace: clone(trace),
        intents: [{ type: "math-graph",
          action: action, series: series.length,
          points: total, xMin: viewport.xMin,
          xMax: viewport.xMax,
          atMs: num(raw.nowMs) }] };
    }
    // bisect: returns the bisect.
    function bisect(f, g, lo, hi) {
      // diff: returns the diff.
      function diff(x) {
        var a = valueAt(f, x);
        var b = g ? valueAt(g, x) : 0;
        return a === null || b === null
          ? null : a - b;
      }
      var flo = diff(lo);
      for (var i = 0; i < 80; i++) {
        var mid = (lo + hi) / 2;
        var fm = diff(mid);
        if (fm === null) return null;
        if (Math.abs(fm) < 1e-12 ||
            hi - lo < 1e-12) return mid;
        if ((flo < 0) === (fm < 0)) {
          lo = mid; flo = fm;
        } else hi = mid;
      }
      return (lo + hi) / 2;
    }
    // analysisOp: returns the analysis op.
    function analysisOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "evaluate";
      stats.analysisOps++;
      var f = findFn(raw.functionId || raw.id) ||
        functions[0];
      if (!f)
        return invalid("no-function", action,
          raw.nowMs);
      var result = { ok: true, action: action,
        functionId: f.id };
      if (action === "evaluate") {
        var x = num(raw.x) || 0;
        var y = valueAt(f, x);
        result.x = x;
        result.y = y === null ? null : round(y, 10);
      } else if (action === "table") {
        var range = rangeOf(raw);
        if (!range)
          return invalid("bad-range", action,
            raw.nowMs);
        var rows = intIn(raw.rows, 2, MAX_TABLE, 11);
        result.rows = [];
        for (var i = 0; i < rows; i++) {
          var tx = range.xMin + (range.xMax -
            range.xMin) * i / (rows - 1);
          var ty = valueAt(f, tx);
          result.rows.push({ x: round(tx, 6),
            y: ty === null ? null : round(ty, 6) });
        }
      } else if (action === "derivative") {
        var dx = num(raw.x) || 0;
        var h = clamp(num(raw.h) || 1e-5,
          1e-9, 0.1);
        var yp = valueAt(f, dx + h);
        var ym = valueAt(f, dx - h);
        var y0 = valueAt(f, dx);
        result.x = dx; result.h = h;
        result.y = y0 === null ? null
          : round(y0, 10);
        result.derivative = yp === null ||
          ym === null ? null
          : round((yp - ym) / (2 * h), 10);
        // Tangent line y = y0 + m(x-x0).
        result.tangent = result.derivative ===
          null || y0 === null ? null
          : { slope: result.derivative,
              intercept: round(y0 -
                result.derivative * dx, 10) };
      } else if (action === "integral") {
        var a = num(raw.from), b = num(raw.to);
        if (a === null || b === null || a === b)
          return invalid("bad-range", action,
            raw.nowMs);
        var n = intIn(raw.intervals, 2, 100000,
          2000);
        if (n % 2) n++;
        // step: steps.
        var step = (b - a) / n, sum = 0, bad = 0;
        for (var k = 0; k <= n; k++) {
          var v = valueAt(f, a + step * k);
          if (v === null) { bad++; continue; }
          sum += v * (k === 0 || k === n ? 1
            : k % 2 ? 4 : 2);
        }
        result.from = a; result.to = b;
        result.intervals = n;
        result.nonFiniteSamples = bad;
        result.integral = bad ? null
          : round(sum * step / 3, 10);
        result.method = "simpson";
      } else if (action === "roots" ||
          action === "intersect" ||
          action === "extrema") {
        var r2 = rangeOf(raw);
        if (!r2)
          return invalid("bad-range", action,
            raw.nowMs);
        var g = action === "intersect"
          ? findFn(raw.otherId) : null;
        if (action === "intersect" && !g)
          return invalid("unknown-function",
            raw.otherId, raw.nowMs);
        var scans = intIn(raw.scans, 10, 10000,
          1000);
        var found = [];
        var prevX = r2.xMin;
        var prev = valueAt(f, prevX);
        if (g) {
          var gv = valueAt(g, prevX);
          prev = prev === null || gv === null
            ? null : prev - gv;
        }
        var prevSlope = null;
        for (var s = 1; s <= scans &&
            found.length < MAX_ROOTS; s++) {
          var sx = r2.xMin + (r2.xMax - r2.xMin) *
            s / scans;
          var sv = valueAt(f, sx);
          if (g) {
            var gv2 = valueAt(g, sx);
            sv = sv === null || gv2 === null
              ? null : sv - gv2;
          }
          if (action === "extrema") {
            if (prev !== null && sv !== null) {
              var slope = sv - prev;
              if (prevSlope !== null &&
                  ((prevSlope > 0 && slope < 0) ||
                   (prevSlope < 0 && slope > 0))) {
                var ex = prevX;
                var ey = valueAt(f, ex);
                found.push({ x: round(ex, 6),
                  y: ey === null ? null
                    : round(ey, 6),
                  kind: prevSlope > 0
                    ? "maximum" : "minimum" });
              }
              if (slope !== 0) prevSlope = slope;
            }
          } else if (prev !== null &&
              sv !== null &&
              ((prev < 0 && sv > 0) ||
               (prev > 0 && sv < 0) || sv === 0)) {
            var root = sv === 0 ? sx
              : bisect(f, g, prevX, sx);
            if (root !== null) {
              var ry = valueAt(f, root);
              found.push({ x: round(root, 10),
                y: ry === null ? null
                  : round(ry, 10) });
            }
          }
          prevX = sx; prev = sv;
        }
        result.range = r2;
        result.scans = scans;
        if (action === "extrema")
          result.extrema = found;
        else result.roots = found;
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "math-analysis",
        action: action, functionId: f.id,
        value: result.integral !== undefined
          ? result.integral
          : result.derivative !== undefined
            ? result.derivative : result.y,
        found: result.roots ? result.roots.length
          : result.extrema
            ? result.extrema.length : null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // paramOp: returns the param op.
    function paramOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.paramOps++;
      if (action === "set") {
        var name = cleanText(raw.name, 8)
          .toLowerCase();
        if ("abcd".indexOf(name) < 0 ||
            name.length !== 1 ||
            num(raw.value) === null)
          return invalid("bad-param", name,
            raw.nowMs);
        params[name] = clamp(raw.value, -1e9, 1e9);
      } else if (action === "reset") {
        params = { a: 1, b: 1, c: 0, d: 0 };
      } else if (action !== "list") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        params: clone(params),
        intents: [{ type: "math-param",
          action: action, a: params.a, b: params.b,
          c: params.c, d: params.d,
          atMs: num(raw.nowMs) }] };
    }
    // exportMath: exports the math.
    function exportMath(raw) {
      raw = isObj(raw) ? raw : {};
      var format = cleanText(raw.format, 16) ||
        "summary";
      if (["summary", "csv", "json"]
          .indexOf(format) < 0)
        return invalid("unknown-format", format,
          raw.nowMs);
      stats.exports++;
      var text;
      if (format === "csv") {
        var points = intIn(raw.points, 2,
          MAX_POINTS, 101);
        var lines = ["x," + functions.map(
          function (f) { return f.id; }).join(",")];
        for (var i = 0; i < points; i++) {
          var x = viewport.xMin + (viewport.xMax -
            viewport.xMin) * i / (points - 1);
          lines.push([round(x, 6)].concat(
            functions.map(function (f) {
              var y = valueAt(f, x);
              return y === null ? "" : round(y, 6);
            })).join(","));
        }
        text = lines.join("\n");
      } else if (format === "json") {
        text = JSON.stringify({
          functions: functions.map(fnView),
          params: params, viewport: viewport });
      } else {
        text = "math graph: " + functions.map(
          function (f) {
            return f.id + "(x)=" + f.expression;
          }).join("; ") + " over [" +
          viewport.xMin + "," + viewport.xMax + "]";
      }
      return { ok: true, format: format,
        text: text,
        intents: [{ type: "math-export",
          format: format,
          functions: functions.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: math graph explorer surface descriptor/view.
    function view() {
      return { functions: functions.length,
        visible: functions.filter(function (f) {
          return f.visible;
        }).length,
        params: clone(params),
        viewport: clone(viewport),
        trace: clone(trace),
        caps: { functions: MAX_FUNCTIONS,
          points: MAX_POINTS,
          expressionChars: MAX_EXPR } };
    }
    return {
      functionOp: functionOp, graphOp: graphOp,
      analysisOp: analysisOp, paramOp: paramOp,
      exportMath: exportMath, view: view,
      // parseExpression: parses the expression.
      parseExpression: function (src) {
        var p = parse(src);
        return { ok: p.ok,
          error: p.ok ? null : p.error };
      },
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          functions: functions.map(fnView),
          params: clone(params),
          viewport: clone(viewport),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.functions) ||
            snap.functions.length > MAX_FUNCTIONS)
          return { ok: false,
            error: "bad-snapshot" };
        var rebuilt = [];
        for (var i = 0; i < snap.functions.length;
            i++) {
          var raw = snap.functions[i];
          if (!isObj(raw) ||
              !parse(raw.expression).ok)
            return { ok: false,
              error: "bad-function-in-snapshot" };
          rebuilt.push(raw);
        }
        functions = []; trace = null;
        rebuilt.forEach(function (raw) {
          addFunction(raw);
        });
        if (isObj(snap.params))
          ["a", "b", "c", "d"].forEach(
            function (k) {
              if (num(snap.params[k]) !== null)
                params[k] = clamp(snap.params[k],
                  -1e9, 1e9);
            });
        if (isObj(snap.viewport) &&
            num(snap.viewport.xMin) !== null &&
            num(snap.viewport.xMax) !== null &&
            snap.viewport.xMax >
              snap.viewport.xMin &&
            num(snap.viewport.yMin) !== null &&
            num(snap.viewport.yMax) !== null &&
            snap.viewport.yMax >
              snap.viewport.yMin)
          viewport = clone(snap.viewport);
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          functions: functions.length };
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
  return { createMathGraphExplorer:
    createMathGraphExplorer, PRESETS: PRESETS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MathGraphExplorer;
if (typeof globalThis !== "undefined")
  globalThis.MathGraphExplorer = MathGraphExplorer;
