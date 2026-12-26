# Obélix

A scroll-driven 3D website for Obélix, the French restaurant at 700 N Sedgwick St, Chicago.

**Live:** https://civitech-global.github.io/Obelix-landing-page/

One continuous world: the page opens over the Chicago River at golden hour, flies down Sedgwick Street, goes in through the dining-room windows, sits at a table, lifts the roof off for private events and leaves at night. The neighbourhood is built from real OpenStreetMap footprints, and the room follows the real one: checkerboard floor, tufted banquettes, steel-grid windows, lace café curtains.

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
| Colours, page and 3D together | `src/palettes.ts`. Set `DEFAULT_PALETTE`; preview with `?palette=celadon`, `sellier`, `clicquot` or `maxim` |
| Menus and prices | `src/content/menus.ts` |
| Hours, links, featured dishes | `src/content/site.ts` |
| Page copy | `src/App.tsx` |
| Camera path, time of day, focus | `src/world/shots.ts` |

The palettes are inspired by the recognisable colours of Ladurée, Hermès, Veuve Clicquot and Maxim's. They are not official specifications.

## Where each effect lives

| Effect | File |
| --- | --- |
| Displacement mapping | linen creases in `room.ts`, river surface in `city.ts`, photo transitions in `PlateViewer.tsx` |
| Fractals | branching trees in `city.ts`; fractal noise in marble, clouds, smoke and photo masks |
| Alpha masking | lace curtains, leaves, photo reveals |
| Procedural textures | marble, brick, lacquer, leather, linen, wood, concrete (no image textures) |
| Soft shadows, ambient occlusion | `engine.ts` (VSM), `post.ts`, plus AO baked in Blender |
| Planar reflection | dining-room floor and river, `engine.ts` |
| Flow map | river current solved from the real banks by `scripts/build-city.mjs`; pointer flow in `PlateViewer.tsx` |
| Particles | dust lit only inside the light shafts, traffic and street lamps |
| Volumetric light, haze | `post.ts` |
| Emissive and bloom, lit windows | `city.ts`, `post.ts` |
| Edge wear | convexity baked in Blender, plus shader wear on steel and lacquer |
| Instancing | tables, chairs, tableware, bottles, mullions, trees |
| Smoke | steam under the cloche, rooftop plumes |
| Flocking | birds over the river, `city.ts` |
| Depth of field | table scenes, `post.ts` |
| Golden hour | sky, sun and grade; time of day is a field on every shot |
| Subsurface scattering | approximated for candle wax, curtains, leaves and macarons |

## Rebuild the assets

```bash
npm run assets:city      # OpenStreetMap -> public/data
npm run assets:photos    # assets/photos -> public/photos
blender -b -P scripts/blender_props.py -- public/models/props.glb
blender -b -P scripts/blender_cloth.py -- public/models/cloth.glb
```

## Behaviour

- Render resolution drops automatically when a device cannot hold a smooth frame rate; phones get a lighter pipeline.
- `prefers-reduced-motion` turns off smooth scrolling, camera sway and transitions.
- Without WebGL the full page still works over a still image.

## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Menus transcribed from the restaurant's published PDFs. Type: Imbue and Jost (SIL OFL).
