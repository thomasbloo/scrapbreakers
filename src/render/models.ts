import * as THREE from 'three';
import { BLADE, type RigId } from '../config/tuning';
import { Kit, hullOutline } from './kit';

export const PAINT = {
  amber: 0xf59a0c, amberDark: 0xb86a06, ivory: 0xf6ecd2, rubber: 0x17181a, hub: 0x9aa3a8,
  steel: 0x8d969b, darkSteel: 0x3c4348, edge: 0xdfe6e8, soot: 0x24282b,
  enemy: 0x3a3236, enemyPlate: 0xc4261a, enemyDark: 0x6e130d, bone: 0xe8d8bd,
};

const WHEEL_RADIUS = 0.37;

export interface RobotModel {
  root: THREE.Group;
  /** Leans and jolts without moving the wheels. */
  body: THREE.Group;
  wheels: { mesh: THREE.Mesh; front: boolean }[];
  blade: THREE.Group | null;
  turret: THREE.Group | null;
  barrel: THREE.Mesh | null;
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

function bladeGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  const r = BLADE.reach;
  k.cyl(0.32, 0.32, 0.2, PAINT.steel, {}, 12);
  k.cyl(0.13, 0.13, 0.3, PAINT.ivory, {}, 6);
  k.box([0.26, 0.14, 1.5], PAINT.darkSteel, { at: [0, 0, 0.95] });
  k.box([0.12, 0.17, 1.2], PAINT.amber, { at: [0, 0, 0.9] });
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
  for (const x of [-0.7, -0.35, 0, 0.35, 0.7]) {
    k.cyl(0, 0.12, 0.56, PAINT.edge, { at: [x, 0.44, 1.46], rot: [Math.PI / 2, 0, 0] }, 6);
    k.cyl(0.14, 0.14, 0.08, PAINT.steel, { at: [x, 0.44, 1.23], rot: [Math.PI / 2, 0, 0] }, 8);
  }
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

function turretGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.slab(hullOutline(0.34, 0.36, 0.42, 0.2, 0.24, 0.16), -0.02, 0.3, 0.07, PAINT.amber);
  k.box([0.2, 0.16, 0.34], PAINT.darkSteel, { at: [-0.4, 0.14, -0.04] });
  k.box([0.12, 0.05, 0.5], PAINT.ivory, { at: [0, 0.31, -0.02] });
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
  for (const x of [-0.78, -0.26, 0.26, 0.78]) {
    k.cyl(0, 0.14, 0.62, PAINT.bone, { at: [x, 0.42, 1.44], rot: [Math.PI / 2, 0, 0] }, 5);
  }
  // Tusks and a tall tail fin.
  k.pair([0.12, 0.12, 0.7], PAINT.bone, { at: [0.98, 0.7, 0.98], rot: [-0.35, -0.12, 0] });
  k.box([0.1, 0.55, 0.62], PAINT.enemyPlate, { at: [0, 1.22, -0.86], rot: [0.3, 0, 0] });
  k.pair([0.34, 0.08, 0.8], PAINT.enemyDark, { at: [0.84, 0.82, -0.7] });
  fittings(k, 0.6, 1.1, PAINT.bone);
  return k.build();
}

function lights(id: RigId): THREE.BufferGeometry {
  const k = new Kit();
  if (id === 'rammer') {
    k.pair([0.26, 0.07, 0.06], 0xff3b20, { at: [0.3, 0.98, 0.42], rot: [0, 0, 0.35] });
    k.pair([0.16, 0.08, 0.05], 0xff3b20, { at: [0.36, 0.5, -1.17] });
  } else {
    const [x, z, back] = id === 'juggernaut' ? [0.5, 0.42, 1.27] : id === 'gunner' ? [0.24, 1.16, 1.07] : [0.4, 1.26, 1.17];
    k.pair([0.16, 0.09, 0.05], 0xfff2c4, { at: [x, id === 'juggernaut' ? 0.98 : 0.56, z] });
    k.pair([0.14, 0.07, 0.05], 0xff6a3a, { at: [0.4, 0.5, -back] });
  }
  return k.build();
}

const BODIES: Record<RigId, () => THREE.BufferGeometry> = {
  gladiator: gladiatorBody, juggernaut: juggernautBody, gunner: gunnerBody, rammer: rammerBody,
};

export function buildRobot(id: RigId): RobotModel {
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
  mesh(`${id}-body`, BODIES[id], body);
  mesh(`${id}-lights`, () => lights(id), body, glow);

  const width = id === 'juggernaut' ? 0.42 : id === 'gunner' ? 0.28 : 0.34;
  const track = { gladiator: 0.88, juggernaut: 0.94, gunner: 0.86, rammer: 0.9 }[id];
  const wheels: RobotModel['wheels'] = [];
  for (const front of [true, false]) {
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(wheelGeometry(width), material);
      w.castShadow = true;
      w.rotation.order = 'YXZ';
      w.position.set(s * (id === 'rammer' && !front ? 0.78 : track), WHEEL_RADIUS, front ? 0.72 : -0.72);
      root.add(w);
      wheels.push({ mesh: w, front });
    }
  }

  let blade: THREE.Group | null = null;
  let turret: THREE.Group | null = null;
  let barrel: THREE.Mesh | null = null;
  if (id === 'gladiator') {
    blade = new THREE.Group();
    blade.position.y = 1.12;
    mesh('blade', bladeGeometry, blade);
    root.add(blade);
  } else if (id === 'gunner') {
    turret = new THREE.Group();
    turret.position.y = 0.98;
    mesh('turret', turretGeometry, turret);
    barrel = mesh('barrel', barrelGeometry, turret);
    root.add(turret);
  }
  const back = id === 'juggernaut' ? 1.4 : 1.3;
  return {
    root, body, wheels, blade, turret, barrel, material, wheelRadius: WHEEL_RADIUS,
    exhausts: [new THREE.Vector3(0.34, 0.85, -back), new THREE.Vector3(-0.34, 0.85, -back)],
  };
}
