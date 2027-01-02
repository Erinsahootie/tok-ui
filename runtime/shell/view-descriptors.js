// Paint/view descriptors + .tui generator (tok-ui
// 0.99.3, remaining surfaces 0.99.11): pure JS, ES5.
// Models return view() data; a host still had to
// hand-write the paint tree for each one. This turns
// the shell surfaces a host paints -- dock,
// notifications, tray/clock, launcher, WM windows,
// workspaces, clipboard history --
// into one descriptor tree, and descriptors into .tui
// source the existing tok-ui compiler already paints
// (HTML, native scene, draw list). No new paint path,
// no layout claim: descriptors name structure, labels,
// icons, badges and click ids; the compiler/host still
// owns geometry and pixels.
//
// Descriptor node:
//   { kind: "panel"|"col"|"row"|"button"|"label"|
//           "badge"|"spacer"|"sep"|"popover"|
//           "accordion"|"section"|"stepper"|"richtext",
//     id?, label?, icon?, badge?, primary?, ghost?,
//     dim?, disabled?, tooltip?, children?,
//     for?, side?, open?, multiple?, alwaysOpen?,
//     value?, min?, max?, step?, cyclic?, unit?,
//     selStart?, selEnd? }  (popover: anchor id, one of
//     top/bottom/left/right, initially open; accordion
//     children are sections; stepper is the integer
//     number stepper; richtext label carries markup)
// Ids are stable and namespaced (dock:<id>,
// notify:<id>, notify:<id>:<action>, tray:<id>,
// launch:<name>; .tui source joins with "-" because
// the parser rejects ":" in ids) so a host routes
// clicks back to the
// owning model -- the same dispatch-id idea the dock
// model already uses. Window/workspace/clipboard ids
// follow the same rule (window:<id>,
// window:<id>:minimize|maximize|close,
// workspace:<index>, workspace-window:<id>,
// clipboard:<id>). Text is escaped for .tui string
// literals (quote, backslash, control chars) and
// capped; unknown icons fall back to "star" (the fixed
// .tui icon set; an unknown name is a compile error).
// Validation never throws: malformed views describe as
// an empty surface with a dim status label, never a
// crash in the paint path.
var ViewDescriptors = (function () {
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
  var MAX_CHILDREN = 64;

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object";
  }
  // list: builds a descriptor list node.
  function list(v) {
    return Object.prototype.toString.call(v) ===
      "[object Array]" ? v : [];
  }
  // text: returns display text for a value.
  function text(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, " ")
      .slice(0, cap || 96);
  }
  // icon: returns an icon descriptor node.
  function icon(v) {
    return ICONS.indexOf(v) >= 0 ? v : "star";
  }
  // node: builds a descriptor node.
  function node(kind, props, children) {
    var out = { kind: kind };
    if (props)
      for (var k in props)
        if (props[k] !== undefined && props[k] !== null
            && props[k] !== false)
          out[k] = props[k];
    if (children && children.length)
      out.children = children.slice(0, MAX_CHILDREN);
    return out;
  }
  // emptySurface: builds the empty-state descriptor surface.
  function emptySurface(id, label) {
    return node("panel", { id: id }, [
      node("label", { label: label, dim: true })]);
  }

  // dock view: {app, source, editing, icons:[{id,
  // title, desc, icon, badge, disabled, active}]}
  function dockDescriptor(view) {
    if (!isObj(view)) return emptySurface("dock",
      "dock unavailable");
    var icons = list(view.icons);
    var kids = [node("label", {
      label: text(view.app || "shell", 48),
      dim: true, id: "dock:app" })];
    for (var i = 0; i < icons.length; i++) {
      var ic = icons[i] || {};
      kids.push(node("button", {
        id: "dock:" + text(ic.id, 64),
        label: text(ic.title || ic.id, 48),
        icon: icon(ic.icon),
        badge: text(ic.badge, 8) || undefined,
        primary: !!ic.active,
        ghost: !ic.active,
        disabled: !!ic.disabled,
        tooltip: text(ic.desc
          ? (ic.title + " - " + ic.desc)
          : ic.title, 160) || undefined }));
    }
    if (!icons.length)
      kids.push(node("label",
        { label: "no dock icons", dim: true }));
    kids.push(node("spacer"));
    kids.push(node("label", {
      label: view.editing ? "editing dock"
        : text(view.source || "empty", 24) + " dock",
      dim: true, id: "dock:status" }));
    return node("panel", { id: "dock" },
      [node("col", null, kids)]);
  }

  // notifications view: {dnd, visible:[{id, app, title,
  // body, priority, count, actions:[{id,label}]}],
  // queued, held}
  function notificationsDescriptor(view) {
    if (!isObj(view)) return emptySurface(
      "notifications", "notifications unavailable");
    var kids = [];
    if (view.dnd)
      kids.push(node("badge",
        { label: "do not disturb", id: "notify:dnd" }));
    var visible = list(view.visible);
    for (var i = 0; i < visible.length; i++) {
      var n = visible[i] || {};
      var card = [node("label", {
        label: text(n.title, 96),
        id: "notify:" + text(n.id, 64) })];
      if (n.body)
        card.push(node("label",
          { label: text(n.body, 160), dim: true }));
      var meta = text(n.app, 48);
      if (n.count > 1) meta += " x" + n.count;
      if (n.priority === "critical" ||
          n.priority === "high")
        meta += " (" + n.priority + ")";
      if (meta)
        card.push(node("label",
          { label: meta, dim: true }));
      var actions = list(n.actions);
      if (actions.length) {
        var row = [];
        for (var a = 0; a < actions.length; a++)
          row.push(node("button", {
            id: "notify:" + text(n.id, 64) + ":" +
              text(actions[a].id, 32),
            label: text(actions[a].label ||
              actions[a].id, 32), ghost: true }));
        card.push(node("row", null, row));
      }
      kids.push(node("panel", null,
        [node("col", null, card)]));
    }
    // rest: returns the rest.
    var rest = (view.queued || 0) + (view.held || 0);
    if (rest > 0)
      kids.push(node("label", {
        label: rest + " more queued", dim: true }));
    if (!kids.length)
      kids.push(node("label",
        { label: "no notifications", dim: true }));
    return node("panel", { id: "notifications" },
      [node("col", null, kids)]);
  }

  // tray view: {items:[{id,kind,label,state,badge}],
  // overflow, clock, date, popover}
  function trayDescriptor(view) {
    if (!isObj(view)) return emptySurface("tray",
      "tray unavailable");
    var kids = [];
    var items = list(view.items);
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      kids.push(node("button", {
        id: "tray:" + text(it.id, 64),
        label: text(it.label || it.id, 48),
        badge: text(it.badge, 8) || undefined,
        ghost: true,
        dim: it.state === "off" ||
          it.state === "disabled",
        tooltip: text(it.kind, 32) || undefined }));
    }
    if (view.overflow > 0)
      kids.push(node("badge",
        { label: "+" + view.overflow }));
    kids.push(node("spacer"));
    if (view.date)
      kids.push(node("label",
        { label: text(view.date, 48), dim: true }));
    if (view.clock)
      kids.push(node("button", {
        id: "tray:clock",
        label: text(view.clock, 24), icon: "clock",
        ghost: true,
        primary: view.popover === "calendar" }));
    return node("panel", { id: "tray" },
      [node("row", null, kids)]);
  }

  // launcher apps: [{name, title, desc, icon, pinned}]
  // (launcher-grid suggested()/search() output shape)
  function launcherDescriptor(apps, query) {
    var kids = [node("label", {
      label: query ? "results for " + text(query, 64)
        : "apps", dim: true, id: "launch:status" })];
    var listApps = list(apps);
    for (var i = 0; i < listApps.length; i++) {
      var a = listApps[i] || {};
      kids.push(node("button", {
        id: "launch:" + text(a.name, 64),
        label: text(a.title || a.name, 48),
        icon: icon(a.icon),
        badge: a.pinned ? "pin" : undefined,
        ghost: true,
        tooltip: text(a.desc, 160) || undefined }));
    }
    if (!listApps.length)
      kids.push(node("label",
        { label: "no apps", dim: true }));
    return node("panel", { id: "launcher" },
      [node("col", null, kids)]);
  }

  // WM windows: wm snapshot() {focused, components:
  // [{name,title,open,focused,z,minimized,maximized,
  // snapped}]} or a windows() array. Z order is the
  // paint order; controls are the settled three
  // (minimize rocket / maximize-or-restore / close
  // pixel-delete -- glyphs are the host's paint, the
  // descriptor names the action). Closed windows
  // stay listed dim (taskbar/reopen surface).
  function windowsDescriptor(view) {
    var comps = isObj(view) && !list(view).length
      ? list(view.components) : list(view);
    if (!isObj(view) && !comps.length)
      return emptySurface("windows",
        "windows unavailable");
    var kids = [node("label", {
      label: comps.length + " windows", dim: true,
      id: "window:status" })];
    var shown = comps.slice(0, 32);
    for (var i = 0; i < shown.length; i++) {
      var w = shown[i] || {};
      var id = text(w.name || w.id, 64);
      var state = !w.open ? "closed"
        : w.minimized ? "minimized"
        : w.maximized ? "maximized"
        : w.snapped ? "snapped " + text(w.snapped, 8)
        : "";
      var row = [node("button", {
        id: "window:" + id,
        label: text(w.title || id, 48),
        primary: !!w.focused && !!w.open,
        ghost: !w.focused,
        dim: !w.open || !!w.minimized,
        badge: state || undefined,
        tooltip: text(id, 64) || undefined })];
      if (w.open) {
        row.push(node("button", {
          id: "window:" + id + ":minimize",
          label: "minimize", ghost: true }));
        row.push(node("button", {
          id: "window:" + id + ":maximize",
          label: w.maximized ? "restore" : "maximize",
          ghost: true }));
        row.push(node("button", {
          id: "window:" + id + ":close",
          label: "close", ghost: true }));
      }
      kids.push(node("row", null, row));
    }
    if (comps.length > shown.length)
      kids.push(node("label", {
        label: (comps.length - shown.length) +
          " more windows", dim: true }));
    if (!comps.length)
      kids.push(node("label",
        { label: "no windows", dim: true }));
    return node("panel", { id: "windows" },
      [node("col", null, kids)]);
  }

  // Workspaces view: {active, workspaces:[{index,
  // name, active, windows:[ids]}], windows:[{id,
  // title, workspace, tiled}]}. The strip switches
  // (workspace:<index>); below it, the active
  // workspace's windows (workspace-window:<id>).
  function workspacesDescriptor(view) {
    if (!isObj(view)) return emptySurface(
      "workspaces", "workspaces unavailable");
    var spaces = list(view.workspaces);
    var strip = [];
    for (var i = 0; i < spaces.length; i++) {
      var sp = spaces[i] || {};
      var count = list(sp.windows).length;
      strip.push(node("button", {
        id: "workspace:" + text(
          String(sp.index === undefined ? i : sp.index),
          8),
        label: text(sp.name || String(i + 1), 24),
        primary: !!sp.active,
        ghost: !sp.active,
        badge: count ? String(count) : undefined }));
    }
    var kids = [node("row", null, strip.length
      ? strip
      : [node("label",
          { label: "no workspaces", dim: true })])];
    var wins = list(view.windows);
    var shown = 0;
    for (var j = 0; j < wins.length && shown < 32;
         j++) {
      var w = wins[j] || {};
      if (w.workspace !== view.active) continue;
      shown++;
      kids.push(node("button", {
        id: "workspace-window:" + text(w.id, 64),
        label: text(w.title || w.id, 48),
        ghost: true,
        badge: w.tiled ? text(w.tiled, 16)
          : undefined }));
    }
    if (!shown)
      kids.push(node("label",
        { label: "workspace empty", dim: true }));
    return node("panel", { id: "workspaces" },
      [node("col", null, kids)]);
  }

  // Clipboard history: list() array or snapshot
  // {items:[{id, preview|text, app, pinned, count,
  // truncated}]}. Pinned first is the model's order;
  // the descriptor keeps it. Labels are the model's
  // preview (single-line, capped) -- a host that
  // must not paint clipboard text gates this surface
  // off, the descriptor invents no redaction.
  function clipboardDescriptor(view) {
    var items = isObj(view) && !list(view).length
      ? list(view.items) : list(view);
    if (!isObj(view) && !items.length)
      return emptySurface("clipboard",
        "clipboard unavailable");
    var kids = [];
    var shown = items.slice(0, 32);
    for (var i = 0; i < shown.length; i++) {
      var it = shown[i] || {};
      var preview = text(it.preview || it.text, 64)
        .replace(/\s+/g, " ");
      kids.push(node("button", {
        id: "clipboard:" + text(it.id, 64),
        label: preview || "(empty)",
        icon: "file", ghost: !it.pinned,
        primary: !!it.pinned,
        badge: it.pinned ? "pin"
          : (it.count > 1 ? "x" + it.count
             : undefined),
        tooltip: text(it.app, 48) || undefined }));
    }
    if (items.length > shown.length)
      kids.push(node("label", {
        label: (items.length - shown.length) +
          " more entries", dim: true }));
    if (!items.length)
      kids.push(node("label",
        { label: "clipboard empty", dim: true }));
    return node("panel", { id: "clipboard" },
      [node("col", null, kids)]);
  }

  // Whole shell surface in one tree; any part may be
  // omitted (a host paints what it has).
  function shellDescriptor(parts) {
    parts = isObj(parts) ? parts : {};
    var kids = [];
    if (parts.dock) kids.push(dockDescriptor(parts.dock));
    if (parts.launcher)
      kids.push(launcherDescriptor(parts.launcher,
        parts.query));
    if (parts.notifications)
      kids.push(notificationsDescriptor(
        parts.notifications));
    if (parts.tray) kids.push(trayDescriptor(parts.tray));
    if (parts.windows)
      kids.push(windowsDescriptor(parts.windows));
    if (parts.workspaces)
      kids.push(workspacesDescriptor(parts.workspaces));
    if (parts.clipboard)
      kids.push(clipboardDescriptor(parts.clipboard));
    if (!kids.length)
      kids.push(node("label",
        { label: "shell", dim: true }));
    return node("panel", { id: "shell" },
      [node("col", null, kids)]);
  }

  // escapeTui: escapes text for interface source.
  function escapeTui(s) {
    return String(s).replace(/\\/g, "\\\\")
      .replace(/"/g, "\\\"")
      .replace(/[\x00-\x1f\x7f]/g, " ");
  }
  // attrs: builds the attribute text for a descriptor node.
  function attrs(n) {
    var out = "";
    if (n.icon) out += " icon=" + icon(n.icon);
    if (n.primary) out += " primary";
    if (n.ghost) out += " ghost";
    if (n.dim) out += " dim";
    if (n.disabled) out += " disabled";
    if (n.id) out += " id=" +
      String(n.id).replace(/[^A-Za-z0-9_.-]/g, "-");
    return out;
  }
  // emit: notifies subscribers of a state change.
  function emit(n, depth, lines) {
    var pad = "";
    for (var i = 0; i < depth; i++) pad += "  ";
    if (!isObj(n)) return;
    var kids = list(n.children);
    if (n.kind === "spacer" || n.kind === "sep") {
      lines.push(pad + n.kind);
      return;
    }
    if (n.kind === "button" || n.kind === "label" ||
        n.kind === "badge") {
      var label = escapeTui(n.label || "");
      if (n.badge)
        label += " (" + escapeTui(n.badge) + ")";
      lines.push(pad + n.kind + " \"" + label + "\"" +
        attrs(n));
      return;
    }
    if (n.kind === "popover") {
      var side = ["top", "bottom", "left", "right"]
        .indexOf(n.side) >= 0 ? n.side : "bottom";
      var phead = pad + "popover";
      if (n.label)
        phead += " \"" + escapeTui(n.label) + "\"";
      phead += attrs(n);
      if (n.for)
        phead += " for=" + String(n.for)
          .replace(/[^A-Za-z0-9_.-]/g, "-");
      phead += " side=" + side;
      if (n.open) phead += " open";
      if (!kids.length) {
        lines.push(phead);
        return;
      }
      lines.push(phead + " {");
      for (var j = 0; j < kids.length; j++)
        emit(kids[j], depth + 1, lines);
      lines.push(pad + "}");
      return;
    }
    if (n.kind === "accordion") {
      var ahead = pad + "accordion" + attrs(n);
      if (n.multiple) ahead += " multiple";
      if (n.alwaysOpen) ahead += " always-open";
      var secs = kids.filter(function (c) {
        return isObj(c) && c.kind === "section";
      });
      if (!secs.length)
        secs = [{ kind: "section", label: "Section",
          children: [{ kind: "label", label: "" }] }];
      // single-open: keep only the first open section;
      // disabled sections never open
      var seenOpen = false;
      secs = secs.map(function (c) {
        var copy = {};
        for (var kk in c) copy[kk] = c[kk];
        if (copy.disabled) copy.open = false;
        if (copy.open && !n.multiple) {
          if (seenOpen) copy.open = false;
          seenOpen = true;
        }
        return copy;
      });
      lines.push(ahead + " {");
      for (var ai = 0; ai < secs.length; ai++)
        emit(secs[ai], depth + 1, lines);
      lines.push(pad + "}");
      return;
    }
    if (n.kind === "section") {
      var shead = pad + "section \"" +
        escapeTui(n.label || "Section") + "\"" + attrs(n);
      if (n.open && !n.disabled) shead += " open";
      if (!kids.length) {
        lines.push(shead + " {");
        lines.push(pad + "  label \"\"");
        lines.push(pad + "}");
        return;
      }
      lines.push(shead + " {");
      for (var si = 0; si < kids.length; si++)
        emit(kids[si], depth + 1, lines);
      lines.push(pad + "}");
      return;
    }
    if (n.kind === "stepper") {
      // intOr: returns the int or.
      function intOr(v, dflt) {
        v = Math.round(Number(v));
        return isFinite(v) ? v : dflt;
      }
      var mn = intOr(n.min, 0), mx = intOr(n.max, 100);
      if (mx <= mn) { mn = 0; mx = 100; }
      var st = intOr(n.step, 1);
      if (st < 1 || st > mx - mn ||
          (mx - mn) % st !== 0) st = 1;
      var val = intOr(n.value, mn);
      val = Math.max(mn, Math.min(mx, val));
      val = mn + Math.round((val - mn) / st) * st;
      var sthead = pad + "stepper";
      if (n.label)
        sthead += " \"" + escapeTui(n.label) + "\"";
      sthead += attrs(n);
      sthead += " min=" + mn + " max=" + mx +
        " step=" + st + " value=" + val;
      if (n.unit)
        sthead += " unit=\"" +
          escapeTui(String(n.unit).slice(0, 16)) + "\"";
      if (n.cyclic) sthead += " cyclic";
      lines.push(sthead);
      return;
    }
    if (n.kind === "richtext") {
      var rhead = pad + "richtext \"" +
        escapeTui(n.label || "text") + "\"" + attrs(n);
      if (typeof n.selStart === "number" &&
          typeof n.selEnd === "number" &&
          n.selStart >= 0 && n.selEnd >= n.selStart)
        rhead += " sel-start=" + Math.round(n.selStart) +
          " sel-end=" + Math.round(n.selEnd);
      lines.push(rhead);
      return;
    }
    // containers: panel/col/row
    var kind = ["panel", "col", "row"].indexOf(n.kind)
      >= 0 ? n.kind : "col";
    var head = pad + kind;
    if (kind !== "panel") head += " gap=2";
    if (kind === "panel") head += " pad=2";
    lines.push(head + " {");
    for (var k = 0; k < kids.length; k++)
      emit(kids[k], depth + 1, lines);
    lines.push(pad + "}");
  }
  // toTui: returns the to tui.
  function toTui(descriptor) {
    var lines = ["// generated by view-descriptors.js" +
      " (tok-ui 0.99.3); ids route clicks to models"];
    emit(descriptor, 0, lines);
    return lines.join("\n") + "\n";
  }

  return { dockDescriptor: dockDescriptor,
    notificationsDescriptor: notificationsDescriptor,
    trayDescriptor: trayDescriptor,
    launcherDescriptor: launcherDescriptor,
    windowsDescriptor: windowsDescriptor,
    workspacesDescriptor: workspacesDescriptor,
    clipboardDescriptor: clipboardDescriptor,
    shellDescriptor: shellDescriptor,
    toTui: toTui, ICONS: ICONS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ViewDescriptors;
if (typeof globalThis !== "undefined")
  globalThis.ViewDescriptors = ViewDescriptors;
