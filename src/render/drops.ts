import * as THREE from 'three';
import { CRANE_AI } from '../config/tuning';
import type { Drop } from '../sim/duel';
import { Kit } from './kit';
import { PAINT } from './models';

/** Height things hang at while they wait, and how long the fall itself takes. */
const HANG = 6.5;
const FALL = 0.28;

function wreckGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.box([1.5, 0.6, 2.3], 0x7a3b2c, { at: [0, 0.5, 0], rot: [0, 0.2, 0.08] });
  k.box([1.2, 0.46, 1.1], 0x59636a, { at: [0.05, 0.98, -0.2], rot: [0.05, 0.25, -0.1] });
  k.box([1.55, 0.16, 0.3], PAINT.bone, { at: [0.1, 0.5, 1.12], rot: [0, 0.2, 0.2] });
  k.box([0.9, 0.12, 0.7], PAINT.amber, { at: [-0.2, 0.84, 0.75], rot: [0.3, 0.3, 0.1] });
  for (const [x, z] of [[-0.8, 0.8], [0.78, 0.6], [0.8, -0.8]] as const) k.cyl(0.32, 0.32, 0.24, 0x15181a, { at: [x, 0.34, z], rot: [0, 0, Math.PI / 2 + 0.2] }, 10);
  return k.build();
}

function magnetGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.85, 0.95, 0.34, 0x2b3136, { at: [0, 0.2, 0] }, 18);
  k.cyl(0.98, 0.98, 0.12, 0xd9a21b, { at: [0, 0.12, 0] }, 18);
  k.cyl(0.3, 0.5, 0.3, 0x59636a, { at: [0, 0.5, 0] }, 12);
  k.cyl(0.34, 0.34, 0.06, 0x8fd0ff, { at: [0, 0.66, 0] }, 12);
  k.box([0.07, 8, 0.07], 0x1d2225, { at: [0, 4.6, 0] });
  return k.build();
}

/** Marked spots on the floor and what comes down on them. */
export class Drops {
  readonly group = new THREE.Group();
  private solid = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7, metalness: 0.1 });
  private rim = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
  private disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  private wreck = wreckGeometry();
  private magnet = magnetGeometry();
  private slots = Array.from({ length: 6 }, () => {
    const paint = () => new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, depthWrite: false });
    const rim = new THREE.Mesh(this.rim, paint());
    const fill = new THREE.Mesh(this.disc, paint());
    const thing = new THREE.Mesh(this.wreck, this.solid);
    thing.castShadow = true;
    rim.position.y = 0.062;
    fill.position.y = 0.06;
    const node = new THREE.Group();
    node.add(rim, fill, thing);
    node.visible = false;
    this.group.add(node);
    return { node, rim, fill, thing };
  });

  update(list: readonly Drop[], clock: number): void {
    this.slots.forEach((s, i) => {
      const d = list[i];
      s.node.visible = !!d;
      if (!d) return;
      const pulls = d.kind === 'magnet';
      s.node.position.set(d.pos.x, 0, d.pos.z);
      const u = Math.min(1, d.age / d.warn);
      const blink = u > 0.7 ? 0.55 + 0.45 * Math.sin(clock * 30) : 0.9;
      const live = d.age < d.warn;
      // A magnet's circle is how far it pulls. A wreck's is where it hurts.
      const size = pulls ? CRANE_AI.pullRange : d.radius;
      const wave = pulls && d.down ? 1 - ((clock * 1.6) % 1) : u;
      s.rim.scale.setScalar(size);
      s.fill.scale.setScalar(Math.max(0.01, size * wave));
      for (const m of [s.rim, s.fill]) m.material.color.setHex(pulls ? 0x5fb4ff : 0xff3a1a);
      s.rim.material.opacity = live ? blink : pulls ? 0.7 : 0;
      s.fill.material.opacity = pulls ? (d.down ? 0.2 : 0.12) : live ? 0.18 + 0.3 * u : 0;

      s.thing.geometry = pulls ? this.magnet : this.wreck;
      const left = d.warn - d.age;
      const after = d.age - d.warn;
      if (left > 0) {
        const fall = Math.min(1, left / FALL);
        s.thing.position.y = HANG * (1 - (1 - fall) ** 2);
        s.thing.rotation.y = d.id * 1.7 + (pulls ? 0 : left * 0.6);
        // It comes into view over its mark, never out of nowhere in front of the camera.
        s.thing.scale.setScalar(Math.min(1, d.age / 0.25));
      } else {
        const gone = pulls ? Math.max(0, after - CRANE_AI.pull + 0.2) / 0.2 : Math.max(0, after - 0.6) / 0.3;
        s.thing.position.y = pulls ? gone * 3 : -gone * 1.2;
        s.thing.scale.setScalar(pulls ? 1 : 1 - gone * 0.5);
      }
    });
  }

  clear(): void { for (const s of this.slots) s.node.visible = false; }
}
