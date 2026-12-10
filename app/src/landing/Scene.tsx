import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * The story, driven by scroll (each 0→1):
 *  promise  the glass voucher (pre-IPO token) turns to face you and shows what it converts into
 *  risk     a price wave rolls in; the voucher and the stock ride it up and down together
 *  lock     a dark short coin docks behind the voucher and a padlock closes around both: the pair stops moving
 *  unlock   the shackle lifts, the voucher becomes the stock, and the gap pours out as light
 */
export type Stage = { promise: number; risk: number; lock: number; unlock: number; mx: number; my: number; side: number };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => {
  v = clamp01(v);
  return v * v * (3 - 2 * v);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const C = {
  pre: new THREE.Color("#ff9a6b"),
  preDeep: new THREE.Color("#ff5f8a"),
  listed: new THREE.Color("#8ea2ff"),
  gap: new THREE.Color("#6cf0c2"),
  gold: new THREE.Color("#ffd27a"),
  ink: new THREE.Color("#0b0e1d"),
};

function useEnv() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      env.dispose();
      pm.dispose();
    };
  }, [gl, scene]);
}

function canvasTex(W: number, H: number, draw: (g: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.center.set(0.5, 0.5);
  t.rotation = Math.PI / 2;
  t.anisotropy = 8;
  return t;
}

/** A coin face: rings, a big ticker and a small caption, drawn on canvas. */
function face(o: { top: string; big: string; bottom: string; ink: string; bg: [string, string]; ring: string }) {
  return canvasTex(1024, 1024, (g) => {
    const gr = g.createRadialGradient(400, 360, 60, 512, 512, 560);
    gr.addColorStop(0, o.bg[0]);
    gr.addColorStop(1, o.bg[1]);
    g.fillStyle = gr;
    g.fillRect(0, 0, 1024, 1024);
    g.strokeStyle = o.ring;
    for (const [r, w] of [[470, 10], [430, 3], [300, 2]] as const) {
      g.lineWidth = w;
      g.beginPath();
      g.arc(512, 512, r, 0, Math.PI * 2);
      g.stroke();
    }
    // reeded dots around the rim
    g.fillStyle = o.ring;
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      g.beginPath();
      g.arc(512 + Math.cos(a) * 450, 512 + Math.sin(a) * 450, 4, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = o.ink;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "600 64px 'Instrument Sans', system-ui, sans-serif";
    g.fillText(o.top, 512, 300);
    g.font = "700 210px 'Instrument Sans', system-ui, sans-serif";
    g.fillText(o.big, 512, 530);
    g.font = "500 54px 'JetBrains Mono', monospace";
    g.fillText(o.bottom, 512, 730);
  });
}

function reed() {
  const t = canvasTex(512, 8, (g) => {
    for (let x = 0; x < 512; x += 4) {
      g.fillStyle = "#fff";
      g.fillRect(x, 0, 2, 8);
      g.fillStyle = "#000";
      g.fillRect(x + 2, 0, 2, 8);
    }
  });
  t.colorSpace = THREE.NoColorSpace;
  t.rotation = 0;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  return t;
}

const WAVE_N = 220;
const waveY = (x: number, t: number, amp: number) => amp * (Math.sin(x * 0.75 - t * 1.6) * 0.55 + Math.sin(x * 1.9 - t * 2.3 + 1) * 0.22);

function Rig({ stage, company }: { stage: RefObject<Stage>; company: string }) {
  useEnv();
  const rig = useRef<THREE.Group>(null);
  const pair = useRef<THREE.Group>(null);
  const voucher = useRef<THREE.Group>(null);
  const stock = useRef<THREE.Group>(null);
  const shortCoin = useRef<THREE.Group>(null);
  const lock = useRef<THREE.Group>(null);
  const shackle = useRef<THREE.Mesh>(null);
  const bridge = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.Mesh>(null);
  const wave = useRef<THREE.Mesh>(null);
  const dust = useRef<THREE.InstancedMesh>(null);
  const glow = useRef<THREE.PointLight>(null);

  const coinGeo = useMemo(() => new THREE.CylinderGeometry(1, 1, 0.16, 96, 1), []);
  const reedMap = useMemo(reed, []);
  const tick = company === "SpaceX" ? "SPCX" : "ANT";
  const preFace = useMemo(() => face({ top: `${company.toUpperCase()} · PRE-IPO`, big: "1 → 1", bottom: `CONVERTS TO ${tick}`, ink: "#3b1626", bg: ["#ffe3cf", "#ff9a7a"], ring: "rgba(80,20,40,0.55)" }), [company, tick]);
  const stockFace = useMemo(() => face({ top: `${company.toUpperCase()} · LISTED`, big: tick, bottom: "PUBLIC SHARE", ink: "#101634", bg: ["#e7ebff", "#8ea2ff"], ring: "rgba(16,22,52,0.5)" }), [company, tick]);
  const shortFace = useMemo(() => face({ top: "PHOENIX PERP", big: `−${tick}`, bottom: "SHORT", ink: "#bfffe9", bg: ["#1a2440", "#070a16"], ring: "rgba(108,240,194,0.6)" }), [tick]);

  // the voucher is glass: you can see the light through it, tinted coral
  const preEdge = useMemo(() => new THREE.MeshPhysicalMaterial({ color: C.pre, metalness: 0.2, roughness: 0.15, transmission: 0.6, thickness: 0.5, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [200, 900], clearcoat: 1, bumpMap: reedMap, bumpScale: 2 }), [reedMap]);
  const preFaceMat = useMemo(() => new THREE.MeshPhysicalMaterial({ map: preFace, metalness: 0.1, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.7, iridescenceIOR: 1.4, sheen: 0.4, sheenColor: C.preDeep }), [preFace]);
  const stockEdge = useMemo(() => new THREE.MeshStandardMaterial({ color: C.listed, metalness: 1, roughness: 0.28, bumpMap: reedMap, bumpScale: 2 }), [reedMap]);
  const stockFaceMat = useMemo(() => new THREE.MeshPhysicalMaterial({ map: stockFace, metalness: 0.55, roughness: 0.3, clearcoat: 0.8 }), [stockFace]);
  const shortEdge = useMemo(() => new THREE.MeshStandardMaterial({ color: "#121a33", metalness: 1, roughness: 0.2, emissive: C.gap, emissiveIntensity: 0.15, bumpMap: reedMap, bumpScale: 2 }), [reedMap]);
  const shortFaceMat = useMemo(() => new THREE.MeshPhysicalMaterial({ map: shortFace, metalness: 0.8, roughness: 0.22, clearcoat: 1, emissiveMap: shortFace, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.12 }), [shortFace]);

  const bodyGeo = useMemo(() => new RoundedBoxGeometry(2.7, 1.9, 0.75, 6, 0.28), []);
  const bodyMat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#1b2140", metalness: 0.9, roughness: 0.25, clearcoat: 0.6, transparent: true, opacity: 0.92 }), []);
  const seamMat = useMemo(() => new THREE.MeshBasicMaterial({ color: C.gap, transparent: true, opacity: 0.9 }), []);
  const shackleGeo = useMemo(() => new THREE.TorusGeometry(1.0, 0.14, 24, 64, Math.PI), []);
  const shackleMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#d9def5", metalness: 1, roughness: 0.18 }), []);

  const waveGeo = useMemo(() => new THREE.PlaneGeometry(26, 0.06, WAVE_N, 1), []);
  const waveMat = useMemo(() => new THREE.MeshBasicMaterial({ color: C.listed, transparent: true, opacity: 0.0, side: THREE.DoubleSide }), []);
  const bridgeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: C.gap, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), []);

  const N_DUST = 90;
  const dustSeeds = useMemo(() => {
    let a = 9;
    const rnd = () => ((a = (a * 16807) % 2147483647), a / 2147483647);
    return Array.from({ length: N_DUST }, () => ({ ph: rnd(), r: 0.4 + rnd() * 3.6, a: rnd() * Math.PI * 2, vy: 0.6 + rnd() * 1.8, s: 0.02 + rnd() * 0.05 }));
  }, []);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), c: new THREE.Color() }), []);
  const sideX = useRef(0);

  useFrame((state, dt) => {
    const s = stage.current;
    if (!s || !rig.current || !pair.current || !voucher.current || !stock.current || !shortCoin.current || !lock.current) return;
    const t = state.clock.elapsedTime;
    const narrow = state.size.width / state.size.height < 0.9;
    const promise = smooth(s.promise);
    const risk = smooth(s.risk);
    const lk = smooth(s.lock);
    const un = smooth(s.unlock);

    sideX.current += (s.side - sideX.current) * Math.min(1, dt * 2.4);
    rig.current.position.x = (narrow ? 0 : sideX.current) + s.mx * 0.25;
    rig.current.position.y = narrow ? 1.6 : 0.1;
    rig.current.scale.setScalar(narrow ? 0.7 : 0.86);
    rig.current.rotation.y = s.mx * 0.18;
    rig.current.rotation.x = -s.my * 0.08;

    // the wave: the listed stock's price, rolling through act 3 and on
    const amp = lerp(0, 0.9, risk) * (1 - un * 0.7);
    if (wave.current) {
      const pos = wave.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const base = i < pos.count / 2 ? 0.03 : -0.03;
        pos.setY(i, waveY(x, t, amp) + base);
      }
      pos.needsUpdate = true;
      waveMat.opacity = 0.75 * risk;
      wave.current.position.y = -2.2;
    }
    const swing = waveY(0, t, amp); // what the pair rides
    const held = 1 - lk * (1 - un); // a closed lock holds the pair level

    // the pair: voucher left, stock right; they part to show the gap, then the voucher comes forward
    const spread = lerp(1.4, 1.55, promise) * (1 - un);
    pair.current.position.y = swing * held * 0.9 + Math.sin(t * 0.9) * 0.06;
    pair.current.rotation.z = Math.sin(t * 0.7) * 0.04 + waveY(0.5, t, amp) * 0.12 * held;

    // voucher: faces the camera, flips once to show its promise
    const flip = Math.PI * 2 * smooth((s.promise - 0.15) / 0.6);
    voucher.current.position.set(-spread + un * spread, lerp(0, 0.15, promise), lerp(0, 0.45, promise) * (1 - lk * 0.4));
    voucher.current.rotation.set(Math.PI / 2 + Math.sin(t * 0.8) * 0.08, 0, Math.sin(t * 0.6) * 0.1 + flip);
    const vs = lerp(1.05, 1.18, promise) * (1 - un * 0.08);
    voucher.current.scale.setScalar(vs);

    // stock coin: drifts away from the voucher while the gap is open, merges at unlock
    stock.current.position.set(spread * (1 - un) + un * 0.02, 0.0, -0.2 * (1 - un));
    stock.current.rotation.set(Math.PI / 2 + Math.sin(t * 0.9 + 1) * 0.08, 0, -Math.sin(t * 0.5) * 0.1);
    stock.current.scale.setScalar(lerp(1.15, 1.0, promise) * (un > 0.98 ? 0 : 1));

    // the voucher turns into the stock at unlock: coral fades to periwinkle
    preEdge.color.copy(C.pre).lerp(C.listed, un);
    preEdge.transmission = 0.6 * (1 - un);
    preFaceMat.map = un > 0.5 ? stockFace : preFace;
    preFaceMat.metalness = lerp(0.1, 0.55, un);

    // the short coin docks behind the voucher
    const dock = smooth((s.lock - 0.05) / 0.45) * (1 - un);
    shortCoin.current.position.set(voucher.current.position.x + lerp(-3.5, 0, dock), voucher.current.position.y + lerp(1.8, 0, dock), voucher.current.position.z - lerp(0.0, 0.24, dock));
    shortCoin.current.rotation.set(Math.PI / 2, 0, lerp(-2.5, 0, dock) + Math.sin(t * 0.8) * 0.08);
    shortCoin.current.scale.setScalar(1.12 * dock);

    // padlock: rises up around the voucher, the shackle snaps shut, opens again at unlock
    const lockIn = smooth((s.lock - 0.35) / 0.35);
    lock.current.position.set(voucher.current.position.x, voucher.current.position.y - lerp(4, 1.55, lockIn), voucher.current.position.z - 0.1);
    lock.current.scale.setScalar(lockIn * (1 - smooth((s.unlock - 0.1) / 0.5)) * 1.0);
    if (shackle.current) {
      const closed = smooth((s.lock - 0.62) / 0.25) * (1 - smooth(s.unlock / 0.35));
      shackle.current.position.y = lerp(2.15, 1.25, closed);
      shackle.current.rotation.y = lerp(0.9, 0, closed);
    }
    seamMat.opacity = 0.35 + 0.55 * smooth((s.lock - 0.7) / 0.25) * (0.75 + 0.25 * Math.sin(t * 4));

    // the gap: a beam between the two coins that brightens as it's explained, and holds steady once locked
    if (bridge.current) {
      const a = voucher.current.position, b = stock.current.position;
      bridge.current.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      const len = Math.max(0.01, Math.hypot(b.x - a.x, b.y - a.y) - 2.1);
      bridge.current.scale.set(len, 1, 1);
      bridgeMat.opacity = (0.25 + 0.6 * promise) * (1 - un) * (0.8 + 0.2 * Math.sin(t * 3));
      bridgeMat.color.copy(C.gap);
    }
    if (halo.current) {
      halo.current.position.copy(voucher.current.position);
      halo.current.position.z -= 0.3;
      const k = smooth((s.lock - 0.75) / 0.25) * (1 - un);
      halo.current.scale.setScalar((1.12 + k * 0.08 + Math.sin(t * 2) * 0.02) * vs);
      (halo.current.material as THREE.MeshBasicMaterial).opacity = 0.5 * k;
    }

    // unlock: the gap pours out as gold light
    const flow = smooth((s.unlock - 0.2) / 0.3) * (1 - smooth((s.unlock - 0.95) / 0.2));
    if (dust.current) {
      dustSeeds.forEach((d, i) => {
        const L = 3;
        const age = ((t * 0.5 + d.ph * L) % L) / L;
        tmp.p.set(voucher.current!.position.x + Math.cos(d.a + t * 0.3) * d.r * age, voucher.current!.position.y + age * d.vy * 2.2 - 0.4, 0.6 + Math.sin(d.a) * d.r * 0.3 * age);
        const sz = flow * d.s * Math.sin(age * Math.PI) * 4;
        tmp.s.set(sz, sz, sz);
        tmp.m.compose(tmp.p, tmp.q, tmp.s);
        dust.current!.setMatrixAt(i, tmp.m);
      });
      dust.current.instanceMatrix.needsUpdate = true;
    }
    if (glow.current) {
      glow.current.position.set(voucher.current.position.x, voucher.current.position.y + 0.5, 2);
      glow.current.intensity = 6 * flow + 2.2 * smooth((s.lock - 0.75) / 0.25) * (1 - un);
      glow.current.color.copy(flow > 0.05 ? C.gold : C.gap);
    }

    state.camera.position.set(s.mx * 0.4, 0.3 + s.my * 0.25 - (narrow ? 1.8 : 0), narrow ? 17 : 11.5);
    state.camera.lookAt(0, narrow ? -1.4 : -0.2, 0);
  });

  return (
    <>
      <group ref={rig}>
        <group ref={pair}>
          <group ref={voucher}>
            <mesh geometry={coinGeo} material={[preEdge, preFaceMat, preFaceMat]} />
          </group>
          <group ref={stock}>
            <mesh geometry={coinGeo} material={[stockEdge, stockFaceMat, stockFaceMat]} />
          </group>
          <group ref={shortCoin}>
            <mesh geometry={coinGeo} material={[shortEdge, shortFaceMat, shortFaceMat]} />
          </group>
          <mesh ref={bridge}>
            <boxGeometry args={[1, 0.05, 0.05]} />
            <primitive object={bridgeMat} attach="material" />
          </mesh>
          <mesh ref={halo}>
            <ringGeometry args={[1.02, 1.1, 96]} />
            <meshBasicMaterial color={C.gap} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
          <group ref={lock}>
            <mesh geometry={bodyGeo} material={bodyMat} />
            <mesh position={[0, 0.25, 0.38]}>
              <boxGeometry args={[2.2, 0.035, 0.01]} />
              <primitive object={seamMat} attach="material" />
            </mesh>
            <mesh position={[0, -0.25, 0.38]}>
              <circleGeometry args={[0.16, 32]} />
              <primitive object={seamMat} attach="material" />
            </mesh>
            <mesh ref={shackle} geometry={shackleGeo} material={shackleMat} position={[0, 1.25, 0]} />
            <mesh position={[-1.0, 0.95, 0]} material={shackleMat}>
              <cylinderGeometry args={[0.14, 0.14, 0.6, 24]} />
            </mesh>
            <mesh position={[1.0, 0.95, 0]} material={shackleMat}>
              <cylinderGeometry args={[0.14, 0.14, 0.6, 24]} />
            </mesh>
          </group>
        </group>
        <mesh ref={wave} geometry={waveGeo} material={waveMat} />
      </group>

      <instancedMesh ref={dust} args={[undefined, undefined, N_DUST]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color={C.gold} emissive={C.gold} emissiveIntensity={1.2} metalness={0.6} roughness={0.3} />
      </instancedMesh>
      <pointLight ref={glow} distance={9} intensity={0} />

      <hemisphereLight args={["#cdd6ff", "#1a1030", 0.85]} />
      <directionalLight position={[5, 6, 7]} intensity={2.4} color="#fff1e6" />
      <directionalLight position={[-6, 1, -3]} intensity={1.2} color="#9b7bff" />
      <directionalLight position={[2, -5, 4]} intensity={0.6} color="#6cf0c2" />
    </>
  );
}

export function Scene({ stage, active, company }: { stage: RefObject<Stage>; active: boolean; company: string }) {
  return (
    <Canvas
      className="scene"
      dpr={[1, 1.75]}
      frameloop={active ? "always" : "never"}
      camera={{ position: [0, 0.3, 11.5], fov: 34 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.08;
      }}
    >
      <Rig stage={stage} company={company} />
    </Canvas>
  );
}
