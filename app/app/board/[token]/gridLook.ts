import { useCallback, type CSSProperties } from 'react';
import type { Art } from '@/lib/boardArt';
import { liftOn } from '@/lib/fxSwitch';

/** 고르기 판의 두께 · 파인 칸(board.css .tgrid.deep) — 예전 화면이면 붙이지 않는다 */
export const gridCls = (art: Art, dark: boolean) =>
  liftOn() ? `deep${dark ? '' : ' lit'}${art.photo ? ' ph' : ''}${art.notch && !art.photo ? ' cut' : ''}` : '';
/** 표의 옆면 색 — 종이 뒷면색에서 어둡게 */
export const gridVars = (art: Art) => ({ '--tk-edge': art.photo?.back ?? art.pap }) as CSSProperties;

/**
 * 한 줄에 몇 칸 — 스크롤 없이 다 보이는 것 중 칸이 가장 큰 수(최소 5).
 * 5의 배수가 거의 같은 크기로 들어가면 그쪽 — 번호가 줄 맞춰 읽힌다(가로 화면 50장 = 10칸 × 5줄).
 * 다 안 들어가는 작은 화면은 손가락으로 고를 만한 크기에서 멈추고 스크롤한다.
 */
export function colsFor(n: number, w: number, h: number, ratio: number, gx: number, gy: number) {
  const tile = (c: number) => (w - (c - 1) * gx) / c;
  const fits = (c: number) => {
    const rows = Math.ceil(n / c);
    return rows * tile(c) / ratio + (rows - 1) * gy <= h + 1;
  };
  let best = 5;
  while (!fits(best)) {
    if (tile(best + 1) < 52) return best;
    best++;
  }
  for (let c = Math.ceil(best / 5) * 5; tile(c) >= tile(best) * .85; c += 5) if (fits(c)) return c;
  return best;
}

/** 고르기 판에 다는 ref — 크기가 바뀌면(기기를 돌리면) 한 줄 칸 수(--cols)를 다시 정한다 */
export function useFitCols(n: number) {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const fit = () => {
      const s = getComputedStyle(el), px = (v: string) => parseFloat(v) || 0;
      const w = el.clientWidth - px(s.paddingLeft) - px(s.paddingRight);
      const h = el.clientHeight - px(s.paddingTop) - px(s.paddingBottom);
      if (w <= 0 || h <= 0) return;
      const ratio = px(s.getPropertyValue('--tk-ratio')) || 2;
      el.style.setProperty('--cols', String(colsFor(n, w, h, ratio, px(s.columnGap), px(s.rowGap))));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [n]);
}

/**
 * 상품 목록 한 줄 카드 수 — 스크롤 없이 들어가면서 사진 비율이 3:2 에 가장 가까운 수.
 * n 등급 수 · last 피날레 카드가 있나 · minH 카드 최소 높이. 다 안 들어가면 0
 */
export function cardsFor(n: number, last: boolean, w: number, h: number, gap: number, minH: number) {
  const all = n + (last ? 1 : 0);
  let best = 0, off = Infinity;
  for (let c = 2; c <= Math.max(2, all); c++) {
    const rows = Math.ceil(all / c), cw = (w - (c - 1) * gap) / c, ch = (h - (rows - 1) * gap) / rows;
    if (ch < minH || cw < 180) continue;
    const d = Math.abs(Math.log(cw / ch / 1.5));
    if (d < off) { off = d; best = c; }
  }
  return best;
}

/** 상품 목록에 다는 ref — 세로 화면은 두 칸이 다 들어가면(또는 폰이면) board.css 그대로 둔다 */
export function useFitCards(n: number, last: boolean) {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const fit = () => {
      const s = getComputedStyle(el), w = el.clientWidth, h = el.clientHeight - parseFloat(s.paddingBottom);
      const gap = parseFloat(s.columnGap) || 0, rows = Math.ceil(n / 2) + (last ? 1 : 0);
      const fits = rows * 184 + (rows - 1) * gap <= h;
      if (!n || (w <= h && (fits || window.innerWidth <= 620))) { delete el.dataset.wide; return; }
      // 184 로 안 되는 낮은 화면은 130 까지 낮춰 본다. 그래도 안 되면 스크롤
      const roomy = cardsFor(n, last, w, h, gap, 184);
      const c = roomy || cardsFor(n, last, w, h, gap, 130)
        || Math.max(2, Math.min(n + (last ? 1 : 0), Math.floor((w + gap) / (200 + gap))));
      el.style.setProperty('--ph', roomy ? '184px' : '130px');
      el.dataset.wide = '';
      el.style.setProperty('--pc', String(c));
      el.style.setProperty('--pl', String(c - n % c));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [n, last]);
}
