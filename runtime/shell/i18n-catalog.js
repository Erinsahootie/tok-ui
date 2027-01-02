// i18n string-catalog model (tok-ui 0.99.15):
// pure JS, ES5, require()s nothing. Shell surfaces
// hard-code English labels today ("no dock
// icons", "minimize", "3 more queued"); before a
// host localizes them there needs to be one
// stated catalog shape. This is that model:
// locales register key -> message (string, or
// plural forms {zero,one,two,few,many,other}),
// lookup walks the fallback chain
// (pt-BR -> pt -> default), {name} placeholders
// interpolate from vars, count picks a plural
// form by the locale's rule.
//
// Honesty rules, same as the other models:
// validation never throws; a missing key renders
// as the key itself (visible, greppable) and is
// recorded in missingKeys(); a missing var leaves
// {name} in the output and is reported by
// format(); a conflicting re-registration is
// refused unless {replace:true}; coverage() and
// audit() report untranslated keys, placeholder
// mismatches against the default locale and
// plural forms missing "other". Caps: 32 locales,
// 2000 keys/locale, 500 chars/message.
// Number/date formatting is NOT claimed here --
// that is the host's Intl; this model owns
// strings, plurals and text direction only.
// DEFAULT_MESSAGES is the en shell catalog for
// the descriptor surfaces; other locales are
// host/translator-supplied, none invented here.
var I18nCatalog = (function () {
  var MAX_LOCALES = 32;
  var MAX_KEYS = 2000;
  var MAX_MESSAGE = 500;
  var LOCALE_RE =
    /^[a-z]{2,3}(-[A-Za-z]{2,4})?(-[A-Za-z0-9]{2,8})*$/;
  var KEY_RE = /^[a-z][a-z0-9]*([._-][a-z0-9]+)*$/;
  var PLURAL_FORMS = ["zero", "one", "two", "few",
    "many", "other"];
  var RTL = { ar: 1, he: 1, fa: 1, ur: 1, ps: 1,
    dv: 1, yi: 1, ckb: 1 };

  var DEFAULT_MESSAGES = {
    "shell.dock.empty": "no dock icons",
    "shell.dock.editing": "editing dock",
    "shell.notifications.empty": "no notifications",
    "shell.notifications.dnd": "do not disturb",
    "shell.notifications.queued": {
      one: "{count} more queued",
      other: "{count} more queued" },
    "shell.launcher.apps": "apps",
    "shell.launcher.empty": "no apps",
    "shell.launcher.results":
      "results for {query}",
    "shell.windows.count": {
      one: "{count} window",
      other: "{count} windows" },
    "shell.windows.empty": "no windows",
    "shell.windows.more": {
      one: "{count} more window",
      other: "{count} more windows" },
    "shell.workspaces.empty": "workspace empty",
    "shell.clipboard.empty": "clipboard empty",
    "shell.clipboard.more": {
      one: "{count} more entry",
      other: "{count} more entries" },
    "window.minimize": "minimize",
    "window.maximize": "maximize",
    "window.restore": "restore",
    "window.close": "close",
    "window.minimized": "minimized",
    "window.maximized": "maximized",
    "window.closed": "closed"
  };

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // base: returns the base.
  function base(locale) {
    return String(locale || "").split("-")[0]
      .toLowerCase();
  }
  // direction: returns the direction.
  function direction(locale) {
    return RTL[base(locale)] ? "rtl" : "ltr";
  }
  // Plural category for a count. Stated subset of
  // CLDR rules; an unlisted language uses the
  // one/other rule. Non-finite/negative counts
  // read as "other" (never throws).
  function pluralCategory(locale, count) {
    var lang = base(locale);
    var n = Number(count);
    if (!isFinite(n) || n < 0) return "other";
    if (["ja", "zh", "ko", "th", "vi", "id", "ms"]
        .indexOf(lang) >= 0)
      return "other";
    if (lang === "fr" || lang === "pt")
      return n === 0 || n === 1 ? "one" : "other";
    if (lang === "ar") {
      if (n === 0) return "zero";
      if (n === 1) return "one";
      if (n === 2) return "two";
      var m100 = n % 100;
      if (m100 >= 3 && m100 <= 10) return "few";
      if (m100 >= 11 && m100 <= 99) return "many";
      return "other";
    }
    if (["ru", "uk", "hr", "sr", "bs"]
        .indexOf(lang) >= 0) {
      var m10 = n % 10, h100 = n % 100;
      if (m10 === 1 && h100 !== 11) return "one";
      if (m10 >= 2 && m10 <= 4 &&
          (h100 < 12 || h100 > 14)) return "few";
      return "many";
    }
    if (["pl", "cs", "sk"].indexOf(lang) >= 0) {
      if (n === 1) return "one";
      if (n >= 2 && n <= 4) return "few";
      return "many";
    }
    return n === 1 ? "one" : "other";
  }
  // placeholders: returns the placeholders.
  function placeholders(message) {
    var out = [], seen = {};
    String(message).replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g,
      function (_, name) {
        if (!seen[name]) { seen[name] = 1; out.push(name); }
        return _;
      });
    return out;
  }
  // cleanMessage: returns the clean message.
  function cleanMessage(raw, errors, key) {
    if (typeof raw === "string") {
      if (!raw || raw.length > MAX_MESSAGE) {
        errors.push("bad-message:" + key);
        return null;
      }
      return raw;
    }
    if (isObj(raw)) {
      var forms = {}, any = false;
      for (var f in raw) {
        if (PLURAL_FORMS.indexOf(f) < 0 ||
            typeof raw[f] !== "string" || !raw[f] ||
            raw[f].length > MAX_MESSAGE) {
          errors.push("bad-plural:" + key + ":" + f);
          return null;
        }
        forms[f] = raw[f]; any = true;
      }
      if (!any || !forms.other) {
        errors.push("plural-needs-other:" + key);
        return null;
      }
      return forms;
    }
    errors.push("bad-message:" + key);
    return null;
  }
  // sameMessage: returns the same message.
  function sameMessage(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // createCatalog: creates the catalog model with validated state and
  // intents.
  function createCatalog(opts) {
    opts = isObj(opts) ? opts : {};
    var defaultLocale =
      typeof opts.defaultLocale === "string" &&
      LOCALE_RE.test(opts.defaultLocale)
        ? opts.defaultLocale : "en";
    var locale = defaultLocale;
    var catalogs = {}; // locale -> {key: message}
    var missing = {};  // key -> true, capped report

    // registerLocale: registers the locale.
    function registerLocale(loc, messages, regOpts) {
      regOpts = isObj(regOpts) ? regOpts : {};
      var errors = [];
      if (typeof loc !== "string" ||
          !LOCALE_RE.test(loc))
        return { ok: false, errors: ["bad-locale"],
          added: 0, conflicts: [] };
      if (!isObj(messages))
        return { ok: false, errors: ["bad-messages"],
          added: 0, conflicts: [] };
      if (!catalogs[loc] &&
          Object.keys(catalogs).length >= MAX_LOCALES)
        return { ok: false, errors: ["too-many-locales"],
          added: 0, conflicts: [] };
      var target = catalogs[loc] || (catalogs[loc] = {});
      var added = 0, conflicts = [];
      Object.keys(messages).forEach(function (key) {
        if (!KEY_RE.test(key)) {
          errors.push("bad-key:" + key);
          return;
        }
        var msg = cleanMessage(messages[key],
          errors, key);
        if (msg === null) return;
        if (target[key] !== undefined &&
            !sameMessage(target[key], msg) &&
            !regOpts.replace) {
          conflicts.push(key);
          return;
        }
        if (target[key] === undefined &&
            Object.keys(target).length >= MAX_KEYS) {
          errors.push("too-many-keys:" + key);
          return;
        }
        if (target[key] === undefined ||
            !sameMessage(target[key], msg))
          added++;
        target[key] = msg;
      });
      return { ok: !errors.length && !conflicts.length,
        errors: errors, added: added,
        conflicts: conflicts };
    }

    // chain: returns the chain.
    function chain(loc) {
      var out = [], cur = String(loc || locale);
      while (cur) {
        if (out.indexOf(cur) < 0) out.push(cur);
        var cut = cur.lastIndexOf("-");
        cur = cut > 0 ? cur.slice(0, cut) : "";
      }
      if (out.indexOf(defaultLocale) < 0)
        out.push(defaultLocale);
      return out;
    }
    // lookup: looks up.
    function lookup(key, loc) {
      var links = chain(loc);
      for (var i = 0; i < links.length; i++) {
        var cat = catalogs[links[i]];
        if (cat && cat[key] !== undefined)
          return { message: cat[key],
            localeUsed: links[i],
            fallback: links[i] !== (loc || locale) };
      }
      return null;
    }
    // format(key, {locale, vars, count}) ->
    // {ok, text, localeUsed, fallback, missingKey,
    //  missingVars, plural}
    function format(key, fmtOpts) {
      fmtOpts = isObj(fmtOpts) ? fmtOpts : {};
      var loc = fmtOpts.locale || locale;
      var vars = isObj(fmtOpts.vars) ? fmtOpts.vars : {};
      if (fmtOpts.count !== undefined &&
          vars.count === undefined) {
        var merged = { count: fmtOpts.count };
        Object.keys(vars).forEach(function (k) {
          merged[k] = vars[k];
        });
        vars = merged;
      }
      var hit = typeof key === "string"
        ? lookup(key, loc) : null;
      if (!hit) {
        if (typeof key === "string" &&
            Object.keys(missing).length < 200)
          missing[key] = true;
        return { ok: false, text: String(key),
          localeUsed: null, fallback: false,
          missingKey: true, missingVars: [],
          plural: null };
      }
      var message = hit.message, plural = null;
      if (isObj(message)) {
        plural = pluralCategory(hit.localeUsed,
          fmtOpts.count);
        message = message[plural] || message.other;
      }
      var missingVars = [];
      var text = message.replace(
        /\{([A-Za-z][A-Za-z0-9_]*)\}/g,
        function (whole, name) {
          if (vars[name] === undefined) {
            if (missingVars.indexOf(name) < 0)
              missingVars.push(name);
            return whole;
          }
          return String(vars[name]);
        });
      return { ok: !missingVars.length, text: text,
        localeUsed: hit.localeUsed,
        fallback: hit.fallback, missingKey: false,
        missingVars: missingVars, plural: plural };
    }
    // coverage: returns the coverage.
    function coverage(loc) {
      var baseCat = catalogs[defaultLocale] || {};
      var keys = Object.keys(baseCat).sort();
      var cat = catalogs[loc] || {};
      var missingKeys = keys.filter(function (k) {
        return cat[k] === undefined;
      });
      return { locale: loc, total: keys.length,
        translated: keys.length - missingKeys.length,
        missing: missingKeys,
        percent: keys.length
          ? Math.round((keys.length -
              missingKeys.length) / keys.length * 100)
          : 100 };
    }
    // audit: audits.
    function audit() {
      var problems = [];
      var baseCat = catalogs[defaultLocale] || {};
      Object.keys(catalogs).sort()
        .forEach(function (loc) {
          Object.keys(catalogs[loc]).sort()
            .forEach(function (key) {
              var msg = catalogs[loc][key];
              var ref = baseCat[key];
              if (ref === undefined &&
                  loc !== defaultLocale)
                problems.push({ locale: loc, key: key,
                  rule: "not-in-default" });
              if (isObj(msg) && !msg.other)
                problems.push({ locale: loc, key: key,
                  rule: "plural-needs-other" });
              if (ref !== undefined &&
                  loc !== defaultLocale) {
                var want = placeholders(isObj(ref)
                  ? ref.other : ref).sort().join(",");
                var got = placeholders(isObj(msg)
                  ? (msg.other || "") : msg)
                  .sort().join(",");
                if (want !== got)
                  problems.push({ locale: loc,
                    key: key,
                    rule: "placeholder-mismatch",
                    want: want, got: got });
              }
            });
        });
      return { ok: !problems.length,
        problems: problems,
        locales: Object.keys(catalogs).sort() };
    }
    // snapshot: returns a serialisable snapshot of the state for the host
    // to persist.
    function snapshot() {
      return { defaultLocale: defaultLocale,
        locale: locale,
        catalogs: JSON.parse(JSON.stringify(catalogs)) };
    }
    // restore: restores state from a snapshot, validating every field.
    function restore(snap) {
      if (!isObj(snap) || !isObj(snap.catalogs))
        return { ok: false, errors: ["bad-snapshot"] };
      var fresh = createCatalog({
        defaultLocale: snap.defaultLocale });
      var errors = [];
      Object.keys(snap.catalogs).forEach(function (loc) {
        var r = fresh.registerLocale(loc,
          snap.catalogs[loc]);
        if (!r.ok) errors.push(loc);
      });
      if (errors.length)
        return { ok: false, errors: errors };
      catalogs = fresh.snapshot().catalogs;
      defaultLocale = fresh.snapshot().defaultLocale;
      locale = typeof snap.locale === "string" &&
        LOCALE_RE.test(snap.locale)
        ? snap.locale : defaultLocale;
      missing = {};
      return { ok: true,
        locales: Object.keys(catalogs).sort() };
    }

    var model = {
      registerLocale: registerLocale,
      format: format,
      // t: returns the t.
      t: function (key, fmtOpts) {
        return format(key, fmtOpts).text;
      },
      // setLocale: sets the locale.
      setLocale: function (loc) {
        if (typeof loc !== "string" ||
            !LOCALE_RE.test(loc))
          return { ok: false, errors: ["bad-locale"] };
        locale = loc;
        return { ok: true, locale: locale,
          direction: direction(locale) };
      },
      // locale: returns the locale.
      locale: function () { return locale; },
      // defaultLocale: returns the default locale.
      defaultLocale: function () {
        return defaultLocale;
      },
      // direction: returns the direction.
      direction: function (loc) {
        return direction(loc || locale);
      },
      // availableLocales: returns the available locales.
      availableLocales: function () {
        return Object.keys(catalogs).sort();
      },
      // keys: returns the keys.
      keys: function (loc) {
        return Object.keys(
          catalogs[loc || defaultLocale] || {}).sort();
      },
      coverage: coverage,
      audit: audit,
      // missingKeys: returns the missing keys.
      missingKeys: function () {
        return Object.keys(missing).sort();
      },
      snapshot: snapshot,
      restore: restore
    };
    if (opts.withDefaults !== false)
      registerLocale(defaultLocale, DEFAULT_MESSAGES);
    return model;
  }

  return { createCatalog: createCatalog,
    pluralCategory: pluralCategory,
    direction: direction,
    DEFAULT_MESSAGES: DEFAULT_MESSAGES,
    MAX_LOCALES: MAX_LOCALES, MAX_KEYS: MAX_KEYS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = I18nCatalog;
if (typeof globalThis !== "undefined")
  globalThis.I18nCatalog = I18nCatalog;
