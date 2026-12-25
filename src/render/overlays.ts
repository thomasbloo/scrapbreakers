import * as THREE from 'three';
import { BLADE, CANNON, FLAME, HARVESTER_AI, SHOVE } from '../config/tuning';
import { DEG } from '../sim/math';

const RAW = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }';

/** Floor strip that starts at the robot and runs forward along +z. */
function strip(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  g.rotateY(Math.PI);
  g.translate(0, 0, 0.5);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms, vertexShader: RAW, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  m.frustumCulled = false;
  m.visible = false;
  return m;
}

export interface Chevrons {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  set(x: number, z: number, heading: number, length: number, locked: boolean, time: number): void;
}

/** The Rammer's announced charge lane. Amber while tracking, solid red once locked. */
export function buildChevrons(): Chevrons {
  const u = { uLen: { value: 9 }, uTime: { value: 0 }, uLock: { value: 0 } };
  const mesh = strip(`
    varying vec2 vUv; uniform float uLen, uTime, uLock;
    void main(){
      float x = abs(vUv.x - .5) * 2.; float d = vUv.y * uLen;
      float c = fract((d + x * .8) / 1.3 - uTime * mix(1.2, 3., uLock));
      float chev = smoothstep(.42,.48,c) * smoothstep(1.,.94,c) * step(x, .86);
      float rail = step(.9, x);
      vec3 col = mix(vec3(1.,.62,.08), vec3(1.,.13,.06), uLock);
      float a = max(chev * mix(.6,.95,uLock), rail * .9) + mix(.10,.24,uLock);
      a *= smoothstep(0., .6, d) * smoothstep(uLen, uLen - .5, d);
      gl_FragColor = vec4(col, a);
    }`, u);
  return {
    mesh,
    set(x, z, heading, length, locked, time) {
      mesh.position.set(x, 0.05, z);
      mesh.rotation.y = heading;
      mesh.scale.set(2.1, 1, length);
      u.uLen.value = length;
      u.uTime.value = time;
      u.uLock.value = locked ? 1 : 0;
    },
  };
}

/** `threat` is an enemy's line: wider, amber while it tracks you, red once it will not move. */
export function buildAimLine(threat = false) {
  const u = { uLen: { value: CANNON.range }, uColor: { value: threat ? new THREE.Vector3(1, 0.6, 0.1) : new THREE.Vector3(1, 0.95, 0.78) }, uSolid: { value: 0 } };
  const mesh = strip(`
    varying vec2 vUv; uniform float uLen, uSolid; uniform vec3 uColor;
    void main(){
      float x = abs(vUv.x - .5) * 2.; float d = vUv.y * uLen;
      float dash = max(uSolid, step(.35, fract(d / .8)));
      float a = smoothstep(1., .3, x) * dash * smoothstep(1., 1.8, d) * (1. - vUv.y * .55);
      gl_FragColor = vec4(uColor, a * .85);
    }`, u);
  return {
    mesh,
    set(x: number, z: number, heading: number, length: number, locked = false) {
      if (threat) u.uColor.value.set(1, locked ? 0.12 : 0.6, locked ? 0.05 : 0.1);
      u.uSolid.value = locked ? 1 : 0;
      mesh.position.set(x, 0.07, z);
      mesh.rotation.y = heading;
      mesh.scale.set(threat ? 0.5 : 0.24, 1, length);
      u.uLen.value = length;
    },
  };
}

/** Flat ring sector whose shader reveals only part of it. Angle 0 points along +z. */
export function buildFan(inner: number, outer: number, halfDeg: number, color: THREE.Vector3) {
  const seg = 40;
  const pos: number[] = [];
  const data: number[] = [];
  for (let i = 0; i < seg; i++) {
    for (const [a, r] of [[i, 0], [i + 1, 0], [i + 1, 1], [i, 0], [i + 1, 1], [i, 1]] as const) {
      const angle = (-halfDeg + (2 * halfDeg * a) / seg) * DEG;
      const rad = inner + (outer - inner) * r;
      pos.push(Math.sin(angle) * rad, 0, Math.cos(angle) * rad);
      data.push(angle, r);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(data, 2));
  const u = { uHead: { value: 0 }, uTail: { value: 1 }, uAlpha: { value: 0 }, uColor: { value: color } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: u, vertexShader: RAW, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    fragmentShader: `
      varying vec2 vUv; uniform float uHead, uTail, uAlpha; uniform vec3 uColor;
      void main(){
        float t = (uHead - vUv.x) / uTail;
        if (t < 0. || t > 1.) discard;
        gl_FragColor = vec4(uColor, uAlpha * (1. - t) * (.25 + .75 * vUv.y * vUv.y));
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, uniforms: u };
}

export const buildSlashFan = () => buildFan(0.7, BLADE.reach, BLADE.arcDeg / 2, new THREE.Vector3(1, 0.93, 0.7));
export const buildHurtFan = () => buildFan(1.75, 2.35, 32, new THREE.Vector3(1, 0.16, 0.08));

/** Danger zone on the Sidewinder's saw side. */
export const buildSawFan = () => buildFan(1.0, 2.7, 62, new THREE.Vector3(1, 0.18, 0.08));

/** Where fire reaches, measured from the nozzle. */
export const buildFlameFan = () => buildFan(0.1, FLAME.range + 0.3, FLAME.halfDeg + 6, new THREE.Vector3(1, 0.42, 0.06));

/** Everything a whirling chain can hit. Drawn at one metre and scaled to size. */
export const buildWhirlRing = () => buildFan(0.35, 1, 180, new THREE.Vector3(1, 0.62, 0.08));

/** Where a shove will land. */
export const buildShoveFan = () => buildFan(1.0, SHOVE.reach + 0.3, SHOVE.halfArcDeg + 4, new THREE.Vector3(1, 0.2, 0.08));

/** The Harvester's intake: stripes that crawl toward its mouth, amber as a warning, red while it pulls. */
export function buildCone() {
  const { mesh } = buildFan(1.4, HARVESTER_AI.range, HARVESTER_AI.halfDeg, new THREE.Vector3());
  const u = { uHalf: { value: 0 }, uTime: { value: 0 }, uOn: { value: 0 } };
  (mesh.material as THREE.ShaderMaterial).dispose();
  mesh.material = new THREE.ShaderMaterial({
    uniforms: u, vertexShader: RAW, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    fragmentShader: `
      varying vec2 vUv; uniform float uHalf, uTime, uOn;
      void main(){
        float e = uHalf - abs(vUv.x);
        if (e < 0.) discard;
        float band = step(.55, fract(vUv.y * 7. + uTime * mix(.8, 3.2, uOn)));
        float rim = step(e, .035);
        float a = max(rim * .9, mix(.10, .16, uOn) + band * mix(.32, .5, uOn)) * (1. - vUv.y * .5);
        gl_FragColor = vec4(mix(vec3(1.,.62,.08), vec3(1.,.13,.06), uOn), a);
      }`,
  });
  return { mesh, uniforms: u };
}

export function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 6, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,.62)');
  grad.addColorStop(0.65, 'rgba(0,0,0,.38)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
