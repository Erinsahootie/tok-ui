// Map pins / clustering UI model (tok-ui
// 0.99.51): pure JS, ES5, require()s nothing.
// Pins as data: capped pins with category, a
// centre/zoom viewport with deterministic bounds
// (antimeridian-aware), grid clustering whose
// cell shrinks with zoom, cluster expansion,
// selection, category/query filter, fit-to-pins
// and haversine nearest. The host paints tiles;
// this model only decides what is visible and
// what collapses into a cluster. Hover and
// filter never snapshot.
var MapPinsClustering = (function () {
  var MAX_MAPS = 8, MAX_PINS = 1000;
  var MIN_ZOOM = 0, MAX_ZOOM = 20;
  var CLUSTER_MAX_ZOOM = 15;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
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
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // round6: rounds a number to six decimal places.
  function round6(v) {
    return Math.round(v * 1000000) / 1000000;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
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
  // wrapLng: wraps the lng.
  function wrapLng(lng) {
    // wrapped: returns the wrapped.
    var wrapped = ((lng + 180) % 360 + 360) % 360 -
      180;
    return round6(wrapped === -180 && lng > 0
      ? 180 : wrapped);
  }
  // validLatLng: reports whether it is valid the lat lng.
  function validLatLng(lat, lng) {
    return num(lat) !== null && num(lng) !== null &&
      lat >= -90 && lat <= 90 &&
      lng >= -180 && lng <= 180;
  }
  // haversineKm: returns the haversine km.
  function haversineKm(aLat, aLng, bLat, bLng) {
    var rad = Math.PI / 180;
    // dLat: returns the d lat.
    var dLat = (bLat - aLat) * rad;
    // dLng: returns the d lng.
    var dLng = (bLng - aLng) * rad;
    var h = Math.sin(dLat / 2) *
        Math.sin(dLat / 2) +
      Math.cos(aLat * rad) * Math.cos(bLat * rad) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return Math.round(6371 * 2 *
      Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) *
      1000) / 1000;
  }

  // createMapPinsClustering: creates the map pins clustering model with
  // validated state and intents.
  function createMapPinsClustering(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var maps = [];
    var mapById = Object.create(null);
    var stats = { added: 0, removed: 0,
      selections: 0, viewports: 0, clusters: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "map-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // pinOf: pins the of.
    function pinOf(map, pinId) {
      var found = null;
      map.pins.forEach(function (p) {
        if (p.id === pinId) found = p;
      });
      return found;
    }
    // cleanPin: pins the clean.
    function cleanPin(raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var lat = raw.lat !== undefined ? raw.lat
        : base.lat;
      var lng = raw.lng !== undefined ? raw.lng
        : base.lng;
      var label = raw.label !== undefined
        ? cleanText(raw.label, 96) : base.label;
      if (!ID_RE.test(id || "") ||
          !validLatLng(lat, lng) || !label)
        return null;
      return { id: id, lat: round6(lat),
        lng: round6(lng), label: label,
        category: cleanText(
          raw.category !== undefined ? raw.category
            : base.category, 48).toLowerCase() ||
          "place" };
    }
    // cleanCenter: returns the clean center.
    function cleanCenter(raw, fallback) {
      var center = isObj(raw) ? raw : fallback;
      if (!center || num(center.lat) === null ||
          num(center.lng) === null)
        return null;
      return { lat: round6(clamp(center.lat,
          -85.0511, 85.0511)),
        lng: wrapLng(center.lng) };
    }
    // defineMap: returns the define map.
    function defineMap(raw) {
      raw = isObj(raw) ? raw : {};
      var center = cleanCenter(raw.center,
        { lat: 0, lng: 0 });
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) || !center)
        return invalid("bad-map", raw.id, raw.nowMs);
      if (!mapById[raw.id] && maps.length >= MAX_MAPS)
        return invalid("maps-full", raw.id,
          raw.nowMs);
      var map = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        center: center,
        zoom: clamp(Math.floor(
          num(raw.zoom) === null ? 2 : raw.zoom),
          MIN_ZOOM, MAX_ZOOM),
        pins: [], selectedId: null, hoverId: null,
        filter: null };
      var pins = Array.isArray(raw.pins)
        ? raw.pins : [];
      if (pins.length > MAX_PINS)
        return invalid("bad-map", raw.id, raw.nowMs);
      for (var i = 0; i < pins.length; i++) {
        var pin = cleanPin(pins[i], null);
        if (!pin || pinOf(map, pin.id))
          return invalid("bad-pin",
            isObj(pins[i]) ? pins[i].id : null,
            raw.nowMs);
        map.pins.push(pin);
      }
      if (raw.selectedId &&
          pinOf(map, raw.selectedId))
        map.selectedId = raw.selectedId;
      if (mapById[map.id]) {
        for (var j = 0; j < maps.length; j++)
          if (maps[j].id === map.id) maps[j] = map;
      } else maps.push(map);
      mapById[map.id] = map;
      return { ok: true, id: map.id,
        pins: map.pins.length, intents: [] };
    }
    // boundsOf: returns the bounds of.
    function boundsOf(map) {
      var lngSpan = 360 / Math.pow(2, map.zoom);
      var latSpan = lngSpan / 2;
      return { north: round6(Math.min(90,
            map.center.lat + latSpan / 2)),
        south: round6(Math.max(-90,
            map.center.lat - latSpan / 2)),
        west: wrapLng(map.center.lng - lngSpan / 2),
        east: wrapLng(map.center.lng + lngSpan / 2),
        lngSpan: round6(lngSpan),
        latSpan: round6(latSpan),
        wraps: lngSpan < 360 &&
          (map.center.lng - lngSpan / 2 < -180 ||
           map.center.lng + lngSpan / 2 > 180) };
    }
    // inBounds: returns the in bounds.
    function inBounds(bounds, pin) {
      if (pin.lat < bounds.south ||
          pin.lat > bounds.north) return false;
      if (bounds.lngSpan >= 360) return true;
      if (!bounds.wraps)
        return pin.lng >= bounds.west &&
          pin.lng <= bounds.east;
      return pin.lng >= bounds.west ||
        pin.lng <= bounds.east;
    }
    // matches: reports whether an entry matches a query.
    function matches(map, pin) {
      var f = map.filter;
      if (!f) return true;
      if (f.category && pin.category !== f.category)
        return false;
      if (f.query && pin.label.toLowerCase()
          .indexOf(f.query) < 0) return false;
      return true;
    }
    // visiblePins: reports whether it is visible the pins.
    function visiblePins(map) {
      var bounds = boundsOf(map);
      return map.pins.filter(function (p) {
        return matches(map, p) &&
          inBounds(bounds, p);
      });
    }
    // clustersOf: returns the clusters of.
    function clustersOf(map) {
      var pins = visiblePins(map);
      if (map.zoom > CLUSTER_MAX_ZOOM)
        return pins.map(function (p) {
          return { id: "pin:" + p.id, count: 1,
            lat: p.lat, lng: p.lng, pinIds: [p.id],
            expansionZoom: map.zoom };
        });
      var cell = 360 / Math.pow(2, map.zoom + 3);
      var cells = Object.create(null);
      var order = [];
      pins.forEach(function (p) {
        var key = Math.floor((p.lat + 90) / cell) +
          ":" + Math.floor((p.lng + 180) / cell);
        if (!cells[key]) {
          cells[key] = [];
          order.push(key);
        }
        cells[key].push(p);
      });
      return order.map(function (key) {
        var group = cells[key];
        var lat = 0, lng = 0;
        group.forEach(function (p) {
          lat += p.lat;
          lng += p.lng;
        });
        return { id: group.length === 1
            ? "pin:" + group[0].id
            : "cluster:" + key,
          count: group.length,
          lat: round6(lat / group.length),
          lng: round6(lng / group.length),
          pinIds: group.map(function (p) {
            return p.id;
          }),
          expansionZoom: group.length === 1
            ? map.zoom
            : Math.min(MAX_ZOOM, map.zoom + 2) };
      }).sort(function (a, b) {
        return b.count - a.count ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      });
    }
    // addPin: adds the pin.
    function addPin(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      if (!map || hasSecret(raw, 0))
        return invalid("bad-map", raw.mapId,
          raw.nowMs);
      var existing = pinOf(map, raw.id);
      var pin = cleanPin(raw, existing);
      if (!pin)
        return invalid("bad-pin", raw.id, raw.nowMs);
      if (!existing && map.pins.length >= MAX_PINS)
        return invalid("pins-full", raw.id,
          raw.nowMs);
      if (existing)
        map.pins[map.pins.indexOf(existing)] = pin;
      else map.pins.push(pin);
      var action = existing ? "update" : "add";
      stats.added++;
      return { ok: true, mapId: map.id,
        pinId: pin.id,
        intents: [{ type: "map-pin-add",
          mapId: map.id, pinId: pin.id,
          action: action,
          lat: pin.lat, lng: pin.lng,
          category: pin.category,
          total: map.pins.length,
          atMs: num(raw.nowMs) }] };
    }
    // removePin: removes the pin.
    function removePin(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      var pin = map ? pinOf(map, raw.pinId) : null;
      if (!map || !pin)
        return invalid("bad-pin", raw.pinId,
          raw.nowMs);
      map.pins.splice(map.pins.indexOf(pin), 1);
      if (map.selectedId === pin.id)
        map.selectedId = null;
      if (map.hoverId === pin.id) map.hoverId = null;
      stats.removed++;
      return { ok: true, mapId: map.id,
        pinId: pin.id,
        intents: [{ type: "map-pin-remove",
          mapId: map.id, pinId: pin.id,
          total: map.pins.length,
          atMs: num(raw.nowMs) }] };
    }
    // selectPin: selects the pin.
    function selectPin(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      var pin = raw.pinId && map
        ? pinOf(map, raw.pinId) : null;
      if (!map || (raw.pinId && !pin))
        return invalid("bad-pin", raw.pinId,
          raw.nowMs);
      var from = map.selectedId;
      map.selectedId = pin ? pin.id : null;
      stats.selections++;
      return { ok: true, mapId: map.id,
        pinId: map.selectedId,
        intents: [{ type: "map-pin-select",
          mapId: map.id, pinId: map.selectedId,
          from: from,
          label: pin ? pin.label : null,
          lat: pin ? pin.lat : null,
          lng: pin ? pin.lng : null,
          via: raw.via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // hoverPin: handles hover over the pin.
    function hoverPin(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      if (!map || (raw.pinId &&
          !pinOf(map, raw.pinId)))
        return invalid("bad-pin", raw.pinId,
          raw.nowMs);
      map.hoverId = raw.pinId || null;
      return { ok: true, mapId: map.id,
        hoverId: map.hoverId, intents: [] };
    }
    // viewportIntent: returns the viewport intent.
    function viewportIntent(map, via, nowMs) {
      var bounds = boundsOf(map);
      return { type: "map-viewport", mapId: map.id,
        center: clone(map.center), zoom: map.zoom,
        bounds: bounds, via: via || "program",
        visible: visiblePins(map).length,
        atMs: num(nowMs) };
    }
    // setViewport: sets the viewport.
    function setViewport(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      if (!map)
        return invalid("bad-map", raw.mapId,
          raw.nowMs);
      var center = raw.center === undefined
        ? map.center : cleanCenter(raw.center, null);
      if (!center)
        return invalid("bad-viewport", raw.mapId,
          raw.nowMs);
      map.center = center;
      if (num(raw.zoom) !== null)
        map.zoom = clamp(Math.floor(raw.zoom),
          MIN_ZOOM, MAX_ZOOM);
      if (num(raw.zoomDelta) !== null)
        map.zoom = clamp(map.zoom +
          Math.floor(raw.zoomDelta), MIN_ZOOM,
          MAX_ZOOM);
      stats.viewports++;
      return { ok: true, mapId: map.id,
        center: clone(map.center), zoom: map.zoom,
        bounds: boundsOf(map),
        intents: [viewportIntent(map, raw.via,
          raw.nowMs)] };
    }
    // fitBounds: returns the fit bounds.
    function fitBounds(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      if (!map || !map.pins.length)
        return invalid("bad-map", raw.mapId,
          raw.nowMs);
      var pins = map.pins.filter(function (p) {
        return matches(map, p);
      });
      if (!pins.length)
        return invalid("bad-map", raw.mapId,
          raw.nowMs);
      var north = -90, south = 90;
      var west = 180, east = -180;
      pins.forEach(function (p) {
        north = Math.max(north, p.lat);
        south = Math.min(south, p.lat);
        west = Math.min(west, p.lng);
        east = Math.max(east, p.lng);
      });
      var pad = clamp(num(raw.paddingDeg) === null
        ? 0.01 : raw.paddingDeg, 0, 45);
      var lngSpan = Math.max(0.001,
        east - west + pad * 2);
      var latSpan = Math.max(0.001,
        north - south + pad * 2);
      var zoom = Math.floor(Math.min(
        Math.log(360 / lngSpan) / Math.LN2,
        Math.log(180 / latSpan) / Math.LN2));
      map.center = { lat: round6(clamp(
          (north + south) / 2, -85.0511, 85.0511)),
        lng: wrapLng((west + east) / 2) };
      map.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
      stats.viewports++;
      return { ok: true, mapId: map.id,
        center: clone(map.center), zoom: map.zoom,
        bounds: boundsOf(map),
        intents: [viewportIntent(map, "fit",
          raw.nowMs)] };
    }
    // selectCluster: selects the cluster.
    function selectCluster(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      if (!map)
        return invalid("bad-map", raw.mapId,
          raw.nowMs);
      var cluster = null;
      clustersOf(map).forEach(function (c) {
        if (c.id === raw.clusterId) cluster = c;
      });
      if (!cluster || cluster.count < 2)
        return invalid("bad-cluster", raw.clusterId,
          raw.nowMs);
      map.center = { lat: round6(clamp(cluster.lat,
          -85.0511, 85.0511)),
        lng: wrapLng(cluster.lng) };
      map.zoom = cluster.expansionZoom;
      stats.clusters++;
      return { ok: true, mapId: map.id,
        clusterId: cluster.id, count: cluster.count,
        center: clone(map.center), zoom: map.zoom,
        intents: [{ type: "map-cluster",
          mapId: map.id, clusterId: cluster.id,
          count: cluster.count,
          pinIds: cluster.pinIds.slice(),
          center: clone(map.center),
          zoom: map.zoom, atMs: num(raw.nowMs) }] };
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      if (!map)
        return invalid("bad-map", raw.mapId,
          raw.nowMs);
      map.filter = raw.clear ? null : {
        category: cleanText(raw.category, 48)
          .toLowerCase() || null,
        query: cleanText(raw.query, 128)
          .toLowerCase() || null };
      return { ok: true, mapId: map.id,
        filter: clone(map.filter),
        visible: visiblePins(map).length,
        intents: [] };
    }
    // nearest: returns the nearest.
    function nearest(raw) {
      raw = isObj(raw) ? raw : {};
      var map = mapById[raw.mapId];
      if (!map || !validLatLng(raw.lat, raw.lng))
        return { ok: false, error: "bad-point",
          pin: null };
      var best = null, bestKm = null;
      map.pins.filter(function (p) {
        return matches(map, p);
      }).forEach(function (p) {
        var km = haversineKm(raw.lat, raw.lng,
          p.lat, p.lng);
        if (bestKm === null || km < bestKm ||
            (km === bestKm && p.id < best.id)) {
          best = p;
          bestKm = km;
        }
      });
      return { ok: true, mapId: map.id,
        pin: best ? clone(best) : null,
        distanceKm: bestKm };
    }

    (Array.isArray(opts.maps) ? opts.maps : [])
      .forEach(defineMap);

    // view: builds the read-only view of the current state.
    // UI: map pins clustering surface descriptor/view.
    function view() {
      return { maps: maps.map(function (map) {
          var clusters = clustersOf(map);
          return { id: map.id, label: map.label,
            center: clone(map.center),
            zoom: map.zoom, bounds: boundsOf(map),
            totalPins: map.pins.length,
            visibleCount: visiblePins(map).length,
            clusters: clusters,
            clusterCount: clusters.filter(
              function (c) { return c.count > 1; })
              .length,
            selectedId: map.selectedId,
            hoverId: map.hoverId,
            filter: clone(map.filter) };
        }), stats: clone(stats) };
    }
    return {
      defineMap: defineMap, addPin: addPin,
      updatePin: addPin, removePin: removePin,
      selectPin: selectPin, hoverPin: hoverPin,
      setViewport: setViewport, fitBounds: fitBounds,
      selectCluster: selectCluster,
      setFilter: setFilter, nearest: nearest,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: map pins clustering surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().maps.forEach(function (m) {
          kids.push({ kind: "label",
            label: m.label + ": " + m.visibleCount +
              " of " + m.totalPins + " pins, zoom " +
              m.zoom });
          m.clusters.slice(0, 8).forEach(
            function (c) {
              kids.push({ kind: "button",
                id: "map:" + m.id + ":" + c.id,
                label: c.count > 1
                  ? c.count + " pins"
                  : c.pinIds[0],
                icon: "star", ghost: true });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No maps" });
        return { kind: "panel",
          id: "map-pins-clustering",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          maps: maps.map(function (m) {
            return { id: m.id, label: m.label,
              center: clone(m.center), zoom: m.zoom,
              pins: clone(m.pins),
              selectedId: m.selectedId };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.maps))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createMapPinsClustering();
        snap.maps.slice(0, MAX_MAPS)
          .forEach(function (m) {
            if (isObj(m)) fresh.defineMap(m);
          });
        var fs = fresh.snapshot();
        maps = [];
        mapById = Object.create(null);
        fs.maps.forEach(function (m) {
          defineMap(m);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, maps: maps.length };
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
  return { createMapPinsClustering:
    createMapPinsClustering };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MapPinsClustering;
if (typeof globalThis !== "undefined")
  globalThis.MapPinsClustering = MapPinsClustering;
