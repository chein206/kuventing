/**
 * 개봉 화면 3D 층 — 손잡이로 밀면 표가 왼쪽부터 말려 올라가고, 안쪽 인쇄면(바닥)이 드러난다.
 *
 * 바닥에는 상품 사진을 깔지 않는다. 사진을 깔면 조금만 열어도 뭐가 나왔는지 다 보여서
 * 쪼는 맛이 없다(사장님 지적). 대신 "축 당첨" · 매장 · 번호만 인쇄하고, 등급 글자는
 * 잉크 없이 눌러 찍은 양각으로 오른쪽 끝에 숨긴다. 찢기는 선에서 새는 빛이 양각 가장자리를
 * 비스듬히 비춰서, 열수록 글자의 왼쪽 획부터 보인다 — 사선이면 A, 세로 기둥이면 B·D·E,
 * 곡선이면 C. 다 열면 글자에 박이 차오르고, 결과 화면에서 상품이 나온다.
 *
 * 글자 구간에 들어서면 숨을 죽인다 — 주변이 어두워지고(글자 층의 .vig) 카메라가 글자 쪽으로
 * 다가가고 표가 두근거린다. 빨리 밀면 찢기는 선에서 불꽃이 많이 튀고, 천천히 쪼면 잦아든다.
 *
 * 렌더러 · 색종이 · 빛줄기는 core.ts 에서 결과 화면과 같이 쓴다.
 */
import {
  AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight,
  DoubleSide, DynamicDrawUsage, Group, LineBasicMaterial, LineSegments, Mesh, PerspectiveCamera, PlaneGeometry,
  Points, Scene, ShaderMaterial, SRGBColorSpace, type Texture, Vector2, Vector3, Vector4,
} from 'three';
import {
  c01, Confetti, eIn, eOutBack, eOutCubic, FOV, getGl, type Gl, loadImg, makeBokeh, makeRays, rnd, type Runner,
  sstep, TIER, type TierDef, VS_UV,
} from './core';
import { bakedReady, FOIL, letterTex, loadBake, metalTex, PAPER_REPEAT, paperTex } from './baked';
import { bakedAt, letterAt, letterHeight, metalOf, SLIP_W, slipCanvas, ticketCanvas, type SlipInfo, type TicketInfo } from './paint';
export { primeSlips } from './paint';
import type { Art } from '@/lib/boardArt';
import { bakeOn, deskOf, deskOn, dustOf, flipOn } from '@/lib/fxSwitch';
import { lend, reclaim } from './flip';
import { dropMat, liftAt, peelLine } from './lift';
import { type Curl, CURL_GLSL, curlShape, DeskPlane, Dust } from './desk';
export { primeDesk } from './desk';
import { tierOf, type Tier } from '../grade';

/** 이만큼 열면 나머지는 저절로 열린다 — 글자는 87% 쯤에서 다 드러나고, 그 뒤는 빈 여백이다 */
export const OPEN_AT = 0.93;
/** 다 열린 뒤 등급을 보여 주는 시간(초) — 그다음 결과 화면 */
const HOLD = 1.9;
/** 돌아 나온 카드가 겹쳐 걷히는 동안 3D 표가 카드 자리에서 기다리는 시간(초) — board.css .pullwrap.out 과 같이 */
const FROM_HOLD = .18;
/** 손잡이 없는 판 — 표 끝이 들썩이는 높이(연 정도) · 주기(초) · 한 번 들썩이는 시간(초) */
const PEEK = .06, PEEK_EVERY = 3.2, PEEK_FOR = .95;
/**
 * 다 열리기 전의 빛줄기 · 빛 망울 색 — 모든 등급이 같다.
 * 등급마다 금 · 구리 · 은으로 물들이면 표를 열기도 전에 무엇이 나왔는지 다 보인다(사장님 지적).
 * 다 열리는 순간에야 등급 색으로 바뀐다
 */
const PLAIN_RAY = '#FFE2B8', PLAIN_BOKEH = '#FFE4C4';
/**
 * 천천히 열기 · 방치 시 자동 개봉 — 글자 앞까지는 빨리, 글자 구간은 멈칫거리며 아주 천천히, 끝은 한 번에.
 * [밀리초, 연 정도]
 */
const SQUEEZE: [number, number][] = [[0, 0], [900, .518], [2200, .616], [3400, .723], [3900, .73], [5000, .818], [5500, .823], [5850, 1]];

export type OpenFrame = {
  /** 손잡이 자리(찢기는 선의 가운데) — 글자 층 기준 CSS px */
  x: number; y: number;
  /** 등급 글자 자리 — 어둠(.vig)이 비켜 가는 곳 */
  lx: number; ly: number;
  /** 연 정도 0~1 */
  p: number;
  /** 숨죽임 0~1 — 글자 구간에 들어서면 오른다 */
  k: number;
  /** 이 프레임에 심장이 뛰었으면 그 세기(첫 박 k · 둘째 박 0.55k), 아니면 0 — 소리가 같은 박자로 따라간다 */
  beat: number;
  done: boolean;
  /** 판에서 들려 올라오는 중 — 손잡이 · 화살표를 감춘다 */
  fly: boolean;
};

export type OpenOpts = {
  /** 캔버스를 붙일 곳 — 카운터 화면 전체(.bd) */
  host: HTMLElement;
  /** 표가 앉을 자리 — 글자 층에 비워 둔 칸. 3D 가 이 칸을 재서 맞춰 앉는다 */
  slot: HTMLElement;
  /** 손잡이 · 어둠이 얹히는 글자 층 — 손잡이 좌표의 기준 */
  layer: HTMLElement;
  art: Art;
  ticket: TicketInfo;
  /** 밝은 판이면 빛줄기를 줄이고 빛 망울은 끈다 */
  dark: boolean;
  /** 매 프레임 — 손잡이 · 화살표 · 어둠을 3D 에 맞춰 옮긴다(리액트 상태를 거치지 않는다) */
  frame: (f: OpenFrame) => void;
  /** 다 열린 순간 — 소리 · 버튼 숨김 */
  finale: () => void;
  /** 등급을 보여 준 뒤 — 결과 화면으로 */
  done: () => void;
  /** WebGL 이 도중에 죽으면 — 글자 화면으로 */
  lost?: () => void;
  /** 판에서 돌아 나온 카드가 멈춘 자리(화면 px · 가운데와 폭) — 표가 여기서 시작해 제자리로 간다 */
  from?: { x: number; y: number; w: number } | null;
  /** 표가 화면에 처음 그려진 뒤 — 돌아 나온 카드를 걷는다(판에서 들 때는 칸을 비운다) */
  shown?: () => void;
  /** 고른 칸의 자리(화면 px · 가운데와 폭)와 칸의 원래 폭 — 있으면 표가 그 칸에서 그대로 들려 올라온다(4단계) */
  tile?: { x: number; y: number; w: number; css: number; rx?: number; rz?: number; h?: number } | null;
  /** 들려 올라온 표가 개봉 자리에 앉고 판이 다 가려졌다 — 뒤의 판을 걷는다 */
  landed?: () => void;
};

/* ------------------------------------------------------------ 셰이더 */
/**
 * 표 — 찢기는 선(uC)보다 왼쪽은 반지름 uR 의 원통을 따라 말려 올라가고, uPhi 를 넘으면 곧게 선다.
 * 길이 단위는 화면 px. uK 는 데모(표 폭 560)에 맞춰 둔 거리들을 지금 표 폭에 맞추는 배율
 */
const TICKET_VS = `
  uniform float uC; uniform float uR; uniform float uPhi; uniform float uW; uniform float uK;
  varying vec2 vUv; varying vec3 vN; varying float vShade; varying float vD;
  #ifdef DESK
  uniform float uBow; uniform float uEven;
  ${CURL_GLSL}
  #endif
  void main(){
    vUv = uv;
    vec3 p = position;
    #ifdef DESK
    // 접히는 선은 비스듬할 수 있다(uAx 가 그 선에 수직). 선에서 떨어진 거리만큼 종이를 따라가며 자리를 찾는다
    float d = uC - dot(p.xy, uAx) - uW * 0.5;
    vD = d;
    vec3 n = vec3(0.0, 0.0, 1.0);
    if(d > 0.0){
      float st = d / 16.0; float x = 0.0; float z = 0.0;
      for(int i = 0; i < 16; i++){ float a = bend((float(i) + 0.5) * st); x += cos(a) * st; z += sin(a) * st; }
      p.xy += uAx * (d - x); p.z = z;
      float a = bend(d); n = vec3(uAx * sin(a), cos(a));
    }
    // 날아오는 동안 종이가 살짝 휜다 — 옆으로 섰을 때도 한 줄로 사라지지 않는다
    float bx = p.x / uW;
    p.z += uBow * uW * bx * bx; n = normalize(n - vec3(2.0 * uBow * bx, 0.0, 0.0));
    float s = clamp(uC / (30.0 * uK), 0.0, 1.0);
    // 넘어간 종이가 아직 붙은 쪽에 드리우는 그늘 — 선 바로 옆은 짙고, 덮은 자리까지 옅게 이어진다
    vShade = d < 0.0 ? 1.0 - s * (0.34 * exp(d / (38.0 * uK)) + 0.2 * exp(d / (150.0 * uK))) : 1.0;
    // 들려 올라올 때는 종이가 덮는 게 아니라 휘기만 한다 — 선에 그늘이 지면 접힌 자국으로 보인다
    vShade = mix(vShade, 1.0, min(1.0, uEven * 6.0));
    #else
    float xl = p.x + uW * 0.5;
    float d = uC - xl;
    vec3 n = vec3(0.0, 0.0, 1.0);
    if(d > 0.0){
      float ph = d / uR; float x; float z;
      if(ph <= uPhi){ x = uC - uR * sin(ph); z = uR * (1.0 - cos(ph)); n = vec3(sin(ph), 0.0, cos(ph)); }
      else {
        float e = d - uR * uPhi;
        x = uC - uR * sin(uPhi) - e * cos(uPhi); z = uR * (1.0 - cos(uPhi)) + e * sin(uPhi);
        n = vec3(sin(uPhi), 0.0, cos(uPhi));
      }
      p.x = x - uW * 0.5; p.z = z;
    }
    // 말려 올라간 쪽이 아직 붙은 쪽에 드리우는 그늘
    float s = clamp(uC / (30.0 * uK), 0.0, 1.0);
    vShade = d < 0.0 ? 1.0 - 0.42 * s * exp(d / (60.0 * uK)) : 1.0;
    vD = d;
    #endif
    vN = normalize(normalMatrix * n);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;
const TICKET_FS = `
  uniform sampler2D map; uniform vec3 uBack; uniform vec3 uL; uniform float uOpacity;
  uniform float uC; uniform float uW; uniform float uK; uniform float uSeam; uniform float uTime;
  varying vec2 vUv; varying vec3 vN; varying float vShade; varying float vD;
  #ifdef DESK
  uniform float uEven;
  #endif
  #ifdef BAKE
  uniform sampler2D pmap; uniform vec2 uPap;
  #endif
  void main(){
    vec4 tc = texture2D(map, vUv);
    if(tc.a < 0.5) discard;
    vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
    #ifdef BAKE
    // 넘어간 뒷면의 종이결 — 앞면은 원판 사진에 이미 결이 있다
    vec4 pt = texture2D(pmap, vUv * uPap);
    if(!gl_FrontFacing) n = normalize(n + vec3((pt.rg - 0.502) * GRAIN, 0.0));
    #endif
    // 뒷면은 인쇄가 없는 종이 — 앞면 그림의 밝기만 살짝 비친다
    vec3 base = gl_FrontFacing ? tc.rgb : uBack * (0.82 + 0.18 * tc.r);
    vec3 L = normalize(uL);
    float diff = max(dot(n, L), 0.0);
    #ifdef DESK
    // 날아오며 등지고 도는 순간에도 종이가 거멓게 죽지 않게 — 앉으면 0 이라 그림이 그대로다
    diff = mix(diff, 0.755, uEven);
    #endif
    vec3 h = normalize(L + vec3(0.0, 0.0, 1.0));
    // 종이는 무광이다 — 넓게 번들거리면 평평한 면 전체에 흰빛이 얹혀 잉크가 회색으로 바랜다.
    // 좁게 잡아 말려 올라간 곡면에만 광택 한 줄이 서게 한다
    float spec = pow(max(dot(n, h), 0.0), 90.0) * 0.2;
    // 찢기는 선의 얇은 빛줄기 — 종이가 들리는 주름선에서 빛이 샌다.
    // 따로 빛 판을 깔면 판의 테두리 · 깊이 다툼이 드러나서(네모 빛 · 세로 줄무늬) 종이 그림 안에 그린다.
    // 가운데 한 줄은 뜨겁게 가늘고, 둘레는 옅게 번진다. 위아래 끝은 사그라지고, 통째로만 숨 쉰다
    #ifdef DESK
    float dd = vD;
    #else
    float dd = uC - vUv.x * uW;
    #endif
    float seam = (exp(-pow(dd / (3.5 * uK), 2.0)) * 1.4 + exp(-pow(dd / (16.0 * uK), 2.0)) * 0.22)
      * uSeam * (0.55 + 0.45 * sin(vUv.y * 3.14159)) * (0.9 + 0.1 * sin(uTime * 23.0));
    gl_FragColor = vec4(base * (0.38 + 0.8 * diff) * vShade + spec + vec3(1.0, 0.86, 0.6) * seam, uOpacity);
    #include <colorspace_fragment>
  }`;
/**
 * 바닥 — 표 안쪽 인쇄면. 등급 글자는 높이(hmap)로만 있다.
 * 찢기는 선에서 새는 빛(F)이 바로 옆 바닥을 비스듬히 비춰 양각 가장자리가 그 빛에 걸린다.
 * 새는 빛의 번짐(spill)도 여기서 바닥 위에만 그린다 — 따로 빛 판을 깔았더니 판의 네모 테두리가
 * 표 위아래로 드러났다. 바닥 그림 안에서 계산하면 바닥이 보이는 곳에만 빛이 생긴다.
 * 다 열리면(uFoil) 글자 자리가 등급 금속으로 차오르고 광택이 한 줄씩 훑는다
 */
const FLOOR_FS = `
  uniform sampler2D map; uniform sampler2D hmap; uniform vec2 uTex;
  uniform float uFold; uniform float uW; uniform float uH; uniform float uLeak; uniform float uFoil; uniform float uTime;
  uniform float uK; uniform vec3 uMetal; uniform vec3 uL; uniform vec2 uSk; uniform float uGap;
  varying vec2 vUv;
  void main(){
    vec4 tc = texture2D(map, vUv);
    if(tc.a < 0.5) discard;
    vec3 base = tc.rgb;
    float h = texture2D(hmap, vUv).r;
    float hx = texture2D(hmap, vUv + vec2(uTex.x, 0.0)).r - texture2D(hmap, vUv - vec2(uTex.x, 0.0)).r;
    float hy = texture2D(hmap, vUv + vec2(0.0, uTex.y)).r - texture2D(hmap, vUv - vec2(0.0, uTex.y)).r;
    vec3 n = normalize(vec3(-hx * 4.0, -hy * 4.0, 1.0));
    float inside = smoothstep(0.3, 0.7, h);
    vec3 L = normalize(uL);
    float diff = max(dot(n, L), 0.0);
    vec3 P = vec3(vUv.x * uW, vUv.y * uH, 0.0);
    vec3 F = vec3(uFold + 22.0 * uK - (P.y - uH * 0.5) * uSk.y / uSk.x, uH * 0.5, 55.0 * uK);
    vec3 ld = F - P; float dist = length(ld); ld /= dist;
    float rim = max(dot(n, ld), 0.0) * exp(-dist / (150.0 * uK)) * uLeak;
    vec3 paper = base * mix(1.0, 0.8, inside * (1.0 - uFoil));
    float sweep = exp(-pow((vUv.x - (fract(uTime * 0.32) * 1.8 - 0.4)) * 7.0, 2.0));
    float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 20.0);
    vec3 foil = uMetal * (0.45 + 0.9 * spec + 0.7 * sweep);
    vec3 surf = mix(paper, foil, inside * uFoil);
    float d = (uFold - P.x) * uSk.x - (P.y - uH * 0.5) * uSk.y;
    float sh = d > 0.0 ? 1.0 - 0.5 * exp(-d / (55.0 * uK)) : 1.0;
    // 열린 쪽 바닥으로 번지는 새는 빛 — 가운데가 밝고 위아래로 사그라진다. 통째로만 숨 쉰다
    float breathe = (0.9 + 0.1 * sin(uTime * 23.0)) * (0.35 + 0.65 * sin(vUv.y * 3.14159));
    float spill = d > 0.0 ? exp(-d / (80.0 * uK)) * uLeak * 0.09 * breathe : 0.0;
    // 찢기는 선의 빛줄기 — 말린 종이(반지름 42)의 왼쪽 끝 바로 바깥 바닥에 가늘게.
    // 접는 선 바로 위는 말린 종이가 덮어 안 보인다. 종이와 바닥 사이 틈에서 새는 빛이 보이는 자리는 여기다
    // 가운데 줄은 말린 끝에서 17px 바깥, 폭 16px(그보다 안쪽은 종이 밑이라 가려진다). 둘레로 옅은 번짐.
    // 손을 멈춰도 또렷하게 — 세기에 바닥값(+0.45)을 얹는다. 밀 때는 거기서 더 밝아진다
    float gap = d - uGap;
    float li = uLeak > 0.0 ? uLeak + 0.45 : 0.0;
    float seam = (exp(-gap * gap / (256.0 * uK * uK)) * 0.6 + exp(-gap * gap / (1521.0 * uK * uK)) * 0.12)
      * li * breathe;
    gl_FragColor = vec4(surf * (0.45 + 0.65 * diff) * sh + vec3(1.0, 0.8, 0.5) * rim * (0.5 + 0.9 * inside)
      + vec3(1.0, 0.82, 0.55) * spill + vec3(1.0, 0.9, 0.7) * seam, 1.0);
    #include <colorspace_fragment>
  }`;
/**
 * 바닥(구운 재료) — FLOOR_FS 와 같은 장면인데, 글자의 깎인 모서리 · 둘레 그늘은 구운 것(bmap)을 읽고
 * 다 열렸을 때의 박은 금속 공에 비친 스튜디오(mcap)에서 색을 찾는다. 종이는 결(pmap)이 새는 빛에 걸린다.
 * uBox 는 쪽지에서 글자 판이 앉는 자리(왼쪽 아래 xy, 1/폭, 1/높이) — 판 밖은 평평한 값으로 이어진다
 */
const FLOOR2_FS = `
  uniform sampler2D map; uniform sampler2D bmap; uniform sampler2D pmap; uniform sampler2D mcap;
  uniform vec4 uBox; uniform vec2 uPap; uniform vec2 uTilt;
  uniform float uFold; uniform float uW; uniform float uH; uniform float uLeak; uniform float uFoil; uniform float uTime;
  uniform float uK; uniform vec3 uL; uniform vec2 uSk; uniform float uGap;
  varying vec2 vUv;
  void main(){
    vec4 tc = texture2D(map, vUv);
    if(tc.a < 0.5) discard;
    vec2 q = clamp((vUv - uBox.xy) * uBox.zw, 0.0, 1.0);
    vec4 b = texture2D(bmap, q);
    vec4 pt = texture2D(pmap, vUv * uPap);
    float foilA = b.b * uFoil;
    vec2 bn = (b.rg - 0.502) * 2.0;
    vec2 nn = bn + (pt.rg - 0.502) * mix(0.42, 0.05, foilA);
    vec3 n = vec3(nn, sqrt(max(0.06, 1.0 - dot(nn, nn))));
    vec3 L = normalize(uL);
    float diff = max(dot(n, L), 0.0);
    vec3 P = vec3(vUv.x * uW, vUv.y * uH, 0.0);
    vec3 F = vec3(uFold + 22.0 * uK - (P.y - uH * 0.5) * uSk.y / uSk.x, uH * 0.5, 55.0 * uK);
    vec3 ld = F - P; float dist = length(ld); ld /= dist;
    float rim = max(dot(n, ld), 0.0) * exp(-dist / (150.0 * uK)) * uLeak;
    float d = (uFold - P.x) * uSk.x - (P.y - uH * 0.5) * uSk.y;
    float sh = d > 0.0 ? 1.0 - 0.5 * exp(-d / (55.0 * uK)) : 1.0;
    // 종이 — 박이 차오르기 전에는 눌린 자국이라 그늘도 옅다
    vec3 paper = tc.rgb * mix(1.0, b.a, mix(0.3, 0.75, uFoil)) * mix(1.0, 0.9, b.b * (1.0 - uFoil)) * (0.45 + 0.65 * diff);
    // 금박 — 면이 보는 쪽의 색을 금속 공에서 찾는다. 평평한 면도 자리마다 조금씩 다른 곳을 비춘다
    vec2 m = nn * ${FOIL.bend} + (q - 0.5) * vec2(${FOIL.px}, ${FOIL.py}) + uTilt;
    m *= min(1.0, 0.47 / max(length(m), 0.001));
    vec3 foil = texture2D(mcap, m + 0.5).rgb;
    float sweep = exp(-pow((vUv.x + (1.0 - vUv.y) * 0.18 - (fract(uTime * 0.32) * 1.9 - 0.4)) * 9.0, 2.0));
    foil += foil * sweep * 0.7;
    vec3 surf = mix(paper, foil, foilA) * sh;
    float breathe = (0.9 + 0.1 * sin(uTime * 23.0)) * (0.35 + 0.65 * sin(vUv.y * 3.14159));
    float spill = d > 0.0 ? exp(-d / (80.0 * uK)) * uLeak * 0.09 * breathe : 0.0;
    float gap = d - uGap;
    float li = uLeak > 0.0 ? uLeak + 0.45 : 0.0;
    float seam = (exp(-gap * gap / (256.0 * uK * uK)) * 0.6 + exp(-gap * gap / (1521.0 * uK * uK)) * 0.12)
      * li * breathe;
    gl_FragColor = vec4(surf + vec3(1.0, 0.8, 0.5) * rim * (0.5 + 0.7 * b.b)
      + vec3(1.0, 0.82, 0.55) * spill + vec3(1.0, 0.9, 0.7) * seam, 1.0);
    #include <colorspace_fragment>
  }`;
/* ------------------------------------------------------------ 불꽃 */
/** 찢기는 선에서 튀는 불티 — 갓 튄 것은 흰빛, 식으면서 노랑 → 주황 → 빨강. 꼬리(선)로 궤적을 남긴다 */
class Sparks {
  private i = 0;
  private parts: { visible: boolean }[] = [];
  /** 살아 있는 불꽃이 없다 — 버퍼를 다시 올리지 않는다 */
  private quiet = false;
  private p: Float32Array; private v: Float32Array; private life: Float32Array; private max: Float32Array;
  private pa: BufferAttribute; private ca: BufferAttribute; private la: BufferAttribute; private lc: BufferAttribute;
  u = { uScale: { value: 1 } };
  constructor(scene: Scene, private N: number) {
    this.p = new Float32Array(N * 3); this.v = new Float32Array(N * 3);
    this.life = new Float32Array(N); this.max = new Float32Array(N).fill(1);
    const gp = new BufferGeometry();
    this.pa = new BufferAttribute(new Float32Array(N * 3), 3).setUsage(DynamicDrawUsage);
    this.ca = new BufferAttribute(new Float32Array(N * 3), 3).setUsage(DynamicDrawUsage);
    gp.setAttribute('position', this.pa); gp.setAttribute('aCol', this.ca);
    const pts = new Points(gp, new ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `attribute vec3 aCol; uniform float uScale; varying vec3 vC;
        void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(26.0, 9.0 * uScale / -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q);
          if(r > 1.0) discard; float k = 1.0 - r; gl_FragColor = vec4(vC * k * k * 1.8, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    const gl = new BufferGeometry();
    this.la = new BufferAttribute(new Float32Array(N * 6), 3).setUsage(DynamicDrawUsage);
    this.lc = new BufferAttribute(new Float32Array(N * 6), 3).setUsage(DynamicDrawUsage);
    gl.setAttribute('position', this.la); gl.setAttribute('color', this.lc);
    const lines = new LineSegments(gl, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending }));
    pts.frustumCulled = false; lines.frustumCulled = false;
    this.parts = [pts, lines];
    scene.add(pts, lines);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number) {
    const i = this.i++ % this.N, j = i * 3;
    this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z;
    this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.life[i] = this.max[i] = life;
    this.quiet = false;
  }
  clear() { this.life.fill(0); this.quiet = false; this.update(0, 1); }
  /** 꺼진 불티도 까만 점으로 자리를 막는다(투명한 캔버스) — 그동안 통째로 감춘다 */
  show(v: boolean) { for (const o of this.parts) o.visible = v; }
  update(dt: number, s: number) {
    if (this.quiet) return;
    let alive = 0;
    const P = this.pa.array as Float32Array, C = this.ca.array as Float32Array;
    const L = this.la.array as Float32Array, LC = this.lc.array as Float32Array;
    for (let i = 0; i < this.N; i++) {
      const j = i * 3, l = i * 6;
      if (this.life[i] <= 0) { C[j] = C[j + 1] = C[j + 2] = 0; LC.fill(0, l, l + 6); continue; }
      alive++;
      this.life[i] -= dt;
      this.v[j + 1] -= 1000 * s * dt;
      const d = Math.exp(-0.9 * dt); this.v[j] *= d; this.v[j + 1] *= d; this.v[j + 2] *= d;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      const r = 1.6 * k, g = (0.45 + 0.55 * k) * 1.4 * k, b = (0.08 + 0.9 * k * k) * 1.2 * k;
      P[j] = this.p[j]; P[j + 1] = this.p[j + 1]; P[j + 2] = this.p[j + 2];
      C[j] = r; C[j + 1] = g; C[j + 2] = b;
      L[l] = this.p[j]; L[l + 1] = this.p[j + 1]; L[l + 2] = this.p[j + 2];
      L[l + 3] = this.p[j] - this.v[j] * .034; L[l + 4] = this.p[j + 1] - this.v[j + 1] * .034; L[l + 5] = this.p[j + 2] - this.v[j + 2] * .034;
      LC[l] = r; LC[l + 1] = g; LC[l + 2] = b; LC[l + 3] = r * .12; LC[l + 4] = g * .12; LC[l + 5] = b * .12;
    }
    this.pa.needsUpdate = this.ca.needsUpdate = this.la.needsUpdate = this.lc.needsUpdate = true;
    if (!alive) this.quiet = true;
  }
}

/* ------------------------------------------------------------ 무대 */
class OpenScene implements Runner {
  scene = new Scene();
  cam = new PerspectiveCamera(FOV, 800 / 1280, 10, 20000);
  private rays = makeRays();
  private bok = makeBokeh(80);
  private conf: Confetti;
  private sparks: Sparks;
  private group = new Group();
  private ticket: Mesh; private floor: Mesh;
  private ph: CanvasTexture;
  private tickU = {
    map: { value: null as Texture | null }, uC: { value: 0 }, uR: { value: 42 }, uPhi: { value: 2.15 }, uW: { value: 560 }, uK: { value: 1 },
    uBack: { value: new Color('#CDBB98') }, uL: { value: new Vector3(-.35, .55, .75).normalize() }, uOpacity: { value: 1 },
    uSeam: { value: 0 }, uTime: { value: 0 },
  };
  private floorU = {
    map: { value: null as Texture | null }, hmap: { value: null as Texture | null }, uTex: { value: new Vector2(.002, .004) },
    uFold: { value: 0 }, uW: { value: 560 }, uH: { value: 298 }, uLeak: { value: 0 }, uFoil: { value: 0 }, uTime: { value: 0 },
    uK: { value: 1 }, uSk: { value: new Vector2(1, 0) }, uGap: { value: 58.8 }, uMetal: { value: new Color('#D9B45C') }, uL: { value: new Vector3(-.45, .5, .75).normalize() },
  };
  /** 구운 재료를 쓴다(lib/fxSwitch.ts) — 재질을 만들 때 정해지고 도중에 안 바뀐다 */
  private bake = bakeOn();
  private bakeU = {
    pmap: { value: null as Texture | null }, uPap: { value: new Vector2(PAPER_REPEAT, PAPER_REPEAT / 1.877) },
    bmap: { value: null as Texture | null }, mcap: { value: null as Texture | null },
    uBox: { value: new Vector4(0, 0, 1, 1) }, uTilt: { value: new Vector2() },
  };
  /** 2단계(카운터 바닥 · 종이 말림 · 테마 입자) — 재질을 만들 때 정해지고 도중에 안 바뀐다 */
  private desk = deskOn();
  private plane: DeskPlane | null = null;
  private dust: Dust | null = null;
  private kind: 'spark' | 'paper' | 'pearl' = 'spark';
  private bow = { value: 0 }; private even = { value: 0 };
  /** 표의 두 그물 — 밀어 여는 동안은 가로로 촘촘하게, 모서리가 들릴 때는 비스듬한 선이 계단지지 않게 사방으로 */
  private pushGeo: PlaneGeometry | null = null; private liftGeo: PlaneGeometry | null = null;
  /** 판에서 들려 올라오는 중 — 앉을 때까지 손을 받지 않는다 */
  private flying = false; private veiled = false;
  private tile3 = new Vector3(); private tileS = 1; private tileTex: Texture | null = null; private bigTex: Texture | null = null;
  private drop = new Mesh(new PlaneGeometry(1, 1), dropMat());
  private curlU = { uLen: { value: 74 }, uDroop: { value: .3 }, uAx: { value: new Vector2(1, 0) } };
  private curl: Curl = { bulge: 0, far: 0, top: 0 };
  /** 손가락 높이(-1 아래 ~ 1 위) — 잡은 쪽이 앞서 넘어간다. skew 는 따라가는 지금 각도 */
  private lean = 0; private skew = 0; private flex = 0; private deskOp = 0;
  private tex: Texture[] = [];
  private floorTex: Texture[] = [];
  private warming: Promise<unknown> | null = null;
  private opts: OpenOpts | null = null;
  private T: TierDef = TIER.A;
  private token = 0; private nextM = 0;
  private live = false;
  /** 쪽지 · 색종이를 결과 장면에 빌려준 동안(flip.ts) — 돌려받을 때까지 그림을 버리지 않는다 */
  private out = false;
  /** 바닥(결과)이 준비됐다 — 그전에는 손잡이를 못 민다 */
  ready = false;
  private TW = 0; private TH = 0; private s = 1; private ratio = 2;
  private at = new Vector3();
  private off = { x: 0, y: 0 };
  /** 돌아 나온 카드가 멈춘 자리(3D 좌표)와 그때 크기(표 폭 대비) — 없으면 제자리에서 시작 */
  private from3: Vector3 | null = null; private s0 = .88;
  private shownN = 0;
  /** 들어오는 동작의 시간 — 프레임마다 쌓는다(한 프레임이 길게 멈춰도 건너뛰지 않게) */
  private it = 0;
  /** 표 끝 들썩임 — 켠 때부터 PEEK_EVERY 마다 */
  private peek = false; private peekT0 = 0;
  /** 연 정도(0~1) — c 는 지금, target 은 가려는 곳 */
  private c = 0; private target = 0;
  private speed = 0; private acc = 0; private tension = 0; private hb = 0;
  private done = false; private ft = 0; private sent = false; private locked = false;
  private t0 = 0; private zoom = 1; private look = new Vector3(); private shake = 0; private punch = 0;
  private auto: { k: [number, number][]; t0: number; first: boolean } | null = null;
  private letterL = new Vector3(); private letterW = new Vector3(); private v = new Vector3();
  private rayK = 1; private bokK = 1;
  private beat = 0;
  private plainRay = new Color(PLAIN_RAY); private plainBok = new Color(PLAIN_BOKEH);
  private tierRay = new Color(PLAIN_RAY); private tierBok = new Color(PLAIN_BOKEH);
  private reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private gl: Gl) {
    this.scene.environment = gl.env;
    this.scene.add(this.rays.mesh, this.bok.pts);
    // 조명은 색종이만 받는다(표와 바닥은 셰이더가 직접 빛을 계산한다)
    this.scene.add(new AmbientLight(0xffffff, .7));
    const dl = new DirectionalLight(0xfff0dc, 2.7); dl.position.set(-400, 600, 900); this.scene.add(dl);

    const dot = document.createElement('canvas'); dot.width = dot.height = 1;
    this.ph = new CanvasTexture(dot);
    this.tickU.map.value = this.ph; this.floorU.map.value = this.ph; this.floorU.hmap.value = this.ph;
    this.bakeU.bmap.value = this.bakeU.pmap.value = this.bakeU.mcap.value = this.ph;
    const bu = this.bakeU, extra: Record<string, { value: unknown }> = this.bake ? { pmap: bu.pmap, uPap: bu.uPap } : {};

    this.ticket = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      uniforms: { ...this.tickU, ...extra, ...(this.desk ? { ...this.curlU, uBow: this.bow, uEven: this.even } : {}) }, vertexShader: TICKET_VS, fragmentShader: TICKET_FS, side: DoubleSide, transparent: true,
      defines: { ...(this.bake ? { BAKE: 1 } : {}), ...(this.desk ? { DESK: 1 } : {}), GRAIN: this.desk ? '0.28' : '0.7' },
    }));
    this.ticket.renderOrder = 2;
    /*
     * 바닥과 표는 깊이가 아니라 그리는 순서로 가린다(바닥 → 표).
     * 둘은 3px 차이로 겹쳐 있는데, 깊이 버퍼가 16비트인 기기(소프트웨어 렌더 · 일부 태블릿)에서는
     * 그 차이를 못 가려 픽셀마다 앞뒤가 뒤집힌다 — 표 위에 흰 세로 줄무늬가 생기던 원인.
     * 바닥은 깊이를 남기지 않는다. 새는 빛은 바닥 셰이더 안에서 그린다(FLOOR_FS 의 spill)
     */
    this.floor = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      uniforms: this.bake ? { ...this.floorU, ...bu } : this.floorU, vertexShader: VS_UV,
      fragmentShader: this.bake ? FLOOR2_FS : FLOOR_FS, transparent: true, depthWrite: false,
    }));
    this.floor.renderOrder = 1;
    this.group.add(this.floor, this.ticket);
    this.group.visible = false;
    this.scene.add(this.group);

    this.sparks = new Sparks(this.scene, 700);
    this.conf = new Confetti(this.scene, 560);
    this.drop.renderOrder = -2; this.drop.frustumCulled = false; this.drop.visible = false;
    this.scene.add(this.drop);
    if (this.desk) {
      this.plane = new DeskPlane(this.scene, this.ph);
      this.dust = new Dust(this.scene, 420);
      this.conf.front = -40;
    }
  }

  /** 다 구웠다 — 이때부터는 누르자마자 표를 띄울 수 있다 */
  warmed = false;
  /** 셰이더를 미리 굽는다 — 상품 목록 · 티켓 고르기 동안 불러 둔다 */
  warm() {
    if (!this.warming) this.warming = (async () => {
      if (this.bake) {
        await loadBake();
        this.bakeU.pmap.value = paperTex(); this.bakeU.mcap.value = metalTex('gold');
      }
      await this.gl.compile(this.scene, this.cam);
      this.warmed = true;
    })();
    return this.warming;
  }

  /** 개봉 화면이 열릴 때 — 표 겉면을 그려 얹고 돌기 시작한다. 바닥은 결과가 오면 setResult 로 */
  async play(o: OpenOpts) {
    if (!this.gl.ok) throw new Error('webgl');
    const my = ++this.token;
    reclaim();
    this.gl.halt(this); this.release();
    this.opts = o;
    this.ratio = o.art.photo?.ratio ?? 2;
    this.TW = 0;
    // 판에서 들어 올릴 때는 투명하게 시작한다 — 뒤의 판이 그대로 보인다
    this.gl.attach(o.host, o.tile ? 0 : 1);

    const a = o.art;
    // 겉면은 판에서 돌아 나오는 동안 그려 둔 것을 그대로 쓴다 — 카드와 3D 표가 같은 그림이고, 여기서 그리는 시간도 없다
    const [face, small] = await Promise.all([ticketFace(a, o.ticket), o.tile ? tileFace(a, o.ticket, o.tile.css) : null]);
    if (my !== this.token) return;
    const tt = new CanvasTexture(face);
    tt.colorSpace = SRGBColorSpace; tt.anisotropy = 8;
    this.tex = [tt];
    this.bigTex = tt; this.tileTex = null;
    if (small) {
      const st = new CanvasTexture(small);
      st.colorSpace = SRGBColorSpace; st.anisotropy = 8;
      this.tex.push(st); this.tileTex = st;
    }
    this.flying = !!o.tile; this.veiled = !!o.tile; this.gl0 = 0; this.sparks.show(!o.tile);
    this.floor.visible = !this.flying; this.drop.visible = false; this.bow.value = this.even.value = 0;
    this.tickU.map.value = this.tileTex ?? tt;
    // 말려 올라간 뒷면 — 사진 판은 크라프트지, 그 밖은 종이색 그대로
    this.tickU.uBack.value.set(a.photo ? (a.photo.back ?? '#CDBB98') : a.pap);

    this.c = 0; this.target = 0; this.speed = 0; this.acc = 0; this.tension = 0; this.hb = 0;
    this.done = false; this.ft = 0; this.sent = false; this.locked = false; this.auto = null; this.ready = false;
    this.zoom = 1; this.look.set(0, 0, 0); this.shake = 0; this.punch = 0;
    this.from3 = null; this.s0 = .88; this.shownN = 0; this.it = 0; this.peek = false;
    this.ticket.position.set(0, 0, 0); this.ticket.rotation.set(0, 0, 0); this.tickU.uOpacity.value = 1;
    this.floor.position.set(0, 0, -3); this.floor.scale.setScalar(1); this.floorU.uFoil.value = 0;
    this.group.rotation.set(0, 0, 0); this.group.scale.setScalar(1);
    this.rays.u.uAmp.value = 0; this.bok.u.uAmp.value = 0;
    this.rays.u.uCol.value.set(PLAIN_RAY); this.bok.u.uCol.value.set(PLAIN_BOKEH);
    // 밝은 바닥에 빛줄기를 더하면 화면이 하얗게 날아간다
    this.rayK = o.dark ? 1 : this.desk ? .1 : .45; this.bokK = o.dark ? 1 : 0;
    this.scene.environment = o.dark ? this.gl.env : this.gl.envLight;
    this.sparks.clear(); this.conf.parkAll();
    this.lean = this.skew = this.flex = this.deskOp = 0;
    this.kind = dustOf(a);
    if (this.dust) {
      this.dust.clear();
      if (this.kind === 'pearl') this.dust.set(true, '#F6DDD4', '#D9A39B');
      else this.dust.set(false, a.photo ? '#EADBB9' : a.pap, a.photo?.back ?? '#B79A6C');
    }
    this.plane?.set(deskOf(a), o.dark, (x) => this.gl.r.initTexture(x));

    this.gl.r.initTexture(tt);
    if (this.tileTex) this.gl.r.initTexture(this.tileTex);
    await this.warm();
    if (my !== this.token) return;
    this.group.visible = true;
    this.live = true;
    this.t0 = performance.now() / 1000;
    this.gl.run(this);
  }

  /** 결과가 왔다 — 바닥에 등급 쪽지를 깔고 등급 글자를 양각으로 숨긴다 */
  setResult(grade: string, tier: Tier, slip: SlipInfo) {
    if (!this.opts) return;
    // 구운 글자는 고르는 동안 받아 둔다(primeSlips). 아직이면 받고 나서 깐다 — 그동안 손잡이는 잠겨 있다
    if (this.bake && !bakedReady(grade)) {
      const my = this.token;
      loadBake([grade]).then(() => { if (my === this.token) this.setResult(grade, tier, slip); });
      return;
    }
    this.T = TIER[tier];
    const map = new CanvasTexture(slipCanvas(grade, slip, false, this.ratio));
    map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
    const H = Math.round(SLIP_W / this.ratio), L = this.bake ? bakedAt(H) : letterAt(H);
    let hmap: Texture;
    if (this.bake) {
      hmap = letterTex(grade);
      this.bakeU.bmap.value = hmap; this.bakeU.mcap.value = metalTex(metalOf(grade));
      this.bakeU.uBox.value.set((L.x - L.size / 2) / SLIP_W, 1 - (L.y + L.size / 2) / H, SLIP_W / L.size, H / L.size);
      this.bakeU.uPap.value.set(PAPER_REPEAT, PAPER_REPEAT / this.ratio);
    } else {
      const hc = letterHeight(grade, this.ratio);
      hmap = new CanvasTexture(hc);
      this.floorU.hmap.value = hmap;
      this.floorU.uTex.value.set(2.2 / hc.width, 2.2 / hc.height);
    }
    this.floorTex.forEach((t) => t.dispose());
    this.floorTex = [map, hmap];
    this.floorU.map.value = map;
    // 글자에 차오르는 박은 그 표의 등급 금속 — 피날레여도 D 는 은이다(결과 카드 뒷면 쪽지와 같은 색)
    this.floorU.uMetal.value.set(TIER[tierOf(grade, false)].metal);
    // 빛 색은 여기서 바꾸지 않는다 — 다 열리기 전에 등급이 새지 않게(fin 에서 바꾼다)
    this.conf.setTier(this.T);
    // 글자 가운데 — 쪽지 위의 비율로 들고 있다가 표 크기가 정해지면 좌표로 바꾼다
    this.letterL.set(L.x / SLIP_W, 1 - L.y / H, 0);
    this.gl.r.initTexture(map); this.gl.r.initTexture(hmap);
    this.ready = true;
  }

  /** 지금 연 정도(0~1) — 손잡이를 다시 잡을 때 여기서부터 잇는다 */
  get progress() { return this.c; }

  /**
   * 손잡이 없는 판 — 아무도 안 만지면 표 왼쪽 끝이 가끔 살짝 들렸다 내려앉는다. "넘기는 물건"이라는 표시.
   * 들리는 만큼은 쪽지 왼쪽 여백이라 등급은 안 보인다(등급 글자는 오른쪽 끝). 손이 닿으면 끈다
   */
  setPeek(on: boolean) {
    if (on === this.peek) return;
    this.peek = on;
    if (on) this.peekT0 = performance.now() / 1000 + .6;
  }

  /** 손으로 민다 — 연 정도(0~1). OPEN_AT 을 넘으면 나머지는 저절로 열린다 */
  setTarget(p: number) {
    if (!this.live || !this.ready || this.locked || this.done || this.flying) return;
    this.target = c01(p);
  }

  /** 손가락 높이 — 표 가운데에서 위(1) 아래(-1). 잡은 쪽이 먼저 젖혀진다 */
  setLean(v: number) { this.lean = Math.max(-1, Math.min(1, v)); }

  /** 버튼 · 방치 — slow 면 쪼듯이 천천히, 아니면 단숨에 */
  autoOpen(slow: boolean) {
    if (!this.live || !this.ready || this.done || this.flying) return;
    this.locked = true;
    const cur = this.c;
    if (!slow) { this.auto = { k: [[0, cur], [Math.max(250, 550 * (1 - cur)), 1]], t0: performance.now() / 1000, first: true }; return; }
    let j = SQUEEZE.findIndex(([, v]) => v > cur + .004);
    if (j < 1) j = 1;
    this.auto = { k: [[SQUEEZE[j - 1][0], cur] as [number, number]].concat(SQUEEZE.slice(j)),
      t0: performance.now() / 1000, first: j === 1 };
  }
  private autoAt(t: number) {
    const a = this.auto!, K = a.k, last = K.length - 1;
    const e = (t - a.t0) * 1000 + K[0][0];
    let i = 0;
    while (i < last - 1 && e > K[i + 1][0]) i++;
    const [ta, va] = K[i], [tb, vb] = K[i + 1];
    let k = c01((e - ta) / (tb - ta));
    k = i === 0 && a.first ? eOutCubic(k) : i === last - 1 ? k * k * k : k;
    return va + (vb - va) * k;
  }

  /**
   * 개봉 화면을 떠날 때 — 이번 판 그림을 돌려준다. 렌더러와 재질은 남긴다.
   * 다 열고 떠나면 결과 화면이 곧 같은 캔버스를 이어받으므로 캔버스는 붙여 둔다(빈 판이 번쩍이지 않게)
   */
  stop() {
    this.token++;
    const host = this.opts?.host;
    this.gl.release(this, this.done);
    if (this.sent && flipOn()) this.lendSlip();
    // 겉면을 그리는 중(run 전)에 떠나면 release 가 못 떼므로 여기서 뗀다
    if (host && !this.done) this.gl.drop(host);
    this.release();
    this.opts = null;
  }
  private release() {
    this.live = false; this.ready = false;
    this.group.visible = false; this.drop.visible = false; this.flying = false;
    this.tickU.map.value = this.ph; this.tileTex = this.bigTex = null;
    this.tex.forEach((t) => t.dispose()); this.tex = [];
    if (!this.out) this.dropSlip();
    this.sparks.clear(); this.dust?.clear(); this.plane?.off();
  }
  private dropSlip() {
    this.floorU.map.value = this.ph; this.floorU.hmap.value = this.ph; this.bakeU.bmap.value = this.ph;
    this.floorTex.forEach((t) => t.dispose()); this.floorTex = [];
    this.conf.parkAll();
  }
  /** 다 열린 쪽지를 지금 보이는 자리 그대로 결과 장면에 넘긴다 */
  private lendSlip() {
    const f = this.floor, C = this.conf, front = C.front;
    this.group.updateMatrixWorld(true);
    const at = f.getWorldPosition(new Vector3()), rx = this.group.rotation.x, k = f.scale.x;
    this.out = true;
    C.rainTarget = 0;
    for (const o of [f, C.foil, C.paper, this.bok.pts]) o.removeFromParent();
    this.bok.pts.visible = true;
    f.position.copy(at); f.rotation.set(rx, 0, 0); f.scale.setScalar(k);
    lend({
      slip: f, w: this.TW * .985, h: this.TH * .985, tilt: this.bakeU.uTilt.value, time: this.floorU.uTime,
      ray: this.rays.u.uAmp.value, conf: C, bok: this.bok,
      give: () => {
        this.out = false;
        for (const o of [f, C.foil, C.paper, this.bok.pts]) o.removeFromParent();
        f.rotation.set(0, 0, 0); f.scale.setScalar(1); f.position.set(0, 0, -3); f.visible = true;
        this.group.add(f);
        C.front = front; C.foil.visible = C.paper.visible = true;
        this.scene.add(C.foil, C.paper, this.bok.pts);
        this.bok.u.uAmp.value = 0; this.bok.pts.visible = true;
        this.dropSlip();
      },
    });
  }

  resize() {
    const g = this.gl;
    g.fitCam(this.cam);
    const big = Math.max(g.W, g.H) * 3;
    this.rays.mesh.scale.set(big, big, 1);
    this.bok.u.uBox.value.set(g.W * .95, g.H * .7, 1300);
    this.conf.W = g.W; this.conf.H = g.H; this.conf.D = g.D;
    this.measure();
  }
  lighten() { this.conf.rainTarget = Math.round(this.conf.rainTarget * .6); }
  lost() { this.live = false; this.opts?.lost?.(); }

  /** 글자 층에 비워 둔 표 자리를 재서 3D 좌표로 옮긴다. 표 폭이 바뀌면 판을 다시 짠다 */
  private measure() {
    const o = this.opts; if (!o) return;
    const c = this.gl.canvas.getBoundingClientRect();
    const b = o.slot.getBoundingClientRect();
    const l = o.layer.getBoundingClientRect();
    this.at.set(b.left + b.width / 2 - c.left - c.width / 2, c.top + c.height / 2 - (b.top + b.height / 2), 0);
    this.off.x = c.left - l.left; this.off.y = c.top - l.top;
    const TW = Math.round(b.width);
    if (TW > 40 && Math.abs(TW - this.TW) > 1) this.size(TW);
    // 돌아 나온 카드가 멈춘 자리 — 같은 화면 좌표를 3D 로(z=0 평면은 3D 1 = CSS 1px)
    if (o.from && this.TW) {
      if (!this.from3) this.from3 = new Vector3();
      this.from3.set(o.from.x - c.left - c.width / 2, c.top + c.height / 2 - o.from.y, 0);
      this.s0 = o.from.w / this.TW;
    }
    if (o.tile && this.TW) {
      this.tile3.set(o.tile.x - c.left - c.width / 2, c.top + c.height / 2 - o.tile.y, 0);
      this.tileS = o.tile.w / this.TW;
    }
    this.group.position.copy(this.at);
    this.rays.mesh.position.set(this.at.x, this.at.y, -480);
    if (this.plane) {
      this.plane.mesh.position.set(this.at.x, this.at.y, 0);
      if (this.TW) this.plane.size(this.TW * .985, this.TH * .97, c.width, c.height);
    }
  }
  private size(TW: number) {
    this.TW = TW; this.TH = TW / this.ratio; this.s = TW / 560;
    const s = this.s, TH = this.TH;
    const swap = (m: Mesh, g: BufferGeometry) => { m.geometry.dispose(); m.geometry = g; };
    this.pushGeo?.dispose(); this.liftGeo?.dispose();
    this.pushGeo = new PlaneGeometry(TW, TH, 180, this.desk ? 10 : 2);
    this.liftGeo = this.opts?.tile ? new PlaneGeometry(TW, TH, 96, 52) : null;
    if (this.ticket.geometry !== this.pushGeo) this.ticket.geometry.dispose();
    this.ticket.geometry = this.flying && this.liftGeo ? this.liftGeo : this.pushGeo;
    // 바닥은 표보다 살짝 작게 — 사진 원판의 들쭉날쭉한 가장자리 밖으로 비어져 나오지 않게
    swap(this.floor, new PlaneGeometry(TW * .985, TH * .985));
    this.tickU.uW.value = TW; this.tickU.uR.value = 42 * s; this.tickU.uK.value = s;
    this.floorU.uW.value = TW * .985; this.floorU.uH.value = TH * .985; this.floorU.uK.value = s;
    this.floorU.uGap.value = 42 * 1.4 * s;
  }

  update(dt: number, t: number) {
    const o = this.opts;
    if (!this.live || !o || !this.TW) return;
    const T = this.T, TW = this.TW, TH = this.TH, s = this.s;
    const lt = t - this.t0;
    // 처음 몇 초는 글자 층이 자리 잡는 중일 수 있다(글꼴) — 자리를 계속 다시 잰다
    // 프레임마다 재면 배치 계산이 매번 다시 돈다 — 들어오는 0.3초만 매번, 그 뒤로는 0.1초마다
    if (lt < .3 || (lt < 2.5 && t >= this.nextM)) { this.nextM = t + .1; this.measure(); }
    // 둘째 프레임 — 첫 그림이 화면에 올라왔다. 돌아 나온 카드를 걷어도 된다
    if (++this.shownN === 2) o.shown?.();
    // 들어오는 동작은 프레임마다 쌓은 시간으로 간다 — 태블릿에서 한 프레임이 길게 멈춰도 표가 건너뛰지 않고 이어서 간다
    this.it += Math.min(dt, 1 / 30);
    this.rays.u.uTime.value = t; this.bok.u.uTime.value = t; this.bok.u.uScale.value = this.gl.uScale;
    this.floorU.uTime.value = t; this.sparks.u.uScale.value = this.gl.uScale;

    // 손 · 자동 열기 — 넘을 선을 넘으면 나머지는 저절로
    if (this.auto) this.target = this.autoAt(t);
    else if (this.peek && this.ready && !this.locked && !this.done && !this.flying) {
      // 사인 제곱 — 천천히 들렸다 천천히 내려앉는다
      const e = t - this.peekT0, u = e % PEEK_EVERY;
      this.target = e > 0 && u < PEEK_FOR ? PEEK * Math.pow(Math.sin(Math.PI * u / PEEK_FOR), 2) : 0;
    }
    if (!this.done && this.target >= OPEN_AT) { this.locked = true; if (!this.auto) this.target = 1; }
    const prev = this.c;
    this.c += (this.target - this.c) * Math.min(1, dt * 16);
    if (Math.abs(this.target - this.c) < .0005) this.c = this.target;
    const sp = dt > 0 ? Math.abs(this.c - prev) * TW / dt : 0;
    this.speed += (sp - this.speed) * Math.min(1, dt * 8);
    const p = this.c, cx = p * TW;
    // 바닥은 표보다 0.75% 안쪽에서 시작한다 — 접히는 자리를 바닥 좌표로 옮긴다
    this.tickU.uC.value = cx; this.floorU.uFold.value = cx - TW * .0075;
    if (this.desk) this.bendPaper(dt, t);

    // 글자 구간에 들어서면 숨을 죽인다
    this.tension += ((this.done ? 0 : sstep(.42, .86, p)) - this.tension) * Math.min(1, dt * 5);
    const k = this.tension;

    if (this.flying) this.fly(o);
    else if (!this.done) {
      // 들어올 때 — 판에서 뽑혀 나온 표가 탁자에 눕는다.
      // 돌아 나온 카드 자리에서 시작하면 카드가 걷히는 동안(FROM_HOLD) 그대로 있다가 제자리로 간다
      const ki = o.tile ? 1 : eOutCubic(c01((this.from3 ? this.it - FROM_HOLD : this.it) / .6));
      // 두근거림 — 글자에 가까울수록 빨라진다. 첫 박(0.1) · 둘째 박(0.28)을 지나면 소리에 알린다
      const ph0 = this.hb % 1;
      this.hb += dt * (1 + 1.9 * k);
      const ph = this.hb % 1;
      const crossed = (a: number) => (ph >= ph0 ? ph0 < a && a <= ph : a > ph0 || a <= ph);
      this.beat = crossed(.1) ? k : crossed(.28) ? .55 * k : 0;
      const beat = Math.exp(-Math.pow((ph - .1) * 22, 2)) + .55 * Math.exp(-Math.pow((ph - .28) * 22, 2));
      this.group.rotation.x = -.24 * ki;
      const s0 = this.from3 ? this.s0 : .88;
      this.group.scale.setScalar((s0 + (1 - s0) * ki) * (1 + (this.reduce ? 0 : .016) * k * beat));
      if (this.from3 && ki < 1) this.group.position.lerpVectors(this.from3, this.at, ki);
      if (this.plane) this.plane.u.uLift.value = 150 * s * (1 - ki) * (1 - ki) + 5 * s;
    } else {
      this.ft += dt;
      const k1 = c01(this.ft / .7);
      this.ticket.position.set(420 * s * eIn(k1), 140 * s * k1, 760 * s * eIn(k1));
      this.ticket.rotation.z = -.4 * k1;
      this.tickU.uOpacity.value = 1 - k1;
      // 다 열리면 글자가 등급 금속으로 차오르고 쪽지가 앞으로 나온다
      const k2 = c01((this.ft - .05) / .85);
      this.floor.position.z = -3 + 90 * s * eOutBack(k2);
      this.floor.scale.setScalar(1 + .08 * eOutBack(k2));
      this.floorU.uFoil.value = eOutCubic(c01((this.ft - .1) / .55));
      this.group.rotation.x = -.24 * (1 - eOutCubic(k2)) + (k2 >= 1 ? Math.sin(this.ft * .9) * .035 : 0);
      this.group.scale.setScalar(1);
      if (this.plane) this.plane.u.uLift.value = 5 * s + Math.max(0, 95 * s * eOutBack(k2));
      this.floor.position.y = k2 >= 1 ? Math.sin(this.ft * 1.3) * 5 : 0;
      this.rays.u.uAmp.value = T.rayAmp * eOutCubic(k2) * this.rayK;
      this.bok.u.uAmp.value = .6 * eOutCubic(k2) * this.bokK;
      const kc = c01(this.ft / .35);
      this.rays.u.uCol.value.copy(this.plainRay).lerp(this.tierRay, kc);
      this.bok.u.uCol.value.copy(this.plainBok).lerp(this.tierBok, kc);
      if (!this.sent && this.ft >= HOLD) { this.sent = true; o.done(); }
    }
    // 쪽지가 기울면 박에 비친 빛이 글자를 타고 흐른다
    if (this.bake) this.bakeU.uTilt.value.set(Math.sin(t * .8) * .06, this.group.rotation.x * .9);
    this.group.updateMatrixWorld(true);
    this.letterW.set((this.letterL.x - .5) * TW, (this.letterL.y - .5) * TH, 0);
    this.group.localToWorld(this.letterW);
    this.zoom = 1 + .2 * k;
    this.look.set(this.letterW.x * .8 * k, this.letterW.y * .8 * k, 0);

    const live = cx > 2 && cx < TW - 2 && !this.done;
    // 새 화면의 밝은 판은 새는 빛을 줄인다 — 흰 쪽지 위에서 글자를 하얗게 지운다
    this.floorU.uLeak.value = live ? (.7 + Math.min(1, this.speed / (500 * s)) + 1.1 * k) * (this.desk && !o.dark ? .5 : 1) : 0;
    // 빨리 밀수록, 글자 구간일수록 빛줄기가 밝아진다
    this.tickU.uSeam.value = live ? .5 + Math.min(1.1, this.speed / (600 * s)) + .5 * k : 0;
    this.tickU.uTime.value = t;
    if (!this.done) {
      // 처음 뜰 때는 빛줄기 · 빛 망울이 0.5초에 걸쳐 차오른다 — 첫 프레임에 확 켜지지 않게
      const glow = eOutCubic(c01((o.tile ? this.it - .86 : this.it) / .5));
      this.rays.u.uAmp.value = (.08 + p * .3) * (1 - .85 * k) * this.rayK * glow;
      this.bok.u.uAmp.value = (.35 + p * .3) * (1 - .7 * k) * this.bokK * glow;
    }

    if (this.plane) {
      const P = this.plane.u;
      // 새 화면에서는 열기 전에 빛줄기를 쓰지 않는다 — 탁자 위에 놓인 표에는 등불 하나면 된다. 다 열리는 순간에만 터진다
      if (!this.done) this.rays.u.uAmp.value = 0;
      // 바닥은 표가 내려앉는 동안 나타나고, 결과 화면으로 넘어가기 직전에 걷힌다(다음 화면에는 바닥이 없다)
      const want = !this.plane.ready || this.veiled && this.gl0 < .3 ? 0 : this.done ? 1 - sstep(HOLD - .55, HOLD - .05, this.ft) : 1;
      this.deskOp = this.done ? Math.min(this.deskOp, want) : Math.min(want, this.deskOp + dt / .45);
      P.uOp.value = this.deskOp; P.uHush.value = o.dark ? k : 0;
      P.uLeak.value = this.floorU.uLeak.value; P.uFold.value = cx - TW / 2;
      this.plane.mesh.rotation.x = -.24;
      // 세기가 0이면 그리지 않는다 — 안 보여도 화면 전체를 한 번 칠하는 값이 든다
      this.rays.mesh.visible = this.rays.u.uAmp.value > .002; this.bok.pts.visible = this.bok.u.uAmp.value > .002;
    }
    // 투명한 캔버스에 더하기로 그리면 그 자리가 까맣게 막힌다 — 바탕이 다 찰 때까지 쉰다
    if (this.veiled) this.rays.mesh.visible = this.bok.pts.visible = false;

    // 찢기는 선에서 불꽃 — 빨리 밀수록 많이 튀고, 천천히 쪼면 잦아든다. 표 끝이 혼자 들썩일 때(peek)는 튀지 않는다
    if (live && !this.peek) {
      this.acc += dt * (22 + Math.min(700, this.speed * 1.1 / s)) * (this.gl.lite ? .6 : 1) * (this.reduce ? .4 : 1);
      while (this.acc >= 1) {
        this.acc -= 1;
        const y = rnd(-TH / 2, TH / 2);
        this.v.set(cx - TW / 2 - y * Math.tan(this.skew), y, 4); this.group.localToWorld(this.v);
        const f = (.6 + Math.min(1.2, this.speed / (500 * s))) * s;
        if (this.kind === 'spark') this.sparks.emit(this.v.x, this.v.y, this.v.z, rnd(-520, 60) * f, rnd(-120, 600) * f, rnd(120, 520) * f, rnd(.3, .85));
        // 가루 · 펄은 불티의 절반만 — 하나하나가 눈에 보이는 알이다
        else if (Math.random() < .5) {
          const w = this.kind === 'pearl' ? .7 : 1;
          this.dust?.emit(this.v.x, this.v.y, this.v.z, rnd(-460, 40) * f * w, rnd(-160, 420) * f * w, rnd(60, 380) * f * w, rnd(.7, 1.6), s);
        }
      }
    }
    this.sparks.update(dt, s);
    if (this.dust) { this.dust.u.uScale.value = this.gl.uScale; this.dust.update(dt, t, s); }
    this.conf.update(dt, t);
    if (!this.done && this.target >= .999 && this.c >= .995) this.fin();

    // 카메라 — 숨 쉬듯 흔들리고, 글자 구간에서는 글자 쪽으로 다가간다
    const cp = this.cam.position;
    const sway = o.tile ? c01((this.it - .3) / 1.2) : 1;
    cp.set(this.look.x + Math.sin(t * .31) * 24 * sway, this.look.y + Math.sin(t * .23) * 16 * sway, this.gl.D * (1 + this.punch * .08) / this.zoom);
    if (this.shake > 0) {
      cp.x += (Math.random() - .5) * 34 * this.shake; cp.y += (Math.random() - .5) * 34 * this.shake;
      this.shake = Math.max(0, this.shake - dt * 1.4);
    }
    this.punch = Math.max(0, this.punch - dt * 1.7);
    this.cam.lookAt(this.look);
    this.cam.updateMatrixWorld();

    // 글자 층 — 손잡이는 찢기는 선을 따라가고, 어둠은 글자를 비켜 간다
    const g = this.gl;
    this.v.set(cx - TW / 2, 0, 1); this.group.localToWorld(this.v); this.v.project(this.cam);
    const x = (this.v.x * .5 + .5) * g.W + this.off.x, y = (-this.v.y * .5 + .5) * g.H + this.off.y;
    this.v.copy(this.letterW).project(this.cam);
    const lx = (this.v.x * .5 + .5) * g.W + this.off.x, ly = (-this.v.y * .5 + .5) * g.H + this.off.y;
    o.frame({ x, y, lx, ly, p, k, beat: this.done || this.flying ? 0 : this.beat, done: this.done, fly: this.flying });
    this.beat = 0;
  }

  /** 바탕이 찬 정도(0~1) — 바닥은 판이 가려지기 시작한 뒤에 나타난다 */
  private gl0 = 0;
  /** 고른 칸에서 들려 올라와 개봉 자리로 — 움직임은 lift.ts */
  private fly(o: OpenOpts) {
    const G = this.group, s = this.s, TW = this.TW, TH = this.TH, P = liftAt(this.it - .04, this.reduce);
    const k = this.tileS + (1 - this.tileS) * P.go, z = 330 * s * P.up;
    G.position.lerpVectors(this.tile3, this.at, P.go); G.position.z = z;
    G.scale.setScalar(k);
    // 3D 판에서 이미 기울어 떠 있던 표는 그 자세에서 시작한다
    const b = 1 - P.go, t0 = o.tile;
    G.rotation.set(-.24 * P.go + (t0?.rx ?? 0) * b, -P.spin, P.roll + (t0?.rz ?? 0) * b);
    this.tickU.uC.value = peelLine(P.peel * TW, TW, TH, this.curlU.uAx.value);
    this.tickU.uPhi.value = 1.3; this.curlU.uLen.value = 150 * s; this.curlU.uDroop.value = 0;
    this.bow.value = .2 * P.bow; this.even.value = (o.dark ? .35 : .88) * (1 - P.go ** 5);
    // 뒷면이 보이는 사이에 칸 그림을 큰 표 그림으로 바꾼다(돌지 않으면 가는 길 가운데에서)
    if (this.bigTex && (this.reduce ? P.go > .5 : P.spin > Math.PI)) this.tickU.map.value = this.bigTex;
    // 판 위의 그늘 — 뜬 만큼 아래로 비켜나고 번진다. 판이 가려지면 카운터 바닥의 그늘이 잇는다
    const m = this.drop, D = (m.material as ShaderMaterial).uniforms, h = z + P.peel * 60 * s + (t0?.h ?? 0) * b;
    m.visible = P.veil < 1;
    m.position.set(G.position.x + h * .1, G.position.y - h * .2 - 2, 0);
    D.uHalf.value.set(TW / 2 * k * Math.max(.12, Math.abs(Math.cos(P.spin))) * .97, TH / 2 * k * .97);
    D.uBlur.value = 5 + h * .22; D.uK.value = .6 / (1 + h / (190 * s)) * (1 - P.veil);
    if (this.plane) this.plane.u.uLift.value = 5 * s + z + 60 * s * (1 - P.go);
    this.gl0 = P.veil;
    this.gl.veil(P.veil);
    if (P.done) {
      this.flying = false; this.veiled = false; this.sparks.show(true); G.rotation.set(-.24, 0, 0); this.drop.visible = false; this.floor.visible = true;
      G.position.copy(this.at); this.bow.value = this.even.value = 0;
      if (this.pushGeo) this.ticket.geometry = this.pushGeo;
      this.bigTex && (this.tickU.map.value = this.bigTex);
      this.hb = 0;
      this.gl.veil(1);
      o.landed?.();
    }
  }

  /** 종이 말림 — 넘어갈수록 더 눕고, 빨리 밀면 뒤로 휘청인다. 손가락 높이만큼 접히는 선이 비스듬해진다 */
  private bendPaper(dt: number, t: number) {
    const s = this.s, TW = this.TW, p = this.c;
    // 시작과 끝에서는 반듯하다 — 끝까지 비스듬하면 한쪽 귀퉁이가 덜 열린 채 남는다
    const env = sstep(0, .1, p) * (1 - sstep(.84, .96, p));
    const lean = this.auto ? .45 * Math.sin(t * 1.3 + .6) : this.lean;
    this.skew += (-.2 * lean - this.skew) * Math.min(1, dt * 7);
    this.flex += (Math.min(1, this.speed / (900 * s)) - this.flex) * Math.min(1, dt * 6);
    const a = this.skew * env, cs = Math.cos(a), sn = Math.sin(a);
    const phi = 1.8 + .95 * sstep(0, .75, p) - .35 * this.flex + (this.reduce ? 0 : .03 * Math.sin(t * 2.1));
    const len = 42 * s * phi * (1 + .25 * p), droop = .3 + .25 * p;
    this.tickU.uPhi.value = phi; this.curlU.uLen.value = len; this.curlU.uDroop.value = droop;
    this.curlU.uAx.value.set(cs, sn);
    // 선은 표 가운데 높이에서 늘 cx 를 지난다 — 손잡이 · 화살표 자리가 그대로다
    this.tickU.uC.value = (p * TW - TW / 2) * cs + TW / 2;
    this.floorU.uSk.value.set(cs, sn);
    const c = curlShape(Math.max(.01, p * TW), TW, phi, len, droop, this.curl);
    this.floorU.uGap.value = c.bulge + 15 * s;
    if (this.plane) {
      const cx = p * TW - TW / 2, fly = this.done ? 1 - c01(this.ft / .35) : 1;
      this.plane.u.uFlap.value.set(cx - c.bulge, cx - c.far, c.top * .6, .42 * sstep(0, .08, p) * fly);
    }
  }

  /** 다 열렸다 — 표가 날아가고, 글자에 박이 차오르고, 불꽃과 색종이가 터진다 */
  private fin() {
    this.done = true; this.ft = 0; this.auto = null;
    const T = this.T, o = this.letterW, s = this.s;
    this.tierRay.set(T.ray); this.tierBok.set(T.bokeh);
    this.shake = this.reduce ? 0 : Math.max(.35, T.shake); this.punch = .6;
    const n = Math.round(260 * (this.gl.lite ? .6 : 1) * (this.reduce ? .4 : 1));
    for (let i = 0; i < n; i++) {
      const th = rnd(0, Math.PI * 2), sp = rnd(400, 1400) * s;
      if (this.kind !== 'spark') {
        // 글자를 덮지 않게 둘레에서 바깥으로
        if (i % 2) this.dust?.emit(o.x + Math.cos(th) * 120 * s, o.y + Math.sin(th) * 110 * s, o.z + 10,
          Math.cos(th) * sp * .8, Math.sin(th) * sp * .8 + 160 * s, rnd(0, 260), rnd(.8, 1.9), s);
        continue;
      }
      this.sparks.emit(o.x + rnd(-120, 120) * s, o.y + rnd(-110, 110) * s, o.z + 20,
        Math.cos(th) * sp * .9, Math.sin(th) * sp * .9 + 250 * s, rnd(100, 600), rnd(.4, 1.1));
    }
    // 쪽지 뒤에서 고리로 터뜨린다 — 박이 차오르는 글자를 덮지 않고 둘레로 쏟아진다
    this.conf.burst(new Vector3(o.x, o.y, o.z - 40), T.burst, T.power, this.TH * 1.1);
    this.conf.startRain(Math.round(T.rain * (this.gl.lite ? .6 : 1) * (this.reduce ? .5 : 1)));
    this.opts?.finale();
  }
}

/**
 * 표 겉면 그림 — 판에서 돌아 나오는 카드(글자 층)와 3D 표가 같은 그림을 쓴다.
 * 돌아 나오는 1.15초 동안 그려 두면 개봉 화면은 그리는 시간 없이 바로 뜬다. 같은 표는 한 번만 그린다
 */
let face: { art: Art; t: TicketInfo; p: Promise<HTMLCanvasElement> } | null = null;
export function ticketFace(art: Art, t: TicketInfo) {
  if (face && face.art === art && face.t.no === t.no && face.t.title === t.title
      && face.t.store === t.store && face.t.font === t.font) return face.p;
  const p = Promise.all([
    art.photo ? loadImg(art.photo.src) : null,
    art.band && art.bandSrc ? loadImg(art.bandSrc) : null,
    art.ros && art.rosSrc ? loadImg(art.rosSrc) : null,
  ]).then(([photo, band, ros]) => ticketCanvas(art, t, { photo, band, ros }));
  face = { art, t: { ...t }, p };
  return p;
}

let small: { art: Art; no: number; css: number; p: Promise<HTMLCanvasElement> } | null = null;
/** 고르기 칸의 겉면 — 들려 올라오는 첫머리에 칸과 똑같이 보이게. 칸을 고르는 순간 그려 둔다 */
export function tileFace(art: Art, t: TicketInfo, css: number) {
  if (small && small.art === art && small.no === t.no && Math.abs(small.css - css) < 1) return small.p;
  const p = Promise.all([
    art.photo ? loadImg(art.photo.src) : null,
    art.band && art.bandSrc ? loadImg(art.bandSrc) : null,
    art.ros && art.rosSrc ? loadImg(art.rosSrc) : null,
  ]).then(([photo, band, ros]) => ticketCanvas(art, t, { photo, band, ros }, css));
  small = { art, no: t.no, css, p };
  return p;
}

let open: OpenScene | null = null;
/** 개봉 장면은 하나만. WebGL 이 안 되면 null */
export function getOpen() {
  const gl = getGl();
  if (!gl) return null;
  if (!open) open = new OpenScene(gl);
  return open;
}
export type { OpenScene };
