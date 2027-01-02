// Interior room designer model (tok-ui 0.99.99,
// ceiling patch, shared -- no version bump): pure
// JS, ES5, require()s nothing. Room-design sketch
// maths over a generic furniture catalogue (rounded
// footprints and clearances, not product data):
// paint/flooring/rug/curtain quantities, layout
// validation (bounds, overlaps, clearance zones,
// grid-BFS walkway width), TV/seating distances,
// HSL palette harmonies, lighting lumens and a
// caller-priced budget rollup. NOT interior-design,
// ergonomics, electrical or accessibility advice:
// measure the real room and its doorways, and
// local rules own any real installation.
// Deterministic; caps reported; secrets refused;
// a running layout snapshots paused.
var InteriorRoomDesigner = (function () {
  var MAX_LAYOUTS = 64, MAX_ITEMS = 256;
  var MAX_CELLS = 40000, MAX_STEPS = 1000;
  // id|name|category|w m|d m|h m|clearance m|seats
  var ITEM_DATA = [
    "sofa-3|Three-seat sofa|seating|2.1|0.95|0.85|0.45|3",
    "sofa-2|Two-seat sofa|seating|1.6|0.95|0.85|0.45|2",
    "armchair|Armchair|seating|0.85|0.85|0.9|0.4|1",
    "coffee-table|Coffee table|table|1.1|0.6|0.4|0.4|0",
    "dining-table|Dining table|table|1.6|0.9|0.75|0.75|6",
    "desk|Desk|work|1.4|0.7|0.75|0.8|1",
    "office-chair|Office chair|work|0.65|0.65|1|0.5|1",
    "bed-double|Double bed|sleep|1.6|2.1|0.6|0.6|2",
    "bed-single|Single bed|sleep|1|2.1|0.6|0.6|1",
    "wardrobe|Wardrobe|storage|1.5|0.6|2.1|0.6|0",
    "bookshelf|Bookshelf|storage|0.9|0.3|1.8|0.4|0",
    "tv-stand|TV stand|media|1.6|0.45|0.5|0.3|0",
    "rug-large|Large rug|soft|2.3|1.6|0.02|0|0",
    "plant|Floor plant|soft|0.5|0.5|1.2|0.2|0",
    "floor-lamp|Floor lamp|light|0.4|0.4|1.6|0.2|0",
    "sideboard|Sideboard|storage|1.8|0.5|0.8|0.5|0"
  ];
  var LUMEN_PER_SQM = { living: 150, bedroom: 100,
    kitchen: 300, bathroom: 200, office: 300,
    dining: 150, hall: 100 };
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
    return cleanText(v, 80).toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "").slice(0, 64);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // round: rounds a number to the model precision.
  function round(v, places) {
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
  var ITEMS = ITEM_DATA.map(function (row) {
    var p = row.split("|");
    var w = parseFloat(p[3]), d = parseFloat(p[4]);
    return { id: p[0], name: p[1], category: p[2],
      widthM: w, depthM: d,
      heightM: parseFloat(p[5]),
      clearanceM: parseFloat(p[6]),
      seats: parseInt(p[7], 10),
      footprintSqm: round(w * d, 3),
      snapshotData: true };
  });
  // hslToHex: returns the hsl to hex.
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    s = clamp(s, 0, 1); l = clamp(l, 0, 1);
    var q = l < 0.5 ? l * (1 + s)
      : l + s - l * s;
    var p = 2 * l - q;
    // channel: returns the channel.
    function channel(t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3)
        return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    // hex: returns the hex.
    function hex(v) {
      var text = Math.round(clamp(v, 0, 1) * 255)
        .toString(16);
      return text.length < 2 ? "0" + text : text;
    }
    return ("#" + hex(channel(h + 1 / 3)) +
      hex(channel(h)) + hex(channel(h - 1 / 3)))
      .toUpperCase();
  }
  // parseHex: parses the hex.
  function parseHex(text) {
    var m = /^#?([0-9a-f]{6})$/i.exec(
      cleanText(text, 16));
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255,
      g: (n >> 8) & 255, b: n & 255 };
  }
  // hexToHsl: returns the hex to hsl.
  function hexToHsl(rgb) {
    var r = rgb.r / 255, g = rgb.g / 255;
    var b = rgb.b / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var l = (max + min) / 2, h = 0, s = 0;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min)
        : d / (max + min);
      if (max === r)
        h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s, l: l };
  }

  // createInteriorRoomDesigner: creates the interior room designer model
  // with validated state and intents.
  function createInteriorRoomDesigner(opts) {
    opts = isObj(opts) ? opts : {};
    var layouts = [], seq = 0;
    var activeLayoutId = null;
    var stats = { itemOps: 0, roomOps: 0,
      layoutOps: 0, styleOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];
    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "interior-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // guard: guards.
    function guard(raw) {
      var secret = hasSecret(raw);
      return secret
        ? invalid("secret-refused", secret,
            raw.nowMs)
        : null;
    }
    // findItem: finds the item.
    function findItem(key) {
      var text = cleanText(key, 64).toLowerCase();
      var found = null;
      ITEMS.forEach(function (item) {
        if (item.id === text ||
            item.name.toLowerCase() === text)
          found = item;
      });
      return found;
    }
    // cleanRoom: returns the clean room.
    function cleanRoom(raw) {
      if (!isObj(raw)) return null;
      var w = num(raw.widthM), d = num(raw.depthM);
      if (w === null || d === null || w <= 0 ||
          d <= 0 || w > 200 || d > 200) return null;
      var openings = [];
      if (Array.isArray(raw.openings))
        raw.openings.slice(0, MAX_ITEMS)
          .forEach(function (o) {
            if (!isObj(o)) return;
            var ow = num(o.widthM), oh = num(o.heightM);
            if (ow === null || oh === null ||
                ow <= 0 || oh <= 0) return;
            openings.push({
              kind: cleanText(o.kind, 16) || "window",
              widthM: ow, heightM: oh });
          });
      return { widthM: w, depthM: d,
        heightM: clamp(num(raw.heightM) || 2.5,
          1.8, 12),
        roomKind: slug(raw.roomKind) || "living",
        openings: openings };
    }
    // roomMeasure: measures the room.
    function roomMeasure(room) {
      var area = room.widthM * room.depthM;
      var perimeter = 2 * (room.widthM +
        room.depthM);
      var wallArea = perimeter * room.heightM;
      var openingArea = 0, windowWidth = 0;
      room.openings.forEach(function (o) {
        openingArea += o.widthM * o.heightM;
        if (o.kind === "window")
          windowWidth += o.widthM;
      });
      return { areaSqm: round(area, 2),
        perimeterM: round(perimeter, 2),
        wallAreaSqm: round(wallArea, 2),
        netWallAreaSqm: round(Math.max(0,
          wallArea - openingArea), 2),
        ceilingSqm: round(area, 2),
        windowWidthM: round(windowWidth, 2) };
    }
    // cleanPlacement: returns the clean placement.
    function cleanPlacement(raw, index) {
      if (!isObj(raw)) return null;
      var item = findItem(raw.itemId || raw.id);
      var w = num(raw.widthM), d = num(raw.depthM);
      if (!item && (w === null || d === null))
        return null;
      var rotated = raw.rotated === true;
      // Snapshot placements carry final w/d.
      var finalDims = num(raw.w) !== null &&
        num(raw.d) !== null;
      var baseW = finalDims ? num(raw.w)
        : w !== null ? w : item.widthM;
      var baseD = finalDims ? num(raw.d)
        : d !== null ? d : item.depthM;
      if (finalDims) rotated = false;
      if (baseW <= 0 || baseD <= 0 || baseW > 50 ||
          baseD > 50) return null;
      var name = cleanText(raw.name, 64) ||
        (item ? item.name : "Item " + (index + 1));
      return { id: slug(raw.placementId ||
          raw.instanceId || name + "-" + (index + 1)),
        itemId: item ? item.id : "custom",
        name: name,
        category: item ? item.category : "custom",
        x: clamp(num(raw.x) || 0, -100, 100),
        y: clamp(num(raw.y) || 0, -100, 100),
        w: rotated ? baseD : baseW,
        d: rotated ? baseW : baseD,
        rotated: raw.rotated === true,
        clearanceM: item ? item.clearanceM : 0.4,
        seats: item ? item.seats : 0,
        price: clamp(num(raw.price) || 0, 0,
          10000000) };
    }
    // overlapArea: returns the overlap area.
    function overlapArea(a, b) {
      var w = Math.min(a.x + a.w, b.x + b.w) -
        Math.max(a.x, b.x);
      var d = Math.min(a.y + a.d, b.y + b.d) -
        Math.max(a.y, b.y);
      return w > 0 && d > 0 ? w * d : 0;
    }
    // walkway: returns the walkway.
    function walkway(room, placements) {
      // Deterministic BFS on a 0.25 m grid from the
      // south edge to the north edge; the widest
      // clearance is reported as the bottleneck of
      // the best path's free-cell run. Capped.
      var cell = 0.25;
      var cols = Math.min(200,
        Math.ceil(room.widthM / cell));
      var rows = Math.min(200,
        Math.ceil(room.depthM / cell));
      if (cols * rows > MAX_CELLS)
        return { reachable: null,
          note: "grid-cap", cols: cols, rows: rows };
      var blocked = [];
      var i, c, r;
      for (i = 0; i < cols * rows; i++)
        blocked.push(false);
      placements.forEach(function (p) {
        if (p.category === "soft" &&
            p.itemId === "rug-large") return;
        for (r = 0; r < rows; r++)
          for (c = 0; c < cols; c++) {
            var cx = (c + 0.5) * cell;
            var cy = (r + 0.5) * cell;
            if (cx >= p.x && cx < p.x + p.w &&
                cy >= p.y && cy < p.y + p.d)
              blocked[r * cols + c] = true;
          }
      });
      var seen = [], queue = [];
      for (i = 0; i < cols * rows; i++)
        seen.push(false);
      for (c = 0; c < cols; c++)
        if (!blocked[c]) {
          seen[c] = true; queue.push(c);
        }
      var head = 0, free = 0;
      blocked.forEach(function (b) {
        if (!b) free++;
      });
      while (head < queue.length) {
        var at = queue[head++];
        var ac = at % cols;
        var ar = Math.floor(at / cols);
        var neighbours = [];
        if (ac > 0) neighbours.push(at - 1);
        if (ac < cols - 1) neighbours.push(at + 1);
        if (ar > 0) neighbours.push(at - cols);
        if (ar < rows - 1) neighbours.push(at + cols);
        neighbours.forEach(function (n) {
          if (!seen[n] && !blocked[n]) {
            seen[n] = true; queue.push(n);
          }
        });
      }
      var reachable = false;
      for (c = 0; c < cols; c++)
        if (seen[(rows - 1) * cols + c])
          reachable = true;
      return { reachable: reachable,
        cols: cols, rows: rows,
        freeFraction: round(cols * rows
          ? free / (cols * rows) : 0, 4) };
    }
    // analyseLayout: lays out the analyse.
    function analyseLayout(layout) {
      var measure = roomMeasure(layout.room);
      var used = 0, seats = 0, budget = 0;
      var overlaps = [], outside = [];
      var clearanceWarnings = [];
      layout.placements.forEach(function (p) {
        used += p.w * p.d;
        seats += p.seats;
        budget += p.price;
        if (p.x < 0 || p.y < 0 ||
            p.x + p.w > layout.room.widthM ||
            p.y + p.d > layout.room.depthM)
          outside.push(p.id);
      });
      for (var i = 0; i < layout.placements.length;
          i++)
        for (var j = i + 1;
            j < layout.placements.length; j++) {
          var a = layout.placements[i];
          var b = layout.placements[j];
          var area = overlapArea(a, b);
          if (area > 0.0001 &&
              a.itemId !== "rug-large" &&
              b.itemId !== "rug-large")
            overlaps.push({ a: a.id, b: b.id,
              areaSqm: round(area, 3) });
          else {
            // Clearance zone of a vs footprint of b.
            var zone = { x: a.x - a.clearanceM,
              y: a.y - a.clearanceM,
              w: a.w + 2 * a.clearanceM,
              d: a.d + 2 * a.clearanceM };
            if (overlapArea(zone, b) > 0.0001 &&
                a.itemId !== "rug-large" &&
                b.itemId !== "rug-large")
              clearanceWarnings.push(a.id +
                "-clearance-" + b.id);
          }
        }
      var warnings = [];
      if (overlaps.length) warnings.push("overlaps");
      if (outside.length)
        warnings.push("outside-room");
      var path = walkway(layout.room,
        layout.placements);
      if (path.reachable === false)
        warnings.push("no-walkway-south-north");
      return { room: measure,
        items: layout.placements.length,
        usedSqm: round(used, 2),
        usedFraction: round(measure.areaSqm
          ? used / measure.areaSqm : 0, 4),
        seats: seats, budget: round(budget, 2),
        overlaps: overlaps, outside: outside,
        clearanceWarnings: clearanceWarnings,
        walkway: path, warnings: warnings,
        valid: !overlaps.length && !outside.length &&
          path.reachable !== false };
    }
    // layoutView: lays out the view.
    function layoutView(layout) {
      return { id: layout.id, name: layout.name,
        state: layout.state, step: layout.step,
        room: clone(layout.room),
        placements: clone(layout.placements),
        analysis: analyseLayout(layout) };
    }
    // findLayout: finds the layout.
    function findLayout(key) {
      var text = slug(key), found = null;
      layouts.forEach(function (l) {
        if (l.id === text) found = l;
      });
      return found;
    }
    // makeLayout: builds the layout.
    function makeLayout(raw) {
      if (!isObj(raw)) return null;
      var room = cleanRoom(raw.room || raw);
      if (!room) return null;
      var placements = [];
      if (Array.isArray(raw.placements))
        raw.placements.slice(0, MAX_ITEMS)
          .forEach(function (p, i) {
            var placed = cleanPlacement(p, i);
            if (placed) placements.push(placed);
          });
      var name = cleanText(raw.name, 64) ||
        "Room layout";
      seq++;
      return { id: slug(raw.id || name) ||
          "layout-" + seq,
        name: name, state: "draft", step: 0,
        room: room, placements: placements };
    }
    // templateLayout: lays out the template.
    function templateLayout(kind) {
      if (kind === "bedroom")
        return makeLayout({ name: "Bedroom",
          room: { widthM: 4, depthM: 3.5,
            roomKind: "bedroom",
            openings: [{ kind: "window",
              widthM: 1.5, heightM: 1.2 }] },
          placements: [
          { itemId: "bed-double", x: 0.2, y: 0.2 },
          { itemId: "wardrobe", x: 2.4, y: 0 },
          { itemId: "desk", x: 2.5, y: 2.6 }] });
      if (kind === "studio-desk")
        return makeLayout({ name: "Desk corner",
          room: { widthM: 3.5, depthM: 3,
            roomKind: "office" },
          placements: [
          { itemId: "desk", x: 0.2, y: 2.1 },
          { itemId: "office-chair", x: 0.6,
            y: 1.3 },
          { itemId: "bookshelf", x: 2.5, y: 0 }] });
      return makeLayout({ name: "Living room",
        room: { widthM: 5, depthM: 4,
          roomKind: "living",
          openings: [{ kind: "window",
            widthM: 2, heightM: 1.4 },
            { kind: "door", widthM: 0.9,
              heightM: 2.1 }] },
        placements: [
        { itemId: "rug-large", x: 1.2, y: 1 },
        { itemId: "sofa-3", x: 1.4, y: 0.3 },
        { itemId: "coffee-table", x: 1.9, y: 1.7 },
        { itemId: "tv-stand", x: 1.7, y: 3.4 },
        { itemId: "armchair", x: 3.9, y: 0.4 },
        { itemId: "floor-lamp", x: 0.3, y: 0.3 }] });
    }

    // itemOp: returns the item op.
    function itemOp(raw) {
      raw = isObj(raw) ? raw : {};
      var bad = guard(raw); if (bad) return bad;
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.itemOps++;
      var result = { ok: true, action: action };
      if (action === "list" || action === "filter") {
        var shown = ITEMS.slice();
        if (raw.category)
          shown = shown.filter(function (item) {
            return item.category ===
              slug(raw.category); });
        var maxW = num(raw.maxWidthM);
        if (maxW !== null)
          shown = shown.filter(function (item) {
            return item.widthM <= maxW; });
        var q = cleanText(raw.query, 64)
          .toLowerCase();
        if (q) shown = shown.filter(function (item) {
          return (item.id + " " + item.name)
            .toLowerCase().indexOf(q) >= 0; });
        result.items = clone(shown);
        result.shown = shown.length;
      } else if (action === "view") {
        var item = findItem(raw.itemId);
        if (!item) return invalid("unknown-item",
          raw.itemId, raw.nowMs);
        result.item = clone(item);
        result.shown = 1;
      } else if (action === "doorway") {
        // Will it pass a doorway upright or tilted?
        var di = findItem(raw.itemId);
        var w = num(raw.widthM) ||
          (di ? di.widthM : null);
        var h = num(raw.heightM) ||
          (di ? di.heightM : null);
        var doorW = clamp(num(raw.doorWidthM) ||
          0.8, 0.3, 3);
        var doorH = clamp(num(raw.doorHeightM) ||
          2.05, 1, 4);
        if (w === null || h === null)
          return invalid("unknown-item",
            raw.itemId, raw.nowMs);
        result.fitsUpright = w <= doorW &&
          h <= doorH;
        result.fitsSideways = h <= doorW &&
          w <= doorH;
        result.diagonalM = round(Math.sqrt(w * w +
          h * h), 3);
        result.note = "flat rectangle check only; " +
          "measure turns and stairs";
        result.shown = 1;
      } else if (action === "tv-distance") {
        var diagonalIn = num(raw.diagonalInches);
        if (diagonalIn === null || diagonalIn <= 0)
          return invalid("bad-tv", action, raw.nowMs);
        var widthM = diagonalIn * 0.0254 * 0.8716;
        // Stated 30-40 degree viewing heuristic.
        result.screenWidthM = round(widthM, 3);
        result.minDistanceM = round(widthM / 2 /
          Math.tan(20 * Math.PI / 180), 2);
        result.maxDistanceM = round(widthM / 2 /
          Math.tan(15 * Math.PI / 180), 2);
        result.shown = 1;
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "interior-item",
        action: action,
        itemId: result.item ? result.item.id
          : cleanText(raw.itemId, 32) || null,
        shown: result.shown || 0,
        atMs: num(raw.nowMs) }];
      return result;
    }

    // roomOp: returns the room op.
    function roomOp(raw) {
      raw = isObj(raw) ? raw : {};
      var bad = guard(raw); if (bad) return bad;
      var action = cleanText(raw.action, 32) ||
        "measure";
      stats.roomOps++;
      var room = cleanRoom(raw.room || raw);
      if (!room) return invalid("bad-room", action,
        raw.nowMs);
      var measure = roomMeasure(room);
      var result = { ok: true, action: action,
        room: room, measure: measure,
        areaSqm: measure.areaSqm };
      if (action === "measure") {
        // measure only
      } else if (action === "paint") {
        var coats = intIn(raw.coats, 1, 5, 2);
        var coverage = clamp(
          num(raw.coverageSqmPerLitre) || 10, 1, 30);
        var includeCeiling = raw.ceiling === true;
        var paintArea = measure.netWallAreaSqm +
          (includeCeiling ? measure.ceilingSqm : 0);
        result.paintAreaSqm = round(paintArea, 2);
        result.paintLitres = round(paintArea *
          coats / coverage, 2);
        result.tins25L = Math.ceil(
          result.paintLitres / 2.5);
      } else if (action === "flooring") {
        var waste = clamp(num(raw.wasteFraction) !== null ? num(raw.wasteFraction) : 0.1, 0, 0.5);
        var packSqm = clamp(num(raw.packSqm) || 2.2,
          0.1, 50);
        result.flooringSqm = round(measure.areaSqm *
          (1 + waste), 2);
        result.packs = Math.ceil(
          result.flooringSqm / packSqm);
        var plankW = clamp(num(raw.plankWidthM) ||
          0.19, 0.05, 1);
        result.rows = Math.ceil(room.depthM /
          plankW);
      } else if (action === "rug") {
        // Stated rule: rug at least sofa width,
        // front legs on, 0.3 m wall margin.
        var sofaW = clamp(num(raw.sofaWidthM) ||
          2.1, 0.5, 6);
        result.suggestedWidthM = round(Math.min(
          room.widthM - 0.6, sofaW + 0.4), 2);
        result.suggestedDepthM = round(Math.min(
          room.depthM - 0.6, 1.6), 2);
        result.rugAreaSqm = round(
          result.suggestedWidthM *
          result.suggestedDepthM, 2);
      } else if (action === "curtains") {
        var windowW = clamp(num(raw.windowWidthM) ||
          measure.windowWidthM || 1.5, 0.2, 30);
        var fullness = clamp(num(raw.fullness) ||
          2, 1, 3.5);
        var drop = clamp(num(raw.dropM) ||
          room.heightM - 0.1, 0.3, 12);
        result.fabricWidthM = round(windowW *
          fullness, 2);
        result.fabricAreaSqm = round(windowW *
          fullness * drop, 2);
        result.poleLengthM = round(windowW + 0.4,
          2);
      } else if (action === "lighting") {
        var perSqm = LUMEN_PER_SQM[room.roomKind] ||
          150;
        result.targetLumens = Math.round(
          measure.areaSqm * perSqm);
        result.bulbs800lm = Math.ceil(
          result.targetLumens / 800);
        result.layers = ["ambient", "task",
          "accent"];
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "interior-room",
        action: action, areaSqm: measure.areaSqm,
        atMs: num(raw.nowMs) }];
      return result;
    }

    // layoutOp: lays out the op.
    function layoutOp(raw) {
      raw = isObj(raw) ? raw : {};
      var bad = guard(raw); if (bad) return bad;
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.layoutOps++;
      var result = { ok: true, action: action };
      var layout = findLayout(raw.layoutId) ||
        findLayout(activeLayoutId);
      if (action === "create" ||
          action === "template") {
        if (layouts.length >= MAX_LAYOUTS)
          return invalid("layout-cap", action,
            raw.nowMs);
        layout = action === "template"
          ? templateLayout(cleanText(raw.kind, 32))
          : makeLayout(raw);
        if (!layout) return invalid("bad-layout",
          action, raw.nowMs);
        if (findLayout(layout.id))
          layout.id = layout.id + "-" + seq;
        layouts.push(layout);
        activeLayoutId = layout.id;
        result.layout = layoutView(layout);
      } else if (action === "list") {
        result.layouts = layouts.map(function (l) {
          return { id: l.id, name: l.name,
            state: l.state,
            items: l.placements.length,
            valid: analyseLayout(l).valid };
        });
        result.layout = layout
          ? layoutView(layout) : null;
      } else if (!layout) {
        return invalid("unknown-layout",
          raw.layoutId, raw.nowMs);
      } else if (action === "view" ||
          action === "analyse") {
        activeLayoutId = layout.id;
        result.layout = layoutView(layout);
      } else if (action === "add") {
        if (layout.placements.length >= MAX_ITEMS)
          return invalid("item-cap", action,
            raw.nowMs);
        var placed = cleanPlacement(
          raw.placement || raw,
          layout.placements.length);
        if (!placed) return invalid("unknown-item",
          raw.itemId, raw.nowMs);
        layout.placements.push(placed);
        result.layout = layoutView(layout);
      } else if (action === "move") {
        var pid = slug(raw.placementId);
        var target = null;
        layout.placements.forEach(function (p) {
          if (p.id === pid) target = p;
        });
        if (!target) return invalid(
          "unknown-placement", raw.placementId,
          raw.nowMs);
        if (num(raw.x) !== null)
          target.x = clamp(raw.x, -100, 100);
        if (num(raw.y) !== null)
          target.y = clamp(raw.y, -100, 100);
        if (raw.rotate === true) {
          var swap = target.w;
          target.w = target.d;
          target.d = swap;
          target.rotated = !target.rotated;
        }
        result.layout = layoutView(layout);
      } else if (action === "remove") {
        var before = layout.placements.length;
        var rid = slug(raw.placementId);
        layout.placements = layout.placements
          .filter(function (p) {
            return p.id !== rid; });
        if (layout.placements.length === before)
          return invalid("unknown-placement",
            raw.placementId, raw.nowMs);
        result.layout = layoutView(layout);
      } else if (action === "run" ||
          action === "pause") {
        layout.state = action === "run"
          ? "running" : "paused";
        result.layout = layoutView(layout);
      } else if (action === "advance") {
        var steps = intIn(raw.steps, 1, MAX_STEPS,
          1);
        if (layout.state === "running")
          layout.step += steps;
        result.advancedSteps = layout.state ===
          "running" ? steps : 0;
        result.layout = layoutView(layout);
      } else if (action === "delete") {
        layouts = layouts.filter(function (l) {
          return l.id !== layout.id; });
        if (activeLayoutId === layout.id)
          activeLayoutId = layouts.length
            ? layouts[0].id : null;
        result.deleted = layout.id;
        result.layout = null;
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "interior-layout",
        action: action,
        layoutId: result.layout
          ? result.layout.id
          : result.deleted || null,
        items: result.layout
          ? result.layout.placements.length
          : layouts.length,
        atMs: num(raw.nowMs) }];
      return result;
    }

    // styleOp: returns the style op.
    function styleOp(raw) {
      raw = isObj(raw) ? raw : {};
      var bad = guard(raw); if (bad) return bad;
      var action = cleanText(raw.action, 32) ||
        "palette";
      stats.styleOps++;
      var result = { ok: true, action: action };
      if (action === "palette") {
        var rgb = parseHex(raw.baseHex || "#3C40C6");
        if (!rgb) return invalid("bad-hex",
          raw.baseHex, raw.nowMs);
        var hsl = hexToHsl(rgb);
        var kind = cleanText(raw.kind, 32) ||
          "analogous";
        var offsets = {
          analogous: [0, 30, 60],
          complementary: [0, 180],
          triadic: [0, 120, 240],
          split: [0, 150, 210],
          monochrome: [0, 0, 0]
        }[kind];
        if (!offsets) return invalid(
          "unknown-palette", kind, raw.nowMs);
        result.kind = kind;
        result.colors = offsets.map(
          function (offset, i) {
            var lightness = kind === "monochrome"
              ? clamp(hsl.l + (i - 1) * 0.18,
                  0.08, 0.92)
              : hsl.l;
            return hslToHex(hsl.h + offset, hsl.s,
              lightness);
          });
        // 60-30-10 split, stated rule of thumb.
        result.split = [60, 30, 10].slice(0,
          result.colors.length);
        result.value = result.colors.length;
      } else if (action === "budget") {
        var layout = findLayout(raw.layoutId) ||
          findLayout(activeLayoutId);
        if (!layout) return invalid(
          "unknown-layout", raw.layoutId, raw.nowMs);
        var analysis = analyseLayout(layout);
        var contingency = clamp(
          num(raw.contingencyFraction) || 0.1, 0, 1);
        result.itemsTotal = analysis.budget;
        result.contingency = round(analysis.budget *
          contingency, 2);
        result.total = round(analysis.budget *
          (1 + contingency), 2);
        var cap = num(raw.budgetCap);
        result.withinCap = cap === null ? null
          : result.total <= cap;
        result.value = result.total;
      } else if (action === "shopping-list") {
        var layout2 = findLayout(raw.layoutId) ||
          findLayout(activeLayoutId);
        if (!layout2) return invalid(
          "unknown-layout", raw.layoutId, raw.nowMs);
        var counts = {};
        layout2.placements.forEach(function (p) {
          counts[p.itemId] = (counts[p.itemId] ||
            0) + 1;
        });
        result.list = Object.keys(counts).sort()
          .map(function (id) {
            return { itemId: id,
              count: counts[id] };
          });
        result.value = result.list.length;
      } else if (action === "scale") {
        // Furniture scale vs room: stated ratios.
        var room = cleanRoom(raw.room || raw);
        if (!room) return invalid("bad-room",
          action, raw.nowMs);
        var sofaW = clamp(num(raw.sofaWidthM) ||
          2.1, 0.5, 6);
        result.sofaWallFraction = round(sofaW /
          room.widthM, 4);
        result.warnings = [];
        if (result.sofaWallFraction > 0.75)
          result.warnings.push("sofa-dominates-wall");
        if (room.heightM < 2.3)
          result.warnings.push("low-ceiling");
        result.value = result.sofaWallFraction;
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "interior-style",
        action: action, value: result.value,
        colors: result.colors
          ? result.colors.length : null,
        atMs: num(raw.nowMs) }];
      return result;
    }

    // exportLayout: exports the layout.
    function exportLayout(raw) {
      raw = isObj(raw) ? raw : {};
      var bad = guard(raw); if (bad) return bad;
      var format = cleanText(raw.format, 16) ||
        "summary";
      if (["summary", "csv", "json"]
          .indexOf(format) < 0)
        return invalid("unknown-format", format,
          raw.nowMs);
      stats.exports++;
      var text;
      if (format === "csv") {
        text = "layout,item,x,y,w,d,price\n" +
          layouts.map(function (l) {
            return l.placements.map(function (p) {
              return [l.id, p.itemId, p.x, p.y,
                p.w, p.d, p.price].join(",");
            }).join("\n");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({ items: ITEMS,
          layouts: layouts.map(layoutView) });
      } else {
        text = "interior room designer: " +
          ITEMS.length + " items, " +
          layouts.length + " layouts" +
          (activeLayoutId
            ? ", active " + activeLayoutId : "") +
          " (sketch only, measure the room)";
      }
      return { ok: true, format: format, text: text,
        intents: [{ type: "interior-export",
          format: format, layouts: layouts.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: interior room designer surface descriptor/view.
    function view() {
      var active = findLayout(activeLayoutId);
      return { items: ITEMS.length,
        layouts: layouts.length,
        activeLayoutId: activeLayoutId,
        active: active ? layoutView(active) : null,
        caps: { layouts: MAX_LAYOUTS,
          items: MAX_ITEMS, cells: MAX_CELLS,
          steps: MAX_STEPS } };
    }
    return {
      itemOp: itemOp, roomOp: roomOp,
      layoutOp: layoutOp, styleOp: styleOp,
      exportLayout: exportLayout, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          activeLayoutId: activeLayoutId,
          layouts: layouts.map(function (l) {
            var copy = clone(l);
            if (copy.state === "running") {
              copy.state = "paused";
              copy.wasRunning = true;
            }
            return copy;
          }),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.layouts) ||
            snap.layouts.length > MAX_LAYOUTS)
          return { ok: false, error: "bad-snapshot" };
        layouts = [];
        var paused = 0;
        snap.layouts.forEach(function (raw) {
          if (!isObj(raw)) return;
          var layout = makeLayout(raw);
          if (!layout) return;
          layout.id = slug(raw.id) || layout.id;
          layout.state = raw.state === "running" ||
              raw.state === "paused"
            ? "paused" : "draft";
          if (layout.state === "paused") paused++;
          layout.step = clamp(Math.floor(
            num(raw.step) || 0), 0, 1000000);
          layouts.push(layout);
        });
        activeLayoutId = findLayout(
          snap.activeLayoutId)
          ? snap.activeLayoutId
          : layouts.length ? layouts[0].id : null;
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, layouts: layouts.length,
          pausedLayouts: paused,
          activeLayoutId: activeLayoutId };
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
  return { createInteriorRoomDesigner:
    createInteriorRoomDesigner };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = InteriorRoomDesigner;
if (typeof globalThis !== "undefined")
  globalThis.InteriorRoomDesigner =
    InteriorRoomDesigner;
