// Gantt / project timeline model (tok-ui
// 0.99.53): pure JS, ES5, require()s nothing.
// Projects as data: capped tasks/milestones on a
// whole-day grid, finish/start dependencies with
// lag, cycle refusal, auto-schedule cascading,
// critical-path (CPM slack) maths, progress and
// baseline variance, zoom scales and drag
// previews apart from the committed task. Days
// are caller day numbers (days since epoch, UTC);
// no clock is read. Drag and filter never
// snapshot.
var GanttProjectTimeline = (function () {
  var MAX_PROJECTS = 8, MAX_TASKS = 500;
  var MAX_DEPS = 1000, MAX_DURATION = 3650;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var KINDS = { task: 1, milestone: 1 };
  var DEP_KINDS = { fs: 1, ss: 1, ff: 1, sf: 1 };
  var ZOOMS = { day: 32, week: 12, month: 4,
    quarter: 2 };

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
  // int: returns the int.
  function int(v) {
    var n = num(v);
    return n === null ? null : Math.floor(n);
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

  // createGanttProjectTimeline: creates the gantt project timeline model
  // with validated state and intents.
  function createGanttProjectTimeline(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var projects = [];
    var byId = Object.create(null);
    var stats = { added: 0, moves: 0, deps: 0,
      removed: 0, cascaded: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "gantt-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // taskOf: returns the task of.
    function taskOf(p, id) {
      var found = null;
      p.tasks.forEach(function (t) {
        if (t.id === id) found = t;
      });
      return found;
    }
    // endDay: ends the day.
    function endDay(t) {
      return t.startDay + t.durationDays;
    }
    // Earliest start `to` may take given `from`.
    function earliestStart(dep, from, to) {
      if (dep.kind === "ss")
        return from.startDay + dep.lagDays;
      if (dep.kind === "ff")
        return endDay(from) + dep.lagDays -
          to.durationDays;
      if (dep.kind === "sf")
        return from.startDay + dep.lagDays -
          to.durationDays;
      return endDay(from) + dep.lagDays; // fs
    }
    // successors: returns the successors.
    function successors(p, id) {
      return p.deps.filter(function (d) {
        return d.fromId === id;
      });
    }
    // reaches: returns the reaches.
    function reaches(p, fromId, targetId) {
      var seen = Object.create(null), stack = [fromId];
      while (stack.length) {
        var id = stack.pop();
        if (id === targetId) return true;
        if (seen[id]) continue;
        seen[id] = true;
        successors(p, id).forEach(function (d) {
          stack.push(d.toId);
        });
      }
      return false;
    }
    // topo: returns the topo.
    function topo(p) {
      var indeg = Object.create(null), order = [];
      p.tasks.forEach(function (t) { indeg[t.id] = 0; });
      p.deps.forEach(function (d) {
        indeg[d.toId]++;
      });
      var queue = p.tasks.filter(function (t) {
        return indeg[t.id] === 0;
      }).map(function (t) { return t.id; }).sort();
      while (queue.length) {
        var id = queue.shift();
        order.push(id);
        successors(p, id).forEach(function (d) {
          if (--indeg[d.toId] === 0) {
            queue.push(d.toId);
            queue.sort();
          }
        });
      }
      return order;
    }
    // Push successors forward until every dependency
    // holds; returns ids actually shifted, in
    // topological order. Only ever moves later.
    function cascade(p) {
      var shifted = [];
      topo(p).forEach(function (id) {
        var to = taskOf(p, id), need = null;
        p.deps.forEach(function (d) {
          if (d.toId !== id) return;
          var e = earliestStart(d,
            taskOf(p, d.fromId), to);
          if (need === null || e > need) need = e;
        });
        if (need !== null && to.startDay < need) {
          to.startDay = need;
          shifted.push(id);
          stats.cascaded++;
        }
      });
      return shifted;
    }
    // violations: returns the violations.
    function violations(p) {
      var out = [];
      p.deps.forEach(function (d) {
        var from = taskOf(p, d.fromId);
        var to = taskOf(p, d.toId);
        var need = earliestStart(d, from, to);
        if (to.startDay < need)
          out.push({ fromId: d.fromId, toId: d.toId,
            kind: d.kind, lagDays: d.lagDays,
            shortByDays: need - to.startDay });
      });
      return out;
    }
    // CPM: earliest dates from dependencies (roots
    // keep their planned start), latest dates back
    // from the project end; slack 0 is critical.
    function schedule(p) {
      var es = Object.create(null);
      var lf = Object.create(null), end = null;
      topo(p).forEach(function (id) {
        var t = taskOf(p, id), start = t.startDay;
        p.deps.forEach(function (d) {
          if (d.toId !== id) return;
          var ghost = { startDay: es[d.fromId],
            durationDays:
              taskOf(p, d.fromId).durationDays };
          var e = earliestStart(d, ghost, t);
          if (e > start) start = e;
        });
        es[id] = start;
        var ef = start + t.durationDays;
        if (end === null || ef > end) end = ef;
      });
      var order = topo(p).reverse();
      order.forEach(function (id) {
        var t = taskOf(p, id), latest = end;
        successors(p, id).forEach(function (d) {
          var succ = taskOf(p, d.toId);
          var succStart = lf[d.toId] -
            succ.durationDays;
          var bound;
          if (d.kind === "ss")
            bound = succStart - d.lagDays +
              t.durationDays;
          else if (d.kind === "ff")
            bound = lf[d.toId] - d.lagDays;
          else if (d.kind === "sf")
            bound = lf[d.toId] - d.lagDays +
              t.durationDays;
          else bound = succStart - d.lagDays;
          if (bound < latest) latest = bound;
        });
        lf[id] = latest;
      });
      return p.tasks.map(function (t) {
        // slack: returns the slack.
        var slack = (lf[t.id] - t.durationDays) -
          es[t.id];
        return { taskId: t.id,
          earliestStartDay: es[t.id],
          earliestEndDay: es[t.id] + t.durationDays,
          latestStartDay: lf[t.id] - t.durationDays,
          latestEndDay: lf[t.id], slackDays: slack,
          critical: slack === 0 };
      }).sort(function (a, b) {
        return a.earliestStartDay -
          b.earliestStartDay ||
          (a.taskId < b.taskId ? -1 : 1);
      });
    }
    // cleanTask: returns the clean task.
    function cleanTask(raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var title = raw.title !== undefined
        ? cleanText(raw.title, 160) : base.title;
      var kind = raw.kind !== undefined ? raw.kind
        : base.kind || "task";
      var startDay = raw.startDay !== undefined
        ? int(raw.startDay) : base.startDay;
      var duration = raw.durationDays !== undefined
        ? int(raw.durationDays)
        : base.durationDays;
      var progress = raw.progress !== undefined
        ? int(raw.progress)
        : base.progress || 0;
      if (!ID_RE.test(id || "") || !title ||
          !KINDS[kind] || startDay === null ||
          startDay === undefined ||
          progress === null)
        return null;
      if (kind === "milestone") duration = 0;
      else if (duration === null ||
          duration === undefined) duration = 1;
      if (duration < 0 || duration > MAX_DURATION)
        return null;
      var assignee = raw.assigneeId !== undefined
        ? raw.assigneeId : base.assigneeId || null;
      if (assignee !== null &&
          !ID_RE.test(assignee || "")) return null;
      return { id: id, title: title, kind: kind,
        startDay: startDay, durationDays: duration,
        progress: clamp(progress, 0, 100),
        assigneeId: assignee,
        group: cleanText(raw.group !== undefined
          ? raw.group : base.group, 64) };
    }
    // defineProject: projects the define.
    function defineProject(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-project", raw.id,
          raw.nowMs);
      if (!byId[raw.id] &&
          projects.length >= MAX_PROJECTS)
        return invalid("projects-full", raw.id,
          raw.nowMs);
      var p = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        autoSchedule: raw.autoSchedule !== false,
        zoom: ZOOMS[raw.zoom] ? raw.zoom : "week",
        todayDay: int(raw.todayDay),
        tasks: [], deps: [], baseline: null,
        drag: null, filter: null };
      var tasks = Array.isArray(raw.tasks)
        ? raw.tasks : [];
      var deps = Array.isArray(raw.deps)
        ? raw.deps : [];
      if (tasks.length > MAX_TASKS ||
          deps.length > MAX_DEPS)
        return invalid("bad-project", raw.id,
          raw.nowMs);
      for (var i = 0; i < tasks.length; i++) {
        var t = cleanTask(tasks[i], null);
        if (!t || taskOf(p, t.id))
          return invalid("bad-task",
            isObj(tasks[i]) ? tasks[i].id : null,
            raw.nowMs);
        p.tasks.push(t);
      }
      for (var j = 0; j < deps.length; j++) {
        var d = cleanDep(p, deps[j]);
        if (!d || reaches(p, d.toId, d.fromId))
          return invalid("bad-dependency",
            isObj(deps[j]) ? deps[j].toId : null,
            raw.nowMs);
        p.deps.push(d);
      }
      if (isObj(raw.baseline))
        p.baseline = clone(raw.baseline);
      if (p.autoSchedule) cascade(p);
      if (byId[p.id]) {
        for (var k = 0; k < projects.length; k++)
          if (projects[k].id === p.id)
            projects[k] = p;
      } else projects.push(p);
      byId[p.id] = p;
      return { ok: true, id: p.id,
        tasks: p.tasks.length, intents: [] };
    }
    // cleanDep: returns the clean dep.
    function cleanDep(p, raw) {
      raw = isObj(raw) ? raw : {};
      var kind = raw.kind === undefined ? "fs"
        : raw.kind;
      var lag = raw.lagDays === undefined ? 0
        : int(raw.lagDays);
      if (!taskOf(p, raw.fromId) ||
          !taskOf(p, raw.toId) ||
          raw.fromId === raw.toId ||
          !DEP_KINDS[kind] || lag === null ||
          lag < -365 || lag > 3650) return null;
      var dup = p.deps.some(function (d) {
        return d.fromId === raw.fromId &&
          d.toId === raw.toId && d.kind === kind;
      });
      return dup ? null : { fromId: raw.fromId,
        toId: raw.toId, kind: kind, lagDays: lag };
    }
    // projectOf: projects the of.
    function projectOf(raw) {
      return byId[isObj(raw) ? raw.projectId : null];
    }
    // addTask: adds the task.
    function addTask(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p || hasSecret(raw, 0))
        return invalid("bad-project", raw.projectId,
          raw.nowMs);
      var existing = taskOf(p, raw.id);
      var t = cleanTask(raw, existing);
      if (!t) return invalid("bad-task", raw.id,
        raw.nowMs);
      if (!existing && p.tasks.length >= MAX_TASKS)
        return invalid("tasks-full", raw.id,
          raw.nowMs);
      if (existing)
        p.tasks[p.tasks.indexOf(existing)] = t;
      else p.tasks.push(t);
      var shifted = p.autoSchedule ? cascade(p) : [];
      stats.added++;
      return { ok: true, projectId: p.id,
        taskId: t.id, startDay: t.startDay,
        endDay: endDay(t), shifted: shifted,
        intents: [{ type: "gantt-task-add",
          projectId: p.id, taskId: t.id,
          action: ["add", "update"][existing ? 1 : 0],
          startDay: t.startDay, endDay: endDay(t),
          durationDays: t.durationDays,
          progress: t.progress, atMs: num(raw.nowMs) }] };
    }
    // moveTask: moves the task.
    function moveTask(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      var t = p ? taskOf(p, raw.taskId) : null;
      var start = int(raw.startDay);
      if (start === null && t &&
          int(raw.deltaDays) !== null)
        start = t.startDay + int(raw.deltaDays);
      if (!p || !t || start === null)
        return invalid("bad-task", raw.taskId,
          raw.nowMs);
      var from = t.startDay;
      t.startDay = start;
      var shifted = p.autoSchedule ? cascade(p) : [];
      stats.moves++;
      return { ok: true, projectId: p.id,
        taskId: t.id, startDay: t.startDay,
        endDay: endDay(t), shifted: shifted,
        violations: violations(p),
        intents: [{ type: "gantt-task-move",
          projectId: p.id, taskId: t.id,
          startDay: t.startDay, endDay: endDay(t),
          fromStartDay: from,
          fromEndDay: from + t.durationDays,
          shifted: shifted.slice(),
          via: raw.via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // resizeTask: resizes the task.
    function resizeTask(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      var t = p ? taskOf(p, raw.taskId) : null;
      if (!p || !t || t.kind === "milestone")
        return invalid("bad-task", raw.taskId,
          raw.nowMs);
      var duration = int(raw.durationDays);
      if (duration === null &&
          int(raw.endDay) !== null)
        duration = int(raw.endDay) - t.startDay;
      if (duration === null || duration < 1 ||
          duration > MAX_DURATION)
        return invalid("bad-task", raw.taskId,
          raw.nowMs);
      var fromEnd = endDay(t);
      t.durationDays = duration;
      var shifted = p.autoSchedule ? cascade(p) : [];
      stats.moves++;
      return { ok: true, projectId: p.id,
        taskId: t.id, startDay: t.startDay,
        endDay: endDay(t), shifted: shifted,
        intents: [{ type: "gantt-task-move",
          projectId: p.id, taskId: t.id,
          startDay: t.startDay, endDay: endDay(t),
          fromStartDay: t.startDay,
          fromEndDay: fromEnd,
          shifted: shifted.slice(),
          via: raw.via || "resize",
          atMs: num(raw.nowMs) }] };
    }
    // setProgress: sets the progress.
    function setProgress(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      var t = p ? taskOf(p, raw.taskId) : null;
      var progress = int(raw.progress);
      if (!p || !t || progress === null)
        return invalid("bad-task", raw.taskId,
          raw.nowMs);
      var from = t.progress;
      t.progress = clamp(progress, 0, 100);
      var total = 0, done = 0;
      p.tasks.forEach(function (x) {
        var w = Math.max(1, x.durationDays);
        total += w;
        done += w * x.progress;
      });
      var projectProgress = total
        ? Math.round(done / total) : 0;
      return { ok: true, projectId: p.id,
        taskId: t.id, progress: t.progress,
        projectProgress: projectProgress,
        intents: [{ type: "gantt-progress",
          projectId: p.id, taskId: t.id,
          progress: t.progress, from: from,
          projectProgress: projectProgress,
          atMs: num(raw.nowMs) }] };
    }
    // addDependency: adds the dependency.
    function addDependency(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p) return invalid("bad-project",
        raw.projectId, raw.nowMs);
      var d = cleanDep(p, raw);
      if (!d) return invalid("bad-dependency",
        raw.toId, raw.nowMs);
      if (reaches(p, d.toId, d.fromId))
        return invalid("dependency-cycle", d.toId,
          raw.nowMs);
      if (p.deps.length >= MAX_DEPS)
        return invalid("deps-full", d.toId,
          raw.nowMs);
      p.deps.push(d);
      var shifted = p.autoSchedule ? cascade(p) : [];
      stats.deps++;
      return { ok: true, projectId: p.id,
        fromId: d.fromId, toId: d.toId,
        shifted: shifted, violations: violations(p),
        intents: [{ type: "gantt-dependency",
          projectId: p.id, fromId: d.fromId,
          toId: d.toId, action: "add",
          lagDays: d.lagDays, atMs: num(raw.nowMs) }] };
    }
    // removeDependency: removes the dependency.
    function removeDependency(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p) return invalid("bad-project",
        raw.projectId, raw.nowMs);
      var kind = raw.kind || "fs";
      var at = -1;
      p.deps.forEach(function (d, i) {
        if (d.fromId === raw.fromId &&
            d.toId === raw.toId && d.kind === kind)
          at = i;
      });
      if (at < 0) return invalid("bad-dependency",
        raw.toId, raw.nowMs);
      var d = p.deps[at];
      p.deps.splice(at, 1);
      stats.deps++;
      return { ok: true, projectId: p.id,
        intents: [{ type: "gantt-dependency",
          projectId: p.id, fromId: d.fromId,
          toId: d.toId, action: "remove",
          lagDays: d.lagDays, atMs: num(raw.nowMs) }] };
    }
    // removeTask: removes the task.
    function removeTask(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      var t = p ? taskOf(p, raw.taskId) : null;
      if (!p || !t) return invalid("bad-task",
        raw.taskId, raw.nowMs);
      var before = p.deps.length;
      p.deps = p.deps.filter(function (d) {
        return d.fromId !== t.id && d.toId !== t.id;
      });
      p.tasks.splice(p.tasks.indexOf(t), 1);
      if (p.drag && p.drag.taskId === t.id)
        p.drag = null;
      stats.removed++;
      return { ok: true, projectId: p.id,
        taskId: t.id,
        removedDeps: before - p.deps.length,
        intents: [{ type: "gantt-task-remove",
          projectId: p.id, taskId: t.id,
          removedDeps: before - p.deps.length,
          atMs: num(raw.nowMs) }] };
    }
    // setBaseline: sets the baseline.
    function setBaseline(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p) return invalid("bad-project",
        raw.projectId, raw.nowMs);
      p.baseline = {};
      p.tasks.forEach(function (t) {
        p.baseline[t.id] = { startDay: t.startDay,
          endDay: endDay(t) };
      });
      return { ok: true, projectId: p.id,
        tasks: p.tasks.length, intents: [] };
    }
    // setView: sets the view.
    function setView(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p) return invalid("bad-project",
        raw.projectId, raw.nowMs);
      if (ZOOMS[raw.zoom]) p.zoom = raw.zoom;
      if (int(raw.todayDay) !== null)
        p.todayDay = int(raw.todayDay);
      if (raw.autoSchedule !== undefined)
        p.autoSchedule = !!raw.autoSchedule;
      return { ok: true, projectId: p.id,
        zoom: p.zoom, pxPerDay: ZOOMS[p.zoom],
        todayDay: p.todayDay, intents: [] };
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p) return invalid("bad-project",
        raw.projectId, raw.nowMs);
      p.filter = raw.clear ? null : {
        query: cleanText(raw.query, 64).toLowerCase(),
        assigneeId: ID_RE.test(raw.assigneeId || "")
          ? raw.assigneeId : null,
        criticalOnly: !!raw.criticalOnly };
      return { ok: true, projectId: p.id,
        filter: clone(p.filter), intents: [] };
    }
    // beginDrag: begins the drag.
    function beginDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      var t = p ? taskOf(p, raw.taskId) : null;
      if (!p || !t) return invalid("bad-task",
        raw.taskId, raw.nowMs);
      p.drag = { taskId: t.id,
        mode: raw.mode === "resize" ? "resize"
          : "move",
        startDay: t.startDay, endDay: endDay(t) };
      return { ok: true, projectId: p.id,
        drag: clone(p.drag), intents: [] };
    }
    // updateDrag: updates the drag.
    function updateDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p || !p.drag) return invalid("bad-task",
        raw.projectId, raw.nowMs);
      var t = taskOf(p, p.drag.taskId);
      if (p.drag.mode === "move" &&
          int(raw.startDay) !== null) {
        p.drag.startDay = int(raw.startDay);
        p.drag.endDay = p.drag.startDay +
          t.durationDays;
      } else if (p.drag.mode === "resize" &&
          int(raw.endDay) !== null) {
        p.drag.endDay = Math.max(p.drag.startDay + 1,
          int(raw.endDay));
      }
      return { ok: true, projectId: p.id,
        drag: clone(p.drag), intents: [] };
    }
    // dropTask: handles dropping the task.
    function dropTask(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p || !p.drag) return invalid("bad-task",
        raw.projectId, raw.nowMs);
      var drag = p.drag;
      p.drag = null;
      if (drag.mode === "resize")
        return resizeTask({ projectId: p.id,
          taskId: drag.taskId, endDay: drag.endDay,
          via: "drag", nowMs: raw.nowMs });
      return moveTask({ projectId: p.id,
        taskId: drag.taskId, startDay: drag.startDay,
        via: "drag", nowMs: raw.nowMs });
    }
    // cancelDrag: cancels the drag.
    function cancelDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var p = projectOf(raw);
      if (!p) return invalid("bad-project",
        raw.projectId, raw.nowMs);
      var had = !!p.drag;
      p.drag = null;
      return { ok: true, projectId: p.id,
        cancelled: had, intents: [] };
    }
    // projectView: projects the view.
    function projectView(p) {
      var sched = schedule(p);
      var crit = Object.create(null);
      sched.forEach(function (s) {
        crit[s.taskId] = s;
      });
      var start = null, end = null, total = 0;
      var done = 0;
      p.tasks.forEach(function (t) {
        if (start === null || t.startDay < start)
          start = t.startDay;
        if (end === null || endDay(t) > end)
          end = endDay(t);
        var w = Math.max(1, t.durationDays);
        total += w;
        done += w * t.progress;
      });
      var tasks = p.tasks.filter(function (t) {
        if (!p.filter) return true;
        if (p.filter.assigneeId &&
            t.assigneeId !== p.filter.assigneeId)
          return false;
        if (p.filter.criticalOnly &&
            !crit[t.id].critical) return false;
        if (p.filter.query &&
            t.title.toLowerCase().indexOf(
              p.filter.query) < 0) return false;
        return true;
      }).map(function (t) {
        var base = p.baseline && p.baseline[t.id]
          ? p.baseline[t.id] : null;
        var elapsed = p.todayDay === null ? null
          : clamp((p.todayDay - t.startDay) /
              Math.max(1, t.durationDays), 0, 1);
        return { id: t.id, title: t.title,
          kind: t.kind, startDay: t.startDay,
          endDay: endDay(t),
          durationDays: t.durationDays,
          progress: t.progress,
          assigneeId: t.assigneeId, group: t.group,
          critical: crit[t.id].critical,
          slackDays: crit[t.id].slackDays,
          overdue: p.todayDay !== null &&
            endDay(t) < p.todayDay &&
            t.progress < 100,
          atRisk: elapsed !== null &&
            t.progress < elapsed * 100 - 10 &&
            t.progress < 100,
          baselineStartDay: base ? base.startDay
            : null,
          baselineEndDay: base ? base.endDay : null,
          startVarianceDays: base
            ? t.startDay - base.startDay : null,
          endVarianceDays: base
            ? endDay(t) - base.endDay : null,
          xPx: start === null ? 0
            : (t.startDay - start) * ZOOMS[p.zoom],
          widthPx: Math.max(ZOOMS[p.zoom],
            t.durationDays * ZOOMS[p.zoom]) };
      }).sort(function (a, b) {
        return a.startDay - b.startDay ||
          a.endDay - b.endDay ||
          (a.id < b.id ? -1 : 1);
      });
      return { id: p.id, label: p.label,
        autoSchedule: p.autoSchedule, zoom: p.zoom,
        pxPerDay: ZOOMS[p.zoom],
        todayDay: p.todayDay, startDay: start,
        endDay: end,
        spanDays: start === null ? 0 : end - start,
        progress: total ? Math.round(done / total)
          : 0,
        totalTasks: p.tasks.length, tasks: tasks,
        deps: clone(p.deps),
        criticalPath: sched.filter(function (s) {
          return s.critical;
        }).map(function (s) { return s.taskId; }),
        schedule: sched, violations: violations(p),
        filter: clone(p.filter), drag: clone(p.drag) };
    }

    (Array.isArray(opts.projects)
      ? opts.projects : []).forEach(defineProject);

    // view: builds the read-only view of the current state.
    // UI: gantt project timeline surface descriptor/view.
    function view() {
      return { projects: projects.map(projectView),
        stats: clone(stats) };
    }
    return {
      defineProject: defineProject,
      addTask: addTask, updateTask: addTask,
      moveTask: moveTask, resizeTask: resizeTask,
      setProgress: setProgress,
      addDependency: addDependency,
      removeDependency: removeDependency,
      removeTask: removeTask,
      setBaseline: setBaseline, setView: setView,
      setFilter: setFilter, beginDrag: beginDrag,
      updateDrag: updateDrag, dropTask: dropTask,
      cancelDrag: cancelDrag,
      // criticalPath: returns the critical path.
      criticalPath: function (raw) {
        var p = projectOf(isObj(raw) ? raw : {});
        return p ? projectView(p).criticalPath : [];
      },
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: gantt project timeline surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().projects.forEach(function (p) {
          kids.push({ kind: "label",
            label: p.label + ": " + p.totalTasks +
              " tasks, " + p.progress + "% done" });
          p.tasks.slice(0, 8).forEach(function (t) {
            kids.push({ kind: "button",
              id: "task:" + p.id + ":" + t.id,
              label: t.title, icon: "star",
              ghost: true });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No projects" });
        return { kind: "panel",
          id: "gantt-project-timeline",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          projects: projects.map(function (p) {
            return { id: p.id, label: p.label,
              autoSchedule: p.autoSchedule,
              zoom: p.zoom, todayDay: p.todayDay,
              tasks: clone(p.tasks),
              deps: clone(p.deps),
              baseline: clone(p.baseline) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.projects))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createGanttProjectTimeline();
        snap.projects.slice(0, MAX_PROJECTS)
          .forEach(function (p) {
            if (isObj(p)) fresh.defineProject(p);
          });
        var fs = fresh.snapshot();
        projects = [];
        byId = Object.create(null);
        fs.projects.forEach(function (p) {
          defineProject(p);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, projects: projects.length };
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
  return { createGanttProjectTimeline:
    createGanttProjectTimeline };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GanttProjectTimeline;
if (typeof globalThis !== "undefined")
  globalThis.GanttProjectTimeline =
    GanttProjectTimeline;
