// Shared shader code: one sky, sampled by the dome and by every water surface, so they always agree.
export const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<OCT;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
`;

export const SKY = /* glsl */ `
uniform float uT, uDawn, uStorm, uFlash;
uniform vec3 uSun, uMoon;
vec3 air(vec3 d){
  float h = max(d.y, 0.);
  float s = max(dot(d, uSun), 0.);
  vec3 night = mix(vec3(.030,.066,.110), vec3(.005,.012,.030), pow(h, .5));
  float side = .5 + .5 * dot(normalize(d.xz + 1e-4), normalize(uSun.xz));
  vec3 hor = mix(vec3(.30,.36,.50), vec3(1.05,.40,.15), side * side);
  vec3 mid = mix(vec3(.22,.34,.54), vec3(.60,.34,.36), side);
  vec3 day = mix(hor, mid, smoothstep(0., .17, h));
  day = mix(day, vec3(.085,.20,.42), smoothstep(.10, .65, h));
  vec3 c = mix(night, day, uDawn);
  c += uDawn * (vec3(1.0,.34,.08) * pow(s, 9.) * .42 + vec3(1.5,.62,.18) * pow(s, 120.));
  float m = max(dot(d, uMoon), 0.);
  c += (1.-uDawn) * (1.-.6*uStorm) * vec3(.30,.42,.60) * (pow(m, 14.) * .16 + pow(m, 260.) * .8);
  return c;
}
vec3 sky(vec3 d){
  vec3 c = air(d);
  float h = max(d.y, 0.), s = max(dot(d, uSun), 0.), m = max(dot(d, uMoon), 0.);
  float side = .5 + .5 * dot(normalize(d.xz + 1e-4), normalize(uSun.xz));
  // clouds
  vec2 q = d.xz / (h + .16);
  float n = fbm(q * 1.15 + vec2(uT * .012, uT * .02));
  float n2 = fbm(q * 2.6 - vec2(uT * .02, 0.) + n);
  float cover = smoothstep(mix(.56, .30, uStorm), mix(.86, .72, uStorm), n * .65 + n2 * .35);
  vec3 cloudN = mix(vec3(.014,.024,.040), vec3(.085,.12,.165), n2) ;
  vec3 cloudD = mix(vec3(.30,.26,.36), vec3(1.35,.66,.38), clamp(n2 * .7 + side * .45 - .1, 0., 1.));
  vec3 cl = mix(cloudN, cloudD, uDawn);
  cl += uFlash * vec3(.55,.68,.95) * (.25 + n2);
  c = mix(c, cl, cover * smoothstep(.0, .12, d.y) * mix(.85, .6, uDawn));
  c += uFlash * vec3(.05,.07,.11);
#ifdef STARS
  vec2 g = d.xz / (1. + d.y) * 130.;
  float st = step(.9965, hash(floor(g))) * smoothstep(.42, .0, length(fract(g) - .5));
  c += st * (1.-uDawn) * (1.-cover) * smoothstep(.05,.3,h) * .9;
  c += pow(1.-uDawn, 3.) * (1.-cover*.8) * vec3(1.5,1.65,1.8) * smoothstep(.99962, .99972, m);
  c += uDawn * vec3(14.,8.5,4.) * smoothstep(.9992, .9996, s) * (1.-cover*.5);
#endif
  return c;
}
`;

// Swell. The boat reads the same function in JS (see waveAt), so it sits on the water you see.
export const WAVES: [number, number, number, number, number][] = [
  // dirx, dirz, k, speed, weight
  [0.25, -0.97, 0.36, 1.35, 0.46],
  [-0.62, -0.78, 0.55, 1.7, 0.27],
  [0.88, -0.47, 0.83, 2.1, 0.16],
  [-0.2, 0.98, 1.31, 2.6, 0.11],
];
const f = (n: number) => n.toFixed(4);
export const WAVE_GLSL =
  `vec3 swell(vec2 p, float t){ vec3 r = vec3(0.); float s, e;\n` +
  WAVES.map(([x, z, k, w, a]) => `s = dot(vec2(${f(x)},${f(z)}), p) * ${f(k)} + t * ${f(w)}; e = exp(sin(s) - 1.) * 1.6; r += vec3(e - .75, e * cos(s) * ${f(k * x)}, e * cos(s) * ${f(k * z)}) * ${f(a)};`).join("\n") +
  `\nreturn r; }`;

export function waveAt(x: number, z: number, t: number) {
  let h = 0;
  for (const [dx, dz, k, w, a] of WAVES) h += (Math.exp(Math.sin((dx * x + dz * z) * k + t * w) - 1) * 1.6 - 0.75) * a;
  return h;
}

// Wave height changes along the canal: open water, the chamber, the upper lake.
export const AMP_GLSL = /* glsl */ `
uniform vec3 uAmp; // low, chamber, high
float amp(float z){
  float a = mix(uAmp.y, uAmp.x, smoothstep(13., 21., z));
  return mix(a, uAmp.z, smoothstep(-13., -21., z));
}
`;

export const waterVert = /* glsl */ `
${WAVE_GLSL}
${AMP_GLSL}
uniform float uT;
uniform mat4 uMirrorM;
varying vec3 vW; varying vec3 vS; varying vec4 vM; varying float vA;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  float a = amp(w.z);
  vec3 s = swell(w.xz, uT);
  vM = uMirrorM * w;
  w.y += s.x * a;
  vW = w.xyz; vS = vec3(s.x, s.y * a, s.z * a); vA = a;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const waterFrag = /* glsl */ `
#define OCT 3
${NOISE}
${SKY}
uniform sampler2D uN, uMirror;
uniform float uMirrorOn, uChurn, uBoatZ, uBoatV, uRain, uFog, uUnder;
uniform int uZone; // 0 low, 1 chamber, 2 high
uniform vec3 uFogC, uDeep;
varying vec3 vW; varying vec3 vS; varying vec4 vM; varying float vA;
const float GZ = 16., TIP = 1.9, HW = 6.;
float mitre(float z0){ return z0 - TIP * (1. - min(abs(vW.x) / HW, 1.)); }
void main(){
  float za = mitre(GZ), zb = mitre(-GZ);
  if (uZone == 0 && vW.z < za) discard;
  if (uZone == 1 && (vW.z > za || vW.z < zb || abs(vW.x) > HW + .3)) discard;
  if (uZone == 2 && vW.z > zb) discard;
  vec3 V = normalize(cameraPosition - vW);
  float dist = length(cameraPosition - vW);
  float far = clamp(dist / 130., 0., 1.);
  vec2 p = vW.xz;
  float rough = clamp(vA * 1.1, 0., 1.);
  vec3 n1 = texture2D(uN, p * .060 + vec2(uT * .014, uT * .022)).xyz * 2. - 1.;
  vec3 n2 = texture2D(uN, p * .17 - vec2(uT * .031, uT * .018)).xyz * 2. - 1.;
  vec3 n3 = texture2D(uN, p.yx * .46 + vec2(uT * .04, -uT * .05)).xyz * 2. - 1.;
  float churn = uZone == 1 ? uChurn : 0.;
  vec2 det = n1.xy * .55 + n2.xy * .5 + n3.xy * .32 * (1. - far);
  det *= mix(.10, .62, rough) + churn * .35;
  // rain rings
  if (uRain > .01 && dist < 45.) {
    vec2 rp = p * 1.7; vec2 ri = floor(rp), rf = fract(rp) - .5;
    float hh = hash(ri); float life = fract(uT * 1.3 + hh * 7.);
    float rr = length(rf + (vec2(hash(ri + 3.), hash(ri + 9.)) - .5) * .4);
    float ring = sin((rr - life * .42) * 60.) * smoothstep(.07, .0, abs(rr - life * .42)) * (1. - life);
    det += normalize(rf + 1e-3) * ring * .35 * uRain * smoothstep(45., 12., dist);
  }
  vec3 N = normalize(vec3(-vS.y - det.x, 1., -vS.z - det.y));

  if (!gl_FrontFacing) { // seen from below
    float up = pow(max(dot(-V, vec3(0, 1, 0)), 0.), 2.);
    vec3 R = refract(-V, -N, 1.2);
    vec3 c = dot(R, R) > .1 ? sky(normalize(R)) * 1.3 + uDeep * 1.5 : uDeep * 1.8;
    c += vec3(.12, .34, .36) * pow(max(n2.x * n1.y + .35, 0.), 2.) * (1. + uDawn * 2.);
    c = mix(uFogC, c, exp(-dist * uFog) * (.45 + .55 * up));
    gl_FragColor = vec4(c, 1.); return;
  }

  float nv = max(dot(N, V), 0.);
  float fr = .025 + .975 * pow(1. - nv, 5.);
  fr = mix(fr, min(fr, .55), rough * .6);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + .02; R = normalize(R);
  vec3 refl = uMirrorOn < .99 ? sky(R) : vec3(0.);
  if (uMirrorOn > .01) {
    vec2 uv = vM.xy / vM.w + vec2(N.x, N.z) * vec2(.11, .16) / (1. + dist * .02);
    refl = mix(refl, min(texture2D(uMirror, clamp(uv, .002, .998)).rgb, vec3(4.)), uMirrorOn);
  }
  // body colour, lighter where the crest is thin
  vec3 body = uDeep * (1. + 2.2 * max(vS.x, 0.) * rough);
  body += vec3(.05, .13, .13) * max(vS.x - .15, 0.) * rough * (.4 + 2.2 * uDawn);
  vec3 c = mix(body, refl, fr);
  // glints
  vec3 H1 = normalize(uSun + V), H2 = normalize(uMoon + V);
  c += uDawn * vec3(4., 1.7, .5) * pow(max(dot(N, H1), 0.), 420.);
  c += (1. - uDawn) * (1. - uStorm * .6) * vec3(.55, .7, .95) * pow(max(dot(N, H2), 0.), 320.) * .8;
  c += uFlash * vec3(.12, .16, .24) * (.3 + fr);
  // foam: crests, the filling jets, around the hull
  float fn = fbm(p * 1.9 + n1.xy * .5 + uT * .12);
  float lace = smoothstep(.42, .62, fbm(p * 3.4 - uT * .1 + n2.xy));
  float foam = smoothstep(.30, .75, vS.x * smoothstep(.22, .8, vA) + fn * .55 - .22) * .55 * lace;
  float jet = exp(-max(vW.z + 14.5, 0.) * .16);
  foam += churn * smoothstep(.62 - jet * .5, .92 - jet * .4, fn) * lace * 1.1;
  vec2 bp = vec2(vW.x, vW.z - uBoatZ);
  float hull = length(bp * vec2(1. / 1.75, 1. / 4.1));
  foam += smoothstep(1.28, 1., hull) * smoothstep(.35, .6, fn) * (.25 + rough * .5 + uBoatV * .5);
  float wake = smoothstep(.9, .0, abs(abs(bp.x) - max(bp.y, 0.) * .26 - .8)) * step(0., bp.y) * exp(-bp.y * .07);
  foam += wake * uBoatV * smoothstep(.35, .6, fn) * .8;
  // gates leak
  if (uZone == 1) foam += smoothstep(1.3, 0., vW.z - zb) * smoothstep(.35, .6, fn) * (.35 + churn);
  if (uZone == 0) foam += smoothstep(1.2, 0., vW.z - za) * smoothstep(.4, .6, fn) * .3;
  vec3 foamC = mix(vec3(.20, .27, .33), vec3(1., .78, .66), uDawn) + uFlash * .4;
  c = mix(c, foamC, clamp(foam, 0., .9) * (1. - far * .7));
  vec3 fogDir = -V; fogDir.y = .02;
  c = mix(c, air(normalize(fogDir)), 1. - exp(-pow(dist * uFog, 1.6)));
  gl_FragColor = vec4(c, 1.);
}`;

export const gradeFrag = /* glsl */ `
uniform sampler2D tDiffuse; uniform float uT, uUnder, uSplash, uShaft, uFade, uAspect, uLens;
uniform vec2 uSunP; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 uv = vUv;
  uv += uUnder * vec2(sin(uv.y * 14. + uT * 1.4), cos(uv.x * 11. + uT * 1.1)) * .0022;
  uv += uSplash * vec2(sin(uv.y * 31. + uT * 9.), cos(uv.x * 23. - uT * 7.)) * .02;
  vec2 q = uv - .5;
  float ca = .0011 * dot(q, q) * 4. + uSplash * .006;
  vec3 c = vec3(texture2D(tDiffuse, uv + q * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - q * ca).b);
  if (uShaft > .01) {
    vec2 d = (uSunP - uv) / 22.; vec2 s = uv + d * h(uv + uT) ; float w = 1.; vec3 a = vec3(0.);
    for (int i = 0; i < 20; i++) { s += d; vec3 k = texture2D(tDiffuse, clamp(s, 0., 1.)).rgb; a += max(k - .72, 0.) * w; w *= .93; }
    c += a * vec3(1., .72, .46) * .085 * uShaft;
  }
  c = mix(c, c * vec3(.62, 1.02, 1.04) + vec3(0., .012, .018), uUnder * .6);
  c += uSplash * vec3(.35, .42, .44) * .5;
  float v = smoothstep(1.15, .25, length(q * vec2(mix(1., uAspect, .35), 1.)) * 1.25);
  c *= mix(.52, 1., v);
  c = mix(c, c * c * (3. - 2. * c), .22);
  c += (h(uv * 900. + fract(uT)) - .5) * .022;
  gl_FragColor = vec4(c * uFade, 1.);
}`;
