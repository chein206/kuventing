import type { Art } from '@/lib/boardArt';
import type { DrawResult } from '@/lib/supabase';
import { frameOf, slipOf } from '@/lib/fxSwitch';
import { isFlat, tierOf } from '../grade';
import type { Look } from './result3d';

/** 뽑은 결과 → 결과 장면에 그릴 것. 미리 그리는 곳(BoardClient)과 보여 주는 곳(ResultView)이 같은 값을 써야 한다 */
export function lookOf(r: DrawResult, art: Art, dark: boolean, store: string, title: string, lastOneImage: string | null): Look {
  // 피날레는 등급이 아니다 — 마지막 표의 등급 상품 위에 얹어 주는 보너스. 정하지 않은 캠페인이면 평범한 등급 연출이다
  const last = r.isLastOne && !!r.lastOneName;
  const front = last ? lastOneImage : r.image, frame = frameOf(art);
  return {
    grade: r.grade, tier: tierOf(r.grade, last), front, flat: !!front && isFlat(front),
    mat: art.photo?.mat, print: art.photo?.print, frame, dark,
    slip: { store, title, no: r.position ?? null, paper: slipOf(art), frame },
  };
}
