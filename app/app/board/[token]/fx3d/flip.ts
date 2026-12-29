/**
 * 개봉 → 결과 이어 주기 (3단계).
 *
 * 다 열린 쪽지를 새로 그리지 않고 **그 물건째** 결과 장면에 넘긴다. 같은 그림 · 같은 자리 · 같은 빛에서 시작해
 * 한 번 뒤집히면 상품 카드다. 흩날리던 색종이와 빛 망울도 같이 넘어가 마저 떨어진다.
 * 결과 장면은 다 쓰면 give() 로 돌려준다. 안 돌려줘도 다음 개봉이 시작할 때 되찾는다.
 */
import { BufferAttribute, BufferGeometry, type Mesh, type Points, type Vector2 } from 'three';
import type { Confetti } from './core';

export type Lent = {
  /** 쪽지 — 자리 · 기울기 · 크기는 마지막 화면 그대로(월드 좌표) */
  slip: Mesh;
  /** 쪽지의 폭 · 높이(크기 배율을 곱하기 전) */
  w: number; h: number;
  /** 박에 비친 빛을 옮기는 값 — 기울면 글자를 타고 흐른다 */
  tilt: Vector2; time: { value: number };
  /** 마지막 빛줄기 세기 */
  ray: number;
  conf: Confetti;
  bok: { pts: Points; u: { uTime: { value: number }; uScale: { value: number }; uAmp: { value: number } } };
  give(): void;
};

let lent: Lent | null = null;
export function lend(l: Lent) { lent?.give(); lent = l; }
export function take() { const l = lent; lent = null; return l; }
/** 아무도 안 가져갔으면 되찾는다 */
export function reclaim() { take()?.give(); }

/* ------------------------------------------------------------ 카드 모양 */
/** 카드 두께 · 깎인 모서리 폭 · 둥근 귀퉁이 — 카드 폭을 1 로 본 값 */
const THICK = .036, BEVEL = .009, ROUND = .016, CORNER = 5;

/**
 * 모서리를 깎은 카드. 상자는 정면에서 두께가 안 보인다 — 깎인 면이 빛을 따로 받아야 "판"으로 읽힌다.
 * 면 순서(재질): 0 앞 · 1 뒤 · 2 옆과 깎인 면
 */
export function cardGeometry() {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const N = CORNER * 4, z = THICK / 2;
  const ring = (inset: number) => {
    const r = Math.max(.001, ROUND - inset), half = .5 - inset - r, out: [number, number, number, number][] = [];
    for (let q = 0; q < 4; q++) for (let i = 0; i < CORNER; i++) {
      const a = (q + i / (CORNER - 1)) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      out.push([(q === 0 || q === 3 ? half : -half) + c * r, (q < 2 ? half : -half) + s * r, c, s]);
    }
    return out;
  };
  const g = new BufferGeometry();
  const cap = (front: boolean) => {
    const base = pos.length / 3, from = idx.length, R = ring(BEVEL), sg = front ? 1 : -1;
    for (const [x, y] of [[0, 0, 0, 0], ...R]) { pos.push(x, y, sg * z); nor.push(0, 0, sg); uv.push(.5 + sg * x, .5 + y); }
    for (let i = 0; i < N; i++) {
      const a = base + 1 + i, b = base + 1 + (i + 1) % N;
      if (front) idx.push(base, a, b); else idx.push(base, b, a);
    }
    g.addGroup(from, idx.length - from, front ? 0 : 1);
  };
  cap(true); cap(false);
  const from = idx.length;
  /** 두 고리 사이 띠. nz 는 띠가 앞을 보는 정도 */
  const strip = (i0: number, z0: number, i1: number, z1: number, nz: number) => {
    const base = pos.length / 3, A = ring(i0), B = ring(i1), k = Math.sqrt(1 - nz * nz);
    for (let i = 0; i < N; i++) for (const [P, zz] of [[A[i], z0], [B[i], z1]] as const) {
      pos.push(P[0], P[1], zz); nor.push(P[2] * k, P[3] * k, nz); uv.push(0, 0);
    }
    for (let i = 0; i < N; i++) {
      const a = base + i * 2, b = base + ((i + 1) % N) * 2;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  };
  strip(BEVEL, z, 0, z - BEVEL, .7);
  strip(0, z - BEVEL, 0, -z + BEVEL, 0);
  strip(0, -z + BEVEL, BEVEL, -z, -.7);
  g.addGroup(from, idx.length - from, 2);
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return g;
}

/* ------------------------------------------------------------ 박자 */
/**
 * 뒤집히는 시각(초). 옆면만 보이는 순간(MID)은 예전 카드와 같은 0.94초 — 팡파레(CUE)와 색종이가 이 박자에 맞춰져 있다
 */
export const FLIP = { start: .36, mid: .94, end: 1.6 };
/** 뒤집힌 각도(0 쪽지 → π 상품). 들어 올릴 때는 천천히, 넘어가면 툭 놓인다 */
export function flipAngle(lt: number) {
  const { start, mid, end } = FLIP, h = Math.PI / 2;
  if (lt <= start) return 0;
  if (lt < mid) return h * Math.pow((lt - start) / (mid - start), 2.4);
  const k = Math.min(1, (lt - mid) / (end - mid));
  return h * (2 - Math.pow(1 - k, 3));
}
