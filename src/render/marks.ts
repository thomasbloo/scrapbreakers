import * as THREE from 'three';
import type { Vec2 } from '../sim/math';

const QUADS = 420;
/** Seconds until a mark has worn away. */
const LIFE = 7;
/** Shorter steps than this wait, so a slow slide does not eat the whole pool. */
const STEP = 0.22;
/** A jump longer than this is a new mark, not a stretched one. */
const JUMP = 1.5;

interface End { left: Vec2; right: Vec2; at: Vec2; dark: number }

/** Rubber on the floor: one ring buffer of strips in one draw call, oldest overwritten first. */
export class TyreMarks {
  readonly mesh: THREE.Mesh;
  private pos = new THREE.BufferAttribute(new Float32Array(QUADS * 12), 3);
  /** Darkness, and when it was laid. */
  private ink = new THREE.BufferAttribute(new Float32Array(QUADS * 8), 2);
  private time = { value: 0 };
  private next = 0;
  private ends = new Map<number, End>();

  constructor() {
    const geo = new THREE.BufferGeometry();
    const index = new Uint16Array(QUADS * 6);
    for (let i = 0; i < QUADS; i++) index.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.ink.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('aInk', this.ink);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: this.time },
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: `attribute vec2 aInk; uniform float uTime; varying float vA;
        void main(){ vA = aInk.x * clamp(1. - (uTime - aInk.y) / ${LIFE.toFixed(1)}, 0., 1.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: 'varying float vA; void main(){ if (vA < .01) discard; gl_FragColor = vec4(.07, .075, .08, vA); }',
    }));
    this.mesh.frustumCulled = false;
    this.clear();
  }

  /** Move one wheel along. `dark` from 0 for rolling cleanly to 1 for a locked wheel. */
  lay(wheel: number, at: Vec2, width: number, dark: number, clock: number): void {
    const end = this.ends.get(wheel);
    if (dark <= 0.02) {
      if (end) this.ends.delete(wheel);
      return;
    }
    if (!end) {
      this.ends.set(wheel, { left: at, right: at, at, dark: 0 });
      return;
    }
    const dx = at.x - end.at.x;
    const dz = at.z - end.at.z;
    const d = Math.hypot(dx, dz);
    if (d < STEP) return;
    if (d > JUMP) {
      this.ends.set(wheel, { left: at, right: at, at, dark: 0 });
      return;
    }
    // As wide as the tyre is seen from the way it travels.
    const n = { x: (dz / d) * width / 2, z: (-dx / d) * width / 2 };
    const left = { x: at.x + n.x, z: at.z + n.z };
    const right = { x: at.x - n.x, z: at.z - n.z };
    const from = end.dark ? end : { left: { x: end.at.x + n.x, z: end.at.z + n.z }, right: { x: end.at.x - n.x, z: end.at.z - n.z } };
    const i = this.next * 4;
    this.next = (this.next + 1) % QUADS;
    [from.left, from.right, left, right].forEach((p, k) => {
      this.pos.setXYZ(i + k, p.x, 0.012, p.z);
      this.ink.setXY(i + k, (k < 2 ? end.dark : dark) * 0.62, clock);
    });
    this.pos.needsUpdate = this.ink.needsUpdate = true;
    this.ends.set(wheel, { left, right, at, dark });
  }

  update(clock: number): void { this.time.value = clock; }

  clear(): void {
    this.ends.clear();
    this.ink.array.fill(0);
    this.ink.needsUpdate = true;
  }
}
