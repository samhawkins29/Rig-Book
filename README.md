# Rig Book

A library of fishing rig diagrams you can flip through hands-free while rigging.
Built for **Meta Ray-Ban Display** glasses; also runs in a browser on Android and iPad.

Live app: https://samhawkins29.github.io/Rig-Book/

## Screens

- **Home** (`#/`): rigs grouped by type (trolling, bottom, jigging, deep drop, inshore).
- **Overview** (`#/rig/<id>`): the whole rig drawn small, numbered, with a parts list.
  Opening a rig lands here; "Step through" is focused, so one tap starts the rig card.
- **Rig card** (`#/rig/<id>/step/<n>`): one part per screen, top to bottom, with the size,
  length and the knot or crimp that joins it to the part above. Next / Previous.
- **Parts list** (`#/rig/<id>/parts`): what to pull from the tackle bag (tick boxes), plus
  every knot and crimp you will tie.
- **Part symbols** (`#/symbols`): test page showing every part symbol.

Back works through normal browser history: the glasses' Back gesture, the phone's back
button, or the on-screen Back button.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The single page. Loads the CSS and the three scripts. |
| `css/app.css` | All styling and colors. Part colors are at the top. |
| `js/symbols.js` | One drawing function per part type (braid, swivel, hook...). |
| `js/diagram.js` | Stacks the symbols into a full rig drawing (SVG). |
| `js/app.js` | Loads the rigs, picks the screen from the address, draws it. |
| `data/rigs.json` | **Every rig.** Add a rig here; no code changes needed. |
| `sw.js` | Service worker: caches everything so the app works offline. |
| `manifest.webmanifest` | Lets a phone or iPad "Add to Home Screen". |
| `.well-known/meta-wearables-manifest.json` | Name and icon the glasses show. |
| `.nojekyll` | Tells GitHub Pages to publish the `.well-known` folder. |
| `docs/GLASSES.md` | How to put the app on the glasses and test it. |

## Adding a rig

Add an entry to the `rigs` array in `data/rigs.json`:

```json
{
  "id": "my-new-rig",                 // unique, lowercase-with-dashes; used in the address
  "name": "My new rig",
  "category": "bottom",               // trolling | bottom | jigging | deepdrop | inshore
  "origin": "samuel",                 // samuel | researched
  "targets": ["Red snapper"],
  "summary": "One line about the rig.",
  "parts": [                          // top (rod end) to bottom
    { "type": "braid", "label": "Main line", "size": "50 lb", "length": "", "notes": "" },
    { "type": "swivel", "label": "Swivel", "size": null, "length": "", "notes": "" },
    { "type": "hook", "label": "Circle hook", "size": "7/0", "length": "", "notes": "" }
  ],
  "connections": [                    // connections[i] joins parts[i] to parts[i+1]
    { "type": "knot", "name": "FG knot", "notes": "" },
    { "type": "knot", "name": "Palomar", "notes": "" }
  ],
  "sources": [ { "title": "Where the specs came from", "url": "https://..." } ],
  "verified": "Short note on how the specs were checked."
}
```

(JSON does not allow comments; they are only here to explain the fields.)

- `connections` must have exactly one fewer entry than `parts`. The overview shows a
  "Data problem" box if not.
- `sizes` (optional): the sizes people run, each a matched set named for its source. A set that
  fills gaps from other sources says "(combined)" in its label and names each source in `for`. Each entry is
  `{ "id", "label", "for", "parts": { "<index>": { "size", "length", "type", "label", "notes", "sizeFrom" } },
  "connections": { "<index>": { ... } } }`, listing only what changes from the rig as written. A key like `"4b0"` is the
  first part of part 4's branch (a dropper's hook). A changed part
  drops the rig's notes unless the set gives its own (`"notes": null`); use `null` for a value the source
  doesn't give. Swivels must be rated above the heaviest line on them. `for` says
  whose setup it is; every number must come from the rig's notes or checks, and swivels and crimp
  sleeves that change are re-matched from the sizing chart (`"sizeFrom": "chart"`). The overview lists
  them under "Sizes people run"; the hotspot map draws each set from a size drop-down.
- `null` means unknown: the app shows **Not set** in orange. `""` means "does not apply" and
  is hidden.
- `count` (optional) draws multiples, e.g. `"count": 2` for twin assist hooks.
- **Dropper branches:** give a `dropper-loop` part a `branch` with its own `parts` and
  `connections`. `branch.connections[0]` joins the loop to the first branch part, so the
  branch has one connection per branch part.
- **Three-way swivel branches** work the same way: give a `three-way-swivel` part a `branch`.
- Part types: `braid`, `mono`, `fluoro`, `wire`, `swivel`, `snap-swivel`, `three-way-swivel`, `crimp`,
  `trolling-lead`, `sinker`, `bead`, `dropper-loop`, `hook`, `assist-hook`, `jig`, `lure`,
  `light`, `bimini-loop`.

New or edited rigs show up on the next online launch with no other change. After changing
any other file, bump `CACHE_VERSION` in `sw.js` (e.g. `v1` to `v2`) so phones and glasses
pick up the new version.

## Running it locally

```
python3 -m http.server 8000
```

Then open http://localhost:8000. For a glasses-like check in desktop Chrome, set DevTools to
a 600 x 600 viewport, or install the Meta Ray-Ban Display Simulator extension.
