import type { Art, Desk, Frame, Photo } from './boardArt';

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

/**
 * 3D 보강 2단계(카운터 바닥 · 종이 말림 · 테마 입자) 스위치 — false 로 바꿔 배포하면 예전 개봉 화면.
 * 주소에 ?desk=0 · ?desk=1 로 그 화면만 바꿔 본다. ?dust=0 이면 새 화면에서도 예전 불꽃을 쓴다
 */
const FX_DESK = true;
const FX_DUST = true;
const asked = (k: string, base: boolean) => {
  if (typeof window === 'undefined') return base;
  const q = new URLSearchParams(location.search).get(k);
  return q === null ? base : q !== '0';
};
let desk: boolean | null = null, dust: boolean | null = null, flip: boolean | null = null;
/**
 * 3D 보강 3단계(쪽지가 그 자리에서 뒤집혀 상품이 된다 · 손으로 기울이기 · 정면 엠블럼) 스위치 —
 * false 로 바꿔 배포하면 쪽지가 멀리서 날아오던 예전 결과 화면. 주소에 ?flip=0 · ?flip=1 로 그 화면만 바꿔 본다
 */
const FX_FLIP = true;
/**
 * 3D 보강 4단계 「가」(판에 두께 · 고른 표가 칸에서 그대로 들려 올라와 개봉 표가 된다) 스위치 —
 * false 로 바꿔 배포하면 카드가 세 바퀴 돌아 나오던 예전 화면. 주소에 ?lift=0 · ?lift=1.
 * 개봉 화면의 종이 말림(2단계)을 그대로 쓰므로 2단계를 끄면 같이 꺼진다
 */
const FX_LIFT = true;
let lift: boolean | null = null;
/**
 * 3D 보강 4단계 「나」(고르기 판 50칸 전부 3D) 스위치 — false 로 바꿔 배포하면 「가」(글자 층 판) 로 돌아간다.
 * 주소에 ?board=0 · ?board=1. 고른 표를 넘기는 방식이 「가」 위에 서 있어 「가」를 끄면 같이 꺼진다
 */
const FX_BOARD = true;
let board: boolean | null = null;
export const boardOn = () => (board ??= asked('board', FX_BOARD)) && liftOn();
export const liftOn = () => (lift ??= asked('lift', FX_LIFT)) && deskOn();
export const flipOn = () => (flip ??= asked('flip', FX_FLIP));
export const deskOn = () => (desk ??= asked('desk', FX_DESK));
/** 이 판의 카운터 바닥. 예전 화면이면 없다 */
export const deskOf = (a: Art): Desk | null => (deskOn() ? a.desk ?? null : null);
/** 찢기는 선에서 나오는 것 — 금속 판은 불티, 종이 판은 종이 가루, 화장품 판은 펄 */
export const dustOf = (a: Art): Desk['dust'] => (deskOn() && (dust ??= asked('dust', FX_DUST)) ? a.desk?.dust ?? 'spark' : 'spark');
/** 여는 손 — 새 화면은 표를 직접 잡아 넘기고, 예전 화면은 황동 손잡이 */
export const gripOf = (): 'knob' | 'paper' => {
  const q = typeof window === 'undefined' ? null : new URLSearchParams(location.search).get('grip');
  return q === 'knob' || q === 'paper' ? q : deskOn() ? 'paper' : 'knob';
};
