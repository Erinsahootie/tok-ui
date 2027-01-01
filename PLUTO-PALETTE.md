# Pluto palette specification

This document specifies the vibrant identity palette for a
future Pluto migration.

**Status: specification only; the Pluto source tree has not
been modified.** The table below is the authoritative token
set for adoption subject to maintainer approval. tok-ui
already uses these values (see SPEC.md, "Design tokens").

## Primitive colours (core palette, derived tints, and greys)

| Primitive | Hex | Role |
|---|---|---|
| color/violet/500 (Violet) | `#8F00FF` | hover fill |
| color/indigo/700 (Indigo) | `#4B0082` | depth / titlebar fill |
| color/turquoise/400 (Turquoise) | `#40E0D0` | dark highlight, secondary hover |
| color/blue/600 (Vibrant Blue) | `#0339F8` | light highlight/link-hover, white-text fill |
| color/indigo/500 (Vibrant Indigo) | `#3C40C6` | active/selected fill |
| color/turquoise/600 † (muted, derived) | `#2EB8A8` | secondary active, dark |
| color/turquoise/800 † (deep, derived) | `#0E7C72` | secondary active, light |

† Derived tints are not part of the five-colour core palette
and remain marked as derived.

Grey ramp: 950 `#101014`, 900 `#1A1A21`, 850
`#23232C`, 800 `#2E2E38`, 700 `#3D3D4A`, 600 `#555562`,
500 `#737382`, 400 `#9A9AA8`, 300 `#BEBEC9`, 200
`#D6D6DE`, 100 `#E8E8EE`, 50 `#F4F4F8`, 0 `#FFFFFF`.

## Semantics (dark / light)

| Semantic | Dark | Light |
|---|---|---|
| surface/deep | `#101014` | `#FFFFFF` |
| surface/base | `#23232C` | `#F4F4F8` |
| surface/raised | `#2E2E38` | `#E8E8EE` |
| surface/hover | `#3D3D4A` | `#D6D6DE` |
| surface/depth | `#4B0082` | `#4B0082` |
| text/primary | `#FFFFFF` | `#23232C` |
| text/muted | `#BEBEC9` | `#555562` |
| text/on-light | `#101014` | `#101014` |
| outline/default, state/non-active | `#737382` | `#737382` |
| state/active/primary | `#3C40C6` | `#3C40C6` |
| state/hover/primary | `#8F00FF` | `#8F00FF` |
| state/active/secondary | `#2EB8A8` | `#0E7C72` |
| state/hover/secondary | `#40E0D0` | `#40E0D0` |
| interactive/link | `#40E0D0` (hover white) | `#0E7C72` (hover `#0339F8`) |
| accent/highlight | `#40E0D0` | `#0339F8` |
| danger / ok / warn | `#E5484D` / `#46A758` / `#E5C07B` | same |

Components resolve via semantics: button active
`#3C40C6` white text, button hover `#8F00FF` white text,
button default greyed outline `#737382`, badge `#3C40C6`,
selected tool/tab fill `#3C40C6`, tab selected border
secondary, input background surface/deep with a secondary focus ring,
card surface/base, window titlebar `#4B0082` white text.
Window controls retain red, yellow, and green semantics
(`#E5484D`, `#E5C07B`, and `#46A758`, with dark text).

## Migration requirements

- State mapping: non-active greyed outline, active
  Vibrant Indigo fill, hover Violet / Turquoise.
- Text: use white on dark colours and dark `#101014` on
  light colours (turquoise, danger, ok, and warn), without
  exception.
- Do not use dark-mode text, borders, or marks in `#0339F8`
  (2.66 on near-black), `#3C40C6` (2.48), `#8F00FF` (3.27;
  UI/large text only), or `#4B0082` (1.47; fill only). Active
  indigo and depth indigo are white-text fills on dark
  surfaces; dark window outlines and focus indicators use
  muted turquoise `#2EB8A8`.
- Do not use light-mode text or outlines in `#40E0D0` on white
  (1.64); light turquoise is fill with dark text only.
- AA contrast pairings are documented in the tok-ui SPEC
  (white/active 7.66, white/hover 5.81, white/depth 12.95,
  dark/turquoise 11.56, dark/danger 4.85, …).

## Legacy Pluto palette being replaced

background `#2E2E2E`, surface `#383838`, hover `#434343`, border
`#4A4A4A`, divider/on-colour `#C0C0C0`, white `#FFFFFF`,
accent `#3E88FF`, secondary `#A1C0EB`, RustyIDE purple
`#CF7DFF`. Recommended mapping: background→surface/base, hover→
surface/hover, accent→state/active/primary (fill) with
focus/tab→state/active/secondary, secondary→highlight,
purple→state/hover/primary, titlebar→surface/depth.
