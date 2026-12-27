import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { FxSpec, MaterialSpec, MeshSpec, ObjectSpec, PortType, SceneSpec, TerrainSpec, Value, WorldSpec } from "@/kernel/types";
import { FxSystem } from "@/kernel/fx";
import { Terrain } from "@/kernel/terrain";
import { defaultSteel, disposeGroup, materialToThree, texToThree } from "@/kernel/bridge";
import { CHUNK, buildChunkGeometry, makeTerrainMaterial } from "@/game/chunk";
import { isTex } from "@/kernel/nodes";
import type { Tex } from "@/kernel/types";

const BG: Record<string, string> = { studio: "#0c0c0e", dusk: "#1b1521", night: "#040508" };
const ENV: Record<string, number> = { studio: 1, dusk: 0.45, night: 0.12 };

/** Preview renderer shared by the 3D panel: shows the selected node's output according to its contract. */
export class ViewEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.01, 5000);
  private controls: OrbitControls;
  private content: THREE.Group | null = null;
  private fx: FxSystem[] = [];
  private grid: THREE.GridHelper;
  private raf = 0;
  private last = 0;
  private disposed = false;
  private steel = defaultSteel();
  private key = "";
  private anchor = new THREE.Vector3();
  private sun = new THREE.DirectionalLight(0xffffff, 1.4);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x202028, 0.35);
  private volumeFx = false;

  constructor(
    private canvas: HTMLCanvasElement,
    context: WebGLRenderingContext | WebGL2RenderingContext,
    private onError: (message: string) => void = () => undefined,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.add(this.sun, this.hemi);
    this.sun.position.set(4, 8, 5);
    this.grid = new THREE.GridHelper(20, 20, 0x2a2a30, 0x18181c);
    this.scene.add(this.grid);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.camera.position.set(3, 2.4, 4);
    this.raf = requestAnimationFrame(this.loop);
  }

  exportRoot(): THREE.Object3D | null {
    return this.content;
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private clear() {
    if (this.content) {
      this.scene.remove(this.content);
      disposeGroup(this.content);
      this.content = null;
    }
    this.fx.forEach((f) => {
      f.points.removeFromParent();
      f.dispose();
    });
    this.fx = [];
  }

  private fit(box: THREE.Box3, dirv = new THREE.Vector3(0.75, 0.55, 1), pad = 1.55) {
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 0.01) * 0.5;
    const dist = (r * pad) / Math.tan((this.camera.fov * Math.PI) / 360);
    this.camera.position.copy(c).addScaledVector(dirv.normalize(), dist);
    this.camera.near = Math.max(0.005, dist / 200);
    this.camera.far = dist * 60;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(c);
    this.controls.update();
  }

  private normalised(g: THREE.Group, target: number): THREE.Group {
    const box = new THREE.Box3().setFromObject(g);
    const size = box.getSize(new THREE.Vector3());
    const k = target / Math.max(size.x, size.y, size.z, 1e-6);
    const c = box.getCenter(new THREE.Vector3());
    const root = new THREE.Group();
    g.position.set(-c.x, -box.min.y, -c.z);
    root.add(g);
    root.scale.setScalar(k);
    return root;
  }

  private objectMesh(o: ObjectSpec): THREE.Mesh {
    const mat = o.material ? materialToThree(o.material, 1) : this.steel;
    const m = new THREE.Mesh(o.mesh.geometry, mat);
    m.position.set(...o.position);
    m.rotation.y = o.rotY;
    m.scale.setScalar(o.scale);
    return m;
  }

  private partMesh(mesh: MeshSpec, mat: MaterialSpec | null) {
    return this.objectMesh({ mesh, material: mat, position: [0, 0, 0], rotY: 0, scale: 1 });
  }

  private terrainGroup(spec: TerrainSpec, palette?: WorldSpec["palette"]): THREE.Group {
    const T = new Terrain(spec);
    const g = new THREE.Group();
    const mat = makeTerrainMaterial(palette ?? { grass: null, rock: null, sand: null, snow: null });
    for (let cz = -1; cz <= 1; cz++) {
      for (let cx = -1; cx <= 1; cx++) {
        const m = new THREE.Mesh(buildChunkGeometry(T, cx, cz), mat);
        m.position.set(cx * CHUNK, 0, cz * CHUNK);
        g.add(m);
      }
    }
    g.position.set(-CHUNK / 2, 0, -CHUNK / 2);
    const wp = new THREE.Mesh(
      new THREE.PlaneGeometry(CHUNK * 3, CHUNK * 3),
      new THREE.MeshStandardMaterial({ color: "#1f6a86", transparent: true, opacity: 0.8, roughness: 0.1 }),
    );
    wp.rotation.x = -Math.PI / 2;
    wp.position.set(CHUNK, spec.sea, CHUNK);
    g.add(wp);
    return g;
  }

  show(key: string, type: PortType | null, value: Value | undefined) {
    const refit = key !== this.key;
    this.key = key;
    this.clear();
    this.controls.autoRotate = false;
    this.volumeFx = false;
    const group = new THREE.Group();
    let env = "studio";
    let content: THREE.Group = group;
    let box: THREE.Box3 | null = null;
    let dirv: THREE.Vector3 | undefined;
    let showGrid = true;
    let bg = BG.studio;

    try {
      if (value !== undefined && type) {
        switch (type) {
          case "tex": {
            const t = value as Tex;
            if (!isTex(t)) break;
            const p = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: texToThree(t, true, 1), side: THREE.DoubleSide }));
            group.add(p);
            showGrid = false;
            dirv = new THREE.Vector3(0, 0, 1);
            break;
          }
          case "material": {
            const m = value as MaterialSpec;
            const s = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), materialToThree(m, 2));
            s.position.y = 1;
            group.add(s);
            const f = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), materialToThree(m, 4));
            f.rotation.x = -Math.PI / 2;
            group.add(f);
            this.controls.autoRotate = true;
            break;
          }
          case "mesh": {
            group.add(this.partMesh(value as MeshSpec, null));
            content = this.normalised(group, 2.4);
            this.controls.autoRotate = true;
            break;
          }
          case "object": {
            const o = value as ObjectSpec;
            group.add(this.partMesh(o.mesh, o.material));
            content = this.normalised(group, 2.4);
            this.controls.autoRotate = true;
            break;
          }
          case "scene": {
            const s = value as SceneSpec;
            env = s.env;
            for (const o of s.objects) group.add(this.objectMesh(o));
            const box0 = new THREE.Box3().setFromObject(group);
            const size = box0.getSize(new THREE.Vector3());
            const k = 6 / Math.max(size.x, size.y, size.z, 1e-6);
            const c = box0.getCenter(new THREE.Vector3());
            const root = new THREE.Group();
            group.position.set(-c.x, -box0.min.y, -c.z);
            root.add(group);
            root.scale.setScalar(k);
            const wrap = new THREE.Group();
            wrap.add(root);
            content = wrap;
            for (const f of s.fx) {
              const sys = new FxSystem(f.spec);
              sys.points.position.set((f.position[0] - c.x) * k, f.position[1] * k, (f.position[2] - c.z) * k);
              if (f.spec.volume > 0) this.volumeFx = true;
              this.fx.push(sys);
              wrap.add(sys.points);
            }
            break;
          }
          case "fx": {
            const f = value as FxSpec;
            const sys = new FxSystem(f);
            this.fx.push(sys);
            group.add(sys.points);
            if (f.volume > 0) this.volumeFx = true;
            box = new THREE.Box3(new THREE.Vector3(-1.6, 0, -1.6), new THREE.Vector3(1.6, f.volume > 0 ? 3 : 3.2, 1.6));
            break;
          }
          case "terrain":
          case "world": {
            const spec = type === "world" ? (value as WorldSpec).terrain : (value as TerrainSpec);
            const g = this.terrainGroup(spec, type === "world" ? (value as WorldSpec).palette : undefined);
            group.add(g);
            showGrid = false;
            bg = "#9db4c8";
            box = new THREE.Box3(new THREE.Vector3(-CHUNK * 1.5, spec.sea - 4, -CHUNK * 1.5), new THREE.Vector3(CHUNK * 1.5, spec.sea + spec.amp * 0.55, CHUNK * 1.5));
            dirv = new THREE.Vector3(0.9, 0.7, 1);
            break;
          }
          default:
            break;
        }
      }
    } catch (e) {
      console.warn("viewport build failed", e);
    }

    this.content = content;
    this.scene.add(content);
    this.fx.forEach((f) => {
      if (f.points.parent !== content && f.points.parent !== group) content.add(f.points);
    });
    this.grid.visible = showGrid;
    this.scene.background = new THREE.Color(bg === BG.studio ? BG[env] ?? BG.studio : bg);
    this.scene.environmentIntensity = ENV[env] ?? 1;
    this.sun.intensity = env === "night" ? 0.3 : env === "dusk" ? 0.9 : 1.4;
    this.sun.color.set(env === "dusk" ? "#ffb98a" : "#ffffff");
    this.scene.fog = type === "world" || type === "terrain" ? new THREE.Fog(bg, 300, 900) : null;

    if (refit) {
      const b = box ?? new THREE.Box3().setFromObject(content);
      if (!b.isEmpty()) this.fit(b, dirv, type === "fx" && this.volumeFx ? 0.9 : type === "scene" ? 1.5 : 1.55);
      this.anchor.copy(this.controls.target);
    }
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    try {
      const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
      this.last = now;
      this.controls.update();
      const h = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
      const scale = h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
      for (const f of this.fx) f.update(dt, scale, this.volumeFx ? this.anchor.clone().setY(0) : undefined);
      this.renderer.render(this.scene, this.camera);
    } catch (error) {
      this.disposed = true;
      cancelAnimationFrame(this.raf);
      this.clear();
      this.onError(error instanceof Error ? error.message : "WebGL rendering failed");
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.clear();
    this.controls.dispose();
    this.steel.dispose();
    // Do not force-loss the canvas context: React Strict Mode immediately remounts
    // effects in development and reuses this same canvas for the second renderer.
    this.renderer.dispose();
  }
}
