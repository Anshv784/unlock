import { useEffect, useMemo, useRef, type MutableRefObject, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Two pillars, measured against the share. The right one is one ANT share (always 100%).
 * The left one is the token, standing at what it costs today. Above it, a glass case up to
 * the share's height: the gap. Locking seals the case; as unlock nears the token rises
 * into it, and on unlock day the case is full.
 */
export type Stage = {
  intro: number; // 0..1 pillars rise on load
  lock: number; // 0..1 the case seals
  fill: number; // 0..1 how much of the locked gap has filled
  ratio0: number; // token / share when locked
  paid: number; // 0..1 unlock day
  mx: number;
  my: number;
  narrow: boolean;
};
export type Pins = { share: RefObject<HTMLDivElement>; token: RefObject<HTMLDivElement>; gap: RefObject<HTMLDivElement> };

const H = 4.2; // height of one share
const W = 1.35;
const SEP = 0.55;
const XL = -(W + SEP) / 2;
const XR = (W + SEP) / 2;

const C = {
  share: new THREE.Color("#d9e0ea"),
  token: new THREE.Color("#1f2a44"),
  fill: new THREE.Color("#ff5b36"),
  paid: new THREE.Color("#10a35f"),
};

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

function Rig({ stage }: { stage: MutableRefObject<Stage> }) {
  const { camera } = useThree();
  const look = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const s = stage.current;
    const tx = s.narrow ? 0 : -2.2;
    const ty = s.narrow ? H * 1.0 : H * 0.66;
    camera.position.lerp(new THREE.Vector3(tx + 4.4 + s.mx * 0.6, ty + 2.6 + s.my * 0.4, s.narrow ? 15 : 13), 0.06);
    look.lerp(new THREE.Vector3(tx, ty, 0), 0.08);
    camera.lookAt(look);
  });
  return null;
}

function Env() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    (scene as any).environmentIntensity = 0.55;
    scene.environment = env;
    return () => {
      env.dispose();
      pm.dispose();
    };
  }, [gl, scene]);
  return null;
}

function Pillars({ stage, pins }: { stage: MutableRefObject<Stage>; pins: Pins }) {
  const geo = useMemo(() => new RoundedBoxGeometry(W, 1, W, 4, 0.1), []);
  const caseGeo = useMemo(() => new THREE.BoxGeometry(W + 0.12, 1, W + 0.12), []);
  const edges = useMemo(() => new THREE.EdgesGeometry(caseGeo), [caseGeo]);
  const share = useRef<THREE.Mesh>(null);
  const token = useRef<THREE.Mesh>(null);
  const fill = useRef<THREE.Mesh>(null);
  const glass = useRef<THREE.Mesh>(null);
  const frame = useRef<THREE.LineSegments>(null);
  const lid = useRef<THREE.Group>(null);
  const line = useRef<THREE.Mesh>(null);
  const fillMat = useMemo(() => new THREE.MeshStandardMaterial({ color: C.fill, roughness: 0.5, metalness: 0, emissive: C.fill, emissiveIntensity: 0.05 }), []);
  const frameMat = useMemo(() => new THREE.LineDashedMaterial({ color: "#ff5b36", dashSize: 0.12, gapSize: 0.09, transparent: true }), []);
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    frame.current?.computeLineDistances();
  }, []);

  useFrame((_, dt) => {
    const s = stage.current;
    const rise = ease(s.intro);
    const r0 = s.ratio0;
    const shareH = H * rise;
    const baseH = H * r0 * ease(Math.min(1, s.intro * 1.15));
    const fillH = H * (1 - r0) * ease(s.fill);
    const caseLo = baseH, caseH = Math.max(0.001, H * (1 - r0) * rise);

    share.current!.scale.y = Math.max(0.001, shareH);
    share.current!.position.y = shareH / 2;
    token.current!.scale.y = Math.max(0.001, baseH);
    token.current!.position.y = baseH / 2;

    fill.current!.visible = fillH > 0.002;
    fill.current!.scale.y = Math.max(0.001, fillH);
    fill.current!.position.y = caseLo + fillH / 2;
    fillMat.color.copy(C.fill).lerp(C.paid, ease(s.paid));
    fillMat.emissive.copy(fillMat.color);

    glass.current!.scale.y = caseH;
    glass.current!.position.y = caseLo + caseH / 2;
    (glass.current!.material as THREE.MeshPhysicalMaterial).opacity = 0.05 + 0.2 * ease(s.lock);
    frame.current!.scale.y = caseH;
    frame.current!.position.y = caseLo + caseH / 2;
    frameMat.opacity = rise * (1 - 0.55 * ease(s.lock));
    frameMat.color.set(s.paid > 0.5 ? "#17b26a" : "#ff5b36");

    // the lid drops onto the case when it locks
    const k = ease(s.lock);
    lid.current!.position.y = H + 0.06 + (1 - k) * 1.6;
    lid.current!.visible = s.lock > 0.01;
    lid.current!.scale.setScalar(0.6 + 0.4 * k);
    lid.current!.rotation.y += dt * 0.15 * (1 - k);

    line.current!.scale.x = rise;
    (line.current!.material as THREE.MeshBasicMaterial).opacity = 0.5 * rise;

    // pin the HTML labels
    const put = (el: HTMLDivElement | null, x: number, y: number, z: number, show: boolean) => {
      if (!el) return;
      v.set(x, y, z).project(camera);
      el.style.transform = `translate3d(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px, 0)`;
      el.style.opacity = show ? "1" : "0";
    };
    put(pins.share.current, XR, shareH + 0.35, 0, s.intro > 0.7);
    put(pins.token.current, XL - W / 2 - 0.1, baseH * 0.5, W / 2, s.intro > 0.7);
    put(pins.gap.current, XL - W / 2 - 0.15, caseLo + caseH / 2, W / 2, s.intro > 0.8);
  });

  return (
    <group>
      <mesh ref={share} geometry={geo} position-x={XR} castShadow receiveShadow>
        <meshStandardMaterial color={C.share} roughness={0.55} />
      </mesh>
      <mesh ref={token} geometry={geo} position-x={XL} castShadow receiveShadow>
        <meshStandardMaterial color={C.token} roughness={0.45} />
      </mesh>
      <mesh ref={fill} geometry={geo} position-x={XL} material={fillMat} castShadow />
      <mesh ref={glass} geometry={caseGeo} position-x={XL}>
        <meshPhysicalMaterial color="#cfe0ff" transparent roughness={0.08} metalness={0} clearcoat={1} depthWrite={false} />
      </mesh>
      <lineSegments ref={frame} geometry={edges} position-x={XL} material={frameMat} />
      <group ref={lid} position-x={XL}>
        <mesh castShadow>
          <boxGeometry args={[W + 0.22, 0.1, W + 0.22]} />
          <meshStandardMaterial color="#1f2a44" roughness={0.4} />
        </mesh>
        <mesh position-y={0.42}>
          <torusGeometry args={[0.32, 0.075, 16, 40, Math.PI]} />
          <meshStandardMaterial color="#1f2a44" roughness={0.3} metalness={0.4} />
        </mesh>
      </group>
      {/* the share's height, carried across */}
      <mesh ref={line} position={[0, H, W / 2 + 0.01]}>
        <planeGeometry args={[W * 2 + SEP + 1.2, 0.018]} />
        <meshBasicMaterial color="#1f2a44" transparent />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.001} receiveShadow>
        <planeGeometry args={[40, 40]} />
        <shadowMaterial opacity={0.12} />
      </mesh>
    </group>
  );
}

export function Scene({ stage, pins, active }: { stage: MutableRefObject<Stage>; pins: Pins; active: boolean }) {
  return (
    <Canvas
      className="scene"
      frameloop={active ? "always" : "never"}
      shadows
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      camera={{ fov: 32, position: [4, 5, 12] }}
    >
      <Env />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[5, 10, 6]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={8}
        shadow-camera-bottom={-4}
        shadow-radius={6}
      />
      <Rig stage={stage} />
      <Pillars stage={stage} pins={pins} />
    </Canvas>
  );
}
