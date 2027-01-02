// Form validation / wizard model (tok-ui
// 0.99.28): pure JS, ES5, require()s nothing.
// Fields declare a type and named validators
// (required, length, numeric range, one-of,
// pattern, matches-field); steps group fields
// for a wizard with gated next, free back,
// optional-step skip and visibleWhen branching.
// Validation is deterministic and total: every
// field reports stable error codes, submit
// either emits one form-submit intent with the
// non-secret values or one form-invalid naming
// the first bad field and its step. Async
// checks (username taken, licence valid) are a
// host seam: form-check-request out, reportCheck
// back, navigation blocked by name while one is
// pending. Password fields never store their
// value -- only presence and length, for
// validation -- and never snapshot or submit;
// the host credential flow owns the secret.
var FormWizard = (function () {
  var MAX_FIELDS = 128;
  var MAX_STEPS = 32;
  var MAX_OPTIONS = 64;
  var MAX_VALUE_TEXT = 4096;
  var MAX_PATTERN = 128;
  var FIELD_TYPES = ["text", "email", "number",
    "integer", "boolean", "select", "date",
    "password"];
  var VALIDATORS = ["required", "min-length",
    "max-length", "min", "max", "one-of",
    "pattern", "matches-field"];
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
  // text: returns display text for a value.
  function text(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap || 96);
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 6) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      // A field DEFINITION may name type password;
      // secret-shaped keys anywhere else refuse.
      if (keys[i] === "type" &&
          v[keys[i]] === "password") continue;
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }

  // createFormWizard: creates the form wizard model with validated state
  // and intents.
  function createFormWizard(opts) {
    opts = isObj(opts) ? opts : {};
    var fields = Object.create(null);
    var fieldOrder = [];
    var steps = Object.create(null);
    var stepOrder = [];
    var values = Object.create(null);
    var secretMeta = Object.create(null);
    // fieldId -> {present, length}
    var touched = Object.create(null);
    var errors = Object.create(null);
    // fieldId -> [codes]
    var pendingChecks = Object.create(null);
    // fieldId -> check name
    var asyncErrors = Object.create(null);
    var currentStep = 0; // index into visible steps
    var submitted = false;
    var stats = { submits: 0, invalidSubmits: 0,
      checks: 0, stepMoves: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // cloneField: returns the clone field.
    function cloneField(f) {
      return { id: f.id, label: f.label,
        fieldType: f.fieldType,
        options: f.options.slice(),
        validators: f.validators.map(function (v) {
          return { kind: v.kind, value: v.value };
        }),
        asyncCheck: f.asyncCheck };
    }
    // normalizeValidator: normalizes the validator.
    function normalizeValidator(raw) {
      if (!isObj(raw) ||
          VALIDATORS.indexOf(raw.kind) < 0)
        return null;
      var v = { kind: raw.kind, value: null };
      if (raw.kind === "required") return v;
      if (raw.kind === "min-length" ||
          raw.kind === "max-length") {
        var n = num(raw.value);
        if (n === null || n < 0 || n > MAX_VALUE_TEXT ||
            Math.floor(n) !== n) return null;
        v.value = n;
        return v;
      }
      if (raw.kind === "min" || raw.kind === "max") {
        var m = num(raw.value);
        if (m === null) return null;
        v.value = m;
        return v;
      }
      if (raw.kind === "one-of") {
        if (!Array.isArray(raw.value) ||
            !raw.value.length ||
            raw.value.length > MAX_OPTIONS) return null;
        v.value = raw.value.map(function (o) {
          return text(String(o), 128);
        });
        return v;
      }
      if (raw.kind === "pattern") {
        var p = text(raw.value, MAX_PATTERN);
        if (!p) return null;
        try { new RegExp(p); } catch (e) {
          return null;
        }
        v.value = p;
        return v;
      }
      if (raw.kind === "matches-field") {
        var other = text(raw.value, 64);
        if (!/^[a-z][a-z0-9-]*$/.test(other))
          return null;
        v.value = other;
        return v;
      }
      return null;
    }
    // normalizeField: normalizes the field.
    function normalizeField(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id)) return null;
      var fieldType = raw.fieldType === undefined
        ? (raw.type === undefined ? "text" : raw.type)
        : raw.fieldType;
      if (FIELD_TYPES.indexOf(fieldType) < 0)
        return null;
      var options = [];
      if (raw.options !== undefined) {
        if (!Array.isArray(raw.options) ||
            raw.options.length > MAX_OPTIONS)
          return null;
        options = raw.options.map(function (o) {
          return text(String(o), 128);
        });
      }
      if (fieldType === "select" && !options.length)
        return null;
      var validators = [];
      if (raw.validators !== undefined) {
        if (!Array.isArray(raw.validators) ||
            raw.validators.length > 16) return null;
        for (var i = 0; i < raw.validators.length;
            i++) {
          var v = normalizeValidator(
            raw.validators[i]);
          if (!v) return null;
          validators.push(v);
        }
      }
      var asyncCheck = raw.asyncCheck === undefined ||
          raw.asyncCheck === null
        ? null : text(raw.asyncCheck, 64);
      if (asyncCheck !== null &&
          !/^[a-z][a-z0-9-]*$/.test(asyncCheck))
        return null;
      if (fieldType === "password" && asyncCheck)
        return null; // secrets never leave the host
      // Confirm-password equality cannot be checked
      // without storing the secret, so the
      // definition is refused; the host credential
      // flow owns that comparison.
      if (fieldType === "password" && validators.some(
          function (v) {
            return v.kind === "matches-field";
          })) return null;
      return { id: id, label: text(raw.label, 96) || id,
        fieldType: fieldType, options: options,
        validators: validators,
        asyncCheck: asyncCheck };
    }
    // addField: adds the field.
    function addField(raw) {
      var f = normalizeField(raw);
      if (!f) return { ok: false, error: "bad-field" };
      if (fields[f.id])
        return { ok: false, error: "duplicate-id",
          id: f.id };
      if (fieldOrder.length >= MAX_FIELDS)
        return { ok: false, error: "too-many-fields",
          cap: MAX_FIELDS };
      fields[f.id] = f;
      fieldOrder.push(f.id);
      if (raw && raw.initial !== undefined)
        setValue({ id: f.id, value: raw.initial });
      return { ok: true, field: cloneField(f) };
    }
    // cloneStep: steps the clone.
    function cloneStep(s) {
      return { id: s.id, title: s.title,
        fieldIds: s.fieldIds.slice(),
        optional: s.optional,
        visibleWhen: s.visibleWhen
          ? { field: s.visibleWhen.field,
              equals: s.visibleWhen.equals } : null };
    }
    // addStep: adds the step.
    function addStep(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-step" };
      var id = text(raw.id, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id) ||
          !Array.isArray(raw.fieldIds) ||
          raw.fieldIds.length > MAX_FIELDS)
        return { ok: false, error: "bad-step" };
      if (steps[id])
        return { ok: false, error: "duplicate-id",
          id: id };
      if (stepOrder.length >= MAX_STEPS)
        return { ok: false, error: "too-many-steps",
          cap: MAX_STEPS };
      for (var i = 0; i < raw.fieldIds.length; i++)
        if (!fields[raw.fieldIds[i]])
          return { ok: false, error: "unknown-field",
            field: raw.fieldIds[i] };
      var visibleWhen = null;
      if (raw.visibleWhen !== undefined) {
        if (!isObj(raw.visibleWhen) ||
            !fields[raw.visibleWhen.field])
          return { ok: false, error: "bad-step" };
        visibleWhen = { field: raw.visibleWhen.field,
          equals: raw.visibleWhen.equals };
      }
      var step = { id: id,
        title: text(raw.title, 96) || id,
        fieldIds: raw.fieldIds.slice(),
        optional: !!raw.optional,
        visibleWhen: visibleWhen };
      steps[id] = step;
      stepOrder.push(id);
      return { ok: true, step: cloneStep(step) };
    }
    // visibleSteps: reports whether it is visible the steps.
    function visibleSteps() {
      if (!stepOrder.length)
        return [{ id: "form", title: "Form",
          fieldIds: fieldOrder.slice(),
          optional: false, visibleWhen: null }];
      return stepOrder.map(function (id) {
        return steps[id];
      }).filter(function (s) {
        if (!s.visibleWhen) return true;
        return values[s.visibleWhen.field] ===
          s.visibleWhen.equals;
      });
    }
    // clampStep: clamps the step.
    function clampStep() {
      var vis = visibleSteps();
      if (currentStep > vis.length - 1)
        currentStep = Math.max(0, vis.length - 1);
      if (currentStep < 0) currentStep = 0;
      return vis;
    }

    // isEmpty: reports whether the empty condition holds.
    function isEmpty(f) {
      if (f.fieldType === "password") {
        var meta = secretMeta[f.id];
        return !meta || !meta.present;
      }
      var v = values[f.id];
      return v === undefined || v === null ||
        v === "";
    }
    // stringValue: returns the string value.
    function stringValue(f) {
      if (f.fieldType === "password") {
        var meta = secretMeta[f.id];
        // Length-only stand-in: length validators
        // work, the secret itself is not here.
        return meta && meta.present
          ? new Array(meta.length + 1).join("x") : "";
      }
      var v = values[f.id];
      return v === undefined || v === null
        ? "" : String(v);
    }
    // validateField: validates the field.
    function validateField(id) {
      var f = fields[id];
      if (!f) return ["unknown-field"];
      var codes = [];
      var empty = isEmpty(f);
      var str = stringValue(f);
      f.validators.forEach(function (v) {
        if (v.kind === "required") {
          if (empty ||
              (f.fieldType === "boolean" &&
                values[id] !== true))
            codes.push("required");
        } else if (empty) {
          return; // optional + empty skips the rest
        } else if (v.kind === "min-length") {
          if (str.length < v.value)
            codes.push("min-length");
        } else if (v.kind === "max-length") {
          if (str.length > v.value)
            codes.push("max-length");
        } else if (v.kind === "min") {
          if (!(Number(values[id]) >= v.value))
            codes.push("min");
        } else if (v.kind === "max") {
          if (!(Number(values[id]) <= v.value))
            codes.push("max");
        } else if (v.kind === "one-of") {
          if (v.value.indexOf(str) < 0)
            codes.push("one-of");
        } else if (v.kind === "pattern") {
          if (!new RegExp("^(?:" + v.value + ")$")
              .test(str.slice(0, MAX_VALUE_TEXT)))
            codes.push("pattern");
        } else if (v.kind === "matches-field") {
          var other = fields[v.value];
          if (!other ||
              other.fieldType === "password" ||
              stringValue(other) !== str)
            codes.push("matches-field");
        }
      });
      if (!empty && codes.indexOf("required") < 0) {
        if (f.fieldType === "email" &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str))
          codes.push("email");
        if (f.fieldType === "number" &&
            num(values[id]) === null)
          codes.push("number");
        if (f.fieldType === "integer" &&
            (num(values[id]) === null ||
              Math.floor(values[id]) !== values[id]))
          codes.push("integer");
        if (f.fieldType === "select" &&
            f.options.indexOf(str) < 0)
          codes.push("one-of");
        if (f.fieldType === "date" &&
            !/^\d{4}-\d{2}-\d{2}$/.test(str))
          codes.push("date");
      }
      if (asyncErrors[id]) codes.push(asyncErrors[id]);
      errors[id] = codes;
      return codes.slice();
    }
    // validateFields: validates the fields.
    function validateFields(ids) {
      var bad = [];
      ids.forEach(function (id) {
        var codes = validateField(id);
        if (codes.length)
          bad.push({ field: id, codes: codes });
      });
      return bad;
    }
    // pendingIn: returns the pending in.
    function pendingIn(ids) {
      return ids.filter(function (id) {
        return !!pendingChecks[id];
      });
    }
    // setValue: sets the value.
    function setValue(raw) {
      raw = isObj(raw) ? raw : {};
      var f = fields[raw.id];
      if (!f) return { ok: false,
        error: "unknown-field", intents: [] };
      var nowMs = num(raw.nowMs);
      touched[f.id] = true;
      submitted = false;
      delete asyncErrors[f.id];
      if (f.fieldType === "password") {
        var secret = typeof raw.value === "string"
          ? raw.value : "";
        secretMeta[f.id] = {
          present: secret.length > 0,
          length: Math.min(secret.length,
            MAX_VALUE_TEXT) };
        // The value itself is dropped here, on
        // purpose; nothing below can leak it.
      } else if (f.fieldType === "boolean") {
        values[f.id] = !!raw.value;
      } else if (f.fieldType === "number" ||
          f.fieldType === "integer") {
        var n = typeof raw.value === "string" &&
            raw.value !== ""
          ? Number(raw.value) : num(raw.value);
        values[f.id] = n === null || !isFinite(n)
          ? raw.value : n;
        if (typeof values[f.id] === "string")
          values[f.id] = values[f.id]
            .slice(0, MAX_VALUE_TEXT);
      } else {
        values[f.id] = raw.value === null ||
            raw.value === undefined
          ? "" : String(raw.value)
              .slice(0, MAX_VALUE_TEXT);
      }
      var codes = validateField(f.id);
      var intents = [];
      // Async seam: only ask the host when the
      // local rules already pass.
      if (f.asyncCheck && !codes.length &&
          !isEmpty(f)) {
        pendingChecks[f.id] = f.asyncCheck;
        stats.checks++;
        intents.push({ type: "form-check-request",
          field: f.id, check: f.asyncCheck,
          value: values[f.id], atMs: nowMs });
      } else {
        delete pendingChecks[f.id];
      }
      clampStep();
      return { ok: true, id: f.id, codes: codes,
        intents: intents };
    }
    // reportCheck: reports the check.
    function reportCheck(raw) {
      raw = isObj(raw) ? raw : {};
      var f = fields[raw.id];
      if (!f || !pendingChecks[f.id])
        return { ok: false, error: "no-pending-check",
          intents: [] };
      delete pendingChecks[f.id];
      if (raw.ok) delete asyncErrors[f.id];
      else asyncErrors[f.id] =
        text(raw.code, 48) || "async-check";
      var codes = validateField(f.id);
      return { ok: true, id: f.id, codes: codes,
        intents: [] };
    }
    // stepIntent: steps the intent.
    function stepIntent(fromId, toId, nowMs) {
      stats.stepMoves++;
      return { type: "form-step", from: fromId,
        to: toId, stepIndex: currentStep,
        stepCount: visibleSteps().length,
        atMs: nowMs };
    }
    // next: returns the next entry.
    function next(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var vis = clampStep();
      var step = vis[currentStep];
      step.fieldIds.forEach(function (id) {
        touched[id] = true;
      });
      var pending = pendingIn(step.fieldIds);
      if (pending.length)
        return { ok: false, error: "check-pending",
          fields: pending, intents: [] };
      var bad = validateFields(step.fieldIds);
      if (bad.length && !step.optional)
        return { ok: false, error: "invalid-step",
          step: step.id, fields: bad,
          intents: [{ type: "form-invalid",
            step: step.id, fields: bad,
            firstField: bad[0].field, atMs: nowMs }] };
      if (currentStep >= vis.length - 1)
        return { ok: false, error: "last-step",
          intents: [] };
      var from = step.id;
      currentStep++;
      var to = visibleSteps()[currentStep];
      return { ok: true, step: to.id,
        stepIndex: currentStep,
        skipped: bad.length ? step.id : null,
        intents: [stepIntent(from, to.id, nowMs)] };
    }
    // back: returns the back.
    function back(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var vis = clampStep();
      if (currentStep <= 0)
        return { ok: false, error: "first-step",
          intents: [] };
      var from = vis[currentStep].id;
      currentStep--;
      var to = visibleSteps()[currentStep];
      return { ok: true, step: to.id,
        stepIndex: currentStep,
        intents: [stepIntent(from, to.id, nowMs)] };
    }
    // goTo: returns the go to.
    function goTo(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var vis = clampStep();
      var target = -1;
      vis.forEach(function (s, i) {
        if (s.id === raw.step) target = i;
      });
      if (target < 0)
        return { ok: false, error: "unknown-step",
          intents: [] };
      if (target > currentStep) {
        // Forward jumps validate every step in
        // between, same gate as next().
        for (var i = currentStep; i < target; i++) {
          var bad = validateFields(vis[i].fieldIds);
          if (bad.length && !vis[i].optional)
            return { ok: false,
              error: "invalid-step", step: vis[i].id,
              fields: bad, intents: [] };
          if (pendingIn(vis[i].fieldIds).length)
            return { ok: false,
              error: "check-pending",
              step: vis[i].id, intents: [] };
        }
      }
      var from = vis[currentStep].id;
      currentStep = target;
      return { ok: true, step: raw.step,
        stepIndex: currentStep,
        intents: [stepIntent(from, raw.step, nowMs)] };
    }
    // publicValues: returns the public values.
    function publicValues() {
      var out = {};
      fieldOrder.forEach(function (id) {
        var f = fields[id];
        if (f.fieldType === "password") return;
        if (values[id] !== undefined)
          out[id] = values[id];
      });
      return out;
    }
    // submit: returns the submit.
    function submit(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var vis = clampStep();
      var allIds = [];
      vis.forEach(function (s) {
        s.fieldIds.forEach(function (id) {
          if (allIds.indexOf(id) < 0) allIds.push(id);
          touched[id] = true;
        });
      });
      var pending = pendingIn(allIds);
      if (pending.length)
        return { ok: false, error: "check-pending",
          fields: pending, intents: [] };
      var bad = [];
      var firstStep = null;
      vis.forEach(function (s) {
        var stepBad = validateFields(s.fieldIds)
          .filter(function () { return !s.optional; });
        if (stepBad.length && !firstStep)
          firstStep = s.id;
        bad = bad.concat(stepBad);
      });
      if (bad.length) {
        stats.invalidSubmits++;
        // Land the user on the first bad step.
        vis.forEach(function (s, i) {
          if (s.id === firstStep) currentStep = i;
        });
        return { ok: false, error: "invalid-form",
          step: firstStep, fields: bad,
          intents: [{ type: "form-invalid",
            step: firstStep, fields: bad,
            firstField: bad[0].field, atMs: nowMs }] };
      }
      submitted = true;
      stats.submits++;
      var hasSecretField = fieldOrder.some(
        function (id) {
          return fields[id].fieldType === "password" &&
            secretMeta[id] && secretMeta[id].present;
        });
      return { ok: true, values: publicValues(),
        intents: [{ type: "form-submit",
          values: publicValues(),
          credentialSetup: hasSecretField,
          steps: vis.map(function (s) {
            return s.id;
          }),
          atMs: nowMs }] };
    }
    // reset: resets.
    function reset(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      values = Object.create(null);
      secretMeta = Object.create(null);
      touched = Object.create(null);
      errors = Object.create(null);
      pendingChecks = Object.create(null);
      asyncErrors = Object.create(null);
      currentStep = 0;
      submitted = false;
      return { ok: true, intents: [
        { type: "form-reset", atMs: nowMs }] };
    }

    // view: builds the read-only view of the current state.
    // UI: form wizard surface descriptor/view.
    function view() {
      var vis = clampStep();
      var fieldViews = fieldOrder.map(function (id) {
        var f = fields[id];
        var out = cloneField(f);
        out.touched = !!touched[id];
        out.codes = (errors[id] || []).slice();
        out.pendingCheck = pendingChecks[id] || null;
        if (f.fieldType === "password") {
          var meta = secretMeta[id];
          out.present = !!(meta && meta.present);
          out.value = null; // never the secret
        } else {
          out.value = values[id] === undefined
            ? null : values[id];
        }
        return out;
      });
      var validFields = 0;
      fieldOrder.forEach(function (id) {
        if (!validateField(id).length) validFields++;
      });
      return { fields: fieldViews,
        steps: vis.map(cloneStep),
        stepIndex: currentStep,
        step: vis[currentStep]
          ? vis[currentStep].id : null,
        progressPct: fieldOrder.length
          ? Math.round(validFields * 100 /
              fieldOrder.length) : 100,
        submitted: submitted,
        stats: { submits: stats.submits,
          invalidSubmits: stats.invalidSubmits,
          checks: stats.checks,
          stepMoves: stats.stepMoves } };
    }

    // opts.fields / opts.steps seed the definition
    // so a host can declare a whole form at once.
    (Array.isArray(opts.fields) ? opts.fields : [])
      .slice(0, MAX_FIELDS).forEach(addField);
    (Array.isArray(opts.steps) ? opts.steps : [])
      .slice(0, MAX_STEPS).forEach(addStep);

    return {
      addField: addField,
      addStep: addStep,
      setValue: setValue,
      reportCheck: reportCheck,
      validateField: validateField,
      next: next,
      back: back,
      goTo: goTo,
      submit: submit,
      reset: reset,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: form wizard surface descriptor/view.
      descriptor: function () {
        var vis = clampStep();
        var step = vis[currentStep];
        var kids = [{ kind: "label",
          label: step ? step.title + " (" +
            (currentStep + 1) + "/" + vis.length + ")"
            : "Form" }];
        if (step) step.fieldIds.slice(0, 8)
          .forEach(function (id) {
            var f = fields[id];
            var codes = errors[id] || [];
            kids.push({ kind: "label",
              label: f.label +
                (codes.length
                  ? " - " + codes.join(", ") : ""),
              dim: !touched[id] && !codes.length });
          });
        kids.push({ kind: "button", id: "form:back",
          label: "Back", icon: "back", ghost: true,
          disabled: currentStep <= 0 });
        kids.push({ kind: "button", id: "form:next",
          label: currentStep >= vis.length - 1
            ? "Submit" : "Next",
          icon: "check", ghost: false });
        return { kind: "panel", id: "form-wizard",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          fields: fieldOrder.map(function (id) {
            return cloneField(fields[id]);
          }),
          steps: stepOrder.map(function (id) {
            return cloneStep(steps[id]);
          }),
          // Non-secret values only; password
          // presence does not even snapshot.
          values: publicValues(),
          touched: Object.keys(touched),
          step: visibleSteps()[currentStep]
            ? visibleSteps()[currentStep].id : null,
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        fields = Object.create(null);
        fieldOrder = [];
        steps = Object.create(null);
        stepOrder = [];
        values = Object.create(null);
        secretMeta = Object.create(null);
        touched = Object.create(null);
        errors = Object.create(null);
        pendingChecks = Object.create(null);
        asyncErrors = Object.create(null);
        submitted = false;
        var dropped = 0;
        (Array.isArray(snap.fields) ? snap.fields : [])
          .slice(0, MAX_FIELDS)
          .forEach(function (raw) {
            // cloneField names it fieldType; the
            // snapshot round-trips through addField.
            if (!addField(raw).ok) dropped++;
          });
        (Array.isArray(snap.steps) ? snap.steps : [])
          .slice(0, MAX_STEPS)
          .forEach(function (raw) {
            if (!addStep(raw).ok) dropped++;
          });
        if (isObj(snap.values))
          Object.keys(snap.values).forEach(
            function (id) {
              if (fields[id] &&
                  fields[id].fieldType !== "password")
                setValue({ id: id,
                  value: snap.values[id] });
            });
        // Pending async checks never restore; the
        // host re-asks by setting the value again.
        pendingChecks = Object.create(null);
        (Array.isArray(snap.touched)
          ? snap.touched : []).forEach(function (id) {
          if (fields[id]) touched[id] = true;
        });
        currentStep = 0;
        visibleSteps().forEach(function (s, i) {
          if (s.id === snap.step) currentStep = i;
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dropped: dropped,
          fields: fieldOrder.length,
          steps: stepOrder.length };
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

  return { createFormWizard: createFormWizard,
    FIELD_TYPES: FIELD_TYPES.slice(),
    VALIDATORS: VALIDATORS.slice(),
    MAX_FIELDS: MAX_FIELDS, MAX_STEPS: MAX_STEPS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FormWizard;
if (typeof globalThis !== "undefined")
  globalThis.FormWizard = FormWizard;
