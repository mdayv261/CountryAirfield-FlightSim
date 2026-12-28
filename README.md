# PAC Tyabb Flight Sim

A browser flight simulator set at Tyabb aerodrome on the Mornington Peninsula, Victoria. Nine
aircraft, each with its own 6-degree-of-freedom flight model tuned to published figures:

- **Air-Bike 103**: an open-cockpit ultralight with a Hirth F-33 single-cylinder two-stroke.
- **Super Decathlon 8KCAB**: an aerobatic taildragger with a Lycoming AEIO-360 (180 hp) and a constant-speed propeller.
- **Bensen B-8M gyroplane**: a single-seat gyro with a McCulloch 4318 flat-4 two-stroke and a free-spinning rotor.
- **Six First World War scouts**, imported from the WW1 Dawn Patrol sim: Sopwith Camel F.1, SPAD S.XIII,
  Nieuport 11, Fokker Dr.I, Albatros D.V and Fokker E.IV, each with its own livery and 3D cockpit.
  Their guns are for show: there is no combat here.

Everything is built in code: the low-poly scenery and aircraft (and the cockpits' painted textures) are procedural, and the engine,
wind and rotor sounds are synthesised live. No model, texture or audio files are loaded.

**Play it online: <https://mdayv261.github.io/CountryAirfield-FlightSim/>** (desktop browser; keyboard, mouse or joystick).

See [docs/PILOT_GUIDE.md](docs/PILOT_GUIDE.md) for the controls and how to fly each aircraft.
- **Four Second World War fighters**, imported from the WW2 Battle of Britain sim: Hurricane Mk I, Spitfire Mk I,
  Bf 109 E-4 and Bf 110 C-4, with their liveries, cockpit panels and gunsights, retracting undercarriage and flaps.
  The guns are for show.

## Requirements

- [Node.js](https://nodejs.org/) 20 or newer (with npm). Developed on Node 25.
- A desktop browser with WebGL 2 and Web Audio: Chrome, Edge, Firefox or Safari.
- Optional: a joystick (the Logitech Extreme 3D Pro is set up automatically) and rudder pedals.

## Install and run

```sh
npm install        # once, to fetch Three.js, Vite, TypeScript and Vitest
npm run dev        # start the development server
```

Then open <http://localhost:5173/>. Sound starts on your first key press or click (browsers
require a user action before playing audio). Press **Esc** for the settings menu and **H** to
hide or show the key help.

## Controls

The layout follows the Battle of Britain sim. **O** opens the Controls screen (change any key or joystick button),
**J** the joystick panel (axes, reverse, sensitivity, dead zone, set neutral). Main keys: arrows = stick,
Z/X = rudder, G/T = elevator trim up/down (stick buttons 5/3), W/S = throttle, E/D = rpm lever, B = brakes, Q = gyro prerotator, L = engine, C = cockpit/outside,
V = next view. Joystick settings saved by the Battle of Britain sim in the same browser are copied across.

## Build and run the production version

```sh
npm run build      # type-checks, then writes the finished game to dist/
npm run preview    # serves dist/ at http://localhost:4173/
```

`dist/` is self-contained: `index.html` plus one script file, with relative paths, so the
folder can be copied anywhere and served by any static web server, under any path. For example,
to serve it with Python:

```sh
cd dist && python3 -m http.server 8080    # then open http://localhost:8080/
```

Opening `dist/index.html` directly from disk (a `file://` address) does not work: browsers only
load JavaScript modules over HTTP.

## Deployment

Every push to `main` runs the tests, builds the game and publishes it to GitHub Pages
(`.github/workflows/deploy.yml`). The site updates a minute or two after the push. The
Actions tab on GitHub shows each run; a failing test stops the deployment.

## Tests

```sh
npm test               # all automated tests (physics, flight performance, instruments, sound, settings)
npm run flight-test    # the automated test pilot: writes docs/FLIGHT_TEST_REPORT.md
npm run typecheck      # TypeScript only
```

## Project layout

| Folder | Contents |
|---|---|
| `src/core` | Fixed 120 Hz game loop, units, constants, saved settings |
| `src/physics` | Rigid body, atmosphere, wind, landing gear, wing aerodynamics, engine and propeller, gyro rotor |
| `src/aircraft` | One data file per aircraft (`*.json`), the data schema, procedural 3D models |
| `src/world` | Terrain, airfield, buildings, trees, sky, clouds, sun position |
| `src/cockpit` | Instruments and drawn panel gauges |
| `src/audio` | Synthesised engine, propeller, wind, rotor and stall-horn sound |
| `src/input` | Keyboard, mouse and joystick input with calibration |
| `src/ui` | HUD, cameras and views, menu, overlays, graphics quality |
| `tests` | Vitest suites, including the automated test pilot |
| `docs` | Status, pilot's guide, flight-test report and flight notes |

All physics runs in SI units; speeds are shown in knots. World axes: +X east, +Y up, +Z south;
runway 17/35 runs along the Z axis and 08/26 along X.

## Map data

Airfield and road geometry (c) OpenStreetMap contributors, available under the Open Database
Licence: <https://www.openstreetmap.org/copyright>.

## Performance

The simulator targets 60 fps. The frame-rate overlay (top left) shows the frame rate, CPU time
per frame and the current graphics level. With **Graphics: Auto** (the default, in the Esc menu)
it steps down shadow detail and then render resolution if a machine cannot hold 60 fps.

Terrain (c) Commonwealth of Australia (Geoscience Australia), 1 second SRTM DEM, CC BY 4.0.
