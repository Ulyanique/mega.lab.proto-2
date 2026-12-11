import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { WorldSpec } from "@/kernel/types";
import { Terrain } from "@/kernel/terrain";
import { FxSystem } from "@/kernel/fx";
import { defaultSteel, materialToThree } from "@/kernel/bridge";
import { clamp01, ihash, lerp, smoothstep } from "@/kernel/noise";
import { CHUNK, avgColor, buildChunkGeometry, makeTerrainMaterial } from "./chunk";
import { isOutsideRelicSpawnZone, relicScaleForSize } from "./relic";

export interface Hud {
  x: number;
  y: number;
  z: number;
  biome: string;
  fps: number;
  time: string;
  chunks: number;
  pending: number;
  fly: boolean;
  locked: boolean;
  underwater: boolean;
}

interface Chunk {
  group: THREE.Group;
  geo: THREE.BufferGeometry;
  inst: THREE.InstancedMesh[];
  fires: { x: number; y: number; z: number }[];
}

const EYE = 1.7;
const NO_KEYS = new Set<string>();
const mulberry32 = (a: number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const mix3 = (a: number[], b: number[], t: number) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const SKY_VERT = `varying vec3 vDir;
void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`;
const SKY_FRAG = `uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uNight;
varying vec3 vDir;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = mix(uHor, uTop, pow(clamp(h, 0.0, 1.0), 0.5));
  col = mix(col, uHor, smoothstep(0.02, -0.12, h));
  float sd = max(dot(d, uSun), 0.0);
  col += uSunCol * (pow(sd, 1200.0) * 8.0 + pow(sd, 14.0) * 0.4 + pow(sd, 3.0) * 0.1);
  float st = step(0.9965, hash(floor(d * 240.0))) * smoothstep(0.02, 0.35, h) * uNight;
  col += vec3(st);
  gl_FragColor = vec4(col, 1.0);
}`;

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(72, 1, 0.1, 1800);
  private skyMat: THREE.ShaderMaterial;
  private sky: THREE.Mesh;
  private hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a3326, 0.6);
  private sun = new THREE.DirectionalLight(0xfff0d8, 3);
  private moon = new THREE.DirectionalLight(0x8fa6ff, 0);
  private lamp = new THREE.PointLight(0xff8a3a, 0, 30, 2);
  private water: THREE.Mesh;
  private fog = new THREE.FogExp2(0xaabbcc, 0.004);

  private spec: WorldSpec | null = null;
  private terrain = new Terrain({ seed: 7, amp: 90, freq: 0.004, octaves: 5, ridged: 0.35, warp: 0.5, sea: 0, temperature: 0.5, moisture: 0.5 });
  private terrainMat: THREE.MeshStandardMaterial | null = null;
  private chunks = new Map<string, Chunk>();
  private queue: { cx: number; cz: number; key: string; d: number }[] = [];
  private lastCx = 1e9;
  private lastCz = 1e9;
  private dirty = true;

  private pineGeo: THREE.BufferGeometry;
  private broadGeo: THREE.BufferGeometry;
  private rockGeo: THREE.BufferGeometry;
  private treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
  private rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true, color: "#8a857d" });
  private logGeo = new THREE.CylinderGeometry(0.13, 0.13, 1.5, 7);
  private logMat = new THREE.MeshStandardMaterial({ color: "#4a3120", roughness: 1 });
  private steel = defaultSteel();

  private pos = new THREE.Vector3(0, 40, 0);
  private spawnPosition = { x: 0, z: 0 };
  private vy = 0;
  private yaw = 0;
  private pitch = -0.05;
  private onGround = false;
  private fly = false;
  private keys = new Set<string>();
  private locked = false;
  private time = 10;
  private bob = 0;

  private weather: FxSystem | null = null;
  private fires = new Map<string, { fx: FxSystem; x: number; y: number; z: number; logs: THREE.Group | null }>();
  private spawnFire: { x: number; y: number; z: number } | null = null;
  private spawnLogs: THREE.Group | null = null;
  private fireTimer = 0;

  private raf = 0;
  private last = 0;
  private frames = 0;
  private fpsAcc = 0;
  private fps = 60;
  private hudTimer = 0;
  private disposed = false;
  private biome = "—";
  private onKey: (e: KeyboardEvent, down: boolean) => void;
  private onMove: (e: MouseEvent) => void;
  private onLock: () => void;
  private canvas: HTMLCanvasElement;

  constructor(
    canvas: HTMLCanvasElement,
    context: WebGLRenderingContext | WebGL2RenderingContext,
    private onHud: (h: Hud) => void,
  ) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene.fog = this.fog;
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera, this.hemi, this.sun, this.sun.target, this.moon, this.moon.target, this.lamp);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -75;
    sc.right = sc.top = 75;
    sc.near = 1;
    sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;

    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Vector3() },
        uHor: { value: new THREE.Vector3() },
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Vector3(1, 0.9, 0.7) },
        uNight: { value: 0 },
      },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1000;
    this.scene.add(this.sky);

    const wg = new THREE.PlaneGeometry(3600, 3600, 1, 1);
    wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: "#1f6a86", transparent: true, opacity: 0.8, roughness: 0.08, metalness: 0.1 }));
    this.water.receiveShadow = false;
    this.scene.add(this.water);

    // shared prop geometry
    const col = (g: THREE.BufferGeometry, hex: string) => {
      const c = new THREE.Color(hex);
      const n = g.index ? g.toNonIndexed() : g.clone();
      n.deleteAttribute("uv");
      const arr = new Float32Array(n.getAttribute("position").count * 3);
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = c.r;
        arr[i + 1] = c.g;
        arr[i + 2] = c.b;
      }
      n.setAttribute("color", new THREE.BufferAttribute(arr, 3));
      return n;
    };
    const trunk = (h: number, r: number) => {
      const g = new THREE.CylinderGeometry(r * 0.7, r, h, 6);
      g.translate(0, h / 2, 0);
      return col(g, "#4b3424");
    };
    const cone = (r: number, h: number, y: number, hex: string) => {
      const g = new THREE.ConeGeometry(r, h, 7);
      g.translate(0, y + h / 2, 0);
      return col(g, hex);
    };
    this.pineGeo = mergeGeometries([trunk(2.4, 0.28), cone(2.1, 3.4, 1.5, "#2c5a35"), cone(1.65, 3, 3.3, "#2f6139"), cone(1.1, 2.6, 5, "#356a3f")])!;
    const crown = new THREE.IcosahedronGeometry(2.1, 1);
    crown.scale(1, 0.85, 1);
    crown.translate(0, 4.4, 0);
    this.broadGeo = mergeGeometries([trunk(3.2, 0.3), col(crown, "#52853a")])!;
    const rg = new THREE.IcosahedronGeometry(1, 1);
    const rp = rg.getAttribute("position");
    for (let i = 0; i < rp.count; i++) {
      const k = 0.78 + (ihash(Math.round(rp.getX(i) * 50), Math.round(rp.getY(i) * 50), Math.round(rp.getZ(i) * 50)) % 100) / 220;
      rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k * 0.8, rp.getZ(i) * k);
    }
    rg.computeVertexNormals();
    this.rockGeo = rg;

    this.onKey = (e, down) => {
      const tg = e.target as HTMLElement | null;
      if (down && tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.tagName === "SELECT" || tg.isContentEditable)) return;
      const k = e.code;
      if (down) this.keys.add(k);
      else this.keys.delete(k);
      if (!down || !this.locked) return;
      if (k === "KeyF") this.fly = !this.fly;
      if (k === "KeyT") this.time = (this.time + 1) % 24;
      if (k === "KeyR" && this.spec) this.respawn();
      if (["Space", "ArrowUp", "ArrowDown"].includes(k)) e.preventDefault();
    };
    this.onMove = (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * 0.0022));
    };
    this.onLock = () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.keys.clear();
    };
    window.addEventListener("keydown", (this.kd = (e) => this.onKey(e, true)));
    window.addEventListener("keyup", (this.ku = (e) => this.onKey(e, false)));
    document.addEventListener("mousemove", this.onMove);
    document.addEventListener("pointerlockchange", this.onLock);
    this.raf = requestAnimationFrame(this.frame);
  }
  private kd: (e: KeyboardEvent) => void;
  private ku: (e: KeyboardEvent) => void;

  lock() {
    void this.canvas.requestPointerLock?.();
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private ground(x: number, z: number) {
    const sea = this.spec?.terrain.sea ?? 0;
    return Math.max(this.terrain.height(x, z), sea - 1.4);
  }

  private respawn() {
    const sp = this.terrain.spawn();
    this.spawnPosition = sp;
    this.pos.set(sp.x, this.ground(sp.x, sp.z) + EYE, sp.z);
    this.vy = 0;
    this.makeSpawnFire(sp.x, sp.z);
  }

  private makeSpawnFire(sx: number, sz: number) {
    if (this.spawnLogs) {
      this.scene.remove(this.spawnLogs);
      this.spawnLogs = null;
    }
    if (!this.spec?.flame || this.spec.campfireRate <= 0) {
      this.spawnFire = null;
      return;
    }
    const x = sx + 5;
    const z = sz + 3;
    const y = this.terrain.height(x, z);
    this.spawnFire = { x, y, z };
    this.spawnLogs = this.makeLogs();
    this.spawnLogs.position.set(x, y, z);
    this.scene.add(this.spawnLogs);
  }

  private makeLogs(): THREE.Group {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(this.logGeo, this.logMat);
      m.rotation.set(Math.PI / 2 - 0.35, (i / 3) * Math.PI * 2, 0, "YXZ");
      m.position.y = 0.2;
      m.castShadow = true;
      g.add(m);
    }
    return g;
  }

  setWorld(spec: WorldSpec) {
    const prev = this.spec;
    this.spec = spec;
    const terrainChanged = !prev || JSON.stringify(prev.terrain) !== JSON.stringify(spec.terrain);
    this.terrain = new Terrain(spec.terrain);
    this.clearChunks();
    this.terrainMat?.dispose();
    this.terrainMat = makeTerrainMaterial(spec.palette);
    this.rockMat.color.copy(avgColor(spec.palette.rock, "#8a857d")).multiplyScalar(1.1);
    this.weather?.points.removeFromParent();
    this.weather?.dispose();
    this.weather = spec.weather ? new FxSystem(spec.weather) : null;
    if (this.weather) this.scene.add(this.weather.points);
    for (const f of this.fires.values()) {
      f.fx.points.removeFromParent();
      f.fx.dispose();
      if (f.logs) this.scene.remove(f.logs);
    }
    this.fires.clear();
    if (terrainChanged) this.respawn();
    else this.makeSpawnFire(this.pos.x - 0, this.pos.z - 0);
    if (!prev || prev.timeOfDay !== spec.timeOfDay) this.time = spec.timeOfDay;
    this.dirty = true;
  }

  private clearChunks() {
    for (const c of this.chunks.values()) this.disposeChunk(c);
    this.chunks.clear();
    this.queue = [];
    this.lastCx = 1e9;
  }

  private disposeChunk(c: Chunk) {
    this.scene.remove(c.group);
    c.geo.dispose();
    c.inst.forEach((m) => m.dispose());
  }

  private buildChunk(cx: number, cz: number): Chunk {
    const spec = this.spec!;
    const T = this.terrain;
    const sea = spec.terrain.sea;
    const amp = spec.terrain.amp;
    const group = new THREE.Group();
    group.position.set(cx * CHUNK, 0, cz * CHUNK);
    const geo = buildChunkGeometry(T, cx, cz);
    const ground = new THREE.Mesh(geo, this.terrainMat!);
    ground.receiveShadow = true;
    group.add(ground);

    const rng = mulberry32(ihash(cx, cz, spec.terrain.seed + 99));
    const ox = cx * CHUNK;
    const oz = cz * CHUNK;
    const pines: THREE.Matrix4[] = [];
    const broads: THREE.Matrix4[] = [];
    const rocks: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const mk = (x: number, y: number, z: number, sx: number, sy: number) => {
      e.set(0, rng() * Math.PI * 2, 0);
      q.setFromEuler(e);
      return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sx));
    };
    const tries = Math.round(34 * spec.treeDensity);
    for (let a = 0; a < tries; a++) {
      const lx = rng() * CHUNK;
      const lz = rng() * CHUNK;
      const wx = ox + lx;
      const wz = oz + lz;
      const y = T.height(wx, wz);
      if (y < sea + 1.6 || y > sea + amp * 0.55) continue;
      const t = T.temperature(wx, wz, y);
      const m = T.moisture(wx, wz);
      const p = t < 0.26 ? 0.22 : t > 0.68 && m < 0.38 ? 0.02 : m > 0.52 ? 0.95 : 0.3;
      if (rng() > p) continue;
      const dx = T.height(wx + 1.5, wz) - T.height(wx - 1.5, wz);
      const dz = T.height(wx, wz + 1.5) - T.height(wx, wz - 1.5);
      if (Math.hypot(dx, dz) / 3 > 0.7) continue;
      const s = 0.7 + rng() * 0.9;
      const mat = mk(lx, y - 0.2, lz, s, s * (0.9 + rng() * 0.45));
      (t < 0.5 || y > sea + amp * 0.3 ? pines : broads).push(mat);
    }
    for (let a = 0; a < 7; a++) {
      const lx = rng() * CHUNK;
      const lz = rng() * CHUNK;
      const y = T.height(ox + lx, oz + lz);
      if (y < sea - 1) continue;
      const s = 0.5 + rng() * 1.8;
      rocks.push(mk(lx, y + s * 0.12, lz, s, s));
    }

    const inst: THREE.InstancedMesh[] = [];
    const add = (geom: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], tint: boolean) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geom, mat, list.length);
      const c = new THREE.Color();
      list.forEach((m, i) => {
        im.setMatrixAt(i, m);
        if (tint) im.setColorAt(i, c.setHSL(0, 0, 0.82 + rng() * 0.36).offsetHSL(0, 0, 0));
      });
      im.castShadow = true;
      im.receiveShadow = true;
      group.add(im);
      inst.push(im);
    };
    add(this.pineGeo, this.treeMat, pines, true);
    add(this.broadGeo, this.treeMat, broads, true);
    add(this.rockGeo, this.rockMat, rocks, false);

    const fires: Chunk["fires"] = [];
    if (spec.relic && rng() < spec.relicDensity * 0.55) {
      const lx = rng() * CHUNK;
      const lz = rng() * CHUNK;
      const wx = ox + lx;
      const wz = oz + lz;
      const y = T.height(wx, wz);
      const safelyAwayFromSpawn = isOutsideRelicSpawnZone(wx, wz, this.spawnPosition, spec.relicMinDistance);
      if (safelyAwayFromSpawn && y > sea + 0.5) {
        const mat = spec.relic.material ? materialToThree(spec.relic.material, 1) : this.steel;
        const mesh = new THREE.Mesh(spec.relic.mesh.geometry, mat);
        const variation = 0.9 + rng() * 0.2;
        const sc = relicScaleForSize(spec.relic.mesh.size, spec.relicSize, variation);
        mesh.scale.setScalar(sc);
        mesh.position.set(lx, y - spec.relic.mesh.size[1] * sc * 0.05, lz);
        mesh.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35, "YXZ");
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    }
    if (spec.flame && rng() < spec.campfireRate) {
      const lx = rng() * CHUNK;
      const lz = rng() * CHUNK;
      const y = T.height(ox + lx, oz + lz);
      if (y > sea + 0.6) {
        const logs = this.makeLogs();
        logs.position.set(lx, y, lz);
        group.add(logs);
        fires.push({ x: ox + lx, y, z: oz + lz });
      }
    }
    this.scene.add(group);
    return { group, geo, inst, fires };
  }

  private stream(budget: number) {
    const spec = this.spec;
    if (!spec) return;
    const cx = Math.floor(this.pos.x / CHUNK);
    const cz = Math.floor(this.pos.z / CHUNK);
    const R = spec.viewDistance;
    if (cx !== this.lastCx || cz !== this.lastCz || this.dirty) {
      this.lastCx = cx;
      this.lastCz = cz;
      this.dirty = false;
      this.queue = [];
      for (let dz = -R; dz <= R; dz++) {
        for (let dx = -R; dx <= R; dx++) {
          const d = Math.hypot(dx, dz);
          if (d > R + 0.3) continue;
          const key = `${cx + dx},${cz + dz}`;
          if (!this.chunks.has(key)) this.queue.push({ cx: cx + dx, cz: cz + dz, key, d });
        }
      }
      this.queue.sort((a, b) => a.d - b.d);
      for (const [key, c] of this.chunks) {
        const [kx, kz] = key.split(",").map(Number);
        if (Math.hypot(kx - cx, kz - cz) > R + 1.6) {
          this.disposeChunk(c);
          this.chunks.delete(key);
        }
      }
    }
    const t0 = performance.now();
    let first = true;
    while (this.queue.length && (first || performance.now() - t0 < budget)) {
      const j = this.queue.shift()!;
      first = false;
      if (this.chunks.has(j.key)) continue;
      this.chunks.set(j.key, this.buildChunk(j.cx, j.cz));
    }
  }

  private updateFires(dt: number) {
    this.fireTimer -= dt;
    const spec = this.spec;
    if (!spec?.flame) return;
    if (this.fireTimer <= 0) {
      this.fireTimer = 0.6;
      const all: { x: number; y: number; z: number; d: number; key: string }[] = [];
      const add = (f: { x: number; y: number; z: number }) => {
        const d = Math.hypot(f.x - this.pos.x, f.z - this.pos.z);
        if (d < 110) all.push({ ...f, d, key: `${Math.round(f.x)},${Math.round(f.z)}` });
      };
      if (this.spawnFire) add(this.spawnFire);
      for (const c of this.chunks.values()) c.fires.forEach(add);
      all.sort((a, b) => a.d - b.d);
      const keep = new Set(all.slice(0, 4).map((f) => f.key));
      for (const [k, f] of this.fires) {
        if (!keep.has(k)) {
          f.fx.points.removeFromParent();
          f.fx.dispose();
          this.fires.delete(k);
        }
      }
      for (const f of all.slice(0, 4)) {
        if (!this.fires.has(f.key)) {
          const fx = new FxSystem(spec.flame);
          fx.points.position.set(f.x, f.y + 0.25, f.z);
          this.scene.add(fx.points);
          this.fires.set(f.key, { fx, x: f.x, y: f.y, z: f.z, logs: null });
        }
      }
    }
    const scale = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    let nearest: { x: number; y: number; z: number } | null = null;
    let nd = 1e9;
    for (const f of this.fires.values()) {
      f.fx.update(dt, scale);
      const d = Math.hypot(f.x - this.pos.x, f.z - this.pos.z);
      if (d < nd) {
        nd = d;
        nearest = f;
      }
    }
    if (nearest) {
      this.lamp.position.set(nearest.x, nearest.y + 1.6, nearest.z);
      this.lamp.intensity = (70 + Math.sin(performance.now() * 0.021) * 18 + Math.random() * 12) * (this.time > 7 && this.time < 17 ? 0.35 : 1);
    } else this.lamp.intensity = 0;
  }

  private applyTime() {
    const spec = this.spec;
    const a = ((this.time - 6) / 24) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(a) * 0.82, Math.sin(a), 0.38).normalize();
    const e = dir.y;
    const d = smoothstep(-0.08, 0.22, e);
    const dusk = Math.exp(-Math.pow(e / 0.17, 2));
    const top = mix3([0.012, 0.018, 0.045], [0.2, 0.44, 0.82], d);
    let hor = mix3([0.03, 0.045, 0.085], [0.72, 0.84, 0.95], d);
    hor = mix3(hor, [1, 0.5, 0.26], dusk * 0.6);
    const u = this.skyMat.uniforms;
    (u.uTop.value as THREE.Vector3).set(top[0], top[1], top[2]);
    (u.uHor.value as THREE.Vector3).set(hor[0], hor[1], hor[2]);
    (u.uSun.value as THREE.Vector3).copy(dir);
    const sc = mix3([1, 0.55, 0.28], [1, 0.95, 0.82], smoothstep(0.05, 0.45, e));
    (u.uSunCol.value as THREE.Vector3).set(sc[0], sc[1], sc[2]);
    u.uNight.value = 1 - d;

    this.sun.color.setRGB(sc[0], sc[1], sc[2], THREE.SRGBColorSpace);
    this.sun.intensity = 3.2 * d;
    this.sun.position.copy(this.pos).addScaledVector(dir, 160);
    this.sun.target.position.copy(this.pos);
    this.sun.castShadow = d > 0.05;
    this.moon.position.copy(this.pos).addScaledVector(dir, -100);
    this.moon.target.position.copy(this.pos);
    this.moon.intensity = 0.5 * (1 - d);
    this.hemi.intensity = 0.3 + 0.6 * d + 0.25 * dusk;
    this.hemi.color.setRGB(top[0] * 1.2 + 0.15, top[1] * 1.2 + 0.15, top[2] * 1.2 + 0.2, THREE.SRGBColorSpace);

    const under = this.pos.y < (spec?.terrain.sea ?? 0) + 0.05;
    if (under) {
      this.fog.color.setRGB(0.04, 0.2, 0.26, THREE.SRGBColorSpace);
      this.fog.density = 0.055;
    } else {
      this.fog.color.setRGB(hor[0], hor[1], hor[2], THREE.SRGBColorSpace);
      const D = (spec?.viewDistance ?? 5) * CHUNK;
      this.fog.density = (1.5 + 1.2 * (spec?.fog ?? 0.5)) / D;
    }
    this.scene.background = null;
  }

  private update(dt: number) {
    const spec = this.spec;
    if (!spec) return;
    if (spec.dayLength > 0) this.time = (this.time + (dt / spec.dayLength) * 24) % 24;
    const k = this.locked ? this.keys : NO_KEYS;
    const sea = spec.terrain.sea;
    const water = this.pos.y - EYE < sea - 0.3 && !this.fly;
    const sprint = k.has("ShiftLeft") || k.has("ShiftRight");
    const speed = (sprint ? 11 : 6) * (water ? 0.55 : 1) * (this.fly ? (sprint ? 6 : 3.2) : 1);
    let f = 0;
    let s = 0;
    if (k.has("KeyW") || k.has("ArrowUp")) f += 1;
    if (k.has("KeyS") || k.has("ArrowDown")) f -= 1;
    if (k.has("KeyD") || k.has("ArrowRight")) s += 1;
    if (k.has("KeyA") || k.has("ArrowLeft")) s -= 1;
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const moving = f !== 0 || s !== 0;
    if (this.fly) {
      const cp = Math.cos(this.pitch);
      this.pos.x += (-sy * cp * f + cy * s) * speed * dt;
      this.pos.z += (-cy * cp * f - sy * s) * speed * dt;
      this.pos.y += (Math.sin(this.pitch) * f + (k.has("Space") ? 1 : 0) - (k.has("ControlLeft") || k.has("KeyC") ? 1 : 0)) * speed * dt;
      this.vy = 0;
    } else {
      const len = Math.hypot(f, s) || 1;
      const dx = ((-sy * f + cy * s) / len) * speed * dt;
      const dz = ((-cy * f - sy * s) / len) * speed * dt;
      const g0 = this.ground(this.pos.x, this.pos.z);
      const climb = 0.55 + speed * dt;
      if (this.ground(this.pos.x + dx, this.pos.z + dz) - g0 < climb || !this.onGround) {
        this.pos.x += dx;
        this.pos.z += dz;
      } else if (this.ground(this.pos.x + dx, this.pos.z) - g0 < climb) this.pos.x += dx;
      else if (this.ground(this.pos.x, this.pos.z + dz) - g0 < climb) this.pos.z += dz;
      if (k.has("Space") && this.onGround) {
        this.vy = water ? 4 : 8.2;
        this.onGround = false;
      }
      this.vy -= (water ? 9 : 24) * dt;
      this.pos.y += this.vy * dt;
      const gy = this.ground(this.pos.x, this.pos.z) + EYE;
      if (this.pos.y <= gy) {
        this.pos.y = gy;
        this.vy = 0;
        this.onGround = true;
      } else this.onGround = false;
    }
    if (moving && this.onGround) this.bob += dt * speed * 1.6;
    const bobY = moving && this.onGround ? Math.sin(this.bob) * 0.035 : 0;
    this.camera.position.set(this.pos.x, this.pos.y + bobY, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - (this.last || now)) / 1000;
    const dt = Math.min(0.05, raw);
    this.last = now;
    this.frames++;
    this.fpsAcc += raw;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.frames / this.fpsAcc;
      this.frames = 0;
      this.fpsAcc = 0;
    }
    const spec = this.spec;
    if (!spec) return;
    this.update(dt);
    this.stream(this.fps < 40 ? 3 : 7);
    this.applyTime();
    this.sky.position.copy(this.camera.position);
    this.water.position.set(this.pos.x, spec.terrain.sea, this.pos.z);
    this.updateFires(dt);
    if (this.weather) {
      const scale = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
      const w = spec.weather!;
      let k = w.intensity;
      if (w.preset === "snow") k *= smoothstep(0.5, 0.3, this.terrain.temperature(this.pos.x, this.pos.z, this.pos.y));
      this.weather.setAlpha(k);
      this.weather.update(dt, scale, this.camera.position);
    }
    this.renderer.render(this.scene, this.camera);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      if (Math.floor(now / 500) % 2 === 0 || this.biome === "—") this.biome = this.terrain.biome(this.pos.x, this.pos.z);
      const h = Math.floor(this.time);
      const m = Math.floor((this.time - h) * 60);
      this.onHud({
        x: this.pos.x,
        y: this.pos.y - EYE,
        z: this.pos.z,
        biome: this.biome,
        fps: this.fps,
        time: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
        chunks: this.chunks.size,
        pending: this.queue.length,
        fly: this.fly,
        locked: this.locked,
        underwater: this.pos.y < spec.terrain.sea,
      });
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.kd);
    window.removeEventListener("keyup", this.ku);
    document.removeEventListener("mousemove", this.onMove);
    document.removeEventListener("pointerlockchange", this.onLock);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.clearChunks();
    for (const f of this.fires.values()) f.fx.dispose();
    this.weather?.dispose();
    this.terrainMat?.dispose();
    [this.pineGeo, this.broadGeo, this.rockGeo, this.logGeo, this.sky.geometry, this.water.geometry].forEach((g) => g.dispose());
    [this.treeMat, this.rockMat, this.logMat, this.steel, this.skyMat, this.water.material as THREE.Material].forEach((m) => m.dispose());
    // Keep the browser context reusable when React remounts this canvas in dev mode.
    this.renderer.dispose();
  }
}

export { clamp01 };
