// Chart / graph data model (tok-ui 0.99.29):
// pure JS, ES5, require()s nothing. Series of
// numeric points (line/bar/scatter/area/pie)
// with linear/log/time/category axes, nice-number
// ticks, deterministic min-max downsampling,
// stacking, legend visibility, crosshair nearest-
// point lookup, selection and clamped zoom/pan.
// The model owns data maths only: layout() maps
// points into a caller plot rect (rounded 2dp)
// and the host paints. Caller clock only (nowMs
// in, atMs out); no Date, no RNG. Point data
// never snapshots (needsData on restore, like
// data-grid rows); config, visibility, selection
// and zoom do.
var ChartGraph = (function () {
  var MAX_SERIES = 32;
  var MAX_POINTS = 10000; // per series
  var MAX_TOTAL_POINTS = 100000;
  var MAX_CATEGORIES = 512;
  var KINDS = ["line", "bar", "scatter", "area",
    "pie"];
  var AXES = ["linear", "log", "time",
    "category"];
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
  // round: rounds a number to the model precision.
  function round(v, dp) {
    var f = Math.pow(10, dp);
    var r = Math.round(v * f) / f;
    return r === 0 ? 0 : r; // never -0
  }
  // 1/2/5 x 10^k step at or above rawStep.
  function niceStep(rawStep) {
    if (!(rawStep > 0) || !isFinite(rawStep))
      return 1;
    var mag = Math.pow(10,
      Math.floor(Math.log(rawStep) / Math.LN10));
    var norm = rawStep / mag;
    var step = norm <= 1 ? 1 : norm <= 2 ? 2
      : norm <= 5 ? 5 : 10;
    return step * mag;
  }
  // ticksFor: returns the ticks for.
  function ticksFor(min, max, count, log) {
    var out = [];
    if (log) {
      var lo = Math.ceil(Math.log(min) / Math.LN10 -
        1e-9);
      var hi = Math.floor(Math.log(max) / Math.LN10 +
        1e-9);
      for (var e = lo; e <= hi && out.length < 32; e++)
        out.push(round(Math.pow(10, e), 10));
      return out;
    }
    if (min === max) { min -= 1; max += 1; }
    var step = niceStep((max - min) /
      Math.max(1, count));
    var start = Math.ceil(min / step) * step;
    for (var v = start; v <= max + step * 1e-9 &&
        out.length < 64; v += step)
      out.push(round(v, 10));
    return out;
  }

  // createChartGraph: creates the chart graph model with validated state
  // and intents.
  function createChartGraph(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var kind = KINDS.indexOf(opts.kind) >= 0
      ? opts.kind : "line";
    var xAxis = AXES.indexOf(opts.xAxis) >= 0
      ? opts.xAxis : "linear";
    var yAxis = opts.yAxis === "log" ? "log"
      : "linear";
    var stacked = !!opts.stacked &&
      (kind === "bar" || kind === "area");
    var title = text(opts.title, 96);
    var series = Object.create(null);
    var order = [];
    var categories = [];
    var selection = null; // {seriesId, index}
    var zoom = null; // {xMin,xMax,yMin,yMax}
    var stats = { renders: 0, selections: 0,
      zooms: 0, droppedPoints: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // totalPoints: returns the total points.
    function totalPoints() {
      var n = 0;
      order.forEach(function (id) {
        n += series[id].points.length;
      });
      return n;
    }
    // cloneSeriesMeta: returns the clone series meta.
    function cloneSeriesMeta(s) {
      return { id: s.id, label: s.label,
        color: s.color, visible: s.visible,
        pointCount: s.points.length };
    }
    // normalizePoints: normalizes the points.
    function normalizePoints(raw) {
      // Returns {points, dropped} or null.
      if (!Array.isArray(raw) ||
          raw.length > MAX_POINTS) return null;
      var pts = [], dropped = 0;
      for (var i = 0; i < raw.length; i++) {
        var p = raw[i], x = null, y = null,
          label = "";
        if (Array.isArray(p)) {
          x = num(p[0]); y = num(p[1]);
        } else if (isObj(p)) {
          x = num(p.x); y = num(p.y);
          label = text(p.label, 64);
          if (xAxis === "category" && x === null &&
              typeof p.x === "string") {
            var at = categories.indexOf(
              text(p.x, 64));
            if (at < 0) {
              if (categories.length >=
                  MAX_CATEGORIES) { dropped++; continue; }
              categories.push(text(p.x, 64));
              at = categories.length - 1;
            }
            x = at;
            if (!label) label = text(p.x, 64);
          }
        } else if (num(p) !== null) {
          x = i; y = p;
        }
        if (x === null || y === null) {
          dropped++; continue;
        }
        if ((xAxis === "log" && x <= 0) ||
            (yAxis === "log" && y <= 0) ||
            (kind === "pie" && y < 0)) {
          dropped++; continue;
        }
        pts.push({ x: x, y: y, label: label,
          seq: i });
      }
      // Stable sort by x (seq breaks ties) so
      // layout/downsample are deterministic even
      // for shuffled input. Pie keeps input order:
      // slice order is the caller's.
      if (kind !== "pie")
        pts.sort(function (a, b) {
          return a.x - b.x || a.seq - b.seq;
        });
      pts.forEach(function (p) { delete p.seq; });
      return { points: pts, dropped: dropped };
    }
    // addSeries: adds the series.
    function addSeries(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-series" };
      var id = text(raw.id, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id))
        return { ok: false, error: "bad-series" };
      if (series[id])
        return { ok: false, error: "duplicate-id",
          id: id };
      if (order.length >= MAX_SERIES)
        return { ok: false, error: "too-many-series",
          cap: MAX_SERIES };
      if (kind === "pie" && order.length >= 1)
        return { ok: false, error: "pie-one-series" };
      var norm = normalizePoints(
        raw.points === undefined ? [] : raw.points);
      if (!norm)
        return { ok: false, error: "bad-points",
          cap: MAX_POINTS };
      if (totalPoints() + norm.points.length >
          MAX_TOTAL_POINTS)
        return { ok: false, error: "too-many-points",
          cap: MAX_TOTAL_POINTS };
      var color = text(raw.color, 32);
      if (color && !/^#[0-9a-fA-F]{6}$/.test(color))
        return { ok: false, error: "bad-color" };
      var s = { id: id,
        label: text(raw.label, 96) || id,
        color: color || null,
        visible: raw.visible !== false,
        points: norm.points };
      series[id] = s;
      order.push(id);
      stats.droppedPoints += norm.dropped;
      return { ok: true, series: cloneSeriesMeta(s),
        dropped: norm.dropped };
    }
    // setPoints: sets the points.
    function setPoints(raw) {
      raw = isObj(raw) ? raw : {};
      var s = series[raw.id];
      if (!s) return { ok: false,
        error: "unknown-series", intents: [] };
      var norm = normalizePoints(raw.points);
      if (!norm) return { ok: false,
        error: "bad-points", cap: MAX_POINTS,
        intents: [] };
      if (totalPoints() - s.points.length +
          norm.points.length > MAX_TOTAL_POINTS)
        return { ok: false,
          error: "too-many-points",
          cap: MAX_TOTAL_POINTS, intents: [] };
      s.points = norm.points;
      stats.droppedPoints += norm.dropped;
      if (selection && selection.seriesId === s.id &&
          selection.index >= s.points.length)
        selection = null;
      return { ok: true, id: s.id,
        pointCount: s.points.length,
        dropped: norm.dropped, intents: [] };
    }
    // removeSeries: removes the series.
    function removeSeries(id) {
      if (!series[id])
        return { ok: false, error: "unknown-series" };
      delete series[id];
      order = order.filter(function (x) {
        return x !== id;
      });
      if (selection && selection.seriesId === id)
        selection = null;
      return { ok: true, id: id };
    }
    // setVisible: sets the visible.
    function setVisible(raw) {
      raw = isObj(raw) ? raw : {};
      var s = series[raw.id];
      if (!s) return { ok: false,
        error: "unknown-series", intents: [] };
      s.visible = !!raw.visible;
      if (!s.visible && selection &&
          selection.seriesId === s.id)
        selection = null;
      return { ok: true, id: s.id,
        visible: s.visible,
        intents: [{ type: "chart-series-visibility",
          series: s.id, visible: s.visible,
          atMs: num(raw.nowMs) }] };
    }
    // Effective y for a point under stacking: sum
    // of visible series before it at the same x.
    function stackedY(seriesIdx, point) {
      if (!stacked) return point.y;
      var sum = point.y;
      for (var i = 0; i < seriesIdx; i++) {
        var s = series[order[i]];
        if (!s.visible) continue;
        for (var j = 0; j < s.points.length; j++)
          if (s.points[j].x === point.x) {
            sum += s.points[j].y; break;
          }
      }
      return sum;
    }
    // domain: returns the domain.
    function domain() {
      var xMin = null, xMax = null,
        yMin = null, yMax = null;
      order.forEach(function (id, si) {
        var s = series[id];
        if (!s.visible) return;
        s.points.forEach(function (p) {
          var y = stackedY(si, p);
          if (xMin === null || p.x < xMin) xMin = p.x;
          if (xMax === null || p.x > xMax) xMax = p.x;
          if (yMin === null || y < yMin) yMin = y;
          if (yMax === null || y > yMax) yMax = y;
          if (stacked && yMin > 0) yMin = 0;
        });
      });
      if (xMin === null)
        return { xMin: 0, xMax: 1, yMin: 0, yMax: 1,
          empty: true };
      if (kind === "bar" && yAxis !== "log") {
        if (yMin > 0) yMin = 0;
        if (yMax < 0) yMax = 0;
      }
      // 5% headroom, never across a log floor.
      var xPad = (xMax - xMin) * 0.05;
      // yPad: returns the y pad.
      var yPad = (yMax - yMin) * 0.05;
      if (xAxis !== "log" && xAxis !== "category") {
        xMin -= xPad; xMax += xPad;
      }
      var barFloor = kind === "bar" && yMin >= 0;
      var barCeil = kind === "bar" && yMax <= 0;
      if (yAxis !== "log") { yMin -= yPad; yMax += yPad; }
      // Bar padding never crosses the zero baseline.
      if (barFloor) yMin = 0;
      if (barCeil) yMax = 0;
      if (xMin === xMax) { xMin -= 0.5; xMax += 0.5; }
      if (yMin === yMax) { yMin -= 0.5; yMax += 0.5; }
      if (zoom) return { xMin: zoom.xMin,
        xMax: zoom.xMax, yMin: zoom.yMin,
        yMax: zoom.yMax, empty: false, zoomed: true };
      return { xMin: round(xMin, 10),
        xMax: round(xMax, 10), yMin: round(yMin, 10),
        yMax: round(yMax, 10), empty: false };
    }
    // scaleX: scales the x.
    function scaleX(x, d, plot) {
      var t;
      if (xAxis === "log")
        t = (Math.log(x) - Math.log(d.xMin)) /
          (Math.log(d.xMax) - Math.log(d.xMin));
      else t = (x - d.xMin) / (d.xMax - d.xMin);
      return round(plot.x + t * plot.w, 2);
    }
    // scaleY: scales the y.
    function scaleY(y, d, plot) {
      var t;
      if (yAxis === "log")
        t = (Math.log(y) - Math.log(d.yMin)) /
          (Math.log(d.yMax) - Math.log(d.yMin));
      else t = (y - d.yMin) / (d.yMax - d.yMin);
      return round(plot.y + plot.h - t * plot.h, 2);
    }
    // Min-max bucket downsample: keeps each
    // bucket's extremes (in x order) so spikes
    // survive; deterministic, input already sorted.
    function downsample(points, maxOut) {
      if (points.length <= maxOut) return points;
      var buckets = Math.max(1,
        Math.floor(maxOut / 2));
      var size = points.length / buckets;
      var out = [];
      for (var b = 0; b < buckets; b++) {
        var lo = Math.floor(b * size);
        var hi = Math.min(points.length,
          Math.floor((b + 1) * size));
        if (hi <= lo) continue;
        var minI = lo, maxI = lo;
        for (var i = lo; i < hi; i++) {
          if (points[i].y < points[minI].y) minI = i;
          if (points[i].y > points[maxI].y) maxI = i;
        }
        var first = Math.min(minI, maxI);
        var last = Math.max(minI, maxI);
        out.push(points[first]);
        if (last !== first) out.push(points[last]);
      }
      return out;
    }
    // layout: lays out.
    function layout(raw) {
      raw = isObj(raw) ? raw : {};
      var w = num(raw.w), h = num(raw.h);
      if (w === null || h === null || w < 40 ||
          h < 40 || w > 8192 || h > 8192)
        return { ok: false, error: "bad-size",
          intents: [] };
      var pad = { l: 48, r: 12, t: 12, b: 32 };
      if (isObj(raw.pad)) {
        ["l", "r", "t", "b"].forEach(function (k) {
          var v = num(raw.pad[k]);
          if (v !== null && v >= 0 && v <= 512)
            pad[k] = v;
        });
      }
      var plot = { x: pad.l, y: pad.t,
        w: Math.max(1, w - pad.l - pad.r),
        h: Math.max(1, h - pad.t - pad.b) };
      var d = domain();
      var maxOut = num(raw.maxPointsPerSeries);
      maxOut = maxOut === null ? 2000
        : Math.max(2, Math.min(MAX_POINTS,
            Math.floor(maxOut)));
      stats.renders++;
      var outSeries = [];
      if (kind === "pie") {
        var s0 = order.length ? series[order[0]]
          : null;
        var total = 0;
        if (s0 && s0.visible)
          s0.points.forEach(function (p) {
            total += p.y;
          });
        var angle = -90, slices = [];
        if (s0 && s0.visible && total > 0)
          s0.points.forEach(function (p, i) {
            var sweep = p.y / total * 360;
            slices.push({ index: i, label: p.label,
              value: p.y,
              pct: round(p.y / total * 100, 2),
              startDeg: round(angle, 4),
              endDeg: round(angle + sweep, 4) });
            angle += sweep;
          });
        outSeries.push({ id: s0 ? s0.id : null,
          slices: slices, total: round(total, 10) });
      } else {
        var visibleCount = order.filter(
          function (id) {
            return series[id].visible;
          }).length;
        order.forEach(function (id, si) {
          var s = series[id];
          if (!s.visible) return;
          var pts = downsample(s.points, maxOut);
          var mapped = pts.map(function (p) {
            var y = stackedY(si, p);
            return { x: p.x, y: p.y,
              stackedY: round(y, 10),
              px: scaleX(p.x, d, plot),
              py: scaleY(y, d, plot),
              label: p.label };
          });
          var entry = { id: id, label: s.label,
            color: s.color, points: mapped,
            downsampledFrom: s.points.length };
          if (kind === "bar") {
            var slot = plot.w /
              Math.max(1, s.points.length);
            var barW = stacked ? slot * 0.7
              : slot * 0.7 / Math.max(1, visibleCount);
            var base = scaleY(
              Math.max(d.yMin, Math.min(0, d.yMax)),
              d, plot);
            entry.bars = mapped.map(function (m) {
              var offset = stacked ? 0
                : si * barW;
              return { x: round(m.px - slot * 0.35 +
                  offset, 2),
                y: Math.min(m.py, base),
                w: round(Math.max(1, barW), 2),
                h: round(Math.abs(base - m.py), 2) };
            });
          }
          outSeries.push(entry);
        });
      }
      var xTicks = xAxis === "category"
        ? categories.map(function (c, i) {
            return { value: i, label: c,
              px: scaleX(i, d, plot) };
          })
        : ticksFor(d.xMin, d.xMax, 6,
            xAxis === "log").map(function (v) {
            return { value: v, px: scaleX(v, d, plot) };
          });
      var yTicks = ticksFor(d.yMin, d.yMax, 5,
        yAxis === "log").map(function (v) {
          return { value: v, py: scaleY(v, d, plot) };
        });
      return { ok: true, kind: kind, plot: plot,
        domain: d, xTicks: xTicks, yTicks: yTicks,
        series: outSeries,
        intents: [{ type: "chart-render", kind: kind,
          seriesCount: outSeries.length,
          pointCount: totalPoints(),
          xDomain: [d.xMin, d.xMax],
          yDomain: [d.yMin, d.yMax],
          atMs: num(raw.nowMs) }] };
    }
    // nearest: returns the nearest.
    function nearest(raw) {
      raw = isObj(raw) ? raw : {};
      var x = num(raw.x);
      if (x === null)
        return { ok: false, error: "bad-x" };
      var best = null;
      order.forEach(function (id) {
        var s = series[id];
        if (!s.visible) return;
        s.points.forEach(function (p, i) {
          var dist = Math.abs(p.x - x);
          if (!best || dist < best.dist)
            best = { seriesId: id, index: i,
              x: p.x, y: p.y, label: p.label,
              dist: dist };
        });
      });
      if (!best) return { ok: false, error: "empty" };
      delete best.dist;
      return { ok: true, point: best };
    }
    // crosshair: returns the crosshair.
    function crosshair(raw) {
      raw = isObj(raw) ? raw : {};
      var x = num(raw.x);
      if (x === null) return { ok: false,
        error: "bad-x", intents: [] };
      var points = [];
      order.forEach(function (id) {
        var s = series[id];
        if (!s.visible || !s.points.length) return;
        var bestI = 0;
        s.points.forEach(function (p, i) {
          if (Math.abs(p.x - x) <
              Math.abs(s.points[bestI].x - x))
            bestI = i;
        });
        points.push({ series: id, index: bestI,
          x: s.points[bestI].x,
          y: s.points[bestI].y });
      });
      return { ok: true, x: x, points: points,
        intents: [{ type: "chart-crosshair", x: x,
          points: points, atMs: num(raw.nowMs) }] };
    }
    // select: selects an entry by id.
    function select(raw) {
      raw = isObj(raw) ? raw : {};
      var s = series[raw.seriesId];
      var idx = num(raw.index);
      if (!s || idx === null ||
          Math.floor(idx) !== idx || idx < 0 ||
          idx >= s.points.length)
        return { ok: false, error: "bad-selection",
          intents: [] };
      selection = { seriesId: s.id, index: idx };
      stats.selections++;
      var p = s.points[idx];
      return { ok: true, selection: {
          seriesId: s.id, index: idx, x: p.x,
          y: p.y, label: p.label },
        intents: [{ type: "chart-selection",
          series: s.id, index: idx, x: p.x, y: p.y,
          atMs: num(raw.nowMs) }] };
    }
    // setZoom: sets the zoom.
    function setZoom(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.clear) {
        zoom = null;
        var d0 = domain();
        stats.zooms++;
        return { ok: true, zoom: null,
          intents: [{ type: "chart-zoom",
            xMin: d0.xMin, xMax: d0.xMax,
            yMin: d0.yMin, yMax: d0.yMax,
            atMs: num(raw.nowMs) }] };
      }
      var xMin = num(raw.xMin), xMax = num(raw.xMax);
      var yMin = num(raw.yMin), yMax = num(raw.yMax);
      if (xMin === null || xMax === null ||
          yMin === null || yMax === null ||
          xMin >= xMax || yMin >= yMax ||
          (xAxis === "log" && xMin <= 0) ||
          (yAxis === "log" && yMin <= 0))
        return { ok: false, error: "bad-zoom",
          intents: [] };
      // Clamp inside the data domain (pre-zoom).
      var saved = zoom; zoom = null;
      var d = domain(); zoom = saved;
      if (!d.empty) {
        xMin = Math.max(xMin, d.xMin);
        xMax = Math.min(xMax, d.xMax);
        yMin = Math.max(yMin, d.yMin);
        yMax = Math.min(yMax, d.yMax);
        if (xMin >= xMax || yMin >= yMax)
          return { ok: false, error: "zoom-outside",
            intents: [] };
      }
      zoom = { xMin: xMin, xMax: xMax,
        yMin: yMin, yMax: yMax };
      stats.zooms++;
      return { ok: true, zoom: {
          xMin: xMin, xMax: xMax, yMin: yMin,
          yMax: yMax },
        intents: [{ type: "chart-zoom", xMin: xMin,
          xMax: xMax, yMin: yMin, yMax: yMax,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: chart graph surface descriptor/view.
    function view() {
      return { kind: kind, title: title,
        xAxis: xAxis, yAxis: yAxis,
        stacked: stacked,
        categories: categories.slice(),
        series: order.map(function (id) {
          return cloneSeriesMeta(series[id]);
        }),
        domain: domain(),
        selection: selection
          ? { seriesId: selection.seriesId,
              index: selection.index } : null,
        zoom: zoom ? { xMin: zoom.xMin,
          xMax: zoom.xMax, yMin: zoom.yMin,
          yMax: zoom.yMax } : null,
        stats: { renders: stats.renders,
          selections: stats.selections,
          zooms: stats.zooms,
          droppedPoints: stats.droppedPoints } };
    }

    (Array.isArray(opts.categories)
      ? opts.categories : []).slice(0, MAX_CATEGORIES)
      .forEach(function (c) {
        categories.push(text(c, 64));
      });
    (Array.isArray(opts.series) ? opts.series : [])
      .slice(0, MAX_SERIES).forEach(addSeries);

    return {
      addSeries: addSeries,
      setPoints: setPoints,
      removeSeries: removeSeries,
      setVisible: setVisible,
      layout: layout,
      nearest: nearest,
      crosshair: crosshair,
      select: select,
      setZoom: setZoom,
      // downsample: returns the downsample.
      downsample: function (points, maxOut) {
        var norm = normalizePoints(points);
        if (!norm) return null;
        var cap = num(maxOut);
        return downsample(norm.points,
          cap === null ? 2000
            : Math.max(2, Math.floor(cap)))
          .map(function (p) {
            return { x: p.x, y: p.y, label: p.label };
          });
      },
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: chart graph surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: title || ("Chart (" + kind + ")") }];
        order.slice(0, 8).forEach(function (id) {
          var s = series[id];
          kids.push({ kind: "label",
            label: s.label + " - " +
              s.points.length + " points",
            dim: !s.visible });
        });
        return { kind: "panel", id: "chart-graph",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, kind: kind, title: title,
          xAxis: xAxis, yAxis: yAxis,
          stacked: stacked,
          categories: categories.slice(),
          // Metadata only: points never snapshot.
          series: order.map(function (id) {
            var s = series[id];
            return { id: s.id, label: s.label,
              color: s.color, visible: s.visible,
              pointCount: s.points.length };
          }),
          selection: selection
            ? { seriesId: selection.seriesId,
                index: selection.index } : null,
          zoom: zoom ? { xMin: zoom.xMin,
            xMax: zoom.xMax, yMin: zoom.yMin,
            yMax: zoom.yMax } : null,
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        kind = KINDS.indexOf(snap.kind) >= 0
          ? snap.kind : "line";
        xAxis = AXES.indexOf(snap.xAxis) >= 0
          ? snap.xAxis : "linear";
        yAxis = snap.yAxis === "log" ? "log"
          : "linear";
        stacked = !!snap.stacked &&
          (kind === "bar" || kind === "area");
        title = text(snap.title, 96);
        categories = (Array.isArray(snap.categories)
          ? snap.categories : [])
          .slice(0, MAX_CATEGORIES)
          .map(function (c) { return text(c, 64); });
        series = Object.create(null);
        order = [];
        selection = null;
        zoom = null;
        var needsData = false, dropped = 0;
        (Array.isArray(snap.series) ? snap.series : [])
          .slice(0, MAX_SERIES).forEach(function (raw) {
            if (isObj(raw) && num(raw.pointCount) > 0)
              needsData = true;
            var r = addSeries({ id: raw && raw.id,
              label: raw && raw.label,
              color: raw && raw.color,
              visible: raw && raw.visible,
              points: [] });
            if (!r.ok) dropped++;
          });
        if (isObj(snap.zoom))
          setZoom(snap.zoom);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        // Selection indexes into data that did not
        // restore; it is reported, not re-armed.
        return { ok: true, dropped: dropped,
          series: order.length, needsData: needsData,
          selectionDropped: !!snap.selection };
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

  return { createChartGraph: createChartGraph,
    KINDS: KINDS.slice(), AXES: AXES.slice(),
    MAX_SERIES: MAX_SERIES,
    MAX_POINTS: MAX_POINTS,
    ticksFor: ticksFor };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ChartGraph;
if (typeof globalThis !== "undefined")
  globalThis.ChartGraph = ChartGraph;
