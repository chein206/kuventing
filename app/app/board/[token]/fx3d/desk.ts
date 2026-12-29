/**
 * 개봉 화면의 바닥(카운터) · 종이 말림 · 테마 입자 — 3D 보강 2단계(lib/fxSwitch.ts deskOn).
 *
 * 표가 허공이 아니라 그 가게 카운터 위에 놓인다. 실시간 그림자 계산은 태블릿에 가장 무거워서 쓰지 않고,
 * 표 · 넘어간 종이가 드리우는 그늘을 바닥 셰이더 안에서 네모 하나씩으로 셈한다(그리기 한 번 · 그림 한 장).
 */
import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, NormalBlending, PlaneGeometry, Points,
  RepeatWrapping, type Scene, ShaderMaterial, SRGBColorSpace, Texture, Vector2, Vector3, Vector4,
} from 'three';
import type { Art, Desk } from '@/lib/boardArt';
import { deskOf } from '@/lib/fxSwitch';
import { loadImg } from './core';

/* ------------------------------------------------------------ 바닥 */
/** 바닥 사진의 평균 색(선형) — 사진에서 무늬만 꺼내고 색은 테마가 정한다. 같은 참나무로 짙은 판 · 밝은 판을 다 만든다 */
const AVG: Record<string, [number, number, number]> = {
  '/photo/surface-oak.jpg': [.0383, .0284, .0204],
  '/photo/surface-carbon.jpg': [.0085, .0109, .0129],
  '/photo/surface-marble.jpg': [.8461, .8384, .8035],
};
const cache = new Map<string, Promise<Texture | null>>();
export const deskAvg = (src?: string) => (src && AVG[src]) || [.2, .2, .2];
export function deskTex(src: string) {
  let p = cache.get(src);
  if (!p) {
    p = loadImg(src).then((im) => {
      if (!im) { cache.delete(src); return null; }
      const t = new Texture(im);
      t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true;
      return t;
    });
    cache.set(src, p);
  }
  return p;
}
/** 상품을 고르는 동안 미리 받아 둔다 — 개봉 화면이 뜬 뒤에 바닥이 늦게 나타나지 않게 */
export function primeDesk(art: Art) { const d = deskOf(art); if (d) void deskTex(d.src); }

const DESK_VS = `
  varying vec2 vP;
  void main(){ vP = position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    // 늘 맨 뒤 — 색종이는 바닥보다 먼저 그려지므로, 깊이로 다투면 바닥이 색종이를 덮는다
    gl_Position.z = gl_Position.w * 0.9999; }`;
const DESK_FS = `
  uniform sampler2D map; uniform vec3 uTint; uniform vec3 uAvg; uniform float uCon; uniform float uRep; uniform float uGloss;
  uniform vec2 uHalf; uniform vec2 uEdge; uniform vec2 uLit; uniform vec3 uSh; uniform float uS; uniform float uLift; uniform float uOp;
  uniform vec4 uFlap; uniform float uFold; uniform float uLeak; uniform float uHush;
  varying vec2 vP;
  // 네모의 부드러운 그늘 — b 는 번지는 폭
  float box(vec2 p, vec2 h, float b){
    vec2 a = smoothstep(vec2(-b), vec2(b), p + h) * smoothstep(vec2(-b), vec2(b), h - p);
    return a.x * a.y;
  }
  void main(){
    float e = length(vP / uEdge);
    float al = uOp * (1.0 - smoothstep(0.58, 1.0, e));
    if(al < 0.004) discard;
    vec3 c = uTint * max(vec3(0.0), 1.0 + (texture2D(map, vP / uRep).rgb / uAvg - 1.0) * uCon);
    // 왼쪽 위에서 내려오는 등 하나 — 표 둘레가 가장 밝다
    vec2 q = (vP - vec2(-0.16, 0.22) * uHalf.x * 2.0) / (uHalf.x * vec2(2.1, 1.75));
    float pool = exp(-dot(q, q) * 1.15);
    c *= mix(uLit.x, uLit.y, pool) * (1.0 - 0.3 * uHush);
    vec2 g = (vP - vec2(-0.75, 1.0) * uHalf.x) / (uHalf.x * vec2(1.5, 0.75));
    c += uGloss * exp(-dot(g, g) * 1.6) * (0.6 + 0.4 * c / max(uTint, vec3(0.002)));
    // 그늘 · 새는 빛은 표 둘레에만 있다 — 나머지 넓은 바닥에서는 셈하지 않는다
    vec2 rim = abs(vP) - uHalf - vec2(190.0 * uS + uLift);
    if(max(rim.x, rim.y) < 0.0){
      // 그늘 셋 — 닿은 자리(좁고 짙게), 표가 뜬 만큼(넓고 옅게), 넘어간 종이
      float l = uLift;
      float touch = box(vP - vec2(1.0, -2.0) * uS, uHalf, 7.0 * uS) * exp(-l / (26.0 * uS));
      float drop = box(vP - vec2(7.0 * uS + l * 0.30, -11.0 * uS - l * 0.52), uHalf, 20.0 * uS + l * 0.55) * (0.62 / (1.0 + l / (260.0 * uS)));
      float fx = (uFlap.x + uFlap.y) * 0.5, fw = max(1.0, (uFlap.y - uFlap.x) * 0.5);
      float flap = box(vP - vec2(fx + uFlap.z * 0.20, -uFlap.z * 0.34), vec2(fw, uHalf.y), 16.0 * uS + uFlap.z * 0.42) * uFlap.w;
      float k = 1.0 - (1.0 - 0.5 * touch) * (1.0 - drop) * (1.0 - flap);
      c *= mix(vec3(1.0), uSh, k);
      // 찢기는 선에서 새는 빛 — 표 위아래 바깥 바닥에 옅게 떨어진다
      float ty = max(0.0, abs(vP.y) - uHalf.y);
      vec2 s = vec2((vP.x - uFold) / (62.0 * uS), ty / (46.0 * uS));
      c += vec3(1.0, 0.78, 0.46) * exp(-dot(s, s)) * uLeak * 0.10 * (0.35 + uTint);
    }
    // 8비트 계단 무늬를 흩뜨린다
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.004;
    gl_FragColor = vec4(max(c, vec3(0.0)), al);
    #include <colorspace_fragment>
  }`;

export class DeskPlane {
  u = {
    map: { value: null as Texture | null }, uTint: { value: new Color('#3A2A1E') }, uAvg: { value: new Vector3(.04, .03, .02) },
    uCon: { value: 1 }, uRep: { value: 420 }, uGloss: { value: 0 }, uHalf: { value: new Vector2(280, 149) },
    uEdge: { value: new Vector2(700, 600) }, uLit: { value: new Vector2(.5, 1.2) }, uSh: { value: new Color(.05, .04, .03) },
    uS: { value: 1 }, uLift: { value: 0 }, uOp: { value: 0 }, uFlap: { value: new Vector4(0, 1, 0, 0) },
    uFold: { value: 0 }, uLeak: { value: 0 }, uHush: { value: 0 },
  };
  mesh: Mesh;
  /** 바닥 그림이 왔다 — 그때부터 서서히 나타난다 */
  ready = false;
  private rep = .75; private my = 0;
  constructor(scene: Scene, private ph: Texture) {
    this.u.map.value = ph;
    this.mesh = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      uniforms: this.u, vertexShader: DESK_VS, fragmentShader: DESK_FS, transparent: true, depthWrite: false,
    }));
    this.mesh.renderOrder = -3; this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
  }
  set(d: Desk | null, dark: boolean, up: (t: Texture) => void) {
    const my = ++this.my, u = this.u;
    this.ready = false; u.uOp.value = 0; this.mesh.visible = false;
    if (!d) return;
    const a = AVG[d.src] ?? [.2, .2, .2];
    u.uAvg.value.set(a[0], a[1], a[2]);
    u.uTint.value.set(d.tint); u.uCon.value = d.con ?? 1; u.uGloss.value = d.gloss ?? 0;
    this.rep = d.rep ?? .75;
    // 밝은 판은 어둑하게 죽이지 않는다 — 등 밑과 가장자리의 차이를 조금만
    if (dark) { u.uLit.value.set(.42, 1.35); u.uSh.value.setRGB(.05, .045, .04); }
    else { u.uLit.value.set(.9, 1.03); u.uSh.value.setRGB(.2, .15, .13); }
    void deskTex(d.src).then((t) => {
      if (my !== this.my || !t) return;
      up(t); u.map.value = t; this.ready = true; this.mesh.visible = true;
    });
  }
  off() { this.my++; this.ready = false; this.mesh.visible = false; this.u.uOp.value = 0; this.u.map.value = this.ph; }
  size(TW: number, TH: number, W: number, H: number) {
    const u = this.u;
    u.uHalf.value.set(TW / 2, TH / 2); u.uS.value = TW / 560; u.uRep.value = TW * this.rep;
    // 좌우는 화면 끝까지, 위아래는 제목 · 버튼 쪽으로 사그라진다
    u.uEdge.value.set(Math.max(W * .95, TW), Math.max(H * .56, TH * 1.8));
    this.mesh.scale.set(u.uEdge.value.x * 2, u.uEdge.value.y * 2, 1);
  }
}

/* ------------------------------------------------------------ 종이 말림 */
/**
 * 접히는 선에서 e 만큼 떨어진 종이가 선 각도 — 선 바로 옆에서 가장 급하게 휘고, 갈수록 펴지다가,
 * 끝은 제 무게로 조금 더 넘어간다. 원통에 감고 나머지를 곧게 세우던 예전 식은 판자처럼 보였다
 */
export const CURL_GLSL = `
  uniform float uLen; uniform float uDroop; uniform vec2 uAx;
  float bend(float e){ return uPhi * (1.0 - exp(-e / uLen)) + uDroop * e * e / (uW * uW); }`;
export type Curl = { bulge: number; far: number; top: number };
/** 셰이더와 같은 식을 CPU 에서 한 번 — 넘어간 종이가 바닥에 드리우는 그늘 자리와 빛줄기 자리를 잡는다 */
export function curlShape(L: number, W: number, phi: number, len: number, droop: number, out: Curl) {
  const n = 28, h = L / n;
  let x = 0, z = 0; out.bulge = 0; out.far = 0; out.top = 0;
  for (let i = 0; i < n; i++) {
    const e = (i + .5) * h, a = phi * (1 - Math.exp(-e / len)) + droop * e * e / (W * W);
    x += Math.cos(a) * h; z += Math.sin(a) * h;
    if (x > out.bulge) out.bulge = x;
    if (x < out.far) out.far = x;
    if (z > out.top) out.top = z;
  }
  return out;
}

/* ------------------------------------------------------------ 테마 입자 */
/**
 * 찢기는 선에서 나오는 것 — 종이 판은 종이 가루(잔 조각 + 섬유), 화장품 판은 펄. 금속 판은 예전 불티(Sparks)를 쓴다.
 * 더하기 섞기(불티)는 흰 바닥에서 안 보여서, 여기는 보통 섞기로 제 색을 그린다. 등급 색은 쓰지 않는다
 */
export class Dust {
  private i = 0; private quiet = false; private fall = 0;
  private p: Float32Array; private v: Float32Array; private life: Float32Array; private max: Float32Array;
  private pa: BufferAttribute; private aa: BufferAttribute; private sa: BufferAttribute;
  private pts: Points;
  u = { uScale: { value: 1 }, uTime: { value: 0 }, uPearl: { value: 0 }, uC1: { value: new Color('#E9DAB8') }, uC2: { value: new Color('#B99B6B') } };
  constructor(scene: Scene, private N: number) {
    this.p = new Float32Array(N * 3); this.v = new Float32Array(N * 3);
    this.life = new Float32Array(N); this.max = new Float32Array(N).fill(1);
    const g = new BufferGeometry();
    this.pa = new BufferAttribute(new Float32Array(N * 3), 3).setUsage(DynamicDrawUsage);
    this.aa = new BufferAttribute(new Float32Array(N), 1).setUsage(DynamicDrawUsage);
    this.sa = new BufferAttribute(new Float32Array(N * 2), 2).setUsage(DynamicDrawUsage);
    g.setAttribute('position', this.pa); g.setAttribute('aLife', this.aa); g.setAttribute('aSeed', this.sa);
    this.pts = new Points(g, new ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: NormalBlending,
      vertexShader: `attribute float aLife; attribute vec2 aSeed; uniform float uScale; varying float vK; varying vec2 vS;
        void main(){ vK = aLife; vS = aSeed; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aLife <= 0.0 ? 0.0 : min(48.0, aSeed.x * uScale / -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime; uniform float uPearl; uniform vec3 uC1; uniform vec3 uC2; varying float vK; varying vec2 vS;
        void main(){
          vec2 q = gl_PointCoord * 2.0 - 1.0; q.y = -q.y;
          float r = length(q); vec3 c; float a;
          if(uPearl > 0.5){
            if(r > 1.0) discard;
            vec3 n = vec3(q, sqrt(max(0.0, 1.0 - r * r)));
            float f = 1.0 - n.z;
            c = mix(uC1, uC2, smoothstep(0.1, 0.9, 0.5 - 0.5 * n.y + 0.25 * sin(vS.y * 40.0)));
            c = mix(c, vec3(0.80, 0.90, 1.0), f * f * 0.45);
            float h = max(0.0, dot(n, normalize(vec3(-0.45, 0.6, 0.65))));
            c += pow(h, 26.0) * 1.1 + pow(h, 4.0) * 0.16;
            a = smoothstep(1.0, 0.82, r);
          } else {
            // 조각마다 돌면서 폭이 얇아졌다 넓어진다. 셋에 하나는 가는 섬유
            float t = uTime * (2.0 + 5.0 * vS.y) + vS.y * 60.0;
            float cs = cos(t * 0.6), sn = sin(t * 0.6);
            q = mat2(cs, sn, -sn, cs) * q;
            vec2 h = fract(vS.y * 7.0) < 0.34 ? vec2(0.92, 0.13) : vec2(0.62, 0.12 + 0.42 * abs(cos(t)));
            vec2 d = abs(q) - h; float m = max(d.x + 0.12 * sin(q.y * 7.0 + vS.y * 30.0), d.y);
            a = smoothstep(0.10, -0.04, m);
            c = mix(uC2, uC1, 0.35 + 0.65 * abs(cos(t + 0.7)));
          }
          a *= smoothstep(0.0, 0.35, vK);
          if(a < 0.01) discard;
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.pts.frustumCulled = false; this.pts.renderOrder = 3;
    scene.add(this.pts);
  }
  /** 펄은 천천히 떠오르고 종이는 팔랑이며 떨어진다 */
  set(pearl: boolean, c1: string, c2: string) {
    this.u.uPearl.value = pearl ? 1 : 0; this.u.uC1.value.set(c1); this.u.uC2.value.set(c2);
    this.fall = pearl ? -40 : 330;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s: number) {
    const i = this.i++ % this.N, j = i * 3, pearl = this.u.uPearl.value > .5;
    this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z;
    this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.life[i] = this.max[i] = life;
    // 펄은 잔 것이 대부분이고 가끔 굵은 알
    const k = Math.random();
    this.sa.setXY(i, (pearl ? 3.5 + 9 * k * k * k : 6 + 10 * k * k) * s, Math.random());
    this.sa.needsUpdate = true; this.quiet = false;
  }
  clear() { this.life.fill(0); this.quiet = false; this.update(0, 0, 1); }
  update(dt: number, t: number, s: number) {
    if (this.quiet) return;
    this.u.uTime.value = t;
    const P = this.pa.array as Float32Array, A = this.aa.array as Float32Array, drag = Math.exp(-2.6 * dt);
    let alive = 0;
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { A[i] = 0; continue; }
      alive++;
      const j = i * 3;
      this.life[i] -= dt;
      this.v[j] = this.v[j] * drag + Math.sin(t * 3.1 + i) * 60 * s * dt;
      this.v[j + 1] = this.v[j + 1] * drag - this.fall * s * dt;
      this.v[j + 2] *= drag;
      for (let k = 0; k < 3; k++) P[j + k] = this.p[j + k] += this.v[j + k] * dt;
      A[i] = Math.max(0, this.life[i] / this.max[i]);
    }
    this.pa.needsUpdate = this.aa.needsUpdate = true;
    if (!alive) this.quiet = true;
  }
}
