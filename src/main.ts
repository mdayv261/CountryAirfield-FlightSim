import { loadRegion, setRegion } from './world/region';
import { loadTowns } from './world/towns';
import { fieldStart, tyabbHangarStart } from './world/startPositions';
import { getAirfields, loadAirfields, setAirfields } from './world/regionAirfields';
import { loadRoads, setOuterRoads, setRoads } from './world/roads';
import * as THREE from 'three';
import { GameLoop } from './core/GameLoop';
import { createScene } from './world/createScene';
import { FpsOverlay } from './ui/FpsOverlay';
import { InspectOverlay } from './ui/InspectOverlay';
import { FreeFlyCamera } from './ui/FreeFlyCamera';
import { MeasureTool } from './ui/measure';
import { ControlsScreen, JOY_ACTIONS } from './ui/ControlsScreen';
import { JoystickPanel } from './ui/JoystickPanel';
import { trimDegrees, trimText } from './ui/trimText';
import { KeyBindings, keyLabel, type ActionId } from './input/bindings';
import { GamepadInput } from './input/GamepadInput';
import { MouseStick } from './input/MouseStick';
import { Keyboard } from './input/keyboard';
import { InputManager } from './input/InputManager';
import { AIRCRAFT, AIRCRAFT_IDS, WW1_IDS, WW2_IDS, type AircraftId } from './aircraft';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { surfaceAt } from './physics/surfaces';
import { TestBlock } from './physics/testBlock';
import { WIND_PRESETS } from './physics/windPresets';
import { TestBlockMesh } from './world/testBlockMesh';
import { mpsToKt } from './core/units';
import { FixedWingAircraft } from './physics/FixedWingAircraft';
import { AirBikeModel } from './aircraft/models/airbike103Model';
import { DecathlonModel } from './aircraft/models/decathlonModel';
import { GyroModel } from './aircraft/models/gyroModel';
import { Ww1Model } from './aircraft/models/ww1/Ww1Model';
import { Gyroplane } from './physics/Gyroplane';
import type { PoweredAircraft } from './physics/PoweredAircraft';
import type { AircraftModel } from './aircraft/models/AircraftModel';
import type { ControlState } from './input/controls';
import { AircraftCamera, CAMERA, type AircraftView } from './ui/AircraftCamera';
import { Instruments } from './cockpit/instruments';
import { WarbirdCockpit } from './cockpit/WarbirdCockpit';
import { WarbirdModel } from './aircraft/models/ww2/WarbirdModel';
import { WarbirdAircraft } from './physics/WarbirdAircraft';
import { Panel } from './cockpit/Panel';
import { Hud } from './ui/Hud';
import { APRON_SPAWN, RUNWAYS, WINDSOCK } from './world/layout';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, START_POSITIONS, type StartPosition } from './core/settings';
import { SoundSystem } from './audio/SoundSystem';
import { outsideHearing } from './audio/soundModel';
import { Menu, type MenuChange } from './ui/Menu';
import { CrashDetector, Obstacles, sampleHull, type CrashReason } from './physics/crash';
import { Traffic } from './world/traffic';
import { treeSolids } from './world/vegetation';
import { Wreck } from './world/wreck';
import { EngineSmoke } from './world/engineSmoke';
import { AutoQuality, levelFor, QUALITY_LEVELS } from './ui/quality';

const container = document.getElementById('app')!;

// Logarithmic depth keeps precision from 0.1 m (cockpit) out to clouds tens of km away,
// so distant runway surfaces and terrain don't flicker against each other.
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
// Cap pixel ratio at 2: Retina at 3x costs a lot of fill rate for little visible gain.
const MAX_PIXEL_RATIO = 2;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
container.appendChild(renderer.domElement);

// Settings (menu, Esc) persist in browser storage; everything below starts from them.
const settings = loadSettings();
const saveNow = () => saveSettings(settings);

// The 60 km of real country must be in place before the world is built.
setRegion(await loadRegion(`${import.meta.env.BASE_URL}region/terrain.bin`, `${import.meta.env.BASE_URL}region/outer.bin`));
setRoads(await loadRoads(`${import.meta.env.BASE_URL}region/roads.bin`));
setOuterRoads(await loadRoads(`${import.meta.env.BASE_URL}region/roads-outer.bin`, 5));
setAirfields(await loadAirfields(`${import.meta.env.BASE_URL}region/airfields.json`));
await loadTowns(`${import.meta.env.BASE_URL}region/`);
const world = createScene(window.innerWidth / window.innerHeight, settings.timeOfDay);
const { scene, camera, heightfield, windsock, windsocks } = world;
const groundAt = (x: number, z: number) => heightfield.heightAt(x, z);
const overlay = new FpsOverlay(container);
const inspect = new InspectOverlay(container);
const keyboard = new Keyboard();
const freeCam = new FreeFlyCamera(camera, keyboard, renderer.domElement, groundAt);
freeCam.setView(0);
const measure = new MeasureTool(camera, groundAt);
scene.add(measure.object);

// Physics: ground, atmosphere and wind, stepped at the fixed 120 Hz rate.
const physics = new PhysicsWorld({ heightAt: groundAt, surfaceAt });
/** Set the wind model from the wind settings (a preset, or custom values). */
const applyWind = () => {
  const w = settings.wind;
  const p = WIND_PRESETS[w.preset];
  if (p) Object.assign(w, { fromDeg: p.fromDeg % 360, speedKt: p.speedKt, gustKt: p.gustKt, turbulence: p.turbulence });
  physics.wind.setSteady(w.fromDeg, w.speedKt);
  physics.wind.setGust(w.gustKt);
  physics.wind.turbulence = w.turbulence;
};
applyWind();
const WIND_STEP_KT = 1;
const GUST_STEP_KT = 1;
const GUST_MAX_KT = 20;
const WIND_STEP_DEG = 10;
const WIND_MAX_KT = 40;
const adjustWind = (dDeg: number, dKt: number) => {
  const w = settings.wind;
  w.fromDeg = (((Math.round(w.fromDeg + dDeg) % 360) + 360) % 360);
  w.speedKt = THREE.MathUtils.clamp(Math.round(w.speedKt + dKt), 0, WIND_MAX_KT);
};
const windsockAir = new THREE.Vector3();
const windsockTop = windsock.object.position.clone().add(new THREE.Vector3(0, WINDSOCK.mastHeight, 0));

// Input: keyboard, mouse stick and joysticks/pedals merged into one control state.
const bindings = new KeyBindings(localStorage);
const input = new InputManager(keyboard, new GamepadInput(), new MouseStick(), bindings);
const joystickPanel: JoystickPanel = new JoystickPanel(container, input, () => controlsScreen.toggle(), (id) => handlers[id]?.());
const controlsScreen: ControlsScreen = new ControlsScreen(container, bindings, input.gamepads, () => joystickPanel.toggle(), () => showKeys());
joystickPanel.trimLabel = () => trimText(trimDegrees(FLEET[fleetIndex].aircraft.data, input.controls.trim));
/** One panel at a time. */
const openControls = () => {
  if (joystickPanel.visible) joystickPanel.toggle();
  controlsScreen.toggle();
};
const openJoystick = () => {
  if (controlsScreen.visible) controlsScreen.toggle();
  joystickPanel.toggle();
};
const syncInputModes = () => {
  freeCam.arrowLook = !input.keyboardEnabled;
  freeCam.mouseLook = !input.mouse.enabled;
};

// Stage 3 test block: thrown from the camera with T; drivable with throttle/pedals/brakes.
const block = new TestBlock();
const blockMesh = new TestBlockMesh(block);
const THROW = { ahead: 4, speed: 10, lift: 3, spin: 1.5 };
const throwBlock = () => {
  const fwd = camera.getWorldDirection(new THREE.Vector3());
  const from = camera.position.clone().addScaledVector(fwd, THROW.ahead);
  from.y = Math.max(from.y, groundAt(from.x, from.z) + 1.5);
  const v = fwd.multiplyScalar(THROW.speed).add(new THREE.Vector3(0, THROW.lift, 0));
  const spin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(THROW.spin);
  const heading = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-fwd.x, -fwd.z));
  block.throw(from, v, spin, heading);
  physics.add(block);
  if (!blockMesh.object.parent) scene.add(blockMesh.object);
};

// The aircraft (Tab switches). Spawn points at both ends of 17/35 and 08/26 (keys 7, 8, 9, 0).
interface FleetMember { aircraft: PoweredAircraft; model: AircraftModel; panel?: Panel }
// Same order as AIRCRAFT_IDS.
const FLEET: FleetMember[] = [
  (() => {
    const ac = new FixedWingAircraft(AIRCRAFT.airbike103);
    return { aircraft: ac, model: new AirBikeModel(ac) };
  })(),
  (() => {
    const ac = new FixedWingAircraft(AIRCRAFT.decathlon8kcab);
    return { aircraft: ac, model: new DecathlonModel(ac) };
  })(),
  (() => {
    const ac = new Gyroplane(AIRCRAFT.bensenB8M);
    return { aircraft: ac, model: new GyroModel(ac) };
  })(),
  ...WW1_IDS.map((id): FleetMember => {
    const ac = new FixedWingAircraft(AIRCRAFT[id]);
    return { aircraft: ac, model: new Ww1Model(ac) };
  }),
  ...WW2_IDS.map((id): FleetMember => {
    const ac = new WarbirdAircraft(AIRCRAFT[id]);
    return { aircraft: ac, model: new WarbirdModel(ac) };
  }),
];
// Each aircraft's instrument panel rides in its model, in body axes.
for (const f of FLEET) {
  if (!f.aircraft.data.panel) continue;
  f.panel = new Panel(f.aircraft.data.panel, f.model.eye);
  f.model.object.add(f.panel.object);
}
const FLEET_IDS: readonly AircraftId[] = AIRCRAFT_IDS;
let fleetIndex = Math.max(0, FLEET_IDS.indexOf(settings.aircraft));
let aircraft = FLEET[fleetIndex].aircraft;
let aircraftModel = FLEET[fleetIndex].model;
scene.add(aircraftModel.object);
physics.add(aircraft);
type View = AircraftView | 'free';
/** View keys 1-5 (outside the free camera, whose own viewpoints use 1-6); V cycles. */
const VIEWS: View[] = ['cockpit', 'chase', 'tower', 'flyby', 'free'];
let view: View = 'chase';
const setView = (v: View) => {
  view = v;
  if (v !== 'free') aircraftCam.view = v;
  else {
    camera.fov = CAMERA.fov.chase;
    camera.updateProjectionMatrix();
  }
  aircraftCam.reset();
};
// Things to fly into, and the other traffic.
const traffic = new Traffic(groundAt, getAirfields());
scene.add(traffic.object);
const obstacles = new Obstacles([...world.footprints, ...world.houses, ...world.towers], treeSolids(world.trees), traffic.solids);
// Your own aircraft is crash-tested at life size, so its landing flare is unchanged.
const hulls = FLEET.map((f) => {
  // Only the gyro is drawn larger than life from outside.
  const enlarged = f.model instanceof GyroModel;
  if (enlarged) f.model.setExternal(false);
  const hull = sampleHull(f.model.object);
  if (enlarged) f.model.setExternal(true);
  return hull;
});
const detectors = hulls.map((h) => new CrashDetector(h, groundAt, obstacles));
let wreck: Wreck | null = null;
const engineSmoke = new EngineSmoke();
scene.add(engineSmoke.object);
const smokeFrom = new THREE.Vector3();
const smokeWind = new THREE.Vector3();
/** The other aircraft, when the crash was a collision. */
let otherWreck: Wreck | null = null;
let viewBeforeCrash: View | null = null;
const crashBanner = document.createElement('div');
Object.assign(crashBanner.style, {
  position: 'fixed', top: '22%', left: '50%', transform: 'translateX(-50%)', padding: '12px 28px',
  font: 'bold 30px/1.3 system-ui, sans-serif', color: '#fff', background: 'rgba(150, 20, 10, 0.82)',
  borderRadius: '8px', pointerEvents: 'none', zIndex: '21', display: 'none', textAlign: 'center',
});
container.appendChild(crashBanner);
/** Break the aircraft where it is: it leaves the physics, and the wreck takes its place. */
const crash = (reason: CrashReason) => {
  aircraftModel.setExternal(true);
  aircraftModel.update(1, 0);
  wreck = new Wreck(aircraftModel.object, aircraft.body.velocity, groundAt);
  scene.add(wreck.object);
  const other = reason === 'Collided with an aircraft' && obstacles.struck ? traffic.knockDown(obstacles.struck) : null;
  if (other) {
    otherWreck = new Wreck(other.object, other.velocity, groundAt);
    scene.add(otherWreck.object);
  }
  physics.remove(aircraft);
  aircraft.powerplant.stop();
  aircraft.powerplant.omega = 0;
  aircraft.body.velocity.set(0, 0, 0);
  aircraftModel.object.visible = false;
  viewBeforeCrash = view;
  if (view === 'cockpit') setView('chase');
  sound.crash();
  const key = bindings.of('restart').map(keyLabel)[0] ?? '-';
  crashBanner.innerHTML = `CRASH: ${reason}<div style="font-size:15px;font-weight:normal;margin-top:4px">Press ${key} to restart</div>`;
  crashBanner.style.display = 'block';
};
/** Put a whole aircraft back. */
const clearCrash = () => {
  detectors[fleetIndex].reset();
  if (!wreck) return;
  wreck.dispose();
  wreck = null;
  otherWreck?.dispose();
  otherWreck = null;
  traffic.repair();
  crashBanner.style.display = 'none';
  aircraftModel.object.visible = true;
  physics.add(aircraft);
  if (viewBeforeCrash) setView(viewBeforeCrash);
  viewBeforeCrash = null;
};
const hud = new Hud(container, aircraft);
const instruments = new Instruments();
const windAtAircraft = new THREE.Vector3();
const aircraftCam = new AircraftCamera(camera, renderer.domElement, groundAt);
const warbirdCockpit = new WarbirdCockpit(renderer.domElement);
/** Start positions: the apron, or lined up a few metres inside each threshold. */
const SPAWN_INSET_M = 8;
const half = RUNWAYS.length / 2 - SPAWN_INSET_M;
const crossHalf = RUNWAYS.cross.sizeX / 2 - SPAWN_INSET_M;
const SPAWNS: Array<{ name: StartPosition; x: number; z: number; heading: number }> = [
  { name: 'apron', x: APRON_SPAWN.x, z: APRON_SPAWN.z, heading: APRON_SPAWN.headingDeg },
  { name: 'runway 35', x: RUNWAYS.main.cx, z: half, heading: 0 },
  { name: 'grass 26', x: RUNWAYS.cross.cx + crossHalf, z: RUNWAYS.cross.cz, heading: 270 },
  { name: 'runway 17', x: RUNWAYS.main.cx, z: -half, heading: 180 },
  { name: 'grass 08', x: RUNWAYS.cross.cx - crossHalf, z: RUNWAYS.cross.cz, heading: 90 },
  { name: 'hangar', ...tyabbHangarStart() },
];
let spawnIndex = Math.max(0, START_POSITIONS.indexOf(settings.start));
/** The runway threshold L resets to: the last one used (runway 35 at first). */
let lastThreshold = spawnIndex >= 1 && spawnIndex <= 4 ? spawnIndex : 1;
const place = (x: number, z: number, heading: number) => {
  aircraft.resetOnGround(x, z, heading, groundAt(x, z));
  input.keyboardControls.state.throttle = 0;
  input.newFlight();
  aircraftCam.reset();
  instruments.reset();
};
/** Start at one of the Tyabb positions. */
const spawn = (i: number) => {
  clearCrash();
  traffic.restart();
  spawnIndex = i;
  const s = SPAWNS[i];
  settings.start = s.name;
  settings.field = 'Tyabb';
  if (i >= 1 && i <= 4) lastThreshold = i;
  place(s.x, s.z, s.heading);
};
/** Start at the airfield and position chosen in the menu. */
const spawnHere = () => {
  const away = settings.field === 'Tyabb' ? null : fieldStart(getAirfields(), settings.field);
  if (!away) return spawn(Math.max(0, START_POSITIONS.indexOf(settings.start)));
  clearCrash();
  traffic.restart();
  place(away.x, away.z, away.heading);
};
spawnHere();
const sound = new SoundSystem();
sound.setAircraft(aircraft.data.sound);
sound.setVolume(settings.sound.volume, settings.sound.muted);
/** Swap to another aircraft at the same spawn point. */
const selectAircraft = (i: number) => {
  clearCrash();
  physics.remove(aircraft);
  scene.remove(aircraftModel.object);
  fleetIndex = i;
  settings.aircraft = FLEET_IDS[i];
  ({ aircraft, model: aircraftModel } = FLEET[i]);
  physics.add(aircraft);
  scene.add(aircraftModel.object);
  hud.setAircraft(aircraft);
  sound.setAircraft(aircraft.data.sound);
  spawnHere();
  if (view === 'flyby' || view === 'tower') aircraftCam.reset();
};
/**
 * Toe brakes. With separate left and right brake inputs (pedals), use them as they are.
 * With a single brake control (B key or joystick trigger), share it out with the rudder:
 * right rudder brakes the right wheel more, left the left, as most simulators do, so a
 * taildragger can still be steered by differential braking without pedals.
 */
function toeBrakes(c: ControlState): [number, number] {
  if (Math.abs(c.brakeLeft - c.brakeRight) > 1e-3) return [c.brakeLeft, c.brakeRight];
  const b = c.brakeLeft;
  return [b * Math.min(1, 1 - c.yaw), b * Math.min(1, 1 + c.yaw)];
}
/** Controls and HUD units from the settings. */
const applyControls = () => {
  input.keyboardEnabled = settings.controls.keyboardFlight;
  input.mouse.enabled = settings.controls.mouseStick;
  input.setAutoRudder(settings.controls.autoRudder);
  syncInputModes();
};
applyControls();
hud.units = settings.units;

// Graphics quality: a fixed level, or auto (steps down by itself below 60 fps).
const autoQuality = new AutoQuality();
let qualityLevel = 0;
const applyQuality = (level: number) => {
  qualityLevel = level;
  const q = QUALITY_LEVELS[level];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) * q.renderScale);
  world.setShadowMapSize(q.shadowMapSize);
};
const applyGraphics = () => {
  autoQuality.level = levelFor(settings.graphics);
  autoQuality.hold();
  applyQuality(autoQuality.level);
};
applyGraphics();

// Pause banner (P, or the menu's Pause button).
const pauseBanner = document.createElement('div');
Object.assign(pauseBanner.style, {
  position: 'fixed', top: '38%', left: '50%', transform: 'translateX(-50%)', padding: '10px 24px',
  font: 'bold 28px/1.2 system-ui, sans-serif', color: '#fff', background: 'rgba(0, 0, 0, 0.5)',
  borderRadius: '8px', pointerEvents: 'none', zIndex: '20', display: 'none', textAlign: 'center',
});
pauseBanner.innerHTML = 'PAUSED<div style="font-size:14px;font-weight:normal;margin-top:4px">P to resume · Esc menu</div>';
container.appendChild(pauseBanner);

/** Reset to the apron (G), or to the last runway threshold used (L). */
// Away from Tyabb both resets go back to that field's own start.
const resetToApron = () => {
  if (settings.field === 'Tyabb') spawn(0);
  else spawnHere();
  autoQuality.hold();
  saveNow();
};
const resetToThreshold = () => {
  if (settings.field === 'Tyabb') spawn(lastThreshold);
  else spawnHere();
  autoQuality.hold();
  saveNow();
};

// The settings menu (Esc). It pauses the flight while open; keys go to it, not the sim.
const menu = new Menu(
  container,
  settings,
  (what: MenuChange) => {
    if (what === 'aircraft') selectAircraft(Math.max(0, FLEET_IDS.indexOf(settings.aircraft)));
    else if (what === 'start') spawnHere();
    else if (what === 'wind') applyWind();
    else if (what === 'time') world.setTimeOfDay(settings.timeOfDay);
    else if (what === 'units') hud.units = settings.units;
    else if (what === 'sound') sound.setVolume(settings.sound.volume, settings.sound.muted);
    else if (what === 'controls') applyControls();
    else if (what === 'graphics') applyGraphics();
    saveNow();
  },
  {
    openControlMapping: () => {
      if (!controlsScreen.visible) openControls();
    },
    key: (id) => bindings.text(id),
    resetToApron,
    resetToThreshold,
    togglePause: () => loop.togglePause(),
    qualityName: () => QUALITY_LEVELS[qualityLevel].name,
    resetDefaults: () => {
      Object.assign(settings, structuredClone(DEFAULT_SETTINGS));
      applyWind();
      world.setTimeOfDay(settings.timeOfDay);
      hud.units = settings.units;
      sound.setVolume(settings.sound.volume, settings.sound.muted);
      applyControls();
      applyGraphics();
      selectAircraft(Math.max(0, FLEET_IDS.indexOf(settings.aircraft)));
      spawnHere();
      saveNow();
    },
  },
);
keyboard.blocked = () => menu.isOpen;
keyboard.onPress('Escape', () => {
  menu.toggle();
  autoQuality.hold();
});
// Browsers only allow sound after a user gesture: start it on the first key press or click.
for (const ev of ['keydown', 'pointerdown'] as const) window.addEventListener(ev, () => sound.unlock());
const toAircraft = new THREE.Vector3();
let lastDistance = 0;

let stepsThisFrame = 0;
/** CPU time this frame, ms: physics steps, the rest of the frame, and the render call. */
const cpu = { physicsMs: 0, frameMs: 0, renderMs: 0 };
let lastFrameMs = performance.now();
const loop = new GameLoop({
  step: (dt) => {
    if (menu.isOpen) return; // the flight waits while the menu is open
    const c = input.controls;
    if (view === 'free') {
      // In the free camera the controls drive the Stage 3 test block.
      Object.assign(block.controls, { throttle: c.throttle, pedals: c.yaw, brakeLeft: c.brakeLeft, brakeRight: c.brakeRight });
    } else {
      aircraft.autoRudderEnabled = input.aids.autoRudder;
      const [brakeLeft, brakeRight] = toeBrakes(c);
      Object.assign(aircraft.pilot, {
        elevator: c.pitch,
        aileron: c.roll,
        rudder: c.yaw,
        throttle: c.throttle,
        brakeLeft,
        brakeRight,
        propLever: c.propLever,
        prerotator: c.prerotator,
        trim: c.trim,
      });
      Object.assign(block.controls, { throttle: 0, pedals: 0, brakeLeft: 0, brakeRight: 0 });
    }
    const t0 = performance.now();
    physics.step(dt);
    if (!loop.paused) traffic.update(dt, aircraft.body.position, physics.wind.reported);
    if (!wreck) {
      const reason = detectors[fleetIndex].update(aircraft, dt);
      if (reason) crash(reason);
    }
    cpu.physicsMs += performance.now() - t0;
    stepsThisFrame++;
  },
  render: (alpha) => {
    // Camera, input and overlays run in real time, independent of physics pause.
    const now = performance.now();
    const frameStart = now;
    const dt = Math.min((now - lastFrameMs) / 1000, 0.1);
    lastFrameMs = now;
    // The free camera has WASD and R/F for itself.
    input.keyboardControls.ignore = view === 'free' ? FREE_CAM_KEYS : NO_KEYS;
    input.update(dt);
    joystickPanel.update();
    // Joystick buttons that work an action (brakes and prerotator are read as controls).
    if (!menu.isOpen && !controlsScreen.visible) {
      for (const id of JOY_ACTIONS) if (input.gamepads.pressed(id)) handlers[id]?.();
    }
    otherWreck?.update(loop.paused || menu.isOpen ? 0 : dt, physics.windAt(otherWreck.object.position, windAtAircraft));
    if (wreck) wreck.update(loop.paused || menu.isOpen ? 0 : dt, physics.windAt(wreck.object.position, windAtAircraft));
    else {
      aircraftModel.setExternal(view !== 'cockpit');
      aircraftModel.update(alpha, loop.paused ? 0 : dt);
    }
    // Smoke from the exhausts of a failed engine, either side of the nose in turn.
    const failed = aircraftModel instanceof WarbirdModel && aircraftModel.warbird.engineFailed && !wreck;
    if (failed) aircraftModel.object.localToWorld(smokeFrom.set(Math.random() < 0.5 ? -0.4 : 0.4, aircraftModel.eye.y - 0.4, aircraftModel.eye.z - 1.8));
    engineSmoke.update(loop.paused || menu.isOpen ? 0 : dt, failed ? smokeFrom : null, aircraft.body.velocity, physics.windAt(aircraft.body.position, smokeWind));
    if (view === 'free') {
      aircraftCam.setAim(0.5);
      freeCam.update(dt);
    } else {
      aircraftCam.hat = input.gamepads.hat();
      aircraftCam.update(aircraftModel, dt);
    }
    // The Second World War fighters' own panel, frame and sight, while looking ahead from the seat.
    if (aircraftModel instanceof WarbirdModel) {
      aircraftModel.frontView = view === 'cockpit' && !wreck && !menu.isOpen && aircraftCam.lookingAhead;
      if (aircraftModel.frontView) warbirdCockpit.update(aircraftModel.warbird, camera, aircraftModel.object);
      else warbirdCockpit.hide();
    } else warbirdCockpit.hide();
    // One set of instrument readings feeds both the panel gauges and the HUD.
    const readings = instruments.update(aircraft, physics.windAt(aircraft.body.position, windAtAircraft), loop.paused ? 0 : dt);
    FLEET[fleetIndex].panel?.update(readings, dt, view === 'cockpit');
    hud.visible = view !== 'free';
    inspect.setCrosshair(view === 'free');
    hud.update(readings);
    // Sound: in the cockpit at full strength; outside, fading with distance and Doppler-shifted.
    toAircraft.subVectors(aircraftModel.object.position, camera.position);
    const distance = toAircraft.length();
    const closing = dt > 0 ? (lastDistance - distance) / dt : 0;
    lastDistance = distance;
    const outside = outsideHearing(distance, view === 'flyby' || view === 'tower' ? closing : 0);
    sound.setPaused(loop.paused || menu.isOpen);
    pauseBanner.style.display = loop.paused && !menu.isOpen ? 'block' : 'none';
    // Auto quality judges real flying frames only (not paused, not in the menu).
    if (settings.graphics === 'auto' && !loop.paused && !menu.isOpen && autoQuality.frame(dt * 1000)) {
      applyQuality(autoQuality.level);
      console.info(`Graphics: frame rate below 60 fps, quality now "${QUALITY_LEVELS[autoQuality.level].name}"`);
    }
    sound.update(aircraft, wreck ? { inCockpit: false, gain: 0, doppler: 1 } : view === 'cockpit' ? { inCockpit: true, gain: 1, doppler: 1 } : { inCockpit: false, ...outside });
    // The windsock feels the same wind as everything else, at its mast-top height.
    physics.windAt(windsockTop, windsockAir);
    for (const w of windsocks) w.update(windsockAir, now / 1000);
    if (blockMesh.object.parent) blockMesh.update(alpha);

    const drawStart = performance.now();
    world.labels.update(camera.position);
    world.towns.update(camera.position);
    world.clouds.update(camera.position);
    renderer.render(scene, camera);
    cpu.renderMs = performance.now() - drawStart;
    cpu.frameMs = drawStart - frameStart;
    overlay.frame(stepsThisFrame, loop.paused, cpu, `${settings.graphics}: ${QUALITY_LEVELS[qualityLevel].name}`);
    stepsThisFrame = 0;
    cpu.physicsMs = 0;
    inspect.update({
      ...camera.position,
      headingDeg: freeCam.headingDeg,
      speedMps: freeCam.currentSpeed,
      windFromDeg: physics.wind.reported.fromDeg,
      windKt: physics.wind.reported.speedKt,
      extra: statusLines(),
      measure: measure.points,
      measureDistance: measure.distance,
    });
  },
});

function statusLines(): string[] {
  const w = physics.wind;
  const gust = w.gustAmplitude > 0 ? `, gusts +${mpsToKt(w.gustAmplitude).toFixed(0)} kt` : ', no gusts';
  const now = mpsToKt(windsockAir.length()).toFixed(0);
  const lines = [`wind preset: ${WIND_PRESETS[settings.wind.preset]?.name ?? 'custom'}${gust}, turbulence ${w.turbulence}, sock ${now} kt`];
  const c = input.controls;
  const s = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(2);
  const src = [...new Set(Object.values(input.source))].join('/');
  const modes = `${input.keyboardEnabled ? 'KBD ' : ''}${input.mouse.enabled ? 'MOUSE ' : ''}`;
  lines.push(
    `controls ${modes}pitch ${s(c.pitch)} roll ${s(c.roll)} yaw ${s(c.yaw)} thr ${(c.throttle * 100).toFixed(0)}% brk ${c.brakeLeft.toFixed(1)}/${c.brakeRight.toFixed(1)} [${src}]`,
  );
  const ac = aircraft.state;
  lines.push(
    `${aircraft.data.name} (${settings.field === 'Tyabb' ? SPAWNS[spawnIndex].name : settings.field}) view ${view}: ${mpsToKt(ac.ias).toFixed(0)} kt, ${aircraft.powerplant.out.engineRpm.toFixed(0)} rpm, fuel ${aircraft.fuelL.toFixed(1)} L`,
  );
  if (blockMesh.object.parent) {
    const wheels = block.gear.states.slice(0, 3);
    const down = wheels.filter((st) => st.inContact).length;
    const surf = wheels.find((st) => st.surface)?.surface ?? 'air';
    lines.push(
      `test block ${mpsToKt(block.body.velocity.length()).toFixed(1)} kt, ${down}/3 wheels down on ${surf}${block.isSettled() ? ', at rest' : ''}${block.isOnItsGear() ? ', on its gear' : ''}`,
    );
  }
  return lines;
}

const FREE_CAM_KEYS: ReadonlySet<string> = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF']);
const NO_KEYS: ReadonlySet<string> = new Set();
/** A wind key changed something: now custom wind, applied and saved. */
const windChanged = () => {
  settings.wind.preset = -1;
  applyWind();
  saveNow();
};
const customWind = (dDeg: number, dKt: number) => () => {
  adjustWind(dDeg, dKt);
  windChanged();
};
// Gusts (strongest gust above the mean wind) and turbulence level, next to the wind keys.
const adjustGust = (dKt: number) => () => {
  settings.wind.gustKt = THREE.MathUtils.clamp(Math.round(settings.wind.gustKt + dKt), 0, GUST_MAX_KT);
  windChanged();
};
const toggleControl = (key: 'autoRudder' | 'keyboardFlight' | 'mouseStick') => () => {
  settings.controls[key] = !settings.controls[key];
  applyControls();
  saveNow();
};
/** What each bound key (or joystick button) does. The held flight controls are read by KeyboardControls. */
const handlers: Partial<Record<ActionId, () => void>> = {
  physicsPause: () => loop.togglePause(),
  nextAircraft: () => {
    selectAircraft((fleetIndex + 1) % FLEET.length);
    saveNow();
  },
  autoRudder: toggleControl('autoRudder'),
  flapsDown: () => (aircraft instanceof WarbirdAircraft && view !== 'free' && !wreck ? aircraft.stepFlaps(1) : undefined),
  flapsUp: () => (aircraft instanceof WarbirdAircraft && view !== 'free' && !wreck ? aircraft.stepFlaps(-1) : undefined),
  boostCutOut: () => (aircraft instanceof WarbirdAircraft && view !== 'free' && !wreck ? aircraft.toggleBoost() : undefined),
  mixtureCutOff: () => (aircraft instanceof WarbirdAircraft && view !== 'free' && !wreck ? aircraft.toggleMixture() : undefined),
  lookDown: () => (aircraftCam.glanceDown = !aircraftCam.glanceDown),
  gearToggle: () => (aircraft instanceof WarbirdAircraft && view !== 'free' && !wreck ? aircraft.toggleGear() : undefined),
  keyboardFlight: toggleControl('keyboardFlight'),
  mouseStick: toggleControl('mouseStick'),
  cockpit: () => setView(view === 'cockpit' ? 'chase' : 'cockpit'),
  outside: () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]),
  instruments: () => (hud.enabled = !hud.enabled),
  engineStart: () => wreck ? undefined : (aircraft.powerplant.running ? aircraft.powerplant.stop() : aircraft.powerplant.start()),
  restart: spawnHere,
  resetApron: resetToApron,
  resetThreshold: resetToThreshold,
  measure: () => measure.mark(),
  labels: () => world.labels.toggle(),
  help: () => inspect.toggleHelp(),
  axisMarker: () => (world.axisMarker.visible = !world.axisMarker.visible),
  testBlock: throwBlock,
  controls: openControls,
  joystickPanel: openJoystick,
  windPreset: () => {
    settings.wind.preset = (Math.max(-1, settings.wind.preset) + 1) % WIND_PRESETS.length;
    applyWind();
    saveNow();
  },
  windSlower: customWind(0, -WIND_STEP_KT),
  windFaster: customWind(0, WIND_STEP_KT),
  windBack: customWind(-WIND_STEP_DEG, 0),
  windVeer: customWind(WIND_STEP_DEG, 0),
  gustDown: adjustGust(-GUST_STEP_KT),
  gustUp: adjustGust(GUST_STEP_KT),
  turbulence: () => {
    settings.wind.turbulence = physics.wind.nextTurbulence();
    windChanged();
  },
};
keyboard.onCombo((combo, code) => {
  const id = bindings.user(combo) ?? bindings.user(code);
  if (id) handlers[id]?.();
});
// Digits pick the aircraft views, except in the free camera, where they keep its viewpoints.
for (let k = 0; k < 6; k++) {
  keyboard.onPress(`Digit${k + 1}`, () => {
    if (view === 'free') freeCam.setView(k);
    else if (k < VIEWS.length) setView(VIEWS[k]);
  });
}
// 7 8 9 0: the four thresholds (runway 35, grass 26, runway 17, grass 08); the apron is in the menu.
['Digit7', 'Digit8', 'Digit9', 'Digit0'].forEach((code, i) =>
  keyboard.onPress(code, () => {
    spawn(i + 1);
    saveNow();
  }),
);
/** The key list on screen, and the pause banner, follow the keys as bound. */
function showKeys(): void {
  const k = (id: ActionId) => bindings.of(id).map(keyLabel)[0] ?? '-';
  const pair = (a: ActionId, b: ActionId) => `${k(a)}/${k(b)}`;
  inspect.setHelp(
    `FLY: arrows stick · ${pair('trimUp', 'trimDown')} trim nose up/down · ${pair('yawLeft', 'yawRight')} rudder · ${pair('throttleUp', 'throttleDown')} throttle · ${pair('rpmUp', 'rpmDown')} prop rpm · ${k('brakes')} brakes · ${k('prerotator')} prerotator (gyro) · ${k('engineStart')} engine · ${k('autoRudder')} auto-rudder\n` +
      `WW2 FIGHTERS: ${k('flapsDown')} / ${k('flapsUp')} flaps down/up · ${k('gearToggle')} undercarriage · ${k('boostCutOut')} +12 lb boost (RAF) · ${k('mixtureCutOff')} mixture cut-off (RAF, Bf 109) · ${k('lookDown')} look down at controls\n` +
      `VIEW: ${k('cockpit')} cockpit/outside · ${k('outside')} next · 1-5 views · ${k('instruments')} HUD · ${k('labels')} place names · hat/drag looks\n` +
      `GAME: ${k('nextAircraft')} aircraft · 7 8 9 0 spawn rwy35/grass26/rwy17/grass08 · ${k('restart')} restart · ${k('resetApron')} apron · ${k('resetThreshold')} threshold · ${k('physicsPause')} pause · Esc MENU\n` +
      `FREE CAM: drag look · WASD move · R/F up/down · Shift fast · wheel speed · 1-6 viewpoints · ${k('measure')} measure · ${k('testBlock')} test block\n` +
      `WIND: ${k('windPreset')} preset · ${pair('windSlower', 'windFaster')} speed · ${pair('windBack', 'windVeer')} direction · ${pair('gustDown', 'gustUp')} gusts · ${k('turbulence')} turbulence\n` +
      `OTHER: ${k('controls')} controls · ${k('joystickPanel')} joystick · ${k('keyboardFlight')} keyboard flight · ${k('mouseStick')} mouse stick · ${k('axisMarker')} axes · ${k('help')} help\n` +
      'Map data (c) OpenStreetMap contributors · Terrain (c) Geoscience Australia, CC BY 4.0',
  );
  pauseBanner.innerHTML = `PAUSED<div style="font-size:14px;font-weight:normal;margin-top:4px">${k('physicsPause')} to resume · Esc menu</div>`;
}
showKeys();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
// Keep keys like arrows and PageUp from scrolling the page while flying.
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', 'Space', 'Tab', 'Slash', 'Quote'].includes(e.code)) e.preventDefault();
});

// Handy for inspection from the browser console.
Object.assign(window, {
  sim: {
    traffic, crash, detectors, scene, camera, heightfield, freeCam, measure, renderer, physics, block, input, throwBlock, spawn, setView, selectAircraft,
    settings, menu, sound,
    get aircraft() {
      return aircraft;
    },
  },
});

console.info('Aircraft data loaded:', Object.values(AIRCRAFT).map((a) => a.name).join(', '));
loop.start();
