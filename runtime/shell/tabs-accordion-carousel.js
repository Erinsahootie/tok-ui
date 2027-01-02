// Tabs / accordion / carousel model
// (tok-ui 0.99.40): pure JS, ES5, require()s
// nothing. Three disclosure widgets as data in
// one model: tab groups (automatic/manual
// activation, orientation-aware arrow keys,
// closable tabs with nearest-survivor selection,
// reorder), accordions (single-open or multiple,
// collapsible or one-always-open), and carousels
// (loop or clamp, caller-clock autoplay that
// pauses on hover/focus/hidden/reduced-motion,
// swipe threshold). The host paints panels and
// executes tab-close; slide/tab content stays
// the host's. Focus, hover and autoplay timers
// never snapshot; definitions and selection do.
var TabsAccordionCarousel = (function () {
  var MAX_GROUPS = 16, MAX_TABS = 32,
    MAX_SECTIONS = 32, MAX_SLIDES = 64;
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
  // cleanRows: returns the clean rows.
  function cleanRows(raw, cap, extra) {
    if (!Array.isArray(raw) || !raw.length ||
        raw.length > cap) return null;
    var out = [], seen = Object.create(null);
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (!isObj(r) || !ID_RE.test(r.id || "") ||
          seen[r.id] || !cleanText(r.label, 64))
        return null;
      seen[r.id] = true;
      var row = { id: r.id,
        label: cleanText(r.label, 64),
        disabled: !!r.disabled };
      extra(row, r);
      out.push(row);
    }
    return out;
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  // createTabsAccordionCarousel: creates the tabs accordion carousel
  // model with validated state and intents.
  function createTabsAccordionCarousel(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var tabGroups = [], accordions = [],
      carousels = [];
    var tabById = Object.create(null);
    var accById = Object.create(null);
    var carById = Object.create(null);
    var stats = { selects: 0, closes: 0, moves: 0,
      toggles: 0, advances: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "disclosure-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }

    // ---- tabs ----
    function defineTabs(raw) {
      raw = isObj(raw) ? raw : {};
      var tabs = !hasSecret(raw, 0) && ID_RE.test(raw.id || "")
        ? cleanRows(raw.tabs, MAX_TABS,
            function (row, r) {
              row.badge = cleanText(r.badge, 8);
              row.closable = r.closable === undefined
                ? true : !!r.closable;
              row.icon = typeof r.icon === "string" &&
                ID_RE.test(r.icon) ? r.icon : "";
            })
        : null;
      if (!tabs)
        return invalid("bad-tabs", raw.id, raw.nowMs);
      if (!tabById[raw.id] &&
          tabGroups.length >= MAX_GROUPS)
        return invalid("groups-full", raw.id,
          raw.nowMs);
      var enabled = tabs.filter(function (t) {
        return !t.disabled;
      });
      var selected = null;
      tabs.forEach(function (t) {
        if (t.id === raw.selectedId && !t.disabled)
          selected = t.id;
      });
      if (!selected && enabled.length)
        selected = enabled[0].id;
      var group = { id: raw.id, tabs: tabs,
        selectedId: selected, focusId: selected,
        orientation: raw.orientation === "vertical"
          ? "vertical" : "horizontal",
        activation: raw.activation === "manual"
          ? "manual" : "automatic" };
      if (tabById[raw.id])
        tabGroups = tabGroups.map(function (g) {
          return g.id === raw.id ? group : g;
        });
      else tabGroups.push(group);
      tabById[raw.id] = group;
      return { ok: true, id: raw.id,
        selectedId: selected, intents: [] };
    }
    // selectTab: selects the tab.
    function selectTab(raw, via) {
      raw = isObj(raw) ? raw : {};
      var group = tabById[raw.groupId];
      if (!group)
        return invalid("bad-tabs", raw.groupId,
          raw.nowMs);
      var tab = null;
      group.tabs.forEach(function (t) {
        if (t.id === raw.id) tab = t;
      });
      if (!tab || tab.disabled)
        return invalid("bad-tab", raw.id, raw.nowMs);
      var from = group.selectedId;
      group.selectedId = tab.id;
      group.focusId = tab.id;
      stats.selects++;
      return { ok: true, groupId: group.id,
        id: tab.id, from: from,
        intents: [{ type: "tab-select",
          groupId: group.id, id: tab.id, from: from,
          via: via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // closeTab: closes the tab.
    function closeTab(raw) {
      raw = isObj(raw) ? raw : {};
      var group = tabById[raw.groupId];
      if (!group)
        return invalid("bad-tabs", raw.groupId,
          raw.nowMs);
      var at = -1;
      group.tabs.forEach(function (t, i) {
        if (t.id === raw.id) at = i;
      });
      if (at < 0 || !group.tabs[at].closable)
        return invalid("bad-tab", raw.id, raw.nowMs);
      var wasSelected = group.selectedId === raw.id;
      group.tabs.splice(at, 1);
      stats.closes++;
      var selected = group.selectedId;
      if (wasSelected) {
        // Nearest enabled survivor: right first,
        // then left.
        selected = null;
        for (var i = at; i < group.tabs.length; i++)
          if (!group.tabs[i].disabled) {
            selected = group.tabs[i].id; break;
          }
        if (!selected)
          for (var j = Math.min(at,
                group.tabs.length) - 1; j >= 0; j--)
            if (!group.tabs[j].disabled) {
              selected = group.tabs[j].id; break;
            }
        group.selectedId = selected;
        group.focusId = selected;
      }
      return { ok: true, groupId: group.id,
        id: raw.id, selectedId: group.selectedId,
        remaining: group.tabs.length,
        intents: [{ type: "tab-close",
          groupId: group.id, id: raw.id,
          selectedId: group.selectedId,
          remaining: group.tabs.length,
          atMs: num(raw.nowMs) }] };
    }
    // moveTab: moves the tab.
    function moveTab(raw) {
      raw = isObj(raw) ? raw : {};
      var group = tabById[raw.groupId];
      if (!group)
        return invalid("bad-tabs", raw.groupId,
          raw.nowMs);
      var at = -1;
      group.tabs.forEach(function (t, i) {
        if (t.id === raw.id) at = i;
      });
      var to = num(raw.toIndex);
      if (at < 0 || to === null)
        return invalid("bad-tab", raw.id, raw.nowMs);
      to = clamp(Math.floor(to), 0,
        group.tabs.length - 1);
      var tab = group.tabs.splice(at, 1)[0];
      group.tabs.splice(to, 0, tab);
      stats.moves++;
      return { ok: true, groupId: group.id,
        id: tab.id, fromIndex: at, toIndex: to,
        order: group.tabs.map(function (t) {
          return t.id;
        }),
        intents: [{ type: "tab-move",
          groupId: group.id, id: tab.id,
          fromIndex: at, toIndex: to,
          atMs: num(raw.nowMs) }] };
    }
    // keyTab: returns the key tab.
    function keyTab(raw) {
      raw = isObj(raw) ? raw : {};
      var group = tabById[raw.groupId];
      if (!group)
        return invalid("bad-tabs", raw.groupId,
          raw.nowMs);
      var k = typeof raw.key === "string" ? raw.key : "";
      var rows = group.tabs.filter(function (t) {
        return !t.disabled;
      });
      if (!rows.length)
        return { ok: true, focusId: null, intents: [] };
      var at = 0;
      rows.forEach(function (t, i) {
        if (t.id === group.focusId) at = i;
      });
      var horiz = group.orientation === "horizontal";
      var delta = 0;
      if (k === (horiz ? "right" : "down")) delta = 1;
      else if (k === (horiz ? "left" : "up"))
        delta = -1;
      else if (k === "home") delta = -rows.length;
      else if (k === "end") delta = rows.length;
      else if ((k === "enter" || k === "space") &&
          group.activation === "manual")
        return selectTab({ groupId: group.id,
          id: group.focusId, nowMs: raw.nowMs },
          "keyboard");
      else if (k === "delete")
        return closeTab({ groupId: group.id,
          id: group.focusId, nowMs: raw.nowMs });
      else return invalid("bad-key", k, raw.nowMs);
      var next = clamp(at + delta, 0, rows.length - 1);
      if (delta === 1 || delta === -1)
        next = (at + delta + rows.length) % rows.length;
      group.focusId = rows[next].id;
      if (group.activation === "automatic")
        return selectTab({ groupId: group.id,
          id: group.focusId, nowMs: raw.nowMs },
          "keyboard");
      return { ok: true, groupId: group.id,
        focusId: group.focusId,
        selectedId: group.selectedId, intents: [] };
    }

    // ---- accordion ----
    function defineAccordion(raw) {
      raw = isObj(raw) ? raw : {};
      var sections = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "")
        ? cleanRows(raw.sections, MAX_SECTIONS,
            function (row, r) {
              row.badge = cleanText(r.badge, 8);
            })
        : null;
      if (!sections)
        return invalid("bad-accordion", raw.id,
          raw.nowMs);
      if (!accById[raw.id] &&
          accordions.length >= MAX_GROUPS)
        return invalid("groups-full", raw.id,
          raw.nowMs);
      var mode = raw.mode === "multiple"
        ? "multiple" : "single";
      var collapsible = raw.collapsible === undefined
        ? true : !!raw.collapsible;
      var open = [];
      (Array.isArray(raw.openIds) ? raw.openIds : [])
        .forEach(function (id) {
          var ok = sections.some(function (s) {
            return s.id === id && !s.disabled;
          });
          if (ok && open.indexOf(id) < 0 &&
              (mode === "multiple" || !open.length))
            open.push(id);
        });
      if (!collapsible && !open.length) {
        var first = sections.filter(function (s) {
          return !s.disabled;
        })[0];
        if (first) open = [first.id];
      }
      var acc = { id: raw.id, sections: sections,
        mode: mode, collapsible: collapsible,
        openIds: open, focusId: sections[0].id };
      if (accById[raw.id])
        accordions = accordions.map(function (a) {
          return a.id === raw.id ? acc : a;
        });
      else accordions.push(acc);
      accById[raw.id] = acc;
      return { ok: true, id: raw.id,
        openIds: open.slice(), intents: [] };
    }
    // toggleSection: toggles the section.
    function toggleSection(raw) {
      raw = isObj(raw) ? raw : {};
      var acc = accById[raw.groupId];
      if (!acc)
        return invalid("bad-accordion", raw.groupId,
          raw.nowMs);
      var section = null;
      acc.sections.forEach(function (s) {
        if (s.id === raw.id) section = s;
      });
      if (!section || section.disabled)
        return invalid("bad-section", raw.id,
          raw.nowMs);
      var want = raw.open === undefined
        ? acc.openIds.indexOf(raw.id) < 0
        : !!raw.open;
      var before = acc.openIds.slice();
      if (want) {
        acc.openIds = acc.mode === "single"
          ? [raw.id]
          : before.concat([raw.id]);
      } else {
        if (!acc.collapsible &&
            acc.openIds.length === 1 &&
            acc.openIds[0] === raw.id)
          return { ok: true, groupId: acc.id,
            id: raw.id, open: true, blocked: true,
            openIds: before, intents: [] };
        acc.openIds = before.filter(function (id) {
          return id !== raw.id;
        });
      }
      acc.focusId = raw.id;
      stats.toggles++;
      return { ok: true, groupId: acc.id, id: raw.id,
        open: want, openIds: acc.openIds.slice(),
        intents: [{ type: "accordion-toggle",
          groupId: acc.id, id: raw.id, open: want,
          openIds: acc.openIds.slice(),
          atMs: num(raw.nowMs) }] };
    }
    // keyAccordion: returns the key accordion.
    function keyAccordion(raw) {
      raw = isObj(raw) ? raw : {};
      var acc = accById[raw.groupId];
      if (!acc)
        return invalid("bad-accordion", raw.groupId,
          raw.nowMs);
      var k = typeof raw.key === "string" ? raw.key : "";
      if (k === "enter" || k === "space")
        return toggleSection({ groupId: acc.id,
          id: acc.focusId, nowMs: raw.nowMs });
      var rows = acc.sections.filter(function (s) {
        return !s.disabled;
      });
      if (!rows.length)
        return { ok: true, focusId: null, intents: [] };
      var at = 0;
      rows.forEach(function (s, i) {
        if (s.id === acc.focusId) at = i;
      });
      if (k === "down")
        at = (at + 1) % rows.length;
      else if (k === "up")
        at = (at - 1 + rows.length) % rows.length;
      else if (k === "home") at = 0;
      else if (k === "end") at = rows.length - 1;
      else return invalid("bad-key", k, raw.nowMs);
      acc.focusId = rows[at].id;
      return { ok: true, groupId: acc.id,
        focusId: acc.focusId, intents: [] };
    }

    // ---- carousel ----
    function defineCarousel(raw) {
      raw = isObj(raw) ? raw : {};
      var slides = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "")
        ? cleanRows(raw.slides, MAX_SLIDES,
            function (row, r) {
              row.caption = cleanText(r.caption, 160);
            })
        : null;
      if (!slides)
        return invalid("bad-carousel", raw.id,
          raw.nowMs);
      if (!carById[raw.id] &&
          carousels.length >= MAX_GROUPS)
        return invalid("groups-full", raw.id,
          raw.nowMs);
      var autoplay = num(raw.autoplayMs);
      var car = { id: raw.id, slides: slides,
        index: clamp(Math.floor(num(raw.index) || 0),
          0, slides.length - 1),
        loop: raw.loop === undefined
          ? true : !!raw.loop,
        autoplayMs: autoplay === null ? 0
          : clamp(Math.floor(autoplay), 0, 60000),
        paused: !!raw.paused, hover: false,
        focus: false, hidden: false,
        reducedMotion: !!raw.reducedMotion,
        nextAtMs: null };
      if (carById[raw.id])
        carousels = carousels.map(function (c) {
          return c.id === raw.id ? car : c;
        });
      else carousels.push(car);
      carById[raw.id] = car;
      return { ok: true, id: raw.id,
        index: car.index, intents: [] };
    }
    // carPaused: returns the car paused.
    function carPaused(car) {
      return car.paused || car.hover || car.focus ||
        car.hidden || car.reducedMotion ||
        !car.autoplayMs;
    }
    // goCarousel: returns the go carousel.
    function goCarousel(car, index, via, nowMs) {
      var from = car.index;
      var count = car.slides.length;
      var to = car.loop
        ? ((index % count) + count) % count
        : clamp(index, 0, count - 1);
      car.index = to;
      car.nextAtMs = num(nowMs) === null || !car.autoplayMs
        ? car.nextAtMs : num(nowMs) + car.autoplayMs;
      stats.advances++;
      return { ok: true, groupId: car.id, index: to,
        id: car.slides[to].id, from: from,
        intents: [{ type: "carousel-change",
          groupId: car.id, index: to,
          id: car.slides[to].id, from: from,
          via: via, atMs: num(nowMs) }] };
    }
    // stepCarousel: steps the carousel.
    function stepCarousel(raw, delta, via) {
      raw = isObj(raw) ? raw : {};
      var car = carById[raw.groupId];
      if (!car)
        return invalid("bad-carousel", raw.groupId,
          raw.nowMs);
      return goCarousel(car, car.index + delta,
        via || "program", raw.nowMs);
    }
    // goToSlide: slides the go to.
    function goToSlide(raw) {
      raw = isObj(raw) ? raw : {};
      var car = carById[raw.groupId];
      if (!car)
        return invalid("bad-carousel", raw.groupId,
          raw.nowMs);
      var at = num(raw.index);
      if (at === null && typeof raw.id === "string")
        car.slides.forEach(function (s, i) {
          if (s.id === raw.id) at = i;
        });
      if (at === null)
        return invalid("bad-slide", raw.id, raw.nowMs);
      return goCarousel(car, Math.floor(at),
        "program", raw.nowMs);
    }
    // swipeCarousel: returns the swipe carousel.
    function swipeCarousel(raw) {
      raw = isObj(raw) ? raw : {};
      var car = carById[raw.groupId];
      if (!car)
        return invalid("bad-carousel", raw.groupId,
          raw.nowMs);
      var dx = num(raw.dx);
      if (dx === null)
        return invalid("bad-swipe", null, raw.nowMs);
      if (Math.abs(dx) < 40)
        return { ok: true, groupId: car.id,
          index: car.index, snapped: true,
          intents: [] };
      return goCarousel(car,
        car.index + (dx < 0 ? 1 : -1),
        "swipe", raw.nowMs);
    }
    // setCarouselState: sets the carousel state.
    function setCarouselState(raw) {
      raw = isObj(raw) ? raw : {};
      var car = carById[raw.groupId];
      if (!car)
        return invalid("bad-carousel", raw.groupId,
          raw.nowMs);
      ["paused", "hover", "focus", "hidden",
        "reducedMotion"].forEach(function (k) {
        if (raw[k] !== undefined) car[k] = !!raw[k];
      });
      if (carPaused(car)) car.nextAtMs = null;
      else if (num(raw.nowMs) !== null)
        car.nextAtMs = num(raw.nowMs) + car.autoplayMs;
      return { ok: true, groupId: car.id,
        paused: carPaused(car),
        nextAtMs: car.nextAtMs, intents: [] };
    }
    // tick: advances time-based state to the caller-supplied time.
    function tick(nowMs) {
      var now = num(nowMs);
      if (now === null)
        return { ok: false, error: "bad-clock",
          intents: [] };
      var intents = [];
      carousels.forEach(function (car) {
        if (carPaused(car)) {
          car.nextAtMs = null;
          return;
        }
        if (car.nextAtMs === null) {
          car.nextAtMs = now + car.autoplayMs;
          return;
        }
        if (now >= car.nextAtMs) {
          if (!car.loop &&
              car.index >= car.slides.length - 1) {
            car.nextAtMs = null;
            car.paused = true;
            return;
          }
          var stepped = goCarousel(car, car.index + 1,
            "autoplay", now);
          intents = intents.concat(stepped.intents);
        }
      });
      return { ok: true, intents: intents };
    }

    (Array.isArray(opts.tabGroups) ? opts.tabGroups : [])
      .forEach(function (raw) { defineTabs(raw); });
    (Array.isArray(opts.accordions)
      ? opts.accordions : [])
      .forEach(function (raw) {
        defineAccordion(raw);
      });
    (Array.isArray(opts.carousels) ? opts.carousels : [])
      .forEach(function (raw) {
        defineCarousel(raw);
      });

    // view: builds the read-only view of the current state.
    // UI: tabs accordion carousel surface descriptor/view.
    function view() {
      return { tabGroups: tabGroups.map(function (g) {
          return { id: g.id, tabs: clone(g.tabs),
            selectedId: g.selectedId,
            focusId: g.focusId,
            orientation: g.orientation,
            activation: g.activation };
        }),
        accordions: accordions.map(function (a) {
          return { id: a.id,
            sections: clone(a.sections),
            mode: a.mode,
            collapsible: a.collapsible,
            openIds: a.openIds.slice(),
            focusId: a.focusId };
        }),
        carousels: carousels.map(function (c) {
          return { id: c.id, slides: clone(c.slides),
            index: c.index,
            slideId: c.slides[c.index].id,
            loop: c.loop,
            autoplayMs: c.autoplayMs,
            paused: carPaused(c),
            nextAtMs: c.nextAtMs };
        }),
        stats: { selects: stats.selects,
          closes: stats.closes, moves: stats.moves,
          toggles: stats.toggles,
          advances: stats.advances,
          invalid: stats.invalid } };
    }
    return {
      defineTabs: defineTabs, selectTab: selectTab,
      closeTab: closeTab, moveTab: moveTab,
      keyTab: keyTab,
      defineAccordion: defineAccordion,
      toggleSection: toggleSection,
      keyAccordion: keyAccordion,
      defineCarousel: defineCarousel,
      // nextSlide: slides the next.
      nextSlide: function (raw) {
        return stepCarousel(raw, 1, "program");
      },
      // prevSlide: slides the prev.
      prevSlide: function (raw) {
        return stepCarousel(raw, -1, "program");
      },
      goToSlide: goToSlide,
      swipeCarousel: swipeCarousel,
      setCarouselState: setCarouselState,
      tick: tick, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: tabs accordion carousel surface descriptor/view.
      descriptor: function () {
        var v = view();
        var kids = [];
        v.tabGroups.forEach(function (g) {
          kids.push({ kind: "label",
            label: "Tabs " + g.id });
          g.tabs.slice(0, 12).forEach(function (t) {
            kids.push({ kind: "button",
              id: "tab:" + g.id + ":" + t.id,
              label: (t.id === g.selectedId
                ? "[x] " : "") + t.label,
              icon: t.icon || "star", ghost: true,
              disabled: t.disabled });
          });
        });
        v.accordions.forEach(function (a) {
          kids.push({ kind: "label",
            label: "Accordion " + a.id });
          a.sections.slice(0, 12).forEach(
            function (s) {
              kids.push({ kind: "button",
                id: "accordion:" + a.id + ":" + s.id,
                label: (a.openIds.indexOf(s.id) >= 0
                  ? "v " : "> ") + s.label,
                icon: "star", ghost: true,
                disabled: s.disabled });
            });
        });
        v.carousels.forEach(function (c) {
          kids.push({ kind: "label",
            label: "Carousel " + c.id + ": " +
              c.slides[c.index].label + " (" +
              (c.index + 1) + "/" +
              c.slides.length + ")" });
          kids.push({ kind: "button",
            id: "carousel:" + c.id + ":prev",
            label: "Previous", icon: "star",
            ghost: true });
          kids.push({ kind: "button",
            id: "carousel:" + c.id + ":next",
            label: "Next", icon: "star",
            ghost: true });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No tabs/accordion/carousel" });
        return { kind: "panel",
          id: "tabs-accordion-carousel",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          tabGroups: tabGroups.map(function (g) {
            return { id: g.id, tabs: clone(g.tabs),
              selectedId: g.selectedId,
              orientation: g.orientation,
              activation: g.activation };
          }),
          accordions: accordions.map(function (a) {
            return { id: a.id,
              sections: clone(a.sections),
              mode: a.mode,
              collapsible: a.collapsible,
              openIds: a.openIds.slice() };
          }),
          carousels: carousels.map(function (c) {
            return { id: c.id, slides: clone(c.slides),
              index: c.index, loop: c.loop,
              autoplayMs: c.autoplayMs,
              paused: c.paused,
              reducedMotion: c.reducedMotion };
          }),
          // focus/hover/timers never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.tabGroups) ||
            !Array.isArray(snap.accordions) ||
            !Array.isArray(snap.carousels))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createTabsAccordionCarousel({
          tabGroups: snap.tabGroups,
          accordions: snap.accordions,
          carousels: snap.carousels });
        var fs = fresh.snapshot();
        tabGroups = []; accordions = [];
        carousels = [];
        tabById = Object.create(null);
        accById = Object.create(null);
        carById = Object.create(null);
        fs.tabGroups.forEach(defineTabs);
        fs.accordions.forEach(defineAccordion);
        fs.carousels.forEach(defineCarousel);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          tabGroups: tabGroups.length,
          accordions: accordions.length,
          carousels: carousels.length };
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
  return {
    createTabsAccordionCarousel:
      createTabsAccordionCarousel };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TabsAccordionCarousel;
if (typeof globalThis !== "undefined")
  globalThis.TabsAccordionCarousel =
    TabsAccordionCarousel;
