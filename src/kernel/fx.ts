import * as THREE from "three";
import type { FxSpec } from "./types";
import { hexToRgb } from "./noise";

/** FX presets (distilled from fx.lab.*: campfire, sparks, smoke, dust … plus weather). */
export const FX_PRESETS: Record<string, FxSpec> = {
  fire: { preset: "fire", count: 320, size: 0.55, speed: 1.7, spread: 0.45, life: 1.3, gravity: -1.2, turbulence: 0.9, colorA: "#ffd27a", colorB: "#c21800", additive: true, volume: 0, intensity: 1 },
  smoke: { preset: "smoke", count: 140, size: 1.4, speed: 0.7, spread: 0.5, life: 4.2, gravity: -0.35, turbulence: 0.7, colorA: "#9a9a9e", colorB: "#2c2c30", additive: false, volume: 0, intensity: 0.55 },
  sparks: { preset: "sparks", count: 160, size: 0.09, speed: 4.6, spread: 1, life: 1.2, gravity: 6, turbulence: 0.1, colorA: "#fff0b8", colorB: "#ff4a0a", additive: true, volume: 0, intensity: 1 },
  embers: { preset: "embers", count: 100, size: 0.1, speed: 0.9, spread: 0.7, life: 3.4, gravity: -0.3, turbulence: 1.3, colorA: "#ffb050", colorB: "#601000", additive: true, volume: 0, intensity: 1 },
  snow: { preset: "snow", count: 2200, size: 0.09, speed: 0.4, spread: 0, life: 0, gravity: 1.1, turbulence: 0.5, colorA: "#ffffff", colorB: "#dfe8ff", additive: false, volume: 36, intensity: 0.95 },
  rain: { preset: "rain", count: 3000, size: 0.045, speed: 0, spread: 0, life: 0, gravity: 16, turbulence: 0.05, colorA: "#a9bdd6", colorB: "#7d93b3", additive: false, volume: 30, intensity: 0.5 },
  dust: { preset: "dust", count: 600, size: 0.1, speed: 0.1, spread: 0, life: 0, gravity: 0.03, turbulence: 0.6, colorA: "#d8c9a6", colorB: "#a89878", additive: false, volume: 22, intensity: 0.4 },
};

export const FX_NAMES = Object.keys(FX_PRESETS);

const VERT = /* glsl */ `
attribute float aAge;
attribute float aSeed;
uniform float uSize;
uniform float uScale;
uniform float uGrow;
uniform vec3 uAnchor;
uniform float uVol;
varying float vAge;
varying float vFade;
void main() {
  vAge = aAge;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  float edge = 1.0;
  if (uVol > 0.0) {
    vec3 d = abs(wp.xyz - uAnchor) / uVol;
    edge = 1.0 - smoothstep(0.34, 0.5, max(d.x, max(d.y, d.z)));
  }
  vFade = edge;
  float grow = mix(1.0, uGrow, aAge);
  gl_PointSize = clamp(uSize * grow * (0.6 + 0.8 * aSeed) * uScale / max(0.1, -mv.z), 1.0, 96.0);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform float uAlpha;
varying float vAge;
varying float vFade;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float soft = pow(1.0 - d, 1.6);
  vec3 col = mix(uA, uB, clamp(vAge, 0.0, 1.0));
  float a = soft * uAlpha * vFade * (1.0 - smoothstep(0.5, 1.0, vAge)) * smoothstep(0.0, 0.06, vAge + 0.06);
  gl_FragColor = vec4(col, a);
}`;

export class FxSystem {
  readonly points: THREE.Points;
  private n: number;
  private pos: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private ageAttr: THREE.BufferAttribute;
  private posAttr: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;
  private t = Math.random() * 100;
  private vol: number;
  private initialised = false;

  constructor(public spec: FxSpec) {
    this.n = Math.max(1, Math.min(6000, Math.round(spec.count)));
    this.vol = spec.volume;
    this.pos = new Float32Array(this.n * 3);
    this.vel = new Float32Array(this.n * 3);
    this.age = new Float32Array(this.n);
    this.life = new Float32Array(this.n);
    const seed = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) seed[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.ageAttr = new THREE.BufferAttribute(new Float32Array(this.n), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", this.posAttr);
    geo.setAttribute("aAge", this.ageAttr);
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const [ar, ag, ab] = hexToRgb(spec.colorA);
    const [br, bg, bb] = hexToRgb(spec.colorB);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: spec.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uSize: { value: spec.size },
        uScale: { value: 600 },
        uGrow: { value: spec.additive ? 0.35 : 1.8 },
        uA: { value: new THREE.Vector3(ar, ag, ab) },
        uB: { value: new THREE.Vector3(br, bg, bb) },
        uAlpha: { value: spec.intensity },
        uAnchor: { value: new THREE.Vector3() },
        uVol: { value: spec.volume },
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  private spawn(i: number, anchor?: THREE.Vector3, warm = false) {
    const s = this.spec;
    const p = i * 3;
    if (this.vol > 0) {
      const a = anchor ?? ZERO;
      this.pos[p] = a.x + (Math.random() - 0.5) * this.vol;
      this.pos[p + 1] = a.y + (warm ? (Math.random() - 0.5) * this.vol : this.vol * 0.5);
      this.pos[p + 2] = a.z + (Math.random() - 0.5) * this.vol;
      this.vel[p] = (Math.random() - 0.5) * 0.2;
      this.vel[p + 1] = 0;
      this.vel[p + 2] = (Math.random() - 0.5) * 0.2;
      this.age[i] = 0.3;
      this.life[i] = 1e9;
      return;
    }
    const r = Math.sqrt(Math.random()) * s.spread * 0.5;
    const th = Math.random() * Math.PI * 2;
    this.pos[p] = Math.cos(th) * r;
    this.pos[p + 1] = Math.random() * 0.05;
    this.pos[p + 2] = Math.sin(th) * r;
    const sp = s.speed * (0.6 + Math.random() * 0.6);
    const rising = s.gravity < 0;
    const lateral = rising ? 0.25 : 1;
    this.vel[p] = (Math.random() - 0.5) * s.spread * sp * lateral;
    this.vel[p + 1] = rising ? sp : sp * (0.5 + Math.random() * 0.5);
    this.vel[p + 2] = (Math.random() - 0.5) * s.spread * sp * lateral;
    this.life[i] = s.life * (0.6 + Math.random() * 0.8);
    this.age[i] = warm ? Math.random() * this.life[i] : 0;
  }

  update(dt: number, scale: number, anchor?: THREE.Vector3) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const s = this.spec;
    const u = this.mat.uniforms;
    u.uScale.value = scale;
    if (anchor) u.uAnchor.value.copy(anchor);
    if (!this.initialised) {
      for (let i = 0; i < this.n; i++) this.spawn(i, anchor, true);
      this.initialised = true;
    }
    const half = this.vol / 2;
    const rising = s.gravity < 0;
    const a = anchor ?? ZERO;
    const tb = s.turbulence;
    const t = this.t;
    for (let i = 0; i < this.n; i++) {
      const p = i * 3;
      if (this.vol > 0) {
        const px = this.pos[p];
        const py = this.pos[p + 1];
        const pz = this.pos[p + 2];
        this.vel[p] += Math.sin(t * 0.9 + py * 0.6 + i) * tb * dt * 0.8;
        this.vel[p + 2] += Math.cos(t * 0.8 + px * 0.5 + i * 1.7) * tb * dt * 0.8;
        this.vel[p] *= 0.98;
        this.vel[p + 2] *= 0.98;
        this.pos[p] = px + this.vel[p] * dt;
        this.pos[p + 1] = py - s.gravity * dt * (0.7 + ((i * 7) % 10) * 0.05);
        this.pos[p + 2] = pz + this.vel[p + 2] * dt;
        let dx = this.pos[p] - a.x;
        let dy = this.pos[p + 1] - a.y;
        let dz = this.pos[p + 2] - a.z;
        if (dx > half) dx -= this.vol;
        else if (dx < -half) dx += this.vol;
        if (dy > half) dy -= this.vol;
        else if (dy < -half) dy += this.vol;
        if (dz > half) dz -= this.vol;
        else if (dz < -half) dz += this.vol;
        this.pos[p] = a.x + dx;
        this.pos[p + 1] = a.y + dy;
        this.pos[p + 2] = a.z + dz;
        continue;
      }
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.spawn(i);
        continue;
      }
      const px = this.pos[p];
      const py = this.pos[p + 1];
      const pz = this.pos[p + 2];
      this.vel[p] += (Math.sin(t * 2.1 + py * 2.3 + i * 0.37) * tb - (rising ? px * 1.6 : 0)) * dt * 2;
      this.vel[p + 2] += (Math.cos(t * 1.9 + py * 2.1 + i * 0.53) * tb - (rising ? pz * 1.6 : 0)) * dt * 2;
      this.vel[p + 1] -= s.gravity * dt;
      this.pos[p] = px + this.vel[p] * dt;
      this.pos[p + 1] = py + this.vel[p + 1] * dt;
      this.pos[p + 2] = pz + this.vel[p + 2] * dt;
      if (this.pos[p + 1] < 0 && !rising) {
        this.pos[p + 1] = 0;
        this.vel[p + 1] *= -0.3;
        this.vel[p] *= 0.6;
        this.vel[p + 2] *= 0.6;
      }
    }
    const ageA = this.ageAttr.array as Float32Array;
    if (this.vol > 0) ageA.fill(0.3);
    else for (let i = 0; i < this.n; i++) ageA[i] = this.age[i] / this.life[i];
    this.ageAttr.needsUpdate = true;
    this.posAttr.needsUpdate = true;
  }

  setAlpha(v: number) {
    this.mat.uniforms.uAlpha.value = v;
  }

  dispose() {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}

const ZERO = new THREE.Vector3();
