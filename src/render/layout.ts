import * as THREE from 'three';
import { BARREL, zoneState, type ArenaDef, type Rect, type ZoneDef } from '../config/arenas';
import { ARENA } from '../config/tuning';
import type { Duel } from '../sim/duel';
import { wallRing } from './arena';
import type { Effects } from './effects';
import { Kit } from './kit';

/** Everything that makes one arena different from the bare yard. */
export interface Layout {
  group: THREE.Group;
  update(duel: Duel, clock: number, dt: number, fx: Effects): void;
  dispose(): void;
}

const solid = () => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.12 });

const RAW = 'varying vec2 vP; uniform vec2 uHalf; void main(){ vP = uv * 2. - 1.; vP *= uHalf; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }';

/** Floor patch drawn in metres, so stripes keep their size whatever the shape. */
function patch<U extends Record<string, THREE.IUniform>>(r: Rect, y: number, body: string, extra: U) {
  const uniforms = { uHalf: { value: new THREE.Vector2(r.hx, r.hz) }, uTime: { value: 0 }, ...extra };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r.hx * 2, r.hz * 2), new THREE.ShaderMaterial({
    uniforms, vertexShader: RAW, transparent: true, depthWrite: false,
    fragmentShader: `varying vec2 vP; uniform vec2 uHalf; uniform float uTime, uWarn, uLive, uFlow; void main(){ ${body} }`,
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(r.x, y, r.z);
  return { mesh, uniforms };
}

/** Quiet hatching at rest, amber filling from the edge as a warning, red while it hurts. */
function zonePatch(z: ZoneDef) {
  return patch(z, 0.035, `
    vec2 e = uHalf - abs(vP); float edge = min(e.x, e.y);
    float rim = step(edge, .14);
    float hatch = step(.5, fract((vP.x + vP.y) * .9));
    float fill = step(edge / min(uHalf.x, uHalf.y), uWarn);
    vec3 col = mix(vec3(.85,.62,.12), vec3(1.,.12,.05), max(uLive, step(.75, uWarn)));
    float a = max(rim * .8, hatch * .22);
    a = max(a, fill * (.38 + .3 * hatch) * step(.001, uWarn));
    a = max(a, uLive * .75);
    gl_FragColor = vec4(mix(col, vec3(.08), (1. - hatch) * rim * .7), a);`,
  { uWarn: { value: 0 }, uLive: { value: 0 } });
}

function container(b: Rect, color: number, k: Kit): void {
  const h = 1.5;
  const at = (x: number, y: number, z: number): [number, number, number] => [b.x + x, y, b.z + z];
  k.box([b.hx * 2, h, b.hz * 2], color, { at: at(0, h / 2, 0) });
  k.box([b.hx * 2 + 0.08, 0.14, b.hz * 2 + 0.08], 0x262c30, { at: at(0, 0.07, 0) });
  // Bright rim on top, so the edge you can hit is easy to see from above.
  for (const s of [-1, 1]) {
    k.box([b.hx * 2 + 0.06, 0.09, 0.14], 0xd9a21b, { at: at(0, h, s * (b.hz - 0.05)) });
    k.box([0.14, 0.09, b.hz * 2 + 0.06], 0xd9a21b, { at: at(s * (b.hx - 0.05), h, 0) });
    k.box([0.5, 0.06, 0.12], 0xf0402a, { at: at(0, h * 0.55, s * (b.hz + 0.02)) });
  }
  const long = b.hx > b.hz;
  const n = Math.round((long ? b.hx : b.hz) * 3);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * 2 * (long ? b.hx : b.hz);
    k.box(long ? [0.1, h - 0.3, b.hz * 2 + 0.07] : [b.hx * 2 + 0.07, h - 0.3, 0.1], 0x2e363b, { at: at(long ? u : 0, h / 2, long ? 0 : u) });
  }
}

function barrelGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(BARREL.radius, BARREL.radius, 1.05, 0xc4261a, { at: [0, 0.53, 0] }, 14);
  for (const y of [0.3, 0.76]) k.cyl(BARREL.radius + 0.03, BARREL.radius + 0.03, 0.07, 0x5a100a, { at: [0, y, 0] }, 14);
  k.cyl(BARREL.radius - 0.04, BARREL.radius - 0.04, 0.04, 0xf6d44a, { at: [0, 1.07, 0] }, 14);
  k.cyl(0.1, 0.1, 0.1, 0x2b2b2d, { at: [0.18, 1.1, 0] }, 8);
  k.slab([[0, 0.24], [0.2, -0.12], [-0.2, -0.12]], 1.09, 1.12, 0, 0x1a1204);
  return k.build();
}

function pressGeometry(z: Rect): THREE.BufferGeometry {
  const k = new Kit();
  k.box([z.hx * 2, 0.7, z.hz * 2], 0x59636a, { at: [0, 0.35, 0] });
  k.box([z.hx * 2 + 0.1, 0.16, z.hz * 2 + 0.1], 0xd9a21b, { at: [0, 0.1, 0] });
  k.box([z.hx * 1.1, 0.4, z.hz * 1.1], 0x39424a, { at: [0, 0.9, 0] });
  k.cyl(0.4, 0.4, 5, 0x8d969b, { at: [0, 3.4, 0] }, 12);
  return k.build();
}

function grateGeometry(z: Rect): THREE.BufferGeometry {
  const k = new Kit();
  const long = z.hx > z.hz;
  const [l, w] = long ? [z.hx, z.hz] : [z.hz, z.hx];
  const n = Math.round(l * 3);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * 2 * l;
    k.box(long ? [0.1, 0.03, w * 2] : [w * 2, 0.03, 0.1], 0x14171a, { at: [long ? u : 0, 0.02, long ? 0 : u] });
  }
  return k.build();
}

/** Spikes along the inside of a pit wall. */
function spikedRim(scale: number, k: Kit): void {
  const [hx, hz, ch] = [ARENA.halfX * scale, ARENA.halfZ * scale, ARENA.chamfer * scale];
  const row = (x0: number, z0: number, x1: number, z1: number) => {
    const l = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(2, Math.round(l / 0.75));
    // Inward normal: the arena is centred on the origin.
    let nx = (z1 - z0) / l;
    let nz = -(x1 - x0) / l;
    if (nx * (x0 + x1) + nz * (z0 + z1) > 0) [nx, nz] = [-nx, -nz];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      k.cyl(0, 0.13, 0.5, 0xdfe6e8, {
        at: [x0 + (x1 - x0) * t - nx * 0.02, 0.55, z0 + (z1 - z0) * t - nz * 0.02], rot: [Math.PI / 2, 0, -Math.atan2(nx, nz)],
      }, 5);
    }
  };
  for (const s of [-1, 1]) {
    row(-hx + ch, s * hz, hx - ch, s * hz);
    row(s * hx, -hz + ch, s * hx, hz - ch);
    for (const t of [-1, 1]) row(s * (hx - ch), t * hz, s * hx, t * (hz - ch));
  }
}

export function buildLayout(def: ArenaDef, nearWall: THREE.Material): Layout {
  const group = new THREE.Group();
  const own: { dispose(): void }[] = [];
  const add = <M extends THREE.Material>(geo: THREE.BufferGeometry, mat: M, shared = false) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    own.push(geo);
    if (!shared) own.push(mat);
    return m;
  };

  if (def.scale < 1) {
    const { far, near } = wallRing(def.scale);
    add(far, solid());
    add(near, nearWall, true).castShadow = false;
    const spikes = new Kit();
    spikedRim(def.scale, spikes);
    add(spikes.build(), solid());
    // The unused yard outside drops into shadow.
    const shade = new THREE.Shape();
    const outline = (path: THREE.Path, k: number) => {
      const [hx, hz, ch] = [ARENA.halfX * k, ARENA.halfZ * k, ARENA.chamfer * k];
      path.moveTo(-hx + ch, -hz);
      for (const [x, y] of [[hx - ch, -hz], [hx, -hz + ch], [hx, hz - ch], [hx - ch, hz], [-hx + ch, hz], [-hx, hz - ch], [-hx, -hz + ch]] as const) path.lineTo(x, y);
      path.closePath();
    };
    outline(shade, 1);
    const hole = new THREE.Path();
    outline(hole, def.scale);
    shade.holes.push(hole);
    const dark = add(new THREE.ShapeGeometry(shade).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b0d0f, transparent: true, opacity: 0.72, depthWrite: false }));
    dark.position.y = 0.022;
    dark.castShadow = false;
  }

  if (def.blocks.length) {
    const k = new Kit();
    const tones = [0x5a7280, 0x7c5a42, 0x5f6f58, 0x6a5a72, 0x74624a];
    def.blocks.forEach((b, i) => container(b, tones[i % tones.length]!, k));
    add(k.build(), solid());
  }

  const barrels = def.barrels.map((b) => {
    const m = add(barrelGeometry(), solid());
    m.position.set(b.x, 0, b.z);
    return m;
  });

  const belts = def.belts.map((b) => {
    const p = patch(b, 0.03, `
      float across = abs(vP.x) / uHalf.x;
      float c = fract((-vP.y * uFlow + abs(vP.x) * .55) * .8 - uTime);
      float chev = smoothstep(.4,.46,c) * smoothstep(1.,.94,c) * step(across, .86);
      float rail = step(.92, across);
      gl_FragColor = vec4(mix(vec3(.1,.115,.125), vec3(.85,.88,.86), chev * .38 + rail * .5), .92);`,
    { uFlow: { value: Math.sign(b.vz) || 1 } });
    group.add(p.mesh);
    own.push(p.mesh.geometry, p.mesh.material);
    return { ...p, speed: Math.abs(b.vz || b.vx) * 0.8 };
  });

  const zones = def.zones.map((z) => {
    const p = zonePatch(z);
    group.add(p.mesh);
    own.push(p.mesh.geometry, p.mesh.material);
    if (z.kind === 'vent') {
      add(grateGeometry(z), solid()).position.set(z.x, 0, z.z);
      return { z, p, head: null, spit: 0 };
    }
    const mat = solid();
    mat.transparent = true;
    const head = add(pressGeometry(z), mat);
    head.position.set(z.x, 3.4, z.z);
    return { z, p, head, spit: 0 };
  });

  return {
    group,
    update(duel, clock, dt, fx) {
      duel.barrels.forEach((b, i) => {
        const m = barrels[i]!;
        m.visible = !b.gone;
        const lit = b.fuse !== null && !b.gone;
        m.material.emissive.setHex(0xffffff);
        m.material.emissiveIntensity = lit ? 0.35 + 0.35 * Math.sin(clock * 40) : 0;
        m.scale.setScalar(lit ? 1 + 0.18 * (1 - b.fuse! / BARREL.fuse) : 1);
        if (lit && dt > 0) fx.spark(b, { x: Math.random() - 0.5, z: Math.random() - 0.5 }, 2, 4, 1.1);
      });
      // The belt runs on the fight's clock, so it stops with a pause.
      for (const b of belts) b.uniforms.uTime.value = (clock * b.speed) % 1;
      for (const v of zones) {
        const s = duel.phase === 'countdown' ? { phase: 'idle' as const, t: 0 } : zoneState(v.z, duel.time);
        v.p.uniforms.uWarn.value = s.phase === 'warn' ? Math.max(0.05, s.t) : 0;
        v.p.uniforms.uLive.value = s.phase === 'live' ? 1 : 0;
        if (v.head) {
          const mat = v.head.material;
          // It shudders while it warns, then drops, and is see-through whenever it is up.
          const y = s.phase === 'live' ? 0.02 + 3.2 * Math.max(0, (s.t - 0.7) / 0.3)
            : s.phase === 'warn' ? 3.3 - 0.5 * s.t + 0.05 * Math.sin(clock * 50) : 3.3;
          v.head.position.y = y;
          mat.opacity = s.phase === 'live' ? 0.92 : s.phase === 'warn' ? 0.34 : 0.2;
          mat.depthWrite = s.phase === 'live';
          v.head.castShadow = s.phase !== 'idle';
        } else if (s.phase !== 'idle' && dt > 0) {
          v.spit -= dt;
          while (v.spit <= 0) {
            const live = s.phase === 'live';
            v.spit += live ? 0.012 / fx.density : 0.09;
            const x = v.z.x + (Math.random() * 2 - 1) * v.z.hx;
            const z = v.z.z + (Math.random() * 2 - 1) * v.z.hz;
            if (live) fx.puff(x, 0.3, z, { color: Math.random() < 0.4 ? 0xffe08a : 0xff6a1f, size: 0.8, life: 0.34, vy: 4.5, alpha: 0.85, grow: 0.5 });
            else fx.puff(x, 0.15, z, { color: 0xb8b4ac, size: 0.35, life: 0.5, vy: 1.6, alpha: 0.4, grow: 2 });
          }
        }
      }
    },
    dispose() {
      for (const o of own) o.dispose();
    },
  };
}
