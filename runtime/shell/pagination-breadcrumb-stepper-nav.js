// Pagination / breadcrumb / stepper-nav model
// (tok-ui 0.99.44): pure JS, ES5, require()s
// nothing. Three navigation widgets as data in
// one model: pagination (deterministic page
// window with boundary/sibling counts and
// ellipses, page-size change anchored on the
// first visible item), breadcrumbs (capped trail,
// middle truncation, append/pop/replace, current
// crumb never navigates), and stepper navigation
// (pending/active/complete/error/skipped steps,
// linear mode blocks skipping ahead and blocks
// next past an incomplete required step, finish
// announced once). The host routes; this model
// only decides where "here" is. Focus never
// snapshots.
var PaginationBreadcrumbStepperNav = (function () {
  var MAX_EACH = 16, MAX_CRUMBS = 32;
  var MAX_STEPS = 32, MAX_PAGES = 1000000;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var STEP_STATUSES = { pending: 1, active: 1,
    complete: 1, error: 1, skipped: 1 };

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
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // Route hrefs: root-relative or plain relative,
  // no scheme, no parent hops, no secret query.
  function cleanHref(v) {
    if (v === undefined || v === null || v === "")
      return "";
    if (typeof v !== "string" || v.length > 512 ||
        /[\u0000-\u0020\u007f\\]/.test(v) ||
        v.indexOf("..") >= 0 ||
        /^[a-z][a-z0-9+.-]*:/i.test(v) ||
        v.slice(0, 2) === "//" ||
        /[?&](token|key|secret|password)=/i.test(v))
      return null;
    return v;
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
      if (extra(row, r) === false) return null;
      out.push(row);
    }
    return out;
  }

  // createPaginationBreadcrumbStepperNav: creates the pagination
  // breadcrumb stepper nav model with validated state and intents.
  function createPaginationBreadcrumbStepperNav(
      opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var pagers = [], trails = [], steppers = [];
    var pagerById = Object.create(null);
    var trailById = Object.create(null);
    var stepperById = Object.create(null);
    var stats = { pageChanges: 0, navigations: 0,
      stepChanges: 0, blocked: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "navigation-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // upsert: inserts or updates an entry after validation.
    function upsert(list, byId, row) {
      if (byId[row.id]) {
        for (var i = 0; i < list.length; i++)
          if (list[i].id === row.id) list[i] = row;
      } else list.push(row);
      byId[row.id] = row;
    }

    // ---- pagination ----
    function pageCount(r) {
      return Math.max(1, Math.ceil(r.totalItems /
        r.pageSize));
    }
    // definePagination: returns the define pagination.
    function definePagination(raw) {
      raw = isObj(raw) ? raw : {};
      var total = num(raw.totalItems);
      var size = num(raw.pageSize);
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) || total === null ||
          total < 0 || total > MAX_PAGES * 10000)
        return invalid("bad-pagination", raw.id,
          raw.nowMs);
      if (!pagerById[raw.id] &&
          pagers.length >= MAX_EACH)
        return invalid("pagers-full", raw.id,
          raw.nowMs);
      var row = { id: raw.id,
        label: cleanText(raw.label, 64),
        totalItems: Math.floor(total),
        pageSize: size === null ? 20
          : clamp(Math.floor(size), 1, 10000),
        page: 1,
        boundaryCount: clamp(Math.floor(
          num(raw.boundaryCount) === null ? 1
            : raw.boundaryCount), 0, 3),
        siblingCount: clamp(Math.floor(
          num(raw.siblingCount) === null ? 1
            : raw.siblingCount), 0, 5),
        disabled: !!raw.disabled };
      row.page = clamp(Math.floor(num(raw.page) || 1),
        1, pageCount(row));
      upsert(pagers, pagerById, row);
      return { ok: true, id: raw.id, page: row.page,
        pageCount: pageCount(row), intents: [] };
    }
    // Deterministic window: boundary pages, sibling
    // pages around current, one ellipsis per gap;
    // a one-page gap shows the page, not ellipsis.
    function pageWindow(r) {
      var count = pageCount(r), keep = {};
      var i;
      for (i = 1; i <= r.boundaryCount && i <= count;
          i++) keep[i] = true;
      for (i = 0; i < r.boundaryCount; i++)
        if (count - i >= 1) keep[count - i] = true;
      for (i = r.page - r.siblingCount;
          i <= r.page + r.siblingCount; i++)
        if (i >= 1 && i <= count) keep[i] = true;
      keep[1] = true; keep[count] = true;
      keep[r.page] = true;
      var pages = Object.keys(keep).map(Number)
        .sort(function (a, b) { return a - b; });
      var out = [], prev = 0;
      pages.forEach(function (p) {
        if (prev && p - prev === 2)
          out.push(prev + 1);
        else if (prev && p - prev > 2)
          out.push("ellipsis");
        out.push(p);
        prev = p;
      });
      return out;
    }
    // pagerView: returns the pager view.
    function pagerView(r) {
      var count = pageCount(r);
      var start = r.totalItems === 0 ? 0
        : (r.page - 1) * r.pageSize + 1;
      var end = Math.min(r.totalItems,
        r.page * r.pageSize);
      return { id: r.id, label: r.label,
        totalItems: r.totalItems,
        pageSize: r.pageSize, page: r.page,
        pageCount: count, window: pageWindow(r),
        rangeStart: start, rangeEnd: end,
        canPrev: r.page > 1 && !r.disabled,
        canNext: r.page < count && !r.disabled,
        boundaryCount: r.boundaryCount,
        siblingCount: r.siblingCount,
        disabled: r.disabled };
    }
    // goPage: returns the go page.
    function goPage(raw, via) {
      raw = isObj(raw) ? raw : {};
      var row = pagerById[raw.id];
      if (!row || row.disabled)
        return invalid("bad-pagination", raw.id,
          raw.nowMs);
      var count = pageCount(row);
      var want = null;
      if (raw.action === "next") want = row.page + 1;
      else if (raw.action === "prev")
        want = row.page - 1;
      else if (raw.action === "first") want = 1;
      else if (raw.action === "last") want = count;
      else if (num(raw.page) !== null)
        want = Math.floor(raw.page);
      if (want === null)
        return invalid("bad-page", raw.action,
          raw.nowMs);
      var from = row.page;
      row.page = clamp(want, 1, count);
      var view = pagerView(row);
      stats.pageChanges++;
      return { ok: true, id: row.id, page: row.page,
        pageCount: count, window: view.window,
        intents: [{ type: "pagination-change",
          id: row.id, page: row.page, from: from,
          pageCount: count, pageSize: row.pageSize,
          totalItems: row.totalItems,
          rangeStart: view.rangeStart,
          rangeEnd: view.rangeEnd,
          via: via || raw.action || "program",
          atMs: num(raw.nowMs) }] };
    }
    // keyPagination: returns the key pagination.
    function keyPagination(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.key === "right" ? "next"
        : raw.key === "left" ? "prev"
        : raw.key === "home" ? "first"
        : raw.key === "end" ? "last" : null;
      if (!action)
        return invalid("bad-key", raw.key, raw.nowMs);
      return goPage({ id: raw.id, action: action,
        nowMs: raw.nowMs }, "keyboard");
    }
    // setPagination: sets the pagination.
    function setPagination(raw) {
      raw = isObj(raw) ? raw : {};
      var row = pagerById[raw.id];
      if (!row)
        return invalid("bad-pagination", raw.id,
          raw.nowMs);
      if (num(raw.totalItems) !== null) {
        if (raw.totalItems < 0)
          return invalid("bad-pagination", raw.id,
            raw.nowMs);
        row.totalItems = Math.floor(raw.totalItems);
      }
      if (num(raw.pageSize) !== null) {
        // Anchor on the first visible item so the
        // reader does not lose their place.
        var first = (row.page - 1) * row.pageSize;
        row.pageSize = clamp(
          Math.floor(raw.pageSize), 1, 10000);
        row.page = Math.floor(first / row.pageSize) + 1;
      }
      row.page = clamp(row.page, 1, pageCount(row));
      return goPage({ id: row.id, page: row.page,
        nowMs: raw.nowMs }, "resize");
    }

    // ---- breadcrumb ----
    function defineBreadcrumb(raw) {
      raw = isObj(raw) ? raw : {};
      var crumbs = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "")
        ? cleanRows(raw.crumbs, MAX_CRUMBS,
            function (row, r) {
              var href = cleanHref(r.href);
              if (href === null) return false;
              row.href = href;
              row.icon = typeof r.icon === "string" &&
                  ID_RE.test(r.icon) ? r.icon : "";
              return true;
            })
        : null;
      if (!crumbs)
        return invalid("bad-breadcrumb", raw.id,
          raw.nowMs);
      if (!trailById[raw.id] &&
          trails.length >= MAX_EACH)
        return invalid("trails-full", raw.id,
          raw.nowMs);
      var maxVisible = num(raw.maxVisible);
      var row = { id: raw.id, crumbs: crumbs,
        maxVisible: maxVisible === null ? 0
          : clamp(Math.floor(maxVisible), 0, MAX_CRUMBS) };
      upsert(trails, trailById, row);
      return { ok: true, id: raw.id,
        crumbs: crumbs.length, intents: [] };
    }
    // trailView: returns the trail view.
    function trailView(r) {
      var crumbs = r.crumbs.map(function (c, i) {
        return { id: c.id, label: c.label,
          href: c.href, icon: c.icon,
          disabled: c.disabled,
          current: i === r.crumbs.length - 1 };
      });
      var shown = crumbs, hidden = [];
      if (r.maxVisible >= 3 &&
          crumbs.length > r.maxVisible) {
        // Keep first + last (maxVisible-2) crumbs;
        // the middle collapses behind one ellipsis.
        var tail = r.maxVisible - 2;
        hidden = crumbs.slice(1,
          crumbs.length - tail);
        shown = [crumbs[0],
          { id: "ellipsis", label: "...",
            href: "", icon: "", disabled: true,
            current: false, ellipsis: true }]
          .concat(crumbs.slice(crumbs.length - tail));
      }
      return { id: r.id, crumbs: crumbs,
        shown: shown, hiddenIds: hidden.map(
          function (c) { return c.id; }),
        currentId: crumbs[crumbs.length - 1].id,
        maxVisible: r.maxVisible };
    }
    // navigateBreadcrumb: navigates to the breadcrumb.
    function navigateBreadcrumb(raw) {
      raw = isObj(raw) ? raw : {};
      var row = trailById[raw.id];
      if (!row)
        return invalid("bad-breadcrumb", raw.id,
          raw.nowMs);
      var at = -1;
      row.crumbs.forEach(function (c, i) {
        if (c.id === raw.crumbId) at = i;
      });
      if (at < 0 || row.crumbs[at].disabled)
        return invalid("bad-crumb", raw.crumbId,
          raw.nowMs);
      if (at === row.crumbs.length - 1)
        return { ok: true, id: row.id,
          crumbId: raw.crumbId, current: true,
          intents: [] };
      var from = row.crumbs[row.crumbs.length - 1].id;
      var crumb = row.crumbs[at];
      // Navigating truncates the trail to the crumb.
      row.crumbs = row.crumbs.slice(0, at + 1);
      stats.navigations++;
      return { ok: true, id: row.id,
        crumbId: crumb.id, href: crumb.href,
        crumbs: row.crumbs.length,
        intents: [{ type: "breadcrumb-navigate",
          id: row.id, crumbId: crumb.id,
          href: crumb.href, from: from,
          depth: row.crumbs.length,
          atMs: num(raw.nowMs) }] };
    }
    // updateBreadcrumb: updates the breadcrumb.
    function updateBreadcrumb(raw) {
      raw = isObj(raw) ? raw : {};
      var row = trailById[raw.id];
      if (!row)
        return invalid("bad-breadcrumb", raw.id,
          raw.nowMs);
      var action = raw.action;
      if (action === "append" || action === "replace") {
        var made = cleanRows([raw.crumb], 1,
          function (r2, src) {
            var href = cleanHref(src.href);
            if (href === null) return false;
            r2.href = href;
            r2.icon = typeof src.icon === "string" &&
                ID_RE.test(src.icon) ? src.icon : "";
            return true;
          });
        if (!made)
          return invalid("bad-crumb",
            isObj(raw.crumb) ? raw.crumb.id : null,
            raw.nowMs);
        var dupe = row.crumbs.some(function (c) {
          return c.id === made[0].id;
        });
        if (action === "append") {
          if (dupe || row.crumbs.length >= MAX_CRUMBS)
            return invalid("bad-crumb", made[0].id,
              raw.nowMs);
          row.crumbs.push(made[0]);
        } else {
          if (dupe && row.crumbs[row.crumbs.length - 1]
              .id !== made[0].id)
            return invalid("bad-crumb", made[0].id,
              raw.nowMs);
          row.crumbs[row.crumbs.length - 1] = made[0];
        }
      } else if (action === "pop") {
        if (row.crumbs.length <= 1)
          return { ok: true, id: row.id,
            crumbs: row.crumbs.length, blocked: true,
            intents: [] };
        row.crumbs.pop();
      } else return invalid("bad-action", action,
        raw.nowMs);
      stats.navigations++;
      return { ok: true, id: row.id, action: action,
        crumbs: row.crumbs.length,
        currentId: row.crumbs[row.crumbs.length - 1].id,
        intents: [{ type: "breadcrumb-change",
          id: row.id, action: action,
          currentId: row.crumbs[row.crumbs.length - 1]
            .id,
          depth: row.crumbs.length,
          atMs: num(raw.nowMs) }] };
    }

    // ---- stepper navigation ----
    function defineStepperNav(raw) {
      raw = isObj(raw) ? raw : {};
      var steps = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "")
        ? cleanRows(raw.steps, MAX_STEPS,
            function (row, r) {
              row.status = STEP_STATUSES[r.status]
                ? r.status : "pending";
              row.optional = !!r.optional;
              row.description = cleanText(
                r.description, 120);
              return true;
            })
        : null;
      if (!steps)
        return invalid("bad-stepper-nav", raw.id,
          raw.nowMs);
      if (!stepperById[raw.id] &&
          steppers.length >= MAX_EACH)
        return invalid("steppers-full", raw.id,
          raw.nowMs);
      var active = -1;
      steps.forEach(function (s, i) {
        if (s.id === raw.activeId && !s.disabled)
          active = i;
      });
      if (active < 0)
        steps.forEach(function (s, i) {
          if (active < 0 && s.status === "active")
            active = i;
        });
      if (active < 0) {
        active = 0;
        while (active < steps.length - 1 &&
            (steps[active].disabled ||
             steps[active].status === "complete" ||
             steps[active].status === "skipped"))
          active++;
      }
      steps.forEach(function (s, i) {
        if (i === active && s.status !== "error")
          s.status = "active";
        else if (s.status === "active")
          s.status = i < active ? "complete"
            : "pending";
      });
      var row = { id: raw.id, steps: steps,
        activeIndex: active,
        linear: raw.linear === undefined ? true
          : !!raw.linear,
        finished: false };
      upsert(steppers, stepperById, row);
      return { ok: true, id: raw.id,
        activeId: steps[active].id, intents: [] };
    }
    // stepperView: returns the stepper view.
    function stepperView(r) {
      return { id: r.id, linear: r.linear,
        activeIndex: r.activeIndex,
        activeId: r.steps[r.activeIndex].id,
        finished: r.finished,
        steps: r.steps.map(function (s, i) {
          return { id: s.id, label: s.label,
            description: s.description,
            status: s.status, optional: s.optional,
            disabled: s.disabled,
            current: i === r.activeIndex,
            reachable: !s.disabled && (!r.linear ||
              i <= r.activeIndex ||
              r.steps.slice(0, i).every(
                function (p) {
                  return p.status === "complete" ||
                    p.status === "skipped" ||
                    p.optional;
                })) };
        }) };
    }
    // blocked: returns the blocked.
    function blocked(row, reason, targetId, nowMs) {
      stats.blocked++;
      return { ok: true, id: row.id, blocked: true,
        reason: reason,
        activeId: row.steps[row.activeIndex].id,
        intents: [{ type: "stepper-nav-blocked",
          id: row.id, reason: reason,
          activeId: row.steps[row.activeIndex].id,
          targetId: targetId || null,
          atMs: num(nowMs) }] };
    }
    // moveStepper: moves the stepper.
    function moveStepper(row, to, via, nowMs,
        finished) {
      var from = row.steps[row.activeIndex].id;
      row.activeIndex = to;
      if (row.steps[to].status !== "error" &&
          row.steps[to].status !== "complete")
        row.steps[to].status = "active";
      stats.stepChanges++;
      return { ok: true, id: row.id,
        activeId: row.steps[to].id,
        activeIndex: to, finished: !!finished,
        intents: [{ type: "stepper-nav-change",
          id: row.id, activeId: row.steps[to].id,
          from: from, activeIndex: to,
          totalSteps: row.steps.length,
          finished: !!finished, via: via,
          atMs: num(nowMs) }] };
    }
    // setStepStatus: sets the step status.
    function setStepStatus(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row)
        return invalid("bad-stepper-nav", raw.id,
          raw.nowMs);
      var step = null;
      row.steps.forEach(function (s) {
        if (s.id === raw.stepId) step = s;
      });
      if (!step || !STEP_STATUSES[raw.status] ||
          raw.status === "active")
        return invalid("bad-step", raw.stepId,
          raw.nowMs);
      step.status = raw.status;
      if (raw.status === "skipped" && !step.optional)
        step.status = "pending";
      stats.stepChanges++;
      return { ok: true, id: row.id, stepId: step.id,
        status: step.status,
        intents: [{ type: "stepper-nav-change",
          id: row.id,
          activeId: row.steps[row.activeIndex].id,
          from: row.steps[row.activeIndex].id,
          activeIndex: row.activeIndex,
          totalSteps: row.steps.length,
          finished: row.finished, via: "status",
          atMs: num(raw.nowMs) }] };
    }
    // goStep: steps the go.
    function goStep(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row)
        return invalid("bad-stepper-nav", raw.id,
          raw.nowMs);
      var action = raw.action;
      var cur = row.steps[row.activeIndex];
      if (action === "next") {
        if (row.linear && !cur.optional &&
            cur.status !== "complete" &&
            cur.status !== "skipped")
          return blocked(row, "step-incomplete",
            null, raw.nowMs);
        var to = row.activeIndex + 1;
        while (to < row.steps.length &&
            row.steps[to].disabled) to++;
        if (to >= row.steps.length) {
          if (row.finished)
            return blocked(row, "already-finished",
              null, raw.nowMs);
          row.finished = true;
          return moveStepper(row, row.activeIndex,
            "next", raw.nowMs, true);
        }
        return moveStepper(row, to, "next",
          raw.nowMs, false);
      }
      if (action === "back") {
        var back = row.activeIndex - 1;
        while (back >= 0 && row.steps[back].disabled)
          back--;
        if (back < 0)
          return blocked(row, "at-start", null,
            raw.nowMs);
        row.finished = false;
        return moveStepper(row, back, "back",
          raw.nowMs, false);
      }
      var at = num(raw.index) === null ? -1
        : Math.floor(raw.index);
      if (typeof raw.stepId === "string")
        row.steps.forEach(function (s, i) {
          if (s.id === raw.stepId) at = i;
        });
      if (at < 0 || at >= row.steps.length ||
          row.steps[at].disabled)
        return invalid("bad-step", raw.stepId,
          raw.nowMs);
      if (row.linear && at > row.activeIndex) {
        var gate = row.steps.slice(0, at)
          .every(function (p) {
            return p.status === "complete" ||
              p.status === "skipped" || p.optional;
          });
        if (!gate)
          return blocked(row, "step-incomplete",
            row.steps[at].id, raw.nowMs);
      }
      row.finished = false;
      return moveStepper(row, at, "goto",
        raw.nowMs, false);
    }
    // keyStepperNav: returns the key stepper nav.
    function keyStepperNav(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.key === "right" ||
          raw.key === "enter" ? "next"
        : raw.key === "left" ? "back" : null;
      if (!action)
        return invalid("bad-key", raw.key, raw.nowMs);
      return goStep({ id: raw.id, action: action,
        nowMs: raw.nowMs });
    }

    (Array.isArray(opts.paginations)
      ? opts.paginations : []).forEach(definePagination);
    (Array.isArray(opts.breadcrumbs)
      ? opts.breadcrumbs : []).forEach(defineBreadcrumb);
    (Array.isArray(opts.stepperNavs)
      ? opts.stepperNavs : []).forEach(defineStepperNav);

    // view: builds the read-only view of the current state.
    // UI: pagination breadcrumb stepper nav surface descriptor/view.
    function view() {
      return { paginations: pagers.map(pagerView),
        breadcrumbs: trails.map(trailView),
        stepperNavs: steppers.map(stepperView),
        stats: { pageChanges: stats.pageChanges,
          navigations: stats.navigations,
          stepChanges: stats.stepChanges,
          blocked: stats.blocked,
          invalid: stats.invalid } };
    }
    return {
      definePagination: definePagination,
      goPage: goPage, keyPagination: keyPagination,
      setPagination: setPagination,
      defineBreadcrumb: defineBreadcrumb,
      navigateBreadcrumb: navigateBreadcrumb,
      updateBreadcrumb: updateBreadcrumb,
      defineStepperNav: defineStepperNav,
      goStep: goStep, setStepStatus: setStepStatus,
      keyStepperNav: keyStepperNav,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: pagination breadcrumb stepper nav surface descriptor/view.
      descriptor: function () {
        var v = view(), kids = [];
        v.paginations.forEach(function (p) {
          kids.push({ kind: "label",
            label: (p.label || p.id) + ": page " +
              p.page + " of " + p.pageCount });
          p.window.slice(0, 12).forEach(function (w) {
            kids.push({ kind: "button",
              id: "page:" + p.id + ":" + w,
              label: w === "ellipsis" ? "..."
                : String(w),
              icon: "star", ghost: true,
              disabled: w === "ellipsis" ||
                w === p.page });
          });
        });
        v.breadcrumbs.forEach(function (b) {
          kids.push({ kind: "label",
            label: b.shown.map(function (c) {
              return c.label;
            }).join(" / ") });
        });
        v.stepperNavs.forEach(function (s) {
          s.steps.slice(0, 12).forEach(function (st) {
            kids.push({ kind: "button",
              id: "step:" + s.id + ":" + st.id,
              label: (st.current ? "[x] " : "") +
                st.label,
              icon: "star", ghost: true,
              disabled: !st.reachable });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No pagination/breadcrumb/stepper" });
        return { kind: "panel",
          id: "pagination-breadcrumb-stepper-nav",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          paginations: pagers.map(function (r) {
            return { id: r.id, label: r.label,
              totalItems: r.totalItems,
              pageSize: r.pageSize, page: r.page,
              boundaryCount: r.boundaryCount,
              siblingCount: r.siblingCount,
              disabled: r.disabled };
          }),
          breadcrumbs: trails.map(function (r) {
            return { id: r.id, crumbs: clone(r.crumbs),
              maxVisible: r.maxVisible };
          }),
          stepperNavs: steppers.map(function (r) {
            return { id: r.id, steps: clone(r.steps),
              activeId: r.steps[r.activeIndex].id,
              linear: r.linear };
          }),
          // focus never snapshots; finished derives
          // from step statuses on restore.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.paginations) ||
            !Array.isArray(snap.breadcrumbs) ||
            !Array.isArray(snap.stepperNavs))
          return { ok: false, error: "bad-snapshot" };
        var fresh =
          createPaginationBreadcrumbStepperNav({
            paginations: snap.paginations,
            breadcrumbs: snap.breadcrumbs,
            stepperNavs: snap.stepperNavs });
        var fs = fresh.snapshot();
        pagers = []; trails = []; steppers = [];
        pagerById = Object.create(null);
        trailById = Object.create(null);
        stepperById = Object.create(null);
        fs.paginations.forEach(definePagination);
        fs.breadcrumbs.forEach(defineBreadcrumb);
        fs.stepperNavs.forEach(defineStepperNav);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, paginations: pagers.length,
          breadcrumbs: trails.length,
          stepperNavs: steppers.length };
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
  return { createPaginationBreadcrumbStepperNav:
    createPaginationBreadcrumbStepperNav };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PaginationBreadcrumbStepperNav;
if (typeof globalThis !== "undefined")
  globalThis.PaginationBreadcrumbStepperNav =
    PaginationBreadcrumbStepperNav;
