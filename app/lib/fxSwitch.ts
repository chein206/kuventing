import type { Art, Frame, Photo } from './boardArt';

/**
 * 3D 보강 1단계(구운 재료) 스위치 — 문제가 생기면 false 로 바꿔 배포하면 예전 그림으로 돌아간다.
 * 주소에 ?bake=0 · ?bake=1 을 붙이면 그 화면만 바꿔 본다(전 · 후 비교)
 */
const FX_BAKE = true;

let on: boolean | null = null;
export function bakeOn() {
  if (typeof window === 'undefined') return FX_BAKE;
  if (on === null) {
    const q = new URLSearchParams(location.search).get('bake');
    on = q === null ? FX_BAKE : q !== '0';
  }
  return on;
}

/** 이 판의 쪽지 종이. 예전 그림에서는 브랜드 판만 자기 종이를 쓰고 나머지는 모두 크라프트였다 */
export const slipOf = (a: Art): Photo['slip'] => (bakeOn() ? a.slip ?? a.photo?.slip : a.photo?.slip);
/** 이 판의 액자. 없으면 예전 액자 */
export const frameOf = (a: Art): Frame | undefined => (bakeOn() ? a.frame : undefined);
