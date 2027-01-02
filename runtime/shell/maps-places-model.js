// Maps/places model (rustos UI R25): pure JS, ES5.
// Saved places, collections, viewport, ranked search,
// nearby (haversine), recents and a route-request /
// host-result seam. No tile, geocoding, routing or GPS
// claim: the host renders tiles, resolves searches and
// routes, and reports location; this model only holds
// state and emits {type:"maps-*"} intents. Precise
// current location never enters a snapshot. Caller
// time, validation never throws, caps explicit.
var MapsPlacesModel = (function () {
  var MAX_PLACES = 1000, MAX_COLLECTIONS = 64;
  var MAX_RECENTS = 25, MAX_WAYPOINTS = 8;
  var MAX_STEPS = 200, MAX_TAGS = 16;
  var MAX_ID = 64, MAX_NAME = 120, MAX_TEXT = 300;
  var CATS = ["food", "shop", "park", "school",
    "health", "transit", "lodging", "work", "home",
    "sight", "other"];
  var MODES = ["walk", "bike", "drive", "transit"];
  var EARTH_M = 6371000;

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
  // round: rounds a number to the model precision.
  function round(v, places) {
    var f = Math.pow(10, places || 0);
    return Math.round(v * f) / f;
  }
  // validLatLon: reports whether it is valid the lat lon.
  function validLatLon(lat, lon) {
    return num(lat) !== null && num(lon) !== null &&
      lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  }
  // Longitude wrap to [-180,180); latitude clamps.
  function wrapLon(lon) {
    return ((lon + 540) % 360) - 180;
  }
  // distanceM: returns the distance m.
  function distanceM(aLat, aLon, bLat, bLon) {
    var p = Math.PI / 180;
    // dLat: returns the d lat.
    var dLat = (bLat - aLat) * p;
    // dLon: returns the d lon.
    var dLon = (bLon - aLon) * p;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aLat * p) * Math.cos(bLat * p) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * EARTH_M * Math.asin(Math.min(1,
      Math.sqrt(s)));
  }
  // bearingDeg: returns the bearing deg.
  function bearingDeg(aLat, aLon, bLat, bLon) {
    var p = Math.PI / 180;
    var y = Math.sin((bLon - aLon) * p) *
      Math.cos(bLat * p);
    var x = Math.cos(aLat * p) * Math.sin(bLat * p) -
      Math.sin(aLat * p) * Math.cos(bLat * p) *
      Math.cos((bLon - aLon) * p);
    return round((Math.atan2(y, x) / p + 360) % 360, 1);
  }
  // compass: returns the compass.
  function compass(deg) {
    var names = ["N", "NE", "E", "SE", "S", "SW", "W",
      "NW"];
    return names[Math.round(((deg % 360) + 360) % 360 /
      45) % 8];
  }
  // formatDistance: formats the distance.
  function formatDistance(m, imperial) {
    if (num(m) === null || m < 0) return "";
    if (imperial) {
      var ft = m * 3.28084;
      if (ft < 1000) return Math.round(ft) + " ft";
      return round(m / 1609.344, m < 16093 ? 1 : 0) +
        " mi";
    }
    if (m < 1000) return Math.round(m) + " m";
    return round(m / 1000, m < 10000 ? 1 : 0) + " km";
  }

  // createMapsPlaces: creates the maps places model with validated state
  // and intents.
  function createMapsPlaces(opts) {
    opts = opts || {};
    var imperial = opts.units === "imperial";
    var places = {}, placeOrder = [];
    var collections = {}, collectionOrder = [];
    var recents = [];       // place ids, newest first
    var viewport = { lat: 0, lon: 0, zoom: 12 };
    var selectedId = null;
    var location = null;    // host-reported, not saved
    var lastLocAskMs = null;
    var route = null;       // host result, not saved
    var routeReq = null;    // {from,to,waypoints,mode}
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // placeView: places the view.
    function placeView(p, from) {
      var v = { id: p.id, name: p.name, lat: p.lat,
        lon: p.lon, category: p.category,
        address: p.address, note: p.note,
        favourite: p.favourite, rating: p.rating,
        tags: p.tags.slice(0),
        collectionId: p.collectionId,
        addedMs: p.addedMs, lastVisitMs: p.lastVisitMs,
        visits: p.visits, selected: p.id === selectedId };
      if (from && validLatLon(from.lat, from.lon)) {
        v.distanceM = Math.round(distanceM(from.lat,
          from.lon, p.lat, p.lon));
        v.distance = formatDistance(v.distanceM,
          imperial);
        v.bearingDeg = bearingDeg(from.lat, from.lon,
          p.lat, p.lon);
        v.compass = compass(v.bearingDeg);
      }
      return v;
    }
    // touchRecent: returns the touch recent.
    function touchRecent(id, nowMs) {
      var at = recents.indexOf(id);
      if (at >= 0) recents.splice(at, 1);
      recents.unshift(id);
      if (recents.length > MAX_RECENTS)
        recents.length = MAX_RECENTS;
      if (places[id]) {
        places[id].visits++;
        places[id].lastVisitMs =
          Math.round(num(nowMs) || places[id].lastVisitMs);
      }
    }
    // cleanTags: returns a cleaned, capped tag list.
    function cleanTags(raw) {
      var out = [], seen = {};
      if (!(raw instanceof Array)) return out;
      for (var i = 0; i < raw.length &&
          out.length < MAX_TAGS; i++) {
        var t = clean(raw[i], 32);
        if (t && !seen[t.toLowerCase()]) {
          seen[t.toLowerCase()] = 1; out.push(t);
        }
      }
      return out;
    }
    // A point is a place id, "current", or {lat,lon,name}.
    function resolvePoint(point) {
      if (typeof point === "string") {
        if (point === "current") {
          return location ? { lat: location.lat,
            lon: location.lon, name: "Current location",
            placeId: null } : null;
        }
        var p = places[point];
        return p ? { lat: p.lat, lon: p.lon,
          name: p.name, placeId: p.id } : null;
      }
      if (point && validLatLon(point.lat, point.lon))
        return { lat: point.lat, lon: point.lon,
          name: clean(point.name, MAX_NAME) || "Point",
          placeId: null };
      return null;
    }

    var model = {
      // setUnits: sets the units.
      setUnits: function (units) {
        if (units !== "metric" && units !== "imperial")
          return { ok: false, error: "bad-units" };
        imperial = units === "imperial";
        emit("settings", null);
        return { ok: true, units: units };
      },
      // units: returns the units.
      units: function () {
        return imperial ? "imperial" : "metric";
      },
      // ---- places ----
      addPlace: function (raw, nowMs) {
        raw = raw || {};
        var name = clean(raw.name, MAX_NAME);
        if (!name) return { ok: false, error: "bad-name" };
        if (!validLatLon(raw.lat, raw.lon))
          return { ok: false, error: "bad-coords" };
        var cat = CATS.indexOf(raw.category) >= 0 ?
          raw.category : "other";
        var collId = raw.collectionId || null;
        if (collId && !collections[collId])
          return { ok: false, error: "unknown-collection" };
        var i;
        for (i = 0; i < placeOrder.length; i++) {
          var q = places[placeOrder[i]];
          if (q.name.toLowerCase() === name.toLowerCase() &&
              distanceM(q.lat, q.lon, raw.lat, raw.lon) < 25)
            return { ok: false, error: "duplicate-place",
              place: placeView(q) };
        }
        if (placeOrder.length >= MAX_PLACES)
          return { ok: false, error: "places-full" };
        var id = clean(raw.id, MAX_ID) || "place" + (++seq);
        if (places[id])
          return { ok: false, error: "duplicate-id" };
        places[id] = { id: id, name: name,
          lat: round(raw.lat, 7), lon: round(raw.lon, 7),
          category: cat,
          address: clean(raw.address, MAX_TEXT),
          note: clean(raw.note, MAX_TEXT),
          favourite: !!raw.favourite,
          rating: num(raw.rating) === null ? null :
            clamp(round(raw.rating, 1), 0, 5),
          tags: cleanTags(raw.tags),
          collectionId: collId,
          addedMs: Math.round(num(nowMs) ||
            num(raw.addedMs) || 0),
          lastVisitMs: Math.round(num(raw.lastVisitMs) || 0),
          visits: Math.max(0,
            Math.round(num(raw.visits) || 0)) };
        placeOrder.push(id); emit("place", id);
        return { ok: true, place: placeView(places[id]) };
      },
      // updatePlace: updates the place.
      updatePlace: function (id, patch) {
        var p = places[id];
        if (!p) return { ok: false, error: "unknown-id" };
        patch = patch || {};
        if (patch.name !== undefined) {
          var name = clean(patch.name, MAX_NAME);
          if (!name)
            return { ok: false, error: "bad-name" };
          p.name = name;
        }
        if (patch.lat !== undefined ||
            patch.lon !== undefined) {
          var lat = patch.lat === undefined ? p.lat :
            patch.lat;
          var lon = patch.lon === undefined ? p.lon :
            patch.lon;
          if (!validLatLon(lat, lon))
            return { ok: false, error: "bad-coords" };
          p.lat = round(lat, 7); p.lon = round(lon, 7);
        }
        if (patch.category !== undefined)
          p.category = CATS.indexOf(patch.category) >= 0 ?
            patch.category : "other";
        if (patch.address !== undefined)
          p.address = clean(patch.address, MAX_TEXT);
        if (patch.note !== undefined)
          p.note = clean(patch.note, MAX_TEXT);
        if (patch.favourite !== undefined)
          p.favourite = !!patch.favourite;
        if (patch.rating !== undefined)
          p.rating = num(patch.rating) === null ? null :
            clamp(round(patch.rating, 1), 0, 5);
        if (patch.tags !== undefined)
          p.tags = cleanTags(patch.tags);
        if (patch.collectionId !== undefined) {
          if (patch.collectionId &&
              !collections[patch.collectionId])
            return { ok: false,
              error: "unknown-collection" };
          p.collectionId = patch.collectionId || null;
        }
        emit("place", id);
        return { ok: true, place: placeView(p) };
      },
      // removePlace: removes the place.
      removePlace: function (id) {
        if (!places[id])
          return { ok: false, error: "unknown-id" };
        delete places[id];
        placeOrder.splice(placeOrder.indexOf(id), 1);
        var at = recents.indexOf(id);
        if (at >= 0) recents.splice(at, 1);
        if (selectedId === id) selectedId = null;
        emit("place", id);
        return { ok: true };
      },
      // place: places.
      place: function (id, from) {
        return places[id] ? placeView(places[id],
          from || location) : null;
      },
      // places: returns the places.
      places: function (filter) {
        filter = filter || {};
        return placeOrder.filter(function (id) {
          var p = places[id];
          if (filter.category &&
              p.category !== filter.category) return false;
          if (filter.favourite && !p.favourite)
            return false;
          if (filter.collectionId !== undefined &&
              p.collectionId !== (filter.collectionId ||
                null)) return false;
          return true;
        }).map(function (id) {
          return placeView(places[id], filter.from ||
            location); });
      },
      // Ranked: name prefix > name > tag/category >
      // address/note; favourites and visits break ties.
      searchPlaces: function (query, limit) {
        var q = clean(query, MAX_NAME);
        var n = clamp(Math.round(num(limit) || 20), 1,
          100);
        if (!q) return model.places().slice(0, n);
        q = q.toLowerCase();
        var scored = [];
        placeOrder.forEach(function (id) {
          var p = places[id], score = -1;
          var name = p.name.toLowerCase();
          if (name.indexOf(q) === 0) score = 4;
          else if (name.indexOf(q) >= 0) score = 3;
          else if (p.category.indexOf(q) >= 0 ||
              p.tags.join(" ").toLowerCase()
                .indexOf(q) >= 0) score = 2;
          else if ((p.address || "").toLowerCase()
                .indexOf(q) >= 0 ||
              (p.note || "").toLowerCase().indexOf(q) >= 0)
            score = 1;
          if (score >= 0)
            scored.push({ p: p, score: score +
              (p.favourite ? 0.5 : 0) });
        });
        scored.sort(function (a, b) {
          return b.score - a.score ||
            b.p.visits - a.p.visits ||
            (a.p.name < b.p.name ? -1 : 1); });
        return scored.slice(0, n).map(function (s) {
          return placeView(s.p, location); });
      },
      // Host search seam: model never geocodes.
      requestSearch: function (query, nowMs) {
        var q = clean(query, MAX_NAME);
        if (!q) return { ok: false, error: "empty" };
        return { ok: true, local: model.searchPlaces(q),
          intent: { type: "maps-search", query: q,
            near: { lat: viewport.lat, lon: viewport.lon,
              zoom: viewport.zoom },
            atMs: Math.round(num(nowMs) || 0) } };
      },
      // nearby: returns the nearby.
      nearby: function (from, radiusM, limit) {
        var origin = resolvePoint(from || "current") ||
          viewport;
        var r = num(radiusM) === null ? 5000 :
          clamp(radiusM, 50, 100000);
        var n = clamp(Math.round(num(limit) || 20), 1,
          100);
        return placeOrder.map(function (id) {
          return placeView(places[id], origin);
        }).filter(function (v) {
          return v.distanceM <= r;
        }).sort(function (a, b) {
          return a.distanceM - b.distanceM ||
            (a.name < b.name ? -1 : 1);
        }).slice(0, n);
      },
      // selectPlace: selects the place.
      selectPlace: function (id, nowMs) {
        if (id !== null && !places[id])
          return { ok: false, error: "unknown-id" };
        selectedId = id;
        if (id) {
          touchRecent(id, nowMs);
          viewport.lat = places[id].lat;
          viewport.lon = places[id].lon;
          if (viewport.zoom < 14) viewport.zoom = 14;
        }
        emit("selection", id);
        return { ok: true,
          place: id ? placeView(places[id], location) :
            null,
          intent: id ? { type: "maps-open-place",
            placeId: id, lat: places[id].lat,
            lon: places[id].lon } : null };
      },
      // recents: returns the recents.
      recents: function () {
        return recents.filter(function (id) {
          return !!places[id];
        }).map(function (id) {
          return placeView(places[id], location); });
      },
      // favourites: returns the favourites.
      favourites: function () {
        return model.places({ favourite: true });
      },
      // ---- collections ----
      addCollection: function (id, title) {
        var cid = clean(id, MAX_ID);
        var t = clean(title, MAX_NAME);
        if (!cid) return { ok: false, error: "bad-id" };
        if (!t) return { ok: false, error: "bad-title" };
        if (collections[cid])
          return { ok: false, error: "duplicate-id" };
        if (collectionOrder.length >= MAX_COLLECTIONS)
          return { ok: false, error: "collections-full" };
        collections[cid] = { id: cid, title: t };
        collectionOrder.push(cid); emit("collection", cid);
        return { ok: true,
          collection: { id: cid, title: t, count: 0 } };
      },
      // deleteCollection: deletes the collection.
      deleteCollection: function (id) {
        if (!collections[id])
          return { ok: false, error: "unknown-id" };
        placeOrder.forEach(function (pid) {
          if (places[pid].collectionId === id)
            places[pid].collectionId = null;
        });
        delete collections[id];
        collectionOrder.splice(
          collectionOrder.indexOf(id), 1);
        emit("collection", id);
        return { ok: true };
      },
      // collections: returns the collections.
      collections: function () {
        return collectionOrder.map(function (id) {
          return { id: id, title: collections[id].title,
            count: placeOrder.filter(function (pid) {
              return places[pid].collectionId === id;
            }).length }; });
      },
      // ---- viewport ----
      viewport: function () {
        return { lat: viewport.lat, lon: viewport.lon,
          zoom: viewport.zoom };
      },
      // setViewport: sets the viewport.
      setViewport: function (lat, lon, zoom) {
        if (num(lat) === null || num(lon) === null ||
            lat < -90 || lat > 90)
          return { ok: false, error: "bad-coords" };
        viewport.lat = clamp(round(lat, 7), -85, 85);
        viewport.lon = round(wrapLon(lon), 7);
        if (num(zoom) !== null)
          viewport.zoom = clamp(Math.round(zoom), 2, 20);
        emit("viewport", null);
        return { ok: true, viewport: model.viewport() };
      },
      // panBy: returns the pan by.
      panBy: function (dLat, dLon) {
        return model.setViewport(
          viewport.lat + (num(dLat) || 0),
          viewport.lon + (num(dLon) || 0), viewport.zoom);
      },
      // zoomBy: zooms the by.
      zoomBy: function (delta) {
        viewport.zoom = clamp(viewport.zoom +
          Math.round(num(delta) || 0), 2, 20);
        emit("viewport", null);
        return { ok: true, viewport: model.viewport() };
      },
      // Approximate visible bounds: 360/2^zoom degrees
      // wide at the equator, scaled by aspect (w/h).
      bounds: function (aspect) {
        var a = clamp(num(aspect) || 1, 0.25, 4);
        var lonSpan = 360 / Math.pow(2, viewport.zoom);
        var latSpan = lonSpan / a *
          Math.cos(viewport.lat * Math.PI / 180);
        return { north: clamp(viewport.lat + latSpan / 2,
            -90, 90),
          south: clamp(viewport.lat - latSpan / 2,
            -90, 90),
          west: round(wrapLon(viewport.lon - lonSpan / 2),
            7),
          east: round(wrapLon(viewport.lon + lonSpan / 2),
            7),
          crossesAntimeridian: viewport.lon - lonSpan / 2 <
            -180 || viewport.lon + lonSpan / 2 > 180 };
      },
      // ---- host location seam ----
      requestLocation: function (nowMs, force) {
        var now = Math.round(num(nowMs) || 0);
        if (!force && lastLocAskMs !== null &&
            now - lastLocAskMs < 30000)
          return { ok: true, throttled: true,
            intent: null, location: model.location(now) };
        lastLocAskMs = now;
        return { ok: true, throttled: false,
          intent: { type: "maps-location-request",
            atMs: now } };
      },
      // reportLocation: reports the location.
      reportLocation: function (raw, nowMs) {
        raw = raw || {};
        if (!validLatLon(raw.lat, raw.lon))
          return { ok: false, error: "bad-coords" };
        location = { lat: round(raw.lat, 7),
          lon: round(raw.lon, 7),
          accuracyM: num(raw.accuracyM) === null ? null :
            clamp(Math.round(raw.accuracyM), 0, 100000),
          headingDeg: num(raw.headingDeg) === null ? null :
            round(((raw.headingDeg % 360) + 360) % 360, 1),
          atMs: Math.round(num(raw.atMs) ||
            num(nowMs) || 0) };
        emit("location", null);
        return { ok: true,
          location: model.location(nowMs) };
      },
      // location: returns the location.
      location: function (nowMs) {
        if (!location) return null;
        var now = num(nowMs);
        return { lat: location.lat, lon: location.lon,
          accuracyM: location.accuracyM,
          headingDeg: location.headingDeg,
          atMs: location.atMs,
          stale: now === null ? false :
            now - location.atMs > 120000 };
      },
      // clearLocation: clears the location.
      clearLocation: function () {
        location = null; emit("location", null);
        return { ok: true };
      },
      // ---- route seam ----
      requestRoute: function (from, to, mode, waypoints,
          nowMs) {
        var a = resolvePoint(from);
        var b = resolvePoint(to);
        if (!a) return { ok: false, error: "bad-from" };
        if (!b) return { ok: false, error: "bad-to" };
        if (MODES.indexOf(mode) < 0)
          return { ok: false, error: "bad-mode" };
        var pts = [], i;
        var raw = waypoints instanceof Array ? waypoints :
          [];
        if (raw.length > MAX_WAYPOINTS)
          return { ok: false, error: "too-many-waypoints" };
        for (i = 0; i < raw.length; i++) {
          var w = resolvePoint(raw[i]);
          if (!w)
            return { ok: false, error: "bad-waypoint" };
          pts.push(w);
        }
        routeReq = { from: a, to: b, waypoints: pts,
          mode: mode,
          atMs: Math.round(num(nowMs) || 0) };
        route = null; emit("route", null);
        return { ok: true, intent: { type: "maps-route",
          from: a, to: b, waypoints: pts, mode: mode,
          straightLineM: Math.round(distanceM(a.lat,
            a.lon, b.lat, b.lon)) } };
      },
      // Host answers with distance/duration/steps.
      reportRoute: function (raw, nowMs) {
        if (!routeReq)
          return { ok: false, error: "no-route-request" };
        raw = raw || {};
        if (num(raw.distanceM) === null ||
            raw.distanceM < 0 ||
            num(raw.durationS) === null ||
            raw.durationS < 0)
          return { ok: false, error: "bad-route" };
        var steps = [], dropped = 0, i;
        var rawSteps = raw.steps instanceof Array ?
          raw.steps : [];
        for (i = 0; i < rawSteps.length; i++) {
          var s = rawSteps[i] || {};
          var text = clean(s.text, MAX_TEXT);
          if (!text || steps.length >= MAX_STEPS) {
            dropped++; continue;
          }
          steps.push({ text: text,
            distanceM: num(s.distanceM) === null ? 0 :
              Math.max(0, Math.round(s.distanceM)),
            durationS: num(s.durationS) === null ? 0 :
              Math.max(0, Math.round(s.durationS)) });
        }
        var now = Math.round(num(nowMs) || 0);
        route = { distanceM: Math.round(raw.distanceM),
          durationS: Math.round(raw.durationS),
          steps: steps, stepIndex: 0,
          summary: clean(raw.summary, MAX_TEXT),
          reportedMs: now };
        if (routeReq.to.placeId)
          touchRecent(routeReq.to.placeId, nowMs);
        emit("route", null);
        return { ok: true, dropped: dropped,
          route: model.route(nowMs) };
      },
      // route: routes.
      route: function (nowMs) {
        if (!routeReq) return null;
        var v = { from: routeReq.from, to: routeReq.to,
          waypoints: routeReq.waypoints,
          mode: routeReq.mode, ready: !!route };
        if (route) {
          v.distanceM = route.distanceM;
          v.distance = formatDistance(route.distanceM,
            imperial);
          v.durationS = route.durationS;
          v.summary = route.summary;
          v.steps = route.steps.slice(0);
          v.stepIndex = route.stepIndex;
          v.currentStep = route.steps[route.stepIndex] ||
            null;
          v.etaMs = Math.round(num(nowMs) || 0) +
            route.durationS * 1000;
        }
        return v;
      },
      // advanceStep: advances the step.
      advanceStep: function () {
        if (!route)
          return { ok: false, error: "no-route" };
        if (route.stepIndex >= route.steps.length - 1)
          return { ok: false, error: "at-end",
            arrived: true };
        route.stepIndex++; emit("route", null);
        return { ok: true, stepIndex: route.stepIndex,
          step: route.steps[route.stepIndex] };
      },
      // clearRoute: clears the route.
      clearRoute: function () {
        route = null; routeReq = null;
        emit("route", null);
        return { ok: true };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        // Location and route deliberately excluded.
        return { seq: seq, units: model.units(),
          viewport: model.viewport(),
          selectedId: selectedId,
          recents: recents.slice(0),
          collections: collectionOrder.map(function (id) {
            return { id: id,
              title: collections[id].title }; }),
          places: placeOrder.map(function (id) {
            var p = places[id];
            return { id: p.id, name: p.name, lat: p.lat,
              lon: p.lon, category: p.category,
              address: p.address, note: p.note,
              favourite: p.favourite, rating: p.rating,
              tags: p.tags.slice(0),
              collectionId: p.collectionId,
              addedMs: p.addedMs,
              lastVisitMs: p.lastVisitMs,
              visits: p.visits }; }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        places = {}; placeOrder = [];
        collections = {}; collectionOrder = [];
        recents = []; selectedId = null;
        location = null; route = null; routeReq = null;
        seq = Math.round(num(snap.seq) || 0);
        if (snap.units) model.setUnits(snap.units);
        var cl = snap.collections || [];
        for (i = 0; i < cl.length; i++) {
          var cr = model.addCollection(cl[i] && cl[i].id,
            cl[i] && cl[i].title);
          if (!cr.ok)
            errors.push(cr.error + ":collection:" + i);
        }
        var pl = snap.places || [];
        for (i = 0; i < pl.length; i++) {
          var pr = model.addPlace(pl[i],
            pl[i] && pl[i].addedMs);
          if (!pr.ok &&
              pr.error !== "duplicate-place")
            errors.push(pr.error + ":place:" + i);
        }
        var rl = snap.recents || [];
        for (i = 0; i < rl.length &&
            recents.length < MAX_RECENTS; i++)
          if (places[rl[i]] &&
              recents.indexOf(rl[i]) < 0)
            recents.push(rl[i]);
        if (snap.viewport)
          model.setViewport(snap.viewport.lat,
            snap.viewport.lon, snap.viewport.zoom);
        if (snap.selectedId && places[snap.selectedId])
          selectedId = snap.selectedId;
        emit("restore", null);
        return { ok: errors.length === 0, errors: errors };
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
    return model;
  }

  return { createMapsPlaces: createMapsPlaces,
    distanceM: distanceM, bearingDeg: bearingDeg,
    compass: compass, formatDistance: formatDistance,
    CATEGORIES: CATS.slice(0), MODES: MODES.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MapsPlacesModel;
if (typeof globalThis !== "undefined")
  globalThis.MapsPlacesModel = MapsPlacesModel;
