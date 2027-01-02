// Dialog / modal stack model (tok-ui 0.99.38):
// pure JS, ES5, require()s nothing. A capped
// stack of dialogs (alert/confirm/prompt/form/
// custom) where only the top is interactive,
// modal dialogs block everything below, focus
// traps inside the top dialog and returns to a
// named element on close, and escape/backdrop
// dismissal is refused by name when a dialog is
// not dismissible. Prompt/form fields validate
// before submit; password values are never
// stored in a snapshot or a submit intent (only
// presence, like form-wizard). The host paints
// and executes dialog-close/dialog-submit.
// The live stack, field values and focus never
// snapshot; definitions do.
var DialogModal = (function () {
  var MAX_DEFS = 32, MAX_STACK = 8, MAX_QUEUE = 16,
    MAX_BUTTONS = 6, MAX_FIELDS = 16;
  var KINDS = ["alert", "confirm", "prompt",
    "form", "custom"];
  var ROLES = ["primary", "danger", "cancel",
    "default"];
  var FIELD_KINDS = ["text", "password", "number",
    "email", "multiline"];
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
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      // A field declared kind:"password" is a
      // shape, not a secret; a password VALUE key
      // anywhere is refused.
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
  // cleanDef: returns the clean def.
  function cleanDef(raw) {
    if (!isObj(raw) || hasSecret(raw, 0)) return null;
    var id = typeof raw.id === "string" ? raw.id : "";
    var kind = KINDS.indexOf(raw.kind) >= 0
      ? raw.kind : "custom";
    var title = cleanText(raw.title, 96);
    if (!ID_RE.test(id) || !title) return null;
    var rawButtons = Array.isArray(raw.buttons)
      ? raw.buttons : null;
    if (!rawButtons) {
      rawButtons = kind === "alert" ||
          kind === "custom"
        ? [{ id: "ok", label: "OK", role: "primary" }]
        : [{ id: "cancel", label: "Cancel",
            role: "cancel" },
           { id: "ok",
             label: kind === "form" ? "Submit" : "OK",
             role: "primary" }];
    }
    if (!rawButtons.length ||
        rawButtons.length > MAX_BUTTONS) return null;
    var buttons = [], seen = Object.create(null);
    var defaults = 0, cancels = 0;
    for (var i = 0; i < rawButtons.length; i++) {
      var b = rawButtons[i];
      if (!isObj(b) || !ID_RE.test(b.id || "") ||
          seen[b.id] || !cleanText(b.label, 48))
        return null;
      seen[b.id] = true;
      var role = ROLES.indexOf(b.role) >= 0
        ? b.role : "default";
      if (role === "primary") defaults++;
      if (role === "cancel") cancels++;
      buttons.push({ id: b.id,
        label: cleanText(b.label, 48), role: role,
        disabled: !!b.disabled });
    }
    if (defaults > 1 || cancels > 1) return null;
    var rawFields = Array.isArray(raw.fields)
      ? raw.fields : [];
    if (rawFields.length > MAX_FIELDS) return null;
    if ((kind === "prompt" || kind === "form") &&
        !rawFields.length) return null;
    var fields = [], fseen = Object.create(null);
    for (var j = 0; j < rawFields.length; j++) {
      var f = rawFields[j];
      if (!isObj(f) || !ID_RE.test(f.id || "") ||
          fseen[f.id] || seen[f.id] ||
          !cleanText(f.label, 64)) return null;
      fseen[f.id] = true;
      var fk = FIELD_KINDS.indexOf(f.kind) >= 0
        ? f.kind : "text";
      var maxLength = num(f.maxLength);
      fields.push({ id: f.id,
        label: cleanText(f.label, 64), kind: fk,
        required: !!f.required,
        maxLength: maxLength === null ? 512
          : Math.max(1, Math.min(4096,
              Math.floor(maxLength))),
        placeholder: cleanText(f.placeholder, 64) });
    }
    var initial = typeof raw.initialFocus === "string" &&
      (seen[raw.initialFocus] ||
       fseen[raw.initialFocus])
      ? raw.initialFocus : null;
    return { id: id, kind: kind, title: title,
      body: cleanText(raw.body, 1024),
      buttons: buttons, fields: fields,
      modal: raw.modal === undefined
        ? kind !== "custom" : !!raw.modal,
      dismissible: raw.dismissible === undefined
        ? true : !!raw.dismissible,
      initialFocus: initial };
  }
  // cloneDef: returns the clone def.
  function cloneDef(def) {
    return JSON.parse(JSON.stringify(def));
  }

  // createDialogModal: creates the dialog modal model with validated
  // state and intents.
  function createDialogModal(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var defs = [], byId = Object.create(null);
    var stack = []; // {defId, values:{}, focusId,
    // returnFocusId, openedAtMs}
    var queue = []; // {defId, returnFocusId}
    var stats = { opens: 0, closes: 0, submits: 0,
      blocked: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "dialog-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // define: returns the define.
    function define(raw) {
      var def = cleanDef(raw);
      if (!def)
        return invalid("bad-dialog",
          isObj(raw) ? raw.id : null,
          isObj(raw) ? raw.nowMs : null);
      if (!byId[def.id] && defs.length >= MAX_DEFS)
        return invalid("dialogs-full", def.id,
          raw.nowMs);
      if (stack.some(function (s) {
            return s.defId === def.id;
          }))
        return invalid("dialog-open", def.id,
          raw.nowMs);
      if (byId[def.id])
        defs = defs.map(function (d) {
          return d.id === def.id ? def : d;
        });
      else defs.push(def);
      byId[def.id] = def;
      return { ok: true, id: def.id, intents: [] };
    }
    (Array.isArray(opts.dialogs) ? opts.dialogs : [])
      .forEach(function (raw) { define(raw); });

    // top: returns the top.
    function top() {
      return stack.length ? stack[stack.length - 1]
        : null;
    }
    // focusables: returns the focusables.
    function focusables(entry) {
      var def = byId[entry.defId];
      var out = def.fields.map(function (f) {
        return f.id;
      });
      def.buttons.forEach(function (b) {
        if (!b.disabled) out.push(b.id);
      });
      return out;
    }
    // pushOpen: pushes the open.
    function pushOpen(def, raw) {
      var entry = { defId: def.id, values: {},
        focusId: null,
        returnFocusId: typeof raw.returnFocusId ===
            "string" && raw.returnFocusId.length <= 128
          ? raw.returnFocusId : null,
        openedAtMs: num(raw.nowMs) };
      def.fields.forEach(function (f) {
        entry.values[f.id] = "";
      });
      var rows = focusables(entry);
      entry.focusId = def.initialFocus &&
          rows.indexOf(def.initialFocus) >= 0
        ? def.initialFocus
        : rows.length ? rows[0] : null;
      stack.push(entry);
      stats.opens++;
      return { ok: true, id: def.id,
        depth: stack.length, focusId: entry.focusId,
        intents: [{ type: "dialog-open", id: def.id,
          kind: def.kind, modal: def.modal,
          dismissible: def.dismissible,
          depth: stack.length,
          focusId: entry.focusId,
          returnFocusId: entry.returnFocusId,
          atMs: num(raw.nowMs) }] };
    }
    // open: opens.
    function open(raw) {
      raw = isObj(raw) ? raw : {};
      var def = byId[raw.id];
      if (!def)
        return invalid("bad-dialog", raw.id, raw.nowMs);
      if (stack.some(function (s) {
            return s.defId === def.id;
          }) || queue.some(function (q) {
            return q.defId === def.id;
          }))
        return invalid("dialog-open", def.id,
          raw.nowMs);
      var current = top();
      var mustQueue = raw.queue ||
        stack.length >= MAX_STACK ||
        (current && byId[current.defId].modal &&
         !raw.stack);
      if (mustQueue) {
        if (queue.length >= MAX_QUEUE)
          return invalid("queue-full", def.id,
            raw.nowMs);
        queue.push({ defId: def.id,
          returnFocusId: raw.returnFocusId,
          nowMs: raw.nowMs });
        return { ok: true, id: def.id, queued: true,
          position: queue.length, intents: [] };
      }
      return pushOpen(def, raw);
    }
    // promote: returns the promote.
    function promote(nowMs, intents) {
      while (!stack.length && queue.length) {
        var next = queue.shift();
        var opened = pushOpen(byId[next.defId],
          { returnFocusId: next.returnFocusId,
            nowMs: nowMs });
        opened.intents.forEach(function (i) {
          intents.push(i);
        });
      }
    }
    // closeTop: closes the top.
    function closeTop(raw, reason, buttonId) {
      var entry = top();
      if (!entry)
        return { ok: true, closed: false, intents: [] };
      var def = byId[entry.defId];
      stack.pop();
      stats.closes++;
      var intents = [{ type: "dialog-close",
        id: def.id, kind: def.kind, reason: reason,
        buttonId: buttonId || null,
        depth: stack.length,
        returnFocusId: stack.length
          ? top().focusId : entry.returnFocusId,
        atMs: num(raw.nowMs) }];
      var result = { ok: true, closed: true,
        id: def.id, reason: reason,
        buttonId: buttonId || null,
        returnFocusId: intents[0].returnFocusId,
        intents: intents };
      promote(raw.nowMs, intents);
      result.depth = stack.length;
      return result;
    }
    // blocked: returns the blocked.
    function blocked(entry, via, nowMs) {
      stats.blocked++;
      return { ok: false, error: "not-dismissible",
        id: entry.defId,
        intents: [{ type: "dialog-blocked",
          id: entry.defId, via: via,
          atMs: num(nowMs) }] };
    }
    // dismiss: dismisses.
    function dismiss(raw, via) {
      raw = isObj(raw) ? raw : {};
      var entry = top();
      if (!entry)
        return { ok: true, closed: false, intents: [] };
      if (!byId[entry.defId].dismissible)
        return blocked(entry, via, raw.nowMs);
      return closeTop(raw, via, null);
    }
    // press: returns the press.
    function press(raw) {
      raw = isObj(raw) ? raw : {};
      var entry = top();
      if (!entry)
        return invalid("not-open", raw.buttonId,
          raw.nowMs);
      var def = byId[entry.defId];
      var button = null;
      def.buttons.forEach(function (b) {
        if (b.id === raw.buttonId) button = b;
      });
      if (!button || button.disabled)
        return invalid("bad-button", raw.buttonId,
          raw.nowMs);
      if (button.role === "cancel")
        return closeTop(raw, "cancel", button.id);
      if (def.fields.length &&
          button.role === "primary")
        return submit(raw, button.id);
      return closeTop(raw, "button", button.id);
    }
    // setValue: sets the value.
    function setValue(raw) {
      raw = isObj(raw) ? raw : {};
      var entry = top();
      if (!entry)
        return invalid("not-open", raw.id, raw.nowMs);
      var def = byId[entry.defId];
      var field = null;
      def.fields.forEach(function (f) {
        if (f.id === raw.id) field = f;
      });
      if (!field || typeof raw.value !== "string")
        return invalid("bad-field", raw.id, raw.nowMs);
      if (raw.value.length > field.maxLength)
        return invalid("too-long", raw.id, raw.nowMs);
      entry.values[field.id] = raw.value;
      entry.focusId = field.id;
      return { ok: true, id: field.id,
        length: raw.value.length, intents: [] };
    }
    // submit: returns the submit.
    function submit(raw, buttonId) {
      raw = isObj(raw) ? raw : {};
      var entry = top();
      if (!entry)
        return invalid("not-open", null, raw.nowMs);
      var def = byId[entry.defId];
      var errors = [], values = {}, present = [];
      def.fields.forEach(function (f) {
        var value = entry.values[f.id] || "";
        if (f.required && !value.replace(/\s+/g, ""))
          errors.push({ id: f.id, code: "required" });
        else if (value && f.kind === "number" &&
            !/^-?\d+(\.\d+)?$/.test(value))
          errors.push({ id: f.id, code: "bad-number" });
        else if (value && f.kind === "email" &&
            !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))
          errors.push({ id: f.id, code: "bad-email" });
        if (f.kind === "password") {
          if (value) present.push(f.id);
        } else values[f.id] = value;
      });
      if (errors.length) {
        entry.focusId = errors[0].id;
        var bad = invalid("invalid-fields",
          errors[0].id, raw.nowMs);
        bad.errors = errors;
        bad.focusId = entry.focusId;
        return bad;
      }
      stats.submits++;
      var closed = closeTop(raw, "submit",
        buttonId || null);
      var intent = { type: "dialog-submit",
        id: def.id, kind: def.kind, values: values,
        credentialFields: present,
        atMs: num(raw.nowMs) };
      closed.intents = [intent].concat(closed.intents);
      closed.values = values;
      closed.credentialFields = present;
      return closed;
    }
    // key: returns the key.
    function key(raw) {
      raw = isObj(raw) ? raw : {};
      var entry = top();
      if (!entry)
        return invalid("not-open", raw.key, raw.nowMs);
      var k = typeof raw.key === "string" ? raw.key : "";
      if (k === "escape") return dismiss(raw, "escape");
      if (k === "tab" || k === "shift-tab") {
        var rows = focusables(entry);
        if (!rows.length)
          return { ok: true, focusId: null,
            intents: [] };
        var at = rows.indexOf(entry.focusId);
        var delta = k === "tab" ? 1 : -1;
        var next = at < 0
          ? (delta > 0 ? 0 : rows.length - 1)
          : (at + delta + rows.length) % rows.length;
        entry.focusId = rows[next];
        return { ok: true, focusId: entry.focusId,
          trapped: true, intents: [] };
      }
      if (k === "enter") {
        var def = byId[entry.defId];
        var primary = null;
        def.buttons.forEach(function (b) {
          if (b.role === "primary" && !b.disabled)
            primary = b;
        });
        if (!primary)
          return { ok: true, focusId: entry.focusId,
            intents: [] };
        return press({ buttonId: primary.id,
          nowMs: raw.nowMs });
      }
      return invalid("bad-key", k, raw.nowMs);
    }
    // view: builds the read-only view of the current state.
    // UI: dialog modal surface descriptor/view.
    function view() {
      return { dialogs: defs.map(function (d) {
          return { id: d.id, kind: d.kind,
            title: d.title, modal: d.modal,
            dismissible: d.dismissible };
        }),
        stack: stack.map(function (entry, i) {
          var def = byId[entry.defId];
          var values = {};
          def.fields.forEach(function (f) {
            values[f.id] = f.kind === "password"
              ? (entry.values[f.id] ? "********" : "")
              : entry.values[f.id];
          });
          return { id: def.id, kind: def.kind,
            title: def.title, body: def.body,
            modal: def.modal,
            dismissible: def.dismissible,
            buttons: cloneDef(def).buttons,
            fields: cloneDef(def).fields,
            values: values, focusId: entry.focusId,
            returnFocusId: entry.returnFocusId,
            interactive: i === stack.length - 1 };
        }),
        queued: queue.map(function (q) {
          return q.defId;
        }),
        modalDepth: stack.filter(function (entry) {
          return byId[entry.defId].modal;
        }).length,
        stats: { opens: stats.opens,
          closes: stats.closes,
          submits: stats.submits,
          blocked: stats.blocked,
          invalid: stats.invalid } };
    }
    return {
      define: define, open: open, press: press,
      setValue: setValue, submit: function (raw) {
        return submit(raw, null);
      },
      // dismiss: dismisses.
      dismiss: function (raw) {
        return dismiss(raw, "dismiss");
      },
      // escape: escapes.
      escape: function (raw) {
        return dismiss(raw, "escape");
      },
      // backdrop: returns the backdrop.
      backdrop: function (raw) {
        return dismiss(raw, "backdrop");
      },
      key: key, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: dialog modal surface descriptor/view.
      descriptor: function () {
        var v = view();
        var current = v.stack.length
          ? v.stack[v.stack.length - 1] : null;
        var kids = [{ kind: "label",
          label: current
            ? current.title + " (" + current.kind +
              (current.modal ? ", modal" : "") + ")"
            : "No dialog open" }];
        if (current) {
          if (current.body)
            kids.push({ kind: "label",
              label: current.body });
          current.fields.forEach(function (f) {
            kids.push({ kind: "label",
              label: f.label + ": " +
                (current.values[f.id] || "") });
          });
          current.buttons.forEach(function (b) {
            kids.push({ kind: "button",
              id: "dialog:" + b.id, label: b.label,
              icon: b.role === "danger"
                ? "trash" : "star",
              ghost: b.role !== "primary",
              disabled: b.disabled });
          });
        }
        return { kind: "panel", id: "dialog-modal",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          dialogs: defs.map(cloneDef),
          // stack/queue/values/focus never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.dialogs))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createDialogModal(
          { dialogs: snap.dialogs });
        var fs = fresh.snapshot();
        defs = []; byId = Object.create(null);
        stack = []; queue = [];
        fs.dialogs.forEach(function (raw) {
          define(raw);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dialogs: defs.length };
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
  return { createDialogModal: createDialogModal,
    KINDS: KINDS.slice(), MAX_STACK: MAX_STACK };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DialogModal;
if (typeof globalThis !== "undefined")
  globalThis.DialogModal = DialogModal;
