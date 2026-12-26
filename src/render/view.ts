import * as THREE from 'three';
import { BARREL } from '../config/arenas';
import { MOD_RULES } from '../config/mods';
import { RUN } from '../config/run';
import { ENEMY_LOADOUTS, STOCK, type EnemyId, type Fitting, type Mount, type PartId } from '../config/parts';
import { ARENA, BLADE, CANNON, FLAME, MAGNET, MINE, SHOVE, isBoss, type PlayerRigId } from '../config/tuning';
import { TUNE, UNTUNED, type Tune } from '../config/upgrades';
import { CAMERA_PITCH } from '../input/commander';
import { Duel, type SimEvent } from '../sim/duel';
import { DEG, clamp, forward, headingOf, lerp, lerpAngle, wrapAngle, type Vec2 } from '../sim/math';
import { MOUNT_YAW } from '../sim/physics';
import type { Robot, RobotPart } from '../sim/robot';
import { insideMargin } from '../sim/rules';
import { buildArena, type Arena } from './arena';
import { Drops } from './drops';
import { Effects } from './effects';
import { ARM, FLAIL_REACH, PAINT, buildRobot, type PartModel, type RobotModel } from './models';
import { TyreMarks } from './marks';
import { buildLayout, type Layout } from './layout';
import { blobTexture, buildAimLine, buildChevrons, buildCone, buildFlameFan, buildHurtFan, buildSawFan, buildShoveFan, buildSlashFan, buildWhirlRing } from './overlays';

const FOV = 38;
const FIGHT_DISTANCE = 18.5;
/** A little farther back when there is more to keep an eye on. */
const GROUP_DISTANCE = 20;
const INTRO_DISTANCE = 24;
const PITCH = CAMERA_PITCH * DEG;

const MOODS = {
  day: { sky: 0xe4eef5, ground: 0x5b5145, soft: 1.7, sun: 0xffe9c8, hard: 2.9, haze: 0x15191c },
  warm: { sky: 0xffdcc0, ground: 0x6b3a22, soft: 1.55, sun: 0xffc48a, hard: 3, haze: 0x1f1411 },
  cold: { sky: 0xd8efff, ground: 0x53687a, soft: 1.95, sun: 0xeaf4ff, hard: 2.7, haze: 0x1b2a36 },
  night: { sky: 0x9fb4e8, ground: 0x4a3550, soft: 1.35, sun: 0xfff0d8, hard: 3.3, haze: 0x0c0d18 },
} as const;

interface Actor {
  model: RobotModel;
  shadow: THREE.Mesh;
  marker: THREE.Group;
  flash: number;
  kick: Vec2;
  /** Body on its springs: angles, and how fast they change. */
  lean: { x: number; z: number; vx: number; vz: number };
  /** Smoothed forward speed, to tell speeding up from slowing down. */
  pace: number;
  dust: number;
  /** Time to the next exhaust puff, and which pipe it comes from. */
  exhaust: number;
  pipe: number;
  spin: number;
  /** Eased pose of each arm, by part index. */
  arms: { angle: number; reach: number }[];
  recoil: number;
  smoke: number;
  /** Health bar over its head, used when there are several. */
  bar: THREE.Mesh | null;
}

type Placed = Vec2 & { heading: number };

export interface ScreenPoint { x: number; y: number; onScreen: boolean }

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly effects = new Effects();
  private marks = new TyreMarks();
  reducedMotion = false;
  /** What the rig on show has had done to its own weapon. */
  tune: Tune = UNTUNED;

  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 90);
  private sun: THREE.DirectionalLight;
  private sky = new THREE.HemisphereLight(0xe4eef5, 0x5b5145, 1.7);
  private arena: Arena;
  private actors: Actor[] = [];
  private showcase: RobotModel | null = null;
  private highlight: Mount | null = null;
  private showcaseShadow: THREE.Mesh;
  private layout: Layout | null = null;
  /** What each opponent may be announcing, one set per opponent. */
  private warnings = Array.from({ length: RUN.maxFoes }, () => ({
    chevrons: buildChevrons(), saw: buildSawFan(), aim: buildAimLine(true), shove: buildShoveFan(), flame: buildFlameFan(), whirl: buildWhirlRing(), slash: buildSlashFan(),
  }));
  private cone = buildCone();
  private drops = new Drops();
  private beaconPulse = 0;
  /** Two of each, one per action button. */
  private aimLines = [buildAimLine(), buildAimLine()];
  private slashes = [buildSlashFan(), buildSlashFan()];
  /** The player's own reach with fire and chain. */
  private burning = [buildFlameFan(), buildFlameFan()];
  private whirling = buildWhirlRing();
  private hurt = buildHurtFan();
  private hurtLife = 0;
  private blob = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false });

  private focus = { x: 0, z: 0 };
  private distance = INTRO_DISTANCE;
  private look = { x: 0, z: 0 };
  private shake = 0;
  /** How far the picture draws back during a boost. */
  private rush = 0;
  private clock = 0;
  private width = 1;
  private height = 1;
  private low = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x15191c);
    this.scene.fog = new THREE.Fog(0x15191c, 28, 52);

    this.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xffe9c8, 2.9);
    this.sun.shadow.mapSize.set(1024, 1024);
    const s = this.sun.shadow.camera;
    s.left = -15; s.right = 15; s.top = 13; s.bottom = -13; s.near = 1; s.far = 45;
    this.sun.shadow.bias = -0.002;
    this.scene.add(this.sun, this.sun.target);
    const rim = new THREE.DirectionalLight(0x86b4d8, 0.8);
    rim.position.set(9, 6, -12);
    this.scene.add(rim);

    this.arena = buildArena();
    this.scene.add(this.arena.group, this.effects.group, this.marks.mesh, this.drops.group,
      ...this.overlays().map((o) => o.mesh));
    this.showcaseShadow = this.makeBlob(3.4, 3.8);
    this.scene.add(this.showcaseShadow);
    this.setLowQuality(false);
  }

  private overlays(): { mesh: THREE.Mesh }[] {
    return [this.hurt, this.cone, this.whirling, ...this.burning, ...this.aimLines, ...this.slashes, ...this.warnings.flatMap((w) => Object.values(w))];
  }

  private setLayout(next: Layout | null): void {
    if (this.layout) {
      this.scene.remove(this.layout.group);
      this.layout.dispose();
    }
    this.layout = next;
    if (next) this.scene.add(next.group);
  }

  /** Each kind of place has its own light and haze. */
  private setMood(mood: keyof typeof MOODS): void {
    const m = MOODS[mood];
    this.sky.color.setHex(m.sky);
    this.sky.groundColor.setHex(m.ground);
    this.sky.intensity = m.soft;
    this.sun.color.setHex(m.sun);
    this.sun.intensity = m.hard;
    (this.scene.background as THREE.Color).setHex(m.haze);
    this.scene.fog!.color.setHex(m.haze);
  }

  setLowQuality(low: boolean): void {
    this.low = low;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1 : 1.5));
    this.renderer.shadowMap.enabled = !low;
    this.sun.castShadow = !low;
    this.effects.density = low ? 0.45 : 1;
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) x.needsUpdate = true;
    });
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    const buffer = this.height * this.renderer.getPixelRatio();
    this.effects.setViewScale(buffer / (2 * Math.tan((FOV * DEG) / 2)));
  }

  private makeBlob(w: number, l: number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), this.blob);
    m.position.y = 0.02;
    return m;
  }

  private dropActors(): void {
    for (const a of this.actors) {
      this.scene.remove(a.model.root, a.shadow, a.marker);
      disposeModel(a.model);
      a.shadow.geometry.dispose();
      a.marker.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
    }
    this.actors = [];
  }

  private dropShowcase(): void {
    if (!this.showcase) return;
    this.scene.remove(this.showcase.root);
    disposeModel(this.showcase);
    this.showcase = null;
  }

  /**
   * Menu and workshop: one rig on the floor. With a highlighted mount the rig
   * turns to present it, otherwise it revolves slowly.
   */
  showRig(id: PlayerRigId, fittings: Fitting[] = STOCK[id], highlight: Mount | null = null): void {
    const yaw = this.showcase ? this.showcase.root.rotation.y : 0.55;
    this.highlight = highlight;
    this.dropActors();
    this.dropShowcase();
    this.setLayout(null);
    this.setMood('day');
    this.effects.clear();
    this.drops.clear();
    this.showcase = buildRobot(id, fittings, STOCK[id].map((f) => f.part), [], this.tune);
    this.showcase.root.rotation.y = yaw;
    this.scene.add(this.showcase.root);
    this.showcaseShadow.visible = true;
    this.arena.setZone(1, false, 0);
    for (const o of this.overlays()) o.mesh.visible = false;
    for (const p of this.showcase.parts) {
      if (p.fitting.part === 'flail') poseChain(p, Math.PI + 0.5, 0.62);
      if (p.fitting.part !== 'swing' || !p.mover) continue;
      const angle = p.fitting.mount === 'front' ? -0.5 : armRest(p.fitting.mount);
      poseArm(p, angle, p.fitting.mount === 'front' ? 1 : 0.62);
    }
  }

  startDuel(duel: Duel): void {
    this.dropShowcase();
    this.dropActors();
    this.showcaseShadow.visible = false;
    this.effects.clear();
    this.drops.clear();
    this.hurtLife = 0;
    this.shake = 0;
    this.rush = 0;
    this.marks.clear();
    this.focus = { x: 0, z: 0 };
    this.look = { x: 0, z: 0 };
    this.distance = INTRO_DISTANCE;
    this.setMood(duel.arena.mood);
    this.setLayout(duel.arena.id === 'yard' ? null : buildLayout(duel.arena, this.arena.nearWall));
    for (const o of this.overlays()) o.mesh.visible = false;
    const crowded = duel.robots.length > 2;
    this.actors = duel.robots.map((r) => {
      // The single duel has no breakable parts, but its enemy should look the same.
      const gear = r.index > 0 && !r.parts.length ? ENEMY_LOADOUTS[r.rig.id as EnemyId][0]! : r.fittings;
      const model = buildRobot(r.like ?? r.rig.id, gear, r.index === 0 ? STOCK[r.rig.id as PlayerRigId].map((f) => f.part) : [], r.stolen, r.index === 0 ? duel.tune : UNTUNED, !!r.like);
      const shadow = this.makeBlob(r.rig.half.x * 2 + 1.3, r.rig.half.z * 2 + 1.3);
      const marker = r.index > 0 ? enemyMarker(crowded) : playerMarker();
      this.scene.add(model.root, shadow, marker);
      return {
        model, shadow, marker, flash: 0, kick: { x: 0, z: 0 }, lean: { x: 0, z: 0, vx: 0, vz: 0 }, pace: 0, dust: 0, exhaust: 0, pipe: 0, spin: 0,
        arms: model.parts.map(({ fitting: f }) => ({ angle: chained(f.part) ? MOUNT_YAW[f.mount] : armRest(f.mount), reach: 0.62 })), recoil: 0, smoke: 0,
        bar: marker.getObjectByName('fill') as THREE.Mesh | undefined ?? null,
      };
    });
  }

  /** World point to CSS pixels. */
  project(x: number, y: number, z: number): ScreenPoint {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const inFront = v.z < 1;
    return {
      x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height,
      onScreen: inFront && Math.abs(v.x) < 1 && Math.abs(v.y) < 1,
    };
  }

  /** Cursor position to a point on the floor, for mouse aiming. */
  floorPoint(px: number, py: number): Vec2 | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((px / this.width) * 2 - 1, 1 - (py / this.height) * 2), this.camera);
    const t = ray.ray.origin.y / -ray.ray.direction.y;
    return t > 0 ? { x: ray.ray.origin.x + ray.ray.direction.x * t, z: ray.ray.origin.z + ray.ray.direction.z * t } : null;
  }

  handle(events: SimEvent[], duel: Duel): void {
    const fx = this.effects;
    const bump = (amount: number) => {
      if (!this.reducedMotion) this.shake = Math.min(1, this.shake + amount);
    };
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          const h = e.hit;
          const actor = this.actors[h.target];
          if (!actor || h.weapon === 'zone') break;
          if (h.weapon === 'fire' || h.weapon === 'oil' || h.weapon === 'flame') {
            actor.flash = 0.5;
            break;
          }
          actor.flash = 1;
          actor.kick = { x: h.dir.x * Math.min(1, h.damage / 20), z: h.dir.z * Math.min(1, h.damage / 20) };
          fx.spark(h.point, h.dir, h.weapon === 'cannon' ? 6 : Math.min(26, 8 + h.damage * 0.6), h.weapon === 'cannon' ? 6 : 11);
          fx.flash(h.point, h.weapon === 'cannon' ? 0.7 : 1.7);
          if (h.speed > 0) fx.dust(h.point, h.dir, 7);
          if (h.weapon === 'spikes') fx.ring(h.point, h.flank ? 3.4 : 2.2, 0.28, h.flank ? 0xffffff : 0xffc069);
          bump(h.damage / (h.target === 0 ? 45 : 70));
          if (h.target === 0) {
            this.hurtLife = 0.55;
            this.hurt.mesh.rotation.y = headingOf(h.point.x - duel.player.pos.x, h.point.z - duel.player.pos.z);
          }
          break;
        }
        case 'partBroken': {
          fx.scrap(e.at, [PAINT.enemyPlate, PAINT.bone, PAINT.steel], 7);
          fx.flash(e.at, 2.2);
          fx.ring(e.at, 2.6, 0.35, 0x7ff0e0);
          bump(0.35);
          break;
        }
        case 'shove': {
          const r = duel.robots[e.robot]!;
          const f = forward(r.heading);
          const tip = { x: r.pos.x + f.x * 1.9, z: r.pos.z + f.z * 1.9 };
          fx.dust(tip, f, e.landed ? 9 : 4);
          if (e.landed) fx.ring(tip, 2.8, 0.26, 0xffffff);
          if (e.landed) bump(0.4);
          break;
        }
        case 'pull':
          fx.ring(duel.robots[e.robot]!.pos, MAGNET.range, 0.45, 0x5fb4ff);
          break;
        case 'crash':
          fx.ring(e.at, e.kind === 'magnet' ? 5 : 3, 0.35, e.kind === 'magnet' ? 0x5fb4ff : 0xffc27a);
          if (e.kind === 'magnet') break;
          fx.scrap(e.at, [PAINT.steel, 0x7a3b2c, PAINT.soot], 6);
          for (let i = 0; i < 6; i++) fx.dust(e.at, forward((i / 6) * Math.PI * 2), 3);
          bump(0.45);
          break;
        case 'blast':
          fx.ring(e.at, 3.2, 0.32, 0xffa040);
          fx.flash(e.at, 3, 0.4);
          fx.scrap(e.at, [PAINT.soot, PAINT.steel], 4);
          bump(0.4);
          break;
        case 'slam': {
          const z = duel.arena.zones[e.zone]!;
          for (const s of [-1, 1]) {
            fx.dust({ x: z.x + s * z.hx, z: z.z }, { x: s, z: 0 }, 7);
            fx.dust({ x: z.x, z: z.z + s * z.hz }, { x: 0, z: s }, 7);
          }
          // Felt from close by, not from across the hall.
          if (Math.hypot(z.x - duel.player.pos.x, z.z - duel.player.pos.z) < 6) bump(0.4);
          break;
        }
        case 'fuse':
          // Fills out to the edge of the blast just as it goes.
          fx.ring(e.at, BARREL.blast, BARREL.fuse, 0xff5030);
          break;
        case 'switch': {
          const s = duel.arena.switches[e.index]!;
          fx.ring(s, 1.5, 0.3, s.zone !== undefined ? 0xff5a3c : 0xffa226);
          break;
        }
        case 'oilLit':
          fx.ring(e.at, 4, 0.6, 0xff7a1f);
          break;
        case 'mend':
          this.mendLine(e.from, e.to);
          break;
        case 'mod':
          fx.ring(e.at, 2.4, 0.4, 0xb98cff);
          break;
        case 'arc':
          fx.bolt(e.from, e.to);
          break;
        case 'thud':
          fx.dust(e.point, e.normal, 6);
          if (e.speed > 6) fx.spark(e.point, e.normal, 6, 7, 0.4);
          bump(e.speed / 60);
          break;
        case 'shot': {
          const a = this.actors[e.robot];
          if (a) a.recoil = 1;
          fx.flash(e.from, e.aimed ? 0.9 : 0.6, 1.12);
          fx.spark(e.from, forward(e.heading), 3, 9, 1.12);
          break;
        }
        case 'shotEnd':
          if (e.wall) fx.spark(e.point, { x: -Math.sign(e.point.x) || 1, z: 0 }, 4, 4);
          break;
        case 'boost': {
          const r = duel.robots[e.robot]!;
          const f = forward(r.heading);
          fx.dust({ x: r.pos.x - f.x * 1.2, z: r.pos.z - f.z * 1.2 }, { x: -f.x, z: -f.z }, 8);
          if (e.robot === 0) bump(0.3);
          // Out of a slide it burns blue, so the longer run is seen as well as felt.
          if (e.drifted) fx.ring({ x: r.pos.x - f.x * 1.3, z: r.pos.z - f.z * 1.3 }, 2.2, 0.3, 0x8fd8ff);
          // A burst on the very first frame, so the press is felt at once.
          for (let i = 0; i < 6; i++) {
            fx.puff(r.pos.x - f.x * 1.4, 0.75, r.pos.z - f.z * 1.4, {
              color: e.drifted ? (i % 2 ? 0xe4f8ff : 0x59b8ff) : i % 2 ? 0xffe2a0 : 0xff7a1f, size: 0.9, life: 0.2, alpha: 0.95, grow: 1.8,
              vx: -f.x * (3 + i), vz: -f.z * (3 + i),
            });
          }
          break;
        }
        case 'ko': {
          const r = duel.robots[e.robot]!;
          fx.wreck(r.pos, e.robot === 0
            ? [PAINT.amber, PAINT.steel, PAINT.ivory, PAINT.soot]
            : [PAINT.enemyPlate, PAINT.enemy, PAINT.bone, PAINT.soot]);
          bump(0.8);
          break;
        }
        default:
          break;
      }
    }
  }

  renderShowcase(dt: number): void {
    this.clock += dt;
    if (this.showcase) {
      const h = this.highlight;
      const root = this.showcase.root;
      if (h) {
        // Bring the mount round to face the camera, a little off square.
        const face = { front: 0.6, roof: 0.6, left: -Math.PI / 2 + 0.5, right: Math.PI / 2 - 0.5, rear: Math.PI - 0.6, wheels: -Math.PI / 2 + 0.4, engine: Math.PI - 0.7 }[h];
        root.rotation.y += wrapAngle(face - root.rotation.y) * (1 - Math.exp(-6 * dt));
      } else if (!this.reducedMotion) root.rotation.y += dt * 0.35;
      for (const p of this.showcase.parts) {
        const lit = h === p.fitting.mount;
        p.material.emissive.setHex(0x7ff0e0);
        p.material.emissiveIntensity = lit ? 0.12 + (this.reducedMotion ? 0.1 : 0.1 * Math.sin(this.clock * 5)) : 0;
        p.frame.visible = lit;
        if (p.spinner) p.spinner.rotation.y += dt * (lit ? 9 : 1.5);
      }
    }
    this.showcaseShadow.rotation.y = this.showcase?.root.rotation.y ?? 0;
    this.effects.update(dt);
    // Shift the picture so the rig sits in the free right-hand half of the menu.
    const d = 9.2;
    const p = 34 * DEG;
    this.camera.setViewOffset(this.width, this.height, -this.width * 0.22, this.height * 0.09, this.width, this.height);
    this.camera.position.set(0, Math.sin(p) * d + 0.5, Math.cos(p) * d);
    this.camera.lookAt(0, 0.5, 0);
    this.arena.nearWall.opacity = 0;
    this.sun.position.set(-8, 16, 9);
    this.sun.target.position.set(0, 0, 0);
    this.renderer.render(this.scene, this.camera);
  }

  /** `dt` is zero while paused, which freezes every cosmetic timer too. */
  render(duel: Duel, alpha: number, dt: number): void {
    this.clock += dt;
    const shown = duel.robots.map((r) => ({
      x: lerp(r.prev.x, r.pos.x, alpha), z: lerp(r.prev.z, r.pos.z, alpha),
      heading: lerpAngle(r.prev.heading, r.heading, alpha),
    }));

    duel.robots.forEach((r, i) => this.poseActor(this.actors[i]!, r, shown[i]!, dt));
    this.poseOverlays(duel, shown, dt);
    this.effects.setShots(duel.projectiles.map((p) => ({
      x: lerp(p.prev.x, p.pos.x, alpha), z: lerp(p.prev.z, p.pos.z, alpha), heading: headingOf(p.dir.x, p.dir.z), size: p.through ? 1.7 : p.power < 0.6 ? 0.55 : p.aimed ? 1 : 0.6,
    })));
    this.drops.update(duel.drops, this.clock);
    this.effects.setMines(duel.mines.map((m) => ({ x: m.pos.x, z: m.pos.z, mine: m.owner === 0, armed: m.age >= MINE.arm, age: m.age })), this.clock);
    this.beaconPulse -= dt;
    const beacon = duel.mines.find((m) => (m.beacon ?? 0) > 0);
    if (beacon && this.beaconPulse <= 0) {
      this.beaconPulse = MOD_RULES.decoyTime / 6;
      this.effects.ring(beacon.pos, 2, 0.45, 0xb98cff);
    }
    this.marks.update(this.clock);
    this.layout?.update(duel, this.clock, dt, this.effects);
    this.effects.update(dt);
    this.arena.setZone(duel.zone, duel.time >= duel.overtimeAt && duel.phase !== 'countdown', this.clock);
    this.moveCamera(duel, shown, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private poseActor(a: Actor, r: Robot, at: Vec2 & { heading: number }, dt: number): void {
    const { model } = a;
    model.root.visible = a.shadow.visible = !r.out;
    a.marker.visible = !r.dead && !r.out;
    if (r.out) return;
    if (a.bar) {
      const f = clamp(r.hp / r.rig.hp, 0, 1);
      a.bar.scale.x = Math.max(0.001, f);
      a.bar.position.x = -(1 - f) * BAR.w / 2;
    }
    model.root.position.set(at.x, 0, at.z);
    model.root.rotation.y = at.heading;
    a.shadow.position.set(at.x, 0.02 + r.index * 0.004, at.z);
    a.shadow.rotation.y = at.heading;
    a.marker.position.set(at.x, 0, at.z);
    const arrow = a.marker.getObjectByName('arrow');
    if (arrow) arrow.position.y = (a.bar ? 3.1 : 2.5) + (r.rig.half.z - 1.2) * 1.6 + (this.reducedMotion ? 0 : Math.sin(this.clock * 4) * 0.12);

    const f = forward(at.heading);
    const along = r.vel.x * f.x + r.vel.z * f.z;
    a.spin += (along / model.wheelRadius) * dt;
    const steer = clamp(r.omega * 0.1, -0.45, 0.45);
    for (const w of model.wheels) w.mesh.rotation.set(a.spin, w.front ? steer : 0, 0);

    // Suspension feel: lean out of turns, squat when boosting, jolt on hits.
    const decay = Math.exp(-9 * dt);
    a.kick = { x: a.kick.x * decay, z: a.kick.z * decay };
    const kickAlong = a.kick.x * f.x + a.kick.z * f.z;
    const kickSide = a.kick.x * f.z - a.kick.z * f.x;
    const motion = this.reducedMotion ? 0.4 : 1;
    const rev = r.intent === 'telegraph' || r.intent === 'locked' || r.intent === 'windup' || r.intent === 'suck' || r.intent === 'ignite' || r.intent === 'spinwarn' || r.intent === 'swingwarn' || r.intent === 'pullwarn' ? Math.sin(this.clock * 70) * 0.025 * motion : 0;
    this.leanBody(a, r, along, dt);
    model.body.rotation.x = (kickAlong * 0.22 + a.lean.x) * motion + rev;
    model.body.rotation.z = (-kickSide * 0.25 + a.lean.z) * motion;
    this.scuff(a, r, at, f, along, dt);
    this.smokeTrail(a, r, at, f, along, dt);
    model.body.position.y = rev;

    a.flash = Math.max(0, a.flash - dt * 9);
    model.material.emissive.setHex(r.dead ? 0x000000 : 0xffffff);
    model.material.emissiveIntensity = a.flash * (this.reducedMotion ? 0.25 : 0.75);
    model.material.color.setScalar(r.dead ? 0.28 : r.stun > 0 ? 0.6 : 1);

    a.recoil = Math.max(0, a.recoil - dt * 7);
    this.poseParts(a, r, at.heading, dt);

    const world = (v: THREE.Vector3) => ({ x: at.x + f.x * v.z + f.z * v.x, z: at.z + f.z * v.z - f.x * v.x });
    if (r.ablaze && !r.dead && dt > 0 && Math.random() < dt * 40 * this.effects.density) {
      this.effects.puff(at.x + (Math.random() - 0.5) * 1.4, 0.8, at.z + (Math.random() - 0.5) * 1.6, {
        color: Math.random() < 0.5 ? 0xffb03a : 0xff5a1a, size: 0.55, life: 0.4, vy: 2.6, alpha: 0.85, grow: 1.4,
      });
    }
    a.smoke -= dt;
    if (a.smoke <= 0 && dt > 0) {
      const fx = this.effects;
      if (r.boosting) {
        a.smoke = this.low ? 0.04 : 0.018;
        for (const e of model.exhausts) {
          const p = world(e);
          fx.puff(p.x, 0.75, p.z, { color: r.index ? 0xff5a26 : 0xffb13d, size: 0.62, life: 0.24, vx: -f.x * 3, vz: -f.z * 3, alpha: 0.85, grow: 0.4 });
        }
      } else if (r.intent === 'recover' || r.intent === 'reload') {
        a.smoke = 0.07;
        fx.puff(at.x + (Math.random() - 0.5), 1.1, at.z + (Math.random() - 0.5), { color: 0xe8ecec, size: 0.5, life: 0.6, vy: 2.2, alpha: 0.45, grow: 2.6 });
      } else if (r.dead || r.hp / r.rig.hp < 0.3) {
        a.smoke = r.dead ? 0.06 : 0.13;
        fx.puff(at.x - f.x * 0.6, 1, at.z - f.z * 0.6, { color: 0x2b2b2d, size: 0.55, life: 0.9, vy: 1.7, alpha: 0.5, grow: 2.6 });
      } else {
        a.smoke = 0.05;
      }
    }
  }

  /** Weight on springs: out of the turn, back under power, nose down under braking. Light machines snap, heavy ones roll. */
  private leanBody(a: Actor, r: Robot, along: number, dt: number): void {
    if (dt <= 0) return;
    const push = clamp((along - a.pace) * 9, -22, 22);
    a.pace += (along - a.pace) * (1 - Math.exp(-9 * dt));
    const want = {
      x: r.dead ? 0 : r.boosting ? -0.13 : clamp(-push * 0.0055, -0.1, 0.1),
      z: r.dead ? 0 : clamp(r.omega * along * 0.0034, -0.14, 0.14),
    };
    const stiff = 2600 / (r.rig.mass + 4);
    const damp = 1.05 * Math.sqrt(stiff);
    // Small steps keep the springs steady when frames are slow.
    for (let left = Math.min(dt, 0.05); left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      const l = a.lean;
      l.vx += ((want.x - l.x) * stiff - l.vx * damp) * h;
      l.vz += ((want.z - l.z) * stiff - l.vz * damp) * h;
      l.x += l.vx * h;
      l.z += l.vz * h;
    }
  }

  /** Exhaust left hanging where the machine has been: a haze at speed, more under power, a thick plume on a boost. */
  private smokeTrail(a: Actor, r: Robot, at: Vec2, f: Vec2, along: number, dt: number): void {
    const pace = clamp(along / r.rig.maxSpeed, 0, 1);
    if (dt <= 0 || r.dead || r.stun > 0 || (pace < 0.12 && !r.boosting)) return;
    // Boost speed runs out for a moment afterwards, and the plume thins out with it.
    const surge = r.boosting ? 1 : clamp(along / r.rig.maxSpeed - 1, 0, 0.8);
    const power = clamp((along - a.pace) / 2.5, 0, 1);
    const every = (surge > 0.05 ? 0.014 : 0.085 - 0.04 * Math.max(pace, power)) / this.effects.density;
    a.exhaust -= dt;
    // Several at once when frames are slow, spread along the way it came, so the trail never breaks up.
    for (let n = 0; a.exhaust <= 0 && n < 6; n++) {
      a.exhaust += every;
      const e = a.model.exhausts[a.pipe++ % a.model.exhausts.length]!;
      const back = Math.random() * dt;
      const x = at.x + f.x * e.z + f.z * e.x - r.vel.x * back;
      const z = at.z + f.z * e.z - f.x * e.x - r.vel.z * back;
      const drift = 0.5 + surge * 1.6;
      this.effects.puff(x, 0.7, z, {
        // Pale against the grey floor. A boost burns rich, so soot goes through the white.
        color: surge > 0.05 ? (a.pipe % 4 ? 0xf1ede5 : 0x4d4a47) : power > 0.35 && a.pipe % 2 ? 0x5e5b57 : 0xe4e0d8,
        size: 0.42 + pace * 0.12 + surge * 0.4 + Math.random() * 0.14, grow: 2.5 + surge * 0.5,
        life: 0.5 + pace * 0.25 + surge * 0.5 + Math.random() * 0.2, alpha: 0.4 + power * 0.1 + surge * 0.22,
        vx: -f.x * drift + (Math.random() - 0.5) * (0.5 + surge), vz: -f.z * drift + (Math.random() - 0.5) * (0.5 + surge), vy: 0.55 + Math.random() * 0.5,
      });
    }
    a.exhaust = Math.max(a.exhaust, 0);
  }

  /** Rubber, dust and wall sparks: what the wheels are doing, written on the floor. */
  private scuff(a: Actor, r: Robot, at: Vec2, f: Vec2, along: number, dt: number): void {
    if (dt <= 0) return;
    const side = r.vel.x * f.z - r.vel.z * f.x;
    const sliding = clamp((Math.abs(side) - 1.2) / 3.5, 0, 1);
    const braking = !r.boosting && along - a.pace < -1.6 && Math.abs(along) > 1 ? 0.55 : 0;
    const spinning = r.boosting || (along > 0.5 && along < r.rig.maxSpeed * 0.7 && along - a.pace > 1.3) ? 0.45 : 0;
    const dark = r.slip ? 0 : Math.max(sliding, braking, spinning);
    const width = a.model.wheelRadius * 0.75;
    a.model.wheels.forEach((w, i) => {
      // Power goes through the back wheels. A slide takes all four.
      const ink = w.front ? Math.max(sliding * 0.7, braking) : dark;
      const p = w.mesh.position;
      this.marks.lay(r.index * 4 + i, { x: at.x + f.x * p.z + f.z * p.x, z: at.z + f.z * p.z - f.x * p.x }, width, r.slip ? 0 : ink, this.clock);
    });
    a.dust -= dt;
    if (a.dust <= 0 && (sliding > 0.25 || braking)) {
      a.dust = (this.low ? 0.09 : 0.04) / Math.max(0.5, sliding);
      const s = Math.sign(side) || 1;
      const back = { x: at.x - f.x * 0.8 - f.z * s * 0.6, z: at.z - f.z * 0.8 + f.x * s * 0.6 };
      this.effects.puff(back.x, 0.2, back.z, {
        color: 0xc4beb0, size: 0.55 + Math.random() * 0.35, life: 0.5 + Math.random() * 0.25, alpha: 0.48, grow: 2.6,
        vx: r.vel.x * 0.25, vz: r.vel.z * 0.25, vy: 0.7,
      });
    }
    if (r.scrape && Math.random() < dt * 45) {
      const l = r.speed || 1;
      this.effects.spark(r.scrape.at, { x: -r.vel.x / l, z: -r.vel.z / l }, 3, 4 + r.scrape.speed * 0.6, 0.5);
    }
  }

  private poseParts(a: Actor, r: Robot, heading: number, dt: number): void {
    a.model.parts.forEach((p, i) => {
      const state = r.parts.find((x) => x.mount === p.fitting.mount);
      p.group.visible = state?.intact ?? true;
      if (p.spinner && !r.dead) p.spinner.rotation.y += dt * (r.sawRunning ? (r.intent === 'spinup' || r.intent === 'press' ? 34 : 20) : 0.6);
      if (!state) return;
      this.poseMover(a, p, state, i, heading, dt, r.whirl);
      if (state.part === 'flamer' && state.biting && dt > 0) this.breathe(r, state.mount, dt);
      if ((state.part === 'saw' || state.part === 'drum') && state.biting && dt > 0 && Math.random() < 0.6) {
        const d = p.fitting.mount === 'left' ? 1 : -1;
        const f = forward(r.heading);
        const reach = r.rig.half.x + 0.7;
        const at = { x: r.pos.x + f.z * d * reach, z: r.pos.z - f.x * d * reach };
        this.effects.spark(at, { x: -f.x, z: -f.z }, 2, 8, 0.9);
      }
      const left = clamp(state.durability / state.full, 0, 1);
      // An opponent's gear is outlined as a target. Yours only once it is in danger.
      const targetable = Number.isFinite(state.full) && state.intact && (r.index > 0 || left < 0.5);
      p.frame.visible = targetable;
      if (!targetable) return;
      // Teal while sound, orange as it is about to go. A survivor stays lit on the wreck.
      p.frame.material.color.setHex(left > 0.99 ? 0x7ff0e0 : left > 0.5 ? 0xffd27a : 0xff7a3a);
      p.frame.material.opacity = r.dead ? 1 : 0.8;
    });
  }

  /** Tongues of fire that thin out where the damage stops. */
  private breathe(r: Robot, mount: Mount, dt: number): void {
    const n = Duel.nozzle(r, mount);
    for (let i = Math.ceil(dt * 150 * this.effects.density); i > 0; i--) {
      const f = forward(n.heading + (Math.random() - 0.5) * 2 * FLAME.halfDeg * DEG);
      const v = 11 + Math.random() * 5;
      this.effects.puff(n.x, 0.7, n.z, {
        color: [0xffe08a, 0xff8a1f, 0xff4a14][i % 3]!, size: 0.5, life: 0.3, vx: f.x * v + r.vel.x, vz: f.z * v + r.vel.z, vy: 0.5, alpha: 0.85, grow: 3.4,
      });
    }
  }

  /** A green arc from the arm to its patient, or a wisp over itself. */
  private mendLine(from: Vec2, to: Vec2): void {
    const gap = Math.hypot(to.x - from.x, to.z - from.z);
    const n = gap < 0.5 ? 3 : 12;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.effects.puff(from.x + (to.x - from.x) * t, 1.3 + Math.sin(t * Math.PI) * 0.7, from.z + (to.z - from.z) * t, {
        color: i % 2 ? 0xd8ffe6 : PAINT.mend, size: 0.4, life: 0.45, vy: 0.8, alpha: 0.95, grow: 1.2,
      });
    }
    this.effects.ring(to, 1.9, 0.4, PAINT.mend);
  }

  private poseMover(a: Actor, p: PartModel, state: RobotPart, index: number, heading: number, dt: number, whirl: Robot['whirl']): void {
    if (!p.mover) return;
    const mount = p.fitting.mount;
    if (state.part === 'cannon') {
      p.mover.rotation.y = wrapAngle(state.turret - heading);
      if (p.barrel) p.barrel.position.z = -a.recoil * 0.28;
    } else if (state.part === 'piston') {
      const t = state.active;
      const out = t < 0 ? 0 : t < SHOVE.windup ? -0.15 : 1.1 * (1 - (t - SHOVE.windup) / (SHOVE.extended - SHOVE.windup));
      p.mover.position.z = out;
    } else if (chained(state.part)) {
      const arm = a.arms[index]!;
      const rest = MOUNT_YAW[mount];
      const k = 1 - Math.exp(-7 * dt);
      if (whirl) arm.angle += (whirl.on ? 15 : 6) * dt;
      else arm.angle += wrapAngle(rest - arm.angle) * k;
      const full = whirl ? (whirl.radius - 0.35) / FLAIL_REACH : 0.62;
      arm.reach += ((whirl && !whirl.on ? 0.8 : full) - arm.reach) * k;
      poseChain(p, arm.angle, arm.reach);
    } else if (state.part === 'swing') {
      const arm = a.arms[index]!;
      const swinging = state.active >= 0;
      const angle = swinging ? Duel.swingAngle(mount, state.active, state.back) : armRest(mount);
      // Snap to the simulated angle during the sweep so what you see is what hits.
      const k = 1 - Math.exp(-(!swinging ? 9 : state.active < BLADE.windup ? 45 : 1000) * dt);
      arm.angle += (angle - arm.angle) * k;
      arm.reach += ((swinging ? 1 : 0.62) - arm.reach) * k;
      poseArm(p, arm.angle, arm.reach);
    }
  }

  private poseOverlays(duel: Duel, shown: Placed[], dt: number): void {
    this.cone.mesh.visible = false;
    for (const [i, w] of this.warnings.entries()) {
      const foe = duel.robots[i + 1];
      const at = shown[i + 1];
      for (const o of Object.values(w)) o.mesh.visible = false;
      if (foe && at && !foe.out && !foe.dead) this.poseWarnings(duel, foe, at, w);
    }

    const p = duel.player;
    const me = shown[0]!;
    const guns = p.parts.filter((x) => x.part === 'cannon');
    this.aimLines.forEach((line, i) => {
      const gun = guns[i];
      line.mesh.visible = !!gun?.aiming && duel.phase === 'fight';
      if (!gun || !line.mesh.visible) return;
      const base = Duel.gunBase(p, gun);
      const from = { x: base.x + me.x - p.pos.x, z: base.z + me.z - p.pos.z };
      const wall = duel.physics.rayWall(from, forward(gun.turret), CANNON.range);
      line.set(from.x, from.z, gun.turret, Math.min(wall?.distance ?? CANNON.range, duel.tune.path === 'scatter' ? TUNE.pelletRange : CANNON.range));
    });

    const jets = p.parts.filter((x) => x.part === 'flamer');
    this.burning.forEach((fan, i) => {
      const jet = jets[i];
      fan.mesh.visible = !!jet?.biting;
      if (jet) this.poseFlame(fan, p, me, jet.mount, 0.3);
    });
    this.poseWhirl(this.whirling, p, me);

    const arms = p.parts.filter((x) => x.part === 'swing');
    this.slashes.forEach((fan, i) => {
      const arm = arms[i];
      const u = fan.uniforms;
      if (arm && arm.active >= 0) {
        fan.mesh.visible = true;
        fan.mesh.position.set(me.x, ARM.y, me.z);
        fan.mesh.rotation.y = me.heading + MOUNT_YAW[arm.mount];
        const wide = duel.reachOf(p) / BLADE.reach;
        fan.mesh.scale.set((arm.mount === 'right') !== arm.back ? -wide : wide, 1, wide);
        u.uHead.value = Duel.bladeAngle(arm.active);
        u.uAlpha.value = arm.active > BLADE.windup ? 0.75 : 0;
      } else {
        u.uAlpha.value = Math.max(0, u.uAlpha.value - dt * 6);
        fan.mesh.visible = u.uAlpha.value > 0;
      }
    });

    // Streaks run toward whoever is pulling.
    for (const r of duel.robots) {
      const magnet = r.parts.some((x) => x.part === 'magnet' && x.active >= 0);
      if ((!magnet && !r.intake?.on) || dt <= 0 || r.out) continue;
      for (const other of duel.hostiles(r)) {
        const dx = r.pos.x - other.pos.x;
        const dz = r.pos.z - other.pos.z;
        if (Math.hypot(dx, dz) > (magnet ? MAGNET.range : 9)) continue;
        const t = Math.random() * 0.6;
        this.effects.puff(other.pos.x + dx * t + (Math.random() - 0.5), 0.9, other.pos.z + dz * t + (Math.random() - 0.5), {
          color: magnet ? 0x8fd0ff : 0xffc27a, size: 0.42, life: 0.28, vx: dx * 1.8, vz: dz * 1.8, alpha: 0.9, grow: 0.5,
        });
      }
    }

    this.hurtLife = Math.max(0, this.hurtLife - dt);
    this.hurt.mesh.visible = this.hurtLife > 0;
    this.hurt.mesh.position.set(me.x, 0.09, me.z);
    this.hurt.uniforms.uHead.value = 40 * DEG;
    this.hurt.uniforms.uTail.value = 6;
    this.hurt.uniforms.uAlpha.value = Math.min(1, this.hurtLife * 3);
  }

  private poseFlame(fan: ReturnType<typeof buildFlameFan>, r: Robot, at: Placed, mount: Mount, alpha: number): void {
    const n = Duel.nozzle(r, mount);
    fan.mesh.position.set(n.x + at.x - r.pos.x, 0.058, n.z + at.z - r.pos.z);
    fan.mesh.rotation.y = n.heading;
    fan.uniforms.uHead.value = 2;
    fan.uniforms.uTail.value = 9;
    fan.uniforms.uAlpha.value = alpha;
  }

  private poseWhirl(ring: ReturnType<typeof buildWhirlRing>, r: Robot, at: Placed): void {
    ring.mesh.visible = !!r.whirl;
    if (!r.whirl) return;
    ring.mesh.position.set(at.x, 0.056, at.z);
    ring.mesh.scale.setScalar(r.whirl.radius);
    ring.uniforms.uHead.value = 4;
    ring.uniforms.uTail.value = 40;
    const { uColor, uAlpha } = ring.uniforms;
    if (r.index === 0) uColor.value.set(1, 0.93, 0.7);
    else uColor.value.set(1, r.whirl.on ? 0.14 : 0.62, 0.06);
    uAlpha.value = r.index === 0 ? 0.45 : r.whirl.on ? 0.8 : 0.35 + 0.35 * Math.sin(this.clock * 16) ** 2;
  }

  /** Everything an opponent is about to do, drawn on the floor before it does it. */
  private poseWarnings(duel: Duel, foe: Robot, at: Placed, w: View['warnings'][number]): void {
    const line = foe.chargeLine;
    if (line) {
      const wall = duel.physics.rayWall(at, forward(at.heading), line.length);
      w.chevrons.mesh.visible = true;
      w.chevrons.set(at.x, at.z, at.heading, Math.max(2, wall ? wall.distance : line.length), foe.intent === 'locked', this.clock);
    }
    const saw = foe.find('saw');
    if (saw && (foe.intent === 'spinup' || foe.intent === 'press')) {
      w.saw.mesh.visible = true;
      w.saw.mesh.position.set(at.x, 0.06, at.z);
      w.saw.mesh.rotation.y = at.heading + MOUNT_YAW[saw.mount];
      w.saw.mesh.scale.setScalar(foe.rig.half.x < 0.8 ? 0.8 : 1);
      w.saw.uniforms.uHead.value = 2;
      w.saw.uniforms.uTail.value = 9;
      w.saw.uniforms.uAlpha.value = foe.intent === 'press' ? 0.95 : 0.35 + 0.3 * Math.sin(this.clock * 18) ** 2;
    }
    const gun = foe.find('cannon');
    if (gun && (foe.intent === 'aim' || foe.intent === 'aimlock' || foe.intent === 'fire')) {
      const base = Duel.gunBase(foe, gun);
      const from = { x: base.x + at.x - foe.pos.x, z: base.z + at.z - foe.pos.z };
      const wall = duel.physics.rayWall(from, forward(gun.turret), CANNON.range);
      w.aim.mesh.visible = true;
      w.aim.set(from.x, from.z, gun.turret, wall?.distance ?? CANNON.range, foe.intent !== 'aim');
    }
    if (foe.intent === 'windup' || foe.intent === 'shove') {
      w.shove.mesh.visible = true;
      w.shove.mesh.position.set(at.x, 0.06, at.z);
      w.shove.mesh.rotation.y = at.heading;
      w.shove.uniforms.uHead.value = 2;
      w.shove.uniforms.uTail.value = 9;
      w.shove.uniforms.uAlpha.value = foe.intent === 'shove' ? 0.95 : 0.4 + 0.3 * Math.sin(this.clock * 18) ** 2;
    }
    const jet = foe.find('flamer');
    if (jet && (foe.intent === 'ignite' || foe.intent === 'burn')) {
      w.flame.mesh.visible = true;
      this.poseFlame(w.flame, foe, at, jet.mount, foe.intent === 'burn' ? 0.7 : 0.35 + 0.35 * Math.sin(this.clock * 18) ** 2);
    }
    const arm = foe.find('swing');
    if (arm && (foe.intent === 'swingwarn' || arm.active >= 0)) {
      w.slash.mesh.visible = true;
      w.slash.mesh.position.set(at.x, 0.06, at.z);
      w.slash.mesh.rotation.y = at.heading + MOUNT_YAW[arm.mount];
      w.slash.uniforms.uColor.value.set(1, 0.2, 0.06);
      w.slash.uniforms.uHead.value = 2;
      w.slash.uniforms.uTail.value = 9;
      w.slash.uniforms.uAlpha.value = arm.active >= 0 ? 0.95 : 0.4 + 0.3 * Math.sin(this.clock * 18) ** 2;
    }
    this.poseWhirl(w.whirl, foe, at);
    if (foe.intake) {
      this.cone.mesh.visible = true;
      this.cone.mesh.position.set(at.x, 0.055, at.z);
      this.cone.mesh.rotation.y = at.heading;
      this.cone.uniforms.uHalf.value = foe.intake.half * DEG;
      this.cone.uniforms.uTime.value = this.clock;
      this.cone.uniforms.uOn.value = foe.intake.on ? 1 : 0;
    }
  }

  private moveCamera(duel: Duel, shown: Placed[], dt: number): void {
    const me = shown[0]!;
    const foe = shown[duel.foe.index]!;
    const distance = duel.robots.length > 2 || isBoss(duel.foe.rig.id) ? GROUP_DISTANCE : FIGHT_DISTANCE;
    const intro = duel.phase === 'countdown' && duel.countdown > 0.9;
    const gap = Math.hypot(foe.x - me.x, foe.z - me.z);
    const near = clamp(1.25 - gap / 12, 0, 1);
    const lookK = 1 - Math.exp(-3 * dt);
    const ahead = this.reducedMotion ? 0.04 : 0.11;
    this.look.x += (duel.player.vel.x * ahead - this.look.x) * lookK;
    this.look.z += (duel.player.vel.z * ahead - this.look.z) * lookK;
    let x = me.x + this.look.x + (foe.x - me.x) * 0.42 * near;
    let z = me.z + this.look.z + (foe.z - me.z) * 0.42 * near;
    // Stop short of the fence so most of the picture stays arena.
    const halfView = Math.tan((FOV * DEG) / 2) * distance;
    const maxX = Math.max(0, ARENA.halfX + 2.5 - halfView * this.camera.aspect);
    x = clamp(x, -maxX, maxX);
    z = clamp(z, -5.2, 5.6);
    if (intro) x = z = 0;

    const k = 1 - Math.exp(-(intro ? 4 : 6.5) * dt);
    this.focus.x += (x - this.focus.x) * k;
    this.focus.z += (z - this.focus.z) * k;
    this.distance += ((intro ? INTRO_DISTANCE : distance) - this.distance) * (1 - Math.exp(-3.5 * dt));

    // Back a little with speed and more on a boost, quick to go and slow to return.
    const me0 = duel.player;
    const rush = this.reducedMotion || intro ? 0 : me0.boosting ? 1.9 : clamp(me0.speed / me0.rig.maxSpeed, 0, 1) * 0.5;
    this.rush += (rush - this.rush) * (1 - Math.exp(-(rush > this.rush ? 13 : 3) * dt));
    const far = this.distance + this.rush;

    this.shake = Math.max(0, this.shake - dt * 3.2);
    const s = this.shake * this.shake * 0.55;
    const sx = Math.sin(this.clock * 61) * s;
    const sz = Math.cos(this.clock * 53) * s;
    this.camera.clearViewOffset();
    this.camera.position.set(
      this.focus.x + sx, Math.sin(PITCH) * far, this.focus.z + Math.cos(PITCH) * far + sz);
    this.camera.lookAt(this.focus.x + sx, 0, this.focus.z + sz);

    this.sun.position.set(this.focus.x - 8, 20, this.focus.z + 7);
    this.sun.target.position.set(this.focus.x, 0, this.focus.z);

    // Fade the camera-side fence whenever a robot is tucked behind it.
    const hidden = shown.some((p, i) => !duel.robots[i]!.out && p.z > 0 && insideMargin(p, duel.arena.scale) < 3.2);
    const wall = this.arena.nearWall;
    wall.opacity += ((hidden ? 0.22 : 1) - wall.opacity) * (1 - Math.exp(-9 * dt));
    if (dt === 0 && hidden) wall.opacity = Math.min(wall.opacity, 0.22);
    wall.depthWrite = wall.opacity > 0.9;
  }

  get dead(): boolean {
    return this.renderer.getContext().isContextLost();
  }
}

/** Folded pose. The front arm lies back along the right flank, a side arm points ahead along its own. */
function armRest(mount: Mount): number {
  return mount === 'left' ? 0.12 : mount === 'right' ? -0.12 : -2.5;
}

const chained = (part: PartId): boolean => part === 'flail' || part === 'rotor';

/** `reach` 1 is a chain at full stretch. */
function poseChain(p: PartModel, angle: number, reach: number): void {
  p.mover!.rotation.y = angle;
  p.mover!.children[0]!.scale.z = reach;
  p.barrel!.position.z = FLAIL_REACH * reach;
}

/** Turn an arm so its tip lies at `angle` as seen from the robot's centre, whatever its pivot. */
function poseArm(p: PartModel, angle: number, reach: number): void {
  const side = p.fitting.mount === 'left' ? ARM.sideOffset : p.fitting.mount === 'right' ? -ARM.sideOffset : 0;
  const x = Math.sin(angle) * p.reach * reach - side;
  const z = Math.cos(angle) * p.reach * reach;
  p.mover!.rotation.y = Math.atan2(x, z);
  p.mover!.scale.z = Math.hypot(x, z) / BLADE.reach;
}

function disposeModel(m: RobotModel): void {
  m.material.dispose();
  for (const p of m.parts) {
    p.material.dispose();
    p.frame.material.dispose();
  }
}

function enemyMarker(withBar: boolean): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xff3a22, transparent: true, opacity: 0.85, depthWrite: false });
  const ring = new THREE.Mesh(ringGeo, mat);
  ring.position.y = 0.045;
  const arrow = new THREE.Mesh(arrowGeo, mat);
  arrow.name = 'arrow';
  arrow.rotation.x = Math.PI;
  g.add(ring, arrow);
  if (withBar) {
    // The camera never turns, so a fixed tilt keeps it square to the screen.
    const bar = new THREE.Group();
    bar.position.y = 2.35;
    bar.rotation.x = -PITCH;
    const flat = (color: number) => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true });
    const back = new THREE.Mesh(barBack, flat(0x0d0f10));
    const fill = new THREE.Mesh(barFill, flat(0xf0402a));
    fill.name = 'fill';
    [back.renderOrder, fill.renderOrder] = [6, 7];
    bar.add(back, fill);
    g.add(bar);
  }
  return g;
}

function playerMarker(): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.4, depthWrite: false }));
  ring.position.y = 0.045;
  g.add(ring);
  return g;
}

const BAR = { w: 1.6, h: 0.2 };
const barBack = new THREE.PlaneGeometry(BAR.w + 0.12, BAR.h + 0.12);
const barFill = new THREE.PlaneGeometry(BAR.w, BAR.h);
const ringGeo = new THREE.RingGeometry(1.62, 1.76, 40).rotateX(-Math.PI / 2);
const arrowGeo = new THREE.ConeGeometry(0.3, 0.5, 4);
