// Node tests for the component registry model:
//   node runtime/shell/component-registry.test.mjs
// Pure logic, no host/DOM. Model is ES5 + module.exports.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const CR = require("./component-registry.js");

let checks = 0;
function eq(a, b, msg) { checks++; assert.deepEqual(a, b, msg); }
function ok(v, msg) { checks++; assert.ok(v, msg); }
function is(a, b, msg) { checks++; assert.equal(a, b, msg); }

function manifest(over) {
  return Object.assign({
    id: "notes", title: "Notes", icon: "file",
    version: "1.2.3",
    entry: { tui: "shell/notes.tui", js: "shell/notes.js" },
    capabilities: ["files:read:/home/erin/notes"]
  }, over || {});
}

// ---- parseGrant: vocabulary ----
for (const g of ["system:read", "process:list",
    "process:run", "seat:read", "shell:read",
    "shell:window", "agent:approve", "shell:act"]) {
  const r = CR.parseGrant(g);
  ok(r.ok, g + " parses");
  is(r.grant, g);
  ok(r.summary.length > 0, g + " has summary");
}
is(CR.parseGrant("process:run").sharp, true);
is(CR.parseGrant("agent:approve").sharp, true);
is(CR.parseGrant("system:read").sharp, false);
is(CR.parseGrant("shell:act").sharp, true);
is(CR.parseGrant("shell:act:terminal").sharp, true);
is(CR.parseGrant("shell:act:settings").sharp, true);
is(CR.parseGrant("shell:act:files").sharp, false);
ok(CR.parseGrant("shell:act:terminal").summary
  .includes("RUN COMMANDS"));
is(CR.parseGrant("files:read:/home/erin").qualifier,
  "/home/erin");
is(CR.parseGrant("files:read:/home/erin/").grant,
  "files:read:/home/erin", "trailing slash normalised");
is(CR.parseGrant("files:read:/").grant, "files:read:/");
is(CR.parseGrant("files:read:.").qualifier, ".");
is(CR.parseGrant("files:write:/home/erin").sharp, true);
is(CR.parseGrant("files:read:/home/erin").sharp, false);
is(CR.parseGrant("  SYSTEM:READ ").grant, "system:read",
  "trim + case-normalise scope/action");
is(CR.parseGrant("files:read:/Home/Erin").qualifier,
  "/Home/Erin", "root case preserved");

// ---- parseGrant: honest rejection, never throws ----
for (const bad of ["", "  ", null, undefined, 42, {},
    "system", "system:write", "files:read",
    "files:read:", "files:read:relative/path",
    "files:read:/home/../etc", "files:read:/home erin",
    "process:run:extra", "shell:act:bad id!",
    "shell:act:", "audit:read", "net:read",
    "*", "files:*", "shell:act:*", "process:*",
    "system:read:all", "agent:approve:erin",
    "files:read:/" + "a".repeat(200),
    "shell:act:" + "a".repeat(65)]) {
  const r = CR.parseGrant(bad);
  is(r.ok, false, JSON.stringify(bad) + " rejected");
  ok(typeof r.error === "string" && r.error.length > 0);
}
ok(CR.parseGrant("audit:read").error.includes("unknown"),
  "unknown grant says so (audit:read is host-side only)");
ok(CR.parseGrant("files:*").error.includes("wildcard"));

// ---- grantCovers ----
ok(CR.grantCovers("process:run", "process:run"));
ok(!CR.grantCovers("process:list", "process:run"));
ok(CR.grantCovers("shell:act", "shell:act:terminal"));
ok(!CR.grantCovers("shell:act:files", "shell:act"));
ok(!CR.grantCovers("shell:act:files", "shell:window"),
  "window exception is host context, not claimed here");
ok(CR.grantCovers("files:read:/home",
  "files:read:/home/erin/docs"));
ok(!CR.grantCovers("files:read:/home",
  "files:read:/home2/erin"), "segment boundary");
ok(CR.grantCovers("files:read:/", "files:read:/etc"));
ok(!CR.grantCovers("files:read:/home",
  "files:write:/home"), "read does not cover write");
ok(CR.grantCovers("files:read:.", "files:read:."));
ok(!CR.grantCovers("files:read:.", "files:read:/home"),
  "granted-root placeholder covers nothing concrete");
ok(!CR.grantCovers("bogus", "process:run"));
ok(!CR.grantCovers("process:run", "bogus"));

// ---- validateManifest ----
{
  const r = CR.validateManifest(manifest());
  ok(r.ok);
  eq(r.errors, []);
  is(r.manifest.id, "notes");
  is(r.manifest.singleton, false);
  is(r.manifest.dock, null);
  is(r.manifest.defaultSize, null);
  eq(r.manifest.capabilities,
    ["files:read:/home/erin/notes"]);
}
for (const bad of [null, undefined, 7, "x", [],
    manifest({ id: "" }), manifest({ id: "bad id" }),
    manifest({ id: "-lead" }),
    manifest({ id: "a".repeat(65) }),
    manifest({ title: "" }),
    manifest({ title: "\u0001\u0002" }),
    manifest({ version: "1.2" }),
    manifest({ version: "v1.2.3" }),
    manifest({ entry: null }),
    manifest({ entry: {} }),
    manifest({ entry: { tui: "/abs/x.tui" } }),
    manifest({ entry: { tui: "../x.tui" } }),
    manifest({ entry: { tui: "shell/x.js" } }),
    manifest({ entry: { js: "shell/x.tui" } }),
    manifest({ entry: { js: "shell//x.js" } }),
    manifest({ capabilities: "process:run" }),
    manifest({ capabilities: ["net:read"] }),
    manifest({ capabilities: ["process:run", "bogus:x"] }),
    manifest({ dock: { icons: "nope" } }),
    manifest({ dock: [] })]) {
  const r = CR.validateManifest(bad);
  is(r.ok, false, JSON.stringify(bad) + " rejected");
  is(r.manifest, null);
  ok(r.errors.length > 0, "reason given");
}
{
  // Non-fatal normalisations carry notes, manifest lands.
  const r = CR.validateManifest(manifest({
    icon: "rocket",
    title: "  Notes\u0007 app  ",
    capabilities: ["process:run", "process:run"],
    defaultSize: { w: 10, h: 99999 },
    extraField: "dropped" }));
  ok(r.ok);
  is(r.manifest.icon, "star");
  is(r.manifest.title, "Notes  app",
    "control chars -> space (dock-model cleanText)");
  eq(r.manifest.capabilities, ["process:run"],
    "duplicate capability deduped");
  eq(r.manifest.defaultSize,
    { w: CR.CAPS.minW, h: CR.CAPS.maxH });
  ok(r.errors.length >= 3, "notes recorded: " + r.errors);
  ok(!("extraField" in r.manifest),
    "unknown fields dropped, shape stays inspectable");
}
{
  const many = Array.from({ length: 17 },
    () => "system:read");
  is(CR.validateManifest(manifest(
    { capabilities: many })).ok, false, "capability cap");
  const r = CR.validateManifest(manifest(
    { capabilities: undefined, version: undefined,
      entry: { js: "shell/only.js" } }));
  ok(r.ok, "js-only entry + no caps/version ok");
  eq(r.manifest.capabilities, []);
  is(r.manifest.version, "0.0.0");
  is(r.manifest.entry.tui, null);
  const long = CR.validateManifest(manifest(
    { title: "t".repeat(200), desc: "d".repeat(300) }));
  is(long.manifest.title.length, CR.CAPS.maxTitle);
  is(long.manifest.desc.length, CR.CAPS.maxDesc);
}
{
  // Dock icons: dock-model rules (first dup wins, cap 24,
  // unknown icon -> star, bad entries dropped w/ reasons).
  const icons = [{ id: "a", title: "A", icon: "nope" },
    { id: "a", title: "A again" },
    { id: "bad id", title: "B" },
    { id: "c", title: "" }];
  for (let i = 0; i < 30; i++)
    icons.push({ id: "i" + i, title: "I" + i });
  const r = CR.validateManifest(manifest(
    { dock: { icons } }));
  ok(r.ok);
  is(r.manifest.dock.icons.length, CR.CAPS.maxDockIcons);
  is(r.manifest.dock.icons[0].icon, "star");
  ok(r.errors.some((e) => e.includes("duplicate")));
  ok(r.errors.some((e) => e.includes("capped")));
}

// ---- register / unregister / replace / caps ----
{
  const reg = CR.createRegistry();
  is(reg.count(), 0);
  const r1 = reg.register(manifest());
  ok(r1.ok && !r1.replaced);
  is(reg.count(), 1);
  ok(reg.has("notes"));
  is(reg.get("notes").title, "Notes");
  is(reg.get("nope"), null);
  const dup = reg.register(manifest({ title: "Other" }));
  is(dup.ok, false, "duplicate id refused");
  is(reg.get("notes").title, "Notes", "original kept");
  const rep = reg.register(manifest({ title: "Other" }),
    { replace: true });
  ok(rep.ok && rep.replaced);
  is(reg.get("notes").title, "Other");
  eq(reg.ids(), ["notes"], "replace keeps order slot");
  // Returned copies are copies.
  rep.component.title = "Hacked";
  rep.component.capabilities.push("agent:approve");
  is(reg.get("notes").title, "Other");
  eq(reg.get("notes").capabilities,
    ["files:read:/home/erin/notes"]);
  is(reg.unregister("notes"), true);
  is(reg.unregister("notes"), false);
  is(reg.count(), 0);
  const all = reg.registerAll([manifest(),
    manifest({ id: "bad id" }),
    manifest({ id: "two", title: "Two" })]);
  eq([all.ok, all.failed], [2, 1],
    "one bad manifest never blocks the rest");
  eq(reg.registerAll("nope").ok, 0);
  reg.clear();
  is(reg.count(), 0);
}
{
  const reg = CR.createRegistry({ maxComponents: 2 });
  ok(reg.register(manifest()).ok);
  ok(reg.register(manifest({ id: "b", title: "B" })).ok);
  const over = reg.register(manifest(
    { id: "c", title: "C" }));
  is(over.ok, false);
  ok(over.errors[0].includes("capped"));
  ok(reg.register(manifest({ title: "New" }),
    { replace: true }).ok, "replace allowed at cap");
}

// ---- list / search ranking ----
{
  const reg = CR.createSeededRegistry();
  eq(reg.ids(), ["taskbar", "launcher", "terminal",
    "settings", "sysinfo", "dock", "files"]);
  is(reg.list({ sort: "id" })[0].id, "dock");
  is(reg.list({ sort: "title" })[0].id, "launcher",
    "Apps first by title");
  eq(reg.search("").map((m) => m.id), reg.ids(),
    "empty query = registration order");
  is(reg.search("term")[0].id, "terminal",
    "title prefix wins");
  is(reg.search("files")[0].id, "files");
  eq(reg.search("system seat").map((m) => m.id),
    ["sysinfo"], "multi-token AND");
  ok(reg.search("grants").some((m) => m.id === "settings"),
    "keywords/desc searchable");
  ok(reg.search("process:run").map((m) => m.id)
    .join() === "terminal,files",
    "capabilities searchable");
  eq(reg.search("zzzz"), []);
  eq(reg.search(null).length, 7);
  ok(!reg.search("", { exclude: ["launcher"] })
    .some((m) => m.id === "launcher"),
    "launcher can hide itself");
  is(reg.search("", { limit: 2 }).length, 2);
  is(reg.search("", { limit: 9999 }).length, 7,
    "limit clamped to cap, not an error");
}

// ---- byCapability ----
{
  const reg = CR.createSeededRegistry();
  eq(reg.byCapability("process:run").map((m) => m.id),
    ["terminal", "files"]);
  eq(reg.byCapability("agent:approve").map((m) => m.id),
    ["settings"]);
  eq(reg.byCapability("seat:read").map((m) => m.id),
    ["sysinfo"]);
  eq(reg.byCapability("shell:window").map((m) => m.id),
    ["taskbar", "launcher", "dock"]);
  eq(reg.byCapability("files:read:/home/erin"), [],
    "files:read:. placeholder matches no concrete root");
  eq(reg.byCapability("bogus"), []);
  const reg2 = CR.createRegistry();
  reg2.register(manifest(
    { capabilities: ["files:read:/home"] }));
  eq(reg2.byCapability("files:read:/home/erin")
    .map((m) => m.id), ["notes"],
    "declared root covers queried subpath");
}

// ---- launch intent: declares, never grants ----
{
  const reg = CR.createSeededRegistry();
  const intent = reg.launchIntent("terminal");
  is(intent.type, "launch");
  is(intent.id, "terminal");
  eq(intent.grants, ["process:run", "shell:read"]);
  eq(intent.sharpGrants, ["process:run"]);
  is(intent.decision, "host",
    "registry never grants; host/approval decides");
  eq(intent.entry, { tui: "shell/terminal.tui",
    js: "shell/terminal.js" });
  eq(intent.defaultSize, { w: 668, h: 380 });
  is(reg.launchIntent("nope"), null);
  is(reg.launchIntent(null), null);
  const files = reg.launchIntent("files");
  eq(files.grants,
    ["system:read", "files:read:.", "process:run"]);
}

// ---- publishDock payload ----
{
  const reg = CR.createSeededRegistry();
  const payload = reg.publishDockPayload("dock");
  is(payload.type, "publish-dock");
  is(payload.app, "dock");
  eq(payload.icons.map((i) => i.id),
    ["launcher", "files", "terminal", "settings"]);
  eq(reg.publishDock("dock"), payload, "alias");
  is(reg.publishDockPayload("terminal"), null,
    "no declared dock icons -> null, nothing invented");
  is(reg.publishDockPayload("nope"), null);
  payload.icons[0].title = "Hacked";
  is(reg.publishDockPayload("dock").icons[0].title,
    "Apps", "payload is a copy");
}

// ---- subscribe / snapshot / restore ----
{
  const reg = CR.createRegistry();
  const events = [];
  const unsub = reg.subscribe((ev) => events.push(ev));
  reg.register(manifest());
  reg.register(manifest({ title: "V2" }),
    { replace: true });
  reg.launchIntent("notes");
  reg.unregister("notes");
  eq(events.map((e) => e.type),
    ["register", "replace", "launch-intent",
      "unregister"]);
  unsub();
  reg.register(manifest());
  is(events.length, 4, "unsubscribe works");
  reg.subscribe(() => { throw new Error("boom"); });
  ok(reg.register(manifest({ id: "x", title: "X" })).ok,
    "throwing listener cannot break the registry");
  is(typeof reg.subscribe("not a function"), "function");
}
{
  const reg = CR.createSeededRegistry();
  const snap = reg.snapshot();
  is(snap.version, 1);
  is(snap.count, 7);
  eq(JSON.parse(JSON.stringify(snap)), snap,
    "snapshot is JSON-safe");
  const reg2 = CR.createRegistry();
  reg2.register(manifest());
  const r = reg2.restore(snap);
  ok(r.ok);
  eq([r.registered, r.dropped], [7, 0]);
  eq(reg2.ids(), reg.ids(), "restore replaces contents");
  const dirty = JSON.parse(JSON.stringify(snap));
  dirty.components.push({ id: "bad id" });
  dirty.components.push(manifest(
    { capabilities: ["net:read"] }));
  const r2 = reg2.restore(dirty);
  ok(r2.ok);
  eq([r2.registered, r2.dropped], [7, 2],
    "bad snapshot entries dropped + counted");
  is(reg2.restore(null).ok, false);
  is(reg2.restore({ components: "no" }).ok, false);
  is(reg2.count(), 7, "failed restore keeps contents");
}

// ---- seed integrity: every seed validates clean ----
{
  for (const seed of CR.SEED_COMPONENTS) {
    const r = CR.validateManifest(seed);
    ok(r.ok, seed.id + " seed validates");
    eq(r.errors, [], seed.id + " seed has no notes");
  }
  const reg = CR.createRegistry();
  const seeded = reg.seed();
  eq([seeded.ok, seeded.failed], [7, 0]);
  eq(seeded.errors, []);
  const again = reg.seed();
  eq([again.ok, again.failed], [0, 7],
    "re-seed refuses duplicates, keeps originals");
}

console.log("component-registry: " + checks +
  " checks passed");
console.log("COMPLETED SUCCESS!!!");
