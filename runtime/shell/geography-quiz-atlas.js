// Geography/quiz atlas model (tok-ui
// 0.99.96): pure JS, ES5, require()s nothing.
// A deterministic static atlas + quiz: no
// renderer, no map tiles, no geocoding and no
// live-data claim -- capitals, coordinates,
// population and area are a rounded snapshot
// for learning, labelled as such. The host
// paints map/list descriptors; the model owns
// the place catalog, search/filter, haversine
// distance/bearing/nearest, collections
// (visited/wishlist/favourites with notes),
// routes with leg distances, seeded quiz
// sessions (capital, country, region, nearest
// place) on the caller clock, per-place
// mastery and export. Same seed + answers =
// same quiz, always. A live quiz snapshots
// paused. Caps are reported; secrets refused.
var GeographyQuizAtlas = (function () {
  var MAX_CUSTOM = 128, MAX_NOTES = 256;
  var MAX_ROUTE = 64, MAX_QUESTIONS = 100;
  var EARTH_KM = 6371;
  // name,capital,region,lat,lon,popMillions,
  // areaThousandKm2,currency
  var DATA = [
    "United Kingdom,London,Europe,51.5,-0.13,67,244,GBP",
    "Ireland,Dublin,Europe,53.35,-6.26,5,70,EUR",
    "France,Paris,Europe,48.85,2.35,68,551,EUR",
    "Spain,Madrid,Europe,40.42,-3.70,48,506,EUR",
    "Portugal,Lisbon,Europe,38.72,-9.14,10,92,EUR",
    "Italy,Rome,Europe,41.90,12.50,59,301,EUR",
    "Germany,Berlin,Europe,52.52,13.40,84,358,EUR",
    "Netherlands,Amsterdam,Europe,52.37,4.90,18,42,EUR",
    "Belgium,Brussels,Europe,50.85,4.35,12,31,EUR",
    "Switzerland,Bern,Europe,46.95,7.45,9,41,CHF",
    "Austria,Vienna,Europe,48.21,16.37,9,84,EUR",
    "Poland,Warsaw,Europe,52.23,21.01,37,313,PLN",
    "Czechia,Prague,Europe,50.08,14.42,11,79,CZK",
    "Denmark,Copenhagen,Europe,55.68,12.57,6,43,DKK",
    "Norway,Oslo,Europe,59.91,10.75,5,385,NOK",
    "Sweden,Stockholm,Europe,59.33,18.07,10,450,SEK",
    "Finland,Helsinki,Europe,60.17,24.94,6,338,EUR",
    "Iceland,Reykjavik,Europe,64.15,-21.94,0.4,103,ISK",
    "Greece,Athens,Europe,37.98,23.73,10,132,EUR",
    "Ukraine,Kyiv,Europe,50.45,30.52,38,604,UAH",
    "Turkey,Ankara,Asia,39.93,32.86,85,785,TRY",
    "Russia,Moscow,Europe,55.76,37.62,144,17098,RUB",
    "Egypt,Cairo,Africa,30.04,31.24,111,1002,EGP",
    "Nigeria,Abuja,Africa,9.06,7.49,223,924,NGN",
    "Kenya,Nairobi,Africa,-1.29,36.82,55,580,KES",
    "Ethiopia,Addis Ababa,Africa,9.03,38.74,127,1104,ETB",
    "South Africa,Pretoria,Africa,-25.75,28.19,60,1221,ZAR",
    "Morocco,Rabat,Africa,34.02,-6.84,38,447,MAD",
    "Ghana,Accra,Africa,5.60,-0.19,34,239,GHS",
    "Saudi Arabia,Riyadh,Asia,24.71,46.68,37,2150,SAR",
    "Iran,Tehran,Asia,35.69,51.39,89,1648,IRR",
    "Iraq,Baghdad,Asia,33.31,44.36,46,438,IQD",
    "Pakistan,Islamabad,Asia,33.73,73.09,240,882,PKR",
    "India,New Delhi,Asia,28.61,77.21,1430,3287,INR",
    "Bangladesh,Dhaka,Asia,23.81,90.41,173,148,BDT",
    "China,Beijing,Asia,39.90,116.40,1412,9597,CNY",
    "Japan,Tokyo,Asia,35.68,139.69,124,378,JPY",
    "South Korea,Seoul,Asia,37.57,126.98,52,100,KRW",
    "Thailand,Bangkok,Asia,13.76,100.50,72,513,THB",
    "Vietnam,Hanoi,Asia,21.03,105.85,99,331,VND",
    "Indonesia,Jakarta,Asia,-6.21,106.85,278,1905,IDR",
    "Philippines,Manila,Asia,14.60,120.98,117,300,PHP",
    "Malaysia,Kuala Lumpur,Asia,3.14,101.69,34,330,MYR",
    "Australia,Canberra,Oceania,-35.28,149.13,26,7692,AUD",
    "New Zealand,Wellington,Oceania,-41.29,174.78,5,270,NZD",
    "Canada,Ottawa,North America,45.42,-75.70,40,9985,CAD",
    "United States,Washington,North America,38.91,-77.04,335,9834,USD",
    "Mexico,Mexico City,North America,19.43,-99.13,129,1964,MXN",
    "Brazil,Brasilia,South America,-15.79,-47.88,216,8516,BRL",
    "Argentina,Buenos Aires,South America,-34.60,-58.38,46,2780,ARS",
    "Chile,Santiago,South America,-33.45,-70.67,20,756,CLP",
    "Peru,Lima,South America,-12.05,-77.04,34,1285,PEN",
    "Colombia,Bogota,South America,4.71,-74.07,52,1142,COP",
    "Venezuela,Caracas,South America,10.48,-66.90,28,916,VES",
    "Cuba,Havana,North America,23.11,-82.37,11,110,CUP",
    "Jamaica,Kingston,North America,17.97,-76.79,3,11,JMD"
  ];
  var MODES = ["capital", "country", "region",
    "nearest"];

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
  // slug: builds a slug id from display text.
  function slug(v) {
    return oneLine(v, 64).toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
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
  var PLACES = DATA.map(function (row) {
    var p = row.split(",");
    return { id: slug(p[0]), name: p[0],
      capital: p[1], region: p[2],
      latitudeDeg: parseFloat(p[3]),
      longitudeDeg: parseFloat(p[4]),
      populationMillions: parseFloat(p[5]),
      areaThousandKm2: parseFloat(p[6]),
      currency: p[7], builtin: true,
      snapshotData: true };
  });

  // createGeographyQuizAtlas: creates the geography quiz atlas model
  // with validated state and intents.
  function createGeographyQuizAtlas(opts) {
    opts = isObj(opts) ? opts : {};
    var custom = [], marks = {}, route = [];
    var mastery = {}, history = [];
    var quiz = null, seq = 0;
    var rngState = intIn(opts.seed, 1, 2147483646,
      4242);
    var stats = { placeOps: 0, atlasOps: 0,
      quizOps: 0, progressOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "geo-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // rand: returns the rand.
    function rand() {
      rngState = (rngState * 48271) % 2147483647;
      return rngState / 2147483647;
    }
    // catalog: returns the catalog.
    function catalog() {
      return PLACES.concat(custom);
    }
    // findPlace: finds the place.
    function findPlace(key) {
      var text = oneLine(key, 64).toLowerCase();
      var found = null;
      catalog().forEach(function (p) {
        if (p.id === text ||
            p.name.toLowerCase() === text ||
            p.capital.toLowerCase() === text)
          found = p;
      });
      return found;
    }
    // placeView: places the view.
    function placeView(p) {
      var view = clone(p);
      var mark = marks[p.id] || {};
      view.visited = !!mark.visited;
      view.wishlist = !!mark.wishlist;
      view.favorite = !!mark.favorite;
      view.note = mark.note || "";
      var m = mastery[p.id];
      view.mastery = m ? { attempts: m.attempts,
        correct: m.correct,
        accuracyPermille: m.attempts
          ? Math.round(1000 * m.correct /
              m.attempts) : null,
        streak: m.streak } : null;
      // Rough solar-time offset from longitude;
      // real zones are political, stated here.
      view.solarOffsetHours = round(
        p.longitudeDeg / 15, 2);
      view.densityPerKm2 = p.areaThousandKm2 > 0
        ? round(p.populationMillions * 1000 /
            p.areaThousandKm2, 1) : null;
      return view;
    }
    // distanceKm: returns the distance km.
    function distanceKm(a, b) {
      var lat1 = a.latitudeDeg * Math.PI / 180;
      var lat2 = b.latitudeDeg * Math.PI / 180;
      var dLat = lat2 - lat1;
      // dLon: returns the d lon.
      var dLon = (b.longitudeDeg -
        a.longitudeDeg) * Math.PI / 180;
      var h = Math.sin(dLat / 2) *
          Math.sin(dLat / 2) + Math.cos(lat1) *
          Math.cos(lat2) * Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      return 2 * EARTH_KM *
        Math.asin(Math.min(1, Math.sqrt(h)));
    }
    // bearingDeg: returns the bearing deg.
    function bearingDeg(a, b) {
      var lat1 = a.latitudeDeg * Math.PI / 180;
      var lat2 = b.latitudeDeg * Math.PI / 180;
      // dLon: returns the d lon.
      var dLon = (b.longitudeDeg -
        a.longitudeDeg) * Math.PI / 180;
      var y = Math.sin(dLon) * Math.cos(lat2);
      var x = Math.cos(lat1) * Math.sin(lat2) -
        Math.sin(lat1) * Math.cos(lat2) *
        Math.cos(dLon);
      return ((Math.atan2(y, x) * 180 / Math.PI) %
        360 + 360) % 360;
    }
    // compass: returns the compass.
    function compass(deg) {
      var points = ["N", "NE", "E", "SE", "S",
        "SW", "W", "NW"];
      return points[Math.round(deg / 45) % 8];
    }
    // regions: returns the regions.
    function regions() {
      var seen = {}, list = [];
      catalog().forEach(function (p) {
        if (!seen[p.region]) {
          seen[p.region] = true;
          list.push(p.region);
        }
      });
      return list.sort();
    }

    // placeOp: places the op.
    function placeOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var place = null, shown = catalog();
      var extra = {};
      if (action === "search" || action === "filter") {
        var query = oneLine(raw.query, 64)
          .toLowerCase();
        shown = shown.filter(function (p) {
          return (!query ||
              p.name.toLowerCase().indexOf(query) >= 0 ||
              p.capital.toLowerCase()
                .indexOf(query) >= 0) &&
            (!raw.region || p.region === raw.region) &&
            (!raw.currency ||
              p.currency === raw.currency);
        });
        if (raw.sort === "population")
          shown.sort(function (a, b) {
            return b.populationMillions -
              a.populationMillions;
          });
        else if (raw.sort === "area")
          shown.sort(function (a, b) {
            return b.areaThousandKm2 -
              a.areaThousandKm2;
          });
        else if (raw.sort === "name")
          shown.sort(function (a, b) {
            return a.name < b.name ? -1 : 1;
          });
      } else if (action === "view") {
        place = findPlace(raw.placeId);
        if (!place)
          return invalid("unknown-place", raw.placeId,
            raw.nowMs);
        shown = [place];
      } else if (action === "distance") {
        var from = findPlace(raw.fromId);
        var to = findPlace(raw.toId);
        if (!from || !to)
          return invalid("unknown-place", null,
            raw.nowMs);
        place = from;
        shown = [from, to];
        var km = distanceKm(from, to);
        var bearing = bearingDeg(from, to);
        extra = { from: from.id, to: to.id,
          distanceKm: round(km, 1),
          bearingDeg: round(bearing, 1),
          compass: compass(bearing),
          flightHoursEstimate: round(km / 800, 2) };
      } else if (action === "nearest") {
        place = findPlace(raw.placeId);
        if (!place)
          return invalid("unknown-place", raw.placeId,
            raw.nowMs);
        var limit = intIn(raw.limit, 1, 20, 5);
        extra.nearest = catalog().filter(
          function (p) { return p.id !== place.id; })
          .map(function (p) {
            return { id: p.id, name: p.name,
              capital: p.capital,
              distanceKm: round(distanceKm(place, p),
                1) };
          }).sort(function (a, b) {
            return a.distanceKm - b.distanceKm;
          }).slice(0, limit);
        shown = [place];
      } else if (action === "add-custom") {
        if (custom.length >= MAX_CUSTOM)
          return invalid("too-many-places", null,
            raw.nowMs);
        var name = oneLine(raw.name, 60);
        if (!name || findPlace(name))
          return invalid("bad-name", raw.name,
            raw.nowMs);
        if (num(raw.latitudeDeg) === null ||
            raw.latitudeDeg < -90 ||
            raw.latitudeDeg > 90 ||
            num(raw.longitudeDeg) === null ||
            raw.longitudeDeg < -180 ||
            raw.longitudeDeg > 180)
          return invalid("bad-coordinates", null,
            raw.nowMs);
        seq++;
        place = { id: "custom-" + seq, name: name,
          capital: oneLine(raw.capital, 60) || name,
          region: oneLine(raw.region, 40) ||
            "Custom",
          latitudeDeg: raw.latitudeDeg,
          longitudeDeg: raw.longitudeDeg,
          populationMillions: clamp(
            num(raw.populationMillions) || 0, 0,
            10000),
          areaThousandKm2: clamp(
            num(raw.areaThousandKm2) || 0, 0,
            100000),
          currency: oneLine(raw.currency, 8)
            .toUpperCase(),
          builtin: false, snapshotData: false };
        custom.push(place);
        shown = catalog();
      } else if (action === "remove-custom") {
        place = findPlace(raw.placeId);
        if (!place || place.builtin)
          return invalid("unknown-place", raw.placeId,
            raw.nowMs);
        custom = custom.filter(function (p) {
          return p.id !== place.id;
        });
        delete marks[place.id];
        delete mastery[place.id];
        route = route.filter(function (id) {
          return id !== place.id;
        });
        shown = catalog();
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.placeOps++;
      var result = { ok: true, action: action,
        place: place ? placeView(place) : null,
        places: shown.map(placeView),
        regions: regions(),
        intents: [{ type: "geo-place",
          action: action,
          placeId: place ? place.id : null,
          shown: shown.length,
          atMs: num(raw.nowMs) }] };
      Object.keys(extra).forEach(function (k) {
        result[k] = extra[k];
      });
      return result;
    }
    // routeView: routes the view.
    function routeView() {
      var legs = [], total = 0;
      for (var i = 1; i < route.length; i++) {
        var a = findPlace(route[i - 1]);
        var b = findPlace(route[i]);
        if (!a || !b) continue;
        var km = distanceKm(a, b);
        total += km;
        legs.push({ from: a.id, to: b.id,
          distanceKm: round(km, 1),
          bearingDeg: round(bearingDeg(a, b), 1),
          compass: compass(bearingDeg(a, b)) });
      }
      return { stops: route.slice(0), legs: legs,
        totalKm: round(total, 1) };
    }
    // atlasOp: returns the atlas op.
    function atlasOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var place = null;
      if (["mark", "unmark", "note"].indexOf(action)
          >= 0) {
        place = findPlace(raw.placeId);
        if (!place)
          return invalid("unknown-place", raw.placeId,
            raw.nowMs);
        if (!marks[place.id])
          marks[place.id] = { visited: false,
            wishlist: false, favorite: false,
            note: "" };
        if (action === "note") {
          if (Object.keys(marks).length > MAX_NOTES)
            return invalid("too-many-notes", null,
              raw.nowMs);
          marks[place.id].note = oneLine(raw.note, 500);
        } else {
          var field = ["visited", "wishlist",
            "favorite"].indexOf(raw.field) >= 0
            ? raw.field : "favorite";
          marks[place.id][field] = action === "mark";
        }
      } else if (action === "route-add" ||
          action === "route-remove" ||
          action === "route-clear") {
        if (action === "route-clear") route = [];
        else {
          place = findPlace(raw.placeId);
          if (!place)
            return invalid("unknown-place",
              raw.placeId, raw.nowMs);
          if (action === "route-add") {
            if (route.length >= MAX_ROUTE)
              return invalid("route-full", null,
                raw.nowMs);
            if (route[route.length - 1] !== place.id)
              route.push(place.id);
          } else {
            route = route.filter(function (id) {
              return id !== place.id;
            });
          }
        }
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var counts = { visited: 0, wishlist: 0,
        favorite: 0 };
      Object.keys(marks).forEach(function (id) {
        ["visited", "wishlist", "favorite"].forEach(
          function (field) {
            if (marks[id][field]) counts[field]++;
          });
      });
      stats.atlasOps++;
      return { ok: true, action: action,
        place: place ? placeView(place) : null,
        counts: counts, route: routeView(),
        collection: catalog().filter(function (p) {
          var m = marks[p.id];
          return m && (m.visited || m.wishlist ||
            m.favorite || m.note);
        }).map(placeView),
        intents: [{ type: "geo-atlas",
          action: action,
          placeId: place ? place.id : null,
          visited: counts.visited,
          routeStops: route.length,
          atMs: num(raw.nowMs) }] };
    }
    // shuffled: returns the shuffled.
    function shuffled(list) {
      var copy = list.slice(0);
      for (var i = copy.length - 1; i > 0; i--) {
        var j = Math.floor(rand() * (i + 1));
        var tmp = copy[i]; copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy;
    }
    // makeQuestion: builds the question.
    function makeQuestion(mode, pool) {
      var answer = pool[Math.floor(rand() *
        pool.length)];
      var choices, prompt;
      if (mode === "region") {
        var allRegions = regions();
        var wrongRegions = shuffled(allRegions.filter(
          function (r) { return r !== answer.region; }))
          .slice(0, 3);
        choices = shuffled([answer.region].concat(
          wrongRegions));
        prompt = "Which region is " + answer.name +
          " in?";
        return { mode: mode, placeId: answer.id,
          prompt: prompt, choices: choices,
          answerIndex: choices.indexOf(answer.region),
          answer: answer.region };
      }
      var others = shuffled(pool.filter(function (p) {
        return p.id !== answer.id;
      }));
      if (mode === "nearest") {
        // Answer is the closest of the choices to
        // a named anchor; choices are real places.
        var anchor = others[0];
        var candidates = others.slice(1, 5);
        var sorted = candidates.slice(0).sort(
          function (a, b) {
            return distanceKm(anchor, a) -
              distanceKm(anchor, b);
          });
        var nearest = sorted[0];
        choices = shuffled(candidates.map(
          function (p) { return p.name; }));
        return { mode: mode, placeId: nearest.id,
          prompt: "Which is nearest to " +
            anchor.name + "?",
          choices: choices,
          answerIndex: choices.indexOf(nearest.name),
          answer: nearest.name };
      }
      var wrong = others.slice(0, 3);
      if (mode === "capital") {
        choices = shuffled([answer.capital].concat(
          wrong.map(function (p) { return p.capital; })));
        prompt = "What is the capital of " +
          answer.name + "?";
        return { mode: mode, placeId: answer.id,
          prompt: prompt, choices: choices,
          answerIndex: choices.indexOf(answer.capital),
          answer: answer.capital };
      }
      choices = shuffled([answer.name].concat(
        wrong.map(function (p) { return p.name; })));
      prompt = answer.capital +
        " is the capital of which country?";
      return { mode: mode, placeId: answer.id,
        prompt: prompt, choices: choices,
        answerIndex: choices.indexOf(answer.name),
        answer: answer.name };
    }
    // quizView: returns the quiz view.
    function quizView() {
      if (!quiz) return null;
      var current = quiz.state === "active" &&
          quiz.questions[quiz.index]
        ? quiz.questions[quiz.index] : null;
      return { state: quiz.state, mode: quiz.mode,
        region: quiz.region, index: quiz.index,
        total: quiz.questions.length,
        answered: quiz.answered, correct: quiz.correct,
        streak: quiz.streak, bestStreak: quiz.bestStreak,
        scorePermille: quiz.answered
          ? Math.round(1000 * quiz.correct /
              quiz.answered) : null,
        startedAtMs: quiz.startedAtMs,
        elapsedMs: quiz.elapsedMs,
        current: current ? { mode: current.mode,
          prompt: current.prompt,
          choices: clone(current.choices) } : null };
    }
    // quizOp: returns the quiz op.
    function quizOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var feedback = null;
      if (action === "start") {
        var mode = MODES.indexOf(raw.mode) >= 0
          ? raw.mode : "capital";
        var pool = catalog().filter(function (p) {
          return !raw.region || p.region === raw.region;
        });
        if (pool.length < 5)
          return invalid("pool-too-small", raw.region,
            raw.nowMs);
        if (num(raw.seed) !== null) {
          var seed = intIn(raw.seed, 0, 2147483646, -1);
          if (seed < 1)
            return invalid("bad-seed", null, raw.nowMs);
          rngState = seed;
        }
        var count = intIn(raw.count, 1, MAX_QUESTIONS,
          10);
        var questions = [];
        var used = {};
        for (var i = 0; i < count; i++) {
          var q = makeQuestion(mode, pool);
          // Prefer fresh places; a repeat after a
          // few tries is accepted, never a hang.
          var tries = 0;
          while (used[q.placeId] && tries < 4) {
            q = makeQuestion(mode, pool);
            tries++;
          }
          used[q.placeId] = true;
          questions.push(q);
        }
        quiz = { state: "active", mode: mode,
          region: oneLine(raw.region, 40) || null,
          questions: questions, index: 0,
          answered: 0, correct: 0, streak: 0,
          bestStreak: 0,
          startedAtMs: num(raw.nowMs),
          lastTickMs: num(raw.nowMs), elapsedMs: 0 };
      } else if (action === "answer") {
        if (!quiz || quiz.state !== "active")
          return invalid("quiz-not-active", null,
            raw.nowMs);
        var current = quiz.questions[quiz.index];
        var choice = intIn(raw.choiceIndex, -1, 99, -1);
        if (typeof raw.choice === "string")
          choice = current.choices.indexOf(raw.choice);
        if (choice < 0 ||
            choice >= current.choices.length)
          return invalid("bad-choice", null, raw.nowMs);
        var right = choice === current.answerIndex;
        quiz.answered++;
        if (right) {
          quiz.correct++;
          quiz.streak++;
          quiz.bestStreak = Math.max(quiz.bestStreak,
            quiz.streak);
        } else quiz.streak = 0;
        if (!mastery[current.placeId])
          mastery[current.placeId] = { attempts: 0,
            correct: 0, streak: 0, lastAtMs: null };
        var m = mastery[current.placeId];
        m.attempts++;
        if (right) { m.correct++; m.streak++; }
        else m.streak = 0;
        m.lastAtMs = num(raw.nowMs);
        feedback = { correct: right,
          answer: current.answer,
          placeId: current.placeId,
          prompt: current.prompt };
        quiz.index++;
        if (quiz.index >= quiz.questions.length) {
          quiz.state = "finished";
          history.push({ mode: quiz.mode,
            region: quiz.region,
            total: quiz.questions.length,
            correct: quiz.correct,
            finishedAtMs: num(raw.nowMs) });
          if (history.length > 100)
            history = history.slice(-100);
        }
      } else if (action === "pause" ||
          action === "resume" || action === "tick") {
        if (!quiz)
          return invalid("no-quiz", null, raw.nowMs);
        if (num(raw.nowMs) !== null &&
            quiz.state === "active" &&
            quiz.lastTickMs !== null)
          quiz.elapsedMs += Math.max(0,
            raw.nowMs - quiz.lastTickMs);
        quiz.lastTickMs = num(raw.nowMs);
        if (action === "pause" &&
            quiz.state === "active")
          quiz.state = "paused";
        if (action === "resume" &&
            quiz.state === "paused")
          quiz.state = "active";
      } else if (action === "abandon") {
        quiz = null;
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.quizOps++;
      var view = quizView();
      return { ok: true, action: action, quiz: view,
        feedback: feedback,
        intents: [{ type: "geo-quiz",
          action: action,
          state: view ? view.state : "none",
          mode: view ? view.mode : null,
          answered: view ? view.answered : 0,
          correct: view ? view.correct : 0,
          atMs: num(raw.nowMs) }] };
    }
    // progressOp: returns the progress op.
    function progressOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "reset-mastery") {
        mastery = {}; history = [];
      } else if (action !== "view" &&
          action !== "weakest") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var attempts = 0, correct = 0;
      var rows = Object.keys(mastery).map(
        function (id) {
          var place = findPlace(id);
          var m = mastery[id];
          attempts += m.attempts;
          correct += m.correct;
          return { placeId: id,
            name: place ? place.name : id,
            region: place ? place.region : null,
            attempts: m.attempts, correct: m.correct,
            accuracyPermille: m.attempts
              ? Math.round(1000 * m.correct /
                  m.attempts) : null,
            streak: m.streak };
        }).sort(function (a, b) {
          return (a.accuracyPermille || 0) -
            (b.accuracyPermille || 0);
        });
      var byRegion = {};
      rows.forEach(function (row) {
        if (!row.region) return;
        if (!byRegion[row.region])
          byRegion[row.region] = { attempts: 0,
            correct: 0 };
        byRegion[row.region].attempts += row.attempts;
        byRegion[row.region].correct += row.correct;
      });
      stats.progressOps++;
      return { ok: true, action: action,
        attempts: attempts, correct: correct,
        accuracyPermille: attempts
          ? Math.round(1000 * correct / attempts)
          : null,
        placesSeen: rows.length,
        weakest: rows.slice(0, intIn(raw.limit, 1, 50,
          10)),
        byRegion: byRegion,
        history: clone(history),
        intents: [{ type: "geo-progress",
          action: action, attempts: attempts,
          correct: correct, placesSeen: rows.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportGeo: exports the geo.
    function exportGeo(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        var progress = progressOp({ action: "view" });
        text = catalog().length + " places in " +
          regions().length + " regions, route " +
          routeView().totalKm + " km, quiz accuracy " +
          (progress.accuracyPermille === null
            ? "n/a" : progress.accuracyPermille +
              "/1000") + " (snapshot data)\n";
      } else if (format === "csv") {
        text = "name,capital,region,latitude," +
          "longitude,population_millions," +
          "area_thousand_km2,currency\n" +
          catalog().map(function (p) {
            return [p.name, p.capital, p.region,
              p.latitudeDeg, p.longitudeDeg,
              p.populationMillions,
              p.areaThousandKm2, p.currency].join(",");
          }).join("\n") + "\n";
      } else if (format === "json") {
        text = JSON.stringify({ places:
          catalog().map(placeView), route: routeView(),
          mastery: mastery, history: history },
          null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "geo-export",
          format: format, places: catalog().length,
          routeStops: route.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    return {
      placeOp: placeOp, atlasOp: atlasOp,
      quizOp: quizOp, progressOp: progressOp,
      exportGeo: exportGeo,
      // view: builds the read-only view of the current state.
      // UI: geography quiz atlas surface descriptor/view.
      view: function () {
        return { places: catalog().length,
          custom: custom.length, regions: regions(),
          route: routeView(), quiz: quizView(),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: geography quiz atlas surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "geography-quiz-atlas",
          children: [{ kind: "col", children: [
            { kind: "label", label: catalog().length +
              " places, " + regions().length +
              " regions" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var snapQuiz = quiz ? clone(quiz) : null;
        if (snapQuiz && snapQuiz.state === "active")
          snapQuiz.state = "paused";
        if (snapQuiz) snapQuiz.lastTickMs = null;
        return { version: 1, custom: clone(custom),
          marks: clone(marks), route: clone(route),
          mastery: clone(mastery),
          history: clone(history), quiz: snapQuiz,
          rngState: rngState, seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !Array.isArray(snap.custom) ||
            snap.custom.length > MAX_CUSTOM ||
            !Array.isArray(snap.route) ||
            snap.route.length > MAX_ROUTE)
          return { ok: false, error: "bad-snapshot" };
        custom = snap.custom.filter(isObj).map(
          function (p) {
            return { id: oneLine(p.id, 64),
              name: oneLine(p.name, 60),
              capital: oneLine(p.capital, 60),
              region: oneLine(p.region, 40) ||
                "Custom",
              latitudeDeg: clamp(num(p.latitudeDeg) ||
                0, -90, 90),
              longitudeDeg: clamp(num(p.longitudeDeg) ||
                0, -180, 180),
              populationMillions: clamp(
                num(p.populationMillions) || 0, 0,
                10000),
              areaThousandKm2: clamp(
                num(p.areaThousandKm2) || 0, 0, 100000),
              currency: oneLine(p.currency, 8)
                .toUpperCase(),
              builtin: false, snapshotData: false };
          }).filter(function (p) {
            return p.id && p.name;
          });
        marks = {};
        if (isObj(snap.marks))
          Object.keys(snap.marks).slice(0, MAX_NOTES)
            .forEach(function (id) {
              if (!findPlace(id) ||
                  !isObj(snap.marks[id])) return;
              marks[id] = {
                visited: !!snap.marks[id].visited,
                wishlist: !!snap.marks[id].wishlist,
                favorite: !!snap.marks[id].favorite,
                note: oneLine(snap.marks[id].note,
                  500) };
            });
        route = snap.route.map(function (id) {
          return oneLine(id, 64);
        }).filter(function (id) {
          return !!findPlace(id);
        });
        mastery = {};
        if (isObj(snap.mastery))
          Object.keys(snap.mastery).forEach(
            function (id) {
              if (!findPlace(id) ||
                  !isObj(snap.mastery[id])) return;
              mastery[id] = {
                attempts: intIn(
                  snap.mastery[id].attempts, 0,
                  100000, 0),
                correct: intIn(snap.mastery[id].correct,
                  0, 100000, 0),
                streak: intIn(snap.mastery[id].streak,
                  0, 100000, 0),
                lastAtMs: num(snap.mastery[id].lastAtMs) };
            });
        history = Array.isArray(snap.history)
          ? clone(snap.history.slice(-100)) : [];
        quiz = null;
        var quizPaused = false;
        if (isObj(snap.quiz) &&
            Array.isArray(snap.quiz.questions) &&
            snap.quiz.questions.length &&
            snap.quiz.questions.length <=
              MAX_QUESTIONS) {
          quiz = clone(snap.quiz);
          quiz.state = quiz.state === "finished"
            ? "finished" : "paused";
          quizPaused = quiz.state === "paused";
          quiz.index = intIn(quiz.index, 0,
            quiz.questions.length, 0);
          quiz.lastTickMs = null;
        }
        rngState = intIn(snap.rngState, 1,
          2147483646, 4242);
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, custom: custom.length,
          routeStops: route.length,
          quizPaused: quizPaused,
          placesSeen: Object.keys(mastery).length };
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
  return { createGeographyQuizAtlas:
    createGeographyQuizAtlas };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GeographyQuizAtlas;
if (typeof globalThis !== "undefined")
  globalThis.GeographyQuizAtlas = GeographyQuizAtlas;
