# Obélix

A scroll-driven 3D website for Obélix, the French restaurant at 700 N Sedgwick St, Chicago.

**Live:** https://civitech-global.github.io/Obelix-landing-page/

One continuous world: the page opens over the Chicago River on a sunny morning beside Marina City, flies over River North to Sedgwick Street, goes in through the dining-room windows, sits at a table, lifts the roof off for private events, and leaves through sunset into a moonlit night. The neighbourhood is built from real OpenStreetMap footprints, and the room follows the real one: checkerboard floor, tufted banquettes, steel-grid windows, lace café curtains.

## Run it

```bash
npm install
npm run dev
npm run build     # type-check and production build
npm run lint
```

Every push to `main` lints, builds and publishes to GitHub Pages (`.github/workflows/deploy.yml`).

## Change things

| What | Where |
| --- | --- |
| Colours, page and 3D together | `src/palettes.ts`. Set `DEFAULT_PALETTE`; preview with `?palette=lakefront` (default), `celadon`, `sellier`, `clicquot` or `maxim` |
| Menus and prices | `src/content/menus.ts` |
| Hours, links, featured dishes | `src/content/site.ts` |
| Page copy | `src/App.tsx` |
| Camera path, time of day, focus | `src/world/shots.ts` |

`lakefront` takes its colours from the city: lake teal, taxi yellow, terrace umbrellas, limestone. The other palettes are inspired by the recognisable colours of Ladurée, Hermès, Veuve Clicquot and Maxim's. They are not official specifications.

## Where each effect lives

| Effect | File |
| --- | --- |
| Displacement mapping | linen creases in `room.ts`, river surface in `water.ts`, photo transitions in `PlateViewer.tsx` |
| Fractals | branching trees in `city.ts`; fractal noise in marble, clouds, smoke and photo masks |
| Alpha masking | lace curtains, leaves, photo reveals |
| Procedural textures | marble, lacquer, linen, wood; layered over photographs elsewhere |
| Soft shadows, ambient occlusion | `engine.ts` (VSM), `post.ts`, plus AO baked in Blender |
| Planar reflection | dining-room floor and river, `engine.ts` |
| Flow map | river current solved from the real banks by `scripts/build-city.mjs`; pointer flow in `PlateViewer.tsx` |
| Particles | dust lit only inside the light shafts, traffic and street lamps |
| Volumetric light, haze | `post.ts` |
| Emissive and bloom, lit windows | `city.ts`, `post.ts` |
| Edge wear | convexity baked in Blender, plus shader wear on steel and lacquer |
| Instancing | tables, chairs, tableware, bottles, mullions, trees |
| Smoke | steam under the cloche, rooftop plumes |
| Flocking | gulls over the river, `life.ts` |
| Depth of field | table scenes, `post.ts` |
| Golden hour | between private events and the last scene; time of day is a field on every shot |
| Subsurface scattering | approximated for candle wax, curtains, leaves and macarons |

### The living city

| Effect | How, and where |
| --- | --- |
| Realistic texture, PBR, normal mapping | nine photographic layers in one texture array, `build-materials.mjs`, sampled in `shared.ts` |
| Mirror glass | each pane tilts slightly and reflects a live capture of the skyline, `city.ts` |
| Interior mapping | rooms, lamps, blinds and pictures ray-cast behind every window, no geometry, `city.ts` |
| Path tracing | **baked, not live**: Blender Cycles traces sky light in the streets and bounce light in the room, `blender_light.py` |
| Cloud shades | the cloud field that is ray-marched in `sky.ts` also shadows the ground |
| Sun shafts, haze, heat haze | `post.ts`; heat shimmer over far streets and above the candle |
| Strata noise, erosion | layered limestone in `city.ts`; a droplet erosion simulation stains and carves facades |
| Boolean cuts | bridge trusses, fan wells and boat windows cut in `blender_city.py` |
| Sunlight, moonlight | one light follows a sun path and hands over to the moon, `engine.ts` |
| GPU instancing, procedural modelling | cars, trees, lamps, umbrellas, rooftops, Marina City's balconies, the tapered former Hancock tower |
| Blackbody colour, inverse square falloff | sun, lamps, windows and candle in kelvin; physical decay in the room, baked for street lamps |
| Flicker noise | candle, neon sign, televisions behind windows |
| Eye adaptation, HDR bloom, colour grading, motion blur, contact shadows | `post.ts` |
| Image-based lighting, planar reflections | separate captures outdoors and indoors; river and dining-room floor, `engine.ts` |
| Clearcoat | cars, trains, boats, lacquer, leather |
| Water simulation | wave equation on the GPU with boat wakes and foam, `water.ts` |
| GPU particles | drifting seeds integrated in textures through curl noise, `life.ts` |
| Volumetric smoke | ray-marched rooftop steam, `city.ts` |
| Vapour trails | an airliner in `sky.ts` |

## Rebuild the assets

```bash
npm run assets:city      # OpenStreetMap -> public/data
npm run assets:photos    # assets/photos -> public/photos
npm run assets:materials                                  # photographs + erosion -> public/textures
blender -b -P scripts/blender_city.py -- public/models/city.glb
blender -b -P scripts/blender_light.py -- city public/data/city.json city.png
blender -b -P scripts/blender_light.py -- room public/data/city.json room.png
npm run assets:light -- city.png room.png                 # traced light -> public/data
blender -b -P scripts/blender_props.py -- public/models/props.glb
blender -b -P scripts/blender_cloth.py -- public/models/cloth.glb
```

## Behaviour

- Render resolution drops automatically when a device cannot hold a smooth frame rate; phones get a lighter pipeline.
- `prefers-reduced-motion` turns off smooth scrolling, camera sway and transitions.
- Without WebGL the full page still works over a still image.

## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Surface photographs from [Poly Haven](https://polyhaven.com), CC0. Menus transcribed from the restaurant's published PDFs. Type: Imbue and Jost (SIL OFL).
