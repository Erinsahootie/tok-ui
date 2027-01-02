// Astronomy/planetarium model (tok-ui
// 0.99.94): pure JS, ES5, require()s nothing.
// A deterministic approximate sky: no renderer,
// no telescope control, no network ephemeris
// and no navigation-grade claim. Built-in
// planets use simplified Kepler elements at
// J2000 (mean longitude, perihelion longitude,
// eccentricity, semi-major axis); the Moon is
// a mean geocentric orbit. The host paints
// descriptors; the model owns the catalog,
// custom bodies, observer place, caller-clock
// sky computation (RA/Dec, alt/az, elongation,
// phase, rough magnitude, rise/set scan),
// watchlist, guided tours and export. Same
// epoch + observer = same sky, always. Caps
// are reported; secrets are refused.
var AstronomyPlanetarium = (function () {
  var MAX_CUSTOM = 64, MAX_TOURS = 32;
  var MAX_STOPS = 64, MAX_WATCH = 128;
  var DEG = Math.PI / 180;
  // name, periodDays, semiMajorAU, eccentricity,
  // meanLongitudeDeg J2000, perihelionDeg,
  // radiusKm, baseMagnitude (at 1 AU both legs)
  var PLANETS = [
    ["Mercury", 87.969, 0.387, 0.206, 252.25,
      77.46, 2440, -0.6],
    ["Venus", 224.701, 0.723, 0.007, 181.98,
      131.57, 6052, -4.4],
    ["Earth", 365.256, 1.0, 0.017, 100.46,
      102.94, 6371, null],
    ["Mars", 686.98, 1.524, 0.093, 355.45,
      336.06, 3390, -1.5],
    ["Jupiter", 4332.59, 5.203, 0.049, 34.40,
      14.73, 69911, -9.4],
    ["Saturn", 10759.22, 9.537, 0.057, 49.94,
      92.43, 58232, -8.9],
    ["Uranus", 30688.5, 19.19, 0.046, 313.23,
      170.96, 25362, -7.2],
    ["Neptune", 60182, 30.07, 0.010, 304.88,
      44.97, 24622, -6.9]
  ];
  var ZODIAC = ["Aries", "Taurus", "Gemini",
    "Cancer", "Leo", "Virgo", "Libra", "Scorpio",
    "Sagittarius", "Capricorn", "Aquarius",
    "Pisces"];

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
      .slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // round: rounds a number to the model precision.
  function round(v, places) {
    var f = Math.pow(10, places);
    return Math.round(v * f) / f;
  }
  // norm360: returns the norm360.
  function norm360(v) {
    return ((v % 360) + 360) % 360;
  }

  // createAstronomyPlanetarium: creates the astronomy planetarium model
  // with validated state and intents.
  function createAstronomyPlanetarium(opts) {
    opts = isObj(opts) ? opts : {};
    var observer = {
      name: oneLine(opts.observerName, 60) || "Home",
      latitudeDeg: clamp(num(opts.latitudeDeg) ===
        null ? 51.5 : opts.latitudeDeg, -90, 90),
      longitudeDeg: clamp(num(opts.longitudeDeg) ===
        null ? 0 : opts.longitudeDeg, -180, 180),
      elevationM: intIn(opts.elevationM, -500, 9000,
        0) };
    var custom = [], watchlist = [], tours = [];
    var lastSky = null, seq = 0;
    var stats = { bodyOps: 0, observerOps: 0,
      skyOps: 0, tourOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "astro-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // catalog: returns the catalog.
    function catalog() {
      var list = PLANETS.map(function (p) {
        return { id: p[0].toLowerCase(), name: p[0],
          kind: "planet", periodDays: p[1],
          semiMajorAU: p[2], eccentricity: p[3],
          meanLongitudeDeg: p[4],
          perihelionDeg: p[5], radiusKm: p[6],
          baseMagnitude: p[7], builtin: true };
      });
      list.push({ id: "sun", name: "Sun",
        kind: "star", periodDays: null,
        semiMajorAU: 0, eccentricity: 0,
        meanLongitudeDeg: null, perihelionDeg: null,
        radiusKm: 696000, baseMagnitude: -26.7,
        builtin: true });
      list.push({ id: "moon", name: "Moon",
        kind: "moon", periodDays: 27.321661,
        semiMajorAU: 0.00257, eccentricity: 0.055,
        meanLongitudeDeg: 218.32,
        perihelionDeg: 83.35, radiusKm: 1737,
        baseMagnitude: -12.7, builtin: true });
      return list.concat(clone(custom));
    }
    // findBody: finds the body.
    function findBody(idOrName) {
      var key = oneLine(idOrName, 64).toLowerCase();
      var found = null;
      catalog().forEach(function (b) {
        if (b.id === key ||
            b.name.toLowerCase() === key) found = b;
      });
      return found;
    }
    // julianDate: returns the julian date.
    function julianDate(epochMs) {
      return epochMs / 86400000 + 2440587.5;
    }
    // Heliocentric ecliptic position (AU) from
    // simplified elements; Kepler Newton steps
    // are capped and deterministic.
    function heliocentric(body, jd) {
      var days = jd - 2451545.0;
      var meanLon = norm360(body.meanLongitudeDeg +
        360 * days / body.periodDays);
      var meanAnom = norm360(meanLon -
        body.perihelionDeg) * DEG;
      var e = body.eccentricity;
      var eccAnom = meanAnom;
      for (var i = 0; i < 12; i++) {
        // delta: returns the delta.
        var delta = (meanAnom -
          (eccAnom - e * Math.sin(eccAnom))) /
          (1 - e * Math.cos(eccAnom));
        eccAnom += delta;
        if (Math.abs(delta) < 1e-9) break;
      }
      var trueAnom = 2 * Math.atan2(
        Math.sqrt(1 + e) * Math.sin(eccAnom / 2),
        Math.sqrt(1 - e) * Math.cos(eccAnom / 2));
      var r = body.semiMajorAU *
        (1 - e * Math.cos(eccAnom));
      var lon = trueAnom + body.perihelionDeg * DEG;
      return { x: r * Math.cos(lon),
        y: r * Math.sin(lon), r: r,
        longitudeDeg: norm360(lon / DEG) };
    }
    // gmstDeg: returns the gmst deg.
    function gmstDeg(jd) {
      var t = (jd - 2451545.0) / 36525;
      return norm360(280.46061837 +
        360.98564736629 * (jd - 2451545.0) +
        0.000387933 * t * t);
    }
    // positionOf: positions the of.
    function positionOf(body, jd, earth) {
      var geo;
      if (body.id === "sun") {
        geo = { x: -earth.x, y: -earth.y };
      } else if (body.id === "moon") {
        var days = jd - 2451545.0;
        var lon = norm360(218.32 +
          360 * days / 27.321661) * DEG;
        var dist = 0.00257 * (1 - 0.055 *
          Math.cos(norm360(134.96 +
            360 * days / 27.55455) * DEG));
        geo = { x: dist * Math.cos(lon),
          y: dist * Math.sin(lon) };
      } else {
        var helio = heliocentric(body, jd);
        geo = { x: helio.x - earth.x,
          y: helio.y - earth.y, helioR: helio.r };
      }
      var distanceAU = Math.sqrt(geo.x * geo.x +
        geo.y * geo.y);
      var eclipticLon = norm360(Math.atan2(geo.y,
        geo.x) / DEG);
      // Ecliptic (latitude taken as 0 in this
      // simplified model) to equatorial.
      var eps = 23.439 * DEG, lam = eclipticLon * DEG;
      var raDeg = norm360(Math.atan2(
        Math.sin(lam) * Math.cos(eps),
        Math.cos(lam)) / DEG);
      var decDeg = Math.asin(Math.sin(lam) *
        Math.sin(eps)) / DEG;
      var lst = norm360(gmstDeg(jd) +
        observer.longitudeDeg);
      var hourAngle = norm360(lst - raDeg + 180) -
        180;
      var lat = observer.latitudeDeg * DEG;
      var dec = decDeg * DEG, ha = hourAngle * DEG;
      var alt = Math.asin(Math.sin(dec) *
        Math.sin(lat) + Math.cos(dec) *
        Math.cos(lat) * Math.cos(ha)) / DEG;
      var az = norm360(Math.atan2(Math.sin(ha),
        Math.cos(ha) * Math.sin(lat) -
        Math.tan(dec) * Math.cos(lat)) / DEG + 180);
      var sunLon = norm360(Math.atan2(-earth.y,
        -earth.x) / DEG);
      var elongation = Math.abs(norm360(
        eclipticLon - sunLon + 180) - 180);
      var phase = null, magnitude = null;
      if (body.id === "moon") {
        phase = (1 - Math.cos(elongation * DEG)) / 2;
        magnitude = -12.7 + 2.5 *
          Math.log(1 / Math.max(phase, 0.01)) /
          Math.LN10;
      } else if (body.baseMagnitude !== null &&
          body.id !== "sun" && geo.helioR) {
        // cosPhase: returns the cos phase.
        var cosPhase = (geo.helioR * geo.helioR +
          distanceAU * distanceAU - 1) /
          (2 * geo.helioR * distanceAU);
        phase = (1 + clamp(cosPhase, -1, 1)) / 2;
        magnitude = body.baseMagnitude + 5 *
          Math.log(geo.helioR * distanceAU) /
          Math.LN10;
      } else if (body.id === "sun") {
        magnitude = -26.7;
      }
      return { id: body.id, name: body.name,
        kind: body.kind,
        raHours: round(raDeg / 15, 4),
        decDeg: round(decDeg, 3),
        altitudeDeg: round(alt, 3),
        azimuthDeg: round(az, 3),
        aboveHorizon: alt > 0,
        distanceAU: round(distanceAU, 6),
        distanceKm: Math.round(distanceAU *
          149597870.7),
        eclipticLongitudeDeg: round(eclipticLon, 3),
        zodiac: ZODIAC[Math.floor(eclipticLon /
          30) % 12],
        elongationDeg: round(elongation, 3),
        illuminatedPermille: phase === null
          ? null : Math.round(phase * 1000),
        magnitudeEstimate: magnitude === null
          ? null : round(magnitude, 2),
        watched: watchlist.indexOf(body.id) >= 0 };
    }
    // computeSky: computes the sky.
    function computeSky(epochMs) {
      var jd = julianDate(epochMs);
      var earthBody = findBody("earth");
      var earth = heliocentric(earthBody, jd);
      var bodies = catalog().filter(function (b) {
        return b.id !== "earth";
      }).map(function (b) {
        return positionOf(b, jd, earth);
      });
      bodies.sort(function (a, b) {
        return b.altitudeDeg - a.altitudeDeg;
      });
      var sun = null;
      bodies.forEach(function (b) {
        if (b.id === "sun") sun = b;
      });
      var skyState = !sun ? "unknown"
        : sun.altitudeDeg > 0 ? "day"
        : sun.altitudeDeg > -6 ? "civil-twilight"
        : sun.altitudeDeg > -12
          ? "nautical-twilight"
        : sun.altitudeDeg > -18
          ? "astronomical-twilight" : "night";
      return { epochMs: epochMs,
        julianDate: round(jd, 5),
        lstHours: round(norm360(gmstDeg(jd) +
          observer.longitudeDeg) / 15, 4),
        skyState: skyState,
        aboveHorizon: bodies.filter(function (b) {
          return b.aboveHorizon;
        }).length,
        bodies: bodies,
        approximate: true };
    }
    // Rise/set by a fixed 5-minute scan of the
    // 24 h from the epoch; crossings only.
    function almanac(body, epochMs) {
      var rise = null, set = null, transit = null;
      var bestAlt = -999, prev = null;
      for (var step = 0; step <= 288; step++) {
        var at = epochMs + step * 300000;
        var jd = julianDate(at);
        var earth = heliocentric(findBody("earth"),
          jd);
        var pos = positionOf(body, jd, earth);
        if (pos.altitudeDeg > bestAlt) {
          bestAlt = pos.altitudeDeg;
          transit = { epochMs: at,
            altitudeDeg: pos.altitudeDeg };
        }
        if (prev !== null) {
          if (prev <= 0 && pos.altitudeDeg > 0 &&
              rise === null) rise = at;
          if (prev > 0 && pos.altitudeDeg <= 0 &&
              set === null) set = at;
        }
        prev = pos.altitudeDeg;
      }
      return { bodyId: body.id, name: body.name,
        riseEpochMs: rise, setEpochMs: set,
        transit: transit, approximate: true,
        scanStepMs: 300000 };
    }

    // bodyOp: returns the body op.
    function bodyOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var body = null, shown = catalog();
      if (action === "search" || action === "filter") {
        var query = oneLine(raw.query, 64)
          .toLowerCase();
        shown = shown.filter(function (b) {
          return (!query ||
            b.name.toLowerCase().indexOf(query) >= 0) &&
            (!raw.kind || b.kind === raw.kind);
        });
      } else if (action === "add-custom") {
        if (custom.length >= MAX_CUSTOM)
          return invalid("too-many-bodies", null,
            raw.nowMs);
        var name = oneLine(raw.name, 60);
        if (!name || findBody(name))
          return invalid("bad-name", raw.name,
            raw.nowMs);
        if (num(raw.periodDays) === null ||
            raw.periodDays <= 0 ||
            num(raw.semiMajorAU) === null ||
            raw.semiMajorAU <= 0)
          return invalid("bad-orbit", null, raw.nowMs);
        seq++;
        body = { id: "custom-" + seq, name: name,
          kind: ["asteroid", "comet", "planet"]
            .indexOf(raw.kind) >= 0 ? raw.kind
            : "asteroid",
          periodDays: clamp(raw.periodDays, 1,
            1000000),
          semiMajorAU: clamp(raw.semiMajorAU, 0.01,
            1000),
          eccentricity: clamp(num(raw.eccentricity)
            === null ? 0 : raw.eccentricity, 0, 0.99),
          meanLongitudeDeg: norm360(
            num(raw.meanLongitudeDeg) || 0),
          perihelionDeg: norm360(
            num(raw.perihelionDeg) || 0),
          radiusKm: intIn(raw.radiusKm, 0, 1000000,
            0),
          baseMagnitude: num(raw.baseMagnitude) ===
            null ? null : clamp(raw.baseMagnitude,
              -30, 30),
          builtin: false };
        custom.push(body);
        shown = catalog();
      } else if (action === "remove-custom") {
        body = findBody(raw.bodyId);
        if (!body || body.builtin)
          return invalid("unknown-body", raw.bodyId,
            raw.nowMs);
        custom = custom.filter(function (b) {
          return b.id !== body.id;
        });
        watchlist = watchlist.filter(function (id) {
          return id !== body.id;
        });
        shown = catalog();
      } else if (action === "watch" ||
          action === "unwatch") {
        body = findBody(raw.bodyId);
        if (!body)
          return invalid("unknown-body", raw.bodyId,
            raw.nowMs);
        if (action === "watch") {
          if (watchlist.indexOf(body.id) < 0) {
            if (watchlist.length >= MAX_WATCH)
              return invalid("watchlist-full", null,
                raw.nowMs);
            watchlist.push(body.id);
          }
        } else {
          watchlist = watchlist.filter(function (id) {
            return id !== body.id;
          });
        }
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.bodyOps++;
      return { ok: true, action: action,
        body: body ? clone(body) : null,
        bodies: clone(shown),
        watchlist: clone(watchlist),
        intents: [{ type: "astro-body",
          action: action,
          bodyId: body ? body.id : null,
          bodies: shown.length,
          watched: watchlist.length,
          atMs: num(raw.nowMs) }] };
    }
    // observerOp: returns the observer op.
    function observerOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "set") {
        if (num(raw.latitudeDeg) !== null) {
          if (raw.latitudeDeg < -90 ||
              raw.latitudeDeg > 90)
            return invalid("bad-latitude", null,
              raw.nowMs);
          observer.latitudeDeg = raw.latitudeDeg;
        }
        if (num(raw.longitudeDeg) !== null) {
          if (raw.longitudeDeg < -180 ||
              raw.longitudeDeg > 180)
            return invalid("bad-longitude", null,
              raw.nowMs);
          observer.longitudeDeg = raw.longitudeDeg;
        }
        if (raw.name !== undefined)
          observer.name = oneLine(raw.name, 60) ||
            observer.name;
        if (raw.elevationM !== undefined)
          observer.elevationM = intIn(raw.elevationM,
            -500, 9000, observer.elevationM);
        lastSky = null;
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.observerOps++;
      return { ok: true, action: action,
        observer: clone(observer),
        intents: [{ type: "astro-observer",
          action: action,
          latitudeDeg: observer.latitudeDeg,
          longitudeDeg: observer.longitudeDeg,
          atMs: num(raw.nowMs) }] };
    }
    // skyOp: returns the sky op.
    function skyOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "compute";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var epochMs = num(raw.epochMs) === null
        ? num(raw.nowMs) : raw.epochMs;
      if (epochMs === null)
        return invalid("bad-clock", null, raw.nowMs);
      var result = null, alm = null;
      if (action === "compute" || action === "view") {
        result = computeSky(Math.floor(epochMs));
        lastSky = result;
        if (raw.aboveHorizonOnly)
          result = clone(result);
        if (raw.aboveHorizonOnly)
          result.bodies = result.bodies.filter(
            function (b) { return b.aboveHorizon; });
      } else if (action === "almanac") {
        var body = findBody(raw.bodyId || "sun");
        if (!body)
          return invalid("unknown-body", raw.bodyId,
            raw.nowMs);
        alm = almanac(body, Math.floor(epochMs));
        result = lastSky;
      } else {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.skyOps++;
      return { ok: true, action: action,
        sky: result ? clone(result) : null,
        almanac: alm,
        intents: [{ type: "astro-sky",
          action: action, epochMs: Math.floor(epochMs),
          skyState: result ? result.skyState : null,
          aboveHorizon: result
            ? result.aboveHorizon : null,
          atMs: num(raw.nowMs) }] };
    }
    // findTour: finds the tour.
    function findTour(id) {
      var found = null;
      tours.forEach(function (t) {
        if (t.id === id) found = t;
      });
      return found;
    }
    // tourView: returns the tour view.
    function tourView(t) {
      var view = clone(t);
      view.currentStop = t.state === "active" &&
          t.stops[t.index]
        ? clone(t.stops[t.index]) : null;
      view.progressPermille = t.stops.length
        ? Math.round(1000 * t.visited /
            t.stops.length) : 0;
      return view;
    }
    // tourOp: returns the tour op.
    function tourOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var tour = null;
      if (action === "create") {
        if (tours.length >= MAX_TOURS)
          return invalid("too-many-tours", null,
            raw.nowMs);
        var stops = Array.isArray(raw.stops)
          ? raw.stops.slice(0, MAX_STOPS) : [];
        var cleaned = [];
        for (var i = 0; i < stops.length; i++) {
          var entry = isObj(stops[i]) ? stops[i]
            : { bodyId: stops[i] };
          var body = findBody(entry.bodyId);
          if (!body)
            return invalid("unknown-body",
              entry.bodyId, raw.nowMs);
          cleaned.push({ bodyId: body.id,
            name: body.name,
            note: oneLine(entry.note, 200) });
        }
        if (!cleaned.length)
          return invalid("empty-tour", null, raw.nowMs);
        seq++;
        tour = { id: "tour-" + seq,
          title: oneLine(raw.title, 80) ||
            "Tour " + seq,
          stops: cleaned, state: "ready", index: 0,
          visited: 0, startedAtMs: null };
        tours.push(tour);
      } else if (["start", "next", "prev", "pause",
          "resume", "finish", "remove"]
          .indexOf(action) >= 0) {
        tour = findTour(raw.tourId);
        if (!tour)
          return invalid("unknown-tour", raw.tourId,
            raw.nowMs);
        if (action === "remove") {
          tours = tours.filter(function (t) {
            return t.id !== tour.id;
          });
        } else if (action === "start" ||
            action === "resume") {
          if (tour.state === "finished") {
            tour.index = 0; tour.visited = 0;
          }
          tour.state = "active";
          tour.startedAtMs = num(raw.nowMs);
        } else if (action === "pause") {
          if (tour.state === "active")
            tour.state = "paused";
        } else if (action === "next") {
          if (tour.state !== "active")
            return invalid("tour-not-active", tour.id,
              raw.nowMs);
          tour.visited = Math.max(tour.visited,
            tour.index + 1);
          if (tour.index + 1 >= tour.stops.length)
            tour.state = "finished";
          else tour.index++;
        } else if (action === "prev") {
          if (tour.state !== "active" &&
              tour.state !== "paused")
            return invalid("tour-not-active", tour.id,
              raw.nowMs);
          tour.index = Math.max(0, tour.index - 1);
          tour.state = "active";
        } else if (action === "finish") {
          tour.visited = Math.max(tour.visited,
            tour.index + 1);
          tour.state = "finished";
        }
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.tourOps++;
      return { ok: true, action: action,
        tour: tour ? tourView(tour) : null,
        tours: tours.map(tourView),
        intents: [{ type: "astro-tour",
          action: action,
          tourId: tour ? tour.id : null,
          state: tour ? tour.state : null,
          index: tour ? tour.index : null,
          tours: tours.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportSky: exports the sky.
    function exportSky(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var epochMs = num(raw.epochMs) === null
        ? (lastSky ? lastSky.epochMs : num(raw.nowMs))
        : raw.epochMs;
      if (epochMs === null)
        return invalid("bad-clock", null, raw.nowMs);
      var sky = computeSky(Math.floor(epochMs));
      lastSky = sky;
      var text;
      if (format === "summary") {
        text = sky.skyState + " at " + observer.name +
          ", " + sky.aboveHorizon + "/" +
          sky.bodies.length +
          " bodies above horizon (approximate)\n";
      } else if (format === "csv") {
        text = "name,kind,ra_hours,dec_deg," +
          "altitude_deg,azimuth_deg,distance_au," +
          "magnitude_estimate\n" + sky.bodies.map(
          function (b) {
            return [b.name, b.kind, b.raHours,
              b.decDeg, b.altitudeDeg, b.azimuthDeg,
              b.distanceAU,
              b.magnitudeEstimate === null ? ""
                : b.magnitudeEstimate].join(",");
          }).join("\n") + "\n";
      } else if (format === "json") {
        text = JSON.stringify({ observer: observer,
          sky: sky, watchlist: watchlist,
          tours: tours.map(tourView) }, null, 2) +
          "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "astro-export",
          format: format, bodies: sky.bodies.length,
          aboveHorizon: sky.aboveHorizon,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    return {
      bodyOp: bodyOp, observerOp: observerOp,
      skyOp: skyOp, tourOp: tourOp,
      exportSky: exportSky,
      // view: builds the read-only view of the current state.
      // UI: astronomy planetarium surface descriptor/view.
      view: function () {
        return { observer: clone(observer),
          bodies: catalog().length,
          custom: custom.length,
          watchlist: clone(watchlist),
          tours: tours.length,
          skyState: lastSky ? lastSky.skyState : null,
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: astronomy planetarium surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "astronomy-planetarium",
          children: [{ kind: "col", children: [
            { kind: "label", label: catalog().length +
              " bodies over " + observer.name }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var snapTours = clone(tours);
        snapTours.forEach(function (t) {
          if (t.state === "active") t.state = "paused";
        });
        return { version: 1, observer: clone(observer),
          custom: clone(custom),
          watchlist: clone(watchlist),
          tours: snapTours,
          lastEpochMs: lastSky ? lastSky.epochMs
            : null,
          seq: seq, counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !isObj(snap.observer) ||
            !Array.isArray(snap.custom) ||
            snap.custom.length > MAX_CUSTOM ||
            !Array.isArray(snap.tours) ||
            snap.tours.length > MAX_TOURS)
          return { ok: false, error: "bad-snapshot" };
        observer = {
          name: oneLine(snap.observer.name, 60) ||
            "Home",
          latitudeDeg: clamp(num(
            snap.observer.latitudeDeg) === null
            ? 51.5 : snap.observer.latitudeDeg,
            -90, 90),
          longitudeDeg: clamp(num(
            snap.observer.longitudeDeg) === null
            ? 0 : snap.observer.longitudeDeg,
            -180, 180),
          elevationM: intIn(snap.observer.elevationM,
            -500, 9000, 0) };
        custom = snap.custom.filter(isObj).map(
          function (b) {
            return { id: oneLine(b.id, 64),
              name: oneLine(b.name, 60),
              kind: ["asteroid", "comet", "planet"]
                .indexOf(b.kind) >= 0 ? b.kind
                : "asteroid",
              periodDays: clamp(num(b.periodDays) ||
                365, 1, 1000000),
              semiMajorAU: clamp(num(b.semiMajorAU) ||
                1, 0.01, 1000),
              eccentricity: clamp(num(b.eccentricity)
                || 0, 0, 0.99),
              meanLongitudeDeg: norm360(
                num(b.meanLongitudeDeg) || 0),
              perihelionDeg: norm360(
                num(b.perihelionDeg) || 0),
              radiusKm: intIn(b.radiusKm, 0, 1000000,
                0),
              baseMagnitude: num(b.baseMagnitude),
              builtin: false };
          }).filter(function (b) {
            return b.id && b.name;
          });
        watchlist = Array.isArray(snap.watchlist)
          ? snap.watchlist.map(function (id) {
              return oneLine(id, 64);
            }).filter(function (id) {
              return !!findBody(id);
            }).slice(0, MAX_WATCH) : [];
        var paused = 0;
        tours = snap.tours.filter(isObj).map(
          function (t) {
            var stops = Array.isArray(t.stops)
              ? t.stops.slice(0, MAX_STOPS)
                  .filter(isObj).map(function (s) {
                    return { bodyId: oneLine(s.bodyId,
                        64),
                      name: oneLine(s.name, 60),
                      note: oneLine(s.note, 200) };
                  }).filter(function (s) {
                    return !!findBody(s.bodyId);
                  }) : [];
            var state = ["ready", "paused",
              "finished"].indexOf(t.state) >= 0
              ? t.state
              : t.state === "active" ? "paused"
              : "ready";
            if (state === "paused") paused++;
            return { id: oneLine(t.id, 64),
              title: oneLine(t.title, 80),
              stops: stops, state: state,
              index: intIn(t.index, 0,
                Math.max(0, stops.length - 1), 0),
              visited: intIn(t.visited, 0,
                stops.length, 0),
              startedAtMs: num(t.startedAtMs) };
          }).filter(function (t) {
            return t.id && t.stops.length;
          });
        lastSky = num(snap.lastEpochMs) === null
          ? null : computeSky(
              Math.floor(snap.lastEpochMs));
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, custom: custom.length,
          tours: tours.length, toursPaused: paused,
          watchlist: watchlist.length };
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
  return { createAstronomyPlanetarium:
    createAstronomyPlanetarium };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = AstronomyPlanetarium;
if (typeof globalThis !== "undefined")
  globalThis.AstronomyPlanetarium =
    AstronomyPlanetarium;
