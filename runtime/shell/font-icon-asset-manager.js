// Font / icon asset manager model (tok-ui
// 0.99.72): pure JS, ES5, require()s nothing.
// No font parsing, no rendering, no installs:
// the host scans asset files and does the
// installing; this model owns the library
// (fonts with family/style/weight/variable
// axes/coverage ranges/license, icon themes
// with per-size symbolic/full-color variants),
// duplicate detection, preview planning (glyph
// coverage for a sample with missing codepoints
// named, deterministic fallback chain, nearest
// icon size and variant), install plans
// (system scope confirm-gated, conflicts named),
// deterministic export (CSS @font-face,
// fontconfig aliases, icon-theme index, JSON
// manifest; non-redistributable assets are
// excluded and named, never silently shipped),
// and an audit (missing standard icon sizes or
// symbolic variants, unknown licenses, basic-
// Latin coverage gaps, oversize assets, naming).
// Library metadata snapshots; previews and
// audit findings never do.
var FontIconAssetManager = (function () {
  var MAX_FONTS = 256, MAX_ICONS = 4096;
  var MAX_THEMES = 32, MAX_RANGES = 64;
  var MAX_SAMPLE = 256;
  var FONT_FORMATS = ["ttf", "otf", "woff",
    "woff2", "ttc"];
  var ICON_FORMATS = ["svg", "png", "xpm"];
  var STYLES = ["normal", "italic", "oblique"];
  var STANDARD_SIZES = [16, 24, 32, 48, 64];
  var LICENSES = ["ofl-1.1", "apache-2.0", "mit",
    "gpl-3.0-or-later", "lgpl-3.0-or-later",
    "cc-by-4.0", "cc0-1.0", "proprietary",
    "unknown"];
  var REDISTRIBUTABLE = { "ofl-1.1": 1,
    "apache-2.0": 1, "mit": 1,
    "gpl-3.0-or-later": 1,
    "lgpl-3.0-or-later": 1, "cc-by-4.0": 1,
    "cc0-1.0": 1 };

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
  // slug: builds a slug id from display text.
  function slug(v) {
    return cleanText(v, 96).toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }
  // checkFont: checks the font.
  function checkFont(raw) {
    if (!isObj(raw)) return null;
    var family = cleanText(raw.family, 96);
    if (!family) return null;
    if (FONT_FORMATS.indexOf(raw.format) < 0)
      return null;
    var weight = clamp(Math.floor(
      num(raw.weight) === null ? 400 : raw.weight),
      100, 900);
    var style = STYLES.indexOf(raw.style) >= 0
      ? raw.style : "normal";
    var ranges = [];
    if (raw.coverage !== undefined) {
      if (!Array.isArray(raw.coverage) ||
          raw.coverage.length > MAX_RANGES)
        return null;
      for (var i = 0; i < raw.coverage.length;
          i++) {
        var r = raw.coverage[i];
        if (!Array.isArray(r) || r.length !== 2 ||
            num(r[0]) === null || num(r[1]) === null ||
            r[0] < 0 || r[1] < r[0] ||
            r[1] > 1114111)
          return null;
        ranges.push([Math.floor(r[0]),
          Math.floor(r[1])]);
      }
      ranges.sort(function (a, b) {
        return a[0] - b[0];
      });
    }
    var axes = [];
    if (Array.isArray(raw.axes))
      axes = raw.axes.slice(0, 8).filter(isObj)
        .map(function (a) {
          return { tag: cleanText(a.tag, 4),
            min: num(a.min), max: num(a.max),
            default: num(a.default) };
        }).filter(function (a) {
          return a.tag.length === 4 &&
            a.min !== null && a.max !== null &&
            a.min <= a.max;
        });
    return { id: cleanText(raw.id, 96) ||
        (slug(family) + "-" + weight + "-" + style),
      kind: "font", family: family, style: style,
      weight: weight, format: raw.format,
      variable: axes.length > 0, axes: axes,
      coverage: ranges,
      license: LICENSES.indexOf(raw.license) >= 0
        ? raw.license : "unknown",
      source: cleanText(raw.source, 256) || null,
      sizeBytes: clamp(Math.floor(
        num(raw.sizeBytes) || 0), 0, 67108864),
      monospace: !!raw.monospace,
      enabled: raw.enabled !== false,
      favorite: !!raw.favorite };
  }
  // checkIcon: checks the icon.
  function checkIcon(raw) {
    if (!isObj(raw)) return null;
    var theme = cleanText(raw.theme, 64);
    var name = cleanText(raw.name, 96);
    if (!theme || !name) return null;
    if (ICON_FORMATS.indexOf(raw.format) < 0)
      return null;
    var sizes = [];
    if (Array.isArray(raw.sizes))
      raw.sizes.slice(0, 16).forEach(function (s) {
        var n = Math.floor(num(s) || 0);
        if (n >= 8 && n <= 512 &&
            sizes.indexOf(n) < 0)
          sizes.push(n);
      });
    sizes.sort(function (a, b) { return a - b; });
    if (!sizes.length && raw.format !== "svg")
      return null;
    if (!sizes.length) sizes = [16, 24, 32, 48, 64];
    return { id: cleanText(raw.id, 128) ||
        (slug(theme) + "/" + name),
      kind: "icon", theme: theme, name: name,
      category: cleanText(raw.category, 48) ||
        "apps",
      format: raw.format, sizes: sizes,
      style: raw.style === "symbolic"
        ? "symbolic" : "full-color",
      variants: Array.isArray(raw.variants)
        ? raw.variants.slice(0, 4).filter(
            function (v) {
              return v === "dark" || v === "light";
            }) : [],
      license: LICENSES.indexOf(raw.license) >= 0
        ? raw.license : "unknown",
      source: cleanText(raw.source, 256) || null,
      sizeBytes: clamp(Math.floor(
        num(raw.sizeBytes) || 0), 0, 16777216),
      enabled: raw.enabled !== false,
      favorite: !!raw.favorite };
  }
  // covers: returns the covers.
  function covers(font, codepoint) {
    return font.coverage.some(function (r) {
      return codepoint >= r[0] &&
        codepoint <= r[1];
    });
  }

  // createFontIconAssetManager: creates the font icon asset manager
  // model with validated state and intents.
  function createFontIconAssetManager(opts) {
    opts = isObj(opts) ? opts : {};
    var fonts = [], icons = [];
    var stats = { library: 0, inspects: 0,
      installs: 0, exports: 0, audits: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "asset-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // themes: returns the themes.
    function themes() {
      var seen = Object.create(null), out = [];
      icons.forEach(function (i) {
        if (!seen[i.theme]) {
          seen[i.theme] = true;
          out.push(i.theme);
        }
      });
      return out.sort();
    }
    // library: returns the library.
    function library(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action;
      var changed = null;
      if (action === "add-font") {
        var font = checkFont(raw.font);
        if (!font) return invalid("bad-font", null,
          raw.nowMs);
        if (fonts.length >= MAX_FONTS)
          return invalid("fonts-full", font.id,
            raw.nowMs);
        var dup = fonts.some(function (f) {
          return f.id === font.id ||
            (f.family.toLowerCase() ===
              font.family.toLowerCase() &&
             f.weight === font.weight &&
             f.style === font.style &&
             f.format === font.format);
        });
        if (dup)
          return invalid("duplicate-font", font.id,
            raw.nowMs);
        fonts.push(font);
        changed = font.id;
      } else if (action === "add-icon") {
        var icon = checkIcon(raw.icon);
        if (!icon) return invalid("bad-icon", null,
          raw.nowMs);
        if (icons.length >= MAX_ICONS)
          return invalid("icons-full", icon.id,
            raw.nowMs);
        if (themes().indexOf(icon.theme) < 0 &&
            themes().length >= MAX_THEMES)
          return invalid("themes-full", icon.theme,
            raw.nowMs);
        var dupIcon = icons.some(function (i) {
          return i.id === icon.id;
        });
        if (dupIcon)
          return invalid("duplicate-icon", icon.id,
            raw.nowMs);
        icons.push(icon);
        changed = icon.id;
      } else if (action === "remove" ||
          action === "favorite" ||
          action === "enable" ||
          action === "disable") {
        var pool = raw.kind === "icon"
          ? icons : fonts;
        var at = -1;
        pool.forEach(function (a, i) {
          if (a.id === raw.id) at = i;
        });
        if (at < 0)
          return invalid("unknown-asset", raw.id,
            raw.nowMs);
        if (action === "remove")
          pool.splice(at, 1);
        else if (action === "favorite")
          pool[at].favorite = !pool[at].favorite;
        else
          pool[at].enabled = action === "enable";
        changed = raw.id;
      } else {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      stats.library++;
      return { ok: true, action: action,
        assetId: changed, fonts: fonts.length,
        icons: icons.length, themes: themes(),
        intents: [{ type: "asset-library",
          action: action, assetId: changed,
          fonts: fonts.length, icons: icons.length,
          atMs: num(raw.nowMs) }] };
    }
    // fallbackChain: returns the fallback chain.
    function fallbackChain(font, codepoint) {
      // Enabled fonts covering the codepoint,
      // same style first, then nearest weight,
      // then family name: deterministic.
      return fonts.filter(function (f) {
        return f.enabled && f.id !== font.id &&
          covers(f, codepoint);
      }).sort(function (a, b) {
        var sa = a.style === font.style ? 0 : 1;
        var sb = b.style === font.style ? 0 : 1;
        return sa - sb ||
          Math.abs(a.weight - font.weight) -
            Math.abs(b.weight - font.weight) ||
          (a.family < b.family ? -1 : 1);
      }).map(function (f) { return f.family; });
    }
    // inspect: inspects.
    function inspect(raw) {
      raw = isObj(raw) ? raw : {};
      stats.inspects++;
      if (raw.kind === "icon") {
        var icon = icons.filter(function (i) {
          return i.id === raw.id;
        })[0];
        if (!icon) {
          stats.inspects--;
          return invalid("unknown-asset", raw.id,
            raw.nowMs);
        }
        var want = clamp(Math.floor(
          num(raw.size) || 32), 8, 512);
        var picked = null;
        icon.sizes.forEach(function (s) {
          if (picked === null ||
              (s >= want &&
               (picked < want || s < picked)) ||
              (s < want && picked < want &&
               s > picked))
            picked = s;
        });
        var variant = null;
        if (icon.style === "symbolic") {
          var scheme = raw.scheme === "dark"
            ? "dark" : "light";
          variant = icon.variants.indexOf(scheme) >= 0
            ? scheme
            : (icon.variants[0] || null);
        }
        return { ok: true, asset: clone(icon),
          preview: { requestedSize: want,
            pickedSize: picked,
            scalePermille: Math.round(
              want * 1000 / picked),
            exact: picked === want,
            variant: variant },
          intents: [{ type: "asset-inspect",
            assetId: icon.id, kind: "icon",
            size: picked, missing: 0,
            atMs: num(raw.nowMs) }] };
      }
      var font = fonts.filter(function (f) {
        return f.id === raw.id;
      })[0];
      if (!font) {
        stats.inspects--;
        return invalid("unknown-asset", raw.id,
          raw.nowMs);
      }
      var sample = typeof raw.sample === "string"
        ? raw.sample.slice(0, MAX_SAMPLE)
        : "AaBbGg 0123";
      var missing = [], seenCp = Object.create(null);
      for (var i = 0; i < sample.length; i++) {
        var cp = sample.charCodeAt(i);
        // Surrogate pair: combine deterministically.
        if (cp >= 55296 && cp <= 56319 &&
            i + 1 < sample.length) {
          var lo = sample.charCodeAt(i + 1);
          if (lo >= 56320 && lo <= 57343) {
            cp = 65536 + (cp - 55296) * 1024 +
              (lo - 56320);
            i++;
          }
        }
        if (!covers(font, cp) && !seenCp[cp]) {
          seenCp[cp] = true;
          missing.push({ codepoint: cp,
            fallback: fallbackChain(font, cp)
              .slice(0, 4) });
        }
      }
      var size = clamp(Math.floor(
        num(raw.size) || 16), 6, 288);
      return { ok: true, asset: clone(font),
        preview: { sample: sample, size: size,
          weight: font.variable &&
            num(raw.weight) !== null
            ? clamp(Math.floor(raw.weight),
                100, 900) : font.weight,
          missing: missing,
          coveredPermille: sample.length
            ? Math.round(1000 *
                (1 - missing.length /
                  Math.max(1, sample.length)))
            : 1000 },
        intents: [{ type: "asset-inspect",
          assetId: font.id, kind: "font",
          size: size, missing: missing.length,
          atMs: num(raw.nowMs) }] };
    }
    // installPlan: plans the install.
    function installPlan(raw) {
      raw = isObj(raw) ? raw : {};
      var scope = raw.scope === "system"
        ? "system" : "user";
      if (scope === "system" && !raw.confirm)
        return invalid("confirm-required", scope,
          raw.nowMs);
      var ids = Array.isArray(raw.ids)
        ? raw.ids.slice(0, 512) : null;
      var chosenFonts = fonts.filter(function (f) {
        return !ids || ids.indexOf(f.id) >= 0;
      });
      var chosenIcons = icons.filter(function (i) {
        return !ids || ids.indexOf(i.id) >= 0;
      });
      if (ids) {
        var known = Object.create(null);
        fonts.concat(icons).forEach(function (a) {
          known[a.id] = true;
        });
        var unknown = ids.filter(function (id) {
          return !known[id];
        });
        if (unknown.length)
          return invalid("unknown-asset:" +
            unknown[0], unknown[0], raw.nowMs);
      }
      if (!chosenFonts.length && !chosenIcons.length)
        return invalid("nothing-to-install", scope,
          raw.nowMs);
      var steps = [], total = 0, warnings = [];
      var base = scope === "system"
        ? "/usr/share" : "~/.local/share";
      chosenFonts.slice().sort(function (a, b) {
        return a.id < b.id ? -1 : 1;
      }).forEach(function (f) {
        total += f.sizeBytes;
        steps.push({ op: "install-font",
          assetId: f.id,
          destination: base + "/fonts/" +
            slug(f.family) + "/" + f.id + "." +
            f.format });
        if (f.license === "unknown")
          warnings.push({ assetId: f.id,
            code: "unknown-license" });
      });
      chosenIcons.slice().sort(function (a, b) {
        return a.id < b.id ? -1 : 1;
      }).forEach(function (i) {
        total += i.sizeBytes;
        steps.push({ op: "install-icon",
          assetId: i.id,
          destination: base + "/icons/" +
            slug(i.theme) + "/" + i.category +
            "/" + i.name + "." + i.format });
        if (i.license === "unknown")
          warnings.push({ assetId: i.id,
            code: "unknown-license" });
      });
      steps.push({ op: "refresh-cache",
        scope: scope });
      stats.installs++;
      return { ok: true, scope: scope,
        dryRun: true, steps: steps,
        totalBytes: total, warnings: warnings,
        intents: [{ type: "asset-install",
          scope: scope, assets: steps.length - 1,
          totalBytes: total,
          warnings: warnings.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportAssets: exports the assets.
    function exportAssets(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "manifest";
      var ids = Array.isArray(raw.ids)
        ? raw.ids.slice(0, 512) : null;
      var excluded = [];
      // usable: returns the usable.
      function usable(a) {
        if (ids && ids.indexOf(a.id) < 0)
          return false;
        if (!REDISTRIBUTABLE[a.license]) {
          excluded.push({ assetId: a.id,
            license: a.license });
          return false;
        }
        return true;
      }
      var useFonts = fonts.filter(usable).sort(
        function (a, b) {
          return a.family < b.family ? -1
            : a.family > b.family ? 1
            : a.weight - b.weight;
        });
      var useIcons = icons.filter(usable).sort(
        function (a, b) {
          return a.id < b.id ? -1 : 1;
        });
      var text;
      if (format === "css") {
        text = useFonts.map(function (f) {
          return "@font-face {\n" +
            "  font-family: \"" + f.family +
            "\";\n  src: url(\"" + f.id + "." +
            f.format + "\") format(\"" +
            (f.format === "ttf" ? "truetype"
              : f.format === "otf" ? "opentype"
              : f.format) + "\");\n" +
            "  font-weight: " + f.weight +
            ";\n  font-style: " + f.style +
            ";\n}";
        }).join("\n") + (useFonts.length
          ? "\n" : "");
      } else if (format === "fontconfig") {
        var families = [];
        useFonts.forEach(function (f) {
          if (families.indexOf(f.family) < 0)
            families.push(f.family);
        });
        text = "<?xml version=\"1.0\"?>\n" +
          "<fontconfig>\n" + families.map(
          function (fam) {
            return "  <alias><family>" + fam +
              "</family><prefer><family>" + fam +
              "</family></prefer></alias>";
          }).join("\n") +
          (families.length ? "\n" : "") +
          "</fontconfig>\n";
      } else if (format === "icon-theme") {
        var theme = cleanText(raw.theme, 64) ||
          (useIcons.length ? useIcons[0].theme
            : "tok");
        var dirs = [];
        useIcons.filter(function (i) {
          return i.theme === theme;
        }).forEach(function (i) {
          i.sizes.forEach(function (s) {
            var dir = s + "x" + s + "/" +
              i.category;
            if (dirs.indexOf(dir) < 0)
              dirs.push(dir);
          });
        });
        dirs.sort();
        text = "[Icon Theme]\nName=" + theme +
          "\nDirectories=" + dirs.join(",") +
          "\n" + dirs.map(function (d) {
            var s = d.split("x")[0];
            return "\n[" + d + "]\nSize=" + s +
              "\nType=Fixed";
          }).join("\n") + "\n";
      } else if (format === "manifest") {
        text = JSON.stringify({
          fonts: useFonts.map(function (f) {
            return { id: f.id, family: f.family,
              weight: f.weight, style: f.style,
              format: f.format,
              license: f.license };
          }),
          icons: useIcons.map(function (i) {
            return { id: i.id, theme: i.theme,
              name: i.name, category: i.category,
              sizes: i.sizes, style: i.style,
              license: i.license };
          }) }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format,
          raw.nowMs);
      }
      if (text.length > 1048576)
        return invalid("export-too-large", format,
          raw.nowMs);
      stats.exports++;
      return { ok: true, format: format,
        text: text, fonts: useFonts.length,
        icons: useIcons.length, excluded: excluded,
        intents: [{ type: "asset-export",
          format: format, fonts: useFonts.length,
          icons: useIcons.length,
          excluded: excluded.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // audit: audits.
    function audit(raw) {
      raw = isObj(raw) ? raw : {};
      var findings = [];
      fonts.forEach(function (f) {
        if (f.license === "unknown")
          findings.push({ assetId: f.id,
            code: "unknown-license" });
        if (!covers(f, 65) || !covers(f, 97) ||
            !covers(f, 48))
          findings.push({ assetId: f.id,
            code: "basic-latin-gap" });
        if (f.sizeBytes > 8388608)
          findings.push({ assetId: f.id,
            code: "oversize-font" });
        if (slug(f.family) !==
            f.family.toLowerCase()
              .replace(/\s+/g, "-"))
          findings.push({ assetId: f.id,
            code: "family-name-not-slug" });
      });
      icons.forEach(function (i) {
        if (i.license === "unknown")
          findings.push({ assetId: i.id,
            code: "unknown-license" });
        var missingSizes = STANDARD_SIZES.filter(
          function (s) {
            return i.sizes.indexOf(s) < 0;
          });
        if (missingSizes.length &&
            i.format !== "svg")
          findings.push({ assetId: i.id,
            code: "missing-sizes:" +
              missingSizes.join(",") });
        if (i.style === "symbolic" &&
            i.variants.length < 2)
          findings.push({ assetId: i.id,
            code: "symbolic-variant-gap" });
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/
            .test(i.name))
          findings.push({ assetId: i.id,
            code: "name-not-kebab" });
        if (i.sizeBytes > 1048576)
          findings.push({ assetId: i.id,
            code: "oversize-icon" });
      });
      findings.sort(function (a, b) {
        return a.assetId < b.assetId ? -1
          : a.assetId > b.assetId ? 1
          : (a.code < b.code ? -1 : 1);
      });
      stats.audits++;
      return { ok: true,
        findings: findings.slice(0, 512),
        total: findings.length,
        fonts: fonts.length, icons: icons.length,
        themes: themes(),
        intents: [{ type: "asset-audit",
          findings: findings.length,
          fonts: fonts.length, icons: icons.length,
          atMs: num(raw.nowMs) }] };
    }
    if (Array.isArray(opts.fonts))
      opts.fonts.forEach(function (f) {
        library({ action: "add-font", font: f });
      });
    if (Array.isArray(opts.icons))
      opts.icons.forEach(function (i) {
        library({ action: "add-icon", icon: i });
      });
    return {
      library: library,
      inspect: inspect,
      installPlan: installPlan,
      exportAssets: exportAssets,
      audit: audit,
      // view: builds the read-only view of the current state.
      // UI: font icon asset manager surface descriptor/view.
      view: function () {
        return { fonts: clone(fonts),
          icons: clone(icons), themes: themes(),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: font icon asset manager surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "font-icon-asset-manager",
          children: [{ kind: "col", children: [
            { kind: "label", label: fonts.length +
              " fonts, " + icons.length +
              " icons, " + themes().length +
              " themes" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, fonts: clone(fonts),
          icons: clone(icons),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.fonts) ||
            !Array.isArray(snap.icons) ||
            snap.fonts.length > MAX_FONTS ||
            snap.icons.length > MAX_ICONS)
          return { ok: false, error: "bad-snapshot" };
        var nextFonts = [], nextIcons = [], i;
        for (i = 0; i < snap.fonts.length; i++) {
          var f = checkFont(snap.fonts[i]);
          if (!f)
            return { ok: false,
              error: "bad-snapshot" };
          f.id = cleanText(snap.fonts[i].id, 96) ||
            f.id;
          f.enabled = snap.fonts[i].enabled !== false;
          f.favorite = !!snap.fonts[i].favorite;
          nextFonts.push(f);
        }
        for (i = 0; i < snap.icons.length; i++) {
          var ic = checkIcon(snap.icons[i]);
          if (!ic)
            return { ok: false,
              error: "bad-snapshot" };
          ic.id = cleanText(snap.icons[i].id, 128) ||
            ic.id;
          ic.enabled =
            snap.icons[i].enabled !== false;
          ic.favorite = !!snap.icons[i].favorite;
          nextIcons.push(ic);
        }
        fonts = nextFonts;
        icons = nextIcons;
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, fonts: fonts.length,
          icons: icons.length };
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
  return { createFontIconAssetManager:
    createFontIconAssetManager };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FontIconAssetManager;
if (typeof globalThis !== "undefined")
  globalThis.FontIconAssetManager =
    FontIconAssetManager;
