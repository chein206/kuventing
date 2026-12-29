import type { CSSProperties } from 'react';
import type { Art } from '@/lib/boardArt';
import { liftOn } from '@/lib/fxSwitch';

/** 고르기 판의 두께 · 파인 칸(board.css .tgrid.deep) — 예전 화면이면 붙이지 않는다 */
export const gridCls = (art: Art, dark: boolean) =>
  liftOn() ? `deep${dark ? '' : ' lit'}${art.photo ? ' ph' : ''}${art.notch && !art.photo ? ' cut' : ''}` : '';
/** 표의 옆면 색 — 종이 뒷면색에서 어둡게 */
export const gridVars = (art: Art) => ({ '--tk-edge': art.photo?.back ?? art.pap }) as CSSProperties;
