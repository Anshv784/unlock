import * as THREE from "three";

// Every texture is drawn here at load. Nothing is downloaded.
let seed = 11;
export const reseed = (n: number) => (seed = n);
export const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
};
const tex = (c: HTMLCanvasElement, srgb = true, repeat = true) => {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};

/** Tiling water normals: a sum of sines that all close over the tile. */
export function waterNormals(n = 256) {
  reseed(5);
  const waves = Array.from({ length: 34 }, () => {
    const a = rnd() * Math.PI * 2, m = 2 + Math.pow(rnd(), 1.6) * 17;
    const kx = Math.round(Math.cos(a) * m), ky = Math.round(Math.sin(a) * m);
    const k = Math.hypot(kx, ky) || 1;
    return { kx, ky, p: rnd() * 6.28, s: 1 / Math.pow(k, 0.35) };
  });
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let dx = 0, dy = 0;
      for (const w of waves) {
        const c = Math.cos(((w.kx * x + w.ky * y) / n) * Math.PI * 2 + w.p) * w.s;
        const k = Math.hypot(w.kx, w.ky) || 1;
        dx += (c * w.kx) / k;
        dy += (c * w.ky) / k;
      }
      const i = (y * n + x) * 4;
      data[i] = 128 + Math.max(-127, Math.min(127, dx * 46));
      data[i + 1] = 128 + Math.max(-127, Math.min(127, dy * 46));
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Cut-stone blocks, with a matching height map. */
export function stone() {
  reseed(21);
  const S = 1024;
  const [c, g] = canvas(S, S), [b, k] = canvas(S, S);
  g.fillStyle = "#3b3d3c";
  g.fillRect(0, 0, S, S);
  k.fillStyle = "#202020";
  k.fillRect(0, 0, S, S);
  const rows = 8, rh = S / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4, cw = S / cols, off = r % 2 ? cw / 2 : 0;
    for (let i = 0; i < cols; i++) {
      const L = 88 + rnd() * 44, warm = rnd() * 12;
      const hh = 150 + rnd() * 70;
      for (const x of [i * cw + off, i * cw + off - S]) {
        g.fillStyle = `rgb(${L + warm},${L + 3},${L - warm * 0.4})`;
        g.fillRect(x + 4, r * rh + 4, cw - 8, rh - 8);
        k.fillStyle = `rgb(${hh},${hh},${hh})`;
        k.fillRect(x + 5, r * rh + 5, cw - 10, rh - 10);
      }
    }
  }
  for (let i = 0; i < 15000; i++) {
    const x = rnd() * S, y = rnd() * S, s = 1 + rnd() * 4, d = rnd() > 0.5;
    g.fillStyle = d ? `rgba(255,250,235,${rnd() * 0.08})` : `rgba(0,0,0,${rnd() * 0.2})`;
    g.fillRect(x, y, s, s);
    k.fillStyle = d ? `rgba(255,255,255,${rnd() * 0.14})` : `rgba(0,0,0,${rnd() * 0.25})`;
    k.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 46; i++) {
    const x = rnd() * S, w = 6 + rnd() * 30, y = rnd() * S, h = 120 + rnd() * 420;
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, "rgba(14,20,18,.42)");
    gr.addColorStop(1, "rgba(14,20,18,0)");
    g.fillStyle = gr;
    g.fillRect(x, y, w, h);
  }
  return { map: tex(c), bump: tex(b, false) };
}

/** Painted steel with rust; `word` is stencilled on it. */
export function steel(word: string, mirror = false) {
  reseed(word.length * 31 + 3);
  const W = 768, H = 2048;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#22403f";
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 7000; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(190,220,210,${rnd() * 0.05})` : `rgba(0,0,0,${rnd() * 0.16})`;
    g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 5, 1 + rnd() * 14);
  }
  if (word) {
    g.save();
    if (mirror) {
      g.translate(W, 0);
      g.scale(-1, 1);
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    let px = 300;
    do g.font = `800 ${(px -= 6)}px "Bricolage Grotesque", "Arial Narrow", sans-serif`;
    while (g.measureText(word).width > W * 0.76);
    g.fillStyle = "#f3e7d3";
    g.fillText(word, W / 2, H * 0.215);
    g.restore();
  }
  for (let i = 0; i < 80; i++) {
    const x = rnd() * W, y = rnd() * H, h = 30 + rnd() * 260, w = 2 + rnd() * 12;
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, `rgba(140,66,28,${0.2 + rnd() * 0.45})`);
    gr.addColorStop(1, "rgba(110,52,24,0)");
    g.fillStyle = gr;
    g.fillRect(x, y, w, h);
  }
  return tex(c, true, false);
}

/** The gauge on the chamber wall: how much of one share the token costs. */
export function gauge() {
  const W = 256, H = 1024;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#efe6d4";
  g.fillRect(0, 0, W, H);
  // the board covers 50%..105% of a share
  const y = (v: number) => H - ((v - 50) / 55) * H;
  g.fillStyle = "#16242c";
  for (let v = 50; v <= 104; v++) {
    const ten = v % 10 === 0, five = v % 5 === 0;
    g.fillRect(0, y(v) - (ten ? 4 : 2), ten ? 92 : five ? 64 : 36, ten ? 8 : 4);
  }
  g.font = `700 62px "JetBrains Mono", monospace`;
  g.textBaseline = "middle";
  for (let v = 60; v <= 90; v += 10) g.fillText(String(v), 112, y(v));
  g.fillStyle = "#ff5b36";
  g.fillRect(0, y(100) - 8, W, 16);
  g.font = `800 56px "Bricolage Grotesque", sans-serif`;
  g.fillText("100", 112, y(100) + 48);
  return tex(c, true, false);
}

export function softDot() {
  const [c, g] = canvas(64, 64);
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.35, "rgba(255,255,255,.45)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return tex(c, false, false);
}

export function coinFace() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#e9542f";
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = "#ffd9c6";
  g.lineWidth = 16;
  g.beginPath();
  g.arc(256, 256, 206, 0, 7);
  g.stroke();
  // padlock
  g.lineWidth = 34;
  g.beginPath();
  g.arc(256, 214, 62, Math.PI, 0);
  g.moveTo(194, 214);
  g.lineTo(194, 260);
  g.moveTo(318, 214);
  g.lineTo(318, 260);
  g.stroke();
  g.fillStyle = "#ffd9c6";
  g.beginPath();
  g.roundRect(164, 248, 184, 138, 22);
  g.fill();
  g.fillStyle = "#e9542f";
  g.beginPath();
  g.arc(256, 306, 18, 0, 7);
  g.fill();
  g.fillRect(247, 306, 18, 44);
  return tex(c, true, false);
}

export function sternName(word: string) {
  const [c, g] = canvas(512, 160);
  g.clearRect(0, 0, 512, 160);
  g.fillStyle = "#f7ead6";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 96px "Bricolage Grotesque", sans-serif`;
  g.fillText(word, 256, 84);
  return tex(c, true, false);
}
