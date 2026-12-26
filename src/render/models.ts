import * as THREE from 'three';
import { PARTS, type Fitting, type PartId, type Mount } from '../config/parts';
import { BLADE, RIGS, type RigId } from '../config/tuning';
import { MOUNT_YAW, gearScale, mountOffset } from '../sim/physics';
import { TUNE, UNTUNED, type Tune } from '../config/upgrades';
import { Kit, hullOutline } from './kit';
import { EXTRAS } from './tuned';

export const PAINT = {
  amber: 0xf59a0c, amberDark: 0xb86a06, ivory: 0xf6ecd2, rubber: 0x17181a, hub: 0x9aa3a8,
  steel: 0x8d969b, darkSteel: 0x3c4348, edge: 0xdfe6e8, soot: 0x24282b,
  mend: 0x4fd08a, enemy: 0x3a3236, enemyPlate: 0xc4261a, enemyDark: 0x6e130d, bone: 0xe8d8bd,
};

const WHEEL_RADIUS = 0.37;

export interface PartModel {
  fitting: Fitting;
  group: THREE.Group;
  /** Turns on the spot while running. Saws only. */
  spinner: THREE.Object3D | null;
  /** Sweeping arm, turret or ram: whatever this part moves. */
  mover: THREE.Object3D | null;
  barrel: THREE.Object3D | null;
  /** How far a sweeping arm is drawn at full stretch. */
  reach: number;
  material: THREE.MeshStandardMaterial;
  /** Bracket-like frame that marks a breakable part. */
  frame: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
}

export interface RobotModel {
  parts: PartModel[];
  root: THREE.Group;
  /** Leans and jolts without moving the wheels. */
  body: THREE.Group;
  wheels: { mesh: THREE.Mesh; front: boolean }[];
  material: THREE.MeshStandardMaterial;
  exhausts: THREE.Vector3[];
  wheelRadius: number;
}

const cache = new Map<string, THREE.BufferGeometry>();
function shared(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

/** Stock gear wears the rig's own colours. Salvage keeps the wreck's. */
interface Livery { key: string; accent: number; dark: number; pale: number }
const OWN: Livery = { key: 'own', accent: PAINT.amber, dark: PAINT.amberDark, pale: PAINT.ivory };
const TAKEN: Livery = { key: 'taken', accent: PAINT.enemyPlate, dark: PAINT.enemyDark, pale: PAINT.bone };

const glow = new THREE.MeshBasicMaterial({ vertexColors: true });

function wheelGeometry(width: number): THREE.BufferGeometry {
  return shared(`wheel${width}`, () => {
    const k = new Kit();
    const side: [number, number, number] = [0, 0, Math.PI / 2];
    k.cyl(WHEEL_RADIUS, WHEEL_RADIUS, width, PAINT.rubber, { rot: side }, 14);
    k.cyl(0.2, 0.2, width + 0.05, PAINT.hub, { rot: side }, 8);
    k.cyl(0.08, 0.08, width + 0.12, PAINT.darkSteel, { rot: side }, 6);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      k.box([width + 0.02, 0.08, 0.1], 0x2a2c2f, {
        at: [0, Math.cos(a) * WHEEL_RADIUS, Math.sin(a) * WHEEL_RADIUS], rot: [a, 0, 0],
      });
    }
    return k.build();
  });
}

type Tyre = 'plain' | 'grips' | 'drifters' | 'tracks';

function tyreGeometry(kind: Tyre, width: number): THREE.BufferGeometry {
  if (kind === 'plain' || kind === 'tracks') return wheelGeometry(kind === 'tracks' ? 0.2 : width);
  return shared(`${kind}${width}`, () => {
    const k = new Kit();
    const side: [number, number, number] = [0, 0, Math.PI / 2];
    const w = kind === 'grips' ? width * 1.3 : width * 0.85;
    k.cyl(WHEEL_RADIUS, WHEEL_RADIUS, w, PAINT.rubber, { rot: side }, kind === 'grips' ? 12 : 20);
    k.cyl(kind === 'grips' ? 0.18 : 0.26, kind === 'grips' ? 0.18 : 0.26, w + 0.05, kind === 'grips' ? PAINT.amber : PAINT.ivory, { rot: side }, 8);
    k.cyl(0.08, 0.08, w + 0.12, PAINT.darkSteel, { rot: side }, 6);
    if (kind === 'grips') {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = (i % 2 ? 1 : -1) * w * 0.26;
        k.box([w * 0.5, 0.14, 0.11], 0x33363a, { at: [x, Math.cos(a) * WHEEL_RADIUS, Math.sin(a) * WHEEL_RADIUS], rot: [a, 0, 0] });
      }
    }
    return k.build();
  });
}

/** One crawler belt, drawn round the wheels of one side. */
function beltGeometry(axle: number): THREE.BufferGeometry {
  return shared(`belt${axle}`, () => {
    const k = new Kit();
    const r = WHEEL_RADIUS + 0.05;
    for (const y of [0.03, r * 2 - 0.05]) k.box([0.46, 0.07, axle * 2], PAINT.rubber, { at: [0, y, 0] });
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) / 6) * Math.PI;
        k.box([0.46, 0.07, 0.25], PAINT.rubber, { at: [0, r + Math.cos(a) * r, s * (axle + Math.sin(a) * r)], rot: [s * a, 0, 0] });
      }
    }
    for (let i = 0; i < 9; i++) {
      const z = -axle + (i / 8) * axle * 2;
      for (const y of [0.0, r * 2]) k.box([0.5, 0.06, 0.08], 0x33363a, { at: [0, y, z] });
    }
    k.box([0.16, 0.2, axle * 1.5], PAINT.amberDark, { at: [0, r, 0] });
    return k.build();
  });
}

/** Rear pipes, side brackets and bolts common to every chassis. */
function fittings(k: Kit, hx: number, back: number, paint: number): void {
  const pipe: [number, number, number] = [-1.15, 0, 0];
  for (const s of [-1, 1]) {
    k.cyl(0.1, 0.12, 0.62, PAINT.steel, { at: [s * 0.34, 0.74, -back - 0.02], rot: pipe }, 8);
    k.cyl(0.075, 0.075, 0.64, 0x0b0c0d, { at: [s * 0.34, 0.745, -back - 0.03], rot: pipe }, 8);
  }
  k.pair([0.12, 0.2, 0.42], PAINT.darkSteel, { at: [hx + 0.03, 0.56, 0] });
  k.pair([0.16, 0.08, 0.14], PAINT.steel, { at: [hx + 0.05, 0.6, 0.12] });
  k.pair([0.16, 0.08, 0.14], PAINT.steel, { at: [hx + 0.05, 0.6, -0.12] });
  for (const s of [-1, 1]) {
    for (const z of [-0.95, -0.45, 0.4]) {
      k.cyl(0.035, 0.035, 0.05, paint, { at: [s * (hx - 0.2), 0.87, z] }, 6);
    }
  }
}

function fenders(k: Kit, hx: number, axle: number, color: number): void {
  for (const z of [axle, -axle]) {
    k.pair([0.42, 0.07, 0.86], color, { at: [hx - 0.06, 0.8, z] });
    k.pair([0.42, 0.07, 0.26], color, { at: [hx - 0.06, 0.73, z + 0.5], rot: [0.55, 0, 0] });
    k.pair([0.42, 0.07, 0.26], color, { at: [hx - 0.06, 0.73, z - 0.5], rot: [-0.55, 0, 0] });
  }
}

function gladiatorBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.72, 1.2, 1.15, 0.5, 0.52, 0.32), 0.26, 0.78, 0.06, PAINT.amber);
  k.slab(hullOutline(0.52, 0.62, 0.9, 0.36, 0.4, 0.2), 0.78, 0.96, 0.08, PAINT.amberDark);
  k.box([0.24, 0.03, 0.62], PAINT.ivory, { at: [0, 0.8, 0.88] });
  k.box([1.24, 0.2, 0.14], PAINT.steel, { at: [0, 0.42, 1.18] });
  k.pair([0.1, 0.3, 0.2], PAINT.darkSteel, { at: [0.5, 0.42, 1.2] });
  k.cyl(0.42, 0.46, 0.12, PAINT.darkSteel, { at: [0, 1.0, 0] }, 14);
  fenders(k, 0.86, 0.72, PAINT.amber);
  fittings(k, 0.72, 1.1, PAINT.steel);
  return k.build();
}

function bladeGeometry(c: Livery): THREE.BufferGeometry {
  const k = new Kit();
  const r = BLADE.reach;
  k.cyl(0.32, 0.32, 0.2, PAINT.steel, {}, 12);
  k.cyl(0.13, 0.13, 0.3, c.pale, {}, 6);
  k.box([0.26, 0.14, 1.5], PAINT.darkSteel, { at: [0, 0, 0.95] });
  k.box([0.12, 0.17, 1.2], c.accent, { at: [0, 0, 0.9] });
  // Hooked cutter: thick spine, bright leading edge on the side it sweeps toward.
  k.slab([[0.26, r - 0.55], [0.3, 1.45], [-0.22, 1.35], [-0.2, r - 0.5], [0.02, r]].map(([x, z]) => [x!, z!]) as [number, number][],
    -0.06, 0.06, 0.02, PAINT.steel);
  k.slab([[0.48, r - 0.72], [0.4, 1.5], [0.24, 1.45], [0.2, r - 0.5], [0.04, r]] as [number, number][],
    -0.035, 0.035, 0, PAINT.edge);
  return k.build();
}

function juggernautBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.8, 1.1, 1.25, 0.66, 0.62, 0.24), 0.24, 0.86, 0.05, PAINT.amber);
  k.slab(hullOutline(0.6, 0.4, 1.0, 0.5, 0.5, 0.14), 0.86, 1.12, 0.1, PAINT.amberDark);
  k.box([0.28, 0.03, 0.6], PAINT.ivory, { at: [0, 0.885, 0.72] });
  // Bolted armour skirts and a heavy plough.
  k.pair([0.14, 0.44, 1.0], PAINT.darkSteel, { at: [1.0, 0.62, 0], rot: [0, 0, -0.12] });
  k.pair([0.17, 0.1, 0.84], PAINT.amber, { at: [1.02, 0.7, 0], rot: [0, 0, -0.12] });
  k.box([1.76, 0.5, 0.18], PAINT.darkSteel, { at: [0, 0.46, 1.16], rot: [-0.18, 0, 0] });
  k.box([1.76, 0.1, 0.2], PAINT.ivory, { at: [0, 0.68, 1.13], rot: [-0.18, 0, 0] });
  fenders(k, 0.94, 0.74, PAINT.amber);
  fittings(k, 0.8, 1.2, PAINT.steel);
  return k.build();
}

function gunnerBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.6, 1.15, 1.05, 0.26, 0.42, 0.55), 0.26, 0.7, 0.05, PAINT.amber);
  k.slab(hullOutline(0.42, 0.45, 0.8, 0.3, 0.34, 0.16), 0.7, 0.88, 0.06, PAINT.amberDark);
  k.box([0.2, 0.03, 0.66], PAINT.ivory, { at: [0, 0.72, 0.76] });
  k.box([0.62, 0.14, 0.12], PAINT.steel, { at: [0, 0.4, 1.14] });
  // Outrigger arms and a tail spoiler keep the light chassis distinct.
  for (const z of [0.72, -0.72]) k.pair([0.34, 0.1, 0.14], PAINT.darkSteel, { at: [0.62, 0.42, z] });
  k.box([1.2, 0.05, 0.28], PAINT.amber, { at: [0, 1.0, -1.02], rot: [0.2, 0, 0] });
  k.pair([0.06, 0.26, 0.2], PAINT.darkSteel, { at: [0.46, 0.86, -1.0] });
  k.cyl(0.38, 0.42, 0.1, PAINT.darkSteel, { at: [0, 0.92, 0] }, 14);
  fittings(k, 0.6, 1.0, PAINT.steel);
  return k.build();
}

/** Low and pointed, with a split tail over the mine rack. */
function magpieBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.56, 1.1, 0.95, 0.18, 0.4, 0.75), 0.24, 0.62, 0.05, PAINT.amber);
  k.slab(hullOutline(0.36, 0.5, 0.7, 0.16, 0.26, 0.3), 0.62, 0.82, 0.07, PAINT.soot);
  k.box([0.16, 0.03, 0.6], PAINT.ivory, { at: [0, 0.64, 0.78] });
  k.pair([0.3, 0.1, 0.9], PAINT.soot, { at: [0.62, 0.6, -0.1], rot: [0, 0, -0.16] });
  k.pair([0.32, 0.04, 0.3], PAINT.ivory, { at: [0.63, 0.67, 0.12], rot: [0, 0, -0.16] });
  k.pair([0.07, 0.44, 0.42], PAINT.amber, { at: [0.52, 0.86, -0.8], rot: [0.25, 0, -0.35] });
  k.pair([0.08, 0.12, 0.3], PAINT.ivory, { at: [0.6, 1.06, -0.86], rot: [0.25, 0, -0.35] });
  k.cyl(0.32, 0.36, 0.1, PAINT.darkSteel, { at: [0, 0.86, 0] }, 14);
  fittings(k, 0.56, 0.86, PAINT.steel);
  return k.build();
}

function turretGeometry(c: Livery): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.34, 0.36, 0.42, 0.2, 0.24, 0.16), -0.02, 0.3, 0.07, c.accent);
  k.box([0.2, 0.16, 0.34], PAINT.darkSteel, { at: [-0.4, 0.14, -0.04] });
  k.box([0.12, 0.05, 0.5], c.pale, { at: [0, 0.31, -0.02] });
  return k.build();
}

function barrelGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  const fwd: [number, number, number] = [Math.PI / 2, 0, 0];
  k.cyl(0.09, 0.11, 1.0, PAINT.steel, { at: [0, 0.14, 0.72], rot: fwd }, 10);
  k.cyl(0.15, 0.15, 0.24, PAINT.darkSteel, { at: [0, 0.14, 1.2], rot: fwd }, 10);
  k.cyl(0.14, 0.14, 0.2, PAINT.darkSteel, { at: [0, 0.14, 0.42], rot: fwd }, 10);
  return k.build();
}

function rammerBody(): THREE.BufferGeometry {
  const k = new Kit();
  // Wide-shouldered wedge: heavy at the front, pinched at the back.
  k.slab([[0.86, 1.05], [0.86, 0.35], [0.52, -1.15], [-0.52, -1.15], [-0.86, 0.35], [-0.86, 1.05]], 0.24, 0.8, 0.07, PAINT.enemy);
  k.slab([[0.58, 0.5], [0.58, 0.1], [0.34, -0.95], [-0.34, -0.95], [-0.58, 0.1], [-0.58, 0.5]], 0.8, 1.14, 0.12, PAINT.enemyPlate);
  // Hazard chevrons, readable from the fixed camera.
  for (const [i, z] of [0.98, 0.74].entries()) {
    const c = i ? PAINT.bone : PAINT.enemyPlate;
    k.pair([0.5, 0.04, 0.15], c, { at: [0.29, 0.81, z - 0.1], rot: [0, 0.55, 0] });
  }
  k.box([1.96, 0.42, 0.2], PAINT.enemyDark, { at: [0, 0.46, 1.1], rot: [-0.25, 0, 0] });
  k.box([1.96, 0.1, 0.22], PAINT.enemyPlate, { at: [0, 0.64, 1.06], rot: [-0.25, 0, 0] });
  // A tall tail fin.
  k.box([0.1, 0.55, 0.62], PAINT.enemyPlate, { at: [0, 1.22, -0.86], rot: [0.3, 0, 0] });
  k.pair([0.34, 0.08, 0.8], PAINT.enemyDark, { at: [0.84, 0.82, -0.7] });
  fittings(k, 0.6, 1.1, PAINT.bone);
  return k.build();
}

/** Low, narrow and lopsided: everything hangs off the right-hand side. */
function sidewinderBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.62, 1.2, 1.25, 0.34, 0.4, 0.5), 0.26, 0.7, 0.06, PAINT.enemy);
  k.slab([[0.1, 0.75], [0.1, -1.0], [-0.52, -0.8], [-0.52, 0.45]], 0.7, 1.0, 0.1, PAINT.enemyPlate);
  // Bare left flank with a pale stripe: the safe side reads as unarmed.
  k.box([0.16, 0.05, 1.7], PAINT.bone, { at: [0.42, 0.72, -0.1] });
  // Saw gantry on the right.
  k.box([0.3, 0.22, 0.9], PAINT.enemyDark, { at: [-0.72, 0.84, 0] });
  k.box([0.14, 0.14, 1.9], PAINT.darkSteel, { at: [-0.5, 1.06, -0.05] });
  k.cyl(0.07, 0.07, 1.5, PAINT.bone, { at: [0.36, 1.3, -0.9], rot: [-0.35, 0, 0] }, 6);
  k.box([0.5, 0.05, 0.3], PAINT.enemyPlate, { at: [0.36, 1.05, -1.05], rot: [0.2, 0, 0] });
  for (const z of [0.72, -0.72]) k.pair([0.3, 0.1, 0.14], PAINT.darkSteel, { at: [0.64, 0.42, z] });
  fittings(k, 0.6, 1.15, PAINT.bone);
  return k.build();
}

/** The Rammer's big brother: slab-sided, armoured cab, twin stacks. */
function maulerBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab([[1.0, 1.25], [1.0, 0.1], [0.72, -1.3], [-0.72, -1.3], [-1.0, 0.1], [-1.0, 1.25]], 0.26, 0.98, 0.06, PAINT.enemy);
  k.slab([[0.72, 0.62], [0.72, -0.6], [0.5, -1.0], [-0.5, -1.0], [-0.72, -0.6], [-0.72, 0.62]], 0.98, 1.5, 0.12, PAINT.enemyDark);
  for (const [i, z] of [1.12, 0.86].entries()) {
    const c = i ? PAINT.bone : PAINT.enemyPlate;
    k.pair([0.58, 0.05, 0.17], c, { at: [0.33, 0.99, z - 0.1], rot: [0, 0.55, 0] });
  }
  k.box([1.3, 0.06, 0.24], PAINT.enemyPlate, { at: [0, 1.52, 0.2] });
  k.box([1.3, 0.06, 0.24], PAINT.bone, { at: [0, 1.52, -0.2] });
  k.box([2.2, 0.62, 0.22], PAINT.enemyDark, { at: [0, 0.58, 1.25], rot: [-0.2, 0, 0] });
  k.box([2.2, 0.12, 0.24], PAINT.enemyPlate, { at: [0, 0.86, 1.2], rot: [-0.2, 0, 0] });
  k.pair([0.2, 0.6, 1.5], PAINT.enemyPlate, { at: [1.08, 0.74, -0.1], rot: [0, 0, -0.1] });
  for (const s of [-1, 1]) k.cyl(0.12, 0.14, 0.9, PAINT.steel, { at: [s * 0.62, 1.55, -0.95] }, 8);
  fittings(k, 0.9, 1.25, PAINT.bone);
  return k.build();
}

/** Long and lean, with the gun platform on its left and a tall sight mast. */
function marksmanBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.6, 1.2, 1.2, 0.22, 0.5, 0.5), 0.26, 0.72, 0.06, PAINT.enemy);
  k.slab([[0.5, 0.5], [0.5, -0.6], [-0.06, -0.7], [-0.06, 0.6]], 0.72, 0.86, 0.05, PAINT.enemyPlate);
  k.slab([[-0.14, 0.4], [-0.14, -0.9], [-0.5, -0.8], [-0.5, 0.2]], 0.72, 1.06, 0.1, PAINT.enemyDark);
  k.cyl(0.05, 0.07, 1.1, PAINT.steel, { at: [-0.3, 1.5, -0.5] }, 6);
  k.box([0.36, 0.2, 0.2], PAINT.bone, { at: [-0.22, 2.05, -0.5] });
  k.box([0.16, 0.04, 1.2], PAINT.bone, { at: [0.2, 0.88, 0.0] });
  for (const z of [0.72, -0.72]) k.pair([0.34, 0.1, 0.14], PAINT.darkSteel, { at: [0.62, 0.42, z] });
  fittings(k, 0.58, 1.1, PAINT.bone);
  return k.build();
}

function droneBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.46, 0.82, 0.8, 0.2, 0.3, 0.3), 0.22, 0.58, 0.05, PAINT.enemyPlate);
  k.slab(hullOutline(0.3, 0.3, 0.55, 0.16, 0.2, 0.12), 0.58, 0.82, 0.1, PAINT.enemy);
  k.box([0.14, 0.03, 0.42], PAINT.bone, { at: [0, 0.6, 0.5] });
  k.cyl(0.03, 0.03, 0.7, PAINT.steel, { at: [0.18, 1.1, -0.5], rot: [-0.25, 0, 0] }, 5);
  k.cyl(0.07, 0.07, 0.1, PAINT.bone, { at: [0.18, 1.45, -0.59] }, 6);
  for (const z of [0.52, -0.52]) k.pair([0.24, 0.08, 0.1], PAINT.darkSteel, { at: [0.46, 0.36, z] });
  return k.build();
}

/** A low van in delivery white, its bed left open for the cargo. */
function courierBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.6, 1.15, 1.15, 0.4, 0.44, 0.3), 0.24, 0.72, 0.05, PAINT.bone);
  k.slab([[0.5, 0.85], [0.56, 0.1], [-0.56, 0.1], [-0.5, 0.85]], 0.72, 1.12, 0.1, PAINT.enemy);
  k.box([0.8, 0.2, 0.04], 0x1b2227, { at: [0, 0.96, 0.8], rot: [-0.25, 0, 0] });
  k.box([1.14, 0.08, 0.9], PAINT.darkSteel, { at: [0, 0.76, -0.55] });
  k.pair([0.08, 0.22, 0.9], PAINT.enemy, { at: [0.56, 0.86, -0.55] });
  k.box([1.3, 0.1, 0.16], PAINT.enemyDark, { at: [0, 0.5, 1.12] });
  k.pair([0.03, 0.2, 0.7], PAINT.enemy, { at: [0.62, 0.5, 0.1] });
  fittings(k, 0.6, 0.9, PAINT.bone);
  return k.build();
}

/** Squat and square with a boxing-glove front end. */
function bruiserBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab([[0.92, 1.0], [0.92, -0.9], [0.7, -1.2], [-0.7, -1.2], [-0.92, -0.9], [-0.92, 1.0]], 0.24, 0.88, 0.05, PAINT.enemy);
  k.slab([[0.6, 0.2], [0.6, -0.8], [-0.6, -0.8], [-0.6, 0.2]], 0.88, 1.24, 0.1, PAINT.enemyPlate);
  k.pair([0.24, 0.3, 1.3], PAINT.enemyDark, { at: [0.72, 1.0, 0.1] });
  k.pair([0.26, 0.08, 0.5], PAINT.bone, { at: [0.72, 1.17, 0.5] });
  for (const s of [-1, 1]) k.cyl(0.14, 0.14, 1.0, PAINT.steel, { at: [s * 0.34, 0.98, 0.5], rot: [Math.PI / 2, 0, 0] }, 8);
  k.box([1.5, 0.1, 0.2], PAINT.bone, { at: [0, 1.26, -0.62] });
  fittings(k, 0.8, 1.15, PAINT.bone);
  return k.build();
}

/** A rolling shield: huge pale plough in front, bare machinery behind. */
function bulwarkBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab([[0.9, 1.1], [0.9, -0.2], [0.6, -1.3], [-0.6, -1.3], [-0.9, -0.2], [-0.9, 1.1]], 0.26, 0.86, 0.05, PAINT.enemy);
  k.box([2.5, 1.0, 0.2], PAINT.steel, { at: [0, 0.78, 1.18], rot: [-0.16, 0, 0] });
  k.box([2.5, 0.14, 0.24], PAINT.enemyPlate, { at: [0, 1.26, 1.1], rot: [-0.16, 0, 0] });
  k.pair([0.2, 0.9, 0.7], PAINT.steel, { at: [1.18, 0.74, 0.84], rot: [0, 0.35, 0] });
  for (const x of [-0.8, 0, 0.8]) k.box([0.22, 0.7, 0.06], PAINT.bone, { at: [x, 0.8, 1.3], rot: [-0.16, 0, 0] });
  // Exposed engine block: the obvious place to hit.
  k.box([0.8, 0.4, 0.7], PAINT.darkSteel, { at: [0, 1.0, -0.7] });
  for (const z of [-0.95, -0.7, -0.45]) k.box([0.9, 0.12, 0.1], 0xff7a1f, { at: [0, 1.16, z] });
  k.slab([[0.5, 0.7], [0.5, 0.0], [-0.5, 0.0], [-0.5, 0.7]], 0.86, 1.3, 0.1, PAINT.enemyDark);
  fittings(k, 0.8, 1.25, PAINT.bone);
  return k.build();
}

/** The boss: a wide-mouthed scrap eater with a hopper on its back. */
function harvesterBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab([[1.1, 1.2], [1.1, -1.1], [0.8, -1.5], [-0.8, -1.5], [-1.1, -1.1], [-1.1, 1.2]], 0.26, 1.0, 0.05, PAINT.enemy);
  k.slab([[0.95, 0.2], [0.95, -1.3], [-0.95, -1.3], [-0.95, 0.2]], 1.0, 1.9, -0.18, PAINT.enemyDark);
  k.box([1.7, 0.1, 1.2], 0x1a1a1c, { at: [0, 1.86, -0.55] });
  for (const [x, z, r] of [[-0.5, -0.3, 0.4], [0.3, -0.7, 1.1], [0.55, -0.25, 2.0], [-0.3, -0.85, 0.2]] as const) {
    k.box([0.5, 0.3, 0.36], x > 0 ? PAINT.amber : PAINT.steel, { at: [x, 1.96, z], rot: [r * 0.3, r, 0.3] });
  }
  // Jaws either side of the drum.
  k.pair([0.22, 1.0, 1.0], PAINT.enemyPlate, { at: [1.2, 0.75, 1.55], rot: [0, 0.12, 0] });
  k.box([2.5, 0.22, 0.5], PAINT.enemyPlate, { at: [0, 1.36, 1.3], rot: [0.35, 0, 0] });
  for (let i = -2; i <= 2; i++) k.box([0.24, 0.24, 0.06], i % 2 ? PAINT.bone : 0x1d2022, { at: [i * 0.46, 1.42, 1.56], rot: [0.35, 0, 0] });
  k.slab([[0.5, 1.0], [0.5, 0.4], [-0.5, 0.4], [-0.5, 1.0]], 1.0, 1.7, 0.12, PAINT.enemy);
  for (const s of [-1, 1]) k.cyl(0.13, 0.16, 1.1, PAINT.steel, { at: [s * 0.75, 2.2, -1.25] }, 8);
  fittings(k, 1.05, 1.45, PAINT.bone);
  return k.build();
}

/** Nozzle forward, fuel tanks behind: the end to avoid is the one that glows. */
function torchBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab([[0.7, 1.15], [0.86, 0.5], [0.86, -0.9], [0.6, -1.15], [-0.6, -1.15], [-0.86, -0.9], [-0.86, 0.5], [-0.7, 1.15]], 0.26, 0.76, 0.05, PAINT.enemy);
  k.slab([[0.44, 0.9], [0.56, 0.1], [-0.56, 0.1], [-0.44, 0.9]], 0.76, 1.08, 0.12, PAINT.enemyPlate);
  for (const s of [-1, 1]) {
    k.cyl(0.29, 0.29, 1.15, 0xd96a1a, { at: [s * 0.34, 1.02, -0.5], rot: [Math.PI / 2, 0, 0] }, 10);
    for (const z of [-0.85, -0.15]) k.cyl(0.31, 0.31, 0.1, PAINT.bone, { at: [s * 0.34, 1.02, z], rot: [Math.PI / 2, 0, 0] }, 10);
  }
  k.box([0.12, 0.12, 0.9], PAINT.steel, { at: [0, 1.2, 0.2] });
  for (const z of [0.72, -0.72]) k.pair([0.3, 0.1, 0.14], PAINT.darkSteel, { at: [0.68, 0.42, z] });
  fittings(k, 0.7, 1.1, PAINT.bone);
  return k.build();
}

/** Pale workshop truck with a green cross: worth telling apart from everything that bites. */
function welderBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.58, 1.05, 1.0, 0.36, 0.44, 0.3), 0.26, 0.72, 0.05, PAINT.enemy);
  k.slab([[0.5, 0.45], [0.5, -0.75], [-0.5, -0.75], [-0.5, 0.45]], 0.72, 1.2, 0.07, PAINT.bone);
  k.box([0.62, 0.05, 0.2], PAINT.mend, { at: [0, 1.22, -0.15] });
  k.box([0.2, 0.05, 0.62], PAINT.mend, { at: [0, 1.22, -0.15] });
  k.box([0.8, 0.06, 0.16], PAINT.enemyPlate, { at: [0, 0.75, 0.72] });
  for (const s of [-1, 1]) k.cyl(0.1, 0.1, 0.6, PAINT.mend, { at: [s * 0.62, 0.86, -0.4] }, 8);
  for (const z of [0.68, -0.68]) k.pair([0.3, 0.1, 0.14], PAINT.darkSteel, { at: [0.6, 0.42, z] });
  fittings(k, 0.58, 0.98, PAINT.bone);
  return k.build();
}

/** The second boss: a round turntable with a mast, and a chain off either side. */
function cycloneBody(): THREE.BufferGeometry {
  const k = new Kit();
  const ring = (r: number, n = 10): [number, number][] => Array.from({ length: n }, (_, i) => {
    const a = (-i / n) * Math.PI * 2;
    return [Math.sin(a) * r, Math.cos(a) * r];
  });
  k.slab(ring(1.24), 0.26, 0.84, 0.06, PAINT.enemy);
  k.slab(ring(0.98), 0.84, 1.1, 0.1, PAINT.enemyDark);
  // Spokes that make its turning obvious from above.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    k.box([0.18, 0.05, 0.6], i % 2 ? PAINT.bone : PAINT.enemyPlate, { at: [Math.sin(a) * 0.62, 1.12, Math.cos(a) * 0.62], rot: [0, a, 0] });
  }
  k.cyl(0.3, 0.42, 0.7, PAINT.steel, { at: [0, 1.4, 0] }, 10);
  k.cyl(0.46, 0.46, 0.16, PAINT.enemyPlate, { at: [0, 1.8, 0] }, 10);
  k.box([0.9, 0.34, 0.24], PAINT.enemyPlate, { at: [0, 0.6, 1.2], rot: [-0.2, 0, 0] });
  k.pair([0.22, 0.36, 0.26], PAINT.bone, { at: [0.3, 0.6, 1.24], rot: [-0.2, 0, 0] });
  fittings(k, 1.1, 1.25, PAINT.bone);
  return k.build();
}

/** A crawler crane: cab to one side, boom over the nose, a slab of counterweight behind. */
function craneBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(1.0, 1.4, 1.35, 0.62, 0.6, 0.3), 0.3, 0.8, 0.05, PAINT.enemyDark);
  k.cyl(0.86, 0.92, 0.18, PAINT.steel, { at: [0, 0.88, 0] }, 14);
  k.box([1.5, 0.66, 1.7], PAINT.enemy, { at: [0, 1.28, -0.15] });
  k.box([0.62, 0.6, 0.8], PAINT.enemyPlate, { at: [-0.5, 1.7, 0.42] });
  k.box([0.5, 0.3, 0.06], 0x9fd4e6, { at: [-0.5, 1.8, 0.84] });
  // The counterweight is what comes round when you hug it.
  k.box([1.8, 0.8, 0.5], 0x3a4247, { at: [0, 1.3, -1.2] });
  for (let i = -2; i <= 2; i++) k.box([0.22, 0.84, 0.04], i % 2 ? PAINT.bone : 0x1d2022, { at: [i * 0.36, 1.3, -1.47] });
  // Boom: two rails with cross struts, rising over the nose.
  const tilt = -0.62;
  const along = (d: number): [number, number] => [1.62 + d * Math.sin(-tilt), -0.2 + d * Math.cos(tilt)];
  for (const s of [-1, 1]) {
    const [y, z] = along(1.5);
    k.box([0.12, 0.14, 3.1], 0xd9a21b, { at: [0.25 + s * 0.2, y, z], rot: [tilt, 0, 0] });
  }
  for (let i = 0; i < 6; i++) {
    const [y, z] = along(0.3 + i * 0.5);
    k.box([0.44, 0.09, 0.09], i % 2 ? 0x1d2022 : 0xd9a21b, { at: [0.25, y, z], rot: [tilt, 0, 0] });
  }
  const [ty, tz] = along(3);
  k.cyl(0.16, 0.16, 0.34, PAINT.steel, { at: [0.25, ty, tz], rot: [0, 0, Math.PI / 2] }, 10);
  k.box([0.04, 1.1, 0.04], 0x1d2225, { at: [0.25, ty - 0.55, tz] });
  k.cyl(0.34, 0.4, 0.16, 0x2b3136, { at: [0.25, ty - 1.15, tz] }, 12);
  fittings(k, 1.0, 1.35, PAINT.bone);
  return k.build();
}

/** A long-nosed tractor with a bull bar. The fifth wheel shows once it has nothing left to pull. */
function roadtrainBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab([[0.9, 1.3], [1.0, 0.9], [1.0, -1.3], [-1.0, -1.3], [-1.0, 0.9], [-0.9, 1.3]], 0.3, 0.72, 0.05, PAINT.enemyDark);
  k.box([1.3, 0.62, 1.15], PAINT.enemy, { at: [0, 1.0, 0.68] });
  k.box([1.7, 1.0, 0.86], PAINT.enemy, { at: [0, 1.22, -0.3] });
  k.box([1.5, 0.36, 0.06], 0x9fd4e6, { at: [0, 1.46, 0.15], rot: [-0.14, 0, 0] });
  k.box([1.74, 0.12, 0.9], PAINT.enemyPlate, { at: [0, 1.76, -0.3] });
  for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) k.box([0.12, 0.44, 0.06], PAINT.bone, { at: [x, 0.98, 1.27] });
  for (const s of [-1, 1]) {
    k.cyl(0.1, 0.1, 1.5, PAINT.steel, { at: [s * 0.94, 1.5, -0.72] }, 8);
    k.box([0.26, 0.26, 0.8], 0x9aa5ab, { at: [s * 0.96, 0.52, -0.2] });
  }
  k.cyl(0.42, 0.42, 0.1, PAINT.steel, { at: [0, 0.78, -1.0] }, 12);
  k.box([1.9, 0.16, 0.12], PAINT.steel, { at: [0, 0.5, 1.4] });
  fittings(k, 0.95, 1.3, PAINT.bone);
  return k.build();
}

/** An armoured wagon on a bar, with room on its roof. */
function trailerBody(): THREE.BufferGeometry {
  const k = new Kit();
  k.box([1.8, 0.2, 2.3], PAINT.enemyDark, { at: [0, 0.42, 0] });
  k.box([1.7, 0.56, 2.2], PAINT.enemy, { at: [0, 0.8, 0] });
  for (const z of [-0.8, -0.27, 0.27, 0.8]) k.box([1.78, 0.5, 0.1], PAINT.enemyPlate, { at: [0, 0.82, z] });
  k.box([1.3, 0.05, 1.7], 0x2a2f33, { at: [0, 1.09, 0] });
  for (const s of [-1, 1]) k.box([0.1, 0.07, 2.1], PAINT.bone, { at: [s * 0.8, 1.1, 0] });
  // The bar it is pulled by.
  k.box([0.14, 0.1, 0.8], PAINT.steel, { at: [0, 0.42, 1.45] });
  k.pair([0.1, 0.1, 0.6], PAINT.steel, { at: [0.26, 0.42, 1.3], rot: [0, -0.5, 0] });
  return k.build();
}

const FORWARD: [number, number, number] = [Math.PI / 2, 0, 0];

/**
 * Fixed housings, authored facing +z, outward from their mount, with the hull
 * edge at z = 0. Roof parts sit on the deck at y = 0.
 */
const PART_BODIES: Record<PartId, (k: Kit, c: Livery) => void> = {
  spikes(k, c) {
    k.box([1.7, 0.16, 0.14], c.accent, { at: [0, 0.44, 0.04] });
    for (const x of [-0.7, -0.24, 0.24, 0.7]) k.cyl(0, 0.15, 0.6, c === OWN ? PAINT.edge : c.pale, { at: [x, 0.44, 0.34], rot: FORWARD }, 5);
  },
  saw(k, c) {
    k.box([0.26, 0.14, 0.42], c.accent, { at: [0, 0.98, 0.08] });
    k.box([0.5, 0.2, 0.2], PAINT.darkSteel, { at: [0, 0.84, -0.04] });
    k.cyl(0.13, 0.13, 0.16, c.pale, { at: [0, 0.96, 0.26] }, 8);
  },
  plate(k, c) {
    k.box([1.7, 0.66, 0.12], PAINT.steel, { at: [0, 0.62, 0.12], rot: [-0.1, 0, 0] });
    k.box([1.7, 0.1, 0.15], c.accent, { at: [0, 0.9, 0.1], rot: [-0.1, 0, 0] });
    for (const x of [-0.68, 0.68]) {
      for (const y of [0.44, 0.78]) k.cyl(0.06, 0.06, 0.08, c.pale, { at: [x, y, 0.2], rot: FORWARD }, 6);
    }
    k.box([0.3, 0.2, 0.2], PAINT.darkSteel, { at: [0, 0.6, 0] });
  },
  afterburner(k, c) {
    k.box([0.86, 0.34, 0.2], c.accent, { at: [0, 0.6, 0.04] });
    for (const x of [-0.24, 0.24]) {
      k.cyl(0.22, 0.16, 0.36, PAINT.steel, { at: [x, 0.6, 0.26], rot: FORWARD }, 10);
      k.cyl(0.17, 0.17, 0.38, 0xff7a1f, { at: [x, 0.6, 0.262], rot: FORWARD }, 10);
    }
  },
  // The arm itself turns, so only its bracket is fixed.
  swing(k, c) {
    k.box([0.5, 0.16, 0.2], PAINT.darkSteel, { at: [0, 0.8, -0.06] });
    k.box([0.3, 0.1, 0.24], c.accent, { at: [0, 0.9, -0.08] });
  },
  cannon(k) {
    k.cyl(0.3, 0.36, 0.14, PAINT.darkSteel, { at: [0, 0.02, 0] }, 12);
  },
  piston(k, c) {
    k.box([1.0, 0.4, 0.2], c.accent, { at: [0, 0.54, 0.02] });
    k.box([1.04, 0.1, 0.22], c.pale, { at: [0, 0.72, 0.02] });
    for (const x of [-0.3, 0.3]) k.cyl(0.13, 0.13, 0.34, PAINT.darkSteel, { at: [x, 0.52, 0.1], rot: FORWARD }, 8);
  },
  magnet(k, c) {
    k.cyl(0.2, 0.26, 0.24, PAINT.darkSteel, { at: [0, 0.08, 0] }, 10);
    // A horseshoe lying flat, so its shape reads from the fixed camera.
    k.box([0.86, 0.2, 0.26], c.accent, { at: [0, 0.3, -0.26] });
    k.pair([0.26, 0.2, 0.44], c.accent, { at: [0.3, 0.3, 0.06] });
    k.pair([0.26, 0.21, 0.2], PAINT.edge, { at: [0.3, 0.3, 0.36] });
    k.cyl(0.1, 0.1, 0.3, 0x5fb4ff, { at: [0, 0.3, -0.26] }, 8);
  },
  mines(k, c) {
    k.box([1.0, 0.1, 0.4], PAINT.darkSteel, { at: [0, 0.42, 0.16] });
    k.pair([0.08, 0.4, 0.4], c.accent, { at: [0.5, 0.56, 0.16] });
    for (const x of [-0.24, 0.24]) {
      k.cyl(0.2, 0.22, 0.13, PAINT.steel, { at: [x, 0.54, 0.18] }, 10);
      k.cyl(0.07, 0.07, 0.07, 0xff4a2a, { at: [x, 0.64, 0.18] }, 8);
    }
  },
  motor(k, c) {
    k.box([0.9, 0.5, 0.24], c.dark, { at: [0, 0.72, 0.02] });
    k.cyl(0.36, 0.36, 0.34, PAINT.steel, { at: [0, 0.76, 0.26], rot: FORWARD }, 12);
    k.cyl(0.24, 0.24, 0.38, 0xffb02e, { at: [0, 0.76, 0.27], rot: FORWARD }, 10);
    k.box([1.1, 0.12, 0.3], c.pale, { at: [0, 1.06, 0.1] });
  },
  flamer(k, c) {
    k.box([0.56, 0.3, 0.2], c.accent, { at: [0, 0.62, 0.04] });
    k.cyl(0.13, 0.2, 0.5, PAINT.darkSteel, { at: [0, 0.62, 0.32], rot: FORWARD }, 10);
    k.cyl(0.19, 0.15, 0.16, PAINT.steel, { at: [0, 0.62, 0.6], rot: FORWARD }, 10);
    k.cyl(0.1, 0.1, 0.18, 0xffb02e, { at: [0, 0.62, 0.62], rot: FORWARD }, 8);
    k.cyl(0.12, 0.12, 0.5, 0xd96a1a, { at: [0.26, 0.86, 0.04], rot: [0, 0, Math.PI / 2] }, 8);
    k.box([0.2, 0.08, 0.14], c.pale, { at: [-0.2, 0.8, 0.06] });
  },
  // The chain itself turns, so only its winch is fixed.
  flail(k, c) {
    k.box([0.7, 0.3, 0.22], c.accent, { at: [0, 0.6, 0.02] });
    k.cyl(0.16, 0.16, 0.5, PAINT.steel, { at: [0, 0.86, 0.02], rot: [0, 0, Math.PI / 2] }, 10);
    k.pair([0.1, 0.4, 0.2], c.pale, { at: [0.3, 0.78, 0.02] });
  },
  repair(k, c) {
    k.cyl(0.24, 0.3, 0.16, PAINT.darkSteel, { at: [0, 0.06, 0] }, 10);
    k.box([0.16, 0.66, 0.16], c.accent, { at: [0, 0.4, -0.1], rot: [-0.35, 0, 0] });
    k.box([0.13, 0.13, 0.6], c.pale, { at: [0, 0.74, 0.12], rot: [0.3, 0, 0] });
    k.pair([0.07, 0.24, 0.1], PAINT.steel, { at: [0.1, 0.56, 0.42] });
    k.cyl(0.11, 0.11, 0.14, PAINT.mend, { at: [0, 0.76, -0.2] }, 8);
  },
  rotor(k, c) {
    k.box([1.0, 0.44, 0.24], c.dark, { at: [0, 0.66, 0.04] });
    k.cyl(0.3, 0.34, 0.6, PAINT.steel, { at: [0, 0.86, 0.12] }, 12);
    k.cyl(0.2, 0.2, 0.14, 0xffb02e, { at: [0, 1.2, 0.12] }, 10);
    k.box([1.1, 0.1, 0.3], c.pale, { at: [0, 0.92, 0.04] });
  },
  hoist(k, c) {
    k.box([1.0, 0.5, 0.24], c.dark, { at: [0, 0.7, 0.02] });
    k.cyl(0.32, 0.32, 0.8, PAINT.steel, { at: [0, 0.82, 0.22], rot: [0, 0, Math.PI / 2] }, 12);
    for (const x of [-0.4, 0.4]) k.cyl(0.4, 0.4, 0.08, 0x5fb4ff, { at: [x, 0.82, 0.22], rot: [0, 0, Math.PI / 2] }, 12);
    k.box([0.9, 0.1, 0.3], c.pale, { at: [0, 1.16, 0.08] });
  },
  winch(k, c) {
    k.box([1.0, 0.5, 0.24], c.dark, { at: [0, 0.7, 0.02] });
    k.cyl(0.32, 0.32, 0.8, 0x8a6b3c, { at: [0, 0.82, 0.22], rot: [0, 0, Math.PI / 2] }, 12);
    for (const x of [-0.4, 0.4]) k.cyl(0.4, 0.4, 0.08, 0xffb02e, { at: [x, 0.82, 0.22], rot: [0, 0, Math.PI / 2] }, 12);
    k.box([0.9, 0.1, 0.3], c.pale, { at: [0, 1.16, 0.08] });
  },
  generator(k, c) {
    k.box([0.74, 0.34, 0.42], c.accent, { at: [0, 0.14, 0] });
    for (const x of [-0.22, 0, 0.22]) k.cyl(0.09, 0.09, 0.46, 0xc98a4b, { at: [x, 0.36, 0], rot: [Math.PI / 2, 0, 0] }, 8);
    k.box([0.5, 0.05, 0.05], 0x8fe6ff, { at: [0, 0.2, -0.22] });
  },
  turbo(k, c) {
    for (const x of [-0.22, 0.22]) {
      k.cyl(0.2, 0.13, 0.5, PAINT.steel, { at: [x, 0.24, 0.04], rot: [Math.PI / 2, 0, 0] }, 10);
      k.cyl(0.15, 0.15, 0.06, PAINT.soot, { at: [x, 0.24, 0.28], rot: [Math.PI / 2, 0, 0] }, 10);
    }
    k.box([0.3, 0.12, 0.3], c.accent, { at: [0, 0.1, 0] });
  },
  torque(k, c) {
    k.box([0.6, 0.3, 0.44], PAINT.darkSteel, { at: [0, 0.12, 0] });
    for (const z of [-0.14, 0, 0.14]) k.box([0.72, 0.36, 0.05], PAINT.steel, { at: [0, 0.16, z] });
    k.cyl(0.24, 0.24, 0.1, c.accent, { at: [0, 0.36, 0] }, 8);
  },
  /** Wheels are drawn with the chassis. */
  grips() {}, drifters() {}, tracks() {},
  drum(k) {
    k.pair([0.12, 0.7, 0.6], PAINT.darkSteel, { at: [1.06, 0.6, 0.14] });
  },
  coil(k, c) {
    k.cyl(0.28, 0.34, 0.14, c.accent, { at: [0, 0.04, 0] }, 10);
    k.cyl(0.1, 0.12, 0.7, PAINT.darkSteel, { at: [0, 0.42, 0] }, 8);
    for (const y of [0.24, 0.42, 0.6]) k.cyl(0.24, 0.24, 0.06, 0xc98a4b, { at: [0, y, 0] }, 12);
    k.cyl(0.2, 0.2, 0.2, 0x8fe6ff, { at: [0, 0.84, 0] }, 10);
  },
};

function ramGeometry(c: Livery): THREE.BufferGeometry {
  const k = new Kit();
  for (const x of [-0.3, 0.3]) k.cyl(0.07, 0.07, 0.9, PAINT.edge, { at: [x, 0.52, -0.2], rot: FORWARD }, 8);
  k.box([1.02, 0.46, 0.12], PAINT.steel, { at: [0, 0.54, 0.28] });
  k.box([0.7, 0.14, 0.14], c.pale, { at: [0, 0.54, 0.29] });
  return k.build();
}

/** Lies along its own y axis, which the holder turns sideways. */
function drumGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.36, 0.36, 2, PAINT.darkSteel, {}, 12);
  for (let i = 0; i < 20; i++) {
    const a = i * 2.4;
    k.box([0.16, 0.12, 0.2], i % 3 ? PAINT.edge : PAINT.enemyPlate, { at: [Math.sin(a) * 0.42, -0.9 + i * 0.095, Math.cos(a) * 0.42], rot: [0, a, 0] });
  }
  return k.build();
}

/** Chain from the middle of the robot, and the ball at its end. Both drawn at full stretch. */
export const FLAIL_REACH = 2.55;
function chainGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  for (let i = 0; i < 9; i++) {
    k.box(i % 2 ? [0.16, 0.05, 0.24] : [0.06, 0.14, 0.24], i % 2 ? PAINT.steel : PAINT.darkSteel, { at: [0, 0, 0.4 + i * 0.225] });
  }
  return k.build();
}
function ballGeometry(c: Livery): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.2, 0.33, 0.2, PAINT.darkSteel, { at: [0, 0.13, 0] }, 8);
  k.cyl(0.33, 0.2, 0.2, PAINT.darkSteel, { at: [0, -0.07, 0] }, 8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    k.cyl(0, 0.09, 0.26, c === OWN ? PAINT.edge : c.pale, { at: [Math.sin(a) * 0.4, 0.03, Math.cos(a) * 0.4], rot: [Math.PI / 2, 0, -a] }, 5);
  }
  k.cyl(0, 0.09, 0.24, c.accent, { at: [0, 0.34, 0] }, 5);
  return k.build();
}

function sawDisc(c: Livery): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.44, 0.44, 0.05, PAINT.steel, {}, 16);
  k.cyl(0.2, 0.2, 0.07, c.accent, {}, 8);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.box([0.14, 0.05, 0.14], PAINT.edge, { at: [Math.sin(a) * 0.46, 0, Math.cos(a) * 0.46], rot: [0, a + 0.7, 0] });
  }
  return k.build();
}

/** Top of each hull, where roof parts stand. */
const DECK: Record<RigId, number> = { gladiator: 1.02, juggernaut: 1.12, gunner: 0.98, magpie: 0.92, rammer: 1.14, sidewinder: 1.0, mauler: 1.5, marksman: 0.86, drone: 0.82, bruiser: 1.24, bulwark: 1.3, harvester: 1.9, torch: 1.08, welder: 1.2, cyclone: 1.9, courier: 1.14, crane: 1.9, roadtrain: 1.4, trailer: 1.12, champion: 1.02 };
/** Height at which every arm sweeps, and how far a side arm's pivot sits from the centre. */
export const ARM = { y: 1.12, sideOffset: 0.55 };

function buildPart(id: RigId, fitting: Fitting, livery: Livery, underArm: boolean, tune: Tune): PartModel {
  const { part, mount } = fitting;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.15 });
  const group = new THREE.Group();
  const o = mountOffset(RIGS[id], mount);
  const roof = mount === 'roof' || mount === 'engine';
  // A roof part stands clear of an arm that pivots beneath it.
  group.position.set(o.x, mount === 'engine' ? Math.min(0.86, DECK[id] - 0.12) : roof ? DECK[id] + (underArm ? 0.2 : 0) : 0, o.z);
  const add = (key: string, make: () => THREE.BufferGeometry, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(shared(`${key}-${livery.key}`, make), material);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  group.scale.setScalar(gearScale(RIGS[id]));
  /** Things that face outward turn with the mount. Things that aim or sweep do that themselves. */
  const fixed = new THREE.Group();
  fixed.rotation.y = MOUNT_YAW[mount];
  group.add(fixed);
  const housing = add(`part-${part}`, () => {
    const k = new Kit();
    PART_BODIES[part](k, livery);
    return k.build();
  }, fixed);

  let spinner: THREE.Object3D | null = null;
  let mover: THREE.Object3D | null = null;
  let barrel: THREE.Object3D | null = null;
  if (part === 'saw') {
    spinner = add('saw-disc', () => sawDisc(livery), fixed);
    spinner.position.set(0, 0.9, 0.26);
  } else if (part === 'drum') {
    const holder = new THREE.Group();
    holder.rotation.z = Math.PI / 2;
    holder.position.set(0, 0.56, 0.24);
    fixed.add(holder);
    spinner = add('drum-roll', drumGeometry, holder);
  } else if (part === 'piston') {
    mover = add('ram', () => ramGeometry(livery), fixed);
  } else if (part === 'swing') {
    mover = new THREE.Group();
    const side = MOUNT_YAW[mount] === 0 ? 0 : ARM.sideOffset;
    mover.position.set(o.nx * side - o.x, ARM.y, (mount === 'front' ? 0 : o.nz * side) - o.z);
    const blade = add('blade', () => bladeGeometry(livery), mover);
    // The cutting edge leads the sweep, and the right-hand arm sweeps the other way.
    if (mount === 'right') blade.scale.x = -1;
    group.add(mover);
  } else if (part === 'flail' || part === 'rotor') {
    mover = new THREE.Group();
    mover.position.set(-o.x, 0.98, -o.z);
    add('chain', chainGeometry, mover);
    barrel = add('ball', () => ballGeometry(livery), mover);
    group.add(mover);
  } else if (part === 'repair' && !roof) {
    housing.position.set(0, 0.62, -0.12);
  } else if (part === 'cannon') {
    mover = new THREE.Group();
    if (!roof) {
      housing.position.set(0, 0.86, -0.1);
      mover.position.set(-o.nx * 0.1, 0.9, 0);
      mover.scale.setScalar(0.85);
    }
    add('turret', () => turretGeometry(livery), mover);
    barrel = add('barrel', barrelGeometry, mover);
    group.add(mover);
  }

  const extras = EXTRAS[part];
  if (extras && tune !== UNTUNED) {
    const look = `${part}-${tune.level}-${tune.path}-${tune.tough}`;
    const bolt = (key: 'fixed' | 'moving', parent: THREE.Object3D | null) => {
      if (parent && extras[key](new Kit(), tune)) {
        const m = add(`${key}-${look}`, () => {
          const k = new Kit();
          extras[key](k, tune);
          return k.build();
        }, parent);
        if (key === 'moving' && mount === 'right' && part === 'swing') m.scale.x = -1;
      }
    };
    // On whatever carries the housing, wherever that stands.
    bolt('fixed', housing);
    bolt('moving', barrel ?? mover);
  }
  const reach = tune.path === 'long' ? TUNE.longReach : BLADE.reach;
  if (part === 'swing' && tune.path === 'long') mover!.children[0]!.scale.z = 0.88;

  const { half, depth } = PARTS[part].size;
  const flat = roof || part === 'swing';
  const box = shared(`frame-${part}-${roof}`, () => {
    const g = new THREE.BoxGeometry(half * 2 + 0.16, 0.86, depth + 0.2);
    const e = new THREE.EdgesGeometry(g);
    g.dispose();
    return e;
  });
  const frame = new THREE.LineSegments(box, new THREE.LineBasicMaterial({ color: 0x7ff0e0, transparent: true, depthTest: false }));
  frame.position.set(0, roof ? 0.3 : 0.62, flat ? 0 : depth / 2);
  frame.visible = false;
  frame.renderOrder = 5;
  fixed.add(frame);
  return { fitting, group, spinner, mover, barrel, reach, material, frame };
}

function lights(id: RigId): THREE.BufferGeometry {
  const k = new Kit();
  if (id === 'mauler') {
    k.pair([0.34, 0.09, 0.06], 0xff3b20, { at: [0.36, 1.28, 0.6], rot: [0, 0, 0.3] });
  } else if (id === 'sidewinder') {
    k.box([0.3, 0.08, 0.06], 0xff3b20, { at: [-0.22, 0.88, 0.62] });
  } else if (id === 'marksman') {
    k.box([0.2, 0.1, 0.06], 0xff3b20, { at: [-0.22, 2.06, -0.38] });
  } else if (id === 'drone') {
    k.box([0.26, 0.08, 0.05], 0xff3b20, { at: [0, 0.7, 0.26] });
  } else if (id === 'bruiser') {
    k.pair([0.3, 0.1, 0.06], 0xff3b20, { at: [0.3, 1.06, 0.2], rot: [0, 0, 0.3] });
  } else if (id === 'bulwark') {
    k.box([0.8, 0.09, 0.06], 0xff3b20, { at: [0, 1.16, 0.68] });
  } else if (id === 'torch') {
    k.pair([0.22, 0.08, 0.06], 0xffa02e, { at: [0.2, 0.92, 0.72], rot: [0, 0, 0.3] });
  } else if (id === 'welder') {
    k.box([0.6, 0.12, 0.06], 0x8ff0b8, { at: [0, 1.02, 0.44] });
  } else if (id === 'courier') {
    k.box([0.5, 0.1, 0.12], 0xffb52e, { at: [0, 1.2, 0.4] });
  } else if (id === 'cyclone') {
    k.box([0.7, 0.1, 0.06], 0xff3b20, { at: [0, 1.62, 0.42] });
  } else if (id === 'crane') {
    k.box([0.3, 0.1, 0.06], 0xff3b20, { at: [-0.5, 1.52, 0.85] });
    k.box([0.16, 0.12, 0.16], 0xffa02e, { at: [-0.5, 2.06, 0.3] });
  } else if (id === 'roadtrain') {
    k.pair([0.26, 0.14, 0.06], 0xff3b20, { at: [0.72, 0.96, 1.28] });
    for (const x of [-0.6, -0.2, 0.2, 0.6]) k.box([0.12, 0.08, 0.06], 0xffa02e, { at: [x, 1.86, 0.1] });
  } else if (id === 'trailer') {
    k.pair([0.2, 0.1, 0.05], 0xff3b20, { at: [0.6, 0.6, -1.13] });
  } else if (id === 'harvester') {
    k.pair([0.34, 0.14, 0.06], 0xff3b20, { at: [0.26, 1.46, 1.0], rot: [0, 0, 0.35] });
  } else if (id === 'rammer') {
    k.pair([0.26, 0.07, 0.06], 0xff3b20, { at: [0.3, 0.98, 0.42], rot: [0, 0, 0.35] });
    k.pair([0.16, 0.08, 0.05], 0xff3b20, { at: [0.36, 0.5, -1.17] });
  } else {
    const [x, z, back] = id === 'juggernaut' ? [0.5, 0.42, 1.27] : id === 'gunner' ? [0.24, 1.16, 1.07] : id === 'magpie' ? [0.2, 1.08, 0.97] : [0.4, 1.26, 1.17];
    k.pair([0.16, 0.09, 0.05], 0xfff2c4, { at: [x, id === 'juggernaut' ? 0.98 : 0.56, z] });
    k.pair([0.14, 0.07, 0.05], 0xff6a3a, { at: [0.4, 0.5, -back] });
  }
  return k.build();
}

const BODIES: Record<RigId, () => THREE.BufferGeometry> = {
  gladiator: gladiatorBody, juggernaut: juggernautBody, gunner: gunnerBody, magpie: magpieBody, rammer: rammerBody,
  sidewinder: sidewinderBody, mauler: maulerBody, marksman: marksmanBody, drone: droneBody,
  bruiser: bruiserBody, bulwark: bulwarkBody, harvester: harvesterBody, torch: torchBody, welder: welderBody, cyclone: cycloneBody, courier: courierBody,
  crane: craneBody, roadtrain: roadtrainBody, trailer: trailerBody, champion: gladiatorBody,
};

/** The last boss is your own machine in a colour you never painted it. */
function darken(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.getAttribute('color');
  for (let i = 0; i < c.count; i++) {
    const light = (c.getX(i) + c.getY(i) + c.getZ(i)) / 3;
    c.setXYZ(i, 0.05 + light * 0.75, light * 0.09, light * 0.14);
  }
  return g;
}

/** `stock` lists the parts that belong to this rig and so wear its colours. */
export function buildRobot(id: RigId, fittings: Fitting[] = [], stock: PartId[] = [], stolen: readonly Mount[] = [], tune: Tune = UNTUNED, rival = false): RobotModel {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.12 });
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const mesh = (key: string, make: () => THREE.BufferGeometry, parent: THREE.Object3D, mat: THREE.Material = material) => {
    const m = new THREE.Mesh(shared(key, make), mat);
    m.castShadow = mat === material;
    parent.add(m);
    return m;
  };
  if (rival) mesh(`${id}-dark`, () => darken(BODIES[id]()), body);
  else mesh(`${id}-body`, BODIES[id], body);
  mesh(`${id}-lights`, () => lights(id), body, glow);

  const width = RIGS[id].mass >= 14 ? 0.42 : RIGS[id].mass <= 9 ? 0.28 : 0.34;
  const track = {
    gladiator: 0.88, juggernaut: 0.94, gunner: 0.86, magpie: 0.8, rammer: 0.9, sidewinder: 0.84, mauler: 1.0,
    marksman: 0.84, drone: 0.58, bruiser: 0.94, bulwark: 0.98, harvester: 1.18, torch: 0.9, welder: 0.8, cyclone: 1.1, courier: 0.8, crane: 1.14, roadtrain: 1.0, trailer: 0.92, champion: 0.88,
  }[id];
  const axle = id === 'drone' ? 0.5 : id === 'harvester' ? 0.9 : 0.72;
  const wheel = id === 'drone' ? 0.75 : id === 'harvester' ? 1.25 : 1;
  const radius = WHEEL_RADIUS * wheel;
  const wheels: RobotModel['wheels'] = [];
  const fitted = fittings.find((f) => f.mount === 'wheels')?.part as Exclude<Tyre, 'plain'> | undefined;
  const tyre: Tyre = fitted ?? 'plain';
  if (tyre === 'tracks' || id === 'crane') {
    for (const s of [-1, 1]) {
      const belt = mesh('belt', () => beltGeometry(axle), root);
      belt.position.set(s * track, 0, 0);
    }
  }
  for (const front of [true, false]) {
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(tyreGeometry(tyre, width), material);
      w.castShadow = true;
      w.rotation.order = 'YXZ';
      w.position.set(s * (id === 'rammer' && !front ? 0.78 : track), radius, front ? axle : -axle);
      w.scale.setScalar(wheel);
      root.add(w);
      wheels.push({ mesh: w, front: front && tyre !== 'tracks' });
    }
  }

  const arm = fittings.some((f) => f.part === 'swing');
  const parts = fittings.filter((f) => f.mount !== 'wheels').map((f) => buildPart(id, f, stock.includes(f.part) || stolen.includes(f.mount) ? OWN : TAKEN, arm, stock.includes(f.part) && EXTRAS[f.part] ? tune : UNTUNED));
  // Arms stay level with the floor. Everything else leans with the hull.
  for (const p of parts) (['swing', 'flail', 'rotor'].includes(p.fitting.part) ? root : body).add(p.group);
  const back = RIGS[id].half.z + 0.12;
  return {
    parts, root, body, wheels, material, wheelRadius: radius,
    exhausts: [new THREE.Vector3(0.34, 0.85, -back), new THREE.Vector3(-0.34, 0.85, -back)],
  };
}
