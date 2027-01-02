// History timeline atlas model (tok-ui 0.99.99):
// pure JS, ES5, require()s nothing. A rounded,
// learning-grade event snapshot -- no scholarly
// authority claim, circa dates flagged, disputed
// datings not settled here. The host paints the
// timeline; the model owns the catalog, search/
// filter, lane layout, density, contemporaries,
// collections/notes and chronological tours on
// the caller clock. Negative years are BCE (no
// year-zero correction: -44 means 44 BCE as
// labelled). A live tour snapshots paused. Caps
// reported; secrets refused.
var HistoryTimelineAtlas = (function () {
  var MAX_CUSTOM = 128, MAX_NOTES = 256;
  var MAX_TOUR = 100, MAX_LANES = 32;
  // title|year|endYear|region|category|sig|tags
  var DATA = [
    "Agriculture emerges in the Fertile Crescent|-10000|-8000|West Asia|society|5|farming,neolithic",
    "Gobekli Tepe built|-9500|-8000|West Asia|society|4|temple,neolithic",
    "Writing develops in Sumer|-3400|-3200|West Asia|writing|5|cuneiform",
    "Great Pyramid of Giza built|-2560|-2560|Africa|building|5|egypt,pyramid",
    "Hammurabi's code|-1754|-1754|West Asia|law|4|babylon",
    "Bronze Age collapse|-1200|-1150|Mediterranean|society|4|collapse",
    "Founding of Rome (traditional)|-753|-753|Europe|politics|3|rome",
    "First Olympic Games (traditional)|-776|-776|Europe|sport|3|greece",
    "Buddha's lifetime (approx.)|-563|-483|South Asia|religion|5|buddhism",
    "Confucius's lifetime|-551|-479|East Asia|philosophy|5|china",
    "Battle of Marathon|-490|-490|Europe|war|3|greece,persia",
    "Alexander conquers Persia|-334|-330|West Asia|war|4|macedon",
    "Qin unifies China|-221|-221|East Asia|politics|5|china,qin",
    "Assassination of Julius Caesar|-44|-44|Europe|politics|4|rome",
    "Roman Empire begins (Augustus)|-27|-27|Europe|politics|5|rome",
    "Paper-making described in China|105|105|East Asia|technology|4|china,paper",
    "Fall of Western Roman Empire|476|476|Europe|politics|5|rome",
    "Hijra and start of Islamic calendar|622|622|West Asia|religion|5|islam",
    "Tang dynasty founded|618|618|East Asia|politics|4|china,tang",
    "Battle of Tours|732|732|Europe|war|3|franks",
    "Viking raid on Lindisfarne|793|793|Europe|war|3|vikings",
    "Song dynasty founded|960|960|East Asia|politics|4|china,song",
    "Norman Conquest of England|1066|1066|Europe|war|4|england",
    "Mongol Empire founded by Genghis Khan|1206|1206|Central Asia|politics|5|mongols",
    "Magna Carta sealed|1215|1215|Europe|law|4|england",
    "Black Death reaches Europe|1347|1351|Europe|disease|5|plague",
    "Fall of Constantinople|1453|1453|Europe|war|5|ottoman,byzantium",
    "Gutenberg printing press|1440|1450|Europe|technology|5|printing",
    "Columbus reaches the Americas|1492|1492|Americas|exploration|5|voyage",
    "Mughal Empire founded|1526|1526|South Asia|politics|4|india",
    "Tokugawa shogunate begins|1603|1603|East Asia|politics|4|japan",
    "Newton's Principia published|1687|1687|Europe|science|5|physics,gravity",
    "United States independence declared|1776|1776|Americas|politics|5|usa",
    "French Revolution begins|1789|1789|Europe|politics|5|france",
    "Haitian independence|1804|1804|Americas|politics|4|haiti",
    "Abolition of slavery in British Empire|1833|1833|Europe|law|4|abolition",
    "Darwin's On the Origin of Species|1859|1859|Europe|science|5|evolution",
    "Meiji Restoration|1868|1868|East Asia|politics|4|japan",
    "First powered flight (Wright brothers)|1903|1903|Americas|technology|5|flight",
    "World War I|1914|1918|Europe|war|5|wwi",
    "Russian Revolution|1917|1917|Europe|politics|5|russia",
    "Penicillin discovered|1928|1928|Europe|science|4|medicine",
    "World War II|1939|1945|Global|war|5|wwii",
    "United Nations founded|1945|1945|Global|politics|5|un",
    "India and Pakistan independence|1947|1947|South Asia|politics|5|india,pakistan",
    "DNA double helix described|1953|1953|Europe|science|5|dna",
    "Sputnik 1 launched|1957|1957|Europe|technology|4|space",
    "First human in space (Gagarin)|1961|1961|Europe|exploration|4|space",
    "Apollo 11 Moon landing|1969|1969|Americas|exploration|5|space,moon",
    "ARPANET first messages|1969|1969|Americas|technology|4|internet",
    "Fall of the Berlin Wall|1989|1989|Europe|politics|5|cold-war",
    "World Wide Web released to public domain|1993|1993|Europe|technology|5|web,internet",
    "Human Genome Project completed|2003|2003|Global|science|4|genome"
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
  // eraOf: returns the era of.
  function eraOf(year) {
    if (year < -3000) return "prehistory";
    if (year < 500) return "ancient";
    if (year < 1450) return "medieval";
    if (year < 1750) return "early-modern";
    if (year < 1914) return "modern";
    return "contemporary";
  }
  // yearLabel: labels the year.
  function yearLabel(year, circa) {
    return (circa ? "c. " : "") +
      (year < 0 ? (-year) + " BCE" : year + " CE");
  }
  var EVENTS = DATA.map(function (row) {
    var p = row.split("|");
    var year = parseInt(p[1], 10);
    return { id: slug(p[0]), title: p[0],
      year: year, endYear: parseInt(p[2], 10),
      region: p[3], category: p[4],
      significance: parseInt(p[5], 10),
      tags: p[6].split(","),
      circa: /approx|traditional|emerges|develops/
        .test(p[0]) || year < -3000,
      builtin: true, snapshotData: true };
  });

  // createHistoryTimelineAtlas: creates the history timeline atlas model
  // with validated state and intents.
  function createHistoryTimelineAtlas(opts) {
    opts = isObj(opts) ? opts : {};
    var custom = [], marks = {}, tour = null;
    var seq = 0;
    var stats = { eventOps: 0, atlasOps: 0,
      timelineOps: 0, tourOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "hist-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // catalog: returns the catalog.
    function catalog() {
      return EVENTS.concat(custom).slice()
        .sort(function (a, b) {
          return a.year - b.year ||
            (a.title < b.title ? -1 : 1);
        });
    }
    // findEvent: finds the event.
    function findEvent(key) {
      var text = cleanText(key, 80).toLowerCase();
      var found = null;
      catalog().forEach(function (e) {
        if (e.id === text ||
            e.title.toLowerCase() === text)
          found = e;
      });
      return found;
    }
    // eventView: returns the event view.
    function eventView(e) {
      var view = clone(e);
      var mark = marks[e.id] || {};
      view.era = eraOf(e.year);
      view.yearLabel = yearLabel(e.year, e.circa);
      view.endLabel = e.endYear !== e.year
        ? yearLabel(e.endYear, false) : null;
      view.durationYears = Math.max(0,
        e.endYear - e.year);
      view.bookmarked = !!mark.bookmarked;
      view.visited = !!mark.visited;
      view.note = mark.note || "";
      return view;
    }
    // filterEvents: filters the events.
    function filterEvents(raw) {
      var query = cleanText(raw.query, 64)
        .toLowerCase();
      return catalog().filter(function (e) {
        if (query &&
            (e.title + " " + e.region + " " +
             e.category + " " + e.tags.join(" "))
              .toLowerCase().indexOf(query) < 0)
          return false;
        if (raw.region && e.region !==
            cleanText(raw.region, 48)) return false;
        if (raw.category && e.category !==
            cleanText(raw.category, 48))
          return false;
        if (raw.era && eraOf(e.year) !==
            cleanText(raw.era, 32)) return false;
        if (num(raw.fromYear) !== null &&
            e.endYear < raw.fromYear) return false;
        if (num(raw.toYear) !== null &&
            e.year > raw.toYear) return false;
        if (num(raw.minSignificance) !== null &&
            e.significance < raw.minSignificance)
          return false;
        if (raw.bookmarkedOnly &&
            !(marks[e.id] &&
              marks[e.id].bookmarked))
          return false;
        return true;
      });
    }
    // eventOp: returns the event op.
    function eventOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.eventOps++;
      var event = null, shown = null;
      if (action === "add") {
        if (custom.length >= MAX_CUSTOM)
          return invalid("custom-cap", action,
            raw.nowMs);
        var title = cleanText(raw.title, 96);
        var year = num(raw.year);
        if (!title || year === null ||
            year < -100000 || year > 3000)
          return invalid("bad-event", title,
            raw.nowMs);
        var endYear = num(raw.endYear) === null
          ? Math.floor(year)
          : Math.floor(raw.endYear);
        if (endYear < Math.floor(year))
          return invalid("bad-event-range", title,
            raw.nowMs);
        event = { id: slug(title) || "event-" +
            (++seq),
          title: title, year: Math.floor(year),
          endYear: endYear,
          region: cleanText(raw.region, 48) ||
            "Unspecified",
          category: cleanText(raw.category, 48) ||
            "general",
          significance: intIn(raw.significance,
            1, 5, 3),
          tags: Array.isArray(raw.tags)
            ? raw.tags.slice(0, 8).map(
                function (t) {
                  return cleanText(t, 32)
                    .toLowerCase();
                }).filter(Boolean) : [],
          circa: !!raw.circa, builtin: false,
          snapshotData: false };
        if (findEvent(event.id))
          event.id = event.id + "-" + (++seq);
        custom.push(event);
        shown = [event];
      } else if (action === "remove") {
        event = findEvent(raw.eventId || raw.id);
        if (!event || event.builtin)
          return invalid(event
            ? "builtin-not-removable"
            : "unknown-event", raw.eventId,
            raw.nowMs);
        custom = custom.filter(function (e) {
          return e !== event;
        });
        delete marks[event.id];
        shown = [];
      } else if (action === "view") {
        event = findEvent(raw.eventId || raw.id);
        if (!event)
          return invalid("unknown-event",
            raw.eventId, raw.nowMs);
        shown = [event];
      } else if (action === "list" ||
          action === "search" ||
          action === "filter") {
        shown = filterEvents(raw);
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var limit = intIn(raw.limit, 1, 500,
        shown.length || 1);
      return { ok: true, action: action,
        event: event ? eventView(event) : null,
        events: shown.slice(0, limit)
          .map(eventView),
        total: catalog().length,
        intents: [{ type: "hist-event",
          action: action,
          eventId: event ? event.id : null,
          shown: Math.min(shown.length, limit),
          atMs: num(raw.nowMs) }] };
    }
    // atlasOp: returns the atlas op.
    function atlasOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.atlasOps++;
      var event = null;
      if (action === "mark" || action === "note") {
        event = findEvent(raw.eventId || raw.id);
        if (!event)
          return invalid("unknown-event",
            raw.eventId, raw.nowMs);
        if (!marks[event.id]) marks[event.id] = {};
        if (action === "note") {
          if (Object.keys(marks).length >
              MAX_NOTES && !marks[event.id].note)
            return invalid("note-cap", action,
              raw.nowMs);
          marks[event.id].note =
            cleanText(raw.note, 512);
        } else {
          var field = cleanText(raw.field, 24);
          if (field !== "bookmarked" &&
              field !== "visited")
            return invalid("bad-mark-field", field,
              raw.nowMs);
          marks[event.id][field] =
            raw.value === undefined
              ? !marks[event.id][field]
              : !!raw.value;
        }
      } else if (action !== "view" &&
          action !== "collections") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var counts = { bookmarked: 0, visited: 0,
        notes: 0 };
      Object.keys(marks).forEach(function (id) {
        if (marks[id].bookmarked)
          counts.bookmarked++;
        if (marks[id].visited) counts.visited++;
        if (marks[id].note) counts.notes++;
      });
      return { ok: true, action: action,
        event: event ? eventView(event) : null,
        counts: counts,
        bookmarked: catalog().filter(
          function (e) {
            return marks[e.id] &&
              marks[e.id].bookmarked;
          }).map(eventView),
        intents: [{ type: "hist-atlas",
          action: action,
          eventId: event ? event.id : null,
          bookmarked: counts.bookmarked,
          atMs: num(raw.nowMs) }] };
    }
    // timelineOp: returns the timeline op.
    function timelineOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "layout";
      stats.timelineOps++;
      var events = filterEvents(raw);
      var result = { ok: true, action: action,
        events: events.length };
      if (action === "layout") {
        // Greedy interval lanes: each event takes
        // the first lane whose last event ended
        // (plus a label gap) before it starts.
        var from = num(raw.fromYear) === null
          ? (events.length ? events[0].year : 0)
          : raw.fromYear;
        var to = num(raw.toYear) === null
          ? (events.length
              ? events[events.length - 1].endYear
              : 1) : raw.toYear;
        if (to <= from) to = from + 1;
        var gap = Math.max(1,
          Math.round((to - from) * 0.02));
        var laneEnds = [];
        result.fromYear = from;
        result.toYear = to;
        result.items = events.map(function (e) {
          var lane = -1;
          for (var i = 0; i < laneEnds.length; i++)
            if (laneEnds[i] + gap <= e.year) {
              lane = i; break;
            }
          if (lane < 0) {
            if (laneEnds.length >= MAX_LANES)
              lane = MAX_LANES - 1;
            else {
              lane = laneEnds.length;
              laneEnds.push(e.endYear);
            }
          }
          laneEnds[lane] = Math.max(
            laneEnds[lane], e.endYear);
          var view = eventView(e);
          view.lane = lane;
          view.xPermille = Math.round(1000 *
            clamp((e.year - from) / (to - from),
              0, 1));
          view.widthPermille = Math.max(2,
            Math.round(1000 * (e.endYear - e.year) /
              (to - from)));
          return view;
        });
        result.lanes = laneEnds.length;
      } else if (action === "density") {
        var buckets = {};
        events.forEach(function (e) {
          var century = Math.floor(e.year / 100) *
            100;
          buckets[century] =
            (buckets[century] || 0) + 1;
        });
        result.centuries = Object.keys(buckets)
          .map(Number).sort(function (a, b) {
            return a - b;
          }).map(function (c) {
            return { centuryStart: c,
              label: yearLabel(c, false),
              events: buckets[c] };
          });
        var eras = {};
        events.forEach(function (e) {
          var era = eraOf(e.year);
          eras[era] = (eras[era] || 0) + 1;
        });
        result.eras = eras;
      } else if (action === "contemporaries") {
        var target = findEvent(raw.eventId ||
          raw.id);
        if (!target)
          return invalid("unknown-event",
            raw.eventId, raw.nowMs);
        var windowYears = intIn(raw.windowYears,
          0, 10000, 50);
        result.event = eventView(target);
        result.contemporaries = catalog()
          .filter(function (e) {
            return e !== target &&
              e.year <= target.endYear +
                windowYears &&
              e.endYear >= target.year -
                windowYears;
          }).map(eventView);
      } else if (action === "gaps") {
        var gaps = [];
        for (var i = 1; i < events.length; i++) {
          var years = events[i].year -
            events[i - 1].endYear;
          if (years > 0)
            gaps.push({ afterId: events[i - 1].id,
              beforeId: events[i].id,
              years: years });
        }
        gaps.sort(function (a, b) {
          return b.years - a.years;
        });
        result.gaps = gaps.slice(0, 10);
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "hist-timeline",
        action: action, events: events.length,
        lanes: result.lanes || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // tourView: returns the tour view.
    function tourView() {
      if (!tour) return null;
      var current = tour.index < tour.eventIds.length
        ? findEvent(tour.eventIds[tour.index])
        : null;
      return { title: tour.title, state: tour.state,
        index: tour.index,
        total: tour.eventIds.length,
        current: current ? eventView(current)
          : null,
        visited: tour.visited.slice() };
    }
    // tourOp: returns the tour op.
    function tourOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.tourOps++;
      if (action === "create" ||
          action === "start") {
        var stops = Array.isArray(raw.eventIds)
          ? raw.eventIds : null;
        var chosen;
        if (stops) {
          chosen = [];
          for (var i = 0; i < stops.length &&
              chosen.length < MAX_TOUR; i++) {
            var e = findEvent(stops[i]);
            if (!e)
              return invalid("unknown-event",
                stops[i], raw.nowMs);
            chosen.push(e);
          }
        } else {
          chosen = filterEvents(raw)
            .slice(0, MAX_TOUR);
        }
        if (!chosen.length)
          return invalid("empty-tour", action,
            raw.nowMs);
        chosen.sort(function (a, b) {
          return a.year - b.year;
        });
        tour = { title: cleanText(raw.title, 64) ||
            "Timeline tour",
          eventIds: chosen.map(function (e) {
            return e.id;
          }),
          index: 0, visited: [],
          state: action === "start"
            ? "active" : "ready",
          lastTickMs: num(raw.nowMs) };
      } else if (action === "next" ||
          action === "previous") {
        if (!tour || tour.state === "finished")
          return invalid("no-active-tour", action,
            raw.nowMs);
        if (action === "next") {
          var cur = tour.eventIds[tour.index];
          if (cur &&
              tour.visited.indexOf(cur) < 0)
            tour.visited.push(cur);
          tour.index++;
          if (tour.index >= tour.eventIds.length)
            tour.state = "finished";
          else tour.state = "active";
        } else {
          tour.index = Math.max(0, tour.index - 1);
          tour.state = "active";
        }
        tour.lastTickMs = num(raw.nowMs);
      } else if (action === "pause" ||
          action === "resume") {
        if (!tour)
          return invalid("no-active-tour", action,
            raw.nowMs);
        if (tour.state !== "finished")
          tour.state = action === "pause"
            ? "paused" : "active";
      } else if (action !== "view") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var view = tourView();
      return { ok: true, action: action,
        tour: view,
        intents: [{ type: "hist-tour",
          action: action,
          state: view ? view.state : null,
          index: view ? view.index : null,
          total: view ? view.total : 0,
          atMs: num(raw.nowMs) }] };
    }
    // exportHist: exports the hist.
    function exportHist(raw) {
      raw = isObj(raw) ? raw : {};
      var format = cleanText(raw.format, 16) ||
        "summary";
      if (["summary", "csv", "json"]
          .indexOf(format) < 0)
        return invalid("unknown-format", format,
          raw.nowMs);
      stats.exports++;
      var events = filterEvents(raw);
      var text;
      if (format === "csv") {
        text = "year,endYear,title,region," +
          "category,significance\n" +
          events.map(function (e) {
            return [e.year, e.endYear,
              '"' + e.title.replace(/"/g, '""') +
                '"', e.region, e.category,
              e.significance].join(",");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({
          events: events.map(eventView) });
      } else {
        text = "history timeline: " +
          events.length + " events, " +
          (events.length
            ? yearLabel(events[0].year, false) +
              " to " + yearLabel(
                events[events.length - 1].endYear,
                false) : "empty");
      }
      return { ok: true, format: format,
        text: text,
        intents: [{ type: "hist-export",
          format: format, events: events.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: history timeline atlas surface descriptor/view.
    function view() {
      var all = catalog();
      return { events: all.length,
        builtin: EVENTS.length,
        custom: custom.length,
        fromYear: all.length ? all[0].year : null,
        toYear: all.length
          ? all[all.length - 1].endYear : null,
        tour: tourView(),
        caps: { custom: MAX_CUSTOM,
          notes: MAX_NOTES, tour: MAX_TOUR,
          lanes: MAX_LANES } };
    }
    return {
      eventOp: eventOp, atlasOp: atlasOp,
      timelineOp: timelineOp, tourOp: tourOp,
      exportHist: exportHist, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          custom: clone(custom),
          marks: clone(marks),
          tour: tour ? { title: tour.title,
            eventIds: tour.eventIds.slice(),
            index: tour.index,
            visited: tour.visited.slice(),
            state: tour.state === "active"
              ? "paused" : tour.state,
            wasActive: tour.state === "active" }
            : null,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.custom) ||
            snap.custom.length > MAX_CUSTOM)
          return { ok: false,
            error: "bad-snapshot" };
        custom = [];
        snap.custom.forEach(function (raw) {
          if (isObj(raw) && cleanText(raw.title, 96) &&
              num(raw.year) !== null)
            custom.push({ id: slug(raw.id) ||
                slug(raw.title),
              title: cleanText(raw.title, 96),
              year: Math.floor(raw.year),
              endYear: Math.max(
                Math.floor(raw.year),
                Math.floor(num(raw.endYear) ||
                  raw.year)),
              region: cleanText(raw.region, 48) ||
                "Unspecified",
              category: cleanText(raw.category, 48) ||
                "general",
              significance: intIn(raw.significance,
                1, 5, 3),
              tags: Array.isArray(raw.tags)
                ? raw.tags.slice(0, 8) : [],
              circa: !!raw.circa, builtin: false,
              snapshotData: false });
        });
        marks = isObj(snap.marks)
          ? clone(snap.marks) : {};
        tour = null;
        var tourPaused = false;
        if (isObj(snap.tour) &&
            Array.isArray(snap.tour.eventIds) &&
            snap.tour.eventIds.length &&
            snap.tour.eventIds.length <= MAX_TOUR) {
          var ids = snap.tour.eventIds.filter(
            function (id) {
              return !!findEvent(id);
            });
          if (ids.length) {
            tour = { title: cleanText(
                snap.tour.title, 64) ||
                "Timeline tour",
              eventIds: ids,
              index: intIn(snap.tour.index, 0,
                ids.length, 0),
              visited: Array.isArray(
                snap.tour.visited)
                ? snap.tour.visited.slice() : [],
              state: snap.tour.state === "finished"
                ? "finished" : "paused",
              lastTickMs: null };
            tourPaused = tour.state === "paused";
          }
        }
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, custom: custom.length,
          tourPaused: tourPaused,
          events: catalog().length };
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
  return { createHistoryTimelineAtlas:
    createHistoryTimelineAtlas };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = HistoryTimelineAtlas;
if (typeof globalThis !== "undefined")
  globalThis.HistoryTimelineAtlas =
    HistoryTimelineAtlas;
