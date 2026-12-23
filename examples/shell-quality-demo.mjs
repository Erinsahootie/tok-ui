// Shell quality demo (tok-ui 0.99.14-0.99.16):
//   node examples/shell-quality-demo.mjs
// Descriptor accessibility audit of a real shell
// descriptor, i18n catalog fallback/plurals, and
// the Bright & Cool theme tokens editor contrast
// audit + CSS export. Sandbox proof of the
// models; a host painting/applying them and
// Erin's eye on-box are still owed.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Dock = require("../runtime/shell/dock-model.js");
const Wm = require("../runtime/shell/wm-model.js");
const View = require(
  "../runtime/shell/view-descriptors.js");
const A11y = require(
  "../runtime/shell/descriptor-a11y-audit.js");
const I18n = require("../runtime/shell/i18n-catalog.js");
const Theme = require(
  "../runtime/shell/theme-tokens-editor.js");

const dock = Dock.createDock();
dock.publish("files", [{ id: "a", title: "Files",
  icon: "folder", badge: "2" }]);
dock.setActive("files");
const wm = Wm.createWM(
  { workArea: { x: 0, y: 0, w: 1280, h: 800 } });
wm.open("files", { x: 0, y: 0, w: 400, h: 300 },
  "Files");
const audit = A11y.auditDescriptor(
  View.shellDescriptor({ dock: dock.view(),
    windows: wm.snapshot() }));
console.log("a11y audit ok:", audit.ok,
  "focus order:", audit.focusOrder.join(" -> "));

const cat = I18n.createCatalog();
cat.registerLocale("es", {
  "shell.windows.count": {
    one: "{count} ventana",
    other: "{count} ventanas" } });
console.log("i18n es-MX count=2:",
  cat.t("shell.windows.count",
    { locale: "es-MX", count: 2 }),
  "| fallback:", cat.t("shell.dock.empty",
    { locale: "es" }),
  "| es coverage:", cat.coverage("es").percent + "%");

const theme = Theme.createThemeEditor();
console.log("theme dark audit ok:",
  theme.audit("dark").ok,
  "| light audit ok:", theme.audit("light").ok);
console.log(theme.exportCss());

const ok = audit.ok && theme.audit("dark").ok &&
  theme.audit("light").ok;
console.log(ok
  ? "COMPLETED SUCCESS!!!" : "COMPLETELY FAILED!!!");
if (!ok) process.exit(1);
