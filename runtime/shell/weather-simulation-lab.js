// Weather simulation lab model (tok-ui 0.99.99,
// same ceiling patch): pure JS, ES5, require()s
// nothing. A toy atmosphere: textbook dew-point/
// lapse/pressure maths, air masses and fronts, a
// deterministic capped diffusion+advection grid,
// and persistence/trend extrapolation of caller
// observations. Explicitly NOT a forecast, warning
// or hazard service -- thresholds are labelled
// classroom flags and the host owns any real data.
// Deterministic; caps reported; secrets refused.
var WeatherSimulationLab = (function () {
  var MAX_GRID = 32, MAX_STEPS = 500;
  var MAX_OBS = 512, MAX_SCENARIOS = 32;
  // id|name|fromKm|toKm|temp behaviour|note
  var LAYER_DATA = [
    "troposphere|Troposphere|0|12|cools with height|weather happens here",
    "stratosphere|Stratosphere|12|50|warms with height|ozone layer absorbs UV",
    "mesosphere|Mesosphere|50|85|cools with height|meteors burn up",
    "thermosphere|Thermosphere|85|600|warms sharply|auroras, very thin air",
    "exosphere|Exosphere|600|10000|fades to space|satellites orbit here"
  ];
  var AIR_MASSES = {
    cP: "continental polar: cold, dry",
    cA: "continental arctic: very cold, dry",
    mP: "maritime polar: cool, moist",
    mT: "maritime tropical: warm, moist",
    cT: "continental tropical: hot, dry",
    mE: "maritime equatorial: hot, very moist"
  };
  var FRONTS = {
    cold: { slope: "steep", speed: "fast",
      weather: "narrow band of showers/storms",
      after: "colder, drier, clearing" },
    warm: { slope: "gentle", speed: "slow",
      weather: "wide area of steady rain",
      after: "warmer, humid" },
    occluded: { slope: "mixed", speed: "moderate",
      weather: "complex cloud and precipitation",
      after: "cool, gradually clearing" },
    stationary: { slope: "balanced",
      speed: "nearly still",
      weather: "prolonged cloud and rain",
      after: "little change until it moves" }
  };
  var BEAUFORT = [
    [0.3, "calm"], [1.5, "light air"],
    [3.3, "light breeze"], [5.5, "gentle breeze"],
    [8, "moderate breeze"], [10.8, "fresh breeze"],
    [13.9, "strong breeze"], [17.2, "near gale"],
    [20.8, "gale"], [24.5, "strong gale"],
    [28.5, "storm"], [32.7, "violent storm"],
    [1e9, "hurricane force"]
  ];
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
  // Seeded LCG: same seed, same sky, every host.
  function rng(seed) {
    // state: returns the current state.
    var state = (Math.floor(Math.abs(seed)) %
      2147483647) || 1;
    return function () {
      state = state * 48271 % 2147483647;
      return state / 2147483647;
    };
  }
  var LAYERS = LAYER_DATA.map(function (row) {
    var p = row.split("|");
    return { id: p[0], name: p[1],
      fromKm: parseFloat(p[2]),
      toKm: parseFloat(p[3]),
      temperature: p[4], note: p[5],
      approximate: true };
  });

  // createWeatherSimulationLab: creates the weather simulation lab model
  // with validated state and intents.
  function createWeatherSimulationLab(opts) {
    opts = isObj(opts) ? opts : {};
    var scenarios = [], sim = null, seq = 0;
    var stats = { atmosphereOps: 0, frontOps: 0,
      simOps: 0, forecastOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];
    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "wx-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // dewPointC: returns the dew point c.
    function dewPointC(tempC, rh) {
      var a = 17.27, b = 237.7;
      var alpha = Math.log(clamp(rh, 0.1, 100) /
        100) + a * tempC / (b + tempC);
      return b * alpha / (a - alpha);
    }
    // atmosphereOp: returns the atmosphere op.
    function atmosphereOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "layers";
      stats.atmosphereOps++;
      var result = { ok: true, action: action,
        layers: clone(LAYERS), toyModel: true };
      if (action === "at-altitude") {
        var km = num(raw.altitudeKm);
        if (km === null || km < 0 || km > 10000)
          return invalid("bad-altitude", action,
            raw.nowMs);
        var layer = null;
        LAYERS.forEach(function (l) {
          if (km >= l.fromKm && km < l.toKm)
            layer = l;
        });
        result.altitudeKm = km;
        result.layer = layer ? clone(layer) : null;
        // ISA-ish troposphere, then rough constants.
        result.estimatedTempC = km <= 11
          ? round(15 - 6.5 * km, 2)
          : km <= 20 ? -56.5
          : km <= 50 ? round(-56.5 + (km - 20), 2)
          : null;
        result.pressureHpa = round(1013.25 *
          Math.pow(Math.max(0,
            1 - 2.25577e-5 * km * 1000), 5.25588), 2);
        result.note = "standard-atmosphere estimate";
      } else if (action === "moisture") {
        var tempC = num(raw.tempC);
        var rh = num(raw.relativeHumidity);
        if (tempC === null || rh === null ||
            tempC < -80 || tempC > 60 ||
            rh <= 0 || rh > 100)
          return invalid("bad-moisture", action,
            raw.nowMs);
        var dew = dewPointC(tempC, rh);
        result.tempC = tempC;
        result.relativeHumidity = rh;
        result.dewPointC = round(dew, 2);
        result.spreadC = round(tempC - dew, 2);
        result.cloudBaseM = Math.max(0,
          Math.round((tempC - dew) * 125));
        result.fogLikely = tempC - dew <= 2.5 &&
          rh >= 90;
        result.note = "Magnus formula; LCL approx";
      } else if (action === "feels-like") {
        var t = num(raw.tempC);
        var wind = num(raw.windKmh);
        var hum = num(raw.relativeHumidity);
        if (t === null || t < -80 || t > 60)
          return invalid("bad-temp", action,
            raw.nowMs);
        result.tempC = t;
        if (wind !== null && wind >= 4.8 &&
            t <= 10) {
          var v = Math.pow(wind, 0.16);
          result.windChillC = round(13.12 +
            0.6215 * t - 11.37 * v + 0.3965 * t * v,
            2);
          result.method = "wind chill";
        } else if (hum !== null && t >= 27) {
          var tf = t * 9 / 5 + 32, r = hum;
          var hi = -42.379 + 2.04901523 * tf +
            10.14333127 * r - 0.22475541 * tf * r -
            0.00683783 * tf * tf -
            0.05481717 * r * r +
            0.00122874 * tf * tf * r +
            0.00085282 * tf * r * r -
            0.00000199 * tf * tf * r * r;
          result.heatIndexC = round(
            (hi - 32) * 5 / 9, 2);
          result.method = "heat index (Rothfusz)";
        } else {
          result.feelsLikeC = t;
          result.method = "neither regime applies";
        }
        result.note = "estimate, not health guidance";
      } else if (action === "wind") {
        var ms = num(raw.windMs);
        if (ms === null || ms < 0 || ms > 150)
          return invalid("bad-wind", action,
            raw.nowMs);
        var force = 0;
        BEAUFORT.forEach(function (row, i) {
          if (ms >= (i ? BEAUFORT[i - 1][0] : 0))
            force = i;
        });
        result.windMs = ms;
        result.windKmh = round(ms * 3.6, 2);
        result.beaufort = force;
        result.label = BEAUFORT[force][1];
        if (num(raw.directionDeg) !== null) {
          var dirs = ["N", "NE", "E", "SE", "S",
            "SW", "W", "NW"];
          var deg = ((raw.directionDeg % 360) +
            360) % 360;
          result.directionDeg = deg;
          result.compass = dirs[Math.round(deg / 45)
            % 8];
        }
      } else if (action !== "layers") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "wx-atmosphere",
        action: action,
        altitudeKm: result.altitudeKm || null,
        dewPointC: result.dewPointC || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // frontOp: returns the front op.
    function frontOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "fronts";
      stats.frontOps++;
      var result = { ok: true, action: action,
        toyModel: true };
      if (action === "fronts" ||
          action === "air-masses") {
        result.fronts = clone(FRONTS);
        result.airMasses = clone(AIR_MASSES);
      } else if (action === "passage") {
        var kind = cleanText(raw.kind, 24)
          .toLowerCase();
        if (!FRONTS[kind])
          return invalid("unknown-front", kind,
            raw.nowMs);
        var before = num(raw.tempBeforeC);
        if (before === null)
          return invalid("bad-temp", action,
            raw.nowMs);
        var delta = { cold: -8, warm: 6,
          occluded: -3, stationary: 0 }[kind];
        result.kind = kind;
        result.detail = clone(FRONTS[kind]);
        result.tempBeforeC = before;
        result.tempAfterC = before + delta;
        result.pressureTendency = kind === "cold"
          ? "falls, then rises sharply"
          : kind === "warm"
            ? "falls, then steadies"
            : "falls slowly";
        result.windShift = kind === "cold"
          ? "backs/veers to NW (N. hemisphere)"
          : kind === "warm"
            ? "veers to S/SW (N. hemisphere)"
            : "variable";
        result.note = "textbook pattern, not a forecast";
      } else if (action === "classify") {
        var tempC = num(raw.tempC);
        var dewC = num(raw.dewPointC);
        var source = cleanText(raw.source, 24)
          .toLowerCase();
        if (tempC === null || dewC === null)
          return invalid("bad-observation", action,
            raw.nowMs);
        var moist = tempC - dewC <= 6;
        var thermal = tempC <= 0 ? "A"
          : tempC <= 12 ? "P"
          : tempC <= 24 ? "T" : "E";
        if (thermal === "E" && !moist) thermal = "T";
        // code: returns the code.
        var code = (moist ? "m" : "c") + thermal;
        result.airMass = code;
        result.description = AIR_MASSES[code] ||
          "unclassified";
        result.source = source || null;
        result.note = "rough classroom classification";
      } else if (action === "pressure-system") {
        var system = cleanText(raw.system, 16)
          .toLowerCase();
        var hemi = cleanText(raw.hemisphere, 16)
          .toLowerCase() || "north";
        if (system !== "high" && system !== "low")
          return invalid("unknown-system", system,
            raw.nowMs);
        // clockwise: returns the clockwise.
        var clockwise = (system === "high") ===
          (hemi !== "south");
        result.system = system;
        result.hemisphere = hemi;
        result.rotation = clockwise
          ? "clockwise" : "counterclockwise";
        result.verticalMotion = system === "low"
          ? "air rises: cloud/rain favoured"
          : "air sinks: clear/dry favoured";
        result.surfaceFlow = system === "low"
          ? "inward" : "outward";
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "wx-front",
        action: action,
        kind: result.kind || result.airMass || null,
        system: result.system || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // simView: returns the sim view.
    function simView() {
      if (!sim) return null;
      var min = 1e9, max = -1e9, sum = 0,
        rain = 0, checksum = 0;
      sim.temp.forEach(function (row, y) {
        row.forEach(function (v, x) {
          min = Math.min(min, v);
          max = Math.max(max, v);
          sum += v;
          if (sim.moisture[y][x] >= 0.85 &&
              sim.lift[y][x] > 0) rain++;
          checksum = (checksum * 31 +
            Math.round(v * 100) + 10000) % 1000000007;
        });
      });
      var cells = sim.width * sim.height;
      return { name: sim.name, state: sim.state,
        width: sim.width, height: sim.height,
        steps: sim.steps, seed: sim.seed,
        windX: sim.windX, windY: sim.windY,
        minTempC: round(min, 2),
        maxTempC: round(max, 2),
        meanTempC: round(sum / cells, 2),
        rainingCells: rain, checksum: checksum };
    }
    // simOp: applies one simulation operation.
    function simOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.simOps++;
      if (action === "create" ||
          action === "preset") {
        var preset = cleanText(raw.preset, 32)
          .toLowerCase();
        var presets = {
          "cold-front": { base: 8, gradient: 18,
            windX: 1, windY: 0, moisture: 0.92 },
          "heatwave": { base: 34, gradient: 4,
            windX: 0, windY: 0, moisture: 0.25 },
          "sea-breeze": { base: 22, gradient: 8,
            windX: -1, windY: 0, moisture: 0.8 },
          "uniform": { base: 15, gradient: 0,
            windX: 0, windY: 0, moisture: 0.5 }
        };
        var cfg = presets[preset] || null;
        if (action === "preset" && !cfg)
          return invalid("unknown-preset", preset,
            raw.nowMs);
        cfg = cfg || {};
        var width = intIn(raw.width, 2, MAX_GRID,
          16);
        var height = intIn(raw.height, 2, MAX_GRID,
          12);
        var seed = intIn(raw.seed, 0, 1e9, 42);
        var base = clamp(num(raw.baseTempC) === null
          ? (cfg.base || 15) : raw.baseTempC,
          -60, 60);
        var gradient = clamp(
          num(raw.gradientC) === null
            ? (cfg.gradient || 0) : raw.gradientC,
          -60, 60);
        var moistBase = clamp(
          num(raw.moisture) === null
            ? (cfg.moisture || 0.5) : raw.moisture,
          0, 1);
        var random = rng(seed);
        var temp = [], moisture = [], lift = [];
        for (var y = 0; y < height; y++) {
          var tRow = [], mRow = [], lRow = [];
          for (var x = 0; x < width; x++) {
            var frac = width === 1 ? 0
              : x / (width - 1);
            tRow.push(round(base + gradient *
              (frac - 0.5) + (random() - 0.5) * 2,
              4));
            mRow.push(round(clamp(moistBase +
              (random() - 0.5) * 0.3, 0, 1), 4));
            lRow.push(round(Math.sin(frac *
              Math.PI) - 0.4, 4));
          }
          temp.push(tRow);
          moisture.push(mRow);
          lift.push(lRow);
        }
        sim = { name: cleanText(raw.name, 64) ||
            preset || "scenario",
          state: "ready", width: width,
          height: height, seed: seed, steps: 0,
          windX: intIn(raw.windX, -1, 1,
            cfg.windX || 0),
          windY: intIn(raw.windY, -1, 1,
            cfg.windY || 0),
          temp: temp, moisture: moisture,
          lift: lift };
        if (raw.save) {
          if (scenarios.length >= MAX_SCENARIOS)
            return invalid("scenario-cap", action,
              raw.nowMs);
          scenarios.push({ id: slug(sim.name) ||
              "scenario-" + (++seq),
            name: sim.name, seed: seed,
            width: width, height: height });
        }
      } else if (action === "step" ||
          action === "run") {
        if (!sim)
          return invalid("no-sim", action, raw.nowMs);
        var steps = intIn(raw.steps, 1, MAX_STEPS,
          action === "step" ? 1 : 10);
        var diffusion = clamp(
          num(raw.diffusion) === null
            ? 0.18 : raw.diffusion, 0, 0.25);
        for (var s = 0; s < steps; s++) {
          var nextT = [], nextM = [];
          for (var yy = 0; yy < sim.height; yy++) {
            var rowT = [], rowM = [];
            for (var xx = 0; xx < sim.width; xx++) {
              // at: returns the at.
              function at(grid, gx, gy) {
                return grid[clamp(gy, 0,
                  sim.height - 1)][clamp(gx, 0,
                  sim.width - 1)];
              }
              var here = sim.temp[yy][xx];
              // mean: returns the mean.
              var mean = (at(sim.temp, xx - 1, yy) +
                at(sim.temp, xx + 1, yy) +
                at(sim.temp, xx, yy - 1) +
                at(sim.temp, xx, yy + 1)) / 4;
              var advected = at(sim.temp,
                xx - sim.windX, yy - sim.windY);
              var value = here + diffusion *
                (mean - here) + 0.35 *
                (advected - here);
              rowT.push(round(clamp(value, -80, 70),
                4));
              var mHere = sim.moisture[yy][xx];
              // mMean: returns the m mean.
              var mMean = (at(sim.moisture,
                  xx - 1, yy) +
                at(sim.moisture, xx + 1, yy) +
                at(sim.moisture, xx, yy - 1) +
                at(sim.moisture, xx, yy + 1)) / 4;
              var mAdv = at(sim.moisture,
                xx - sim.windX, yy - sim.windY);
              var mVal = mHere + diffusion *
                (mMean - mHere) + 0.35 *
                (mAdv - mHere);
              // Rain wrings moisture out of lifted,
              // saturated cells.
              if (mVal >= 0.85 && sim.lift[yy][xx] > 0)
                mVal -= 0.08;
              rowM.push(round(clamp(mVal, 0, 1), 4));
            }
            nextT.push(rowT);
            nextM.push(rowM);
          }
          sim.temp = nextT;
          sim.moisture = nextM;
          sim.steps++;
        }
        sim.state = action === "run"
          ? "running" : "ready";
      } else if (action === "pause" ||
          action === "resume") {
        if (!sim)
          return invalid("no-sim", action, raw.nowMs);
        sim.state = action === "pause"
          ? "paused" : "running";
      } else if (action === "grid") {
        if (!sim)
          return invalid("no-sim", action, raw.nowMs);
        return { ok: true, action: action,
          sim: simView(), temp: clone(sim.temp),
          moisture: clone(sim.moisture),
          intents: [{ type: "wx-sim",
            action: action, steps: sim.steps,
            state: sim.state,
            checksum: simView().checksum,
            atMs: num(raw.nowMs) }] };
      } else if (action !== "view") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var view = simView();
      return { ok: true, action: action, sim: view,
        scenarios: clone(scenarios),
        intents: [{ type: "wx-sim",
          action: action,
          steps: view ? view.steps : null,
          state: view ? view.state : null,
          checksum: view ? view.checksum : null,
          atMs: num(raw.nowMs) }] };
    }
    // forecastOp: forecasts the op.
    function forecastOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "trend";
      stats.forecastOps++;
      var obs = Array.isArray(raw.observations)
        ? raw.observations.slice(0, MAX_OBS) : [];
      var temps = [], pressures = [];
      for (var i = 0; i < obs.length; i++) {
        var o = obs[i];
        var t = isObj(o) ? num(o.tempC) : num(o);
        if (t === null || t < -80 || t > 70)
          return invalid("bad-observation", action,
            raw.nowMs);
        temps.push(t);
        if (isObj(o) && num(o.pressureHpa) !== null)
          pressures.push(o.pressureHpa);
      }
      if (temps.length < 2)
        return invalid("need-observations", action,
          raw.nowMs);
      var n = temps.length, sumX = 0, sumY = 0,
        sumXX = 0, sumXY = 0;
      temps.forEach(function (t, idx) {
        sumX += idx; sumY += t;
        sumXX += idx * idx; sumXY += idx * t;
      });
      // slope: returns the slope.
      var slope = (n * sumXY - sumX * sumY) /
        Math.max(1e-9, n * sumXX - sumX * sumX);
      // intercept: returns the intercept.
      var intercept = (sumY - slope * sumX) / n;
      var horizon = intIn(raw.horizon, 1, 72, 6);
      var result = { ok: true, action: action,
        toyModel: true, observations: n,
        lastTempC: temps[n - 1],
        trendPerStepC: round(slope, 4),
        persistenceC: temps[n - 1],
        note: "persistence/trend toy, not a forecast" };
      if (action === "trend" ||
          action === "extrapolate") {
        result.forecast = [];
        for (var h = 1; h <= horizon; h++)
          result.forecast.push({ step: h,
            tempC: round(clamp(intercept +
              slope * (n - 1 + h),
              temps[n - 1] - 20,
              temps[n - 1] + 20), 2) });
      } else if (action === "flags") {
        var flags = [];
        var last = temps[n - 1];
        if (last >= 35) flags.push("heat-flag");
        if (last <= 0) flags.push("frost-flag");
        if (pressures.length >= 2 &&
            pressures[pressures.length - 1] -
              pressures[0] <= -6)
          flags.push("falling-pressure-flag");
        if (Math.abs(slope) >= 2)
          flags.push("rapid-change-flag");
        result.flags = flags;
        result.flagNote =
          "classroom thresholds, not official warnings";
      } else if (action === "rain-chance") {
        var rh = num(raw.relativeHumidity);
        var tendency = pressures.length >= 2
          ? pressures[pressures.length - 1] -
            pressures[0] : 0;
        var chance = 10 + (rh === null ? 0
          : clamp((rh - 50) * 1.2, -20, 55)) +
          clamp(-tendency * 4, -20, 30);
        result.rainChancePercent = Math.round(
          clamp(chance, 0, 95));
        result.note = "heuristic toy percentage";
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "wx-forecast",
        action: action, observations: n,
        trendPerStepC: result.trendPerStepC,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // exportWx: exports the wx.
    function exportWx(raw) {
      raw = isObj(raw) ? raw : {};
      var format = cleanText(raw.format, 16) ||
        "summary";
      if (["summary", "csv", "json"]
          .indexOf(format) < 0)
        return invalid("unknown-format", format,
          raw.nowMs);
      stats.exports++;
      var view = simView();
      var text;
      if (format === "csv") {
        text = sim ? sim.temp.map(function (row) {
          return row.join(",");
        }).join("\n") : "x,y,tempC\n";
        if (sim)
          text = "row temps C (grid " + sim.width +
            "x" + sim.height + ")\n" + text;
      } else if (format === "json") {
        text = JSON.stringify({ layers: LAYERS,
          sim: view, scenarios: scenarios });
      } else {
        text = "weather lab (toy): " +
          (view ? view.name + " " + view.width +
            "x" + view.height + ", " + view.steps +
            " steps, mean " + view.meanTempC + "C"
            : "no simulation yet");
      }
      return { ok: true, format: format, text: text,
        intents: [{ type: "wx-export",
          format: format,
          steps: view ? view.steps : null,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: weather simulation lab surface descriptor/view.
    function view() {
      return { layers: LAYERS.length,
        fronts: Object.keys(FRONTS).length,
        airMasses: Object.keys(AIR_MASSES).length,
        sim: simView(), scenarios: scenarios.length,
        toyModel: true,
        caps: { grid: MAX_GRID, steps: MAX_STEPS,
          observations: MAX_OBS,
          scenarios: MAX_SCENARIOS } };
    }
    return {
      atmosphereOp: atmosphereOp, frontOp: frontOp,
      simOp: simOp, forecastOp: forecastOp,
      exportWx: exportWx, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          scenarios: clone(scenarios),
          sim: sim ? { name: sim.name,
            state: sim.state === "running"
              ? "paused" : sim.state,
            wasRunning: sim.state === "running",
            width: sim.width, height: sim.height,
            seed: sim.seed, steps: sim.steps,
            windX: sim.windX, windY: sim.windY,
            temp: clone(sim.temp),
            moisture: clone(sim.moisture),
            lift: clone(sim.lift) } : null,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.scenarios) ||
            snap.scenarios.length > MAX_SCENARIOS)
          return { ok: false, error: "bad-snapshot" };
        scenarios = clone(snap.scenarios);
        sim = null;
        var simPaused = false;
        if (isObj(snap.sim) &&
            Array.isArray(snap.sim.temp) &&
            snap.sim.temp.length >= 2 &&
            snap.sim.temp.length <= MAX_GRID &&
            Array.isArray(snap.sim.temp[0]) &&
            snap.sim.temp[0].length >= 2 &&
            snap.sim.temp[0].length <= MAX_GRID) {
          var height = snap.sim.temp.length;
          var width = snap.sim.temp[0].length;
          // gridOf: returns the grid of.
          function gridOf(rawGrid, fallback) {
            var out = [];
            for (var y = 0; y < height; y++) {
              var row = [];
              for (var x = 0; x < width; x++) {
                var v = Array.isArray(rawGrid) &&
                  Array.isArray(rawGrid[y])
                  ? num(rawGrid[y][x]) : null;
                row.push(v === null ? fallback : v);
              }
              out.push(row);
            }
            return out;
          }
          sim = { name: cleanText(snap.sim.name, 64) ||
              "scenario",
            state: snap.sim.state === "ready"
              ? "ready" : "paused",
            width: width, height: height,
            seed: intIn(snap.sim.seed, 0, 1e9, 42),
            steps: intIn(snap.sim.steps, 0, 1e9, 0),
            windX: intIn(snap.sim.windX, -1, 1, 0),
            windY: intIn(snap.sim.windY, -1, 1, 0),
            temp: gridOf(snap.sim.temp, 15),
            moisture: gridOf(snap.sim.moisture, 0.5),
            lift: gridOf(snap.sim.lift, 0) };
          simPaused = sim.state === "paused";
        }
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, simPaused: simPaused,
          scenarios: scenarios.length,
          sim: simView() };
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
  return { createWeatherSimulationLab:
    createWeatherSimulationLab };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = WeatherSimulationLab;
if (typeof globalThis !== "undefined")
  globalThis.WeatherSimulationLab =
    WeatherSimulationLab;
