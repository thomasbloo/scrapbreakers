import * as THREE from 'three';
import { ARENA } from '../config/tuning';
import { makeRng } from '../sim/math';
import { Kit } from './kit';

const { halfX: HX, halfZ: HZ, chamfer: CH, wallHeight: WH } = ARENA;

function floorTexture(): THREE.CanvasTexture {
  const S = 56; // pixels per metre
  const c = document.createElement('canvas');
  c.width = HX * 2 * S;
  c.height = HZ * 2 * S;
  const g = c.getContext('2d')!;
  const rng = makeRng(11);
  g.fillStyle = '#6a7175';
  g.fillRect(0, 0, c.width, c.height);
  // Poured slabs, each a slightly different grey.
  const slab = 5 * S;
  for (let y = 0; y < c.height; y += slab) {
    for (let x = 0; x < c.width; x += slab) {
      g.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '0,0,0'},${(0.015 + rng() * 0.035).toFixed(3)})`;
      g.fillRect(x, y, slab, slab);
    }
  }
  for (let i = 0; i < 4200; i++) {
    g.fillStyle = rng() > 0.45 ? 'rgba(20,24,27,.10)' : 'rgba(235,240,240,.07)';
    g.fillRect(rng() * c.width, rng() * c.height, 1 + rng() * 3, 1 + rng() * 3);
  }
  // Old oil and tyre scuffs.
  for (let i = 0; i < 9; i++) {
    const x = rng() * c.width;
    const y = rng() * c.height;
    const r = 25 + rng() * 60;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(25,28,30,.22)');
    grad.addColorStop(1, 'rgba(25,28,30,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.strokeStyle = 'rgba(28,32,35,.42)';
  g.lineWidth = 3;
  g.beginPath();
  for (let x = slab; x < c.width; x += slab) { g.moveTo(x, 0); g.lineTo(x, c.height); }
  for (let y = slab; y < c.height; y += slab) { g.moveTo(0, y); g.lineTo(c.width, y); }
  g.stroke();

  // Painted markings: centre ring, start boxes, worn hazard border.
  g.strokeStyle = 'rgba(240,232,210,.5)';
  g.lineWidth = 0.14 * S;
  g.beginPath();
  g.arc(c.width / 2, c.height / 2, 3 * S, 0, Math.PI * 2);
  g.moveTo(c.width / 2, 0); g.lineTo(c.width / 2, c.height / 2 - 3 * S);
  g.moveTo(c.width / 2, c.height / 2 + 3 * S); g.lineTo(c.width / 2, c.height);
  g.stroke();
  for (const s of [-1, 1]) {
    const x = c.width / 2 + s * ARENA.spawnX * S;
    g.strokeRect(x - 1.6 * S, c.height / 2 - 1.4 * S, 3.2 * S, 2.8 * S);
  }
  const outline = (inset: number) => {
    const w = c.width;
    const h = c.height;
    const k = CH * S;
    const i = inset * S;
    const e = i * 0.4142;
    g.beginPath();
    g.moveTo(k + e, i); g.lineTo(w - k - e, i); g.lineTo(w - i, k + e); g.lineTo(w - i, h - k - e);
    g.lineTo(w - k - e, h - i); g.lineTo(k + e, h - i); g.lineTo(i, h - k - e); g.lineTo(i, k + e);
    g.closePath();
  };
  outline(0.35);
  g.lineWidth = 0.5 * S;
  g.strokeStyle = '#25292c';
  g.stroke();
  g.setLineDash([0.55 * S, 0.55 * S]);
  g.strokeStyle = '#d9a21b';
  g.stroke();
  g.setLineDash([]);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Arena {
  group: THREE.Group;
  /** Camera-side walls, faded when they would hide a robot. */
  nearWall: THREE.MeshStandardMaterial;
  /** Shrinking overtime boundary. */
  setZone(scale: number, visible: boolean, time: number): void;
}

function wallRun(k: Kit, x: number, z: number, length: number, yaw: number): void {
  const at = (y: number): [number, number, number] => [x, y, z];
  const rot: [number, number, number] = [0, yaw, 0];
  k.box([length, WH, 0.5], 0x4a545a, { at: at(WH / 2), rot });
  k.box([length, 0.16, 0.62], 0x2b3135, { at: at(0.08), rot });
  k.box([length, 0.1, 0.6], 0xd9a21b, { at: at(WH + 0.02), rot });
  // Black bars across the yellow cap.
  const n = Math.round(length / 1.4);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * length;
    const px = x + Math.cos(yaw) * u;
    const pz = z - Math.sin(yaw) * u;
    k.box([0.5, 0.11, 0.62], 0x1d2022, { at: [px, WH + 0.025, pz], rot });
    if (i % 2 === 0) k.box([0.14, WH, 0.66], 0x39424a, { at: [px, WH / 2, pz], rot });
  }
}

/** Unlit yard beyond the fence: containers, crushed cars and lamp posts. */
function yard(): THREE.BufferGeometry {
  const k = new Kit();
  const rng = makeRng(23);
  const tones = [0x3c4a52, 0x5a4233, 0x46505a, 0x4d3a36, 0x3b4540, 0x57503f];
  const pick = () => tones[Math.floor(rng() * tones.length)]!;
  for (let x = -20; x <= 20; x += 5.2) {
    const stack = 1 + Math.floor(rng() * 2);
    for (let s = 0; s < stack; s++) {
      const c = pick();
      const z = -HZ - 4.2 - rng() * 0.8;
      const tilt = (rng() - 0.5) * 0.12;
      k.box([4.8, 1.9, 2], c, { at: [x + (rng() - 0.5), 0.95 + s * 1.92, z], rot: [0, tilt, 0] });
      for (let r = -2; r <= 2; r++) {
        k.box([0.12, 1.7, 0.1], 0x23292d, { at: [x + r * 0.95, 0.95 + s * 1.92, z + 1.02], rot: [0, tilt, 0] });
      }
    }
  }
  for (const s of [-1, 1]) {
    for (let z = -10; z <= 9; z += 2.4) {
      for (let i = 0; i < 2; i++) {
        k.box([1.5 + rng() * 1.2, 0.5 + rng() * 0.5, 1.5 + rng()], pick(), {
          at: [s * (HX + 3 + rng() * 2.4), 0.35 + i * 0.7, z + rng()], rot: [0, rng() * 3, (rng() - 0.5) * 0.4],
        });
      }
    }
    for (const z of [-HZ - 1.6, 0]) {
      k.cyl(0.1, 0.14, 4.6, 0x23292d, { at: [s * (HX + 1.7), 2.3, z] }, 6);
      k.box([0.5, 0.2, 0.9], 0x23292d, { at: [s * (HX + 1.4), 4.6, z] });
    }
  }
  return k.build();
}

const flat = -Math.PI / 2;

/** Fence around an arena of the given size: the three far sides, and the camera side on its own. */
export function wallRing(scale: number): { far: THREE.BufferGeometry; near: THREE.BufferGeometry } {
  const [hx, hz, ch] = [HX * scale, HZ * scale, CH * scale];
  const T = 0.25;
  const d = T * Math.SQRT1_2;
  const diag = ch * Math.SQRT2 + 0.3;
  const corner = (k: Kit, sx: number, sz: number) =>
    wallRun(k, sx * (hx - ch / 2 + d), sz * (hz - ch / 2 + d), diag, sx * sz * (Math.PI / 4));
  const far = new Kit();
  wallRun(far, 0, -hz - T, (hx - ch) * 2 + 0.3, 0);
  wallRun(far, -hx - T, 0, (hz - ch) * 2 + 0.3, Math.PI / 2);
  wallRun(far, hx + T, 0, (hz - ch) * 2 + 0.3, Math.PI / 2);
  corner(far, -1, -1);
  corner(far, 1, -1);
  const near = new Kit();
  wallRun(near, 0, hz + T, (hx - ch) * 2 + 0.3, 0);
  corner(near, -1, 1);
  corner(near, 1, 1);
  return { far: far.build(), near: near.build() };
}

/**
 * Everything else stands on these two, so they are painted first, in order, and leave no depth behind.
 * Letting the depth test sort two huge planes 4 cm apart made half the floor flicker away.
 */
function flatten(m: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, order: number): void {
  m.renderOrder = order;
  m.material.depthWrite = m.material.depthTest = false;
}

export function buildArena(): Arena {
  const group = new THREE.Group();

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), new THREE.MeshStandardMaterial({ color: 0x272c2f, roughness: 1 }));
  ground.rotation.x = flat;
  ground.position.y = -0.04;
  flatten(ground, -2);
  group.add(ground);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(HX * 2, HZ * 2),
    new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.92 }),
  );
  floor.rotation.x = flat;
  floor.receiveShadow = true;
  flatten(floor, -1);
  group.add(floor);

  const wallMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, metalness: 0.1 });
  const ring = wallRing(1);
  const farMesh = new THREE.Mesh(ring.far, wallMat());
  farMesh.castShadow = true;
  group.add(farMesh);

  const nearWall = wallMat();
  nearWall.transparent = true;
  group.add(new THREE.Mesh(ring.near, nearWall));

  // Solid corner fill so the floor texture does not poke out past the chamfer.
  const fill = new Kit();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const o = 0.3;
      fill.box([CH * Math.SQRT2 + 1.4, 0.06, 2.2], 0x272c2f, {
        at: [sx * (HX - CH / 2 + 0.78 + o * 0.7), 0.0, sz * (HZ - CH / 2 + 0.78 + o * 0.7)], rot: [0, sx * sz * (Math.PI / 4), 0],
      });
    }
  }
  group.add(new THREE.Mesh(fill.build(), wallMat()));
  group.add(new THREE.Mesh(yard(), wallMat()));

  const zoneMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uScale: { value: 1 }, uTime: { value: 0 }, uHalf: { value: new THREE.Vector3(HX, HZ, CH) } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `
      varying vec2 vP; uniform float uScale, uTime; uniform vec3 uHalf;
      void main(){
        vec2 a = abs(vP); vec3 h = uHalf * uScale;
        float m = min(min(h.x - a.x, h.y - a.y), (h.x + h.y - h.z - a.x - a.y) * .7071);
        float edge = smoothstep(.22, .06, abs(m));
        float hatch = step(.5, fract((vP.x + vP.y) * .7 + uTime * .5));
        float outside = step(m, 0.);
        float alpha = max(edge * .95, outside * (.26 + .16 * hatch));
        if (alpha < .01) discard;
        gl_FragColor = vec4(mix(vec3(.86,.10,.05), vec3(1.,.55,.3), edge), alpha);
      }`,
  });
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ * 2), zoneMat);
  zone.rotation.x = flat;
  zone.position.y = 0.03;
  zone.visible = false;
  group.add(zone);

  return {
    group, nearWall,
    setZone(scale, visible, time) {
      zone.visible = visible;
      zoneMat.uniforms.uScale!.value = scale;
      zoneMat.uniforms.uTime!.value = time;
    },
  };
}
