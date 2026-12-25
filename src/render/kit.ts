import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];
interface Placement { at?: V3; rot?: V3; scale?: V3 }

/**
 * Bolts simple shapes together into one vertex-coloured geometry, so a whole
 * robot body costs a single draw call.
 */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: number, p: Placement = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(p.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
      new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
    g.computeVertexNormals();
    const c = new THREE.Color(color);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }

  box(size: V3, color: number, p: Placement = {}): this {
    return this.add(new THREE.BoxGeometry(...size), color, p);
  }

  /** Same part on both sides of the centre line. */
  pair(size: V3, color: number, p: { at: V3; rot?: V3 }): this {
    const r = p.rot ?? [0, 0, 0];
    this.box(size, color, p);
    return this.box(size, color, { at: [-p.at[0], p.at[1], p.at[2]], rot: [r[0], -r[1], -r[2]] });
  }

  cyl(r0: number, r1: number, h: number, color: number, p: Placement = {}, sides = 10): this {
    return this.add(new THREE.CylinderGeometry(r0, r1, h, sides), color, p);
  }

  /** Vertical prism from a convex outline in x/z, with an optional inset top. */
  slab(outline: [number, number][], y0: number, y1: number, inset: number, color: number, p: Placement = {}): this {
    const v: number[] = [];
    const top = outline.map(([x, z]) => {
      const l = Math.hypot(x, z) || 1;
      return [x - (x / l) * inset, z - (z / l) * inset] as [number, number];
    });
    const n = outline.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [ax, az] = outline[i]!;
      const [bx, bz] = outline[j]!;
      const [cx, cz] = top[j]!;
      const [dx, dz] = top[i]!;
      v.push(ax, y0, az, bx, y0, bz, cx, y1, cz, ax, y0, az, cx, y1, cz, dx, y1, dz);
      if (i > 0 && i < n - 1) v.push(top[0]![0], y1, top[0]![1], dx, y1, dz, cx, y1, cz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    return this.add(g, color, p);
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return merged;
  }
}

/** Hull outline seen from above, wound so side faces point outward. */
export function hullOutline(hx: number, front: number, back: number, noseX: number, tailX: number, cut: number): [number, number][] {
  return [
    [noseX, front], [hx, front - cut], [hx, -back + cut], [tailX, -back],
    [-tailX, -back], [-hx, -back + cut], [-hx, front - cut], [-noseX, front],
  ];
}
