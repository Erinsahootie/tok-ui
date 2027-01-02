// Accessibility audit of view descriptors
// (tok-ui 0.99.14): pure JS, ES5, require()s
// nothing. view-descriptors.js (0.99.3/0.99.11)
// turns shell views into a descriptor tree a host
// paints; nothing checked that tree is operable
// by keyboard or readable by a screen reader
// before a host wired it up. This audits a
// descriptor tree (or a map of named surfaces)
// against the descriptor contract:
//
//  errors (paint/operate blockers):
//   unknown-kind      kind outside the fixed set
//   button-no-id      button a host cannot route
//                     or focus by identity
//   button-no-name    button with no label and no
//                     tooltip (no accessible name)
//   duplicate-id      id reused (click routing and
//                     focus identity both break)
//   popover-no-id/-name/-bad-side  anchored panel a
//                     host cannot route/name/place
//   accordion-*/section-*  section outside an
//                     accordion, non-section child,
//                     missing id/title, several open
//                     in single mode, disabled open
//   stepper-*         missing id/name, non-integer or
//                     out-of-range min/max/step/value
//   richtext-*        missing id, empty/unclosed markup,
//                     bad link href, bad selection
//   unknown-icon      icon outside the fixed .tui
//                     set (a compile error there)
//   too-deep/too-wide nesting past the caps
//   cycle             a node reachable twice
//  warnings (usable, worth a look):
//   tooltip-only-name, empty-label, label-long
//   (>160 chars read aloud), badge-long (>8),
//   primary-and-dim (contradictory state),
//   disabled-with-badge is fine and not flagged.
//
// The report carries the focus order (enabled
// buttons/sections/steppers/richtext with ids,
// depth-first = paint order; closed section
// children pruned) so a host
// can diff it against its own tab order, plus
// node/button/label counts. Audit never throws:
// malformed input is a finding, not a crash.
// This is a structural audit of descriptors, not
// a screen-reader or AT-SPI proof -- that stays
// host/on-box work, owed as before.
var DescriptorA11yAudit = (function () {
  var KINDS = ["panel", "col", "row", "button",
    "label", "badge", "spacer", "sep", "popover",
    "accordion", "section", "stepper", "richtext"];
  // Mirror of view-descriptors ICONS; opts.icons
  // overrides if a host paints a wider set.
  var ICONS = ["folder", "file", "term", "clock",
    "wifi", "gear", "search", "home", "star", "plus",
    "x", "check", "trash", "music", "image", "user",
    "bell", "power", "arrow",
    "documents", "downloads", "internet", "login",
    "logout", "bluetooth", "refresh", "back",
    "forward", "up", "down", "unknown",
    "tok", "stop", "pdf", "epub", "markdown",
    "play", "pause", "prev", "next", "rewind", "fastforward", "volume", "mute", "fullscreen", "repeat", "shuffle", "record",
    "exe", "bin", "deb", "rpm", "appimage",
    "flatpak", "snap", "msi", "dmg", "pkg",
    "apk", "jar", "iso", "archive", "disk",
    "torrent", "audio", "video", "image-file", "text",
    "word", "spreadsheet", "presentation", "csv", "json",
    "xml", "code", "script", "html", "css",
    "database", "font", "key", "certificate", "app",
    "library", "config", "log", "mic", "camera", "lock", "unlock", "eye", "battery", "signal", "sync", "upload", "warning", "headphones", "minimize", "maximize", "restore", "close", "launcher", "task-view", "widgets", "split-left", "split-right", "snap-layout", "pin", "ethernet", "airplane", "vpn", "saver", "sleep", "restart", "shutdown", "brightness", "moon", "quick-settings", "desktop", "pictures", "videos", "trash-full", "drive", "ssd", "usb", "optical", "network", "cloud", "new-folder", "cut", "copy", "paste", "rename", "share", "properties", "chevron", "remove", "edit", "save", "undo", "redo", "filter", "sort", "radio", "kebab", "meatball", "hamburger", "expand", "collapse", "shield", "info", "error", "success", "help", "loading", "monitor", "editor", "calculator", "calendar", "alarm", "screenshot", "browser"];;
  var MAX_DEPTH = 12;
  var MAX_CHILDREN = 64;

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // text: returns display text for a value.
  function text(v) {
    return typeof v === "string" ? v.trim() : "";
  }

  // auditDescriptor: audits a descriptor tree for accessibility
  // problems.
  function auditDescriptor(tree, opts) {
    opts = opts || {};
    var icons = Array.isArray(opts.icons)
      ? opts.icons : ICONS;
    var maxDepth = opts.maxDepth > 0
      ? Math.floor(opts.maxDepth) : MAX_DEPTH;
    var errors = [], warnings = [];
    var stats = { nodes: 0, buttons: 0, labels: 0,
      badges: 0, disabled: 0, focusable: 0 };
    var focusOrder = [];
    var seenIds = {}, seenNodes = [];

    // err: builds an error result.
    function err(rule, node, path) {
      errors.push({ rule: rule,
        id: isObj(node) && node.id || null,
        path: path });
    }
    // warn: builds a warning entry.
    function warn(rule, node, path) {
      warnings.push({ rule: rule,
        id: isObj(node) && node.id || null,
        path: path });
    }

    // richPlain: returns the rich plain.
    function richPlain(markup) {
      // returns plain text, or null on bad markup/link
      var out = "", marks = 0, i = 0;
      while (i < markup.length) {
        var c = markup[i];
        if (c === "\\" && i + 1 < markup.length &&
            "*`[]\\".indexOf(markup[i + 1]) >= 0) {
          out += markup[i + 1]; i += 2; continue;
        }
        if (!(marks & 4) && c === "*" &&
            markup[i + 1] === "*") {
          marks ^= 1; i += 2; continue;
        }
        if (!(marks & 4) && c === "*") {
          marks ^= 2; i += 1; continue;
        }
        if (c === "`") { marks ^= 4; i += 1; continue; }
        if (!(marks & 4) && c === "[") {
          var j = markup.indexOf("]", i + 1);
          if (j <= i + 1 || markup[j + 1] !== "(")
            return null;
          var k = markup.indexOf(")", j + 2);
          if (k <= j + 2) return null;
          var href = markup.slice(j + 2, k);
          if (!/^(https?:\/\/|mailto:)/.test(href) ||
              /[\s<>"\x00-\x1f\x7f]/.test(href) ||
              href.length > 512)
            return null;
          out += markup.slice(i + 1, j)
            .replace(/\\([*`\[\]\\])/g, "$1");
          i = k + 1; continue;
        }
        out += c; i += 1;
      }
      return marks === 0 ? out : null;
    }
    // walk: walks the entry tree depth-first.
    function walk(node, path, depth, parentKind) {
      if (!isObj(node)) {
        err("not-a-node", null, path);
        return;
      }
      if (seenNodes.indexOf(node) >= 0) {
        err("cycle", node, path);
        return;
      }
      seenNodes.push(node);
      stats.nodes++;
      if (depth > maxDepth) {
        err("too-deep", node, path);
        return;
      }
      if (KINDS.indexOf(node.kind) < 0)
        err("unknown-kind", node, path);
      if (node.id !== undefined) {
        if (typeof node.id !== "string" || !node.id)
          err("bad-id", node, path);
        else if (seenIds[node.id])
          err("duplicate-id", node, path);
        else seenIds[node.id] = true;
      }
      if (node.icon !== undefined &&
          icons.indexOf(node.icon) < 0)
        err("unknown-icon", node, path);
      var label = text(node.label);
      if (node.kind === "button") {
        stats.buttons++;
        if (!node.id) err("button-no-id", node, path);
        if (!label && !text(node.tooltip))
          err("button-no-name", node, path);
        else if (!label)
          warn("tooltip-only-name", node, path);
        if (node.disabled) stats.disabled++;
        else if (node.id &&
            parentKind !== "closed-section") {
          stats.focusable++;
          focusOrder.push(node.id);
        }
      }
      if (node.kind === "popover") {
        if (!node.id) err("popover-no-id", node, path);
        if (!label && !text(node.tooltip) &&
            !(Array.isArray(node.children) &&
              node.children.length))
          err("popover-no-name", node, path);
        if (node.side !== undefined &&
            ["top", "bottom", "left", "right"]
              .indexOf(node.side) < 0)
          err("popover-bad-side", node, path);
      }
      var focusableKind = ["section", "stepper",
        "richtext"].indexOf(node.kind) >= 0;
      if (focusableKind) {
        if (node.disabled) stats.disabled++;
        else if (node.id &&
            parentKind !== "closed-section") {
          stats.focusable++;
          focusOrder.push(node.id);
        }
      }
      if (node.kind === "accordion") {
        var secs = Array.isArray(node.children)
          ? node.children : [];
        if (!secs.length)
          err("accordion-empty", node, path);
        var openCount = 0;
        secs.forEach(function (c) {
          if (!isObj(c) || c.kind !== "section")
            err("accordion-child-not-section", c, path);
          else if (c.open && !c.disabled) openCount++;
        });
        if (!node.multiple && openCount > 1)
          err("accordion-multiple-open", node, path);
        if (node.alwaysOpen && secs.length &&
            !secs.some(function (c) {
              return isObj(c) && !c.disabled;
            }))
          err("accordion-no-enabled-section", node, path);
      }
      if (node.kind === "section") {
        if (parentKind !== "accordion")
          err("section-outside-accordion", node, path);
        if (!node.id) err("section-no-id", node, path);
        if (!label) err("section-no-name", node, path);
        if (node.open && node.disabled)
          err("section-disabled-open", node, path);
      }
      if (node.kind === "stepper") {
        if (!node.id) err("stepper-no-id", node, path);
        if (!label && !text(node.tooltip))
          err("stepper-no-name", node, path);
        var mn = node.min === undefined ? 0 : node.min;
        var mx = node.max === undefined ? 100 : node.max;
        var st = node.step === undefined ? 1 : node.step;
        var val = node.value === undefined ? mn : node.value;
        // isInt: reports whether a value is an integer.
        function isInt(v) {
          return typeof v === "number" &&
            isFinite(v) && Math.round(v) === v;
        }
        if (!isInt(mn) || !isInt(mx) || !isInt(st) ||
            !isInt(val) || mn >= mx || st < 1 ||
            st > mx - mn || (mx - mn) % st !== 0 ||
            val < mn || val > mx ||
            (val - mn) % st !== 0)
          err("stepper-bad-range", node, path);
        if (node.unit !== undefined &&
            (typeof node.unit !== "string" ||
             node.unit.length > 16))
          err("stepper-bad-unit", node, path);
      }
      if (node.kind === "richtext") {
        if (!node.id) err("richtext-no-id", node, path);
        var plain = typeof node.label === "string"
          ? richPlain(node.label) : null;
        if (plain === null || !plain)
          err("richtext-bad-markup", node, path);
        else if ((node.selStart !== undefined ||
            node.selEnd !== undefined) &&
            !(typeof node.selStart === "number" &&
              typeof node.selEnd === "number" &&
              node.selStart >= 0 &&
              node.selEnd >= node.selStart &&
              node.selEnd <= plain.length))
          err("richtext-bad-selection", node, path);
      }
      if (node.kind === "label") {
        stats.labels++;
        if (!label) warn("empty-label", node, path);
      }
      if (node.kind === "badge") {
        stats.badges++;
        if (!label) warn("empty-label", node, path);
      }
      if (label.length > 160)
        warn("label-long", node, path);
      if (text(node.badge).length > 8)
        warn("badge-long", node, path);
      if (node.primary && node.dim)
        warn("primary-and-dim", node, path);
      var kids = node.children;
      if (kids !== undefined && !Array.isArray(kids))
        err("bad-children", node, path);
      else if (Array.isArray(kids)) {
        if (kids.length > MAX_CHILDREN)
          err("too-wide", node, path);
        kids.forEach(function (kid, i) {
          var pk = node.kind;
          if (node.kind === "section" && !node.open)
            pk = "closed-section";
          if (parentKind === "closed-section")
            pk = "closed-section";
          walk(kid, path + "/" +
            (isObj(kid) && kid.kind || "?") +
            "[" + i + "]", depth + 1, pk);
        });
      }
    }

    if (!isObj(tree))
      err("not-a-node", null, "");
    else
      walk(tree, "/" + (tree.kind || "?"), 0);

    return { ok: !errors.length, errors: errors,
      warnings: warnings, stats: stats,
      focusOrder: focusOrder };
  }

  // Audit a map of named surfaces together: ids
  // must be unique across surfaces too (one host
  // routes every click), so the surfaces are also
  // audited as one synthetic tree.
  function auditSurfaces(surfaces, opts) {
    var per = {}, allOk = true;
    var names = isObj(surfaces)
      ? Object.keys(surfaces).sort() : [];
    names.forEach(function (name) {
      per[name] = auditDescriptor(
        surfaces[name], opts);
      if (!per[name].ok) allOk = false;
    });
    var combined = auditDescriptor({
      kind: "col",
      children: names.map(function (n) {
        return surfaces[n];
      }) }, opts);
    return { ok: allOk && combined.ok,
      surfaces: per, combined: combined,
      focusOrder: combined.focusOrder };
  }

  return { auditDescriptor: auditDescriptor,
    auditSurfaces: auditSurfaces, KINDS: KINDS,
    ICONS: ICONS, MAX_DEPTH: MAX_DEPTH,
    MAX_CHILDREN: MAX_CHILDREN };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DescriptorA11yAudit;
if (typeof globalThis !== "undefined")
  globalThis.DescriptorA11yAudit =
    DescriptorA11yAudit;
