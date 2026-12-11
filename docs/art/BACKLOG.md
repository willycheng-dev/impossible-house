# Art upgrade: inventory and backlog

State of every visible 3D asset before the upgrade (commit `d01ebf1`), what replaced it, and what is still open.
"Scan" means a Poly Haven photogrammetry / hand-made game-ready asset (CC0), converted by `tools/art/`.
"Kit" means geometry built from the modelling kit in `src/render/geo.ts` (bevelled boxes, swept mouldings,
lathe-turned profiles, tubes, extruded outlines) with scanned PBR textures in world metres.

## Before

- All geometry was generated from boxes, cylinders, spheres and cones (about 41 000 triangles for the whole courtyard view).
- All textures were procedural speckle and stripe patterns drawn onto canvases at start-up. No normal, roughness or AO maps.
- Lighting was one sun, one fill and a hemisphere light over a small procedural gradient environment.
- Captures of that build from the same 33 cameras are in `docs/art/before/`.

## Inventory and outcome

| # | Asset (where) | Before | Now | Source | Status |
|---|---|---|---|---|---|
| 1 | Garden trees (courtyard) | cylinder trunk + 4 spheres | 3 scanned species, 4 placements, 3 LODs, wind + leaf transmission | Scan | done |
| 2 | Trees beyond the wall | none (empty horizon) | 14 instanced backdrop trees and bushes at `LOD2` | Scan | done |
| 3 | Hedges | green boxes | raised stone beds with soil, shrubs, ferns, periwinkle (same colliders) | Scan + kit | done |
| 4 | Lawn | flat green speckle | scanned grass ground + 113 instanced grass tufts, dandelions, gazania | Scan | done; close-up still soft (see open items) |
| 5 | Rocks | stretched spheres | mossy rock set and boulder scans | Scan | done |
| 6 | Potted plants (all rooms) | cylinder pot + spheres | 5 scanned potted plants, picked per position | Scan | done |
| 7 | Garden wall | flat box, speckle | rubble-stone scan with dressed piers, moulded coping, weathering | Scan + kit | partly: wall faces are flat planes with a normal map (open item A) |
| 8 | House exterior | boxes, pyramid roof | quoins, plinth, moulded cornice, door case, bull's-eye window, shuttered casement, gutter and downpipe, clay tile roof, finial, chimney, lantern on a bracket | Kit + scan textures, scanned lantern | done |
| 9 | Paths | flat boxes | cobble and paving scans with kerbs | Scan + kit | done |
| 10 | Great hall shell | boxes | arched windows with glazing bars, columns with turned bases and capitals, oak tie beams on corbels, gallery with turned balusters and newels, skirting, cornice | Kit + scan textures | done |
| 11 | Hall dressing | none | chandeliers, framed paintings, mirror, console shelves with clock and vases, planters | Scan + kit | done |
| 12 | Floors (every room) | speckle canvases | 9 scanned floor sets (marble, checker tile, parquet, planks, flagstone, terracotta) | Scan | done |
| 13 | Walls and ceilings (every room) | flat colour + speckle | scanned plaster with tint variants, skirting, cornice, contact shading | Scan + kit | done; large walls are still plain (open item B) |
| 14 | Door cases and sliding door leaves | boxes | stile-and-rail leaves with sunk panels, bolection mouldings, brass pulls, kick plates | Kit | done |
| 15 | Routing dial (hero prop) | cylinder + box | oak backboard, brass rose and knob turned on the lathe, label frame, screws | Kit | done |
| 16 | Pedestal (hero prop) | box | limestone die with moulded base and cap, brass band and locating pins | Kit | done |
| 17 | Carry box (hero prop) | box with canvas symbol | oak box with walnut frame, brass corner caps and inlay | Kit | done |
| 18 | Gates and screens | box bars | bronze bars with turned knops, rails, lock case, ring pull; panelled dwarf wall | Kit | done |
| 19 | Pendulum (hall) | sphere on a line | turned plumb bob, armillary rings, ceiling rose | Kit | done |
| 20 | Benches, tables, plinths | boxes | pegged trestle bench, table with turned legs and brass stringing, moulded plinth | Kit | done; still procedural because their colliders are gameplay (see limits) |
| 21 | Storeroom shelving | boxes | boarded shelving with scanned crates, barrel, buckets, vases, lanterns, clock | Kit + scan | done |
| 22 | Sky | gradient | HDR sky panorama, also used for image-based light | Scan (HDRI) | done |
| 23 | Skylights, glass walls | flat quads | framed wells with light shafts; glazed screens with bronze frames | Kit | done |

## Open items

| | Item | Why it is open |
|---|---|---|
| A | Garden wall has no real relief in silhouette | It is a textured plane with a normal map; true displacement or modelled stones were not built |
| B | Interior walls are large plain surfaces | Rooms are kept clear for the puzzles; more wall dressing would help but was not done |
| C | Lawn is soft at very close range | One 1024² tile over 3.4 m; needs a detail layer or denser tufts |
| D | The same four trees repeat | Three species, one mesh each; no per-instance variation beyond rotation and scale |
| E | A few `LOD2` meshes degrade visibly (barrel lid, lantern, flower heads) | Automatic simplification of small props; only seen at a distance or on Low |
| F | No screen-space ambient occlusion | The stencil portal renderer has no shared depth pre-pass to feed it; contact shading is baked strips and blobs instead |
| G | Characters, animals, vehicles, weapons | The game has none; nothing to upgrade |
