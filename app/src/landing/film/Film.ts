import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { NOISE, SKY, gradeFrag, waterFrag, waterVert, waveAt } from "./glsl";
import { GATE, HI, HW, buildWorld } from "./world";
import { rnd, reseed, waterNormals } from "./textures";

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const fit = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
const ease = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where each scene sits on the scroll, 0..1. The page's captions read the same numbers. */
export const CUE = {
  storm: 0.15,
  enter: 0.29,
  shut: [0.375, 0.42] as const,
  rise: [0.45, 0.848] as const, // the wait, in story time
  dive: 0.672,
  surface: 0.802,
  open: [0.85, 0.905] as const,
};

/** Smooth through every key without overshooting (monotone cubic). */
function track(keys: [number, number][]) {
  const n = keys.length, d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  m[0] = 0;
  m[n - 1] = 0;
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  return (p: number) => {
    if (p <= keys[0][0]) return keys[0][1];
    if (p >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (p > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], t = (p - keys[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * keys[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

// p, camera xyz, look xyz, fov, shift (how far the subject sits to the right). y is measured from the boat's water.
const SHOTS: number[][] = [
  [0.0, -13, 14.5, 79, 3.2, 1.4, 14, 35, 0.17],
  [0.08, -12, 10.5, 73, 2, 1.8, 18, 36, 0.17],
  [0.165, -7, 2.6, 57, 0.6, 1.7, 38, 42, 0.17],
  [0.265, -5.8, 2.0, 48, 0.2, 1.9, 33, 48, 0.17],
  [0.305, -2.6, 6.8, 30, 0, 2, 6, 50, 0.05],
  [0.35, 2.2, 6.2, -7, 0, 3, 14, 52, 0.12],
  [0.435, 3.4, 3.4, -8.6, 0, 4.0, 16, 50, 0.15],
  [0.475, -4.9, 6.6, 3, 4, 2, -1, 54, 0.08],
  [0.515, -4.7, 7.8, 13.6, 1.5, 1.6, -13, 52, 0.14],
  [0.64, -3.9, 3.4, 11.4, 1.4, 1.2, -13, 50, 0.14],
  [0.674, 3.6, -0.1, 8.6, 0, -0.3, -1, 54, 0.1],
  [0.705, 2.6, -3.1, 6.4, 0.4, -2.2, 3, 58, 0.1],
  [0.725, -0.6, -3.8, 5.4, 2.6, -4.0, 15, 56, 0.16],
  [0.775, -0.2, -3.6, 7.4, 2.9, -4.2, 15, 52, 0.16],
  [0.798, -2.8, -0.9, 10, 4, 0.6, 1, 54, 0.05],
  [0.822, -3.0, 1.5, 12.2, 0.2, 2.1, -14, 50, 0.1],
  [0.89, -1.6, 2.6, 12.0, 0, 2.5, -20, 46, 0.1],
  [0.945, -1.2, 5.2, -4, 0, 2.6, -50, 46, 0.12],
  [1.0, -2.2, 9, -34, 0, 4.2, -100, 42, 0.17],
];
const shot = SHOTS[0].slice(1).map((_, c) => track(SHOTS.map((s) => [s[0], s[c + 1]])));
const boatZ = track([[0, 44], [0.16, 41], [0.265, 33], [0.315, 13], [0.37, 1.5], [0.45, 0], [0.865, 0], [0.91, -13], [1, -70]]);

const LIGHTNING = [2.4, 9.1, 13.8, 21.5, 26.3, 33.9]; // seconds within a 38 s loop

export type Beat = { p: number; level: number; stormy: number };
export type Pin = { x: number; y: number; on: boolean };

export class Film {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 0.1, 1200);
  private mirrorCam = new THREE.PerspectiveCamera();
  private mirror: THREE.WebGLRenderTarget;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private world;
  private water: THREE.Mesh[] = [];
  private u: Record<string, THREE.IUniform>;
  private sun = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private fog = new THREE.FogExp2(0x0a1420, 0.008);
  private dome: THREE.Mesh;
  private rain: THREE.Mesh;
  private spray: THREE.Points;
  private motes: THREE.Points;
  private bolt: THREE.Mesh;
  private boltMat: THREE.MeshBasicMaterial;
  private shake = 0;
  private wasShut = false;
  private wasUnder = false;
  private splash = 0;
  private time = 0;
  private w = 1;
  private h = 1;
  private dpr: number;
  private slow = 0;
  private frames = 0;
  private tickN = 1;
  private mouse = new THREE.Vector2();
  private look = new THREE.Vector3();
  private v = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, private lite: boolean, private still: boolean) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
        r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.dpr = Math.min(devicePixelRatio, lite ? 1.25 : 1.6);

    this.u = {
      uT: { value: 0 }, uDawn: { value: 0 }, uStorm: { value: 0 }, uFlash: { value: 0 },
      uSun: { value: new THREE.Vector3(-0.05, 0.085, -1).normalize() }, uMoon: { value: new THREE.Vector3(0.42, 0.34, -0.84).normalize() },
      uAmp: { value: new THREE.Vector3(0.3, 0.1, 0.25) }, uMirrorM: { value: new THREE.Matrix4() }, uMirror: { value: null }, uN: { value: waterNormals() },
      uChurn: { value: 0 }, uBoatZ: { value: 0 }, uBoatV: { value: 0 }, uRain: { value: 0 }, uFog: { value: 0.006 }, uUnder: { value: 0 },
      uFogC: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() },
    };
    const s = this.scene;
    s.fog = this.fog;
    this.world = buildWorld(lite);
    s.add(this.world.root);

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(900, 40, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: this.u,
        vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); }`,
        fragmentShader: `#define OCT ${lite ? 4 : 5}\n#define STARS\n${NOISE}${SKY}varying vec3 vD; void main(){ gl_FragColor = vec4(sky(normalize(vD)), 1.); }`,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    s.add(this.dome);

    const q = lite ? 0.5 : 1;
    const sheet = (zone: number, x: number, z0: number, z1: number, nx: number, nz: number) => {
      const g = new THREE.PlaneGeometry(x * 2, z0 - z1, Math.round(nx * q), Math.round(nz * q)).rotateX(-Math.PI / 2).translate(0, 0, (z0 + z1) / 2);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: waterVert, fragmentShader: waterFrag, uniforms: { ...this.u, uZone: { value: zone }, uMirrorOn: { value: 1 } } }));
      m.frustumCulled = false;
      this.water.push(m);
      s.add(m);
    };
    sheet(0, 48, 190, 13, 130, 260);
    sheet(1, 6.2, 17, -19, 26, 80);
    sheet(2, 130, -14, -330, 200, 260);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(lite ? 1024 : 2048);
    Object.assign(this.sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -20, near: 1, far: 190 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    s.add(this.sun, this.sun.target, this.hemi);

    this.rain = this.makeRain(lite ? 1600 : 5200);
    this.spray = this.makeSpray(lite ? 1200 : 4200);
    this.motes = this.makeMotes(500);
    s.add(this.rain, this.spray, this.motes);
    this.boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 6, 9), transparent: true, opacity: 0, fog: false, side: THREE.DoubleSide, depthWrite: false });
    this.bolt = new THREE.Mesh(this.boltGeo(1), this.boltMat);
    s.add(this.bolt);

    this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.u.uMirror.value = this.mirror.texture;

    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: lite ? 2 : 4 }));
    this.composer.addPass(new RenderPass(s, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.7, 1.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(
      new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, uT: this.u.uT, uUnder: this.u.uUnder, uSplash: { value: 0 }, uShaft: { value: 0 }, uFade: { value: 0 }, uAspect: { value: 1 }, uSunP: { value: new THREE.Vector2() } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
        fragmentShader: gradeFrag,
      }),
    );
    this.composer.addPass(this.grade);
  }

  private makeRain(n: number) {
    reseed(3);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const a = new Float32Array(n * 4);
    for (let i = 0; i < a.length; i++) a[i] = rnd();
    g.setAttribute("a", new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: `attribute vec4 a; uniform float uT, uRain; varying float vA;
        void main(){ vec3 B = vec3(44., 26., 44.); vec3 vel = vec3(5., -(30. + a.w * 10.), 3.);
          vec3 q = a.xyz * B + vel * uT; q = mod(q - cameraPosition + B * .5, B) - B * .5 + cameraPosition;
          vec3 dir = normalize(vel); vec3 side = normalize(cross(dir, q - cameraPosition));
          float d = length(q - cameraPosition);
          vec3 w = q - dir * position.y * (.7 + a.w * .6) + side * position.x * (.004 + d * .00055);
          vA = step(a.w, uRain * 1.05) * smoothstep(1.2, 4., d) * smoothstep(24., 12., d) * (1. - position.y * .7);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader: `uniform float uFlash, uRain; varying float vA; void main(){ gl_FragColor = vec4(vec3(.42,.54,.68) * (1. + uFlash * 3.), vA * .26 * min(1., uRain * 1.4)); }`,
    }));
    m.frustumCulled = false;
    return m;
  }

  // water forced through the gates: seams while shut, a burst when they meet
  private makeSpray(n: number) {
    reseed(13);
    const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const k = rnd();
      const seam = k < 0.5 ? 0 : k < 0.86 ? (rnd() > 0.5 ? 1 : -1) : 2 + rnd(); // centre seam, hinge seams, along the leaf
      a.set([seam, rnd(), rnd(), rnd()], i * 4);
      b.set([rnd() - 0.5, rnd(), rnd() - 0.5, rnd()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("a", new THREE.BufferAttribute(a, 4));
    g.setAttribute("b", new THREE.BufferAttribute(b, 4));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { ...this.u, uMap: { value: this.world.dot }, uLvl: { value: 10 }, uJet: { value: 1 }, uBurst: { value: 9 }, uPx: { value: 1 } },
      vertexShader: `attribute vec4 a, b; uniform float uT, uLvl, uJet, uBurst, uPx; varying float vA;
        void main(){ float life = fract(uT * (.55 + a.y * .3) + a.z); float tt = life * 1.5; float jets = step(a.w, .72);
          vec3 o, v;
          if (a.x < .5 && a.x > -.5) { o = vec3(0., 0., -17.7); v = vec3(b.x * 1.6, 0., 2. + b.y * 3.2); }
          else if (abs(a.x) < 1.5) { o = vec3(a.x * 5.7, 0., -15.7); v = vec3(-a.x * (.6 + b.y), 0., 1.6 + b.w * 2.2); }
          else { float x = (a.x - 2.5) * 11.; o = vec3(x, 0., -17.5 + abs(x) * .3); v = vec3(b.x, 0., 1. + b.y * 1.4); }
          o.y = uLvl + (15.8 - uLvl) * pow(b.w, 1.4);
          vec3 q = o + v * tt; q.y -= 4.9 * tt * tt * .8;
          float al = uJet * smoothstep(0., .1, life) * (1. - life) * step(uLvl - .25, q.y);
          if (jets < .5) { // burst at the lower gate
            float s = uBurst; q = vec3(b.x * 2.4, uLvl + a.y * 5., 13.8) + vec3(b.x * 7., 2.5 + b.y * 7., -2. - b.w * 5.) * s; q.y -= 4.9 * s * s;
            al = smoothstep(1.6, .2, s) * step(0., s) * .9; }
          vA = al; vec4 mv = viewMatrix * vec4(q, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = uPx * (.05 + b.y * .11 + life * .16) / max(-mv.z, .4); }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uDawn, uFlash; varying float vA; void main(){ float t = texture2D(uMap, gl_PointCoord).r; gl_FragColor = vec4(mix(vec3(.40,.52,.60), vec3(1.,.74,.54), uDawn) * (1. + uFlash), t * vA * .5); }`,
    }));
    m.frustumCulled = false;
    return m;
  }

  private makeMotes(n: number) {
    reseed(17);
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) p[i] = rnd();
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(p, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...this.u, uMap: { value: this.world.dot }, uPx: { value: 1 } },
      vertexShader: `uniform float uT, uPx; varying float vA; void main(){ vec3 B = vec3(14., 10., 18.); vec3 q = position * B + vec3(sin(uT * .3 + position.y * 20.) * .4, uT * (.12 + position.x * .5), uT * .1);
        q = mod(q - cameraPosition + B * .5, B) - B * .5 + cameraPosition; vec4 mv = viewMatrix * vec4(q, 1.); vA = smoothstep(.4, 1.5, -mv.z) * smoothstep(9., 3., -mv.z); gl_Position = projectionMatrix * mv; gl_PointSize = min(uPx * (.012 + position.x * .03) / max(-mv.z, .4), uPx * .016); }`,
      fragmentShader: `uniform sampler2D uMap; varying float vA; void main(){ gl_FragColor = vec4(vec3(.55,.9,.88), texture2D(uMap, gl_PointCoord).r * vA * .5); }`,
    }));
    m.frustumCulled = false;
    return m;
  }

  private boltGeo(n: number) {
    reseed(n * 97 + 5);
    const pos: number[] = [], idx: number[] = [];
    const arm = (x: number, y: number, w: number, steps: number, drift: number) => {
      const base = pos.length / 3;
      for (let i = 0; i <= steps; i++) {
        const ww = w * (1 - (i / steps) * 0.7);
        pos.push(x - ww, y, 0, x + ww, y, 0);
        if (i < steps) {
          const k = base + i * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
        if (w > 0.3 && rnd() > 0.78) arm(x, y, w * 0.4, 6, (rnd() - 0.5) * 12);
        x += (rnd() - 0.5) * 11 + drift * 0.5;
        y -= 5 + rnd() * 6;
      }
    };
    arm(0, 130, 0.5, 15, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }

  pointer(x: number, y: number) {
    this.mouse.set(x, y);
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * this.dpr) / 2, (h * this.dpr) / 2);
    const k = this.lite ? 0.4 : 0.62;
    this.mirror.setSize(Math.round(w * k), Math.round(h * k));
    this.grade.material.uniforms.uAspect.value = w / h;
    const px = (h * this.dpr) / (2 * Math.tan((25 * Math.PI) / 180));
    for (const o of [this.spray, this.motes]) (o.material as THREE.ShaderMaterial).uniforms.uPx.value = px;
  }

  /** Draw the frame for scroll position p. `ratio` is the token's price as a share of the stock, `level` the water's. */
  render(o: { p: number; ratio: number; level: number; fade: number; dt: number }): { under: boolean } {
    const { p } = o;
    const dt = Math.min(o.dt, 0.05);
    this.time += dt;
    const t = this.time, u = this.u;
    const Lo = HI * o.ratio, L = HI * o.level;

    /* weather */
    const storm = ease(fit(p, 0.07, 0.2)) * (1 - ease(fit(p, 0.6, 0.8)));
    const dawn = ease(fit(p, 0.55, 0.93));
    const shut = ease(fit(p, CUE.shut[0], CUE.shut[1]));
    const open = ease(fit(p, CUE.open[0], CUE.open[1]));
    u.uT.value = t;
    u.uDawn.value = dawn;
    u.uStorm.value = storm;
    u.uRain.value = Math.max(0.16 * (1 - fit(p, 0, 0.1)), storm);
    const amp = u.uAmp.value as THREE.Vector3;
    amp.x = mix(0.24, 1.55, storm);
    amp.y = mix(0.3 + storm * 0.25, 0.045, shut);
    amp.z = mix(mix(0.2, 0.42, storm), 0.16, dawn);
    if (open > 0) amp.y = mix(amp.y, 0.12, open);

    // lightning: short double pulses, well apart
    let flash = 0;
    const loop = t % 38;
    if (!this.still)
      LIGHTNING.forEach((at, i) => {
        const d = loop - at;
        if (d < 0 || d > 0.9) return;
        flash = Math.exp(-d * 7) + 0.6 * Math.exp(-Math.pow((d - 0.3) / 0.07, 2));
        if (this.bolt.userData.i !== i) {
          this.bolt.userData.i = i;
          this.bolt.geometry.dispose();
          this.bolt.geometry = this.boltGeo(i + 1);
        }
      });
    flash *= storm * (1 - dawn);
    u.uFlash.value = flash;

    /* gates */
    const W = this.world;
    W.low.set(shut);
    W.high.set(1 - open);
    if (shut > 0.985 && !this.wasShut) {
      if (p < 0.5) {
        this.shake = 1;
        this.spray.userData.burst = 0;
      }
      this.wasShut = true;
    } else if (shut < 0.9) this.wasShut = false;
    this.shake *= Math.exp(-dt * 4.2);
    this.spray.userData.burst = (this.spray.userData.burst ?? 9) + dt;

    /* boat */
    const bz = boatZ(p);
    const v = clamp01(Math.abs(boatZ(p + 0.004) - bz) * 1.1);
    u.uBoatZ.value = bz;
    u.uBoatV.value = v * 0.7 + 0.12 * storm * (1 - shut);
    const A = bz > 17 ? mix(amp.y, amp.x, ss(13, 21, bz)) : mix(amp.y, amp.z, ss(13, 21, -bz));
    const wy = (x: number, z: number) => waveAt(x, z, t) * A;
    const bow = wy(0, bz - 2.8), stern = wy(0, bz + 2.8), port = wy(-1.4, bz), star = wy(1.4, bz);
    const b = W.boat.group;
    b.position.set(0, L + (bow + stern + port + star) / 4 + 0.05, bz);
    b.rotation.set(Math.atan2(bow - stern, 5.6) * 0.95, 0, Math.atan2(star - port, 2.8) * 0.75, "YXZ");
    W.boat.coin.rotation.y = this.still ? 0.4 : t * 0.5;
    const flick = this.still ? 1 : 0.94 + 0.06 * Math.sin(t * 11) * Math.sin(t * 7.3);

    /* light */
    const night = 1 - dawn;
    const moon = u.uMoon.value as THREE.Vector3, sunD = u.uSun.value as THREE.Vector3;
    const day = dawn > 0.42;
    const dir = day ? sunD : moon;
    this.sun.target.position.set(0, 12, day ? -4 : 2);
    this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 90);
    if (day) this.sun.position.y += 5;
    this.sun.color.set(day ? "#ffa766" : "#9dbce6");
    this.sun.intensity = day ? fit(dawn, 0.42, 1) * 4.2 : (1 - storm * 0.45) * 1.15 * (1 - fit(dawn, 0.1, 0.42)) + flash * 3.5;
    this.hemi.color.setRGB(mix(0.2, 0.62, dawn), mix(0.31, 0.6, dawn), mix(0.48, 0.78, dawn));
    this.hemi.groundColor.setRGB(mix(0.05, 0.34, dawn), mix(0.07, 0.24, dawn), mix(0.09, 0.2, dawn));
    this.hemi.intensity = mix(1.05, 1.9, dawn) + flash * 2.2;
    const lampK = mix(1, 0.12, fit(dawn, 0.45, 0.95)) * flick;
    W.lights.forEach((l) => (l.intensity = 85 * lampK));
    W.glowMat.opacity = 0.42 * lampK;
    W.bulbMat.emissiveIntensity = 10 * lampK + 0.4;
    W.boat.lamp.intensity = 42 * mix(1, 0.2, dawn) * flick;
    (W.boat.glow.material as THREE.SpriteMaterial).opacity = 0.5 * mix(1, 0.15, dawn);
    W.townMat.opacity = night;
    W.boat.coinMat.emissiveIntensity = mix(0.6, 0.35, dawn);

    /* camera */
    const c = this.camera;
    const k = shot.map((f) => f(p));
    const tall = fit(this.w / this.h, 1.35, 0.6); // portrait screens step back
    c.position.set(k[0], L + k[1], k[2]);
    this.look.set(k[3], L + k[4], k[5]);
    if (p < 0.12) {
      const z = ease(fit(p, 0.12, 0)) * tall * 0.45;
      c.position.lerp(this.v.copy(c.position).sub(this.look).multiplyScalar(1.6).add(this.look), z);
    }
    // it floats with the swell when it is close to the water
    const near = clamp01(1 - Math.abs(k[1]) / 7) * (this.still ? 0 : 1);
    c.position.y += waveAt(c.position.x, c.position.z, t) * near * (c.position.z > 17 ? amp.x * 0.45 : amp.y * 0.4);
    const sh = this.still ? 0 : this.shake;
    c.position.x += Math.sin(t * 57) * 0.16 * sh;
    c.position.y += Math.sin(t * 71) * 0.2 * sh;
    c.lookAt(this.look);
    c.rotateY(-this.mouse.x * 0.03);
    c.rotateX(this.mouse.y * 0.02);
    if (!this.still) c.rotateZ(Math.sin(t * 0.7) * 0.012 * storm * (1 - shut) + Math.sin(t * 49) * 0.012 * sh);
    c.fov = k[6] + tall * 16;
    c.aspect = this.w / this.h;
    const sx = k[7] * (1 - tall), sy = tall * 0.14;
    c.setViewOffset(this.w, this.h, -sx * this.w, sy * this.h, this.w, this.h);
    c.updateMatrixWorld();

    /* above or below */
    const surf = L + waveAt(c.position.x, c.position.z, t) * amp.y;
    const under = p > 0.5 && p < 0.9 && c.position.y < surf;
    if (under !== this.wasUnder) {
      this.wasUnder = under;
      if (!this.still) this.splash = 1;
    }
    this.splash *= Math.exp(-dt * 3.6);
    u.uUnder.value = under ? 1 : 0;
    const fogC = u.uFogC.value as THREE.Color;
    if (under) {
      fogC.setRGB(mix(0.012, 0.05, dawn), mix(0.075, 0.17, dawn), mix(0.095, 0.17, dawn));
      this.fog.density = 0.062;
      u.uFog.value = 0.06;
      this.hemi.intensity *= 1.4;
      W.boat.lamp.intensity *= 0.4;
    } else {
      fogC.setRGB(mix(0.028, 0.62, dawn), mix(0.058, 0.36, dawn), mix(0.095, 0.3, dawn)).addScalar(flash * 0.05);
      this.fog.density = mix(mix(0.0042, 0.0085, storm), 0.0034, dawn);
      u.uFog.value = mix(mix(0.0034, 0.0075, storm), 0.0028, dawn);
    }
    this.fog.color.copy(fogC);
    (u.uDeep.value as THREE.Color).setRGB(mix(0.006, 0.035, dawn), mix(0.022, 0.085, dawn), mix(0.031, 0.105, dawn));
    this.renderer.setClearColor(fogC);
    this.dome.visible = !under;
    this.rain.visible = !under && storm + 0.16 * (1 - fit(p, 0, 0.1)) > 0.02;
    this.motes.visible = under;
    W.crackMat.opacity = under ? fit(p, 0.69, 0.735) * (0.75 + 0.25 * Math.sin(t * 5)) : 0;

    this.renderer.toneMappingExposure = mix(1.42, 0.92, dawn);

    /* water */
    const churn = ease(fit(p, 0.455, 0.5)) * (1 - ease(fit(p, 0.8, 0.85)));
    u.uChurn.value = churn;
    const lv = [p > 0.5 ? Lo : L, L, HI];
    this.water.forEach((m, i) => {
      m.position.y = lv[i];
      (m.material as THREE.ShaderMaterial).uniforms.uMirrorOn.value = under ? 0 : clamp01(1 - Math.abs(lv[i] - L) * 2.5);
    });
    const sp = (this.spray.material as THREE.ShaderMaterial).uniforms;
    sp.uLvl.value = L;
    sp.uJet.value = (0.55 + churn * 0.45) * (1 - open) * fit(HI - L, 0.1, 1.2);
    sp.uBurst.value = this.spray.userData.burst;
    this.spray.visible = !under;

    this.bolt.position.set(c.position.x + (this.look.x - c.position.x) * 3 + ((this.bolt.userData.i ?? 0) % 3) * 34 - 30, 8, this.look.z < c.position.z ? -300 : 240);
    this.boltMat.opacity = clamp01(flash * 1.3);
    this.bolt.visible = flash > 0.04 && !under;

    this.renderer.shadowMap.autoUpdate = ++this.tickN % 2 === 0 ;
    if (!under) this.drawMirror(L);

    /* grade */
    const g = this.grade.material.uniforms;
    this.v.copy(sunD).multiplyScalar(500).add(c.position).project(c);
    const ahead = sunD.dot(c.getWorldDirection(this.look.clone())) > 0.2;
    g.uSunP.value.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5);
    g.uShaft.value = ahead && !under && !this.lite ? fit(dawn, 0.5, 0.95) * 0.42 : 0;
    g.uSplash.value = this.splash;
    g.uFade.value = o.fade;
    this.bloom.strength = mix(0.4, 0.17, dawn) + (under ? 0.25 : 0);
    this.composer.render(dt);
    this.adapt(o.dt);
    return { under };
  }

  /** Where the two water levels are on screen, for the price labels. */
  pins(ratio: number): { token: Pin; share: Pin } {
    const at = (x: number, y: number, z: number) => {
      this.v.set(x, y, z).project(this.camera);
      return { x: ((this.v.x + 1) / 2) * this.w, y: ((1 - this.v.y) / 2) * this.h, on: this.v.z < 1 };
    };
    return { token: at(0, HI * ratio + 5.2, 44.3), share: at(0, HI + 1.6, -18) };
  }

  private drawMirror(L: number) {
    const c = this.camera, m = this.mirrorCam;
    if (c.position.y <= L + 0.05) return;
    // reflect the camera in the plane y = L
    m.copy(c, false);
    m.matrixAutoUpdate = false;
    const R = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * L, 0, 0, 1, 0, 0, 0, 0, 1);
    const flip = new THREE.Matrix4().makeScale(1, -1, 1); // keeps the winding order
    m.matrix.multiplyMatrices(R, c.matrixWorld).multiply(flip);
    m.matrixWorld.copy(m.matrix);
    m.matrixWorldInverse.copy(m.matrixWorld).invert();
    const P = new THREE.Matrix4().makeScale(1, -1, 1).multiply(c.projectionMatrix).multiply(new THREE.Matrix4().makeScale(1, -1, 1));
    m.projectionMatrix.copy(P);
    // texture lookup for a point on the plane
    (this.u.uMirrorM.value as THREE.Matrix4).set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(P).multiply(m.matrixWorldInverse);
    // clip everything below the water
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(L - 0.06)).applyMatrix4(m.matrixWorldInverse);
    const cp = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = P.elements;
    const q = new THREE.Vector4((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cp.multiplyScalar(2 / cp.dot(q));
    const pe = m.projectionMatrix.elements;
    pe[2] = cp.x;
    pe[6] = cp.y;
    pe[10] = cp.z + 1;
    pe[14] = cp.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();

    const r = this.renderer;
    const rain = this.rain.visible;
    this.water.forEach((w) => (w.visible = false));
    this.rain.visible = false;
    r.setRenderTarget(this.mirror);
    r.clear();
    r.render(this.scene, m);
    r.setRenderTarget(null);
    r.shadowMap.autoUpdate = false; // already drawn for this frame
    this.water.forEach((w) => (w.visible = true));
    this.rain.visible = rain;
  }

  // Step the resolution down if this machine can't keep up.
  private adapt(dt: number) {
    if (++this.frames < 150 || dt > 0.25) return;
    this.slow = this.slow * 0.96 + (dt > 0.026 ? 1 : 0) * 0.04;
    if (this.slow > 0.6 && this.dpr > 0.75) {
      this.dpr = Math.max(0.75, this.dpr * 0.82);
      this.slow = 0;
      this.frames = 0;
      this.resize(this.w, this.h);
    }
  }

  dispose() {
    this.scene.traverse((o: any) => {
      o.geometry?.dispose();
      (Array.isArray(o.material) ? o.material : o.material ? [o.material] : []).forEach((m: any) => {
        m.map?.dispose();
        m.dispose();
      });
    });
    (this.u.uN.value as THREE.Texture).dispose();
    this.mirror.dispose();
    this.bloom.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}

function ss(a: number, b: number, x: number) {
  return ease(fit(x, a, b));
}
export { GATE, HW };
