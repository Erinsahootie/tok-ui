// Marine / navigation model (tok-ui 0.99.99,
// ceiling patch, shared -- no version bump): pure
// JS, ES5, require()s nothing. Educational
// navigation maths over a small rounded port
// snapshot: great-circle legs in nautical miles,
// compass conversion, current set/drift, dead
// reckoning, two-bearing fix, sinusoidal tide
// height, under-keel clearance and anchoring
// scope. NOT for navigation: no charts, live
// weather, tide tables, traffic or safety claim.
// Deterministic; caps reported; secrets refused;
// an active voyage snapshots paused.
var MarineNavigationModel = (function () {
  var MAX_VOYAGES = 64, MAX_LEGS = 64;
  var DEG = Math.PI / 180, R_NM = 3440.065;
  var POINTS = ["N", "NNE", "NE", "ENE", "E",
    "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW",
    "W", "WNW", "NW", "NNW"];
  // code|name|lat|lon|tidal range m (rounded
  // snapshot; range is illustrative, not a table)
  var PORT_DATA = [
    "SFO|San Francisco|37.808|-122.410|1.6",
    "LAX|Los Angeles|33.732|-118.262|1.4",
    "SEA|Seattle|47.602|-122.339|3.4",
    "SAN|San Diego|32.713|-117.173|1.7",
    "HNL|Honolulu|21.306|-157.867|0.7",
    "ANC|Anchorage|61.237|-149.890|9.0",
    "MIA|Miami|25.778|-80.179|0.8",
    "NYC|New York|40.684|-74.020|1.4",
    "BOS|Boston|42.360|-71.050|2.9",
    "MSY|New Orleans|29.951|-90.065|0.4",
    "GLS|Galveston|29.310|-94.793|0.5",
    "CHS|Charleston|32.780|-79.925|1.6",
    "LHR|London|51.505|0.020|6.5",
    "RTM|Rotterdam|51.950|4.140|1.8",
    "SIN|Singapore|1.264|103.820|2.2",
    "SYD|Sydney|-33.860|151.210|1.3",
    "YOK|Yokohama|35.444|139.650|1.5",
    "REK|Reykjavik|64.150|-21.940|4.0"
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
  // norm360: returns the norm360.
  function norm360(a) {
    var r = a % 360;
    return r < 0 ? r + 360 : r;
  }
  // compassPoint: returns the compass point.
  function compassPoint(deg) {
    return POINTS[Math.floor(
      (norm360(deg) + 11.25) / 22.5) % 16];
  }
  var PORTS = PORT_DATA.map(function (row) {
    var p = row.split("|");
    return { code: p[0], name: p[1],
      lat: parseFloat(p[2]), lon: parseFloat(p[3]),
      tidalRangeM: parseFloat(p[4]),
      snapshotData: true };
  });
  // legMath: returns the leg math.
  function legMath(a, b) {
    var lat1 = a.lat * DEG, lat2 = b.lat * DEG;
    // dLat: returns the d lat.
    var dLat = (b.lat - a.lat) * DEG;
    // dLon: returns the d lon.
    var dLon = (b.lon - a.lon) * DEG;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    var dist = 2 * R_NM *
      Math.asin(Math.min(1, Math.sqrt(h)));
    var y = Math.sin(dLon) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) *
      Math.cos(dLon);
    return { distanceNm: dist,
      bearingDeg: norm360(Math.atan2(y, x) / DEG) };
  }
  // destination: returns the destination.
  function destination(lat, lon, bearingDeg, distNm) {
    var delta = distNm / R_NM;
    var theta = bearingDeg * DEG;
    var lat1 = lat * DEG, lon1 = lon * DEG;
    var lat2 = Math.asin(Math.sin(lat1) *
      Math.cos(delta) + Math.cos(lat1) *
      Math.sin(delta) * Math.cos(theta));
    var lon2 = lon1 + Math.atan2(
      Math.sin(theta) * Math.sin(delta) *
        Math.cos(lat1),
      Math.cos(delta) - Math.sin(lat1) *
        Math.sin(lat2));
    var lonDeg = lon2 / DEG;
    lonDeg = ((lonDeg + 540) % 360) - 180;
    return { lat: round(lat2 / DEG, 6),
      lon: round(lonDeg, 6) };
  }
  // currentMath: returns the current math.
  function currentMath(courseDeg, boatKt,
      setDeg, driftKt) {
    // Set is the direction the current flows toward.
    var course = courseDeg * DEG;
    var set = setDeg * DEG;
    var cx = driftKt * Math.sin(set);
    var cy = driftKt * Math.cos(set);
    var cross = cx * Math.cos(course) -
      cy * Math.sin(course);
    var along = cx * Math.sin(course) +
      cy * Math.cos(course);
    if (Math.abs(cross) > boatKt)
      return { feasible: false,
        crossCurrentKt: round(cross, 3) };
    var correction = Math.asin(cross / boatKt) / DEG;
    var heading = norm360(courseDeg - correction);
    var sog = Math.sqrt(boatKt * boatKt -
      cross * cross) + along;
    return { feasible: sog > 0,
      headingDeg: round(heading, 2),
      correctionDeg: round(-correction, 2),
      speedOverGroundKt: round(sog, 3),
      crossCurrentKt: round(cross, 3),
      alongCurrentKt: round(along, 3) };
  }

  // createMarineNavigationModel: creates the marine navigation model
  // model with validated state and intents.
  function createMarineNavigationModel(opts) {
    opts = isObj(opts) ? opts : {};
    var voyages = [], seq = 0, activeVoyageId = null;
    var stats = { portOps: 0, routeOps: 0,
      voyageOps: 0, tideOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];
    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "marine-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findPort: finds the port.
    function findPort(key) {
      var text = cleanText(key, 64).toLowerCase();
      var found = null;
      PORTS.forEach(function (p) {
        if (p.code.toLowerCase() === text ||
            p.name.toLowerCase() === text) found = p;
      });
      return found;
    }
    // findVoyage: finds the voyage.
    function findVoyage(key) {
      var text = slug(key);
      var found = null;
      voyages.forEach(function (v) {
        if (v.id === text) found = v;
      });
      return found;
    }
    // voyageView: returns the voyage view.
    function voyageView(voyage) {
      var totalNm = 0, totalHours = 0;
      voyage.legs.forEach(function (leg) {
        totalNm += leg.distanceNm;
        totalHours += leg.etaHours;
      });
      var fuel = voyage.fuelLitresPerHour * totalHours;
      return { id: voyage.id, name: voyage.name,
        state: voyage.state,
        legIndex: voyage.legIndex,
        currentLeg: voyage.legIndex <
            voyage.legs.length
          ? clone(voyage.legs[voyage.legIndex]) : null,
        legs: clone(voyage.legs),
        boatSpeedKt: voyage.boatSpeedKt,
        fuelLitresPerHour: voyage.fuelLitresPerHour,
        usableFuelLitres: voyage.usableFuelLitres,
        reserveFraction: voyage.reserveFraction,
        totalDistanceNm: round(totalNm, 2),
        totalEtaHours: round(totalHours, 3),
        totalEtaDays: round(totalHours / 24, 3),
        tripFuelLitres: round(fuel, 2),
        requiredFuelLitres: round(fuel *
          (1 + voyage.reserveFraction), 2),
        fuelFeasible: voyage.usableFuelLitres === null
          ? null : voyage.usableFuelLitres >=
              fuel * (1 + voyage.reserveFraction),
        active: voyage.id === activeVoyageId };
    }
    // portOp: returns the port op.
    function portOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) || "list";
      stats.portOps++;
      var port = null, shown = PORTS, extra = {};
      if (action === "view") {
        port = findPort(raw.code || raw.port || "SFO");
        if (!port)
          return invalid("unknown-port", raw.code,
            raw.nowMs);
        shown = [port];
      } else if (action === "list" ||
          action === "search" || action === "filter") {
        var query = cleanText(raw.query, 64)
          .toLowerCase();
        shown = PORTS.filter(function (p) {
          if (query && (p.code + " " + p.name)
              .toLowerCase().indexOf(query) < 0)
            return false;
          if (num(raw.minTidalRangeM) !== null &&
              p.tidalRangeM < raw.minTidalRangeM)
            return false;
          if (raw.hemisphere === "north" && p.lat < 0)
            return false;
          if (raw.hemisphere === "south" && p.lat >= 0)
            return false;
          return true;
        });
      } else if (action === "nearest") {
        var lat = num(raw.lat), lon = num(raw.lon);
        if (lat === null || lon === null ||
            Math.abs(lat) > 90 || Math.abs(lon) > 180)
          return invalid("bad-position", action,
            raw.nowMs);
        var from = { lat: lat, lon: lon };
        shown = PORTS.map(function (p) {
          var copy = clone(p);
          var leg = legMath(from, p);
          copy.distanceNm = round(leg.distanceNm, 2);
          copy.bearingDeg = round(leg.bearingDeg, 2);
          copy.compass = compassPoint(leg.bearingDeg);
          return copy;
        }).sort(function (a, b) {
          return a.distanceNm - b.distanceNm;
        }).slice(0, intIn(raw.limit, 1, 18, 5));
        port = shown[0] || null;
      } else if (action === "compass") {
        var deg = num(raw.degrees);
        if (deg === null)
          return invalid("bad-bearing", action,
            raw.nowMs);
        extra.degrees = round(norm360(deg), 2);
        extra.compass = compassPoint(deg);
        extra.reciprocalDeg = round(
          norm360(deg + 180), 2);
        extra.reciprocalCompass =
          compassPoint(deg + 180);
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var result = { ok: true, action: action,
        port: port ? clone(port) : null,
        ports: clone(shown), snapshotData: true,
        intents: [{ type: "marine-port",
          action: action,
          code: port ? port.code : null,
          shown: shown.length,
          atMs: num(raw.nowMs) }] };
      Object.keys(extra).forEach(function (k) {
        result[k] = extra[k];
      });
      return result;
    }
    // routeOp: routes the op.
    function routeOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) || "leg";
      stats.routeOps++;
      var result = { ok: true, action: action,
        educational: true };
      if (action === "leg" || action === "current") {
        var from = findPort(raw.from);
        var to = findPort(raw.to);
        var course = num(raw.courseDeg);
        var distance = num(raw.distanceNm);
        if (from && to) {
          var leg = legMath(from, to);
          course = leg.bearingDeg;
          distance = leg.distanceNm;
          result.from = from.code;
          result.to = to.code;
        } else if (raw.from || raw.to) {
          return invalid("unknown-port",
            !from ? raw.from : raw.to, raw.nowMs);
        }
        if (course === null || distance === null ||
            distance < 0 || distance > 12000)
          return invalid("bad-leg", action, raw.nowMs);
        var boatKt = num(raw.boatSpeedKt);
        if (boatKt === null || boatKt <= 0 ||
            boatKt > 60)
          return invalid("bad-speed", action,
            raw.nowMs);
        var setDeg = num(raw.currentSetDeg);
        var driftKt = num(raw.currentDriftKt);
        if (setDeg === null) setDeg = 0;
        if (driftKt === null) driftKt = 0;
        if (driftKt < 0 || driftKt > 20)
          return invalid("bad-current", action,
            raw.nowMs);
        var cur = currentMath(course, boatKt, setDeg,
          driftKt);
        result.courseDeg = round(norm360(course), 2);
        result.compass = compassPoint(course);
        result.distanceNm = round(distance, 2);
        result.distanceKm = round(distance * 1.852, 2);
        result.boatSpeedKt = boatKt;
        result.current = cur;
        result.etaHours = cur.feasible
          ? round(distance / cur.speedOverGroundKt, 3)
          : null;
      } else if (action === "dead-reckoning") {
        var lat = num(raw.lat), lon = num(raw.lon);
        var heading = num(raw.headingDeg);
        var speed = num(raw.speedKt);
        var hours = num(raw.hours);
        if (lat === null || lon === null ||
            Math.abs(lat) > 90 || Math.abs(lon) > 180 ||
            heading === null || speed === null ||
            speed < 0 || speed > 60 || hours === null ||
            hours < 0 || hours > 24 * 365)
          return invalid("bad-dead-reckoning", action,
            raw.nowMs);
        var set2 = num(raw.currentSetDeg) || 0;
        var drift2 = num(raw.currentDriftKt) || 0;
        // Ground track: boat vector plus current.
        var bx = speed * Math.sin(heading * DEG) +
          drift2 * Math.sin(set2 * DEG);
        var by = speed * Math.cos(heading * DEG) +
          drift2 * Math.cos(set2 * DEG);
        var sog = Math.sqrt(bx * bx + by * by);
        var track = norm360(Math.atan2(bx, by) / DEG);
        result.start = { lat: lat, lon: lon };
        result.headingDeg = norm360(heading);
        result.trackDeg = round(track, 2);
        result.speedOverGroundKt = round(sog, 3);
        result.distanceNm = round(sog * hours, 3);
        result.position = destination(lat, lon, track,
          sog * hours);
        result.note = "spherical earth; leeway and " +
          "steering error not modelled";
      } else if (action === "fix") {
        // Two bearing lines in a local tangent plane
        // (nm east/north of the first landmark).
        var a = findPort(raw.a);
        var b = findPort(raw.b);
        var bearingA = num(raw.bearingADeg);
        var bearingB = num(raw.bearingBDeg);
        if (!a || !b || bearingA === null ||
            bearingB === null)
          return invalid(!a || !b ? "unknown-port"
            : "bad-bearing", action, raw.nowMs);
        var ab = legMath(a, b);
        var bxNm = ab.distanceNm *
          Math.sin(ab.bearingDeg * DEG);
        var byNm = ab.distanceNm *
          Math.cos(ab.bearingDeg * DEG);
        // Direction from landmark toward observer is
        // the reciprocal of the observed bearing.
        var d1x = Math.sin((bearingA + 180) * DEG);
        var d1y = Math.cos((bearingA + 180) * DEG);
        var d2x = Math.sin((bearingB + 180) * DEG);
        var d2y = Math.cos((bearingB + 180) * DEG);
        var det = d1x * (-d2y) - d1y * (-d2x);
        if (Math.abs(det) < 1e-9)
          return invalid("parallel-bearings", action,
            raw.nowMs);
        var t = (bxNm * (-d2y) - byNm * (-d2x)) / det;
        var east = t * d1x, north = t * d1y;
        var distFix = Math.sqrt(east * east +
          north * north);
        var brgFix = norm360(
          Math.atan2(east, north) / DEG);
        result.a = a.code;
        result.b = b.code;
        result.position = destination(a.lat, a.lon,
          brgFix, distFix);
        result.distanceFromANm = round(distFix, 3);
        result.note = "tangent-plane intersection; " +
          "bearing error grows with range";
      } else if (action === "convert") {
        var trueCourse = num(raw.trueCourseDeg);
        var variation = num(raw.variationDeg);
        var deviation = num(raw.deviationDeg);
        if (trueCourse === null || variation === null ||
            Math.abs(variation) > 60)
          return invalid("bad-variation", action,
            raw.nowMs);
        if (deviation === null) deviation = 0;
        var magnetic = norm360(trueCourse - variation);
        result.trueCourseDeg = norm360(trueCourse);
        result.magneticCourseDeg = round(magnetic, 2);
        result.compassCourseDeg = round(
          norm360(magnetic - deviation), 2);
        result.compass = compassPoint(magnetic);
        result.note = "east variation subtracted, " +
          "west (negative) added";
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "marine-route",
        action: action,
        distanceNm: result.distanceNm || null,
        etaHours: result.etaHours || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // buildLegs: builds the legs.
    function buildLegs(codes, boatKt, setDeg, driftKt) {
      var legs = [];
      for (var i = 0; i + 1 < codes.length; i++) {
        var a = findPort(codes[i]);
        var b = findPort(codes[i + 1]);
        if (!a || !b) return null;
        var m = legMath(a, b);
        var cur = currentMath(m.bearingDeg, boatKt,
          setDeg, driftKt);
        if (!cur.feasible) return null;
        legs.push({ from: a.code, to: b.code,
          distanceNm: round(m.distanceNm, 3),
          courseDeg: round(m.bearingDeg, 3),
          headingDeg: cur.headingDeg,
          speedOverGroundKt: cur.speedOverGroundKt,
          etaHours: round(m.distanceNm /
            cur.speedOverGroundKt, 3) });
      }
      return legs;
    }
    // voyageOp: returns the voyage op.
    function voyageOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) || "list";
      stats.voyageOps++;
      var voyage = null;
      if (action === "create") {
        if (voyages.length >= MAX_VOYAGES)
          return invalid("voyage-cap", action,
            raw.nowMs);
        var name = cleanText(raw.name, 80);
        if (!name || !Array.isArray(raw.codes) ||
            raw.codes.length < 2 ||
            raw.codes.length > MAX_LEGS + 1)
          return invalid(!name ? "bad-name" : "leg-cap",
            action, raw.nowMs);
        var boatKt = num(raw.boatSpeedKt);
        if (boatKt === null || boatKt <= 0 ||
            boatKt > 60)
          return invalid("bad-speed", action,
            raw.nowMs);
        var legs = buildLegs(raw.codes, boatKt,
          num(raw.currentSetDeg) || 0,
          num(raw.currentDriftKt) || 0);
        if (!legs)
          return invalid("bad-route", action,
            raw.nowMs);
        var usable = num(raw.usableFuelLitres);
        voyage = { id: slug(raw.id || name) ||
            "voyage-" + (++seq),
          name: name, legs: legs, state: "planned",
          legIndex: 0, boatSpeedKt: boatKt,
          fuelLitresPerHour: clamp(
            num(raw.fuelLitresPerHour) || 0, 0, 100000),
          usableFuelLitres: usable === null ? null
            : clamp(usable, 0, 1e7),
          reserveFraction: clamp(
            num(raw.reserveFraction) === null
              ? 0.25 : raw.reserveFraction, 0, 2) };
        if (findVoyage(voyage.id))
          voyage.id += "-" + (++seq);
        voyages.push(voyage);
        activeVoyageId = voyage.id;
      } else if (action === "start" ||
          action === "pause" || action === "advance" ||
          action === "complete" ||
          action === "delete" || action === "view") {
        voyage = findVoyage(raw.voyageId || raw.id ||
          activeVoyageId);
        if (!voyage)
          return invalid("unknown-voyage", raw.voyageId,
            raw.nowMs);
        if (action === "start") {
          voyage.state = "active";
          activeVoyageId = voyage.id;
        } else if (action === "pause") {
          if (voyage.state === "active")
            voyage.state = "paused";
        } else if (action === "advance") {
          if (voyage.state !== "active")
            return invalid("not-active", action,
              raw.nowMs);
          voyage.legIndex++;
          if (voyage.legIndex >= voyage.legs.length)
            voyage.state = "complete";
        } else if (action === "complete") {
          voyage.state = "complete";
          voyage.legIndex = voyage.legs.length;
        } else if (action === "delete") {
          voyages = voyages.filter(function (v) {
            return v !== voyage;
          });
          if (activeVoyageId === voyage.id)
            activeVoyageId = voyages.length
              ? voyages[0].id : null;
          var gone = voyage;
          voyage = null;
          return { ok: true, action: action,
            deletedId: gone.id, voyage: null,
            voyages: voyages.map(voyageView),
            intents: [{ type: "marine-voyage",
              action: action, voyageId: gone.id,
              legs: 0, atMs: num(raw.nowMs) }] };
        }
      } else if (action !== "list") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        voyage: voyage ? voyageView(voyage) : null,
        voyages: voyages.map(voyageView),
        activeVoyageId: activeVoyageId,
        caps: { voyages: MAX_VOYAGES, legs: MAX_LEGS },
        intents: [{ type: "marine-voyage",
          action: action,
          voyageId: voyage ? voyage.id : null,
          legs: voyage ? voyage.legs.length
            : voyages.length,
          atMs: num(raw.nowMs) }] };
    }
    // tideHeight: returns the tide height.
    function tideHeight(meanM, rangeM, periodHours,
        phaseHours, atHours) {
      return meanM + rangeM / 2 * Math.cos(
        2 * Math.PI * (atHours - phaseHours) /
        periodHours);
    }
    // tideOp: returns the tide op.
    function tideOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "height";
      stats.tideOps++;
      var result = { ok: true, action: action,
        educational: true };
      var port = findPort(raw.code || raw.port);
      var rangeM = num(raw.tidalRangeM);
      if (rangeM === null && port)
        rangeM = port.tidalRangeM;
      var meanM = num(raw.meanLevelM);
      if (meanM === null) meanM = 0;
      var period = num(raw.periodHours);
      if (period === null) period = 12.42;
      var phase = num(raw.highWaterAtHours);
      if (phase === null) phase = 0;
      if (action === "height" || action === "curve" ||
          action === "clearance") {
        if (rangeM === null || rangeM < 0 ||
            rangeM > 30 || period <= 0 || period > 48)
          return invalid("bad-tide", action, raw.nowMs);
        var at = num(raw.atHours);
        if (at === null) at = 0;
        result.port = port ? port.code : null;
        result.tidalRangeM = rangeM;
        result.periodHours = period;
        result.highWaterM = round(meanM + rangeM / 2, 3);
        result.lowWaterM = round(meanM - rangeM / 2, 3);
        result.atHours = at;
        result.heightM = round(tideHeight(meanM,
          rangeM, period, phase, at), 3);
        result.rising = tideHeight(meanM, rangeM,
          period, phase, at + 0.01) >
          tideHeight(meanM, rangeM, period, phase, at);
        if (action === "curve") {
          var samples = intIn(raw.samples, 2, 97, 25);
          var span = clamp(num(raw.spanHours) === null
            ? 24 : raw.spanHours, 1, 24 * 14);
          result.curve = [];
          for (var i = 0; i < samples; i++) {
            var t = span * i / (samples - 1);
            result.curve.push({ atHours: round(t, 3),
              heightM: round(tideHeight(meanM, rangeM,
                period, phase, t), 3) });
          }
        }
        if (action === "clearance") {
          var charted = num(raw.chartedDepthM);
          var draft = num(raw.draftM);
          if (charted === null || draft === null ||
              draft < 0)
            return invalid("bad-depth", action,
              raw.nowMs);
          var depth = charted + result.heightM;
          result.chartedDepthM = charted;
          result.draftM = draft;
          result.depthM = round(depth, 3);
          result.underKeelClearanceM = round(
            depth - draft, 3);
          result.aground = depth - draft < 0;
          result.note = "chart datum assumed mean " +
            "level here; real datums differ";
        }
      } else if (action === "rule-of-twelfths") {
        if (rangeM === null || rangeM < 0)
          return invalid("bad-tide", action, raw.nowMs);
        var fractions = [1, 2, 3, 3, 2, 1];
        var cumulative = 0;
        result.tidalRangeM = rangeM;
        result.hours = fractions.map(function (f, i) {
          cumulative += f;
          return { hour: i + 1, twelfths: f,
            riseThisHourM: round(rangeM * f / 12, 3),
            cumulativeRiseM: round(
              rangeM * cumulative / 12, 3) };
        });
      } else if (action === "anchor") {
        var depthM = num(raw.depthM);
        var bowM = num(raw.bowHeightM);
        var scope = num(raw.scopeRatio);
        if (depthM === null || depthM <= 0 ||
            depthM > 1000)
          return invalid("bad-depth", action,
            raw.nowMs);
        if (bowM === null) bowM = 1;
        if (scope === null) scope = 5;
        if (bowM < 0 || scope <= 0 || scope > 20)
          return invalid("bad-scope", action,
            raw.nowMs);
        var rode = scope * (depthM + bowM);
        result.depthM = depthM;
        result.bowHeightM = bowM;
        result.scopeRatio = scope;
        result.rodeLengthM = round(rode, 2);
        result.swingRadiusM = round(Math.sqrt(
          Math.max(0, rode * rode -
            (depthM + bowM) * (depthM + bowM))), 2);
        result.note = "straight-line rode; catenary " +
          "and holding ground not modelled";
      } else if (action === "beaufort") {
        var windKt = num(raw.windKt);
        if (windKt === null || windKt < 0 ||
            windKt > 200)
          return invalid("bad-wind", action, raw.nowMs);
        var limits = [1, 4, 7, 11, 17, 22, 28, 34,
          41, 48, 56, 64];
        var names = ["calm", "light air",
          "light breeze", "gentle breeze",
          "moderate breeze", "fresh breeze",
          "strong breeze", "near gale", "gale",
          "strong gale", "storm", "violent storm",
          "hurricane"];
        var force = 0;
        while (force < limits.length &&
            windKt >= limits[force]) force++;
        result.windKt = windKt;
        result.beaufort = force;
        result.description = names[force];
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "marine-tide",
        action: action,
        heightM: result.heightM || null,
        port: result.port || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // exportVoyage: exports the voyage.
    function exportVoyage(raw) {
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
        text = "voyage,from,to,distanceNm,courseDeg," +
          "headingDeg,etaHours\n" +
          voyages.map(function (voyage) {
            return voyage.legs.map(function (leg) {
              return [voyage.id, leg.from, leg.to,
                leg.distanceNm, leg.courseDeg,
                leg.headingDeg, leg.etaHours]
                .join(",");
            }).join("\n");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({ ports: PORTS,
          voyages: voyages.map(voyageView) });
      } else {
        text = "marine navigation model: " +
          PORTS.length + " snapshot ports, " +
          voyages.length + " voyages" +
          (activeVoyageId
            ? ", active " + activeVoyageId : "") +
          " (educational, not for navigation)";
      }
      return { ok: true, format: format, text: text,
        intents: [{ type: "marine-export",
          format: format, voyages: voyages.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: marine navigation surface descriptor/view.
    function view() {
      var active = findVoyage(activeVoyageId);
      return { ports: PORTS.length,
        voyages: voyages.length,
        activeVoyageId: activeVoyageId,
        active: active ? voyageView(active) : null,
        caps: { voyages: MAX_VOYAGES,
          legs: MAX_LEGS } };
    }
    return {
      portOp: portOp, routeOp: routeOp,
      voyageOp: voyageOp, tideOp: tideOp,
      exportVoyage: exportVoyage, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          activeVoyageId: activeVoyageId,
          voyages: voyages.map(function (voyage) {
            var copy = clone(voyage);
            if (copy.state === "active") {
              copy.state = "paused";
              copy.wasActive = true;
            }
            return copy;
          }),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.voyages) ||
            snap.voyages.length > MAX_VOYAGES)
          return { ok: false, error: "bad-snapshot" };
        voyages = [];
        var paused = 0;
        snap.voyages.forEach(function (raw) {
          if (!isObj(raw) ||
              !cleanText(raw.name, 80) ||
              !Array.isArray(raw.legs) ||
              !raw.legs.length ||
              raw.legs.length > MAX_LEGS) return;
          var legs = [], valid = true;
          raw.legs.forEach(function (leg) {
            if (!isObj(leg) || !findPort(leg.from) ||
                !findPort(leg.to) ||
                num(leg.distanceNm) === null ||
                num(leg.etaHours) === null) {
              valid = false;
              return;
            }
            legs.push({ from: leg.from, to: leg.to,
              distanceNm: clamp(leg.distanceNm,
                0, 12000),
              courseDeg: norm360(
                num(leg.courseDeg) || 0),
              headingDeg: norm360(
                num(leg.headingDeg) || 0),
              speedOverGroundKt: clamp(
                num(leg.speedOverGroundKt) || 0, 0, 80),
              etaHours: clamp(leg.etaHours,
                0, 100000) });
          });
          if (!valid) return;
          var state = raw.state === "complete"
            ? "complete"
            : raw.state === "active" ||
                raw.state === "paused"
              ? "paused" : "planned";
          if (state === "paused") paused++;
          voyages.push({ id: slug(raw.id) ||
              slug(raw.name),
            name: cleanText(raw.name, 80),
            legs: legs, state: state,
            legIndex: intIn(raw.legIndex, 0,
              legs.length, 0),
            boatSpeedKt: clamp(
              num(raw.boatSpeedKt) || 6, 0.1, 60),
            fuelLitresPerHour: clamp(
              num(raw.fuelLitresPerHour) || 0,
              0, 100000),
            usableFuelLitres:
              num(raw.usableFuelLitres) === null
                ? null : clamp(raw.usableFuelLitres,
                    0, 1e7),
            reserveFraction: clamp(
              num(raw.reserveFraction) === null
                ? 0.25 : raw.reserveFraction, 0, 2) });
        });
        activeVoyageId = findVoyage(
          snap.activeVoyageId)
          ? snap.activeVoyageId
          : voyages.length ? voyages[0].id : null;
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, voyages: voyages.length,
          pausedVoyages: paused,
          activeVoyageId: activeVoyageId };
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
  return { createMarineNavigationModel:
    createMarineNavigationModel };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MarineNavigationModel;
if (typeof globalThis !== "undefined")
  globalThis.MarineNavigationModel =
    MarineNavigationModel;
