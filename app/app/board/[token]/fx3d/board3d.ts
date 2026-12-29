/**
 * 티켓 고르기 판 전체를 3D 로 — 3D 보강 4단계 「나」(lib/fxSwitch.ts boardOn).
 *
 * 판에 홈이 파여 있고 남은 표가 한 장씩 꽂혀 있다. 고른 표는 떠오르고, 나간 자리는 빈 홈에 등급이 남는다.
 *
 * 지키는 것
 *  1. **글자 층(DOM)은 그대로 있다.** 칸의 자리 · 누르기 · 한 줄 칸 수는 글자 층이 정하고, 3D 는 그 자리를 재서 맞춰 그린다.
 *     3D 가 안 되면 글자 층이 그대로 보인다(「가」 화면).
 *  2. **손대지 않으면 그리지 않는다.** 움직임이 끝나면 화면 갱신을 멈춘다(Runner.still) — 판은 오래 떠 있는 화면이라 발열이 문제다.
 *  3. **조명 · 그림자는 셰이더 안에서 셈한다.** 그리기는 판 전체에 일곱 번, 그림은 네 장(표 · 등급 · 바닥 무늬)이다.
 *  4. 깊이 버퍼를 쓰지 않는다 — 판 → 홈 → 그늘 → 표 → 뜬 표 순서로 덮어 그린다(16비트 깊이 기기에서 줄무늬가 생기지 않게).
 */
import {
  BufferAttribute, CanvasTexture, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapLinearFilter, Mesh, PerspectiveCamera, Scene, ShaderMaterial, SRGBColorSpace, type Texture, Vector2, Vector3, Vector4,
} from 'three';
import type { Art } from '@/lib/boardArt';
import { c01, FOV, getGl, type Gl, loadImg, type Runner, sstep } from './core';
import { deskAvg, deskTex } from './desk';
import { foilLetter, loadBake } from './baked';
import { metalOf, ticketCanvas, tileNumber } from './paint';

export type Cell = { pos: number; x: number; y: number; grade: string | null };
/** 화면에서 잰 자리(판을 덮는 .bd 왼쪽 위 기준 CSS px, x · y 는 가운데) */
export type BoardLayout = { tw: number; th: number; gap: number; plate: { x: number; y: number; w: number; h: number }; cells: Cell[] };
/** 고른 표의 지금 자리 — 개봉 화면이 이 자세 그대로 이어받는다 */
export type HeroPose = { x: number; y: number; w: number; rx: number; rz: number; h: number };

/* ------------------------------------------------------------ 셰이더 */
/** 칸마다 자리 · 기울기 · 그림 자리가 다르다. uSkew 는 보는 눈이 옆으로 움직인 만큼 — 판 면(z=0)은 그대로 두고 깊이만 어긋난다 */
const VS = `
  attribute vec3 iPos; attribute vec3 iRot; attribute vec4 iUv; attribute vec4 iFx;
  uniform vec2 uSkew;
  varying vec2 vUv; varying vec3 vN; varying vec3 vL; varying vec4 vFx; varying vec2 vW; varying vec2 vC; varying float vHas;
  vec3 turn(vec3 p){
    float c = cos(iRot.x), s = sin(iRot.x); p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
    c = cos(iRot.y); s = sin(iRot.y); p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
    c = cos(iRot.z); s = sin(iRot.z); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
  }
  void main(){
    vL = position; vFx = iFx; vHas = iUv.z;
    vUv = iUv.xy + uv * iUv.zw;
    vN = turn(normal);
    vec3 p = turn(position * iFx.x) + iPos;
    p.xy += p.z * uSkew;
    vW = p.xy; vC = iPos.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;
const LIGHT = 'const vec3 L = vec3(-0.36, 0.52, 0.775);';
/** 표 — 앞면은 그림 그대로(반듯하면 밝기 1), 기울면 빛을 받아 밝아지거나 어두워진다. 옆면은 종이 켜 */
const TICKET_FS = `
  uniform sampler2D map; uniform vec3 uEdge; uniform float uT; uniform float uGloss; uniform float uSweep; uniform vec2 uHalf; uniform float uRim;
  varying vec2 vUv; varying vec3 vN; varying vec3 vL; varying vec4 vFx; varying vec2 vW; varying float vHas;
  ${LIGHT}
  void main(){
    float d = dot(normalize(vN), L);
    vec4 c;
    if(vL.z > -0.01 && vN.z > 0.3){
      c = texture2D(map, vUv);
      if(c.a < 0.02) discard;
      c.rgb /= max(c.a, 0.001);
      c.rgb *= 1.0 + 1.5 * (d - L.z);
      // 위쪽 모서리에 걸린 빛 — 어두운 표도 판에서 떨어져 보인다
      c.rgb += uRim * smoothstep(1.6, 0.4, uHalf.y - vL.y) * smoothstep(0.0, 8.0, uHalf.x - abs(vL.x));
      float b = (vW.x * 0.8 - vW.y * 0.6 - uSweep) / 90.0;
      c.rgb += (0.25 + 0.75 * c.rgb) * exp(-b * b) * uGloss;
    } else {
      c = vec4(uEdge * (0.62 + 0.5 * d) * (0.72 + 0.28 * (1.0 + vL.z / uT)), 1.0);
    }
    gl_FragColor = vec4(c.rgb, c.a * vFx.y);
    #include <colorspace_fragment>
  }`;
/** 빈 홈 — 벽은 등을 등지면 어둡고, 바닥에는 왼쪽 위 벽의 그늘이 떨어진다. 나간 자리는 등급 금박과 검인 */
const PIT_FS = `
  uniform sampler2D map; uniform vec3 uFloor; uniform vec3 uWall; uniform vec2 uHalf; uniform float uD; uniform float uDark; uniform float uRad;
  varying vec2 vUv; varying vec3 vN; varying vec3 vL; varying vec4 vFx; varying vec2 vW; varying vec2 vC; varying float vHas;
  ${LIGHT}
  void main(){
    // 비스듬히 보면 바닥이 아래쪽 턱 밑으로 들어간다 — 구멍 밖은 그리지 않는다
    vec2 q = abs(vW - vC) - uHalf + uRad;
    float hole = 1.0 - smoothstep(-0.6, 0.6, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad);
    if(hole < 0.004) discard;
    vec3 c;
    if(vN.z > 0.5){
      vec2 e = uHalf - abs(vL.xy);
      float ao = (1.0 - 0.42 * exp(-e.x / (uD * 0.55))) * (1.0 - 0.42 * exp(-e.y / (uD * 0.55)));
      // 벽이 드리우는 그늘 — 위쪽이 길고 왼쪽은 짧다
      float sh = max(1.0 - smoothstep(uD * 0.35, uD * 1.15, uHalf.y - vL.y), 1.0 - smoothstep(uD * 0.2, uD * 0.85, uHalf.x + vL.x));
      c = uFloor;
      if(vHas > 0.0){ vec4 g = texture2D(map, vUv); c = c * (1.0 - g.a) + g.rgb; }
      c *= ao * (1.0 - uDark * sh);
      // 표가 꽂힌 홈은 틈만 보인다
      c *= 1.0 - uDark * vFx.y;
    } else {
      float t = 1.0 + vL.z / uD;
      // 밝은 판에서는 벽 그늘도 옅다
      c = uWall * max(0.62 - uDark * 0.84, 0.42 + 0.72 * dot(vN, L)) * (0.45 + 0.55 * t);
      c += uWall * smoothstep(0.86, 1.0, t) * 0.45;
    }
    gl_FragColor = vec4(c, hole);
    #include <colorspace_fragment>
  }`;
/** 판 — 개봉 화면 바닥(desk.ts)과 같은 재료 · 같은 등 하나 */
const PLATE_FS = `
  uniform sampler2D map; uniform vec3 uTint; uniform vec3 uAvg; uniform float uCon; uniform float uRep; uniform float uGloss;
  uniform vec2 uHalf; uniform vec2 uLit; uniform float uRad;
  varying vec3 vL;
  void main(){
    vec2 q = abs(vL.xy) - uHalf + uRad;
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
    float al = 1.0 - smoothstep(-0.6, 0.6, sd);
    if(al < 0.004) discard;
    vec3 c = uTint * max(vec3(0.0), 1.0 + (texture2D(map, vL.xy / uRep).rgb / uAvg - 1.0) * uCon);
    vec2 g = (vL.xy - vec2(-0.3, 0.45) * uHalf) / (uHalf * vec2(1.5, 1.35));
    float pool = exp(-dot(g, g) * 1.1);
    c *= mix(uLit.x, uLit.y, pool);
    c += uGloss * pool * (0.6 + 0.4 * c / max(uTint, vec3(0.002)));
    // 둘레 턱 — 위 · 왼쪽은 빛을 받고 아래 · 오른쪽은 어둡다
    float rim = smoothstep(-5.0, -1.0, sd);
    float up = dot(normalize(vL.xy / uHalf + 1e-4), vec2(-0.5, 0.86));
    c *= 1.0 + rim * (up > 0.0 ? 0.5 * up : 0.55 * up);
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.004;
    gl_FragColor = vec4(max(c, vec3(0.0)), al);
    #include <colorspace_fragment>
  }`;
/** 표가 드리우는 그늘 — 뜬 높이(vFx.z)만큼 아래로 비켜나고 번진다 */
const SHADE_VS = `
  attribute vec3 iPos; attribute vec3 iRot; attribute vec4 iUv; attribute vec4 iFx;
  uniform vec2 uHalf; varying vec2 vP; varying float vB; varying float vK; varying vec2 vH;
  void main(){
    float z = max(0.0, iPos.z);
    vB = 4.5 + z * 0.3; vK = iFx.y / (1.0 + z / 150.0); vH = uHalf * iFx.x * 0.985;
    vP = position.xy * 2.0 * (vH + vB);
    float c = cos(iRot.z), s = sin(iRot.z);
    vec2 r = vec2(c * vP.x - s * vP.y, s * vP.x + c * vP.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(iPos.xy + r + vec2(1.0 + z * 0.16, -2.5 - z * 0.42), 0.0, 1.0);
  }`;
const SHADE_FS = `
  uniform float uK; uniform vec3 uCol; varying vec2 vP; varying float vB; varying float vK; varying vec2 vH;
  void main(){
    vec2 a = smoothstep(vec2(-vB), vec2(vB), vP + vH) * smoothstep(vec2(-vB), vec2(vB), vH - vP);
    gl_FragColor = vec4(uCol, a.x * a.y * uK * vK);
    #include <colorspace_fragment>
  }`;
/** 고른 표 둘레의 강조 테 — 표와 같이 기울고 같이 뜬다 */
const RING_FS = `
  uniform vec3 uCol; uniform vec2 uHalf; uniform float uRad; varying vec3 vL; varying vec4 vFx;
  void main(){
    vec2 q = abs(vL.xy) - uHalf + uRad;
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
    float a = (1.0 - smoothstep(2.4, 3.4, sd)) + 0.42 * exp(-max(sd - 3.0, 0.0) / 6.0);
    gl_FragColor = vec4(uCol, min(1.0, a) * vFx.w);
    #include <colorspace_fragment>
  }`;

/* ------------------------------------------------------------ 모양 */
/** 둥근 네모(또는 옆구리가 파인 표)의 둘레 — 반시계 방향 */
function outline(w: number, h: number, r: number, notch: boolean) {
  const P: Vector2[] = [];
  const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number) => {
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; P.push(new Vector2(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry)); }
  };
  const X = w / 2, Y = h / 2, q = Math.PI / 2;
  const rx = notch ? w * 18 / 400 : r, ry = notch ? h * 18 / 200 : r, nx = w * 15 / 400, ny = h * 15 / 200;
  if (notch) arc(X, 0, nx, ny, -q, -3 * q, 8);
  arc(X - rx, Y - ry, rx, ry, 0, q, 5); arc(-X + rx, Y - ry, rx, ry, q, 2 * q, 5);
  if (notch) arc(-X, 0, nx, ny, q, -q, 8);
  arc(-X + rx, -Y + ry, rx, ry, 2 * q, 3 * q, 5); arc(X - rx, -Y + ry, rx, ry, 3 * q, 4 * q, 5);
  return P;
}
/** 둘레를 두께로 세운 옆면 + 앞면(또는 홈 바닥). inward 면 안을 보는 홈 */
function slab(P: Vector2[], w: number, h: number, depth: number, inward: boolean) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(x / w + .5, y / h + .5);
  };
  const N = P.length, s = inward ? -1 : 1, cap = inward ? -depth : 0;
  for (let i = 0; i < N; i++) {
    const a = P[i], b = P[(i + 1) % N], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
    if (l < 1e-4) continue;
    const nx = dy / l * s, ny = -dx / l * s;
    const q: [Vector2, number][] = inward
      ? [[a, 0], [b, 0], [b, -depth], [a, 0], [b, -depth], [a, -depth]]
      : [[a, 0], [b, -depth], [b, 0], [a, 0], [a, -depth], [b, -depth]];
    for (const [p, z] of q) put(p.x, p.y, z, nx, ny, 0);
  }
  for (let i = 0; i < N; i++) {
    const a = P[i], b = P[(i + 1) % N];
    put(0, 0, cap, 0, 0, 1); put(a.x, a.y, cap, 0, 0, 1); put(b.x, b.y, cap, 0, 0, 1);
  }
  return { pos, nor, uv };
}
const quad = (w: number, h: number) => slab([new Vector2(-w / 2, -h / 2), new Vector2(w / 2, -h / 2), new Vector2(w / 2, h / 2), new Vector2(-w / 2, h / 2)], w, h, 0, false);

/** 같은 모양을 칸마다 한 번씩 — 자리(iPos) · 기울기(iRot) · 그림 자리(iUv) · 크기/짙기/·/테(iFx) */
class Many {
  geo = new InstancedBufferGeometry();
  n = 0;
  private a: InstancedBufferAttribute[] = [];
  constructor(private cap: number) {
    for (const [k, s] of [['iPos', 3], ['iRot', 3], ['iUv', 4], ['iFx', 4]] as const) {
      const at = new InstancedBufferAttribute(new Float32Array(cap * s), s).setUsage(DynamicDrawUsage);
      this.geo.setAttribute(k, at); this.a.push(at);
    }
    this.geo.instanceCount = 0;
  }
  shape(g: ReturnType<typeof slab>) {
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array(g.pos), 3));
    this.geo.setAttribute('normal', new BufferAttribute(new Float32Array(g.nor), 3));
    this.geo.setAttribute('uv', new BufferAttribute(new Float32Array(g.uv), 2));
  }
  clear() { this.n = 0; }
  add(x: number, y: number, z: number, rx: number, ry: number, rz: number, uv: Vector4 | null, scale: number, k: number, ring = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.a[0].setXYZ(i, x, y, z); this.a[1].setXYZ(i, rx, ry, rz);
    if (uv) this.a[2].setXYZW(i, uv.x, uv.y, uv.z, uv.w); else this.a[2].setXYZW(i, 0, 0, 0, 0);
    this.a[3].setXYZW(i, scale, k, z, ring);
  }
  flush() { this.geo.instanceCount = this.n; for (const a of this.a) a.needsUpdate = true; }
  dispose() { this.geo.dispose(); }
}

/* ------------------------------------------------------------ 재료 */
type Kit = { art: Art; key: string; base: HTMLCanvasElement; stamp: HTMLImageElement | null; desk: Texture | null };

type Tile = Cell & { z: number; v: number; k: number; kv: number; uv: Vector4 };
/** 고른 표 — 떠오르는 높이(표 높이 대비) · 커지는 정도 · 기울기 */
const UP = .3, GROW = .07, RX = -.17, RZ = -.034;
/** 판을 살짝 아래에서 본다 — 높이 1 마다 위로 이만큼. 표의 아래 옆면과 홈의 위쪽 벽이 보인다. 판 면(z=0)은 글자 층과 그대로 맞는다 */
const TILT = .46;
const IN = { from: 84, each: .3, spread: .3 };

class BoardScene implements Runner {
  scene = new Scene();
  cam = new PerspectiveCamera(FOV, 1, 50, 20000);
  private skew = { value: new Vector2(0, TILT) };
  private sweep = { value: -9999 };
  private half = { value: new Vector2(60, 32) };
  private tickets: Many; private hero: Many; private pits: Many; private shade: Many; private shade2: Many; private ring: Many; private plate: Many;
  private tu = { map: { value: null as Texture | null }, uEdge: { value: new Color() }, uT: { value: 4 }, uGloss: { value: .1 }, uSweep: this.sweep, uHalf: this.half, uRim: { value: .1 }, uSkew: this.skew };
  private pu = { map: { value: null as Texture | null }, uFloor: { value: new Color() }, uWall: { value: new Color() }, uHalf: { value: new Vector2() },
    uD: { value: 12 }, uDark: { value: .5 }, uRad: { value: 6 }, uSkew: this.skew };
  private bu = { map: { value: null as Texture | null }, uTint: { value: new Color() }, uAvg: { value: new Vector3() }, uCon: { value: 1 }, uRep: { value: 300 },
    uGloss: { value: 0 }, uHalf: { value: new Vector2() }, uLit: { value: new Vector2() }, uRad: { value: 12 }, uSkew: this.skew };
  private su = { uHalf: this.half, uK: { value: .5 }, uCol: { value: new Color(0, 0, 0) } };
  private ru = { uCol: { value: new Color() }, uHalf: this.half, uRad: { value: 4 }, uSkew: this.skew };
  private kit: Kit | null = null;
  private lay: BoardLayout | null = null;
  private tiles: Tile[] = [];
  private faceKey = ''; private gradeKey = '';
  /** 그려 둔 번호 그림의 짜임새 — 칸 폭이 이만큼(3%) 안에서 다르면 그대로 쓴다 */
  private face = { tw: 0, w: 1, h: 1, cols: 1, W: 1, H: 1 };
  private faceTex: Texture | null = null; private gradeTex: Texture | null = null;
  private grades = new Map<string, Vector4>();
  private sel: number | null = null; private hole: number | null = null;
  private dark = true;
  /** 표 자체가 어두운 판(아르벤) — 나간 등급을 더 낮춰야 남은 표가 먼저 보인다 */
  private dim = false;
  private age = 0; private entry = false; private busy = true;
  private sway = 0; private swayV = 0; private swayDir = new Vector2();
  private host: HTMLElement | null = null;
  private shots: HTMLCanvasElement[] = [];
  private warming: Promise<unknown> | null = null;
  private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private onLost: (() => void) | null = null;

  constructor(private gl: Gl) {
    const N = 200;
    const mk = (n: number, order: number, uniforms: Record<string, { value: unknown }>, fs: string, vs = VS) => {
      const m = new Many(n);
      m.shape(quad(1, 1));
      const mesh = new Mesh(m.geo, new ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, transparent: true, depthTest: false, depthWrite: false }));
      mesh.renderOrder = order; mesh.frustumCulled = false;
      this.scene.add(mesh);
      return m;
    };
    this.plate = mk(1, 0, this.bu, PLATE_FS);
    this.pits = mk(N, 1, this.pu, PIT_FS);
    this.shade = mk(N, 2, this.su, SHADE_FS, SHADE_VS);
    this.tickets = mk(N, 3, this.tu, TICKET_FS);
    this.shade2 = mk(8, 4, this.su, SHADE_FS, SHADE_VS);
    this.ring = mk(8, 5, this.ru, RING_FS);
    this.hero = mk(8, 6, this.tu, TICKET_FS);
    const dot = document.createElement('canvas'); dot.width = dot.height = 1;
    const ph = new CanvasTexture(dot);
    this.tu.map.value = this.pu.map.value = this.bu.map.value = ph;
  }

  /** 고르는 동안(상품 목록) 미리 — 표 바탕 · 검인 · 판 무늬를 받고 셰이더를 굽는다. 다 되면 true */
  async warm(art: Art, grades: string[]) {
    const key = art.photo?.src ?? art.pap + art.ink;
    if (this.kit?.key !== key) {
      const im = async (s?: string | null) => (s ? loadImg(s) : null);
      const [photo, band, ros, stamp, desk] = await Promise.all([
        im(art.photo?.src), im(art.band ? art.bandSrc : null), im(art.ros ? art.rosSrc : null),
        im(art.photo ? art.photo.stampSrc : art.stamp && art.east ? '/art/inkan.svg' : null),
        art.desk ? deskTex(art.desk.src) : null,
      ]);
      // 번호 없는 표 한 장 — 칸마다 번호만 얹는다
      const base = ticketCanvas(art, { no: 0, title: '', store: '', font: '' }, { photo, band, ros }, 138, true);
      this.kit = { art, key, base, stamp, desk };
      this.faceKey = this.gradeKey = '';
      if (desk) this.gl.r.initTexture(desk);
    }
    await loadBake(grades);
    if (!this.warming) {
      // 셰이더는 그릴 것이 하나라도 있어야 준비된다
      for (const m of [this.plate, this.pits, this.shade, this.tickets, this.shade2, this.ring, this.hero]) { m.clear(); m.add(0, 0, 0, 0, 0, 0, null, 1, 1); m.flush(); }
      this.warming = this.gl.compile(this.scene, this.cam);
    }
    await this.warming;
    return this.gl.ok;
  }

  /** 번호 · 등급 그림을 미리 — 상품 목록을 보는 동안. tw 는 어림한 칸 폭(다르면 띄울 때 다시 그린다) */
  prime(cells: { pos: number; grade: string | null }[], tw: number, dark: boolean) {
    if (!this.kit || this.live || !cells.length || cells.length > 200) return;
    this.tone(dark);
    const th = tw / (this.kit.art.photo?.ratio ?? 2);
    this.paintFaces(cells, tw, th); this.paintGrades(cells, tw, th);
  }
  private tone(dark: boolean) {
    const pap = new Color(this.kit!.art.photo?.back ?? this.kit!.art.pap), dim = pap.r * .3 + pap.g * .6 + pap.b * .1 < .02;
    if (dark !== this.dark || dim !== this.dim) { this.dark = dark; this.dim = dim; this.gradeKey = ''; }
  }

  /** 판을 띄운다. enter 면 표가 차례로 내려앉는다 */
  show(host: HTMLElement, dark: boolean, lay: BoardLayout, sel: number | null, accent: string, enter: boolean, lost: () => void) {
    if (!this.gl.ok || !this.kit) return false;
    this.host = host; this.onLost = lost;
    this.tone(dark);
    this.dropShots();
    const a = this.kit.art, d = a.desk;
    const back = a.photo?.back ?? a.pap;
    this.tu.uEdge.value.set(back); this.tu.uGloss.value = dark ? .1 : .14;
    // 표가 어두우면 옆면도 묻힌다 — 조금 밝힌다
    const e = this.tu.uEdge.value, lum = e.r * .3 + e.g * .6 + e.b * .1;
    if (lum < .06) e.lerp(new Color(a.ink), .16);
    this.tu.uRim.value = lum < .06 ? .22 : .08;
    this.pu.uFloor.value.set(back).multiplyScalar(dark ? .1 : .6);
    if (!dark) this.pu.uFloor.value.lerp(new Color('#8A6A66'), .22);
    this.pu.uDark.value = dark ? .62 : .34;
    this.su.uK.value = dark ? .62 : .34; this.su.uCol.value.set(dark ? '#050302' : '#4A2A2C');
    this.ru.uCol.value.set(accent || '#E0C077');
    const tint = new Color(d?.tint ?? '#33261C'), avg = deskAvg(d?.src);
    this.bu.uTint.value.copy(tint); this.bu.uAvg.value.set(avg[0], avg[1], avg[2]);
    this.bu.uCon.value = this.kit.desk ? d?.con ?? 1 : 0; this.bu.uGloss.value = (d?.gloss ?? 0) * .6;
    if (this.kit.desk) this.bu.map.value = this.kit.desk;
    if (dark) this.bu.uLit.value.set(.5, 1.2); else this.bu.uLit.value.set(.9, 1.02);
    this.pu.uWall.value.copy(tint).multiplyScalar(dark ? 1.15 : .92);

    this.sel = sel; this.hole = null; this.sway = this.swayV = 0; this.skew.value.set(0, TILT);
    this.entry = enter && !this.calm; this.age = 0; this.sweep.value = -9999;
    // 번호가 글자만큼 또렷하게 — 가끔만 그리므로 기기 해상도(2배까지)로 그린다
    const pr = Math.min(window.devicePixelRatio || 1, this.gl.lite ? 1.5 : 2);
    this.gl.attach(host, 0, pr);
    this.layout(lay);
    for (const t of this.tiles) { const on = t.pos === sel ? 1 : 0; t.k = on; t.kv = 0; }
    this.gl.run(this);
    // 첫 그림은 지금 바로 — 글자 층을 감추는 순간 빈 판이 보이지 않게
    this.update(0); this.gl.r.render(this.scene, this.cam);
    return true;
  }
  get live() { return this.gl.current === this; }

  /** 칸의 자리가 바뀌었다(처음 · 기기를 돌렸다) */
  layout(l: BoardLayout) {
    const { tw, th } = l, a = this.kit!.art;
    const old = new Map(this.tiles.map((t) => [t.pos, t]));
    const fresh = !this.lay || this.lay.tw !== tw || this.lay.th !== th || this.lay.gap !== l.gap;
    this.lay = l;
    const T = Math.max(3, Math.min(9, th * .09)), D = Math.max(8, Math.min(24, th * .22)), g = Math.min(4, Math.max(1.5, l.gap * .27));
    if (fresh) {
      const r = a.photo ? Math.max(5, tw * .03) : Math.max(2, a.radius);
      const P = outline(tw - .6, th - .6, r, !!a.notch && !a.photo);
      const s = slab(P, tw, th, T, false);
      this.tickets.shape(s); this.hero.shape(s);
      const pw = tw + g * 2, ph = th + g * 2;
      const pr = (a.notch && !a.photo ? 8 : r) + g;
      this.pu.uRad.value = pr;
      // 구멍보다 조금 크게 — 가장자리는 셰이더가 부드럽게 자른다
      this.pits.shape(slab(outline(pw + 1.2, ph + 1.2, pr, false), pw, ph, D, true));
      this.shade.shape(quad(1, 1)); this.shade2.shape(quad(1, 1));
      this.ring.shape(quad(tw + 60, th + 60));
      this.half.value.set(tw / 2, th / 2); this.pu.uHalf.value.set(pw / 2, ph / 2); this.pu.uD.value = D; this.tu.uT.value = T;
      this.ru.uRad.value = r;
    }
    const W = this.gl.W, H = this.gl.H, p = l.plate;
    this.plate.shape(quad(p.w + 4, p.h + 4));
    this.plate.clear(); this.plate.add(p.x + p.w / 2 - W / 2, H / 2 - p.y - p.h / 2, 0, 0, 0, 0, null, 1, 1); this.plate.flush();
    this.bu.uHalf.value.set(p.w / 2, p.h / 2);
    this.bu.uRep.value = Math.max(260, Math.min(620, Math.min(p.w, p.h) * .62)) * (a.desk?.rep ? Math.min(1.2, a.desk.rep * 1.4) : 1);
    this.tiles = l.cells.map((c) => {
      const o = old.get(c.pos);
      return { ...c, x: c.x - W / 2, y: H / 2 - c.y, z: o?.z ?? 0, v: 0, k: o?.k ?? 0, kv: 0, uv: o?.uv ?? new Vector4() };
    });
    this.paintFaces(l.cells, tw, th); this.paintGrades(l.cells, tw, th);
    const f = this.face, pad = 4;
    this.tiles.forEach((t, i) => t.uv.set(((i % f.cols) * (f.w + pad) + pad / 2) / f.W, 1 - (Math.floor(i / f.cols) * (f.h + pad) + pad / 2 + f.h) / f.H, f.w / f.W, f.h / f.H));
    this.wake();
  }

  /** 남은 표의 번호 그림 — 한 장에 다 모은다(표마다 그림을 따로 올리지 않는다) */
  private paintFaces(cells: { pos: number }[], tw: number, th: number) {
    const { art, base, key } = this.kit!, n = cells.length;
    const k = `${key}|${(tw / th).toFixed(2)}|${n}|${cells[0]?.pos}`;
    if (k === this.faceKey && Math.abs(tw / this.face.tw - 1) < .03) return;
    this.faceKey = k;
    const cols = Math.min(n, 7), rows = Math.ceil(n / cols), pad = 4;
    // 화면 픽셀보다 촘촘히 그려 줄여 쓴다(두 배면 네 점 평균이라 가장 또렷하다). 한 변 4096 을 넘지 않게
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(Math.min(tw * pr * (pr > 1.4 ? 1.5 : 2), 4000 / cols - pad, 640)), h = Math.round(w * th / tw);
    const W = cols * (w + pad), H = rows * (h + pad);
    this.face = { tw, w, h, cols, W, H };
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    const one = document.createElement('canvas'); one.width = w; one.height = h;
    const og = one.getContext('2d')!; og.imageSmoothingQuality = 'high'; og.drawImage(base, 0, 0, w, h);
    cells.forEach((t, i) => {
      const x = (i % cols) * (w + pad) + pad / 2, y = Math.floor(i / cols) * (h + pad) + pad / 2;
      g.drawImage(one, x, y);
      g.save(); g.translate(x, y); tileNumber(g, art, t.pos, w, h, tw); g.restore();
    });
    this.faceTex?.dispose();
    this.faceTex = this.tu.map.value = this.up(c, false);
  }

  /** 나간 홈에 남는 것 — 등급 금박 글자와 검인. 등급마다 한 칸 */
  private paintGrades(cells: { grade: string | null }[], tw: number, th: number) {
    const { art, stamp } = this.kit!;
    const all = [...new Set(cells.map((t) => t.grade).filter((g): g is string => !!g))].sort();
    const k = `${this.kit!.key}|${(tw / th).toFixed(2)}|${all.join('')}`;
    if (k === this.gradeKey || !all.length) return;
    this.gradeKey = k;
    const w = 320, h = Math.round(w * th / tw), pad = 4, cols = 4, W = cols * (w + pad), H = Math.ceil(all.length / cols) * (h + pad);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high';
    this.grades.clear();
    all.forEach((gr, i) => {
      const x = (i % cols) * (w + pad) + pad / 2, y = Math.floor(i / cols) * (h + pad) + pad / 2;
      this.grades.set(gr, new Vector4(x / W, 1 - (y + h) / H, w / W, h / H));
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y);
      const half = art.photo ? (art.photo.perf >= 1 ? 1 : art.photo.perf) : .74, s = h * .86;
      // 남은 표가 먼저 눈에 들어오게 — 나간 등급은 한 걸음 물러난다
      g.globalAlpha = this.dark ? (metalOf(gr) === 'gold' ? .8 : this.dim ? .42 : .56) : .92;
      g.drawImage(foilLetter(gr, metalOf(gr)), w * half / 2 - s / 2, h * .5 - s / 2, s, s);
      if (stamp) {
        const at = art.photo?.stampAt ?? { x: .855, y: .5, d: art.photo ? .2 : .17 }, d = w * at.d * (art.photo ? 1.5 : 1.35);
        g.globalAlpha = .85; g.translate(w * at.x, h * at.y); g.rotate(-.07); g.drawImage(stamp, -d / 2, -d / 2, d, d);
      } else if (art.stamp) {
        // 서양 활판의 둥근 검인 — Ticket.tsx 와 같은 모양
        const u = w / 400;
        g.globalAlpha = .9; g.translate(344 * u, h / 2); g.rotate(-.14); g.strokeStyle = g.fillStyle = '#C8432F';
        g.lineWidth = 4 * u; g.beginPath(); g.arc(0, 0, 27 * u, 0, 7); g.stroke();
        g.lineWidth = 1.5 * u; g.beginPath(); g.arc(0, 0, 21 * u, 0, 7); g.stroke();
        g.font = `800 ${24 * u}px Pretendard,"Apple SD Gothic Neo",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('검', 0, u);
      }
      g.restore();
    });
    this.gradeTex?.dispose();
    this.gradeTex = this.pu.map.value = this.up(c);
  }
  private up(c: HTMLCanvasElement, mip = true) {
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace; t.premultiplyAlpha = true;
    t.minFilter = mip ? LinearMipmapLinearFilter : LinearFilter; t.generateMipmaps = mip; t.magFilter = LinearFilter; t.anisotropy = 4;
    this.gl.r.initTexture(t);
    return t;
  }

  /** 다른 손님이 뽑아 간 칸 — 6초 새로고침마다. 달라진 것이 없으면 그리지 않는다 */
  setGrades(m: Map<number, string | null>) {
    let ch = false;
    for (const t of this.tiles) { const g = m.get(t.pos) ?? null; if (g !== t.grade) { t.grade = g; ch = true; } }
    if (!ch) return;
    this.paintGrades(this.tiles, this.lay!.tw, this.lay!.th); this.wake();
  }
  /** 칸을 골랐다(null 이면 내려놓는다) — 표가 떠오르고, 보는 눈이 그쪽으로 살짝 쏠렸다 돌아온다 */
  select(no: number | null) {
    if (no === this.sel) return;
    this.sel = no;
    const t = this.tiles.find((x) => x.pos === no);
    if (t && !this.calm) { this.swayDir.set(-t.x / this.gl.W, -t.y / this.gl.H); this.swayV = 5; }
    this.wake();
  }

  /**
   * 「열기」 — 지금 그림을 사진으로 남기고 캔버스를 개봉 화면에 넘긴다.
   * 사진은 두 장: 표가 있는 판(개봉 화면이 뜰 때까지) · 표가 빠진 판(뜬 다음, lifted)
   */
  handoff(no: number): HeroPose | null {
    const t = this.tiles.find((x) => x.pos === no);
    if (!this.live || !t || !this.host || !this.gl.ok) return null;
    // 고르자마자 누르면 표가 아직 떠오르는 중이다 — 그 자세 그대로 넘긴다
    const k = t.k, z = this.zOf(t) + this.tu.uT.value, D = this.gl.D, q = D / (D - z);
    const y = t.y + z * TILT;
    this.sway = this.swayV = 0; this.entry = false; this.sweep.value = -9999; this.skew.value.set(0, TILT);
    this.dropShots();
    this.shoot();
    this.hole = no; this.shoot();
    this.shots[1].style.visibility = 'hidden';
    this.gl.halt(this);
    this.gl.r.clear();
    return { x: this.gl.W / 2 + t.x * q, y: this.gl.H / 2 - y * q, w: this.lay!.tw * (1 + GROW * k) * q, rx: RX * k, rz: RZ * k, h: z };
  }
  private shoot() {
    this.write(); this.gl.r.render(this.scene, this.cam);
    const s = this.gl.canvas, c = document.createElement('canvas');
    c.width = s.width; c.height = s.height; c.className = 'b3snap'; c.setAttribute('aria-hidden', 'true');
    c.getContext('2d')!.drawImage(s, 0, 0);
    this.host!.prepend(c);
    this.shots.push(c);
  }
  /** 개봉 화면의 표가 떴다 — 표가 빠진 사진으로 바꾼다 */
  lifted() {
    if (this.shots.length < 2) return;
    this.shots[1].style.visibility = ''; this.shots[0].remove();
  }
  dropShots() { this.shots.forEach((c) => { c.remove(); c.width = 0; }); this.shots = []; }
  /** 고르기 화면을 떠난다 */
  hide() { this.gl.release(this); }

  /* ---------- 그리기 ---------- */
  wake() { this.busy = true; this.gl.wake(this); }
  still() { return !this.busy; }
  resize() {
    this.gl.fitCam(this.cam);
    this.cam.position.set(0, 0, this.gl.D); this.cam.lookAt(0, 0, 0);
    this.wake();
  }
  lost() { this.dropShots(); this.onLost?.(); }

  private zOf(t: Tile) { return t.k * this.lay!.th * UP + t.z; }

  update(dt: number) {
    let busy = false;
    this.age += dt;
    // 처음 뜰 때 — 왼쪽 위부터 차례로 내려앉고, 끝나면 빛이 한 번 훑는다
    if (this.entry) {
      const W = this.gl.W, H = this.gl.H;
      for (const t of this.tiles) t.v = (t.x / W + .5 + (.5 - t.y / H)) * .5 * IN.spread;
      const end = IN.each + IN.spread + .05, s = (this.age - end) / .7;
      this.sweep.value = (s * 2 - 1) * (W * .4 + H * .3) * 1.35;
      if (s >= 1) { this.entry = false; this.sweep.value = -9999; }
      busy = true;
    }
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (const t of this.tiles) {
      const to = t.pos === this.sel ? 1 : 0;
      if (this.calm) { t.k = to; t.kv = 0; continue; }
      if (t.k === to && t.kv === 0) continue;
      for (let i = 0; i < n; i++) { t.kv += ((to - t.k) * 420 - t.kv * 27) * h; t.k += t.kv * h; }
      // 내려앉을 때 홈 바닥을 뚫지 않는다
      if (t.k < 0) { t.k = 0; t.kv = to ? t.kv : 0; }
      if (Math.abs(to - t.k) < .002 && Math.abs(t.kv) < .02) { t.k = to; t.kv = 0; } else busy = true;
    }
    if (this.sway !== 0 || this.swayV !== 0) {
      for (let i = 0; i < n; i++) { this.swayV += (-this.sway * 60 - this.swayV * 11) * h; this.sway += this.swayV * h; }
      if (Math.abs(this.sway) < .002 && Math.abs(this.swayV) < .02) this.sway = this.swayV = 0; else busy = true;
    }
    this.skew.value.copy(this.swayDir).multiplyScalar(this.sway * 1.3); this.skew.value.y += TILT;
    this.busy = busy;
    this.write();
  }

  /** 칸마다의 자리를 GPU 에 넘긴다 — 뜬 표는 따로(다른 표 위에 덮어 그린다) */
  private write() {
    const all = [this.pits, this.shade, this.tickets, this.shade2, this.ring, this.hero];
    all.forEach((m) => m.clear());
    const T = this.tu.uT.value;
    for (const t of this.tiles) {
      const empty = !!t.grade || t.pos === this.hole;
      this.pits.add(t.x, t.y, 0, 0, 0, 0, t.grade && t.pos !== this.hole ? this.grades.get(t.grade) ?? null : null, 1, empty ? 0 : 1);
      if (empty) continue;
      let z = T, a = 1, rx = 0, rz = 0;
      if (this.entry) {
        const e = c01((this.age - t.v) / IN.each);
        z += IN.from * (1 - e) * (1 - e); a = sstep(0, .1, e); rx = -.5 * (1 - e) * (1 - e); rz = .05 * (1 - e);
      }
      if (t.k > .001) {
        z += this.zOf(t); const y = t.y, s = 1 + GROW * t.k;
        rx += RX * t.k; rz += RZ * t.k;
        this.shade2.add(t.x, y, z - T, rx, 0, rz, null, s, a);
        this.ring.add(t.x, y, z - 1, rx, 0, rz, null, s, a, c01(t.k));
        this.hero.add(t.x, y, z, rx, 0, rz, t.uv, s, a);
      } else {
        this.shade.add(t.x, t.y, z - T, 0, 0, rz, null, 1, a);
        this.tickets.add(t.x, t.y, z, rx, 0, rz, t.uv, 1, a);
      }
    }
    all.forEach((m) => m.flush());
  }
}

let board: BoardScene | null = null;
/** 고르기 판은 하나만. WebGL 이 안 되면 null */
export function getBoard() {
  const gl = getGl();
  if (!gl) return null;
  if (!board) board = new BoardScene(gl);
  return board;
}
export type { BoardScene };
