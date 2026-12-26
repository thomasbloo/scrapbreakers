import RAPIER from '@dimforge/rapier3d-compat';
import { ARENA, CONTACT, SIM, type RigDef } from '../config/tuning';
import { BARREL, type ArenaDef } from '../config/arenas';
import { PARTS, type Fitting, type Mount } from '../config/parts';
import type { Vec2 } from './math';

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export interface Contact {
  distance: number;
  point: Vec2;
  /** World normal pointing from the first body to the second. */
  normal: Vec2;
  /** Equipment that made the contact on each body, or null for bare hull. */
  mountA: Mount | null;
  mountB: Mount | null;
}

export interface RayHit { distance: number; point: Vec2; mount: Mount | null }

const HULL_Y = 0.5;
const yaw = (h: number) => ({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });

export class HullBody {
  /** Fitted equipment that occupies space, by mount. */
  readonly parts = new Map<Mount, RAPIER.Collider>();

  constructor(readonly body: RAPIER.RigidBody, readonly colliders: RAPIER.Collider[]) {}

  mountOf(c: RAPIER.Collider): Mount | null {
    for (const [mount, own] of this.parts) if (own.handle === c.handle) return mount;
    return null;
  }

  get pos(): Vec2 {
    const t = this.body.translation();
    return { x: t.x, z: t.z };
  }
  get heading(): number {
    const r = this.body.rotation();
    return 2 * Math.atan2(r.y, r.w);
  }
  get vel(): Vec2 {
    const v = this.body.linvel();
    return { x: v.x, z: v.z };
  }
  get omega(): number {
    return this.body.angvel().y;
  }
  setVelocity(vx: number, vz: number, omega: number): void {
    this.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    this.body.setAngvel({ x: 0, y: omega, z: 0 }, true);
  }
  place(x: number, z: number, heading: number): void {
    this.body.setTranslation({ x, y: HULL_Y, z }, true);
    this.body.setRotation(yaw(heading), true);
    this.setVelocity(0, 0, 0);
  }
}

/** Thin wrapper so the rest of the simulation never touches Rapier types. */
export class PhysicsWorld {
  private world: RAPIER.World;
  private walls: RAPIER.Collider[] = [];
  /** The solid things standing inside the walls. */
  private barrels: (RAPIER.Collider | null)[] = [];

  constructor(arena: ArenaDef) {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.world.timestep = SIM.dt;
    this.buildWalls(arena.scale);
    for (const b of arena.blocks) {
      this.walls.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, 2, b.hz)
        .setTranslation(b.x, 0, b.z).setFriction(0).setRestitution(0.25)));
    }
    this.barrels = arena.barrels.map((b) => {
      const c = this.world.createCollider(RAPIER.ColliderDesc.cylinder(2, BARREL.radius)
        .setTranslation(b.x, 0, b.z).setFriction(0).setRestitution(0.1));
      this.walls.push(c);
      return c;
    });
  }

  /** A barrel that has gone off is no longer in the way. */
  removeBarrel(index: number): void {
    const c = this.barrels[index];
    if (!c) return;
    this.barrels[index] = null;
    this.walls.splice(this.walls.indexOf(c), 1);
    this.world.removeCollider(c, true);
  }

  private buildWalls(scale: number): void {
    const t = ARENA.wallThickness;
    const [halfX, halfZ, chamfer] = [ARENA.halfX * scale, ARENA.halfZ * scale, ARENA.chamfer * scale];
    const add = (x: number, z: number, hx: number, hz: number, h: number) => {
      const desc = RAPIER.ColliderDesc.cuboid(hx, 2, hz)
        .setTranslation(x, 0, z).setRotation(yaw(h)).setFriction(0).setRestitution(0.25);
      this.walls.push(this.world.createCollider(desc));
    };
    add(0, halfZ + t, halfX + 2 * t, t, 0);
    add(0, -halfZ - t, halfX + 2 * t, t, 0);
    add(halfX + t, 0, t, halfZ + 2 * t, 0);
    add(-halfX - t, 0, t, halfZ + 2 * t, 0);
    const d = t * Math.SQRT1_2;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * (halfX - chamfer / 2 + d);
        const z = sz * (halfZ - chamfer / 2 + d);
        add(x, z, chamfer, t, sx * sz * Math.PI / 4);
      }
    }
  }

  addHull(rig: RigDef, x: number, z: number, heading: number): HullBody {
    const w = rig.half.x * 2;
    const l = rig.half.z * 2;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, HULL_Y, z)
        .setRotation(yaw(heading))
        .enabledTranslations(true, false, true)
        .enabledRotations(false, true, false)
        .setCanSleep(false)
        .setCcdEnabled(true)
        .setAdditionalMassProperties(
          rig.mass, { x: 0, y: 0, z: 0 },
          { x: rig.mass, y: (rig.mass * (w * w + l * l)) / 12, z: rig.mass },
          { x: 0, y: 0, z: 0, w: 1 },
        ),
    );
    // Compound hull: a full-width tub plus a narrower nose section.
    const shapes = [
      RAPIER.ColliderDesc.cuboid(rig.half.x, 0.4, rig.half.z - 0.15).setTranslation(0, 0, -0.15),
      RAPIER.ColliderDesc.cuboid(rig.half.x * 0.78, 0.4, 0.3).setTranslation(0, 0, rig.half.z - 0.3),
    ];
    const colliders = shapes.map((s) =>
      this.world.createCollider(s.setDensity(0).setFriction(0).setRestitution(0.2), body));
    return new HullBody(body, colliders);
  }

  /** Bolt a part's hit box onto a hull. */
  addPart(hull: HullBody, rig: RigDef, f: Fitting, solid = PARTS[f.part].solid): void {
    if (f.mount === 'roof' || !solid) return;
    const k = gearScale(rig);
    const half = PARTS[f.part].size.half * k;
    const depth = PARTS[f.part].size.depth * k;
    const o = mountOffset(rig, f.mount);
    const along = f.mount === 'left' || f.mount === 'right';
    const out = depth / 2;
    const desc = RAPIER.ColliderDesc.cuboid(along ? out : half, 0.4, along ? half : out)
      .setTranslation(o.x + o.nx * out, 0, o.z + o.nz * out)
      .setDensity(0).setFriction(0).setRestitution(0);
    // A saw should bite and stay, so it must never bounce its target away.
    if (f.part === 'saw') desc.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min);
    const c = this.world.createCollider(desc, hull.body);
    hull.colliders.push(c);
    hull.parts.set(f.mount, c);
  }

  /** Machines on one tow bar pass through each other, and hit everything else as usual. */
  hitch(hulls: HullBody[]): void {
    for (const h of hulls) for (const c of h.colliders) c.setCollisionGroups(0x0002fffd);
  }

  removePart(hull: HullBody, mount: Mount): void {
    const c = hull.parts.get(mount);
    if (!c) return;
    hull.parts.delete(mount);
    hull.colliders.splice(hull.colliders.indexOf(c), 1);
    this.world.removeCollider(c, true);
  }

  /** Nearest point of the target to one fitted part, if within the contact margin. */
  partContact(hull: HullBody, mount: Mount, target: HullBody): Contact | null {
    const c = hull.parts.get(mount);
    return c ? closest([c], target.colliders, hull, target) : null;
  }

  step(): void {
    this.world.step();
  }

  /** Take a wreck out of play without disturbing anything else. */
  retire(hull: HullBody): void {
    hull.body.setEnabled(false);
  }

  hullContact(a: HullBody, b: HullBody): Contact | null {
    return closest(a.colliders, b.colliders, a, b);
  }

  wallContact(a: HullBody): Contact | null {
    return closest(a.colliders, this.walls, a, null);
  }

  rayHull(from: Vec2, dir: Vec2, length: number, target: HullBody): RayHit | null {
    return cast(from, dir, length, target.colliders, target);
  }

  rayWall(from: Vec2, dir: Vec2, length: number): RayHit | null {
    return cast(from, dir, length, this.walls, null);
  }

  dispose(): void {
    this.world.free();
  }
}

/** Gear on a drone is built smaller. */
export const gearScale = (rig: RigDef): number => (rig.half.x < 0.8 ? 0.7 : 1);

/** Direction each mount faces, relative to the nose. */
export const MOUNT_YAW: Record<Mount, number> = { front: 0, roof: 0, left: Math.PI / 2, right: -Math.PI / 2, rear: Math.PI, wheels: 0, engine: 0 };

/** Mount position on the hull edge with its outward normal, in hull space. Left is +x. */
export function mountOffset(rig: RigDef, mount: Mount): { x: number; z: number; nx: number; nz: number } {
  switch (mount) {
    case 'front': return { x: 0, z: rig.half.z, nx: 0, nz: 1 };
    case 'rear': return { x: 0, z: -rig.half.z, nx: 0, nz: -1 };
    case 'left': return { x: rig.half.x, z: 0, nx: 1, nz: 0 };
    case 'right': return { x: -rig.half.x, z: 0, nx: -1, nz: 0 };
    case 'engine': return { x: 0, z: -rig.half.z * 0.62, nx: 0, nz: 1 };
    case 'wheels':
    case 'roof': return { x: 0, z: 0, nx: 0, nz: 1 };
  }
}

function closest(as: RAPIER.Collider[], bs: RAPIER.Collider[], ha: HullBody, hb: HullBody | null): Contact | null {
  let best: Contact | null = null;
  for (const a of as) {
    for (const b of bs) {
      const c = a.contactCollider(b, CONTACT.release);
      if (!c || (best && c.distance >= best.distance)) continue;
      const n = Math.hypot(c.normal1.x, c.normal1.z) || 1;
      best = {
        distance: c.distance,
        point: { x: (c.point1.x + c.point2.x) / 2, z: (c.point1.z + c.point2.z) / 2 },
        normal: { x: c.normal1.x / n, z: c.normal1.z / n },
        mountA: ha.mountOf(a), mountB: hb?.mountOf(b) ?? null,
      };
    }
  }
  return best;
}

function cast(from: Vec2, dir: Vec2, length: number, colliders: RAPIER.Collider[], hull: HullBody | null): RayHit | null {
  const ray = new RAPIER.Ray({ x: from.x, y: HULL_Y, z: from.z }, { x: dir.x, y: 0, z: dir.z });
  let best = Infinity;
  let mount: Mount | null = null;
  for (const c of colliders) {
    const t = c.castRay(ray, length, true);
    if (t >= 0 && t < best) {
      best = t;
      mount = hull?.mountOf(c) ?? null;
    }
  }
  return best === Infinity ? null : { distance: best, point: { x: from.x + dir.x * best, z: from.z + dir.z * best }, mount };
}
