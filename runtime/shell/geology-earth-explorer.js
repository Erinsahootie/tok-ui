// Geology/earth model (tok-ui 0.99.99, same
// ceiling patch): pure JS, ES5, require()s
// nothing. Rounded learning-grade Earth layers,
// rocks/minerals, plates, quake arithmetic and
// geologic time. No hazard, prospecting, drilling
// or prediction claim: magnitudes/energies are
// textbook formulae, depths/temperatures are
// approximate textbook ranges, plate motions are
// rounded snapshot values. The host paints the
// cross-section; the model owns the catalogues,
// lookups, identification scoring and cycle paths.
// Deterministic; caps reported; secrets refused.
var GeologyEarthModel = (function () {
  var MAX_CUSTOM = 64, MAX_NOTES = 128;
  var EARTH_RADIUS_KM = 6371;
  // id|name|fromKm|toKm|state|density|tempC|made of
  var LAYER_DATA = [
    "continental-crust|Continental crust|0|35|solid|2.7|15-400|granitic rock",
    "oceanic-crust|Oceanic crust|0|8|solid|3.0|2-200|basalt and gabbro",
    "lithosphere|Lithosphere|0|100|rigid solid|3.3|15-1300|crust plus uppermost mantle",
    "asthenosphere|Asthenosphere|100|410|weak ductile solid|3.4|1300-1600|peridotite, partly molten in places",
    "upper-mantle|Upper mantle|410|660|solid, convecting|3.7|1600-1900|olivine-rich silicate",
    "lower-mantle|Lower mantle|660|2890|solid, convecting|4.9|1900-3700|bridgmanite and ferropericlase",
    "outer-core|Outer core|2890|5150|liquid|11|3700-5000|iron-nickel alloy",
    "inner-core|Inner core|5150|6371|solid|12.8|5000-6000|iron-nickel alloy"
  ];
  // id|name|kind|texture|colour|hardness|forms
  var ROCK_DATA = [
    "granite|Granite|igneous|coarse crystals|pale pink-grey|6|slow cooling underground",
    "basalt|Basalt|igneous|fine grains|dark grey-black|6|lava cooling at surface",
    "obsidian|Obsidian|igneous|glassy|black|5.5|lava quenching very fast",
    "pumice|Pumice|igneous|frothy holes|pale grey|6|gas-rich lava, can float",
    "gabbro|Gabbro|igneous|coarse crystals|dark green-black|6|slow cooling underground",
    "rhyolite|Rhyolite|igneous|fine grains|pale pink|6|silica-rich lava",
    "sandstone|Sandstone|sedimentary|sandy grains|tan-red|6|compacted sand",
    "limestone|Limestone|sedimentary|fine or fossil shells|pale grey|3|shells and lime mud",
    "shale|Shale|sedimentary|thin layers|grey-brown|3|compacted mud",
    "conglomerate|Conglomerate|sedimentary|rounded pebbles|mixed|5|cemented river gravel",
    "coal|Coal|sedimentary|banded, light|black|2.5|buried plant matter",
    "chalk|Chalk|sedimentary|soft fine|white|2|microscopic shells",
    "marble|Marble|metamorphic|interlocking crystals|white-veined|3|limestone under heat and pressure",
    "slate|Slate|metamorphic|flat sheets|dark grey|4|shale under pressure",
    "gneiss|Gneiss|metamorphic|banded crystals|striped grey-pink|6.5|granite-grade heat and pressure",
    "schist|Schist|metamorphic|wavy mica flakes|silvery|4|mudstone under heat and pressure",
    "quartzite|Quartzite|metamorphic|fused grains|pale grey-pink|7|sandstone under heat and pressure",
    "hornfels|Hornfels|metamorphic|fine hard|dark brown|6|baking beside magma"
  ];
  var MINERALS = [
    ["talc", 1], ["gypsum", 2], ["calcite", 3],
    ["fluorite", 4], ["apatite", 5],
    ["feldspar", 6], ["quartz", 7], ["topaz", 8],
    ["corundum", 9], ["diamond", 10]
  ];
  // id|name|motion mm/yr|note
  var PLATE_DATA = [
    "pacific|Pacific Plate|70|mostly oceanic, ringed by subduction",
    "north-american|North American Plate|25|carries North America and half the Atlantic",
    "south-american|South American Plate|30|carries South America",
    "african|African Plate|25|carries Africa, splitting in the east",
    "eurasian|Eurasian Plate|20|carries Europe and most of Asia",
    "indo-australian|Indo-Australian Plate|60|India colliding into Asia",
    "antarctic|Antarctic Plate|10|ringed by spreading ridges",
    "nazca|Nazca Plate|80|subducting under South America",
    "cocos|Cocos Plate|70|subducting under Central America",
    "arabian|Arabian Plate|30|pushing into Eurasia",
    "philippine|Philippine Sea Plate|50|island arcs on its edges",
    "juan-de-fuca|Juan de Fuca Plate|30|small plate off the Pacific Northwest"
  ];
  // name|fromMa|toMa|note (Ma = million years ago)
  var TIME_DATA = [
    "Hadean|4600|4000|Earth forms, oceans condense",
    "Archean|4000|2500|first life, continents grow",
    "Proterozoic|2500|541|oxygen rises, complex cells",
    "Cambrian|541|485|animal body plans diversify",
    "Ordovician|485|444|marine life flourishes",
    "Silurian|444|419|plants and fish spread",
    "Devonian|419|359|forests and tetrapods",
    "Carboniferous|359|299|coal forests, giant insects",
    "Permian|299|252|Pangaea, ends in mass extinction",
    "Triassic|252|201|first dinosaurs and mammals",
    "Jurassic|201|145|dinosaurs dominate, birds appear",
    "Cretaceous|145|66|flowering plants, ends with asteroid",
    "Paleogene|66|23|mammals diversify",
    "Neogene|23|2.6|grasslands, human ancestors",
    "Quaternary|2.6|0|ice ages and humans"
  ];
  var CYCLE = {
    magma: ["igneous"], igneous: ["sediment",
      "metamorphic", "magma"],
    sediment: ["sedimentary"],
    sedimentary: ["metamorphic", "magma",
      "sediment"],
    metamorphic: ["magma", "sediment"]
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
  var LAYERS = LAYER_DATA.map(function (row) {
    var p = row.split("|");
    return { id: p[0], name: p[1],
      fromKm: parseFloat(p[2]),
      toKm: parseFloat(p[3]), state: p[4],
      densityGCm3: parseFloat(p[5]),
      tempRangeC: p[6], composition: p[7],
      approximate: true };
  });
  var ROCKS = ROCK_DATA.map(function (row) {
    var p = row.split("|");
    return { id: p[0], name: p[1], kind: p[2],
      texture: p[3], colour: p[4],
      hardness: parseFloat(p[5]), forms: p[6],
      builtin: true };
  });
  var PLATES = PLATE_DATA.map(function (row) {
    var p = row.split("|");
    return { id: p[0], name: p[1],
      motionMmYr: parseFloat(p[2]), note: p[3],
      snapshotData: true };
  });
  var TIMES = TIME_DATA.map(function (row) {
    var p = row.split("|");
    return { name: p[0], fromMa: parseFloat(p[1]),
      toMa: parseFloat(p[2]), note: p[3] };
  });

  // createGeologyEarthModel: creates the geology earth model model with
  // validated state and intents.
  function createGeologyEarthModel(opts) {
    opts = isObj(opts) ? opts : {};
    var custom = [], marks = {}, seq = 0;
    var stats = { layerOps: 0, rockOps: 0,
      plateOps: 0, quakeOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];
    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "earth-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // rockCatalog: returns the rock catalog.
    function rockCatalog() {
      return ROCKS.concat(custom);
    }
    // findRock: finds the rock.
    function findRock(key) {
      var text = cleanText(key, 80).toLowerCase();
      var found = null;
      rockCatalog().forEach(function (r) {
        if (r.id === text ||
            r.name.toLowerCase() === text) found = r;
      });
      return found;
    }
    // findPlate: finds the plate.
    function findPlate(key) {
      var text = cleanText(key, 80).toLowerCase();
      var found = null;
      PLATES.forEach(function (p) {
        if (p.id === text ||
            p.name.toLowerCase() === text) found = p;
      });
      return found;
    }
    // layerOp: returns the layer op.
    function layerOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.layerOps++;
      var result = { ok: true, action: action,
        layers: clone(LAYERS) };
      if (action === "at-depth") {
        var depth = num(raw.depthKm);
        if (depth === null || depth < 0 ||
            depth > EARTH_RADIUS_KM)
          return invalid("bad-depth", action,
            raw.nowMs);
        var ocean = !!raw.oceanic;
        var hits = LAYERS.filter(function (l) {
          if (depth < l.fromKm || depth >= l.toKm)
            return false;
          if (l.id === "continental-crust" && ocean)
            return false;
          if (l.id === "oceanic-crust" && !ocean)
            return false;
          return true;
        });
        result.depthKm = depth;
        result.atDepth = clone(hits);
        result.fractionToCentre = round(
          depth / EARTH_RADIUS_KM, 5);
        // Crude linear geotherm for teaching only.
        result.estimatedTempC = depth < 100
          ? Math.round(15 + depth * 25)
          : Math.round(1300 +
              (depth - 100) * 0.55);
        result.tempNote = "rough teaching estimate";
      } else if (action === "cross-section") {
        var main = ["continental-crust",
          "lithosphere", "asthenosphere",
          "upper-mantle", "lower-mantle",
          "outer-core", "inner-core"];
        result.rings = main.map(function (id) {
          var layer = null;
          LAYERS.forEach(function (l) {
            if (l.id === id) layer = l;
          });
          return { id: id, name: layer.name,
            outerPermille: Math.round(1000 *
              (1 - layer.fromKm / EARTH_RADIUS_KM)),
            innerPermille: Math.round(1000 *
              (1 - layer.toKm / EARTH_RADIUS_KM)),
            state: layer.state };
        });
        result.note = "true scale: crust is a hairline";
      } else if (action === "pressure") {
        var d = num(raw.depthKm);
        if (d === null || d < 0 ||
            d > EARTH_RADIUS_KM)
          return invalid("bad-depth", action,
            raw.nowMs);
        // Textbook pressure anchors (depth km, GPa)
        // interpolated: a constant-g density integral
        // overshoots the centre badly, so anchor it.
        var anchors = [[0, 0], [35, 1], [100, 3.3],
          [410, 13.5], [660, 23.8], [2890, 135],
          [5150, 330], [6371, 360]];
        var pressure = 360;
        for (var ai = 1; ai < anchors.length; ai++)
          if (d <= anchors[ai][0]) {
            var lo = anchors[ai - 1], hi =
              anchors[ai];
            pressure = lo[1] + (hi[1] - lo[1]) *
              (d - lo[0]) / (hi[0] - lo[0]);
            break;
          }
        result.depthKm = d;
        result.pressureGPa = round(pressure, 3);
        result.pressureNote =
          "interpolated textbook anchors, approximate";
      } else if (action !== "list") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "earth-layer",
        action: action,
        depthKm: result.depthKm || null,
        layers: LAYERS.length,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // rockOp: returns the rock op.
    function rockOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.rockOps++;
      var rock = null, shown = rockCatalog();
      var extra = {};
      if (action === "add") {
        if (custom.length >= MAX_CUSTOM)
          return invalid("custom-cap", action,
            raw.nowMs);
        var name = cleanText(raw.name, 64);
        var kind = cleanText(raw.kind, 24);
        if (!name || ["igneous", "sedimentary",
            "metamorphic"].indexOf(kind) < 0)
          return invalid("bad-rock", name, raw.nowMs);
        rock = { id: slug(raw.id || name) ||
            "rock-" + (++seq),
          name: name, kind: kind,
          texture: cleanText(raw.texture, 64) ||
            "unspecified",
          colour: cleanText(raw.colour, 48) ||
            "unspecified",
          hardness: clamp(num(raw.hardness) === null
            ? 5 : raw.hardness, 1, 10),
          forms: cleanText(raw.forms, 96) ||
            "caller-described", builtin: false };
        if (findRock(rock.id)) rock.id += "-" + (++seq);
        custom.push(rock);
        shown = [rock];
      } else if (action === "remove") {
        rock = findRock(raw.rockId || raw.id);
        if (!rock || rock.builtin)
          return invalid(rock
            ? "builtin-not-removable" : "unknown-rock",
            raw.rockId, raw.nowMs);
        custom = custom.filter(function (r) {
          return r !== rock;
        });
        shown = [];
      } else if (action === "view" ||
          action === "mark" || action === "note") {
        rock = findRock(raw.rockId || raw.id);
        if (!rock)
          return invalid("unknown-rock", raw.rockId,
            raw.nowMs);
        if (action !== "view") {
          if (!marks[rock.id]) marks[rock.id] = {};
          if (action === "note") {
            if (Object.keys(marks).length >
                MAX_NOTES && !marks[rock.id].note)
              return invalid("note-cap", action,
                raw.nowMs);
            marks[rock.id].note =
              cleanText(raw.note, 512);
          } else {
            marks[rock.id].collected =
              raw.value === undefined
                ? !marks[rock.id].collected
                : !!raw.value;
          }
        }
        shown = [rock];
      } else if (action === "identify") {
        var clues = {
          kind: cleanText(raw.kind, 24),
          texture: cleanText(raw.texture, 64)
            .toLowerCase(),
          colour: cleanText(raw.colour, 48)
            .toLowerCase(),
          hardness: num(raw.hardness) };
        var scored = rockCatalog().map(
          function (r) {
            var score = 0, why = [];
            if (clues.kind && r.kind === clues.kind) {
              score += 3; why.push("kind");
            }
            if (clues.texture &&
                r.texture.toLowerCase()
                  .indexOf(clues.texture) >= 0) {
              score += 3; why.push("texture");
            }
            if (clues.colour &&
                r.colour.toLowerCase()
                  .indexOf(clues.colour) >= 0) {
              score += 2; why.push("colour");
            }
            if (clues.hardness !== null &&
                Math.abs(r.hardness -
                  clues.hardness) <= 0.5) {
              score += 2; why.push("hardness");
            }
            return { rock: clone(r), score: score,
              matched: why };
          }).filter(function (s) {
            return s.score > 0;
          }).sort(function (a, b) {
            return b.score - a.score ||
              (a.rock.name < b.rock.name ? -1 : 1);
          });
        extra.candidates = scored.slice(0, 5);
        extra.note = "clue scoring, not a lab ID";
        shown = scored.slice(0, 5).map(
          function (s) { return s.rock; });
      } else if (action === "mohs") {
        var h = num(raw.hardness);
        extra.minerals = MINERALS.map(
          function (m) {
            return { name: m[0], hardness: m[1] };
          });
        if (h !== null) {
          extra.scratches = MINERALS.filter(
            function (m) { return h > m[1]; })
            .map(function (m) { return m[0]; });
          extra.scratchedBy = MINERALS.filter(
            function (m) { return m[1] > h; })
            .map(function (m) { return m[0]; });
        }
        shown = [];
      } else if (action === "cycle") {
        var from = cleanText(raw.from, 24)
          .toLowerCase();
        var to = cleanText(raw.to, 24).toLowerCase();
        if (!CYCLE[from] ||
            (!CYCLE[to] && to !== "igneous"))
          return invalid("bad-cycle-node", from,
            raw.nowMs);
        // Breadth-first shortest rock-cycle path.
        var queue = [[from]], seen = {}, path = null;
        seen[from] = true;
        while (queue.length && !path) {
          var cur = queue.shift();
          var node = cur[cur.length - 1];
          if (node === to && cur.length > 1) {
            path = cur; break;
          }
          (CYCLE[node] || []).forEach(
            function (next) {
              if (next === to) {
                path = cur.concat([next]);
              } else if (!seen[next]) {
                seen[next] = true;
                queue.push(cur.concat([next]));
              }
            });
        }
        extra.path = path;
        extra.transitions = CYCLE;
        shown = [];
      } else if (action === "list" ||
          action === "search" ||
          action === "filter") {
        var query = cleanText(raw.query, 64)
          .toLowerCase();
        shown = rockCatalog().filter(function (r) {
          if (query && (r.name + " " + r.kind +
              " " + r.texture + " " + r.colour)
              .toLowerCase().indexOf(query) < 0)
            return false;
          if (raw.kind && r.kind !==
              cleanText(raw.kind, 24)) return false;
          if (num(raw.minHardness) !== null &&
              r.hardness < raw.minHardness)
            return false;
          return true;
        });
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var result = { ok: true, action: action,
        rock: rock ? clone(rock) : null,
        rocks: clone(shown),
        collected: Object.keys(marks).filter(
          function (id) {
            return marks[id].collected;
          }).length,
        intents: [{ type: "earth-rock",
          action: action,
          rockId: rock ? rock.id : null,
          shown: shown.length,
          atMs: num(raw.nowMs) }] };
      Object.keys(extra).forEach(function (k) {
        result[k] = extra[k];
      });
      return result;
    }
    // plateOp: returns the plate op.
    function plateOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.plateOps++;
      var result = { ok: true, action: action,
        plates: clone(PLATES) };
      if (action === "boundary") {
        var kind = cleanText(raw.kind, 24)
          .toLowerCase();
        var kinds = {
          convergent: { motion: "towards each other",
            features: ["subduction zone or " +
              "mountain belt", "volcanic arc",
              "deep earthquakes", "ocean trench"],
            example: "Nazca under South America " +
              "(Andes)" },
          divergent: { motion: "away from each other",
            features: ["mid-ocean ridge or rift",
              "new crust", "shallow earthquakes",
              "basalt volcanism"],
            example: "Mid-Atlantic Ridge (Iceland)" },
          transform: { motion: "sliding past",
            features: ["strike-slip fault",
              "shallow earthquakes",
              "no new crust", "offset streams"],
            example: "San Andreas Fault" }
        };
        if (!kinds[kind])
          return invalid("unknown-boundary", kind,
            raw.nowMs);
        result.boundary = kind;
        result.detail = kinds[kind];
      } else if (action === "classify") {
        // Relative velocity of B vs A across a
        // boundary whose normal points A -> B.
        var vx = num(raw.vx), vy = num(raw.vy);
        if (vx === null || vy === null)
          return invalid("bad-velocity", action,
            raw.nowMs);
        result.relativeMmYr = round(
          Math.sqrt(vx * vx + vy * vy), 2);
        result.boundary = Math.abs(vx) < 1 &&
            Math.abs(vy) >= 1 ? "transform"
          : vx < -1 ? "convergent"
          : vx > 1 ? "divergent" : "quiet";
        result.oblique = Math.abs(vx) >= 1 &&
          Math.abs(vy) >= 1;
        result.note = "vx across boundary, vy along it";
      } else if (action === "drift") {
        var plate = findPlate(raw.plateId || raw.id);
        var years = num(raw.years);
        if (!plate)
          return invalid("unknown-plate",
            raw.plateId, raw.nowMs);
        if (years === null || years < 0 ||
            years > 1e9)
          return invalid("bad-years", action,
            raw.nowMs);
        result.plate = clone(plate);
        result.years = years;
        result.distanceKm = round(
          plate.motionMmYr * years / 1e6, 3);
        result.note = "constant rounded rate assumed";
      } else if (action === "view") {
        var one = findPlate(raw.plateId || raw.id);
        if (!one)
          return invalid("unknown-plate",
            raw.plateId, raw.nowMs);
        result.plates = [clone(one)];
        result.plate = clone(one);
      } else if (action !== "list") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "earth-plate",
        action: action,
        boundary: result.boundary || null,
        plates: result.plates.length,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // quakeOp: returns the quake op.
    function quakeOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "magnitude";
      stats.quakeOps++;
      var result = { ok: true, action: action };
      if (action === "magnitude") {
        var mag = num(raw.magnitude);
        if (mag === null || mag < -2 || mag > 10.5)
          return invalid("bad-magnitude", action,
            raw.nowMs);
        var energyJ = Math.pow(10, 1.5 * mag + 4.8);
        result.magnitude = mag;
        result.energyJoules = energyJ;
        result.energyLog10J = round(
          1.5 * mag + 4.8, 3);
        result.tntTonnes = round(
          energyJ / 4.184e9, 3);
        result.classLabel = mag < 2 ? "micro"
          : mag < 4 ? "minor" : mag < 5 ? "light"
          : mag < 6 ? "moderate" : mag < 7 ?
            "strong" : mag < 8 ? "major" : "great";
        result.amplitudeVsMag5 = round(
          Math.pow(10, mag - 5), 3);
        result.note = "energy formula estimate only";
        if (num(raw.compareMagnitude) !== null)
          result.energyRatio = round(Math.pow(10,
            1.5 * (mag - raw.compareMagnitude)), 3);
      } else if (action === "distance") {
        var lag = num(raw.lagSeconds);
        var vp = clamp(num(raw.vpKmS) === null
          ? 6.0 : raw.vpKmS, 1, 15);
        var vs = clamp(num(raw.vsKmS) === null
          ? 3.5 : raw.vsKmS, 0.5, 10);
        if (lag === null || lag < 0 || vp <= vs)
          return invalid("bad-lag", action,
            raw.nowMs);
        result.lagSeconds = lag;
        result.distanceKm = round(
          lag * vp * vs / (vp - vs), 2);
        result.ruleOfThumbKm = round(lag * 8, 2);
        result.note = "flat-layer P/S estimate";
      } else if (action === "time") {
        var ma = num(raw.ma);
        result.periods = clone(TIMES);
        if (ma !== null) {
          if (ma < 0 || ma > 4600)
            return invalid("bad-ma", action,
              raw.nowMs);
          var hit = null;
          TIMES.forEach(function (t) {
            if (ma <= t.fromMa && ma > t.toMa)
              hit = t;
          });
          result.ma = ma;
          result.period = hit ? clone(hit)
            : clone(TIMES[TIMES.length - 1]);
        }
      } else if (action === "dating") {
        var halfLife = num(raw.halfLifeYears);
        var remaining = num(raw.remainingFraction);
        if (halfLife === null || halfLife <= 0 ||
            remaining === null || remaining <= 0 ||
            remaining > 1)
          return invalid("bad-dating", action,
            raw.nowMs);
        result.halfLifeYears = halfLife;
        result.remainingFraction = remaining;
        result.ageYears = round(-halfLife *
          Math.log(remaining) / Math.log(2), 2);
        result.halfLives = round(
          -Math.log(remaining) / Math.log(2), 4);
        result.note = "closed-system assumption";
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "earth-quake",
        action: action,
        magnitude: result.magnitude || null,
        distanceKm: result.distanceKm || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // exportEarth: exports the earth.
    function exportEarth(raw) {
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
        text = "id,name,kind,hardness,texture\n" +
          rockCatalog().map(function (r) {
            return [r.id, r.name, r.kind,
              r.hardness, '"' +
              r.texture.replace(/"/g, '""') + '"']
              .join(",");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({ layers: LAYERS,
          rocks: rockCatalog(), plates: PLATES,
          periods: TIMES });
      } else {
        text = "geology/earth: " + LAYERS.length +
          " layers, " + rockCatalog().length +
          " rocks, " + PLATES.length + " plates, " +
          TIMES.length + " time periods";
      }
      return { ok: true, format: format, text: text,
        intents: [{ type: "earth-export",
          format: format, rocks: rockCatalog().length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: geology earth explorer surface descriptor/view.
    function view() {
      return { layers: LAYERS.length,
        rocks: rockCatalog().length,
        builtinRocks: ROCKS.length,
        custom: custom.length,
        plates: PLATES.length,
        periods: TIMES.length,
        earthRadiusKm: EARTH_RADIUS_KM,
        collected: Object.keys(marks).filter(
          function (id) {
            return marks[id].collected;
          }).length,
        caps: { custom: MAX_CUSTOM,
          notes: MAX_NOTES } };
    }
    return {
      layerOp: layerOp, rockOp: rockOp,
      plateOp: plateOp, quakeOp: quakeOp,
      exportEarth: exportEarth, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          custom: clone(custom), marks: clone(marks),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.custom) ||
            snap.custom.length > MAX_CUSTOM)
          return { ok: false, error: "bad-snapshot" };
        custom = [];
        snap.custom.forEach(function (raw) {
          if (!isObj(raw) ||
              !cleanText(raw.name, 64)) return;
          custom.push({ id: slug(raw.id) ||
              slug(raw.name),
            name: cleanText(raw.name, 64),
            kind: ["igneous", "sedimentary",
              "metamorphic"].indexOf(raw.kind) >= 0
              ? raw.kind : "igneous",
            texture: cleanText(raw.texture, 64) ||
              "unspecified",
            colour: cleanText(raw.colour, 48) ||
              "unspecified",
            hardness: clamp(num(raw.hardness) ===
              null ? 5 : raw.hardness, 1, 10),
            forms: cleanText(raw.forms, 96) ||
              "caller-described", builtin: false });
        });
        marks = isObj(snap.marks)
          ? clone(snap.marks) : {};
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, custom: custom.length,
          rocks: rockCatalog().length };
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
  return { createGeologyEarthModel:
    createGeologyEarthModel };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GeologyEarthModel;
if (typeof globalThis !== "undefined")
  globalThis.GeologyEarthModel = GeologyEarthModel;
