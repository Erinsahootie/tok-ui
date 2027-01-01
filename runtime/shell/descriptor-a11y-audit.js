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
// buttons, depth-first = paint order) so a host
// can diff it against its own tab order, plus
// node/button/label counts. Audit never throws:
// malformed input is a finding, not a crash.
// This is a structural audit of descriptors, not
// a screen-reader or AT-SPI proof -- that stays
// host/on-box work, owed as before.
var DescriptorA11yAudit = (function () {
  var KINDS = ["panel", "col", "row", "button",
    "label", "badge", "spacer", "sep"];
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

  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  function text(v) {
    return typeof v === "string" ? v.trim() : "";
  }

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

    function err(rule, node, path) {
      errors.push({ rule: rule,
        id: isObj(node) && node.id || null,
        path: path });
    }
    function warn(rule, node, path) {
      warnings.push({ rule: rule,
        id: isObj(node) && node.id || null,
        path: path });
    }

    function walk(node, path, depth) {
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
        else if (node.id) {
          stats.focusable++;
          focusOrder.push(node.id);
        }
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
          walk(kid, path + "/" +
            (isObj(kid) && kid.kind || "?") +
            "[" + i + "]", depth + 1);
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
