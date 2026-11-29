// Road bike: the other ride. Player (player.js) keeps one rider and switches
// between the longboard and this with Player.setRide; this file holds the
// bike's physics step, its model and the rider's pose on it.
//
// Physics, as a point mass on a single track:
// - Steering is by lean. The rider asks for a turn, the bike has to roll over
//   to match it (a balanced turn: tan(lean) = v²k / g) and the line follows
//   the lean, so turn-in is lazy at speed. At walking pace the bars steer
//   directly.
// - Tyres: one friction circle shared by cornering and braking. Ask for more
//   than the road gives (braking hard while leaned over, or carving through
//   grit or meltwater) and the bike runs wide while the tyres scrabble; hold
//   it there too long and they slide out from under you (a lowside). Braking
//   bolt upright just skids the back wheel.
// - Freewheeling: no foot to push, no slides. Pedalling (push / up when slow)
//   gives a strong rider's power until the gears spin out; tuck lowers the
//   drag, brakes are front and rear rim brakes.
//
// Inputs, mapped like the board's so every control scheme still works:
//   steer -1..1, tuck 0..1 (RT / drag forward / up when fast),
//   push or up when slow: pedal, down + downAmount (LT / S) or air (drag back
//   on touch): brakes. slide does nothing on a bike.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { trackLoad } from './ground.js';
import { twoBoneIK } from './ik.js';
import { JOINT_NAMES, THIGH, SHIN, UPPER_ARM, FOREARM } from './riderpose.js';
import { HALF_WIDTH, GRAVEL_EDGE, RAIL_OFFSET } from './road.js';
import { clamp, lerp } from './noise.js';

const G = 9.81;
export const BIKE_MASS = 85; // rider 77 + bike 8, kg
const RHO = 1.2;
const CDA_HOODS = 0.36; // hands on the hoods, back fairly flat
const CDA_TUCK = 0.22; // in the drops, chin on the stem
const CRR = 0.0045; // 25 mm road tyres
export const BIKE_MU = 1.0; // rubber on dry asphalt
const CARVE_LIMIT = 0.82; // full lock asks for this share of the grip
const LEAN_RATE = 4.2; // rad/s natural frequency of rolling the bike over
const WHEELBASE = 0.99;
const MAX_CURVATURE = 1 / 3; // bars on full lock at walking pace
const BRAKE_MAX = 7; // m/s², both brakes hard on (more and you go over the bars)
const PEDAL_POWER = 380; // W, a strong rider's sprint
const PEDAL_FORCE = 260; // N, at a standstill
const PEDAL_SPIN = 14; // m/s: gears start to spin out (~50 km/h) ...
const PEDAL_TOP = 17.5; // ... and give nothing past this (~63 km/h)
const UP_PEDALS = 12; // m/s: below this `up` pedals, above it tucks
const GRACE = 0.35; // s the tyres can be over the limit before they go
export const TYRE_R = 0.336;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// One physics step for a player riding the bike. Shares the Player's state
// (s, d, pos, vel, yaw, lean...) so the rest of the game can't tell.
export function bikeStep(p, dt, input) {
  const road = p.road;
  const f = road.sample(p.s, p.frame);
  const mods = p.mods;
  const g = G * mods.gravity;
  let v = p.vel.length();

  p.steer += clamp((input.steer || 0) - p.steer, -dt * 5, dt * 5);
  // Brakes: LT / S, or dragging back on touch (the board's air brake).
  const brakeIn = Math.max(input.down ? input.downAmount ?? 1 : 0, input.air || 0);
  p.brake += clamp(brakeIn - p.brake, -dt * 6, dt * 5);
  // Tuck: RT / drag forward, or `up` once too fast to pedal. Braking sits up.
  const wantTuck = p.brake > 0.3 ? 0 : Math.max(input.tuck || 0, input.up && v > UP_PEDALS ? 1 : 0);
  p.tuck += clamp(wantTuck - p.tuck, -dt * 2.5, dt * 2);
  const pedal = (input.push || (input.up && v < UP_PEDALS)) && p.brake < 0.05 && wantTuck < 0.6;
  p.push += clamp((pedal ? 1 : 0) - p.push, -dt * 3, dt * 4);
  p.airbrake = 0;

  // Along the road: gravity, drag (through the air, which wind moves),
  // rolling, pedalling and brakes.
  const cosGrade = 1 / Math.sqrt(1 + f.grade * f.grade);
  const gAlong = g * f.grade * cosGrade;
  const ux = v > 0.05 ? p.vel.x / v : Math.sin(p.yaw);
  const uz = v > 0.05 ? p.vel.y / v : -Math.cos(p.yaw);
  const cda = lerp(CDA_HOODS, CDA_TUCK, p.tuck);
  const dragK = (0.5 * RHO * cda) / BIKE_MASS;
  const cross = mods.cross || 0;
  const airX = p.vel.x - f.dirX * mods.wind - f.rightX * cross;
  const airZ = p.vel.y - f.dirZ * mods.wind - f.rightZ * cross;
  const air = Math.hypot(airX, airZ);
  const aWind = dragK * air * cross;
  const onGravel = Math.abs(p.d) > HALF_WIDTH;
  p.dirt = road.dirtAt(p.s, p.d);
  const crr = CRR * mods.rolling + (onGravel ? 0.15 : 0) + p.dirt * 0.03 + (p.water || 0) * 1.5;
  const spin = clamp((PEDAL_TOP - v) / (PEDAL_TOP - PEDAL_SPIN), 0, 1);
  const pedalAcc = p.push * (Math.min(PEDAL_FORCE, PEDAL_POWER / Math.max(v, 1)) / BIKE_MASS) * spin;
  // Gravity and drag in the road's frame, then everything along the bike.
  let ax = f.dirX * gAlong - dragK * air * airX;
  let az = f.dirZ * gAlong - dragK * air * airZ;
  let along = ax * ux + az * uz - crr * g * cosGrade + pedalAcc + mods.boost * p.tuck;

  // Lean to turn: the rider asks for a carve, the bike rolls over to hold it.
  const v2 = Math.max(v * v, 0.25);
  const gripScale = (onGravel ? 0.7 : 1) * lerp(1, p.diff.dirtGrip, p.dirt) * (1 - 0.4 * (p.slick || 0)) * (p.water ? 0.8 : 1);
  const grip = BIKE_MU * g * gripScale;
  const kWant = p.steer * Math.min(MAX_CURVATURE, (CARVE_LIMIT * BIKE_MU * G) / v2);
  const leanTarget = Math.atan((v2 * kWant) / G);
  const w = LEAN_RATE;
  p.leanRate += (w * w * (leanTarget - p.lean) - 2 * w * p.leanRate) * dt;
  p.lean = clamp(p.lean + p.leanRate * dt, -1.0, 1.0);
  // Fast, the line follows the lean; at walking pace the bars steer directly.
  const balanced = (G * Math.tan(p.lean)) / v2;
  const direct = clamp((v - 1.5) / 3, 0, 1);
  let k = lerp(kWant, balanced, direct) + aWind / v2;
  k = clamp(k, -MAX_CURVATURE, MAX_CURVATURE);

  // Brakes, then the friction circle.
  let brakeAcc = BRAKE_MAX * p.brake * Math.min(1, v / 0.5);
  let aLat = v * v * k;
  const demand = Math.hypot(aLat, brakeAcc);
  p.sliding = false;
  if (demand > grip && v > 2) {
    const leaned = Math.abs(p.lean) > 0.25;
    if (!leaned) {
      // Upright: the back wheel locks and skids; it just stops less hard.
      brakeAcc = Math.sqrt(Math.max(0, grip * grip - aLat * aLat));
      p.overGrip = Math.max(0, (p.overGrip || 0) - dt);
    } else {
      // Leaned over: the bike runs wide with the tyres scrabbling.
      const sc = grip / demand;
      aLat *= sc;
      brakeAcc *= sc;
      k = aLat / v2;
      p.overGrip = (p.overGrip || 0) + dt;
      p.shake = Math.max(p.shake, 0.25);
      if (p.overGrip > GRACE) {
        p.crash(p.brake > 0.2 ? 'Lowside: braked too hard while leaned over' : 'Lowside: the tyres slid out');
        return;
      }
    }
    p.sliding = true;
  } else {
    p.overGrip = Math.max(0, (p.overGrip || 0) - dt * 2);
  }
  along -= brakeAcc;
  // Don't let resistance or brakes roll the bike backwards.
  if (pedalAcc === 0 && v + along * dt < 0) along = -v / dt;
  p.tyreLoad = demand / grip; // 0..1+, for the HUD warning

  // Integrate: speed along the heading, the heading bends with the line.
  v = Math.max(0, v + along * dt);
  p.curvature = k;
  p.yawRate = k * v;
  const travel = Math.atan2(ux, -uz) + p.yawRate * dt;
  p.yaw = wrap(travel);
  p.vel.set(Math.sin(p.yaw) * v, -Math.cos(p.yaw) * v);
  p.slip = 0;
  p.slipRate = 0;
  p.accLocal.set(v * v * k, along);
  p.aLat = v * v * k;

  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.y * dt;
  const prevS = p.s;
  const pr = road.project(p.pos.x, p.pos.z, p.s, p.proj);
  p.s = pr.s;
  p.d = pr.d;
  p.distance += Math.max(0, p.s - prevS);
  p.pos.y = pr.y;
  p.surface = onGravel ? 'gravel' : 'asphalt';
  p.checkEdges(pr);
  if (p.crashed) return;
  p.bike.roll(v * dt);
  // The cranks turn with the pedalling, and stop level to freewheel.
  const cad = p.push > 0.05 ? Math.max(3, v * 0.95) * p.push : 0;
  if (cad > 0) p.crankAngle += cad * dt;
  else {
    const level = Math.round(p.crankAngle / Math.PI) * Math.PI;
    p.crankAngle += clamp(level - p.crankAngle, -dt * 3, dt * 3);
  }
}

// ---------------------------------------------------------------- the model

const BIKE_URL = new URL('./assets/models/bike.glb', import.meta.url).href;

function bikeMaterial(name) {
  switch (name) {
    case 'paint':
      return new THREE.MeshPhysicalMaterial({ color: '#1d3f8f', metalness: 0.4, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
    case 'accent':
      return new THREE.MeshPhysicalMaterial({ color: '#f2f2ee', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 });
    case 'carbon':
      return new THREE.MeshPhysicalMaterial({ color: '#141518', roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    case 'tyre':
      return new THREE.MeshStandardMaterial({ color: '#1b1b1c', roughness: 0.85 });
    case 'metal':
      return new THREE.MeshStandardMaterial({ color: '#b9bcc1', metalness: 1, roughness: 0.32 });
    case 'tape':
      return new THREE.MeshStandardMaterial({ color: '#16161a', roughness: 0.9 });
    case 'saddle':
      return new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.6 });
    case 'rubber':
      return new THREE.MeshStandardMaterial({ color: '#222226', roughness: 0.8 });
    default:
      return null;
  }
}

// tools/blender/bike.py builds bike.glb; see its docstring for the nodes.
let bikeScene = null;
function loadBike() {
  bikeScene ||= new GLTFLoader().loadAsync(BIKE_URL).then((gltf) => {
    const mats = new Map();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.material?.name;
      if (!mats.has(n)) mats.set(n, bikeMaterial(n) ?? o.material);
      o.material = mats.get(n);
      o.castShadow = true;
    });
    return gltf.scene;
  });
  return bikeScene;
}

// Where the bike's parts sit (metres, three.js space: -Z forward, +X right),
// for the stand-in nodes used until bike.glb has loaded (and by tools/sim.mjs).
const HEAD_TILT = (17 * Math.PI) / 180; // steering axis from vertical (73° head angle)
const STAND_IN = {
  wheelF: [0, TYRE_R, -0.495],
  wheelR: [0, TYRE_R, 0.495],
  crank: [0, 0.266, 0.085],
  saddle: [0, 0.975, 0.3],
  steer: [0, 0.66, -0.37],
  hoodL: [-0.2, 0.88, -0.5],
  hoodR: [0.2, 0.88, -0.5],
  dropL: [-0.19, 0.75, -0.45],
  dropR: [0.19, 0.75, -0.45],
};
export const CRANK = 0.1725;

export class BikeModel {
  constructor() {
    this.root = new THREE.Group();
    this.n = {};
    // Stand-in nodes, so the physics and pose work before (or without) the model.
    const at = (name) => {
      const o = new THREE.Object3D();
      o.name = name;
      this.root.add(o);
      o.position.fromArray(STAND_IN[name] || [0, 0, 0]);
      this.n[name] = o;
      return o;
    };
    for (const k of ['wheelF', 'wheelR', 'crank', 'saddle', 'steer', 'hoodL', 'hoodR', 'dropL', 'dropR']) at(k);
    this.n.steer.rotation.x = HEAD_TILT;
    this.root.updateMatrixWorld(true);
    for (const k of ['wheelF', 'hoodL', 'hoodR', 'dropL', 'dropR']) this.n.steer.attach(this.n[k]);
    for (const [k, x, z] of [['pedalL', -0.11, CRANK], ['pedalR', 0.11, -CRANK]]) {
      const o = new THREE.Object3D();
      o.position.set(x, 0, z);
      this.n.crank.add(o);
      this.n[k] = o;
    }
    this.ready = loadBike().then((scene) => this.use(scene), () => {});
  }

  use(model) {
    const scene = model.clone(true);
    const found = {};
    scene.traverse((o) => {
      if (this.n[o.name] && !found[o.name]) found[o.name] = o;
    });
    if (!found.steer || !found.wheelF) return;
    this.root.clear();
    this.root.add(scene);
    Object.assign(this.n, found);
    this.root.updateMatrixWorld(true);
  }

  // Front and rear tyre contact points in world space (for skid marks).
  contacts(out) {
    for (let i = 0; i < 2; i++) {
      this.n[i ? 'wheelR' : 'wheelF'].getWorldPosition(out[i]);
      out[i].y -= TYRE_R;
      out[i + 2].copy(out[i]);
    }
  }

  roll(dist) {
    this.n.wheelF.rotation.x -= dist / TYRE_R;
    this.n.wheelR.rotation.x -= dist / TYRE_R;
  }

  // Bars steer, cranks turn, pedals stay level.
  set(steer, crankAngle) {
    this.n.steer.rotation.y = -steer;
    this.n.crank.rotation.x = -crankAngle;
    this.n.pedalL.rotation.x = crankAngle;
    this.n.pedalR.rotation.x = crankAngle;
  }
}
trackLoad(loadBike());

// ---------------------------------------------------------------- the pose

const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _t = new THREE.Vector3();
const _pole = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const pts = {};
for (const k of ['saddle', 'hoodL', 'hoodR', 'dropL', 'dropR', 'pedalL', 'pedalR']) pts[k] = new THREE.Vector3();

// The rider on the bike, in the same rig space and joint names as RiderPose
// (+X the way the chest faces, here forward; F = left side, -Z), so the
// skinned rider, the bibs and the ragdoll all work unchanged.
export class BikePose {
  constructor() {
    this.joints = {};
    for (const k of JOINT_NAMES) this.joints[k] = new THREE.Vector3();
    this.torsoDir = new THREE.Vector3(1, 1, 0).normalize();
    this.bodyUp = new THREE.Vector3(0, 1, 0);
    this.chestFacing = new THREE.Vector3(1, 0, 0);
    this.footYawF = this.footYawR = Math.PI / 2;
    this.footRollF = this.footRollR = 0;
    this.plantF = this.plantR = 1;
    this.plantDir = new THREE.Vector3(1, -0.35, 0).normalize();
    this.headYaw = -Math.PI / 2;
    this.headPitch = -0.1;
    this.headRoll = 0;
  }

  // Reads the touch points off the bike (in rig space) and solves.
  // p: tuck, brake, push (pedalling), lookYaw, rig (Object3D), bike (BikeModel)
  solve(p) {
    const J = this.joints;
    const bike = p.bike;
    if (!bike || !p.rig) return this;
    for (const k in pts) p.rig.worldToLocal(bike.n[k].getWorldPosition(pts[k]));
    const tuck = p.tuck ?? 0;
    const brake = p.brake ?? 0;
    const effort = p.push ?? 0;

    // Sit bones on the saddle: forward onto its nose in a tuck, back a little
    // braking, and rocking side to side when pedalling hard.
    J.hip.copy(pts.saddle).add(_a.set(lerp(-0.02, 0.05, tuck) - brake * 0.04, 0.09 - tuck * 0.02, 0));
    J.hipF.copy(J.hip).add(_a.set(0, 0, -0.1));
    J.hipR.copy(J.hip).add(_a.set(0, 0, 0.1));

    // Hands on the hoods, in the drops for a tuck.
    const handF = _a.copy(pts.hoodL).lerp(pts.dropL, tuck);
    const handR = _b.copy(pts.hoodR).lerp(pts.dropR, tuck);
    // Lean the torso over until the shoulders sit an arm's (bent) reach from
    // the hands: lower and with more elbow bend in a tuck.
    const reach = (UPPER_ARM + FOREARM) * lerp(0.9, 0.76, tuck);
    let best = 0.8, err = 1e9;
    for (let th = 0.15; th < 1.5; th += 0.025) {
      _t.set(Math.cos(th), Math.sin(th), 0);
      const sh = _v.copy(J.hip).addScaledVector(_t, 0.47);
      const e = Math.abs(Math.hypot(sh.x - handF.x, sh.y - handF.y) - Math.sqrt(Math.max(0, reach * reach - 0.0001)));
      if (e < err) {
        err = e;
        best = th;
      }
    }
    const t = this.torsoDir.set(Math.cos(best), Math.sin(best), 0);
    J.chest.copy(J.hip).addScaledVector(t, 0.5);
    J.neck.copy(J.hip).addScaledVector(t, 0.6);
    // The neck cranes up to look down the road.
    _v.copy(t).addScaledVector(Y, 1.2 + tuck * 0.4).normalize();
    J.head.copy(J.neck).addScaledVector(_v, 0.17);
    this.bodyUp.copy(Y).lerp(t, 0.6).normalize();
    // Chest faces forward and down.
    this.chestFacing.set(Math.sin(best), -Math.cos(best), 0);
    J.shF.copy(J.chest).add(_v.set(0, 0, -0.19)).addScaledVector(t, -0.03);
    J.shR.copy(J.chest).add(_v.set(0, 0, 0.19)).addScaledVector(t, -0.03);

    // Elbows out, down and a little back.
    for (const [sh, hand, el, ha, side] of [[J.shF, handF, J.elF, J.haF, -1], [J.shR, handR, J.elR, J.haR, 1]]) {
      _pole.set(-0.35, -1, side * 0.55);
      twoBoneIK(sh, hand, UPPER_ARM, FOREARM, _pole, el, ha);
    }
    // Feet on the pedals, ankle just above and behind the spindle; knees
    // forward and a touch in.
    for (const [pedal, hip, knee, foot, side] of [[pts.pedalL, J.hipF, J.kneeF, J.footF, -1], [pts.pedalR, J.hipR, J.kneeR, J.footR, 1]]) {
      foot.copy(pedal).add(_v.set(-0.03, 0.075, side * 0.055)); // pedal body sits outside the crank arm
      _pole.set(1, 0.15, -side * 0.08);
      twoBoneIK(hip, foot, THIGH, SHIN, _pole, knee, foot);
    }
    // Palms down on the hoods (or round the drops), fingers forward.
    this.plantF = this.plantR = 1;
    this.plantDir.set(1, -0.35 - tuck * 0.4, 0).normalize();
    this.footRollF = this.footRollR = 0;
    this.footYawF = this.footYawR = Math.PI / 2;
    this.headYaw = -Math.PI / 2 + (p.lookYaw ?? 0);
    this.headPitch = -0.12 + tuck * 0.06 + effort * 0.05;
    this.headRoll = (p.lean ?? 0) * 0.4; // keep the eyes nearer level than the bike
    return this;
  }
}

// ---------------------------------------------------------------- crashing

// The bike once the rider has gone: it skids on along the road, falls onto
// its side and scrapes to a stop.
export class LooseBike {
  constructor(bike, world, vel, s, lean) {
    this.obj = bike.root;
    this.bike = bike;
    this.world = world;
    this.s = s;
    this.vel = new THREE.Vector3(vel.x * 0.95, 0, vel.z * 0.95);
    const v = Math.hypot(vel.x, vel.z);
    this.yaw = v > 0.5 ? Math.atan2(vel.x, -vel.z) : 0;
    this.yawRate = (Math.random() - 0.5) * 3;
    this.lean = lean;
    this.side = Math.sign(lean) || (Math.random() < 0.5 ? -1 : 1);
    this.leanRate = 0;
    this.proj = {};
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler(0, 0, 0, 'YXZ');
  }

  update(dt) {
    const { vel, world } = this;
    // Falls over like a toppling stick, then lies on its bars and pedal.
    const down = this.side * 1.35;
    if (Math.abs(this.lean) < Math.abs(down)) {
      this.leanRate += this.side * G * Math.max(0.1, Math.sin(Math.abs(this.lean))) * 1.2 * dt;
      this.lean += this.leanRate * dt;
      if (Math.abs(this.lean) >= Math.abs(down)) {
        this.lean = down;
        this.leanRate = 0;
      }
    }
    const lying = Math.abs(this.lean) / 1.35;
    const h = Math.hypot(vel.x, vel.z);
    const dec = Math.min(h, (0.15 + 0.45 * lying) * G * dt);
    if (h > 1e-6) {
      vel.x -= (vel.x / h) * dec;
      vel.z -= (vel.z / h) * dec;
    }
    this.yawRate *= Math.exp(-dt * 1.5);
    this.yaw += this.yawRate * dt * lying;
    const o = this.obj;
    o.position.x += vel.x * dt;
    o.position.z += vel.z * dt;
    const p = world.road.project(o.position.x, o.position.z, this.s, this.proj);
    this.s = p.s;
    // Guardrails and walls stop it at the edge.
    const sd = Math.sign(p.d);
    if (world.road.barrierAt(p.s, sd) && Math.abs(p.d) > RAIL_OFFSET - 0.3) {
      const vSide = (vel.x * p.rightX + vel.z * p.rightZ) * sd;
      if (vSide > 0) {
        vel.x -= p.rightX * sd * vSide * 1.3;
        vel.z -= p.rightZ * sd * vSide * 1.3;
      }
      o.position.x -= p.rightX * sd * (Math.abs(p.d) - (RAIL_OFFSET - 0.3));
      o.position.z -= p.rightZ * sd * (Math.abs(p.d) - (RAIL_OFFSET - 0.3));
    }
    const off = Math.abs(p.d) > GRAVEL_EDGE;
    const y = off ? Math.max(p.y - 3, world.terrain.heightAt(o.position.x, o.position.z)) : p.y;
    o.position.y = y + 0.2 * Math.sin(Math.abs(this.lean)) - 0.03;
    this.e.set(0, -this.yaw, -this.lean);
    o.quaternion.setFromEuler(this.e);
  }
}
