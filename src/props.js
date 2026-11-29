// Trackside props from tools/blender/props.py: buildings, animals, fences,
// signs and the rest. A level lists them in "props" (see the README, "Making
// levels"); biomes add their own roadside furniture (dressing.js). Each prop
// type is one InstancedMesh for the whole level with the shared prop material,
// refilled with the instances within that type's draw distance as the rider
// moves, so draw calls stay at one per type in view.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { trackLoad } from './ground.js';
import { createPropMaterial } from './propmat.js';
import { cardMaterial, gorseGeometry } from './foliage.js';

// Props made of foliage cards in code (src/foliage.js) rather than models,
// with the card texture they use. They replace any model of the same name.
const CARD_PROPS = {
  gorse: ['gorse_twig', () => gorseGeometry(1, 1)],
  gorse_big: ['gorse_twig', () => gorseGeometry(1.6, 2)],
};

// Trees placed as props are grown with the biome's own trees (src/forest.js)
// where it has a fitting species, as the same height as the prop: the old
// rounded-blob models stood out among them. Type -> species (null: any).
const TREES = {
  street_tree: null,
  oak: ['oak', 'dwarfoak'],
  oak_big: ['oak', 'dwarfoak'],
  hawthorn: ['hawthorn'],
};

const MODEL = new URL('./assets/models/props.glb', import.meta.url).href;
// Each biome's own props (tools/blender/props_<biome>.py), loaded on top.
const PACKS = {
  dartmoor: new URL('./assets/models/props_dartmoor.glb', import.meta.url).href,
  suburbs: new URL('./assets/models/props_suburbs.glb', import.meta.url).href,
  forest: new URL('./assets/models/props_forest.glb', import.meta.url).href,
  canyon: new URL('./assets/models/props_canyon.glb', import.meta.url).href,
  // The city shares the suburbs' street furniture.
  city: [new URL('./assets/models/props_suburbs.glb', import.meta.url).href, new URL('./assets/models/props_city.glb', import.meta.url).href],
  // The coast borrows Dartmoor's cottages, gorse and signs and the suburbs'
  // beach huts, lampposts and train.
  coast: [
    new URL('./assets/models/props_dartmoor.glb', import.meta.url).href,
    new URL('./assets/models/props_suburbs.glb', import.meta.url).href,
    new URL('./assets/models/props_coast.glb', import.meta.url).href,
  ],
  pass: new URL('./assets/models/props_pass.glb', import.meta.url).href,
};

// r: keep-out radius for trees, rocks and grass (m). pad: buildings get a level
// terrace of this radius cut into the slope. far: draw distance (m).
const BIG = { far: 1800 };
const MID = { far: 700 };
const SMALL = { far: 260 };
export const PROP_TYPES = {
  chalet: { r: 9, pad: 9, ...BIG },
  chalet_small: { r: 8, pad: 8, ...BIG },
  chalet_tall: { r: 10, pad: 10, ...BIG },
  farmhouse: { r: 9, pad: 9, ...BIG },
  church: { r: 15, pad: 15, ...BIG },
  barn: { r: 11, pad: 11, ...BIG },
  hut: { r: 9, pad: 9, ...BIG },
  chapel: { r: 6, pad: 6, ...BIG },
  sawmill: { r: 12, pad: 12, ...BIG },
  station: { r: 15, pad: 15, ...BIG },
  boathouse: { r: 6, ...BIG },
  pylon: { r: 4, ...BIG },
  summitcross: { r: 3, ...BIG },
  cow: { r: 1.5, ...MID },
  cow_pied: { r: 1.5, ...MID },
  cow_dun: { r: 1.5, ...MID },
  haybale: { r: 1.2, ...MID },
  logstack: { r: 5, ...MID },
  jetty: { r: 2, ...MID },
  rowboat: { r: 1, ...MID },
  woodpile: { r: 2, ...SMALL },
  fountain: { r: 3, ...MID },
  trough: { r: 1.6, ...SMALL },
  churns: { r: 1.2, ...SMALL },
  bench: { r: 1, ...SMALL },
  shrine: { r: 1, ...SMALL },
  fence: { r: 0.6, ...SMALL },
  chevron_r: { r: 0.6, ...SMALL },
  chevron_l: { r: 0.6, ...SMALL },
  warnsign_r: { r: 0.6, ...SMALL },
  warnsign_l: { r: 0.6, ...SMALL },
  snowpole: { r: 0.3, ...SMALL },
  flagpole: { r: 0.5, ...MID },
  banner: { r: 0.5, ...MID },
  fan_a: { r: 0.4, ...SMALL },
  fan_b: { r: 0.4, ...SMALL },
  fan_c: { r: 0.4, ...SMALL },
  gondola: { r: 0, ...MID },
  // Dartmoor
  tor_big: { r: 22, ...BIG },
  tor: { r: 14, ...BIG },
  tor_small: { r: 7, ...BIG },
  spoil: { r: 14, ...BIG },
  mast: { r: 6, ...BIG },
  prison: { r: 30, pad: 30, ...BIG },
  church_uk: { r: 15, pad: 15, ...BIG },
  inn: { r: 12, pad: 12, ...BIG },
  cottage: { r: 8, pad: 8, ...BIG },
  cottage_b: { r: 7, pad: 7, ...BIG },
  cottage_slate: { r: 7, pad: 7, ...BIG },
  tearoom: { r: 8, pad: 8, ...BIG },
  hawthorn: { r: 3, ...MID },
  sheep: { r: 0.8, ...MID },
  sheep_dark: { r: 0.8, ...MID },
  pony: { r: 1.2, ...MID },
  pony_dark: { r: 1.2, ...MID },
  pony_grey: { r: 1.2, ...MID },
  fieldwall: { r: 0.6, ...MID },
  ruin_a: { r: 3, ...MID },
  ruin_b: { r: 3, ...MID },
  clapper: { r: 6, ...MID },
  footbridge: { r: 5, ...MID },
  tractor: { r: 2, ...MID },
  car_red: { r: 2, ...MID },
  car_blue: { r: 2, ...MID },
  car_silver: { r: 2, ...MID },
  gorse: { r: 1, ...MID },
  gorse_big: { r: 1.5, ...MID },
  bracken: { r: 0.5, ...SMALL },
  phonebox: { r: 0.8, ...MID },
  picnic: { r: 1.2, ...SMALL },
  fingerpost: { r: 0.6, ...SMALL },
  sign_grid: { r: 0.5, ...SMALL },
  sign_pony: { r: 0.5, ...SMALL },
  sign_ford: { r: 0.5, ...SMALL },
  gate: { r: 0.5, ...SMALL },
  whitepost: { r: 0.3, ...SMALL },
  peat: { r: 2, ...SMALL },
  gauge: { r: 0.3, ...SMALL },
  duck: { r: 0.2, ...SMALL },
  duck_b: { r: 0.2, ...SMALL },
  // Hillside Suburbs
  semi: { r: 7, pad: 7, ...BIG },
  semi_b: { r: 7, pad: 7, ...BIG },
  semi_c: { r: 7, pad: 7, ...BIG },
  bungalow: { r: 6, pad: 6, ...BIG },
  bungalow_b: { r: 6, pad: 6, ...BIG },
  terrace: { r: 6, pad: 6, ...BIG },
  terrace_b: { r: 6, pad: 6, ...BIG },
  shops: { r: 10, pad: 10, ...BIG },
  school: { r: 16, pad: 16, ...BIG },
  church_hall: { r: 9, pad: 9, ...BIG },
  garden_centre: { r: 12, pad: 12, ...BIG },
  pier: { r: 4, ...BIG },
  oak: { r: 4, ...BIG },
  oak_big: { r: 6, ...BIG },
  bandstand: { r: 5, pad: 5, ...MID },
  swings: { r: 2, ...MID },
  slide: { r: 2, ...MID },
  train_car: { r: 0, ...MID },
  milk_float: { r: 2, ...MID },
  van: { r: 2.5, ...MID },
  car_white: { r: 2, ...MID },
  shed: { r: 1.5, ...MID },
  shed_b: { r: 1.5, ...MID },
  greenhouse: { r: 2, ...MID },
  hut_blue: { r: 1.2, ...MID },
  hut_yellow: { r: 1.2, ...MID },
  hut_pink: { r: 1.2, ...MID },
  hut_green: { r: 1.2, ...MID },
  lamppost: { r: 0.3, ...MID },
  busstop: { r: 1.5, ...MID },
  tpole: { r: 0.3, ...MID },
  railings: { r: 0.4, ...SMALL },
  garden_wall: { r: 0.4, ...SMALL },
  garden_wall_b: { r: 0.4, ...SMALL },
  garden_hedge: { r: 0.6, ...SMALL },
  cat_wall: { r: 0.4, ...SMALL },
  bin_green: { r: 0.4, ...SMALL },
  bin_black: { r: 0.4, ...SMALL },
  bin_blue: { r: 0.4, ...SMALL },
  postbox: { r: 0.4, ...SMALL },
  aboard: { r: 0.4, ...SMALL },
  bikerack: { r: 0.8, ...SMALL },
  belisha: { r: 0.3, ...SMALL },
  sign_school: { r: 0.3, ...SMALL },
  sign_20: { r: 0.3, ...SMALL },
  lollipop: { r: 0.3, ...SMALL },
  station_sign: { r: 1, ...SMALL },
  compost: { r: 0.6, ...SMALL },
  bollard: { r: 0.3, ...SMALL },
  keepleft: { r: 0.3, ...SMALL },
  // Pine Forest
  ranger_hut: { r: 9, pad: 9, ...BIG },
  mill: { r: 16, pad: 16, ...BIG },
  log_cabin: { r: 7, pad: 7, ...BIG },
  log_cabin_b: { r: 7, pad: 7, ...BIG },
  gift_shop: { r: 5, pad: 5, ...BIG },
  lookout: { r: 5, ...BIG },
  water_tank: { r: 3, ...BIG },
  water_tower: { r: 4, ...BIG },
  giant_tree: { r: 6, ...BIG },
  giant_tree_b: { r: 6, ...BIG },
  tunnel_tree: { r: 0, ...BIG },
  snag: { r: 1, ...BIG },
  snag_b: { r: 1, ...BIG },
  snag_c: { r: 1, ...BIG },
  log_stack: { r: 7, ...MID },
  log_stack_b: { r: 6, ...MID },
  log_pile: { r: 3.5, ...MID },
  log_loader: { r: 4, ...MID },
  logging_truck: { r: 4, ...MID },
  logging_truck_b: { r: 4, ...MID },
  timber_stack: { r: 3.5, ...MID },
  timber_stack_b: { r: 3.5, ...MID },
  flume: { r: 1, ...MID },
  jetty_long: { r: 2, ...MID },
  canoe: { r: 1, ...MID },
  canoe_green: { r: 1, ...MID },
  fallen_log: { r: 2, ...MID },
  fallen_log_b: { r: 2, ...MID },
  sign_fire: { r: 1.2, ...SMALL },
  picnic_table: { r: 1.2, ...SMALL },
  trail_map: { r: 1.2, ...SMALL },
  sign_forestry: { r: 1.2, ...SMALL },
  sign_forestry_b: { r: 1.2, ...SMALL },
  sign_trucks: { r: 0.4, ...SMALL },
  bear_bin: { r: 0.8, ...SMALL },
  stump: { r: 0.6, ...SMALL },
  stump_burnt: { r: 0.6, ...SMALL },
  sapling: { r: 0.4, ...SMALL },
  sapling_b: { r: 0.4, ...SMALL },
  fireweed: { r: 0.5, ...SMALL },
  // Desert Canyon
  mesa: { r: 90, ...BIG, far: 4000 },
  mesa_b: { r: 70, ...BIG, far: 4000 },
  butte: { r: 45, ...BIG, far: 4000 },
  butte_b: { r: 35, ...BIG, far: 4000 },
  hoodoo: { r: 2, ...BIG },
  hoodoo_b: { r: 2, ...BIG },
  boulder_red: { r: 3, ...MID },
  boulder_red_b: { r: 5, ...MID },
  rock_arch: { r: 0, ...BIG },
  saguaro: { r: 1, ...MID },
  saguaro_b: { r: 1, ...MID },
  saguaro_c: { r: 1, ...MID },
  joshua: { r: 1.5, ...MID },
  joshua_b: { r: 1.5, ...MID },
  barrel_cactus: { r: 0.6, ...SMALL },
  prickly_pear: { r: 0.8, ...SMALL },
  sagebrush: { r: 0.6, ...SMALL },
  sagebrush_b: { r: 0.8, ...SMALL },
  tumbleweed: { r: 0.5, ...SMALL },
  motel: { r: 22, pad: 22, ...BIG },
  neon_sign: { r: 1, ...BIG },
  carpark: { r: 0, ...MID },
  gas_station: { r: 9, pad: 9, ...BIG },
  diner: { r: 10, pad: 10, ...BIG },
  trading_post: { r: 10, pad: 10, ...BIG },
  saloon: { r: 8, pad: 8, ...BIG },
  store: { r: 7, pad: 7, ...BIG },
  bank: { r: 6, pad: 6, ...BIG },
  jail: { r: 5, pad: 5, ...BIG },
  windmill: { r: 2.5, ...BIG },
  water_tank_west: { r: 3, ...BIG },
  intake_tower: { r: 5, ...BIG },
  rusty_pump: { r: 0.8, ...SMALL },
  pickup: { r: 2.5, ...MID },
  pickup_b: { r: 2.5, ...MID },
  buried_car: { r: 3, ...MID },
  sand_fence: { r: 0.5, ...SMALL },
  viewpoint: { r: 6, ...MID },
  telescope: { r: 0.5, ...SMALL },
  hitching_rail: { r: 1, ...SMALL },
  wagon_wheel: { r: 0.6, ...SMALL },
  crossbuck: { r: 0.5, ...SMALL },
  signal_post: { r: 0.5, ...MID },
  locomotive: { r: 0, ...MID },
  boxcar: { r: 0, ...MID },
  tankcar: { r: 0, ...MID },
  hopper: { r: 0, ...MID },
  flatcar: { r: 0, ...MID },
  // City at Night (and the suburbs' street furniture)
  block_a: { r: 12, pad: 12, ...BIG },
  block_b: { r: 10, pad: 10, ...BIG },
  block_c: { r: 15, pad: 15, ...BIG },
  block_d: { r: 12, pad: 12, ...BIG },
  block_e: { r: 10, pad: 10, ...BIG },
  block_f: { r: 16, pad: 16, ...BIG },
  neon_a: { r: 12, pad: 12, ...BIG },
  neon_b: { r: 10, pad: 10, ...BIG },
  neon_c: { r: 15, pad: 15, ...BIG },
  neon_d: { r: 12, pad: 12, ...BIG },
  victorian_a: { r: 7, pad: 7, ...BIG },
  victorian_b: { r: 7, pad: 7, ...BIG },
  victorian_c: { r: 7, pad: 7, ...BIG },
  victorian_d: { r: 7, pad: 7, ...BIG },
  victorian_e: { r: 7, pad: 7, ...BIG },
  victorian_f: { r: 7, pad: 7, ...BIG },
  tower_a: { r: 22, pad: 22, ...BIG, far: 4000 },
  tower_b: { r: 24, pad: 24, ...BIG, far: 4000 },
  tower_c: { r: 18, pad: 18, ...BIG, far: 4000 },
  tower_d: { r: 20, pad: 20, ...BIG, far: 4000 },
  tower_e: { r: 28, pad: 28, ...BIG, far: 4000 },
  screen: { r: 0, ...BIG },
  billboard: { r: 0, ...BIG },
  tram: { r: 0, ...MID },
  tram_red: { r: 0, ...MID },
  tram_stop: { r: 0, ...MID },
  lantern_gate: { r: 0, ...BIG },
  food_stall: { r: 2, ...SMALL },
  food_stall_b: { r: 2, ...SMALL },
  food_stall_c: { r: 2, ...SMALL },
  market_stall: { r: 2.5, ...MID },
  market_stall_b: { r: 2.5, ...MID },
  market_stall_c: { r: 2.5, ...MID },
  market_stall_d: { r: 2.5, ...MID },
  crates: { r: 1, ...SMALL },
  stadium: { r: 80, pad: 80, ...BIG, far: 3000 },
  carpark_city: { r: 22, pad: 22, ...MID },
  ferris_legs: { r: 10, pad: 10, ...BIG, far: 3000 },
  ferris_wheel: { r: 0, ...BIG, far: 3000 },
  ferris_cab: { r: 0, ...BIG },
  carousel: { r: 8, pad: 8, ...MID },
  fair_stall: { r: 3, ...MID },
  fair_stall_b: { r: 3, ...MID },
  containers: { r: 14, pad: 14, ...BIG },
  containers_b: { r: 8, pad: 8, ...BIG },
  containers_c: { r: 20, pad: 20, ...BIG },
  crane: { r: 12, ...BIG, far: 3000 },
  ship: { r: 0, ...BIG, far: 3000 },
  warehouse: { r: 34, pad: 34, ...BIG },
  bollard_quay: { r: 0.5, ...SMALL },
  riverboat: { r: 0, ...MID },
  riverboat_b: { r: 0, ...MID },
  hydrant: { r: 0.3, ...SMALL },
  street_tree: { r: 2, ...MID },
  // Coastal Cliffs. Stacks, the arch, boats and the wreck stand at sea level
  // ("y": "sea" in a level's props).
  stack_a: { r: 0, ...BIG, far: 4000 },
  stack_b: { r: 0, ...BIG, far: 4000 },
  stack_c: { r: 0, ...BIG, far: 4000 },
  sea_arch: { r: 0, ...BIG, far: 4000 },
  reef: { r: 0, ...MID },
  lighthouse: { r: 6, pad: 6, ...BIG, far: 4000 },
  keepers: { r: 12, pad: 13, ...BIG },
  fisher_a: { r: 5, pad: 5, ...BIG },
  fisher_b: { r: 5, pad: 5, ...BIG },
  fisher_c: { r: 5, pad: 5, ...BIG },
  fisher_d: { r: 5, pad: 5, ...BIG },
  fisher_e: { r: 5, pad: 5, ...BIG },
  fisher_f: { r: 5, pad: 5, ...BIG },
  fisher_g: { r: 5, pad: 5, ...BIG },
  fisher_h: { r: 5, pad: 5, ...BIG },
  harbour_light: { r: 2, ...BIG },
  lifeboat_station: { r: 10, pad: 10, ...BIG },
  castle_keep: { r: 10, pad: 10, ...BIG, far: 3000 },
  castle_tower: { r: 5, pad: 5, ...BIG, far: 3000 },
  castle_wall: { r: 8, ...BIG },
  castle_gate: { r: 0, ...BIG, far: 3000 },
  flag: { r: 1, ...MID },
  boat_a: { r: 0, ...MID },
  boat_b: { r: 0, ...MID },
  boat_c: { r: 0, ...MID },
  boat_d: { r: 0, ...MID },
  dinghy: { r: 2, ...SMALL },
  dinghy_b: { r: 2, ...SMALL },
  wreck: { r: 0, ...BIG },
  turbine: { r: 5, ...BIG, far: 4000 },
  turbine_rotor: { r: 0, ...BIG, far: 4000 },
  windsock: { r: 1, ...MID },
  sign_wind: { r: 1, ...SMALL },
  sign_cliff: { r: 1, ...SMALL },
  cafe: { r: 14, pad: 14, ...BIG },
  camper: { r: 3, ...MID },
  camper_b: { r: 3, ...MID },
  camper_c: { r: 3, ...MID },
  ice_cream_van: { r: 3, ...MID },
  surf_school: { r: 5, ...MID },
  surfboard_rack: { r: 2, ...SMALL },
  lobster_pots: { r: 2, ...SMALL },
  fish_boxes: { r: 1, ...SMALL },
  bench_sea: { r: 1, ...SMALL },
  viaduct_bay: { r: 0, ...BIG, far: 3000 },
  // High Alpine Pass
  hospice: { r: 16, pad: 16, ...BIG },
  kennel: { r: 5, pad: 5, ...MID },
  stbernard: { r: 0.6, ...SMALL },
  stbernard_sit: { r: 0.6, ...SMALL },
  hotel: { r: 19, pad: 19, ...BIG },
  terrace: { r: 11, pad: 11, ...MID },
  powerhouse: { r: 15, pad: 15, ...BIG },
  souvenir_a: { r: 3, pad: 3, ...MID },
  souvenir_b: { r: 3, pad: 3, ...MID },
  pass_sign: { r: 2.5, ...MID },
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`sign_hp_${i + 1}`, { r: 0.4, ...SMALL }])),
  sign_rockfall: { r: 0.5, ...SMALL },
  telescope: { r: 0.4, ...SMALL },
  panorama: { r: 1.2, ...SMALL },
  culvert: { r: 2, ...SMALL },
  rocknet: { r: 0.6, ...MID },
  snowplough: { r: 4, ...MID },
  ibex: { r: 0.8, ...MID },
  ibex_b: { r: 0.8, ...MID },
  marmot: { r: 0.3, ...SMALL },
};

const DEG = Math.PI / 180;
const _q = new THREE.Quaternion();
const _lean = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _sc = new THREE.Vector3();

// Props that lean with the slope they stand on, as animals, bales, log piles,
// boats pulled up on a bank and parked vehicles do, by up to MAX_TILT (logs
// further). The rest stand upright and sink until none of their feet is in
// the air.
const TILTS = /^(cow|sheep|pony|ibex|marmot|stbernard|duck|haybale|logstack|log_stack|log_pile|timber_stack|fallen_log|woodpile|peat|rowboat|canoe|dinghy|tractor|van$|milk_float|pickup|camper|ice_cream_van|logging_truck|log_loader|snowplough|car_|lobster_pots|fish_boxes|crates|churns)/;
const MAX_TILT = Math.tan(14 * DEG);
// A log lies along any slope it rolled to rest on.
const LOGS = /^(logstack|log_stack|log_pile|fallen_log|timber_stack|woodpile)/;
// Vehicles: parked on a slope they barely lean (a van tipped into a lawn
// looked worse than one wheel off the ground).
const CARS = /^(tractor|van$|milk_float|pickup|camper|ice_cream_van|logging_truck|log_loader|snowplough|car_)/;
// Things that never belong inside a building: if one is placed in one, it goes.
const LOOSE = new RegExp(`${TILTS.source}|^(oak|street_tree|hawthorn|boulder|rock\\d|saguaro|joshua|barrel_cactus|prickly_pear|sagebrush|tumbleweed|gorse|bracken|stump|sapling|fireweed|tram$|tram_red|bin_|compost|bench|picnic)`);
// Each placed prop is STRIDE floats in Props.items: x, y, z, yaw, scale and
// the x and z of the ground normal it leans to (0, 0 standing upright).
export const STRIDE = 7;

export class Props {
  constructor(scene, renderer, terrain, pack = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.mat = createPropMaterial(renderer);
    this.geos = new Map();
    this.feet = new Map(); // type -> footprint (see footprint())
    this.stride = STRIDE;
    this.meshes = new Map(); // type -> InstancedMesh
    this.items = new Map(); // type -> Float32Array [x, y, z, yaw, scale, nx, nz] * n
    this.list = []; // { type, x, y, z, yaw, scale } while building a level
    this.trees = []; // trees handed to the forest (see TREES)
    this.forest = null; // set by main.js
    this.lastX = Infinity;
    this.lastZ = Infinity;
    this.antialias = renderer.getContextAttributes?.()?.antialias;
    for (const [type, [, make]] of Object.entries(CARD_PROPS)) this.geos.set(type, make());
    const loader = new GLTFLoader();
    for (const url of [MODEL, PACKS[pack]].flat().filter(Boolean)) {
      trackLoad(
        loader.loadAsync(url).then((gltf) => {
          gltf.scene.traverse((o) => {
            if (o.isMesh && !CARD_PROPS[o.name]) this.geos.set(o.name, o.geometry);
          });
        }),
      );
    }
  }

  // World position and facing for a point beside the road: s along it, d
  // across (+ right). Without a yaw, the prop's front faces the road.
  static at(road, s, d, yaw) {
    const f = road.sample(s, {});
    const x = f.x + f.rightX * d;
    const z = f.z + f.rightZ * d;
    let a;
    // 'along' runs the prop's long (x) axis with the road; 'across', over it.
    if (yaw === 'along') a = Math.atan2(-f.dirZ, f.dirX);
    else if (yaw === 'across') a = Math.atan2(-f.rightZ, f.rightX);
    else {
      const side = d >= 0 ? -1 : 1; // face back across the road
      a = Math.atan2(f.rightX * side, f.rightZ * side) + (yaw || 0) * DEG;
    }
    return { x, z, yaw: a, f };
  }

  // Starts a new level's set of props.
  begin() {
    this.list = [];
  }

  // Adds one prop. `y` is optional: by default it sits on the terrain (call
  // after the terrain mods are in place).
  add(type, x, z, yaw = 0, scale = 1, y = null) {
    // Parked cars are real traffic models: "car:<model>" (car:suv,
    // car:any), and the old car_red, car_blue and car_pass_* props.
    if (this.parked && (type.startsWith('car:') || type === 'car_red' || type === 'car_blue' || type.startsWith('car_pass'))) {
      this.terrain?.block(x, z, 2);
      this.parked(type.startsWith('car:') ? type.slice(4) : 'any', x, z, yaw, y);
      return null;
    }
    if (!PROP_TYPES[type]) {
      console.warn('unknown prop', type);
      return null;
    }
    const p = { type, x, y, z, yaw, scale };
    this.list.push(p);
    return p;
  }

  // Buildings: a level terrace on the slope and a keep-out circle. Call once
  // all props are added and before the terrain tiles build.
  shape() {
    this.dedupe();
    const t = this.terrain;
    // Level at the ground height under the middle of each building, all
    // measured before any terrace goes in: on a steep street a row of
    // overlapping terraces would otherwise each take the last one's level.
    const pads = [];
    for (const p of this.list) {
      const def = PROP_TYPES[p.type];
      if (def.r) t.block(p.x, p.z, def.r * p.scale);
      if (def.pad && p.y === null) {
        p.y = t.heightAt(p.x, p.z);
        p.padded = true;
        pads.push(terrace(p.x, p.z, def.pad * p.scale, p.y));
      }
    }
    t.mods.push(...pads);
  }

  // Buildings that stand in each other (a back row of houses jittered into
  // one another showed walls through walls and two front doors in one
  // house): the one nearer the road stays, the other goes. Then loose
  // things placed inside a building that stays go too (a tram parked in a
  // terrace, boulders in a motel, an oak tree in a semi).
  dedupe() {
    const road = this.terrain?.road;
    if (!road) return;
    const f = {};
    const box = (p) => {
      const fp = this.footprint(p.type);
      if (!fp || !isFinite(fp.box[0])) return null;
      return { p, fp, c: Math.cos(p.yaw), s: Math.sin(p.yaw), near: road.field(p.x, p.z, f).dist };
    };
    // Share of a's footprint (a 6 x 6 grid over its box) inside b's, 50 cm in from b's edges.
    const inside = (a, b) => {
      const [x0, x1, z0, z1] = a.fp.box;
      const [u0, u1, v0, v1] = b.fp.box;
      let hits = 0;
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 6; j++) {
          const lx = (x0 + ((x1 - x0) * (i + 0.5)) / 6) * a.p.scale, lz = (z0 + ((z1 - z0) * (j + 0.5)) / 6) * a.p.scale;
          const dx = a.p.x + lx * a.c + lz * a.s - b.p.x, dz = a.p.z - lx * a.s + lz * a.c - b.p.z;
          const bx = (dx * b.c - dz * b.s) / b.p.scale, bz = (dx * b.s + dz * b.c) / b.p.scale;
          if (bx > u0 + 0.5 && bx < u1 - 0.5 && bz > v0 + 0.5 && bz < v1 - 0.5) hits++;
        }
      return hits / 36;
    };
    // Whether the point x, z is inside b's footprint (50 cm in from its edges).
    const within = (x, z, b) => {
      const [u0, u1, v0, v1] = b.fp.box;
      const dx = x - b.p.x, dz = z - b.p.z;
      const bx = (dx * b.c - dz * b.s) / b.p.scale, bz = (dx * b.s + dz * b.c) / b.p.scale;
      return bx > u0 + 0.5 && bx < u1 - 0.5 && bz > v0 + 0.5 && bz < v1 - 0.5;
    };
    const reach = (a) => Math.max(Math.abs(a.fp.box[0]), Math.abs(a.fp.box[1]), Math.abs(a.fp.box[2]), Math.abs(a.fp.box[3])) * Math.SQRT2 * a.p.scale;
    const near = (a, b) => Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) < reach(a) + reach(b);
    const clash = (a, b) => near(a, b) && Math.max(inside(a, b), inside(b, a)) > 0.15;
    // Buildings with walls (not a car park or a fairground ride's base).
    const homes = this.list
      .filter((p) => PROP_TYPES[p.type].pad && p.y === null && this.footprint(p.type)?.height > 3)
      .map(box)
      .filter(Boolean)
      .sort((a, b) => a.near - b.near);
    const kept = [];
    const drop = new Set();
    for (const h of homes) {
      if (kept.some((k) => clash(h, k))) drop.add(h.p);
      else kept.push(h);
    }
    for (const p of this.list) {
      if (drop.has(p) || PROP_TYPES[p.type].pad || p.y !== null || !LOOSE.test(p.type)) continue;
      const b = box(p);
      if (!b) continue;
      const big = (b.fp.box[1] - b.fp.box[0]) * (b.fp.box[3] - b.fp.box[2]) * p.scale * p.scale > 6;
      if (kept.some((k) => (big ? clash(b, k) : near(b, k) && within(p.x, p.z, k)))) drop.add(p);
    }
    if (drop.size) this.list = this.list.filter((p) => !drop.has(p));
  }

  // Settles the remaining props on the finished terrain and fills the meshes.
  // append (endless, which dresses the road a stretch at a time): add these
  // to the props already placed instead of replacing them.
  finish(append = false) {
    // A new level starts from nothing: props of a type it doesn't use would
    // otherwise linger at the old road's positions, floating in its sky.
    if (!append) {
      this.items.clear();
      this.trees = [];
    }
    const by = new Map();
    const forest = this.forest;
    for (const p of this.list) {
      if (p.type in TREES && forest?.grows(TREES[p.type])) {
        const geo = this.geos.get(p.type);
        if (!geo.boundingBox) geo.computeBoundingBox();
        const y = p.y ?? this.terrain.heightAt(p.x, p.z);
        this.trees.push({ x: p.x, y: y - 0.1, z: p.z, h: geo.boundingBox.max.y * p.scale, yaw: p.yaw, species: TREES[p.type] });
        continue;
      }
      if (p.y === null) this.settle(p);
      if (!by.has(p.type)) by.set(p.type, append && this.items.has(p.type) ? [...this.items.get(p.type)] : []);
      by.get(p.type).push(p.x, p.y, p.z, p.yaw, p.scale, p.nx ?? 0, p.nz ?? 0);
    }
    for (const [type, arr] of by) this.items.set(type, new Float32Array(arr));
    forest?.plant(this.trees);
    if (!append) {
      for (const [type, mesh] of this.meshes) {
        if (!by.has(type)) mesh.count = 0;
      }
    }
    this.lastX = Infinity;
  }

  // What a prop type stands on: its vertices within 20 cm of its lowest
  // point, thinned on a 25 cm grid (local x, y, z each), and the box (x0, x1,
  // z0, z1) of everything in its bottom 2.5 m, which is what could block a
  // road or run into another prop.
  footprint(type) {
    if (this.feet.has(type)) return this.feet.get(type);
    const geo = this.geos.get(type);
    if (!geo) return null;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const b = geo.boundingBox;
    const pos = geo.attributes.position;
    const grid = new Map();
    const box = [Infinity, -Infinity, Infinity, -Infinity];
    const top = Math.max(b.min.y, 0) + 2.5;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y < b.min.y + 0.2) grid.set(`${Math.round(x * 4)},${Math.round(z * 4)}`, [x, y, z]);
      if (y < top) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.max(box[1], x);
        box[2] = Math.min(box[2], z);
        box[3] = Math.max(box[3], z);
      }
    }
    const all = [...grid.values()];
    const k = Math.max(1, Math.ceil(all.length / 32));
    const fp = { base: all.filter((_, i) => i % k === 0), box, size: Math.max(b.max.x - b.min.x, b.max.z - b.min.z), height: b.max.y - Math.max(0, b.min.y), tilt: TILTS.test(type) };
    this.feet.set(type, fp);
    return fp;
  }

  // Sets the height (and lean) of a prop with none given. Measured only at
  // its middle, a cow on a hillside stood with its downhill legs in the air
  // and a cactus on a bank floated; now its feet are measured. Leaning
  // props tip to the slope under their feet; upright ones sink until the
  // lowest foot touches. Big landforms (tors, mesas) carry their own aprons
  // into the ground and keep the height at their middle.
  settle(p) {
    const t = this.terrain;
    const hc = t.heightAt(p.x, p.z);
    p.y = hc;
    const fp = this.footprint(p.type);
    if (!fp || fp.base.length < 2 || fp.size * p.scale > 14) return;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), sc = p.scale;
    const pts = fp.base.map(([lx, ly, lz]) => {
      const X = (lx * c + lz * s) * sc, Z = (-lx * s + lz * c) * sc;
      return [X, ly * sc, Z, t.heightAt(p.x + X, p.z + Z)];
    });
    if (fp.tilt) {
      // Least-squares plane h = a + bx X + bz Z through the ground under the feet.
      let n = 0, sx = 0, sz = 0, sh = 0, sxx = 0, szz = 0, sxz = 0, sxh = 0, szh = 0;
      for (const [X, , Z, h] of pts) {
        n++;
        sx += X; sz += Z; sh += h;
        sxx += X * X; szz += Z * Z; sxz += X * Z; sxh += X * h; szh += Z * h;
      }
      const mx = sx / n, mz = sz / n, mh = sh / n;
      const cxx = sxx / n - mx * mx, czz = szz / n - mz * mz, cxz = sxz / n - mx * mz;
      const cxh = sxh / n - mx * mh, czh = szh / n - mz * mh;
      const det = cxx * czz - cxz * cxz;
      let bx = 0, bz = 0;
      if (det > 1e-4) {
        bx = (cxh * czz - czh * cxz) / det;
        bz = (czh * cxx - cxh * cxz) / det;
      } else if (cxx > czz && cxx > 1e-4) bx = cxh / cxx; // feet in a line (a log): lean along it
      else if (czz > 1e-4) bz = czh / czz;
      const g = Math.hypot(bx, bz);
      const most = LOGS.test(p.type) ? Math.tan(35 * DEG) : CARS.test(p.type) ? Math.tan(6 * DEG) : MAX_TILT;
      if (g > most) {
        bx *= most / g;
        bz *= most / g;
      }
      const a = mh - bx * mx - bz * mz;
      const len = Math.hypot(bx, 1, bz);
      p.nx = -bx / len;
      p.nz = -bz / len;
      // Down until no foot floats (where the lean was capped or the ground is bumpy).
      let up = -Infinity;
      for (const [X, Y, Z, h] of pts) up = Math.max(up, a + Y + bx * X + bz * Z - h);
      p.y = a - Math.min(CARS.test(p.type) ? 0.3 : 1, Math.max(0, up));
    } else {
      // Upright: down until the lowest foot touches the ground (a base built
      // to sink in a little already reaches below), never lower than 1.5 m
      // under the middle.
      let lo = Infinity;
      for (const [, Y, , h] of pts) lo = Math.min(lo, h - Y);
      p.y = Math.max(Math.min(hc, lo), hc - 1.5);
    }
  }

  // A check for props that don't sit on the ground: every instance more than
  // `tol` m above or below the terrain under it, as { type, x, z, off }.
  // Run it from the console: __powerslide.props.floating().
  floating(tol = 1) {
    const out = [];
    for (const [type, arr] of this.items) {
      for (let i = 0; i < arr.length; i += STRIDE) {
        const off = arr[i + 1] - this.terrain.heightAt(arr[i], arr[i + 2]);
        if (Math.abs(off) > tol) out.push({ type, x: arr[i], z: arr[i + 2], off: Math.round(off * 10) / 10 });
      }
    }
    return out;
  }

  // Endless: forgets the props where keep(x, z) is false, so the lists
  // don't grow without end on a long ride.
  prune(keep) {
    for (const [type, arr] of this.items) {
      const out = [];
      for (let i = 0; i < arr.length; i += STRIDE) if (keep(arr[i], arr[i + 2])) out.push(...arr.subarray(i, i + STRIDE));
      if (out.length < arr.length) this.items.set(type, new Float32Array(out));
    }
    const n = this.trees.length;
    this.trees = this.trees.filter((t) => keep(t.x, t.z));
    if (this.trees.length < n) this.forest?.plant(this.trees);
  }

  clear() {
    this.items.clear();
    this.list = [];
    this.trees = [];
    this.forest?.plant([]);
    for (const mesh of this.meshes.values()) mesh.count = 0;
  }

  mesh(type, n) {
    let m = this.meshes.get(type);
    if (m && m.instanceMatrix.count >= n) return m;
    const geo = this.geos.get(type);
    if (!geo) return null;
    if (m) {
      this.scene.remove(m);
      m.dispose();
    }
    const mat = CARD_PROPS[type] ? cardMaterial(CARD_PROPS[type][0], this.antialias) : this.mat;
    m = new THREE.InstancedMesh(geo, mat, Math.max(16, Math.ceil(n * 1.25)));
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    this.scene.add(m);
    this.meshes.set(type, m);
    return m;
  }

  // The placement of the prop at arr[i..] (an Props.items list) as a matrix:
  // turned to its yaw, then leant to its ground normal.
  static matrix(arr, i, m = new THREE.Matrix4()) {
    _q.setFromAxisAngle(_up, arr[i + 3]);
    const nx = arr[i + 5], nz = arr[i + 6];
    if (nx || nz) _q.premultiply(_lean.setFromUnitVectors(_up, _n.set(nx, Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz)), nz)));
    return m.compose(_pos.set(arr[i], arr[i + 1], arr[i + 2]), _q, _sc.setScalar(arr[i + 4]));
  }

  // Refills the instance lists with what's within each type's draw distance.
  update(px, pz, force = false) {
    if (!force && Math.hypot(px - this.lastX, pz - this.lastZ) < 30) return;
    if (this.geos.size <= Object.keys(CARD_PROPS).length) return;
    this.lastX = px;
    this.lastZ = pz;
    const m = new THREE.Matrix4();
    for (const [type, arr] of this.items) {
      const far2 = PROP_TYPES[type].far ** 2;
      const mesh = this.mesh(type, arr.length / STRIDE);
      if (!mesh) continue;
      let n = 0;
      for (let i = 0; i < arr.length; i += STRIDE) {
        const x = arr[i], z = arr[i + 2];
        if ((x - px) ** 2 + (z - pz) ** 2 > far2) continue;
        mesh.setMatrixAt(n++, Props.matrix(arr, i, m));
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

// A flat terrace of radius r at height h, blending back to the slope over
// 8 m. It never reaches the road or its verge.
export function terrace(cx, cz, r, h) {
  const R = r + 8;
  const mod = (x, z, f, y) => {
    const dx = x - cx, dz = z - cz;
    if (Math.abs(dx) > R || Math.abs(dz) > R) return y;
    const d = Math.hypot(dx, dz);
    if (d > R) return y;
    const w = (1 - smooth(r, R, d)) * smooth(6, 9, f.dist);
    return y + (h - 0.05 - y) * w;
  };
  mod.pad = [cx, cz];
  return mod;
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
