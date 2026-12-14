import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { coinFace, gauge, reseed, rnd, softDot, steel, sternName, stone } from "./textures";

/**
 * The set. The canal runs along z: low water at +z, the lock chamber between the two gates,
 * the high lake at -z. Heights are to scale: HI is one share, and the low water stands at
 * whatever fraction of a share the token costs today.
 */
export const HI = 16;
export const GATE = 16; // gates at z = +-16
export const HW = 6; // half width of the chamber
const TIP = 1.9;
const WALL_TOP = 18.4;

const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/* ------------------------------------------------------------------ land */

function vn(x: number, z: number) {
  const h = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(z);
  let u = x - i, v = z - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}
const ridge = (x: number, z: number) => {
  let a = 0.55, s = 0, f = 1;
  for (let o = 0; o < 5; o++) {
    const n = 1 - Math.abs(vn(x * f + o * 17, z * f) * 2 - 1);
    s += a * n * n;
    a *= 0.48;
    f *= 2.1;
  }
  return s;
};
const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function landHeight(x: number, z: number) {
  const ax = Math.abs(x);
  const base = 12.9 + (17.7 - 12.9) * ss(30, 4, z);
  // water width: narrow at the lock, a river below it, a lake above it
  const w = z > 20 ? 9 + ss(20, 120, z) * 22 + vn(z * 0.03, 2) * 5 * ss(20, 50, z) : z < -24 ? 8 + ss(-24, -110, z) * 92 + vn(z * 0.03, 9) * 14 * ss(-24, -70, z) : 8;
  const bank = ss(w, w + (Math.abs(z) < 26 ? 1.6 : 7), ax);
  let h = base + vn(x * 0.09, z * 0.09) * 1.3 * ss(w + 4, w + 16, ax);
  const away = Math.max(0, ax - w - 22);
  h += ridge(x * 0.0085 + 3, z * 0.0085) * 62 * ss(0, 130, away);
  // mountains close the far end of the lake, with a notch for the sun
  h += ss(-235, -330, z) * (ridge(x * 0.008 + 9, z * 0.008) * 70 * (0.16 + 0.84 * ss(12, 120, Math.abs(x + 6))));
  h += ss(150, 260, z) * ridge(x * 0.01, z * 0.01) * 60;
  const floor = z < -24 ? 9 : 3;
  return floor + (h - floor) * Math.max(bank, ss(-285, -320, z));
}

function land(lite: boolean) {
  const n = lite ? 130 : 230;
  const g = new THREE.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color(), grass = new THREE.Color("#33452f"), dry = new THREE.Color("#5a5a3c"), rock = new THREE.Color("#4c4f55"), snow = new THREE.Color("#d5dee8");
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getZ(i);
    const x = Math.sign(u) * (Math.abs(u) * 60 + Math.pow(Math.abs(u), 3) * 250);
    const z = Math.sign(v) * (Math.abs(v) * 90 + Math.pow(Math.abs(v), 2.4) * 290);
    const h = landHeight(x, z);
    p.setXYZ(i, x, h, z);
    const k = vn(x * 0.16, z * 0.16);
    c.copy(grass).lerp(dry, k * 0.6).lerp(rock, ss(27, 42, h + k * 8)).lerp(snow, ss(46, 58, h + k * 10));
    c.toArray(col, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, std({ vertexColors: true, roughness: 1 }));
  m.receiveShadow = true;
  return m;
}

function pines(lite: boolean) {
  reseed(77);
  const cone = (r: number, h: number, y: number) => new THREE.ConeGeometry(r, h, 7, 1).translate(0, y, 0);
  const g = mergeGeometries([cone(1.5, 2.6, 2), cone(1.2, 2.4, 3.3), cone(0.85, 2.2, 4.6), cone(0.5, 1.7, 5.8), new THREE.CylinderGeometry(0.16, 0.22, 1.2, 6).translate(0, 0.5, 0)])!;
  const N = lite ? 420 : 1500;
  const m = new THREE.InstancedMesh(g, std({ color: "#20382c", roughness: 1, flatShading: true }), N);
  const o = new THREE.Object3D(), c = new THREE.Color();
  let i = 0;
  for (let tries = 0; i < N && tries < 40000; tries++) {
    const x = (rnd() - 0.5) * 300, z = 150 - rnd() * 400;
    const h = landHeight(x, z);
    if (h < (z > 10 ? 13 : 17.6) || h > 44 || Math.abs(x) < 17) continue;
    if (Math.abs(x) < 34 && Math.abs(z) < 60 && x < 0 && rnd() < 0.85) continue; // keep the opening shot clear
    if (x > 8 && x < 26 && z < 0 && z > -26) continue; // the keeper's house
    if (vn(x * 0.05, z * 0.05) < 0.42) continue;
    const s = 0.75 + rnd() * 1.0;
    o.position.set(x, h - 0.3, z);
    o.rotation.y = rnd() * 6;
    o.scale.set(s, s * (0.85 + rnd() * 0.5), s);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, c.setHSL(0.36 + rnd() * 0.06, 0.25, 0.5 + rnd() * 0.35));
    i++;
  }
  m.count = i;
  m.castShadow = !lite;
  m.frustumCulled = false;
  return m;
}

/* ------------------------------------------------------------------ the lock */

/** Box with world-scaled UVs, so every stone is the same size. */
function ashlar(w: number, h: number, d: number, x: number, y: number, z: number) {
  const g = box(w, h, d, x, y, z);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    uv.setXY(i, (nx > 0.5 ? p.getZ(i) : p.getX(i)) / 8, (ny > 0.5 ? p.getZ(i) : p.getY(i)) / 8);
  }
  return g;
}

function walls() {
  const s = stone();
  const g = new THREE.Group();
  const mat = std({ map: s.map, bumpMap: s.bump, bumpScale: 5, roughness: 0.78, color: "#c9cdc9" });
  const parts: THREE.BufferGeometry[] = [];
  for (const k of [-1, 1]) {
    parts.push(ashlar(4, WALL_TOP + 1, 52, k * (HW + 2), (WALL_TOP - 1) / 2, 0));
    // coping
    parts.push(ashlar(4.5, 0.45, 52.6, k * (HW + 2), WALL_TOP + 0.2, 0));
    // piers at the gates
    for (const z of [GATE, -GATE]) parts.push(ashlar(3.4, 1.5, 4.4, k * (HW + 2.3), WALL_TOP + 1.0, z + 1.2));
    // wing walls into the river
    parts.push(ashlar(3, 15.2, 12, k * (HW + 3.4), 6.6, 31).translate(0, 0, 0));
  }
  parts.push(ashlar(HW * 2 + 2, 1, 60, 0, -0.5, 0)); // floor
  const m = new THREE.Mesh(mergeGeometries(parts)!, mat);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  // iron ladder and mooring rings
  const iron = std({ color: "#1b1f22", metalness: 0.8, roughness: 0.5 });
  const bits: THREE.BufferGeometry[] = [];
  for (const k of [-1, 1]) {
    for (let y = 2; y < WALL_TOP; y += 0.45) bits.push(box(0.12, 0.06, 0.7, k * (HW - 0.12), y, 7.2 * k));
    bits.push(box(0.08, WALL_TOP, 0.07, k * (HW - 0.1), WALL_TOP / 2, 7.2 * k + 0.37), box(0.08, WALL_TOP, 0.07, k * (HW - 0.1), WALL_TOP / 2, 7.2 * k - 0.37));
    for (const z of [-9, 0, 11]) bits.push(new THREE.CylinderGeometry(0.2, 0.26, 0.7, 12).translate(k * (HW + 0.9), WALL_TOP + 0.75, z), new THREE.CylinderGeometry(0.32, 0.32, 0.1, 12).translate(k * (HW + 0.9), WALL_TOP + 1.1, z));
  }
  const bm = new THREE.Mesh(mergeGeometries(bits.map((b) => b.index ? b.toNonIndexed() : b))!, iron);
  bm.castShadow = true;
  g.add(bm);
  // gauge, on the right-hand wall as you look at the upper gate
  const gm = new THREE.Mesh(new THREE.PlaneGeometry(1.7, HI * 0.55), std({ map: gauge(), roughness: 0.6, emissive: "#ffffff", emissiveMap: null, emissiveIntensity: 0.0 }));
  (gm.material as THREE.MeshStandardMaterial).emissiveMap = (gm.material as THREE.MeshStandardMaterial).map;
  (gm.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.16;
  gm.rotation.y = -Math.PI / 2;
  gm.position.set(HW - 0.04, HI * 0.775, -7.2);
  g.add(gm);
  return g;
}

const LEAF = Math.hypot(HW, TIP) + 0.06;
export const SWING = Math.atan2(TIP, HW); // closed angle; open is a right angle
/** One leaf, hinged at its local origin and reaching along +x. */
function leaf(word: string, flip: boolean) {
  const H = 17.6;
  const g = new THREE.Group();
  const face = (mirror: boolean) => std({ map: steel(word, mirror), metalness: 0.35, roughness: 0.55 });
  const plain = std({ color: "#1c3433", metalness: 0.5, roughness: 0.5 });
  const slab = new THREE.Mesh(box(LEAF, H, 0.34, LEAF / 2, H / 2, 0), [plain, plain, plain, plain, face(flip), face(flip)]);
  slab.castShadow = slab.receiveShadow = true;
  g.add(slab);
  const ribs: THREE.BufferGeometry[] = [];
  for (const y of [0.4, 3, 5.6, 8.2, 10.8, 12.1, 15.9, 17.4]) ribs.push(box(LEAF, 0.32, 0.72, LEAF / 2, y, 0));
  for (const x of [0.22, LEAF - 0.2]) ribs.push(box(0.4, H, 0.74, x, H / 2, 0));
  ribs.push(box(0.2, 11.8, 0.62, LEAF / 2, 5.9, 0));
  const rm = new THREE.Mesh(mergeGeometries(ribs)!, plain);
  rm.castShadow = rm.receiveShadow = true;
  g.add(rm);
  // catwalk and rail
  const rail: THREE.BufferGeometry[] = [box(LEAF, 0.1, 1.15, LEAF / 2, H + 0.05, 0), box(LEAF, 0.06, 0.06, LEAF / 2, H + 1.1, 0.5), box(LEAF, 0.05, 0.05, LEAF / 2, H + 0.6, 0.5)];
  for (let x = 0.3; x < LEAF; x += 1.15) rail.push(box(0.06, 1.1, 0.06, x, H + 0.55, 0.5));
  const r = new THREE.Mesh(mergeGeometries(rail)!, std({ color: "#e0b23c", metalness: 0.2, roughness: 0.6 }));
  r.castShadow = true;
  g.add(r);
  return g;
}

export type Gate = { group: THREE.Group; set: (closed: number) => void; right: THREE.Group };
function gate(z: number, words: [string, string]): Gate {
  const group = new THREE.Group();
  const L = new THREE.Group(), R = new THREE.Group();
  const l = leaf(words[0], false), r = leaf(words[1], true);
  L.add(l);
  R.add(r);
  r.scale.x = -1; // mirrored: hinge on the right, text flipped back in the texture
  r.traverse((o: any) => {
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    ms.forEach((m: THREE.Material) => (m.side = THREE.DoubleSide));
  });
  L.position.set(-HW, 0, z);
  R.position.set(HW, 0, z);
  group.add(L, R);
  const set = (closed: number) => {
    const a = SWING + (Math.PI / 2 - 0.04 - SWING) * (1 - closed);
    L.rotation.y = a;
    R.rotation.y = -a;
  };
  set(1);
  return { group, set, right: R };
}

/* ------------------------------------------------------------------ the boat */

function hull() {
  const N = 44, M = 18, L = 3.9;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const red = new THREE.Color("#b5371c"), navy = new THREE.Color("#14283f"), cream = new THREE.Color("#efe2cb");
  for (let i = 0; i <= N; i++) {
    const s = (i / N) * 2 - 1; // -1 bow (toward -z), 1 stern
    const bow = Math.max(0, -s);
    const beam = 1.55 * Math.pow(Math.max(0, 1 - Math.pow(bow, 2.6)), 0.75) * (s > 0.6 ? 1 - 0.22 * Math.pow((s - 0.6) / 0.4, 2) : 1);
    const top = 1.0 + 0.75 * Math.pow(bow, 2.2) + 0.2 * Math.pow(Math.max(0, s), 2);
    const keel = -0.95 + 0.75 * Math.pow(bow, 4) + 0.25 * Math.pow(Math.max(0, s), 4);
    for (let j = 0; j <= M; j++) {
      const a = (j / M) * Math.PI; // port gunwale, keel, starboard gunwale
      const x = -Math.cos(a), d = Math.sin(a);
      const flare = Math.sign(x) * Math.pow(Math.abs(x), 0.62);
      const y = top + (keel - top) * Math.pow(d, 0.8);
      pos.push(flare * beam * (0.86 + 0.14 * ((y - keel) / (top - keel))), y, s * L - bow * bow * 0.35 * ((y - keel) / (top - keel)));
      const c = y < 0.12 ? red : y < 0.26 ? cream : y > top - 0.12 ? cream : navy;
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < M; j++) {
      const a = i * (M + 1) + j, b = a + M + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  // close the stern with its own flat face
  const last = N * (M + 1) * 3, cap = pos.length / 3;
  pos.push(0, 0.5, L, ...pos.slice(last, last + (M + 1) * 3));
  col.push(navy.r, navy.g, navy.b, ...col.slice(last, last + (M + 1) * 3));
  for (let j = 1; j <= M; j++) idx.push(cap, cap + j, cap + j + 1);
  idx.push(cap, cap + M + 1, cap + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export type Boat = { group: THREE.Group; coin: THREE.Mesh; lamp: THREE.PointLight; glow: THREE.Sprite; coinMat: THREE.MeshStandardMaterial };
function boat(dot: THREE.Texture): Boat {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  add(hull(), std({ vertexColors: true, roughness: 0.42, metalness: 0.05, side: THREE.DoubleSide }));
  // deck follows the hull outline
  const sh = new THREE.Shape();
  for (let i = 0; i <= 40; i++) {
    const s = (i / 40) * 2 - 1, bow = Math.max(0, -s);
    const b = 1.45 * Math.pow(Math.max(0, 1 - Math.pow(bow, 2.6)), 0.75) * (s > 0.6 ? 1 - 0.22 * Math.pow((s - 0.6) / 0.4, 2) : 1);
    i ? sh.lineTo(b, -s * 3.75) : sh.moveTo(b, -s * 3.75);
  }
  for (let i = 40; i >= 0; i--) {
    const s = (i / 40) * 2 - 1, bow = Math.max(0, -s);
    sh.lineTo(-1.45 * Math.pow(Math.max(0, 1 - Math.pow(bow, 2.6)), 0.75) * (s > 0.6 ? 1 - 0.22 * Math.pow((s - 0.6) / 0.4, 2) : 1), -s * 3.75);
  }
  const wood = std({ color: "#8a5a34", roughness: 0.8, side: THREE.DoubleSide });
  add(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), wood, 0, 0.82, 0);
  // transom
  const name = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.53), new THREE.MeshStandardMaterial({ map: sternName("PRE-IPO"), transparent: true, roughness: 0.6, emissive: "#f7ead6", emissiveIntensity: 0.12 }));
  (name.material as any).emissiveMap = (name.material as any).map;
  name.position.set(0, 0.62, 3.93);
  g.add(name);
  // cabin
  const white = std({ color: "#ece3d2", roughness: 0.55 });
  add(new RoundedBoxGeometry(1.95, 1.5, 2.3, 4, 0.12), white, 0, 1.55, 1.2);
  add(new RoundedBoxGeometry(2.3, 0.16, 2.75, 3, 0.07), std({ color: "#e9542f", roughness: 0.5 }), 0, 2.36, 1.15);
  const glass = new THREE.MeshStandardMaterial({ color: "#2a1a0c", emissive: "#ffb45c", emissiveIntensity: 2.6, roughness: 0.2 });
  for (const x of [-0.99, 0.99]) for (const z of [0.55, 1.25, 1.95]) add(box(0.03, 0.55, 0.48), glass, x, 1.75, z);
  add(box(1.45, 0.6, 0.03), glass, 0, 1.75, 0.04);
  add(box(0.5, 0.5, 0.03), glass, 0.4, 1.75, 2.36);
  add(box(0.55, 1.15, 0.04), std({ color: "#7a4a28", roughness: 0.7 }), -0.4, 1.42, 2.36);
  add(new THREE.CylinderGeometry(0.17, 0.2, 0.9, 16), std({ color: "#1c2a36", roughness: 0.5 }), 0.55, 2.8, 1.7);
  add(new THREE.CylinderGeometry(0.21, 0.21, 0.16, 16), std({ color: "#e9542f", roughness: 0.5 }), 0.55, 3.1, 1.7);
  // mast and lantern
  add(new THREE.CylinderGeometry(0.045, 0.06, 2.1, 8), wood, 0, 3.4, 0.3);
  add(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ emissive: "#ffb45c", emissiveIntensity: 9, color: "#000" }), 0, 4.5, 0.3).castShadow = false;
  const lamp = new THREE.PointLight("#ffac58", 40, 24, 1.7);
  lamp.position.set(0, 4.3, -0.3);
  g.add(lamp);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: "#ff9d4a", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }));
  glow.scale.setScalar(3.2);
  glow.position.set(0, 4.5, 0.3);
  g.add(glow);
  // tyres, rail
  const rubber = std({ color: "#121416", roughness: 0.95 });
  for (const k of [-1, 1]) for (const z of [-1.3, 0.4, 2.1]) add(new THREE.TorusGeometry(0.27, 0.1, 10, 22).rotateY(Math.PI / 2), rubber, k * 1.6, 0.6, z);
  const rail: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI;
    rail.push(new THREE.Vector3(-Math.cos(a) * 1.25, 1.75 + Math.sin(a) * 0.45, -1.1 - Math.sin(a) * 2.6));
  }
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), 40, 0.03, 6), std({ color: "#d9d4c8", metalness: 0.6, roughness: 0.3 }));
  for (let i = 0; i <= 24; i += 4) add(new THREE.CylinderGeometry(0.022, 0.022, 0.95 + Math.sin((i / 24) * Math.PI) * 0.1, 6), std({ color: "#d9d4c8", metalness: 0.6, roughness: 0.3 }), rail[i].x, rail[i].y - 0.45, rail[i].z);
  // the cargo: your token
  const face = coinFace();
  const coinMat = new THREE.MeshStandardMaterial({ map: face, metalness: 0.5, roughness: 0.3, emissive: "#ffffff", emissiveMap: face, emissiveIntensity: 0.55 });
  const edge = std({ color: "#e9542f", metalness: 0.7, roughness: 0.3, emissive: "#e9542f", emissiveIntensity: 0.5 });
  const coin = add(new THREE.CylinderGeometry(0.85, 0.85, 0.16, 56, 1).rotateX(Math.PI / 2), edge, 0, 1.92, -1.5);
  for (const k of [1, -1]) {
    const f = new THREE.Mesh(new THREE.CircleGeometry(0.84, 56), coinMat);
    f.position.z = k * 0.083;
    if (k < 0) f.rotation.y = Math.PI;
    coin.add(f);
  }
  add(box(1.2, 0.2, 0.7), wood, 0, 0.94, -1.5);
  return { group: g, coin, lamp, glow, coinMat };
}

/* ------------------------------------------------------------------ the rest of the set */

function house() {
  const g = new THREE.Group();
  const wall = std({ color: "#b7ab98", roughness: 0.9 }), roof = std({ color: "#3a2a28", roughness: 0.85 });
  const lit = new THREE.MeshStandardMaterial({ color: "#2a1a0c", emissive: "#ffa64d", emissiveIntensity: 2.4 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  };
  add(box(5.4, 4.2, 7), wall, 0, 2.1, 0);
  const tri = new THREE.Shape([new THREE.Vector2(-3.3, 0), new THREE.Vector2(3.3, 0), new THREE.Vector2(0, 2.8)]);
  add(new THREE.ExtrudeGeometry(tri, { depth: 7.8, bevelEnabled: false }), roof, 0, 4.1, -3.9);
  add(box(0.8, 2.4, 0.8), wall, 1.4, 6.3, -1.6);
  for (const z of [-1.9, 1.9]) add(box(0.06, 1.2, 1), lit, -2.72, 2.4, z);
  for (const x of [-1.3, 1.3]) add(box(0.95, 1.2, 0.06), lit, x, 2.4, 3.52);
  add(box(0.06, 2.2, 1.1), roof, -2.72, 1.1, 0);
  g.position.set(17, 17.6, -11);
  g.rotation.y = 0.12;
  return g;
}

export function buildWorld(lite: boolean) {
  const root = new THREE.Group();
  const dot = softDot();
  root.add(land(lite), pines(lite), walls(), house());
  const low = gate(GATE, ["BUY", "SHORT"]);
  const high = gate(-GATE, ["", ""]);
  root.add(low.group, high.group);
  const b = boat(dot);
  root.add(b.group);

  // lamps along the lock
  const posts: THREE.BufferGeometry[] = [];
  const bulbs: THREE.BufferGeometry[] = [];
  const lights: THREE.PointLight[] = [];
  const glows: THREE.Sprite[] = [];
  const glowMat = new THREE.SpriteMaterial({ map: dot, color: "#ff9a45", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 });
  for (const k of [-1, 1])
    for (const z of [22, 8, -6, -22]) {
      const x = k * (HW + 2.1), y = WALL_TOP + 0.4;
      posts.push(new THREE.CylinderGeometry(0.06, 0.1, 3.6, 8).translate(x, y + 1.8, z), box(0.9, 0.07, 0.07, x - k * 0.4, y + 3.55, z), new THREE.ConeGeometry(0.3, 0.22, 12).translate(x - k * 0.8, y + 3.5, z));
      bulbs.push(new THREE.SphereGeometry(0.14, 12, 10).translate(x - k * 0.8, y + 3.32, z));
      const s = new THREE.Sprite(glowMat);
      s.scale.setScalar(4);
      s.position.set(x - k * 0.8, y + 3.3, z);
      glows.push(s);
      root.add(s);
      if (lite ? (k === 1 && Math.abs(z) < 10) : z !== -22 || k === 1) {
        const l = new THREE.PointLight("#ffa257", 70, 20, 1.8);
        l.position.set(x - k * 1.3, y + 3.1, z);
        lights.push(l);
        root.add(l);
      }
    }
  const pm = new THREE.Mesh(mergeGeometries(posts.map((p) => (p.index ? p.toNonIndexed() : p)))!, std({ color: "#15191c", metalness: 0.7, roughness: 0.5 }));
  pm.castShadow = true;
  const bulbMat = new THREE.MeshStandardMaterial({ color: "#000", emissive: "#ffb061", emissiveIntensity: 10 });
  root.add(pm, new THREE.Mesh(mergeGeometries(bulbs)!, bulbMat));

  // lights of a town across the lake
  reseed(91);
  const town = new Float32Array(260 * 3);
  for (let i = 0; i < 260; i++) {
    const side = rnd() > 0.5 ? 1 : -1;
    const z = -90 - rnd() * 150;
    let x = side * 20;
    while (landHeight(x, z) < 17 && Math.abs(x) < 150) x += side * 2;
    x += side * rnd() * 14;
    town.set([x, landHeight(x, z) + 1 + rnd() * 2, z], i * 3);
  }
  const tg = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(town, 3));
  const townMat = new THREE.PointsMaterial({ map: dot, color: new THREE.Color("#ffb066").multiplyScalar(2.6), size: 1.5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  root.add(new THREE.Points(tg, townMat));

  // the crack in the SHORT leaf, only lit while we look at it
  const crack = new THREE.Group();
  const cm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.2, 0.03), transparent: true, opacity: 0, side: THREE.DoubleSide });
  reseed(8);
  // straight runs with hard kinks, the way plate steel splits
  const split = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const pts: number[] = [], ix: number[] = [];
    const n = 7;
    for (let i = 0; i <= n; i++) {
      const ww = w * Math.pow(1 - i / n, 0.7) * (0.6 + rnd() * 0.8) + 0.004;
      const px = -Math.sin(a) * ww, py = Math.cos(a) * ww;
      pts.push(x + px, y + py, 0, x - px, y - py, 0);
      if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      if (depth < 2 && (i === 2 || i === 4)) split(x, y, a + (i === 2 ? 1 : -1) * (0.6 + rnd() * 0.4), len * 0.38, w * 0.5, depth + 1);
      const b = a + (i % 2 ? 1 : -1) * (0.25 + rnd() * 0.4), step = (len / n) * (0.5 + rnd());
      x += Math.cos(b) * step;
      y += Math.sin(b) * step;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    g.setIndex(ix);
    crack.add(new THREE.Mesh(g, cm));
  };
  for (const a of [0.5, 1.5, 2.6, 3.7, 4.7, 5.8]) split(0, 0, a, 1.7 + rnd() * 1.5, 0.06, 0);
  crack.position.set(-3.3, 9.6, -0.42);
  low.right.add(crack);

  return { root, low, high, boat: b, lights, glowMat, bulbMat, townMat, crackMat: cm, dot };
}
export type World = ReturnType<typeof buildWorld>;
