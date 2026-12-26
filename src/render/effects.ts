import * as THREE from 'three';
import type { Vec2 } from '../sim/math';

const SPARKS = 140;
const PUFFS = 320;
const DEBRIS = 36;
const SHOTS = 40;
const MINES = 10;

interface Particle { life: number; max: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number }
const blank = (): Particle => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1 });

/** Fixed pools for every cosmetic particle. Nothing here feeds back into the simulation. */
export class Effects {
  readonly group = new THREE.Group();
  /** 0..1 multiplier used by the low quality and reduced motion settings. */
  density = 1;

  private sparks = Array.from({ length: SPARKS }, blank);
  private sparkGeo = new THREE.BufferGeometry();
  private nextSpark = 0;

  private puffs = Array.from({ length: PUFFS }, () => ({ ...blank(), r: 1, g: 1, b: 1, grow: 1, alpha: 1 }));
  private puffGeo = new THREE.BufferGeometry();
  private puffMat: THREE.ShaderMaterial;
  private nextPuff = 0;

  private debris = Array.from({ length: DEBRIS }, () => ({ ...blank(), spin: 0, ax: 0 }));
  private debrisMesh: THREE.InstancedMesh;
  private nextDebris = 0;

  private rings: { mesh: THREE.Mesh; life: number; max: number; size: number }[] = [];
  private shots: THREE.InstancedMesh;
  private mines: THREE.InstancedMesh;
  private lamps: THREE.InstancedMesh;
  private tmp = new THREE.Object3D();
  private color = new THREE.Color();

  constructor() {
    const dynamic = (n: number, size: number) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.sparkGeo.setAttribute('position', dynamic(SPARKS * 2, 3));
    this.sparkGeo.setAttribute('color', dynamic(SPARKS * 2, 3));
    const lines = new THREE.LineSegments(this.sparkGeo, new THREE.LineBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));

    this.puffGeo.setAttribute('position', dynamic(PUFFS, 3));
    this.puffGeo.setAttribute('aColor', dynamic(PUFFS, 4));
    this.puffGeo.setAttribute('aSize', dynamic(PUFFS, 1));
    this.puffMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: { value: 400 } },
      vertexShader: `
        attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vC;
        void main(){ vC = aColor; vec4 mv = modelViewMatrix * vec4(position,1.);
          gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        varying vec4 vC;
        void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5,.18,d) * vC.a;
          if (a < .01) discard; gl_FragColor = vec4(vC.rgb, a); }`,
    });
    const points = new THREE.Points(this.puffGeo, this.puffMat);

    this.debrisMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.34, 0.1, 0.24), new THREE.MeshStandardMaterial({ roughness: 0.7 }), DEBRIS);
    this.shots = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.13, 0.13, 1.1), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }), SHOTS);
    this.mines = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.26, 0.36, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0x4a5257, roughness: 0.6, flatShading: true }), MINES);
    this.lamps = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8), new THREE.MeshBasicMaterial(), MINES);
    for (const m of [lines, points, this.debrisMesh, this.shots, this.mines, this.lamps]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.82, 1, 32),
        new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.rings.push({ mesh, life: 0, max: 1, size: 1 });
      this.group.add(mesh);
    }
    this.clear();
  }

  setViewScale(pixelsPerUnitAtOne: number): void {
    this.puffMat.uniforms.uScale!.value = pixelsPerUnitAtOne;
  }

  spark(at: Vec2, dir: Vec2, count: number, speed: number, y = 0.7): void {
    const n = Math.ceil(count * this.density);
    const base = Math.atan2(dir.x, dir.z);
    for (let i = 0; i < n; i++) {
      const p = this.sparks[this.nextSpark]!;
      this.nextSpark = (this.nextSpark + 1) % SPARKS;
      const a = base + (Math.random() - 0.5) * 1.5;
      const v = speed * (0.35 + Math.random() * 0.9);
      p.life = p.max = 0.18 + Math.random() * 0.3;
      p.x = at.x; p.y = y; p.z = at.z;
      p.vx = Math.sin(a) * v; p.vz = Math.cos(a) * v; p.vy = 1 + Math.random() * 5;
    }
  }

  puff(x: number, y: number, z: number, o: {
    color: number; size: number; life: number; vx?: number; vy?: number; vz?: number; grow?: number; alpha?: number;
  }): void {
    const p = this.puffs[this.nextPuff]!;
    this.nextPuff = (this.nextPuff + 1) % PUFFS;
    // Raw display-space colour, since this shader skips colour management.
    p.r = ((o.color >> 16) & 255) / 255; p.g = ((o.color >> 8) & 255) / 255; p.b = (o.color & 255) / 255;
    p.x = x; p.y = y; p.z = z;
    p.vx = o.vx ?? 0; p.vy = o.vy ?? 0; p.vz = o.vz ?? 0;
    p.life = p.max = o.life;
    p.size = o.size; p.grow = o.grow ?? 1.6; p.alpha = o.alpha ?? 0.6;
  }

  dust(at: Vec2, dir: Vec2, count: number): void {
    for (let i = 0; i < Math.ceil(count * this.density); i++) {
      const s = (Math.random() - 0.5) * 4;
      this.puff(at.x, 0.2, at.z, {
        color: 0xb9b3a4, size: 0.5 + Math.random() * 0.5, life: 0.35 + Math.random() * 0.3, alpha: 0.4,
        vx: dir.x * 2 + dir.z * s, vz: dir.z * 2 - dir.x * s, vy: 0.7,
      });
    }
  }

  flash(at: Vec2, size: number, y = 0.8): void {
    this.puff(at.x, y, at.z, { color: 0xfff3cf, size, life: 0.1, alpha: 0.95, grow: 1.3 });
  }

  ring(at: Vec2, size: number, life: number, color: number): void {
    const r = this.rings.reduce((a, b) => (a.life < b.life ? a : b));
    r.life = r.max = life;
    r.size = size;
    r.mesh.position.set(at.x, 0.12, at.z);
    (r.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  wreck(at: Vec2, colors: number[]): void {
    this.ring(at, 5, 0.5, 0xffc069);
    this.flash(at, 4.5);
    for (let i = 0; i < 26 * this.density; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 1 + Math.random() * 4;
      const hot = i % 3 === 0;
      this.puff(at.x, 0.6, at.z, {
        color: hot ? 0xff8a2b : 0x3a3a3c, size: 0.7 + Math.random(), life: hot ? 0.35 : 0.9 + Math.random() * 0.7,
        vx: Math.sin(a) * v, vz: Math.cos(a) * v, vy: 1 + Math.random() * 2.5, alpha: hot ? 0.9 : 0.55, grow: 2,
      });
      if (i % 4 === 0) this.spark(at, { x: Math.sin(a), z: Math.cos(a) }, 7, 11);
    }
    this.scrap(at, colors, DEBRIS / 2);
  }

  /** Loose chunks that tumble and settle. Purely decorative. */
  scrap(at: Vec2, colors: number[], count: number): void {
    for (let i = 0; i < count; i++) {
      const j = this.nextDebris;
      this.nextDebris = (this.nextDebris + 1) % DEBRIS;
      const d = this.debris[j]!;
      const a = Math.random() * Math.PI * 2;
      const v = 2 + Math.random() * 6;
      d.life = d.max = 60;
      d.x = at.x; d.y = 0.8; d.z = at.z;
      d.vx = Math.sin(a) * v; d.vz = Math.cos(a) * v; d.vy = 3 + Math.random() * 5;
      d.spin = (Math.random() - 0.5) * 16; d.ax = Math.random() * 3; d.size = 0.6 + Math.random() * 1.1;
      this.debrisMesh.setColorAt(j, this.color.setHex(colors[i % colors.length]!));
    }
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
  }

  setShots(list: { x: number; z: number; heading: number; size: number }[]): void {
    for (let i = 0; i < SHOTS; i++) {
      const s = list[i];
      this.tmp.scale.setScalar(s?.size ?? 0);
      this.tmp.position.set(s?.x ?? 0, 1.1, s?.z ?? 0);
      this.tmp.rotation.set(0, s?.heading ?? 0, 0);
      this.tmp.updateMatrix();
      this.shots.setMatrixAt(i, this.tmp.matrix);
    }
    this.shots.instanceMatrix.needsUpdate = true;
  }

  /** Mines on the floor. Yours blink amber, theirs red, and an unarmed one stays dark. */
  setMines(list: { x: number; z: number; mine: boolean; armed: boolean; age: number }[], clock: number): void {
    for (let i = 0; i < MINES; i++) {
      const m = list[i];
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.scale.setScalar(m ? 1 : 0);
      this.tmp.position.set(m?.x ?? 0, m ? 0.08 + Math.max(0, 0.7 - m.age * 4) : 0, m?.z ?? 0);
      this.tmp.updateMatrix();
      this.mines.setMatrixAt(i, this.tmp.matrix);
      this.tmp.position.y += 0.12;
      this.tmp.updateMatrix();
      this.lamps.setMatrixAt(i, this.tmp.matrix);
      const lit = m?.armed && Math.sin(clock * 9 + i) > -0.2;
      this.lamps.setColorAt(i, this.color.setHex(!lit ? 0x2a1512 : m!.mine ? 0xffb52e : 0xff3018));
    }
    this.mines.instanceMatrix.needsUpdate = this.lamps.instanceMatrix.needsUpdate = true;
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
  }

  /** A jagged streak of light between two robots. */
  bolt(from: Vec2, to: Vec2): void {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const n = 14;
    let bend = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (i % 3 === 0) bend = i === 0 || i === n ? 0 : (Math.random() - 0.5) * 0.34;
      this.puff(from.x + dx * t - dz * bend, 1.7 - 0.8 * t, from.z + dz * t + dx * bend, {
        color: i % 2 ? 0xffffff : 0x8fe6ff, size: 0.34, life: 0.2, alpha: 1, grow: 1.4,
      });
    }
    this.flash(to, 1.6);
    this.spark(to, { x: dx, z: dz }, 10, 9);
  }

  update(dt: number): void {
    const pos = this.sparkGeo.getAttribute('position') as THREE.BufferAttribute;
    const col = this.sparkGeo.getAttribute('color') as THREE.BufferAttribute;
    this.sparks.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt;
        p.vy -= 16 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.4; }
      }
      const k = Math.max(0, p.life / p.max);
      const tail = k > 0 ? 0.035 : 0;
      pos.setXYZ(i * 2, p.x, p.y, p.z);
      pos.setXYZ(i * 2 + 1, p.x - p.vx * tail, p.y - p.vy * tail, p.z - p.vz * tail);
      col.setXYZ(i * 2, k, k * 0.8, k * 0.45);
      col.setXYZ(i * 2 + 1, k * 0.9, k * 0.35, 0);
    });
    pos.needsUpdate = col.needsUpdate = true;

    const pp = this.puffGeo.getAttribute('position') as THREE.BufferAttribute;
    const pc = this.puffGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const ps = this.puffGeo.getAttribute('aSize') as THREE.BufferAttribute;
    this.puffs.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt;
        const drag = Math.exp(-2.5 * dt);
        p.vx *= drag; p.vz *= drag;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      }
      const k = Math.max(0, p.life / p.max);
      pp.setXYZ(i, p.x, p.y, p.z);
      pc.setXYZW(i, p.r, p.g, p.b, p.alpha * k);
      ps.setX(i, k > 0 ? p.size * (1 + (1 - k) * (p.grow - 1)) : 0);
    });
    pp.needsUpdate = pc.needsUpdate = ps.needsUpdate = true;

    this.debris.forEach((d, i) => {
      if (d.life > 0 && (d.y > 0.06 || d.vy !== 0)) {
        d.vy -= 18 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.ax += d.spin * dt;
        if (d.y <= 0.06) {
          d.y = 0.06;
          d.vx *= 0.5; d.vz *= 0.5; d.spin *= 0.4;
          d.vy = Math.abs(d.vy) > 1.5 ? -d.vy * 0.35 : 0;
          if (d.vy === 0) d.ax = Math.round(d.ax / Math.PI) * Math.PI;
        }
      }
      this.tmp.scale.setScalar(d.life > 0 ? d.size : 0);
      this.tmp.position.set(d.x, d.y, d.z);
      this.tmp.rotation.set(d.ax, i, 0);
      this.tmp.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.tmp.matrix);
    });
    this.debrisMesh.instanceMatrix.needsUpdate = true;

    for (const r of this.rings) {
      r.life -= dt;
      r.mesh.visible = r.life > 0;
      const t = 1 - r.life / r.max;
      r.mesh.scale.setScalar(0.3 + r.size * (1 - (1 - t) * (1 - t)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t) * 0.8;
    }
  }

  clear(): void {
    for (const p of [...this.sparks, ...this.puffs, ...this.debris]) p.life = 0;
    for (const r of this.rings) r.life = 0;
    this.setShots([]);
    this.setMines([], 0);
  }
}
