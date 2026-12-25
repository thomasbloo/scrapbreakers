import RAPIER from '@dimforge/rapier3d-compat';
import { ARENA, CONTACT, SIM, type RigDef } from '../config/tuning';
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
}

export interface RayHit { distance: number; point: Vec2 }

const HULL_Y = 0.5;
const yaw = (h: number) => ({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });

export class HullBody {
  constructor(readonly body: RAPIER.RigidBody, readonly colliders: RAPIER.Collider[]) {}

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

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.world.timestep = SIM.dt;
    this.buildWalls();
  }

  private buildWalls(): void {
    const { halfX, halfZ, chamfer, wallThickness: t } = ARENA;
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

  step(): void {
    this.world.step();
  }

  hullContact(a: HullBody, b: HullBody): Contact | null {
    return closest(a.colliders, b.colliders);
  }

  wallContact(a: HullBody): Contact | null {
    return closest(a.colliders, this.walls);
  }

  rayHull(from: Vec2, dir: Vec2, length: number, target: HullBody): RayHit | null {
    return cast(from, dir, length, target.colliders);
  }

  rayWall(from: Vec2, dir: Vec2, length: number): RayHit | null {
    return cast(from, dir, length, this.walls);
  }

  dispose(): void {
    this.world.free();
  }
}

function closest(as: RAPIER.Collider[], bs: RAPIER.Collider[]): Contact | null {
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
      };
    }
  }
  return best;
}

function cast(from: Vec2, dir: Vec2, length: number, colliders: RAPIER.Collider[]): RayHit | null {
  const ray = new RAPIER.Ray({ x: from.x, y: HULL_Y, z: from.z }, { x: dir.x, y: 0, z: dir.z });
  let best = Infinity;
  for (const c of colliders) {
    const t = c.castRay(ray, length, true);
    if (t >= 0 && t < best) best = t;
  }
  return best === Infinity ? null : { distance: best, point: { x: from.x + dir.x * best, z: from.z + dir.z * best } };
}
