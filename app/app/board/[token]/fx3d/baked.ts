/**
 * 구운 재료 — 등급 글자의 굴곡, 금박에 비친 스튜디오, 면 종이의 결. (public/fx3d, 만드는 법은 scripts/bake-fx.py)
 *
 * 왜 굽나: 글자를 기기 글꼴로 그리면 태블릿마다 모양이 다르고(안드로이드에는 Georgia 가 없다),
 * 깎인 모서리 · 그늘 · 금속에 비친 조명은 실시간으로 계산하기에 무겁다.
 *
 * 파일을 못 받아도 화면은 그대로 돈다 — 글자는 기기 글꼴로 같은 모양의 데이터를 만들고, 종이는 결 없이,
 * 금속은 간단한 그라데이션으로 대신한다. 이 모듈은 3D 를 쓰는 화면에서만 불린다(대기 화면은 받지 않는다).
 */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, type Texture } from 'three';

/** 구운 글자 한 칸 · 종이 한 칸(px) — scripts/pack-fx.py 의 CELL · N */
const CELL = 384, TILE = 256;
/** 쪽지에서 종이 무늬 한 장이 덮는 폭(쪽지 폭 = 1) */
export const PAPER_REPEAT = 4;
/** 금속 이름 — paint.ts 의 METAL 과 같다 */
export type MetalName = 'gold' | 'copper' | 'silver';
const FALL: Record<MetalName, [string, string, string]> = {
  gold: ['#F6E0A0', '#D2A44A', '#7A5820'], copper: ['#F6CBA8', '#C98458', '#74432A'], silver: ['#F4F6FA', '#B9C0CA', '#666D78'],
};

/** 픽셀 묶음 — RGBA, 첫 줄이 그림의 맨 아래(WebGL 순서). r · g 기울기(0.5 = 평평), b 글자 자리, a 둘레 그늘 */
type Pix = { data: Uint8Array; n: number };

const img = (src: string) => new Promise<HTMLImageElement | null>((ok) => {
  const i = new Image(); i.decoding = 'async';
  i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src;
});
function read(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}
/** 2×2 칸 흑백 그림 → RGBA 한 장 */
function unpack(i: HTMLImageElement, n: number): Pix {
  const s = read(i, n * 2, n * 2), data = new Uint8Array(n * n * 4), W = n * 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = ((n - 1 - y) * n + x) * 4;
    data[o] = s[(y * W + x) * 4]; data[o + 1] = s[(y * W + x + n) * 4];
    data[o + 2] = s[((y + n) * W + x) * 4]; data[o + 3] = s[((y + n) * W + x + n) * 4];
  }
  return { data, n };
}
/** 구운 글자가 없을 때(파일을 못 받았거나 A~H 밖) — 기기 글꼴로 그려 같은 꼴의 데이터를 만든다 */
function fromFont(ch: string): Pix {
  const n = 256, q = 128;
  const c = document.createElement('canvas'); c.width = c.height = q;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, q, q);
  // 구운 판에서 대문자 높이는 한 변의 0.54 — 글꼴 크기의 0.69 이므로 0.79 배로 그린다
  g.fillStyle = '#fff'; g.font = '700 ' + Math.round(q * .79) + 'px Georgia,"Times New Roman","Noto Serif",serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, q / 2, q * .53);
  // 작게 그려 크게 늘리면 가장자리가 번진다 — 그 비탈을 깎인 모서리로 쓴다
  const s = read(c, n, n), data = new Uint8Array(n * n * 4);
  const at = (x: number, y: number) => s[(Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))) * 4] / 255;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = ((n - 1 - y) * n + x) * 4;
    data[o] = 128 - 110 * (at(x + 1, y) - at(x - 1, y)); data[o + 1] = 128 + 110 * (at(x, y + 1) - at(x, y - 1));
    data[o + 2] = at(x, y) > .5 ? 255 : 0; data[o + 3] = 255;
  }
  return { data, n };
}

const letters = new Map<string, Pix>();
const waiting = new Map<string, Promise<void>>();
let paperPix: Pix | null = null;
const metals = new Map<MetalName, HTMLImageElement | HTMLCanvasElement>();
let base: Promise<void> | null = null;

function loadBase() {
  if (!base) base = Promise.all([
    img('/fx3d/paper.webp').then((i) => { if (i) paperPix = unpack(i, TILE); }),
    ...(['gold', 'copper', 'silver'] as const).map((m) => img('/fx3d/m-' + m + '.webp').then((i) => { if (i) metals.set(m, i); })),
  ]).then(() => {});
  return base;
}
function loadLetter(ch: string) {
  let p = waiting.get(ch);
  if (!p) {
    p = (/^[A-H]$/.test(ch) ? img('/fx3d/l-' + ch.toLowerCase() + '.webp') : Promise.resolve(null))
      .then((i) => { letters.set(ch, i ? unpack(i, CELL) : fromFont(ch)); });
    waiting.set(ch, p);
  }
  return p;
}
/** 이 판에 필요한 재료를 받아 푼다. 실패해도 끝난다(대신 쓸 것이 있다) */
export const loadBake = (grades: string[] = []) => Promise.all([loadBase(), ...grades.map(loadLetter)]).then(() => {});
export const bakedReady = (grade: string) => letters.has(grade);
/** 받은 글자. 아직이면 기기 글꼴로 */
const letter = (ch: string) => { let p = letters.get(ch); if (!p) { p = fromFont(ch); letters.set(ch, p); } return p; };

/* ------------------------------------------------------------ 텍스처 */
function dataTex(p: Pix) {
  const t = new DataTexture(p.data, p.n, p.n, RGBAFormat);
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
/** 등급 글자의 굴곡 — 판마다 새로 만들고 버린다(원본 픽셀은 남아 있다) */
export const letterTex = (grade: string) => dataTex(letter(grade));

let paperT: Texture | null = null;
/** 종이결 — 한 번 만들어 계속 쓴다. 파일이 없으면 평평한 종이 */
export function paperTex() {
  if (!paperT) {
    paperT = dataTex(paperPix ?? { data: new Uint8Array([128, 128, 128, 255]), n: 1 });
    paperT.wrapS = paperT.wrapT = RepeatWrapping;
  }
  return paperT;
}
function metalSrc(m: MetalName) {
  const hit = metals.get(m);
  if (hit) return hit;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!, l = g.createLinearGradient(0, 0, 0, 64);
  FALL[m].forEach((col, i) => l.addColorStop([.2, .5, .85][i], col));
  g.fillStyle = l; g.fillRect(0, 0, 64, 64);
  metals.set(m, c);
  return c;
}
const metalT = new Map<MetalName, Texture>();
/** 금속에 비친 스튜디오(matcap) — 표면 방향으로 색을 찾는다. 금속마다 한 장, 계속 쓴다 */
export function metalTex(m: MetalName) {
  let t = metalT.get(m);
  if (!t) { t = new CanvasTexture(metalSrc(m) as HTMLCanvasElement); t.colorSpace = SRGBColorSpace; metalT.set(m, t); }
  return t;
}

/* ------------------------------------------------------------ 캔버스에 얹는 것 */
let toneC: HTMLCanvasElement | null = null;
/** 종이결을 캔버스에 입힌다 — 지금 그려진 색 위에(overlay 라 밝은 종이 · 어두운 종이 모두 제 색을 지킨다) */
export function grainOver(g: CanvasRenderingContext2D, w: number, h: number, tile: number, amt = 1) {
  if (!paperPix) return;
  if (!toneC) {
    toneC = document.createElement('canvas'); toneC.width = toneC.height = TILE;
    const x = toneC.getContext('2d')!, d = x.createImageData(TILE, TILE), s = paperPix.data;
    for (let i = 0; i < TILE * TILE; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = s[i * 4 + 2]; d.data[i * 4 + 3] = 255; }
    x.putImageData(d, 0, 0);
  }
  g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = amt;
  const k = tile / TILE; g.scale(k, k);
  g.fillStyle = g.createPattern(toneC, 'repeat')!; g.fillRect(0, 0, w / k, h / k);
  g.restore();
}

/**
 * 금박이 스튜디오를 비추는 자리 — 개봉 바닥 셰이더(FLOOR2_FS)와 같은 식이어야
 * 개봉에서 본 글자와 결과 카드 뒷면의 글자가 같은 물건으로 보인다
 */
export const FOIL = { bend: .45, px: .12, py: .5 };
const foils = new Map<string, HTMLCanvasElement>();
/** 금박을 입힌 등급 글자 한 장 — 결과 카드 뒷면 · 사진이 없을 때. 둘레 그늘까지 들어 있다 */
export function foilLetter(grade: string, m: MetalName) {
  const key = grade + m, hit = foils.get(key);
  if (hit) return hit;
  const { data: s, n } = letter(grade), M = 128, mc = read(metalSrc(m), M, M);
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d')!, d = g.createImageData(n, n), o = d.data;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = ((n - 1 - y) * n + x) * 4, j = (y * n + x) * 4;
    const ink = s[i + 2] / 255, sh = (1 - s[i + 3] / 255) * .6, a = ink + (1 - ink) * sh;
    if (a <= 0) continue;
    let u = (s[i] / 255 - .502) * 2 * FOIL.bend + (x / n - .5) * FOIL.px, v = (s[i + 1] / 255 - .502) * 2 * FOIL.bend + (.5 - y / n) * FOIL.py;
    const r = Math.hypot(u, v); if (r > .47) { u *= .47 / r; v *= .47 / r; }
    const k = (Math.round((.5 - v) * (M - 1)) * M + Math.round((.5 + u) * (M - 1))) * 4;
    for (let q = 0; q < 3; q++) o[j + q] = mc[k + q] * ink / a;
    o[j + 3] = a * 255;
  }
  g.putImageData(d, 0, 0);
  foils.set(key, c);
  return c;
}

/**
 * 메달 앞면 — 구운 글자에 둥근 테를 더한다. 굴곡(normal)과 농담(map) 두 장.
 * 파인 바닥은 어둡게, 솟은 글자와 테는 밝게 — 작게 보여도 글자가 읽힌다
 */
export function coinTex(grade: string): { normal: Texture; tone: Texture } {
  const { data: s, n: ln } = letter(grade), n = 256, k = .82;
  const nor = new Uint8Array(n * n * 4), ton = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const px = (x + .5) / n * 2 - 1, py = (y + .5) / n * 2 - 1, r = Math.hypot(px, py) || 1, i = (y * n + x) * 4;
    // 글자 — 메달 지름의 k 배 칸에
    const lx = Math.floor((px / 2 / k + .5) * ln), ly = Math.floor((py / 2 / k + .5) * ln);
    const li = lx >= 0 && ly >= 0 && lx < ln && ly < ln ? (ly * ln + lx) * 4 : -1;
    let nx = li < 0 ? 0 : (s[li] - 128) / 127, ny = li < 0 ? 0 : (s[li + 1] - 128) / 127, up = li < 0 ? 0 : s[li + 2] / 255;
    // 테 — 0.84~0.97 이 솟았다. 안쪽 비탈은 가운데를, 바깥 비탈은 밖을 본다
    const slope = Math.max(0, 1 - Math.abs(r - .84) / .03) * -.75 + Math.max(0, 1 - Math.abs(r - .97) / .035) * .75;
    if (r > .8) { nx = px / r * slope; ny = py / r * slope; up = r > .84 ? 1 : 0; }
    const z = Math.sqrt(Math.max(.05, 1 - nx * nx - ny * ny));
    nor[i] = 128 + 127 * nx; nor[i + 1] = 128 + 127 * ny; nor[i + 2] = 128 + 127 * z; nor[i + 3] = 255;
    ton[i] = ton[i + 1] = ton[i + 2] = 150 + 105 * up; ton[i + 3] = 255;
  }
  const tone = dataTex({ data: ton, n }); tone.colorSpace = SRGBColorSpace;
  return { normal: dataTex({ data: nor, n }), tone };
}

/**
 * 정면 엠블럼(3단계) — 돌지 않고 앞을 보므로 가만히 있어도 금속으로 읽혀야 한다.
 * 바닥에 가는 햇살무늬를 새겨 살짝만 흔들려도 빛이 돌고, 글자는 크게, 테 안쪽에는 구슬 띠를 두른다
 */
const EMB = 256;
type Emblem = { nor: Uint8Array; ton: Uint8Array };
const emblems = new Map<string, Emblem>();
const emptyEmblem = (): Emblem => ({ nor: new Uint8Array(EMB * EMB * 4), ton: new Uint8Array(EMB * EMB * 4) });
export function emblemTex(grade: string): { normal: Texture; tone: Texture } {
  let e = emblems.get(grade);
  if (!e) { e = emptyEmblem(); emblemRows(grade, e, 0, EMB); emblems.set(grade, e); }
  const tone = dataTex({ data: e.ton, n: EMB }); tone.colorSpace = SRGBColorSpace;
  return { normal: dataTex({ data: e.nor, n: EMB }), tone };
}
/** 상품을 고르는 동안 등급마다 새겨 둔다 — 표를 여는 중에 새기면 그 자리에서 멈칫한다. 몇 줄씩 나눠 틈틈이 */
let carving: Promise<void> = Promise.resolve();
export function primeEmblems(grades: string[]) { return (carving = carving.then(() => carve(grades)).catch(() => {})); }
async function carve(grades: string[]) {
  await loadBake(grades);
  for (const g of new Set(grades)) {
    if (emblems.has(g)) continue;
    const e = emptyEmblem(), step = 32;
    for (let y = 0; y < EMB; y += step) {
      emblemRows(g, e, y, y + step);
      await new Promise((ok) => setTimeout(ok, 8));
    }
    emblems.set(g, e);
  }
}
function emblemRows(grade: string, { nor, ton }: Emblem, y0: number, y1: number) {
  const { data: s, n: ln } = letter(grade), n = EMB, k = 1.12, up = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t);
  };
  for (let y = y0; y < y1; y++) for (let x = 0; x < n; x++) {
    const px = (x + .5) / n * 2 - 1, py = (y + .5) / n * 2 - 1, r = Math.hypot(px, py) || 1, i = (y * n + x) * 4;
    const ux = px / r, uy = py / r, a = Math.atan2(py, px);
    const lx = Math.floor((px / 2 / k + .5) * ln), ly = Math.floor((py / 2 / k + .5) * ln);
    const li = lx >= 0 && ly >= 0 && lx < ln && ly < ln && r < .74 ? (ly * ln + lx) * 4 : -1;
    const ink = li < 0 ? 0 : s[li + 2] / 255;
    // 바닥 — 가운데가 살짝 솟은 접시에 햇살무늬. 가운데는 골이 너무 촘촘해져 무늬를 지운다
    const ray = Math.sin(a * 44) * .2 * up(.12, .4, r) * (1 - ink);
    let nx = ux * r * .34 - uy * ray, ny = uy * r * .34 + ux * ray, t = 176 + 18 * Math.sin(a * 44) * up(.12, .4, r);
    if (li >= 0) {
      nx = nx * (1 - ink) + (s[li] - 128) / 127; ny = ny * (1 - ink) + (s[li + 1] - 128) / 127;
      // 글자 둘레는 눌린 그늘 — 바닥과 갈라진다
      t = t * (1 - .5 * (1 - s[li + 3] / 255)) * (1 - ink) + 255 * ink;
    }
    if (r > .75) {
      const slope = -.8 * up(.045, 0, Math.abs(r - .87)) + .8 * up(.05, 0, Math.abs(r - .975));
      nx = ux * slope; ny = uy * slope; t = r > .87 ? 255 : 150;
      // 구슬 띠 — 반지름 .8 에 60알
      const step = Math.PI * 2 / 60, c = (Math.floor(a / step) + .5) * step, bx = (px - Math.cos(c) * .8) / .036, by = (py - Math.sin(c) * .8) / .036;
      if (Math.hypot(bx, by) < 1) { nx = bx * .85; ny = by * .85; t = 245; }
    }
    const l = Math.hypot(nx, ny); if (l > .95) { nx *= .95 / l; ny *= .95 / l; }
    nor[i] = 128 + 127 * nx; nor[i + 1] = 128 + 127 * ny; nor[i + 2] = 128 + 127 * Math.sqrt(1 - nx * nx - ny * ny); nor[i + 3] = 255;
    ton[i] = ton[i + 1] = ton[i + 2] = Math.min(255, t); ton[i + 3] = 255;
  }
}
