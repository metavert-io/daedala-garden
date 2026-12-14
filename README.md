# Daedala Garden

![An autumn garden: a red maple overhangs a pond with a stone lantern, a slab bridge, stepping stones and a koi by the lilies](media/pond.jpg)

A Japanese pond garden made with [Daedala](https://github.com/metavert-io/daedala) and shown live in three.js WebGPU. Every stone, plant, texture, model and map in it comes from Daedala graphs: the ground and the pond, the standing stones and the pebbles, the maples, the pine, the bamboo and the azaleas, the leaf and blossom atlases, the moss, the lantern, the bridge, the deer scarer, the koi and a heron. The stream, the waterfall, the ripples on the pond and the heron's walk run live in the page.

https://github.com/user-attachments/assets/f222a7ea-0314-41fd-b8cc-ae4a3dd82f78

The page has seasons, the time of day and rain, a tour, and a walker: walk the paths, click things, and throw pebbles into the water.

## What is simulated, and what is made

Made in the bake:

| What | How |
|---|---|
| Ground, pond, stream bed, hills and their masks; the pond's current | `heightfield` and `fieldwrangle` (the current as potential flow) |
| The standing stones and the dressed stone the water falls over | The `stone` op (layers, breaks, ledges, chips, sharp edges) and a dressing `wrangle` |
| Pebbles bedded on the ground, none overlapping, floating or buried | `settle` |
| Maples, the pine, bamboo, azaleas, ground cover and the backdrop | `colonize`, `treeskeleton`, `sweep`, `scatter` |
| Leaf, needle, blossom, frond and bare-twig atlases | `twig` and `bake` |
| Grass and iris blades | `blades` and `generate` |
| Moss tiles and tufts | `moss` and `bake` |
| The stream's bed and beach: grain sorted by the flow, scour round stones, ripples, gravel | `streambed` |
| Lantern, bridge, basin, deer scarer, veranda, fence, koi, lilies, insects, bell, a songbird and a heron skinned to 31 bones | `generate` with the modelling kit, written by `export` (parts, pivots, materials, empties, skins, morph targets) |
| How much sky each point of the ground, the stones and the wood sees | `occlusion` |
| The steady stream, the waterfall's lip, its pool and its tongue | `shallow` |
| The stonework's distance field | `sdf` |
| Icicles in winter | `icicles` |

Live in the page:

| What | How |
|---|---|
| The stream over its real bed, every frame | `daedala/solvers/swe` |
| The waterfall: drops leaving the live stream's own brink, clinging to the stone, bursting and landing | `daedala/solvers/particles` against the distance field (`daedala/solvers/sdf`) |
| The pool's rings and foam, the pond's ripples, rain on the water | `daedala/solvers/ripples` |
| Stone darkening where water touches it and drying again | `daedala/solvers/wet` |
| The fall as a liquid, the panel's other two ways to run it: solved in the bake at 1.5 cm and played back, or solved live at 3 cm | `daedala/solvers/liquid` (FLIP), the same module headless and in the page |
| The heron wading: footholds in the shallows, feet planted until they lift | `daedala/solvers/gait` |
| Walking, clicking and thrown pebbles | `daedala/collide`, `daedala/walk`, `daedala/pick` |
| The tour, planned clear of solids and even in speed | `daedala/solvers/path` |
| Water, rain, wind in the leaves, the bell, the deer scarer's knock, footsteps by surface, birds and crickets | `daedala/sound` |

## Daedala features used

- **Ops in its scenes:** `heightfield`, `fieldwrangle`, `fieldnoise`, `stone`, `settle`, `colonize`, `treeskeleton`, `sweep`, `scatter`, `copytopoints`, `twig`, `blades`, `moss`, `bake`, `streambed`, `shallow`, `sdf`, `icicles`, `occlusion`, `export`, `generate`, `grid`, `line`, `sphere`, `points`, `resample`, `smooth`, `blast`, `merge`, `normal`, `sample`, `wrangle`, `assert`.
- **Live in the page:** `daedala/solvers/swe`, `daedala/solvers/particles`, `daedala/solvers/ripples`, `daedala/solvers/wet`, `daedala/solvers/liquid`, `daedala/solvers/sdf`, `daedala/solvers/gait`, `daedala/solvers/path`, `daedala/collide`, `daedala/walk`, `daedala/pick`, `daedala/sound`.
- **Page nodes:** `daedala/nodes/wood` (wood grain board by board).

## Pictures

![The waterfall between two standing stones, falling into a pool and running down a stream bed of rounded pebbles between ferns](media/waterfall.jpg)

The waterfall and the head of the stream.

![The stone lantern lit at night beside the pond, irises and lily pads on dark water under the maple](media/lantern.jpg)

The lantern at night.

![The stream winding down from the waterfall between ferns, moss and bamboo, with a bamboo fence behind](media/stream.jpg)

The stream, solved live over the bed `streambed` made.

## Run it

Requirements:

- Node 22.18 or newer;
- a GPU with WebGPU, for the bakes in Node and for the page (Chrome or Edge 113+, Safari 26+);
- ImageMagick (`magick`) and WebP's `cwebp` and `dwebp`, which the bakes use to write the textures.

```sh
npm install                       # Daedala comes from github:metavert-io/daedala
npm run daedala -- project trust  # Daedala runs a project's scenes and bakes only once you trust it
npm run bake:all                  # every bake, in order (or one at a time, below)
npm run dev                       # http://127.0.0.1:5173
```

The bakes write everything the page loads into `web/public/data/garden` (git-ignored). Run them in this order; the times
are from one run from an empty cache, on a GPU shared with other work at the time:

| Bake | What it makes | Time | Writes |
|---|---|---|---|
| `npm run bake` | terrain, stones and pebbles, the plant packs, sky visibility, the stream and the fall | 9.5 min | 27 MB |
| `npm run bake -- plants` | foliage atlases, bark and bamboo tiles, the blades and irises | 30 min | 27 MB |
| `npm run bake -- ground` | the ground's and stones' tiles, the stream bed and beach, the moss | 20 min | 21 MB |
| `npm run bake -- models` | the props, small life, birds and heron as glTF, wood and plaster tiles | 1.5 min | 4 MB |
| `npm run bake -- water` | the fall solved as a liquid and recorded, and the icicles | 2 min | 6 MB |
| `npm run bake -- compress` | the tiles' normal maps re-encoded smaller where the error stays small | 30 s | 7.5 MB less |

In all about an hour, and 75 MB in `web/public/data`. Daedala's cache (`.daedala/`, about 3.8 GB) makes later bakes much
faster.

- `npm test` runs the scenes' 73 checks (about four minutes after the bakes); `npm run build` builds the page into
  `web/dist`, and `npm run preview` serves it on http://127.0.0.1:4173.
- To work against a Daedala checkout instead of the installed copy, set `DAEDALA_DIR=/path/to/daedala` for any of these.

In the page:

- Drag to look around. Walk with W A S D or the arrow keys (Shift to stride), scroll to step forward, or double-click the
  ground to go there.
- Click the pond to feed the koi, a branch to shake it, the wind bell to ring it, the deer scarer to tip it, the
  waterfall to put a hand in it. T throws a pebble where you point. H hides everything on screen.
- The panel: places to stand, the time of day and the hour, the season, wind, falling leaves, rain, sound, the tour,
  and the waterfall three ways (live drops, solved in the bake, liquid live).
- **The tour** walks a loop: from the veranda past the pond and up the stream to the waterfall, then back over the pine
  hill, past the lantern and the stone court to the veranda. Record your own:
  K adds the current view, Backspace removes the last, P plays it, and the address then holds the path to share.
- Address options: `?tour=1` (start the tour), `?season=spring|summer|autumn|winter`, `?hour=5.5..21`, `?rain`,
  `?fall=solved|liquid`, `?cam=x,y,z,tx,ty,tz`, `?shot` (no overlay), `?ui=0` (start with a clear screen).

Tools (they need `npx playwright install chromium` once and a running page):

- `tools/shot.mjs <url> <out.png>`: a screenshot in headless Chromium; `tools/errs.mjs <url>`: the page's errors.
- `tools/perf.mjs`: frame cost view by view (against `npm run preview`).
- `tools/checks/garden-*.mjs`: the live stream, the waterfall, walking and clicks measured in the page.
- `tools/heron-check.mjs`: the heron's feet frame by frame; `tools/check-glb.mjs`: the baked models as the page reads them.

## Credits

Nothing in the garden is downloaded: no photographs, scans, models or recordings. `CREDITS.md` lists the libraries it
runs on.

## Licence

MIT, Copyright (c) 2026 Metavert LLC: see `LICENSE`.

Made with Daedala and Claude Code.
