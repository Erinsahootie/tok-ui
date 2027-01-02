// Notes/tasks model (rustos UI R22): pure JS, ES5.
// Notes (pin/archive/tags/search) and tasks (due,
// priority, lists, recurrence, reminder tick) with a
// deterministic quick-capture parser. No sync/storage
// claim: the host persists the snapshot and delivers
// {type:"task-reminder"} intents. Caller time,
// validation never throws, caps explicit.
var NotesTasksModel = (function () {
  var MAX_NOTES = 1000, MAX_TASKS = 2000;
  var MAX_ID = 64, MAX_TITLE = 160, MAX_BODY = 20000;
  var MAX_TAGS = 16, MAX_TAG = 32, MAX_LIST = 48;
  var COLORS = ["none", "violet", "blue", "turquoise",
    "red", "amber"];
  var REPEATS = ["none", "daily", "weekly", "monthly"];
  var DAY = 86400000;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // cleanBody: returns control-character-free body text capped in
  // length, or null.
  function cleanBody(s) {
    if (typeof s !== "string") return "";
    return s.replace(/\x00/g, "").slice(0, MAX_BODY);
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
  // cleanTags: returns a cleaned, capped tag list.
  function cleanTags(list) {
    var out = [], i;
    if (!(list instanceof Array)) return out;
    for (i = 0; i < list.length && out.length < MAX_TAGS;
        i++) {
      var t = clean(list[i], MAX_TAG);
      if (t) {
        t = t.toLowerCase().replace(/^#/, "");
        if (t && out.indexOf(t) < 0) out.push(t);
      }
    }
    return out;
  }
  // Next due for a recurring task. Monthly keeps the
  // UTC day-of-month, skipping short months (same rule
  // as the R18 calendar).
  function nextDue(dueMs, repeat) {
    if (repeat === "daily") return dueMs + DAY;
    if (repeat === "weekly") return dueMs + 7 * DAY;
    if (repeat === "monthly") {
      var d = new Date(dueMs);
      var day = d.getUTCDate(), m = d.getUTCMonth(),
        y = d.getUTCFullYear(), guard = 0;
      while (guard++ < 14) {
        m++; if (m > 11) { m = 0; y++; }
        var cand = Date.UTC(y, m, day, d.getUTCHours(),
          d.getUTCMinutes(), d.getUTCSeconds());
        if (new Date(cand).getUTCDate() === day)
          return cand;
      }
      return dueMs + 30 * DAY;
    }
    return null;
  }
  // Quick capture: "Call Beta #family !2 tomorrow",
  // "Ship it +3d", "Water plants !high today".
  // Returns {title, tags, priority, dueMs} — due is
  // end-of-day UTC relative to the caller's nowMs.
  function parseQuick(text, nowMs) {
    var raw = clean(text, MAX_TITLE + 80);
    if (!raw) return null;
    var now = num(nowMs) || 0;
    var dayStart = Math.floor(now / DAY) * DAY;
    var tags = [], priority = 0, dueMs = null;
    var words = raw.split(/\s+/), kept = [], i;
    for (i = 0; i < words.length; i++) {
      var w = words[i], lw = w.toLowerCase();
      var m;
      if (/^#[a-z0-9][a-z0-9_-]*$/i.test(w)) {
        var t = lw.slice(1, MAX_TAG + 1);
        if (tags.indexOf(t) < 0 && tags.length < MAX_TAGS)
          tags.push(t);
      } else if ((m = /^!([0-3])$/.exec(w))) {
        priority = Number(m[1]);
      } else if (lw === "!high") priority = 3;
      else if (lw === "!med" || lw === "!medium")
        priority = 2;
      else if (lw === "!low") priority = 1;
      else if (lw === "today")
        dueMs = dayStart + DAY - 1;
      else if (lw === "tomorrow")
        dueMs = dayStart + 2 * DAY - 1;
      else if ((m = /^\+(\d{1,3})d$/.exec(lw))) {
        var n = clamp(Number(m[1]), 0, 365);
        dueMs = dayStart + (n + 1) * DAY - 1;
      } else kept.push(w);
    }
    var title = clean(kept.join(" "), MAX_TITLE);
    if (!title) return null;
    return { title: title, tags: tags, priority: priority,
      dueMs: dueMs };
  }

  // createNotesTasks: creates the notes tasks model with validated state
  // and intents.
  function createNotesTasks() {
    var notes = {}, noteOrder = [];
    var tasks = {}, taskOrder = [];   // manual order
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // validateNote: validates the note.
    function validateNote(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var title = clean(raw.title, MAX_TITLE);
      if (!id) return { error: "bad-id" };
      if (!title) return { error: "bad-title" };
      var created = num(raw.createdMs);
      var updated = num(raw.updatedMs);
      return { note: { id: id, title: title,
        body: cleanBody(raw.body),
        pinned: !!raw.pinned, archived: !!raw.archived,
        trashed: !!raw.trashed,
        color: COLORS.indexOf(raw.color) >= 0 ?
          raw.color : "none",
        tags: cleanTags(raw.tags),
        createdMs: created === null ?
          Math.round(num(nowMs) || 0) : Math.round(created),
        updatedMs: updated === null ?
          Math.round(num(nowMs) || 0) : Math.round(updated) } };
    }
    // noteView: returns the note view.
    function noteView(n) {
      return { id: n.id, title: n.title, body: n.body,
        pinned: n.pinned, archived: n.archived,
        trashed: n.trashed, color: n.color,
        tags: n.tags.slice(0), createdMs: n.createdMs,
        updatedMs: n.updatedMs,
        preview: n.body.replace(/\s+/g, " ")
          .replace(/^\s+|\s+$/g, "").slice(0, 120),
        taskCount: taskOrder.filter(function (id) {
          return tasks[id].noteId === n.id &&
            !tasks[id].done; }).length };
    }
    // validateTask: validates the task.
    function validateTask(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var title = clean(raw.title, MAX_TITLE);
      if (!id) return { error: "bad-id" };
      if (!title) return { error: "bad-title" };
      var due = num(raw.dueMs);
      var pri = num(raw.priority);
      var created = num(raw.createdMs);
      var doneAt = num(raw.completedMs);
      var reminded = num(raw.remindedForMs);
      return { task: { id: id, title: title,
        noteId: clean(raw.noteId, MAX_ID),
        list: clean(raw.list, MAX_LIST) || "inbox",
        tags: cleanTags(raw.tags),
        priority: pri === null ? 0 :
          clamp(Math.round(pri), 0, 3),
        dueMs: due === null ? null : Math.round(due),
        repeat: REPEATS.indexOf(raw.repeat) >= 0 ?
          raw.repeat : "none",
        done: !!raw.done,
        completedMs: raw.done && doneAt !== null ?
          Math.round(doneAt) : null,
        remindedForMs: reminded === null ? null :
          Math.round(reminded),
        snoozedUntilMs: num(raw.snoozedUntilMs) === null ?
          null : Math.round(raw.snoozedUntilMs),
        createdMs: created === null ?
          Math.round(num(nowMs) || 0) : Math.round(created) } };
    }
    // taskView: returns the task view.
    function taskView(t, nowMs) {
      var now = num(nowMs);
      var dayStart = now === null ? null :
        Math.floor(now / DAY) * DAY;
      return { id: t.id, title: t.title, noteId: t.noteId,
        list: t.list, tags: t.tags.slice(0),
        priority: t.priority, dueMs: t.dueMs,
        repeat: t.repeat, done: t.done,
        completedMs: t.completedMs,
        createdMs: t.createdMs,
        overdue: !t.done && t.dueMs !== null &&
          now !== null && t.dueMs < dayStart,
        dueToday: !t.done && t.dueMs !== null &&
          dayStart !== null && t.dueMs >= dayStart &&
          t.dueMs < dayStart + DAY };
    }
    // taskSort: sorts the task.
    function taskSort(nowMs) {
      // Open first: overdue, then due, priority, manual.
      return function (x, y) {
        var a = tasks[x], b = tasks[y];
        if (a.done !== b.done) return a.done ? 1 : -1;
        var ad = a.dueMs === null ? Infinity : a.dueMs;
        var bd = b.dueMs === null ? Infinity : b.dueMs;
        if (ad !== bd) return ad - bd;
        if (a.priority !== b.priority)
          return b.priority - a.priority;
        return taskOrder.indexOf(x) - taskOrder.indexOf(y);
      };
    }

    var model = {
      // ---- notes ----
      addNote: function (raw, nowMs) {
        var v = validateNote(raw, nowMs);
        if (v.error) return { ok: false, error: v.error };
        if (notes[v.note.id])
          return { ok: false, error: "duplicate-id" };
        if (noteOrder.length >= MAX_NOTES)
          return { ok: false, error: "notes-full" };
        notes[v.note.id] = v.note;
        noteOrder.push(v.note.id); emit("note", v.note.id);
        return { ok: true, note: noteView(v.note) };
      },
      // updateNote: updates the note.
      updateNote: function (id, patch, nowMs) {
        var n = notes[id];
        if (!n) return { ok: false, error: "unknown-id" };
        patch = patch || {};
        if (patch.title !== undefined) {
          var t = clean(patch.title, MAX_TITLE);
          if (!t) return { ok: false, error: "bad-title" };
          n.title = t;
        }
        if (patch.body !== undefined)
          n.body = cleanBody(patch.body);
        if (patch.tags !== undefined)
          n.tags = cleanTags(patch.tags);
        if (patch.color !== undefined)
          n.color = COLORS.indexOf(patch.color) >= 0 ?
            patch.color : "none";
        if (patch.pinned !== undefined)
          n.pinned = !!patch.pinned;
        if (patch.archived !== undefined)
          n.archived = !!patch.archived;
        n.updatedMs = Math.round(num(nowMs) || n.updatedMs);
        emit("note", id);
        return { ok: true, note: noteView(n) };
      },
      // note: returns the note.
      note: function (id) {
        return notes[id] ? noteView(notes[id]) : null;
      },
      // notes: returns the notes.
      notes: function (kind) {
        var ids = noteOrder.filter(function (id) {
          var n = notes[id];
          if (kind === "trashed") return n.trashed;
          if (n.trashed) return false;
          if (kind === "archived") return n.archived;
          if (kind === "pinned") return n.pinned;
          return !n.archived;   // "active" default
        });
        ids.sort(function (x, y) {
          var a = notes[x], b = notes[y];
          if (a.pinned !== b.pinned)
            return a.pinned ? -1 : 1;
          return b.updatedMs - a.updatedMs;
        });
        return ids.map(function (id) {
          return noteView(notes[id]); });
      },
      // searchNotes: searches the notes.
      searchNotes: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return model.notes("active");
        q = q.toLowerCase();
        var scored = [], i;
        for (i = 0; i < noteOrder.length; i++) {
          var n = notes[noteOrder[i]];
          if (n.trashed) continue;
          var score = -1;
          if (n.title.toLowerCase().indexOf(q) === 0)
            score = 3;
          else if (n.title.toLowerCase().indexOf(q) >= 0)
            score = 2;
          else if (n.body.toLowerCase().indexOf(q) >= 0 ||
              n.tags.join(" ").indexOf(q) >= 0) score = 1;
          if (score >= 0) scored.push({ n: n, score: score });
        }
        scored.sort(function (x, y) {
          return y.score - x.score ||
            y.n.updatedMs - x.n.updatedMs; });
        return scored.slice(0, 100).map(function (s) {
          return noteView(s.n); });
      },
      // trashNote: returns the trash note.
      trashNote: function (id, trashed) {
        if (!notes[id])
          return { ok: false, error: "unknown-id" };
        notes[id].trashed = trashed !== false;
        emit("note", id);
        return { ok: true, trashed: notes[id].trashed };
      },
      // emptyNoteTrash: returns the empty note trash.
      emptyNoteTrash: function () {
        var gone = noteOrder.filter(function (id) {
          return notes[id].trashed; });
        var i;
        for (i = 0; i < gone.length; i++) {
          delete notes[gone[i]];
          noteOrder.splice(noteOrder.indexOf(gone[i]), 1);
          // Tasks keep living, unlinked from the note.
          var j;
          for (j = 0; j < taskOrder.length; j++)
            if (tasks[taskOrder[j]].noteId === gone[i])
              tasks[taskOrder[j]].noteId = null;
        }
        emit("notes", null);
        return { ok: true, removed: gone.length };
      },
      // ---- tasks ----
      addTask: function (raw, nowMs) {
        var v = validateTask(raw, nowMs);
        if (v.error) return { ok: false, error: v.error };
        if (tasks[v.task.id])
          return { ok: false, error: "duplicate-id" };
        if (taskOrder.length >= MAX_TASKS)
          return { ok: false, error: "tasks-full" };
        if (v.task.noteId && !notes[v.task.noteId])
          return { ok: false, error: "unknown-note" };
        tasks[v.task.id] = v.task;
        taskOrder.push(v.task.id); emit("task", v.task.id);
        return { ok: true,
          task: taskView(v.task, nowMs) };
      },
      // quickAdd: adds the quick.
      quickAdd: function (text, nowMs, list) {
        var p = parseQuick(text, nowMs);
        if (!p) return { ok: false, error: "empty-title" };
        return model.addTask({ id: "t" + (++seq),
          title: p.title, tags: p.tags,
          priority: p.priority, dueMs: p.dueMs,
          list: list }, nowMs);
      },
      // updateTask: updates the task.
      updateTask: function (id, patch, nowMs) {
        var t = tasks[id];
        if (!t) return { ok: false, error: "unknown-id" };
        patch = patch || {};
        if (patch.title !== undefined) {
          var ti = clean(patch.title, MAX_TITLE);
          if (!ti) return { ok: false, error: "bad-title" };
          t.title = ti;
        }
        if (patch.dueMs !== undefined) {
          t.dueMs = num(patch.dueMs) === null ? null :
            Math.round(patch.dueMs);
          t.remindedForMs = null;   // re-arm reminder
          t.snoozedUntilMs = null;
        }
        if (patch.priority !== undefined &&
            num(patch.priority) !== null)
          t.priority = clamp(Math.round(patch.priority),
            0, 3);
        if (patch.list !== undefined)
          t.list = clean(patch.list, MAX_LIST) || "inbox";
        if (patch.tags !== undefined)
          t.tags = cleanTags(patch.tags);
        if (patch.repeat !== undefined)
          t.repeat = REPEATS.indexOf(patch.repeat) >= 0 ?
            patch.repeat : "none";
        emit("task", id);
        return { ok: true, task: taskView(t, nowMs) };
      },
      // task: returns the task.
      task: function (id, nowMs) {
        return tasks[id] ? taskView(tasks[id], nowMs) : null;
      },
      // Completing a recurring task spawns its next
      // occurrence as a fresh task; the done one stays.
      completeTask: function (id, nowMs, done) {
        var t = tasks[id];
        if (!t) return { ok: false, error: "unknown-id" };
        var now = Math.round(num(nowMs) || 0);
        if (done === false) {
          t.done = false; t.completedMs = null;
          emit("task", id);
          return { ok: true, task: taskView(t, nowMs),
            spawned: null };
        }
        if (t.done)
          return { ok: false, error: "already-done" };
        t.done = true; t.completedMs = now;
        var spawned = null;
        if (t.repeat !== "none" && t.dueMs !== null &&
            taskOrder.length < MAX_TASKS) {
          var nid = "t" + (++seq);
          var copy = { id: nid, title: t.title,
            noteId: t.noteId, list: t.list,
            tags: t.tags.slice(0), priority: t.priority,
            dueMs: nextDue(t.dueMs, t.repeat),
            repeat: t.repeat, done: false,
            completedMs: null, remindedForMs: null,
            snoozedUntilMs: null, createdMs: now };
          tasks[nid] = copy; taskOrder.push(nid);
          spawned = taskView(copy, nowMs);
        }
        emit("task", id);
        return { ok: true, task: taskView(t, nowMs),
          spawned: spawned };
      },
      // deleteTask: deletes the task.
      deleteTask: function (id) {
        if (!tasks[id])
          return { ok: false, error: "unknown-id" };
        delete tasks[id];
        taskOrder.splice(taskOrder.indexOf(id), 1);
        emit("task", id);
        return { ok: true };
      },
      // moveTask: moves the task.
      moveTask: function (id, toIndex) {
        var at = taskOrder.indexOf(id);
        if (at < 0) return { ok: false, error: "unknown-id" };
        taskOrder.splice(at, 1);
        var to = clamp(Math.round(num(toIndex) || 0), 0,
          taskOrder.length);
        taskOrder.splice(to, 0, id);
        emit("task", id);
        return { ok: true, order: taskOrder.slice(0) };
      },
      // clearCompleted: clears the completed.
      clearCompleted: function (list) {
        var gone = taskOrder.filter(function (id) {
          return tasks[id].done &&
            (!list || tasks[id].list === list); });
        var i;
        for (i = 0; i < gone.length; i++) {
          delete tasks[gone[i]];
          taskOrder.splice(taskOrder.indexOf(gone[i]), 1);
        }
        emit("tasks", null);
        return { ok: true, removed: gone.length };
      },
      // lists: returns the lists.
      lists: function () {
        var seen = {}, out = [], i;
        for (i = 0; i < taskOrder.length; i++) {
          var l = tasks[taskOrder[i]].list;
          if (!seen[l]) { seen[l] = { list: l, open: 0,
            done: 0 }; out.push(seen[l]); }
          if (tasks[taskOrder[i]].done) seen[l].done++;
          else seen[l].open++;
        }
        return out.sort(function (a, b) {
          return a.list < b.list ? -1 : 1; });
      },
      // kind: open|today|overdue|upcoming|completed|all,
      // or a list name via opts.list.
      tasks: function (kind, nowMs, opts) {
        opts = opts || {};
        var now = num(nowMs) || 0;
        var dayStart = Math.floor(now / DAY) * DAY;
        var ids = taskOrder.filter(function (id) {
          var t = tasks[id];
          if (opts.list && t.list !== opts.list)
            return false;
          if (opts.noteId && t.noteId !== opts.noteId)
            return false;
          if (kind === "completed") return t.done;
          if (kind === "all") return true;
          if (t.done) return false;
          if (kind === "overdue")
            return t.dueMs !== null && t.dueMs < dayStart;
          if (kind === "today")
            return t.dueMs !== null &&
              t.dueMs >= dayStart &&
              t.dueMs < dayStart + DAY;
          if (kind === "upcoming")
            return t.dueMs !== null &&
              t.dueMs >= dayStart + DAY;
          return true;   // open
        });
        ids.sort(taskSort(nowMs));
        return ids.map(function (id) {
          return taskView(tasks[id], nowMs); });
      },
      // searchTasks: searches the tasks.
      searchTasks: function (query, nowMs) {
        var q = clean(query, MAX_TITLE);
        if (!q) return model.tasks("open", nowMs);
        q = q.toLowerCase();
        return model.tasks("all", nowMs).filter(
          function (t) {
            return t.title.toLowerCase().indexOf(q) >= 0 ||
              t.tags.join(" ").indexOf(q) >= 0 ||
              t.list.toLowerCase().indexOf(q) >= 0; });
      },
      // badgeCount: counts the badge.
      badgeCount: function (nowMs) {
        return model.tasks("overdue", nowMs).length +
          model.tasks("today", nowMs).length;
      },
      // Reminder tick: fires once per due instance
      // (snooze re-arms). Late is fine; done never fires.
      tick: function (nowMs) {
        var now = num(nowMs);
        if (now === null)
          return { ok: false, error: "bad-time",
            intents: [] };
        var intents = [], i;
        for (i = 0; i < taskOrder.length; i++) {
          var t = tasks[taskOrder[i]];
          if (t.done || t.dueMs === null) continue;
          var fireAt = t.snoozedUntilMs !== null ?
            t.snoozedUntilMs : t.dueMs;
          if (now < fireAt) continue;
          if (t.remindedForMs === fireAt) continue;
          t.remindedForMs = fireAt;
          intents.push({ type: "task-reminder", id: t.id,
            title: t.title, dueMs: t.dueMs,
            priority: t.priority,
            snoozed: t.snoozedUntilMs !== null });
          t.snoozedUntilMs = null;
        }
        if (intents.length) emit("reminder", null);
        return { ok: true, intents: intents };
      },
      // snoozeTask: snoozes the task.
      snoozeTask: function (id, minutes, nowMs) {
        var t = tasks[id];
        if (!t) return { ok: false, error: "unknown-id" };
        if (t.done || t.dueMs === null)
          return { ok: false, error: "no-reminder" };
        var mins = clamp(Math.round(num(minutes) || 10),
          1, 7 * 24 * 60);
        t.snoozedUntilMs =
          Math.round(num(nowMs) || 0) + mins * 60000;
        emit("task", id);
        return { ok: true,
          snoozedUntilMs: t.snoozedUntilMs };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq,
          notes: noteOrder.map(function (id) {
            var n = notes[id];
            return { id: n.id, title: n.title, body: n.body,
              pinned: n.pinned, archived: n.archived,
              trashed: n.trashed, color: n.color,
              tags: n.tags.slice(0),
              createdMs: n.createdMs,
              updatedMs: n.updatedMs }; }),
          tasks: taskOrder.map(function (id) {
            var t = tasks[id];
            return { id: t.id, title: t.title,
              noteId: t.noteId, list: t.list,
              tags: t.tags.slice(0), priority: t.priority,
              dueMs: t.dueMs, repeat: t.repeat,
              done: t.done, completedMs: t.completedMs,
              remindedForMs: t.remindedForMs,
              snoozedUntilMs: t.snoozedUntilMs,
              createdMs: t.createdMs }; }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        notes = {}; noteOrder = []; tasks = {};
        taskOrder = [];
        seq = Math.round(num(snap.seq) || 0);
        var nl = snap.notes || [];
        for (i = 0; i < nl.length; i++) {
          var r = model.addNote(nl[i], 0);
          if (!r.ok) errors.push(r.error + ":note:" + i);
        }
        var tl = snap.tasks || [];
        for (i = 0; i < tl.length; i++) {
          var raw = tl[i] || {};
          // A task whose note vanished restores unlinked.
          if (raw.noteId && !notes[raw.noteId]) {
            errors.push("unknown-note:task:" + i);
            raw = { id: raw.id, title: raw.title,
              list: raw.list, tags: raw.tags,
              priority: raw.priority, dueMs: raw.dueMs,
              repeat: raw.repeat, done: raw.done,
              completedMs: raw.completedMs,
              remindedForMs: raw.remindedForMs,
              snoozedUntilMs: raw.snoozedUntilMs,
              createdMs: raw.createdMs };
          }
          var tr = model.addTask(raw, 0);
          if (!tr.ok) errors.push(tr.error + ":task:" + i);
        }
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

  return { createNotesTasks: createNotesTasks,
    parseQuick: parseQuick, nextDue: nextDue,
    MAX_NOTES: MAX_NOTES, MAX_TASKS: MAX_TASKS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = NotesTasksModel;
if (typeof globalThis !== "undefined")
  globalThis.NotesTasksModel = NotesTasksModel;
