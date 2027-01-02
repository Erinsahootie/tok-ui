// Tag / chip / token input model (tok-ui
// 0.99.47): pure JS, ES5, require()s nothing.
// Multi-value text fields as data: capped tags
// with normalisation (trim, optional leading-#
// strip, case folding for duplicate checks),
// named validators (any/slug/email), paste
// splitting on separators with per-item verdicts,
// ranked suggestions excluding tags already
// present, chip focus with two-step backspace
// delete, rename/move/clear, and a +N overflow
// view. The host owns the text caret; this model
// owns the value list. Input text and chip focus
// never snapshot.
var TagChipTokenInput = (function () {
  var MAX_FIELDS = 16, MAX_TAGS = 64;
  var MAX_SUGGESTIONS = 128;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "api[-_]?key|credential|private[-_]?key", "i");
  var VALIDATORS = { any: 1, slug: 1, email: 1 };
  var SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
  var EMAIL_RE =
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

  // createTagChipTokenInput: creates the tag chip token input model with
  // validated state and intents.
  function createTagChipTokenInput(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var fields = [];
    var fieldById = Object.create(null);
    var stats = { added: 0, removed: 0, edited: 0,
      moved: 0, rejected: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "tag-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // normalize: normalises a value into the model form.
    function normalize(field, raw) {
      var v = cleanText(raw, 256);
      if (field.stripHash && v.charAt(0) === "#")
        v = cleanText(v.slice(1), 256);
      if (field.validator === "slug")
        v = v.toLowerCase().replace(/[\s_]+/g, "-")
          .replace(/[^a-z0-9-]/g, "")
          .replace(/^-+|-+$/g, "");
      if (field.validator === "email")
        v = v.toLowerCase();
      return v;
    }
    // keyOf: returns the key of.
    function keyOf(field, v) {
      return field.caseSensitive ? v
        : v.toLowerCase();
    }
    // Returns an error code or null.
    function validate(field, v) {
      if (!v) return "empty";
      if (v.length > field.maxLength)
        return "too-long";
      if (field.validator === "slug" &&
          !SLUG_RE.test(v)) return "bad-slug";
      if (field.validator === "email" &&
          !EMAIL_RE.test(v)) return "bad-email";
      if (!field.allowDuplicates &&
          field.tags.some(function (t) {
            return keyOf(field, t) ===
              keyOf(field, v);
          }))
        return "duplicate";
      if (field.tags.length >= field.maxTags)
        return "field-full";
      return null;
    }
    // defineField: returns the define field.
    function defineField(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-field", raw.id, raw.nowMs);
      if (!fieldById[raw.id] &&
          fields.length >= MAX_FIELDS)
        return invalid("fields-full", raw.id,
          raw.nowMs);
      var suggestions = [];
      (Array.isArray(raw.suggestions)
        ? raw.suggestions : [])
        .slice(0, MAX_SUGGESTIONS).forEach(
        function (s) {
          var v = cleanText(s, 64);
          if (v && suggestions.indexOf(v) < 0)
            suggestions.push(v);
        });
      var row = { id: raw.id,
        label: cleanText(raw.label, 64),
        maxTags: clamp(Math.floor(
          num(raw.maxTags) === null ? 16
            : raw.maxTags), 1, MAX_TAGS),
        maxLength: clamp(Math.floor(
          num(raw.maxLength) === null ? 32
            : raw.maxLength), 1, 128),
        maxVisible: clamp(Math.floor(
          num(raw.maxVisible) === null ? 0
            : raw.maxVisible), 0, MAX_TAGS),
        validator: VALIDATORS[raw.validator]
          ? raw.validator : "any",
        allowDuplicates: !!raw.allowDuplicates,
        caseSensitive: !!raw.caseSensitive,
        stripHash: raw.stripHash !== false,
        disabled: !!raw.disabled,
        suggestions: suggestions, tags: [],
        input: "", focusIndex: -1 };
      if (fieldById[row.id]) {
        for (var i = 0; i < fields.length; i++)
          if (fields[i].id === row.id)
            fields[i] = row;
      } else fields.push(row);
      fieldById[row.id] = row;
      var rejected = [];
      (Array.isArray(raw.tags) ? raw.tags : [])
        .forEach(function (t) {
          var v = normalize(row, t);
          var err = validate(row, v);
          if (err) rejected.push({ value: v,
            error: err });
          else row.tags.push(v);
        });
      return { ok: true, id: row.id,
        tags: row.tags.slice(), rejected: rejected,
        intents: [] };
    }
    // fieldView: returns the field view.
    function fieldView(f) {
      var shown = f.maxVisible > 0 &&
          f.tags.length > f.maxVisible
        ? f.tags.slice(0, f.maxVisible) : f.tags;
      return { id: f.id, label: f.label,
        tags: f.tags.slice(),
        chips: shown.map(function (t, i) {
          return { index: i, value: t,
            focused: i === f.focusIndex,
            removable: !f.disabled };
        }),
        overflow: f.tags.length - shown.length,
        overflowText: f.tags.length > shown.length
          ? "+" + (f.tags.length - shown.length) : "",
        input: f.input, focusIndex: f.focusIndex,
        maxTags: f.maxTags, maxLength: f.maxLength,
        validator: f.validator,
        disabled: f.disabled,
        full: f.tags.length >= f.maxTags };
    }
    // addOne: adds the one.
    function addOne(field, rawValue, via, nowMs) {
      var v = normalize(field, rawValue);
      var err = validate(field, v);
      if (err) {
        stats.rejected++;
        return { ok: false, error: err, value: v,
          intents: [] };
      }
      field.tags.push(v);
      field.input = "";
      field.focusIndex = -1;
      stats.added++;
      return { ok: true, id: field.id, value: v,
        tags: field.tags.slice(),
        intents: [{ type: "tag-add", id: field.id,
          value: v, tags: field.tags.slice(),
          via: via || "program",
          atMs: num(nowMs) }] };
    }
    // addTag: adds the tag.
    function addTag(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field || field.disabled)
        return invalid("bad-field", raw.id, raw.nowMs);
      var res = addOne(field, raw.value, raw.via,
        raw.nowMs);
      if (!res.ok) {
        var bad = invalid(res.error, raw.value,
          raw.nowMs);
        bad.value = res.value;
        return bad;
      }
      return res;
    }
    // Paste: split on comma/semicolon/newline,
    // add what validates, name what did not.
    function addTags(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field || field.disabled)
        return invalid("bad-field", raw.id, raw.nowMs);
      var parts = Array.isArray(raw.values)
        ? raw.values.slice(0, MAX_TAGS)
        : typeof raw.text === "string"
          ? raw.text.split(/[,;\n]+/)
            .slice(0, MAX_TAGS) : null;
      if (!parts)
        return invalid("bad-value", raw.id, raw.nowMs);
      var added = [], rejected = [], intents = [];
      parts.forEach(function (p) {
        if (!cleanText(p, 256)) return;
        var res = addOne(field, p, "paste",
          raw.nowMs);
        if (res.ok) {
          added.push(res.value);
          intents = intents.concat(res.intents);
        } else rejected.push({ value: res.value,
          error: res.error });
      });
      return { ok: true, id: field.id,
        added: added, rejected: rejected,
        tags: field.tags.slice(), intents: intents };
    }
    // removeTag: removes the tag.
    function removeTag(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field || field.disabled)
        return invalid("bad-field", raw.id, raw.nowMs);
      var at = num(raw.index) === null ? -1
        : Math.floor(raw.index);
      if (typeof raw.value === "string") {
        var want = keyOf(field,
          normalize(field, raw.value));
        at = -1;
        field.tags.forEach(function (t, i) {
          if (keyOf(field, t) === want) at = i;
        });
      }
      if (at < 0 || at >= field.tags.length)
        return invalid("bad-tag", raw.value,
          raw.nowMs);
      var removed = field.tags.splice(at, 1)[0];
      field.focusIndex = field.tags.length
        ? clamp(at, 0, field.tags.length - 1) : -1;
      stats.removed++;
      return { ok: true, id: field.id,
        value: removed, index: at,
        tags: field.tags.slice(),
        intents: [{ type: "tag-remove",
          id: field.id, value: removed, index: at,
          tags: field.tags.slice(),
          via: raw.via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // editTag: tags the edit.
    function editTag(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field || field.disabled)
        return invalid("bad-field", raw.id, raw.nowMs);
      var at = Math.floor(num(raw.index) === null
        ? -1 : raw.index);
      if (at < 0 || at >= field.tags.length)
        return invalid("bad-tag", raw.value,
          raw.nowMs);
      var from = field.tags[at];
      var v = normalize(field, raw.value);
      // Validate against the list without itself.
      var saved = field.tags;
      field.tags = saved.filter(function (_, i) {
        return i !== at;
      });
      var err = v === from ? null
        : validate(field, v);
      field.tags = saved;
      if (err) return invalid(err, raw.value,
        raw.nowMs);
      field.tags[at] = v;
      stats.edited++;
      return { ok: true, id: field.id, value: v,
        from: from, index: at,
        tags: field.tags.slice(),
        intents: [{ type: "tag-edit", id: field.id,
          value: v, from: from, index: at,
          tags: field.tags.slice(),
          atMs: num(raw.nowMs) }] };
    }
    // moveTag: moves the tag.
    function moveTag(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field || field.disabled)
        return invalid("bad-field", raw.id, raw.nowMs);
      var from = Math.floor(num(raw.fromIndex) ===
        null ? -1 : raw.fromIndex);
      var to = clamp(Math.floor(num(raw.toIndex) ===
        null ? -1 : raw.toIndex), 0,
        field.tags.length - 1);
      if (from < 0 || from >= field.tags.length)
        return invalid("bad-tag", raw.id, raw.nowMs);
      var v = field.tags.splice(from, 1)[0];
      field.tags.splice(to, 0, v);
      field.focusIndex = to;
      stats.moved++;
      return { ok: true, id: field.id, value: v,
        fromIndex: from, toIndex: to,
        tags: field.tags.slice(),
        intents: [{ type: "tag-move", id: field.id,
          value: v, fromIndex: from, toIndex: to,
          tags: field.tags.slice(),
          atMs: num(raw.nowMs) }] };
    }
    // clearTags: clears the tags.
    function clearTags(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field)
        return invalid("bad-field", raw.id, raw.nowMs);
      var n = field.tags.length;
      field.tags = [];
      field.focusIndex = -1;
      return { ok: true, id: field.id, cleared: n,
        tags: [],
        intents: n ? [{ type: "tag-clear",
          id: field.id, cleared: n, tags: [],
          atMs: num(raw.nowMs) }] : [] };
    }
    // setInput: sets the input.
    function setInput(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field)
        return invalid("bad-field", raw.id, raw.nowMs);
      field.input = typeof raw.text === "string"
        ? raw.text.slice(0, 128) : "";
      field.focusIndex = -1;
      return { ok: true, id: field.id,
        input: field.input,
        suggestions: suggest(field), intents: [] };
    }
    // Ranked: prefix matches before substring,
    // alphabetical inside each band, tags already
    // present excluded, capped at eight.
    function suggest(field) {
      var q = normalize(field, field.input)
        .toLowerCase();
      var present = {};
      field.tags.forEach(function (t) {
        present[keyOf(field, t)] = true;
      });
      var pool = field.suggestions.filter(
        function (s) {
          return !present[keyOf(field, s)];
        });
      if (!q) return pool.slice(0, 8);
      var prefix = [], inside = [];
      pool.forEach(function (s) {
        var low = s.toLowerCase();
        if (low.indexOf(q) === 0) prefix.push(s);
        else if (low.indexOf(q) > 0) inside.push(s);
      });
      prefix.sort(); inside.sort();
      return prefix.concat(inside).slice(0, 8);
    }
    // acceptSuggestion: accepts the suggestion.
    function acceptSuggestion(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field || field.disabled)
        return invalid("bad-field", raw.id, raw.nowMs);
      var list = suggest(field);
      var pick = typeof raw.value === "string"
        ? raw.value
        : list[clamp(Math.floor(num(raw.index) ===
            null ? 0 : raw.index), 0,
            Math.max(0, list.length - 1))];
      if (!pick)
        return invalid("bad-tag", raw.value,
          raw.nowMs);
      return addTag({ id: raw.id, value: pick,
        via: "suggestion", nowMs: raw.nowMs });
    }
    // keyInput: returns the key input.
    function keyInput(raw) {
      raw = isObj(raw) ? raw : {};
      var field = fieldById[raw.id];
      if (!field || field.disabled)
        return invalid("bad-field", raw.id, raw.nowMs);
      var key = raw.key;
      if (key === "enter" || key === "comma" ||
          key === "tab") {
        if (!cleanText(field.input, 128))
          return { ok: true, id: field.id,
            committed: false, intents: [] };
        return addTag({ id: raw.id,
          value: field.input, via: "keyboard",
          nowMs: raw.nowMs });
      }
      if (key === "backspace") {
        if (field.input)
          return { ok: true, id: field.id,
            committed: false, intents: [] };
        if (!field.tags.length)
          return { ok: true, id: field.id,
            intents: [] };
        // Two-step: first backspace focuses the
        // last chip, the second deletes it.
        if (field.focusIndex !==
            field.tags.length - 1) {
          field.focusIndex = field.tags.length - 1;
          return { ok: true, id: field.id,
            focusIndex: field.focusIndex,
            intents: [] };
        }
        return removeTag({ id: raw.id,
          index: field.focusIndex, via: "keyboard",
          nowMs: raw.nowMs });
      }
      if (key === "left" || key === "right") {
        if (!field.tags.length)
          return { ok: true, id: field.id,
            focusIndex: -1, intents: [] };
        var at = field.focusIndex < 0
          ? field.tags.length - 1
          : clamp(field.focusIndex +
              (key === "left" ? -1 : 1), 0,
              field.tags.length - 1);
        field.focusIndex = at;
        return { ok: true, id: field.id,
          focusIndex: at, intents: [] };
      }
      if (key === "delete" && field.focusIndex >= 0)
        return removeTag({ id: raw.id,
          index: field.focusIndex, via: "keyboard",
          nowMs: raw.nowMs });
      if (key === "escape") {
        field.focusIndex = -1;
        field.input = "";
        return { ok: true, id: field.id,
          focusIndex: -1, intents: [] };
      }
      return invalid("bad-key", key, raw.nowMs);
    }

    (Array.isArray(opts.fields) ? opts.fields : [])
      .forEach(defineField);

    // view: builds the read-only view of the current state.
    // UI: tag chip token input surface descriptor/view.
    function view() {
      return { fields: fields.map(fieldView),
        stats: clone(stats) };
    }
    return {
      defineField: defineField, addTag: addTag,
      addTags: addTags, removeTag: removeTag,
      editTag: editTag, moveTag: moveTag,
      clearTags: clearTags, setInput: setInput,
      acceptSuggestion: acceptSuggestion,
      keyInput: keyInput, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: tag chip token input surface descriptor/view.
      descriptor: function () {
        var v = view(), kids = [];
        v.fields.forEach(function (f) {
          kids.push({ kind: "label",
            label: (f.label || f.id) + ": " +
              (f.tags.join(", ") || "none") +
              (f.overflowText
                ? " " + f.overflowText : "") });
          f.chips.slice(0, 12).forEach(function (c) {
            kids.push({ kind: "button",
              id: "chip:" + f.id + ":" + c.index,
              label: c.value, icon: "star",
              ghost: !c.focused,
              disabled: f.disabled });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No tag fields" });
        return { kind: "panel",
          id: "tag-chip-token-input",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          fields: fields.map(function (f) {
            return { id: f.id, label: f.label,
              maxTags: f.maxTags,
              maxLength: f.maxLength,
              maxVisible: f.maxVisible,
              validator: f.validator,
              allowDuplicates: f.allowDuplicates,
              caseSensitive: f.caseSensitive,
              stripHash: f.stripHash,
              disabled: f.disabled,
              suggestions: f.suggestions.slice(),
              tags: f.tags.slice() };
          }),
          stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.fields))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createTagChipTokenInput({
          fields: snap.fields });
        var fs = fresh.snapshot();
        fields = [];
        fieldById = Object.create(null);
        fs.fields.forEach(defineField);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, fields: fields.length };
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
  return { createTagChipTokenInput:
    createTagChipTokenInput };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TagChipTokenInput;
if (typeof globalThis !== "undefined")
  globalThis.TagChipTokenInput = TagChipTokenInput;
