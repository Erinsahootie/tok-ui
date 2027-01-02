// API client / request model (tok-ui 0.99.64):
// pure JS, ES5, require()s nothing. NO HTTP: a
// host performs requests; this is the UI state
// layer -- capped collections/requests/
// environments, deterministic request building
// ({{var}} substitution, query/header merging,
// encoding), response inspection with assertions
// and a secret-free history.
//
// SECRET REFUSAL is the point: credential values
// are never accepted, stored, snapshotted or put
// in an intent. Auth is a vault reference NAME
// the host resolves at send time; secret-named
// headers (Authorization, Cookie, X-Api-Key...),
// secret-named environment values, credentials
// in URLs and secret-looking query/body fields
// are refused by name. Exports carry a
// placeholder, responses drop Set-Cookie, and
// history keeps method/URL/status/timing only.
var ApiClient = (function () {
  var MAX_COLLECTIONS = 16, MAX_REQUESTS = 200;
  var MAX_ENVS = 16, MAX_VARS = 128;
  var MAX_HEADERS = 64, MAX_PARAMS = 64;
  var MAX_BODY = 262144, MAX_HISTORY = 100;
  var MAX_ASSERTIONS = 32;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var VAR_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
  var METHODS = ["GET", "POST", "PUT", "PATCH",
    "DELETE", "HEAD", "OPTIONS"];
  var SECRET_NAME = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key|" +
    "authorization|cookie|session", "i");
  var SECRET_HEADER = new RegExp("^(authorization|" +
    "cookie|set-cookie|x-api-key|api-key|" +
    "x-auth-token|proxy-authorization)$", "i");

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
  // Any secret-named key anywhere in the input.
  // Auth refs are exempted by the caller removing
  // the auth object first: a ref NAME is not a
  // value, but {auth:{token:"..."}} still trips
  // this through the nested key.
  function secretKeyIn(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return null;
    if (depth > 8) return "(deep)";
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      // A boolean secret flag is metadata, not a
      // value; secretNames lists are names only.
      if (keys[i] === "secret" &&
          typeof v[keys[i]] === "boolean")
        continue;
      if (SECRET_NAME.test(keys[i])) return keys[i];
      var nested = secretKeyIn(v[keys[i]],
        depth + 1);
      if (nested) return nested;
    }
    return null;
  }
  // secretInText: returns the secret in text.
  function secretInText(text) {
    return /\b(password|passwd|secret|token|api[-_]?key)\s*[:=]/i
      .test(text) ||
      /\bBearer\s+[A-Za-z0-9._~+\/-]{8,}/.test(text);
  }

  // createApiClient: creates the api client model with validated state
  // and intents.
  function createApiClient(opts) {
    opts = isObj(opts) && !secretKeyIn(opts, 0)
      ? opts : {};
    var collections = [];
    var collectionById = Object.create(null);
    var envs = [];
    var envById = Object.create(null);
    var activeEnvId = null;
    var history = [];
    var responses = Object.create(null);
    var pending = Object.create(null);
    var nextRequestSeq = 1;
    var stats = { sends: 0, responses: 0,
      assertions: 0, refusals: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      if (code.indexOf("secret") === 0)
        stats.refusals++;
      return { ok: false, error: code,
        intents: [{ type: "api-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // cleanPairs: returns the clean pairs.
    function cleanPairs(raw, cap, isHeader) {
      if (raw === undefined) return [];
      if (!Array.isArray(raw) || raw.length > cap)
        return null;
      var out = [];
      var seen = Object.create(null);
      for (var i = 0; i < raw.length; i++) {
        var p = isObj(raw[i]) ? raw[i] : {};
        var name = cleanText(p.name, 128);
        if (!name || /[\s:]/.test(name))
          return null;
        if (isHeader && SECRET_HEADER.test(name))
          return "secret-header:" + name;
        if (!isHeader && SECRET_NAME.test(name))
          return "secret-param:" + name;
        var key = name.toLowerCase();
        if (seen[key]) return null;
        seen[key] = 1;
        var value = typeof p.value === "string"
          ? p.value.slice(0, 4096) : "";
        if (secretInText(value))
          return "secret-value:" + name;
        out.push({ name: name, value: value,
          enabled: p.enabled !== false });
      }
      return out;
    }
    // cleanAuth: authenticates the clean.
    function cleanAuth(raw) {
      if (raw === undefined || raw === null)
        return { kind: "none", ref: null };
      if (!isObj(raw)) return null;
      var kind = raw.kind || "none";
      if (["none", "bearer", "basic", "api-key"]
          .indexOf(kind) < 0)
        return null;
      if (kind === "none")
        return { kind: "none", ref: null };
      // Ref is a vault NAME only. Anything that
      // looks like a value (long, spaced, padded)
      // is refused rather than stored.
      if (typeof raw.ref !== "string" ||
          !/^[A-Za-z][A-Za-z0-9._-]{0,63}$/
            .test(raw.ref))
        return "secret-ref";
      return { kind: kind, ref: raw.ref,
        header: kind === "api-key"
          ? cleanText(raw.header, 64) ||
            "X-Api-Key" : null };
    }
    // cleanRequest: requests the clean.
    function cleanRequest(raw) {
      var r = isObj(raw) ? raw : {};
      if (!ID_RE.test(r.id || "")) return null;
      var method = String(r.method || "GET")
        .toUpperCase();
      if (METHODS.indexOf(method) < 0) return null;
      if (typeof r.url !== "string" || !r.url ||
          r.url.length > 2048 ||
          /[\s\u0000-\u001f\u007f]/.test(r.url))
        return null;
      if (/^[a-z][a-z0-9+.-]*:\/\/[^\/@]*:[^\/@]*@/i
          .test(r.url))
        return "secret-url";
      var headers = cleanPairs(r.headers,
        MAX_HEADERS, true);
      if (!headers || typeof headers === "string")
        return headers;
      var params = cleanPairs(r.params,
        MAX_PARAMS, false);
      if (!params || typeof params === "string")
        return params;
      var bodyKind = r.bodyKind || "none";
      if (["none", "json", "text", "form"]
          .indexOf(bodyKind) < 0)
        return null;
      var body = typeof r.body === "string"
        ? r.body : "";
      if (body.length > MAX_BODY) return null;
      if (body && secretInText(body))
        return "secret-body";
      if (bodyKind === "json" && body) {
        try {
          var parsed = JSON.parse(body);
          var bad = secretKeyIn(parsed, 0);
          if (bad) return "secret-body:" + bad;
        } catch (e) {
          return "bad-json-body";
        }
      }
      var auth = cleanAuth(r.auth);
      if (!auth || typeof auth === "string")
        return auth;
      var assertions = [];
      if (r.assertions !== undefined) {
        if (!Array.isArray(r.assertions) ||
            r.assertions.length > MAX_ASSERTIONS)
          return null;
        for (var i = 0; i < r.assertions.length;
            i++) {
          var a = isObj(r.assertions[i])
            ? r.assertions[i] : {};
          if (["status", "json-path", "header",
              "duration"].indexOf(a.kind) < 0)
            return null;
          assertions.push({ kind: a.kind,
            path: cleanText(a.path, 128) || null,
            header: cleanText(a.header, 64) ||
              null,
            equals: a.equals === undefined
              ? null : a.equals,
            maxMs: num(a.maxMs) });
        }
      }
      return { id: r.id,
        name: cleanText(r.name, 80) || r.id,
        method: method, url: r.url,
        headers: headers, params: params,
        bodyKind: bodyKind, body: body,
        auth: auth, assertions: assertions,
        timeoutMs: clamp(Math.floor(
          num(r.timeoutMs) || 30000), 100, 300000) };
    }
    // defineCollection: returns the define collection.
    function defineCollection(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || ""))
        return invalid("bad-collection", raw.id,
          raw.nowMs);
      var bad = secretKeyIn(raw, 0);
      // auth.ref names are fine; a secret KEY is
      // not, wherever it hides.
      if (bad)
        return invalid("secret-key:" + bad, raw.id,
          raw.nowMs);
      if (!collectionById[raw.id] &&
          collections.length >= MAX_COLLECTIONS)
        return invalid("collections-full", raw.id,
          raw.nowMs);
      var headers = cleanPairs(raw.headers,
        MAX_HEADERS, true);
      if (!headers || typeof headers === "string")
        return invalid(typeof headers === "string"
          ? headers : "bad-headers", raw.id,
          raw.nowMs);
      var auth = cleanAuth(raw.auth);
      if (!auth || typeof auth === "string")
        return invalid(typeof auth === "string"
          ? auth : "bad-auth", raw.id, raw.nowMs);
      var requests = [];
      var seen = Object.create(null);
      var rawReqs = Array.isArray(raw.requests)
        ? raw.requests : [];
      if (rawReqs.length > MAX_REQUESTS)
        return invalid("requests-full", raw.id,
          raw.nowMs);
      for (var i = 0; i < rawReqs.length; i++) {
        var req = cleanRequest(rawReqs[i]);
        if (!req || typeof req === "string")
          return invalid(typeof req === "string"
            ? req : "bad-request",
            isObj(rawReqs[i]) ? rawReqs[i].id : null,
            raw.nowMs);
        if (seen[req.id])
          return invalid("duplicate-request",
            req.id, raw.nowMs);
        seen[req.id] = 1;
        requests.push(req);
      }
      var col = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        headers: headers, auth: auth,
        requests: requests };
      if (collectionById[col.id])
        collections[collections.indexOf(
          collectionById[col.id])] = col;
      else collections.push(col);
      collectionById[col.id] = col;
      return { ok: true, collectionId: col.id,
        requests: requests.length,
        intents: [{ type: "api-collection",
          collectionId: col.id, action: "define",
          requests: requests.length,
          atMs: num(raw.nowMs) }] };
    }
    // upsertRequest: requests the upsert.
    function upsertRequest(raw) {
      raw = isObj(raw) ? raw : {};
      var col = collectionById[raw.collectionId];
      if (!col)
        return invalid("bad-collection",
          raw.collectionId, raw.nowMs);
      var bad = secretKeyIn(raw.request || {}, 0);
      if (bad)
        return invalid("secret-key:" + bad,
          raw.collectionId, raw.nowMs);
      var req = cleanRequest(raw.request);
      if (!req || typeof req === "string")
        return invalid(typeof req === "string"
          ? req : "bad-request",
          isObj(raw.request) ? raw.request.id : null,
          raw.nowMs);
      var at = -1;
      col.requests.forEach(function (r, i) {
        if (r.id === req.id) at = i;
      });
      if (at < 0 && col.requests.length >=
          MAX_REQUESTS)
        return invalid("requests-full", col.id,
          raw.nowMs);
      if (at >= 0) col.requests[at] = req;
      else col.requests.push(req);
      return { ok: true, collectionId: col.id,
        requestId: req.id,
        intents: [{ type: "api-collection",
          collectionId: col.id, action: "upsert",
          requests: col.requests.length,
          atMs: num(raw.nowMs) }] };
    }
    // Environments hold plain values for non-secret
    // names (baseUrl, region) and NAMES ONLY for
    // secret ones: {name, secret:true} with no
    // value; a value for a secret name is refused.
    function defineEnvironment(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || ""))
        return invalid("bad-environment", raw.id,
          raw.nowMs);
      if (!envById[raw.id] && envs.length >= MAX_ENVS)
        return invalid("environments-full", raw.id,
          raw.nowMs);
      var vars = [];
      var rawVars = Array.isArray(raw.vars)
        ? raw.vars : [];
      if (rawVars.length > MAX_VARS)
        return invalid("vars-full", raw.id,
          raw.nowMs);
      var seen = Object.create(null);
      for (var i = 0; i < rawVars.length; i++) {
        var v = isObj(rawVars[i]) ? rawVars[i] : {};
        if (!VAR_RE.test(v.name || "") ||
            seen[v.name])
          return invalid("bad-var", v.name,
            raw.nowMs);
        seen[v.name] = 1;
        var secret = !!v.secret ||
          SECRET_NAME.test(v.name);
        if (secret && v.value !== undefined &&
            v.value !== null && v.value !== "")
          return invalid("secret-value:" + v.name,
            raw.id, raw.nowMs);
        var value = secret ? null
          : typeof v.value === "string"
            ? v.value.slice(0, 1024) : "";
        if (!secret && secretInText(value))
          return invalid("secret-value:" + v.name,
            raw.id, raw.nowMs);
        vars.push({ name: v.name, secret: secret,
          value: value });
      }
      vars.sort(function (a, b) {
        return a.name < b.name ? -1 : 1;
      });
      var env = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        vars: vars };
      if (envById[env.id])
        envs[envs.indexOf(envById[env.id])] = env;
      else envs.push(env);
      envById[env.id] = env;
      if (raw.active) activeEnvId = env.id;
      return { ok: true, environmentId: env.id,
        vars: vars.length,
        secretNames: vars.filter(function (v) {
          return v.secret;
        }).map(function (v) { return v.name; }),
        intents: [{ type: "api-environment",
          environmentId: env.id, action: "define",
          vars: vars.length,
          active: activeEnvId === env.id,
          atMs: num(raw.nowMs) }] };
    }
    // setActiveEnvironment: sets the active environment.
    function setActiveEnvironment(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.environmentId !== null &&
          !envById[raw.environmentId])
        return invalid("bad-environment",
          raw.environmentId, raw.nowMs);
      activeEnvId = raw.environmentId;
      return { ok: true,
        environmentId: activeEnvId,
        intents: [{ type: "api-environment",
          environmentId: activeEnvId,
          action: "activate",
          vars: activeEnvId
            ? envById[activeEnvId].vars.length : 0,
          active: true,
          atMs: num(raw.nowMs) }] };
    }
    // findRequest: finds the request.
    function findRequest(collectionId, requestId) {
      var col = collectionById[collectionId];
      if (!col) return null;
      for (var i = 0; i < col.requests.length; i++)
        if (col.requests[i].id === requestId)
          return { collection: col,
            request: col.requests[i] };
      return null;
    }
    // Substitute {{var}}: plain vars inline, secret
    // vars stay as {{name}} placeholders for the
    // host vault, unknown vars are named.
    function substitute(text, env, missing) {
      return text.replace(
        /\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g,
        function (m, name) {
          var v = env ? env.vars.filter(
            function (x) { return x.name === name; }
          )[0] : null;
          if (!v) {
            if (missing.indexOf(name) < 0)
              missing.push(name);
            return m;
          }
          return v.secret ? m : v.value;
        });
    }
    // buildRequest: builds the request.
    function buildRequest(raw) {
      raw = isObj(raw) ? raw : {};
      var found = findRequest(raw.collectionId,
        raw.requestId);
      if (!found)
        return invalid("unknown-request",
          raw.requestId, raw.nowMs);
      var col = found.collection;
      var req = found.request;
      var env = envById[raw.environmentId ||
        activeEnvId] || null;
      var missing = [];
      var url = substitute(req.url, env, missing);
      var params = req.params.filter(function (p) {
        return p.enabled;
      }).map(function (p) {
        return { name: p.name,
          value: substitute(p.value, env, missing) };
      });
      if (params.length) {
        var qs = params.map(function (p) {
          return encodeURIComponent(p.name) + "=" +
            encodeURIComponent(p.value)
              .replace(/%7B%7B/g, "{{")
              .replace(/%7D%7D/g, "}}");
        }).join("&");
        url += (url.indexOf("?") >= 0 ? "&" : "?") +
          qs;
      }
      var headerMap = Object.create(null);
      var headerOrder = [];
      col.headers.concat(req.headers)
        .forEach(function (h) {
          if (!h.enabled) return;
          var key = h.name.toLowerCase();
          if (!headerMap[key]) headerOrder.push(key);
          headerMap[key] = { name: h.name,
            value: substitute(h.value, env,
              missing) };
        });
      var body = req.bodyKind === "none" ? ""
        : substitute(req.body, env, missing);
      var auth = req.auth.kind !== "none"
        ? req.auth : col.auth;
      var built = { collectionId: col.id,
        requestId: req.id, method: req.method,
        url: url,
        headers: headerOrder.map(function (k) {
          return headerMap[k];
        }),
        bodyKind: req.bodyKind, body: body,
        auth: clone(auth), missing: missing.sort(),
        timeoutMs: req.timeoutMs,
        environmentId: env ? env.id : null };
      return { ok: true, built: built,
        intents: [] };
    }
    // sendRequest: sends the request.
    function sendRequest(raw) {
      var built = buildRequest(raw);
      if (!built.ok) return built;
      if (built.built.missing.length)
        return invalid("missing-vars:" +
          built.built.missing.join(","),
          raw.requestId, raw.nowMs);
      var seq = nextRequestSeq++;
      pending[seq] = { collectionId:
          built.built.collectionId,
        requestId: built.built.requestId,
        method: built.built.method,
        url: built.built.url,
        atMs: num(raw.nowMs) };
      stats.sends++;
      return { ok: true, seq: seq,
        built: built.built,
        intents: [{ type: "api-request",
          seq: seq,
          collectionId: built.built.collectionId,
          requestId: built.built.requestId,
          method: built.built.method,
          url: built.built.url,
          headers: built.built.headers,
          bodyKind: built.built.bodyKind,
          body: built.built.body,
          // Ref only: the host resolves the value
          // from its vault, it never transits here.
          authKind: built.built.auth.kind,
          authRef: built.built.auth.ref,
          timeoutMs: built.built.timeoutMs,
          atMs: num(raw.nowMs) }] };
    }
    // jsonPath: returns the json path.
    function jsonPath(obj, path) {
      if (!path) return undefined;
      var parts = path.replace(/^\$\.?/, "")
        .split(".").filter(Boolean);
      var cur = obj;
      for (var i = 0; i < parts.length; i++) {
        if (cur === null ||
            typeof cur !== "object")
          return undefined;
        cur = cur[parts[i]];
      }
      return cur;
    }
    // applyResponse: applies the response.
    function applyResponse(raw) {
      raw = isObj(raw) ? raw : {};
      var sent = pending[raw.seq];
      if (!sent)
        return invalid("unknown-seq", null,
          raw.nowMs);
      delete pending[raw.seq];
      var status = Math.floor(num(raw.status) || 0);
      if (status < 100 || status > 599)
        return invalid("bad-status", sent.requestId,
          raw.nowMs);
      var headers = [];
      var droppedHeaders = [];
      (Array.isArray(raw.headers) ? raw.headers : [])
        .slice(0, MAX_HEADERS).forEach(
          function (h) {
            h = isObj(h) ? h : {};
            var name = cleanText(h.name, 128);
            if (!name) return;
            if (SECRET_HEADER.test(name)) {
              droppedHeaders.push(name);
              return;
            }
            headers.push({ name: name,
              value: cleanText(String(
                h.value === undefined ? "" : h.value),
                1024) });
          });
      var body = typeof raw.body === "string"
        ? raw.body : "";
      var truncated = body.length > MAX_BODY;
      if (truncated) body = body.slice(0, MAX_BODY);
      var json = null, jsonError = null;
      if (body) {
        try { json = JSON.parse(body); }
        catch (e) { jsonError = "not-json"; }
      }
      var durationMs = clamp(Math.floor(
        num(raw.durationMs) || 0), 0, 3600000);
      var found = findRequest(sent.collectionId,
        sent.requestId);
      // assertions: returns the assertions.
      var assertions = (found
        ? found.request.assertions : []).map(
        function (a) {
          var pass = false, actual = null;
          if (a.kind === "status") {
            actual = status;
            pass = status === a.equals;
          } else if (a.kind === "json-path") {
            actual = jsonPath(json, a.path);
            pass = JSON.stringify(actual) ===
              JSON.stringify(a.equals);
          } else if (a.kind === "header") {
            var hit = headers.filter(function (h) {
              return h.name.toLowerCase() ===
                String(a.header || "").toLowerCase();
            })[0];
            actual = hit ? hit.value : null;
            pass = a.equals === null
              ? !!hit : actual === a.equals;
          } else if (a.kind === "duration") {
            actual = durationMs;
            pass = a.maxMs !== null &&
              durationMs <= a.maxMs;
          }
          return { kind: a.kind, path: a.path,
            header: a.header, pass: pass,
            actual: actual === undefined
              ? null : actual };
        });
      stats.assertions += assertions.length;
      var response = { seq: raw.seq,
        collectionId: sent.collectionId,
        requestId: sent.requestId,
        status: status, headers: headers,
        droppedHeaders: droppedHeaders,
        body: body, truncated: truncated,
        json: json, jsonError: jsonError,
        durationMs: durationMs,
        assertions: assertions,
        assertionsPassed: assertions.filter(
          function (a) { return a.pass; }).length,
        atMs: num(raw.nowMs) };
      responses[sent.collectionId + "/" +
        sent.requestId] = response;
      history.unshift({ seq: raw.seq,
        collectionId: sent.collectionId,
        requestId: sent.requestId,
        method: sent.method, url: sent.url,
        status: status, durationMs: durationMs,
        atMs: num(raw.nowMs) });
      if (history.length > MAX_HISTORY)
        history.length = MAX_HISTORY;
      stats.responses++;
      return { ok: true, response: clone(response),
        intents: [{ type: "api-response",
          seq: raw.seq,
          collectionId: sent.collectionId,
          requestId: sent.requestId,
          status: status,
          durationMs: durationMs,
          assertionsPassed:
            response.assertionsPassed,
          assertions: assertions.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportRequest: exports the request.
    function exportRequest(raw) {
      var built = buildRequest(raw);
      if (!built.ok) return built;
      var b = built.built;
      var format = raw.format === "json"
        ? "json" : "curl";
      var text;
      if (format === "json") {
        text = JSON.stringify({ method: b.method,
          url: b.url, headers: b.headers,
          body: b.body,
          auth: { kind: b.auth.kind,
            ref: b.auth.ref } }, null, 2);
      } else {
        var parts = ["curl -X " + b.method + " " +
          "'" + b.url.replace(/'/g, "'\\''") + "'"];
        b.headers.forEach(function (h) {
          parts.push("-H '" + h.name + ": " +
            h.value.replace(/'/g, "'\\''") + "'");
        });
        if (b.auth.kind === "bearer")
          parts.push("-H 'Authorization: Bearer " +
            "${" + b.auth.ref + "}'");
        else if (b.auth.kind === "api-key")
          parts.push("-H '" +
            (b.auth.header || "X-Api-Key") + ": " +
            "${" + b.auth.ref + "}'");
        else if (b.auth.kind === "basic")
          parts.push("-u '${" + b.auth.ref + "}'");
        if (b.body)
          parts.push("--data '" +
            b.body.replace(/'/g, "'\\''") + "'");
        text = parts.join(" \\\n  ");
      }
      return { ok: true, format: format,
        text: text, missing: b.missing,
        intents: [{ type: "api-export",
          collectionId: b.collectionId,
          requestId: b.requestId, format: format,
          atMs: num(raw.nowMs) }] };
    }
    (Array.isArray(opts.collections)
      ? opts.collections : []).forEach(
        defineCollection);
    (Array.isArray(opts.environments)
      ? opts.environments : []).forEach(
        defineEnvironment);
    return {
      defineCollection: defineCollection,
      upsertRequest: upsertRequest,
      defineEnvironment: defineEnvironment,
      setActiveEnvironment: setActiveEnvironment,
      buildRequest: buildRequest,
      sendRequest: sendRequest,
      applyResponse: applyResponse,
      exportRequest: exportRequest,
      // view: builds the read-only view of the current state.
      // UI: api client surface descriptor/view.
      view: function () {
        return { collections: clone(collections),
          environments: clone(envs),
          activeEnvironmentId: activeEnvId,
          history: clone(history),
          pending: Object.keys(pending).length,
          responses: clone(responses),
          stats: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: api client surface descriptor/view.
      descriptor: function () {
        var kids = [];
        collections.forEach(function (col) {
          kids.push({ kind: "label",
            label: col.label + ": " +
              col.requests.length + " requests" });
          col.requests.slice(0, 8).forEach(
            function (r) {
              kids.push({ kind: "button",
                id: "api:" + col.id + ":" + r.id,
                label: r.method + " " + r.name,
                icon: "send", ghost: true });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No collections" });
        return { kind: "panel", id: "api-client",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          collections: clone(collections),
          environments: clone(envs),
          activeEnvironmentId: activeEnvId,
          stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || secretKeyIn(snap, 0) ||
            !Array.isArray(snap.collections))
          return { ok: false, error: "bad-snapshot" };
        collections = [];
        collectionById = Object.create(null);
        envs = [];
        envById = Object.create(null);
        history = [];
        responses = Object.create(null);
        pending = Object.create(null);
        snap.collections.slice(0, MAX_COLLECTIONS)
          .forEach(function (c) {
            if (isObj(c)) defineCollection(c);
          });
        (Array.isArray(snap.environments)
          ? snap.environments : [])
          .slice(0, MAX_ENVS).forEach(function (e) {
            if (isObj(e)) defineEnvironment(e);
          });
        activeEnvId = envById[
          snap.activeEnvironmentId]
          ? snap.activeEnvironmentId : null;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          collections: collections.length,
          environments: envs.length };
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
  return { createApiClient: createApiClient };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ApiClient;
if (typeof globalThis !== "undefined")
  globalThis.ApiClient = ApiClient;
