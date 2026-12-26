import type { PartId } from '../config/parts';
import type { Tune } from '../config/upgrades';
import type { Kit } from './kit';

const HOT = 0x7fe3ff;
const STEEL = 0xaeb8bd;
const BOLT = 0x2b3136;
const EDGE = 0xf4fafb;
const FORWARD: [number, number, number] = [Math.PI / 2, 0, 0];

/** What the workshop adds to a rig's own weapon, so every step can be seen from the fight camera. */
export interface Extras {
  /** Bolted to the housing. */
  fixed(k: Kit, t: Tune): boolean;
  /** On whatever moves: the arm or the gun barrel. */
  moving(k: Kit, t: Tune): boolean;
}

const cage = (k: Kit, w: number, y: number, z: number) => {
  k.box([w, 0.12, 0.3], BOLT, { at: [0, y, z] });
  for (const s of [-1, 1]) {
    k.box([0.14, 0.42, 0.36], STEEL, { at: [s * w / 2, y, z] });
    k.cyl(0.05, 0.05, 0.42, HOT, { at: [s * w / 2, y + 0.1, z], rot: FORWARD }, 6);
  }
};

export const EXTRAS: Partial<Record<PartId, Extras>> = {
  swing: {
    fixed(k, t) {
      if (t.tough) cage(k, 0.8, 0.86, -0.06);
      return t.tough;
    },
    moving(k, t) {
      if (!t.level) return false;
      // Teeth along the cutting edge, and a second row on the back for the way home.
      const sides = t.path === 'double' ? [1, -1] : [1];
      for (const s of sides) {
        for (let i = 0; i < 5; i++) k.box([0.16, 0.06, 0.2], i % 2 ? EDGE : HOT, { at: [s * (0.42 - i * 0.02), 0, 1.5 + i * 0.26], rot: [0, s * 0.7, 0] });
      }
      if (t.path === 'double') k.slab([[-0.2, 3.0], [-0.24, 1.4], [-0.46, 1.5], [-0.5, 2.5]], -0.035, 0.035, 0, EDGE);
      if (t.path === 'long') {
        k.slab([[0.34, 3.0], [0.3, 2.4], [-0.16, 2.4], [-0.16, 3.0], [0.06, 3.6]], -0.05, 0.05, 0.01, EDGE);
        k.box([0.07, 0.1, 1.6], HOT, { at: [0.02, 0.08, 2.3] });
      }
      return true;
    },
  },
  spikes: {
    fixed(k, t) {
      if (t.tough) cage(k, 1.76, 0.44, 0.02);
      if (!t.level) return t.tough;
      if (t.path === 'batter') {
        k.box([1.3, 0.5, 0.34], STEEL, { at: [0, 0.44, 0.34] });
        k.box([1.34, 0.12, 0.38], HOT, { at: [0, 0.6, 0.34] });
        for (const x of [-0.4, 0, 0.4]) k.box([0.12, 0.4, 0.06], BOLT, { at: [x, 0.42, 0.53] });
      } else if (t.path === 'drill') {
        for (const x of [-0.47, 0.47]) {
          k.cyl(0, 0.26, 0.9, STEEL, { at: [x, 0.46, 0.56], rot: FORWARD }, 8);
          for (let i = 0; i < 3; i++) k.cyl(0.09 + i * 0.075, 0.12 + i * 0.075, 0.08, i % 2 ? EDGE : HOT, { at: [x, 0.46, 0.76 - i * 0.24], rot: [Math.PI / 2 + 0.2, 0, 0] }, 8);
        }
      } else for (const x of [-0.47, 0, 0.47]) k.cyl(0, 0.13, 0.72, HOT, { at: [x, 0.5, 0.4], rot: FORWARD }, 5);
      return true;
    },
    moving: () => false,
  },
  cannon: {
    fixed(k, t) {
      if (t.tough) {
        k.cyl(0.46, 0.5, 0.16, STEEL, { at: [0, 0.02, 0] }, 8);
        for (let i = 0; i < 4; i++) k.cyl(0.05, 0.05, 0.2, HOT, { at: [Math.sin(i * 1.57 + 0.8) * 0.44, 0.04, Math.cos(i * 1.57 + 0.8) * 0.44] }, 6);
      }
      return t.tough;
    },
    moving(k, t) {
      if (!t.level) return false;
      if (t.path === 'scatter') {
        k.cyl(0.36, 0.14, 0.5, STEEL, { at: [0, 0.14, 1.3], rot: FORWARD }, 10);
        k.cyl(0.38, 0.38, 0.08, HOT, { at: [0, 0.14, 1.56], rot: FORWARD }, 10);
      } else if (t.path === 'pierce') {
        for (const x of [-0.16, 0.16]) k.box([0.09, 0.2, 1.7], STEEL, { at: [x, 0.14, 1.3] });
        for (const z of [0.8, 1.2, 1.6, 2.0]) k.box([0.42, 0.07, 0.1], HOT, { at: [0, 0.27, z] });
      } else {
        k.cyl(0.19, 0.19, 0.12, HOT, { at: [0, 0.14, 1.3], rot: FORWARD }, 10);
        k.cyl(0.16, 0.16, 0.3, STEEL, { at: [0, 0.14, 0.9], rot: FORWARD }, 10);
      }
      return true;
    },
  },
  mines: {
    fixed(k, t) {
      if (t.tough) cage(k, 1.16, 0.46, 0.14);
      if (!t.level) return t.tough;
      k.box([1.0, 0.06, 0.12], HOT, { at: [0, 0.5, 0.42] });
      if (t.path === 'cluster') {
        for (const x of [-0.52, 0, 0.52]) {
          k.cyl(0.18, 0.2, 0.13, STEEL, { at: [x, 0.78, 0.18] }, 10);
          k.cyl(0.07, 0.07, 0.07, 0xff4a2a, { at: [x, 0.88, 0.18] }, 8);
        }
        k.box([1.4, 0.07, 0.4], BOLT, { at: [0, 0.7, 0.18] });
      } else if (t.path === 'shock') {
        for (const x of [-0.26, 0.26]) {
          k.cyl(0.05, 0.05, 0.6, BOLT, { at: [x, 0.9, 0.1] }, 6);
          for (const y of [0.8, 0.96, 1.12]) k.cyl(0.15, 0.15, 0.05, HOT, { at: [x, y, 0.1] }, 10);
        }
      }
      return true;
    },
    moving: () => false,
  },
};
