import { useCallback, useRef, useState } from 'react';
import type { Art } from '@/lib/boardArt';
import { liftOn } from '@/lib/fxSwitch';
import { boardShots, liveBoard } from './useBoard3d';

/**
 * 고른 표가 칸에서 그대로 들려 올라와 개봉 표가 된다(3D 보강 4단계 「가」).
 *
 * 판(글자 층)은 그 자리에 둔 채 개봉 화면을 겹쳐 띄운다. 투명한 3D 캔버스가 판 위에 놓이고,
 * 표가 칸과 똑같은 자리 · 크기로 처음 그려지면(shown) 칸을 비우고, 개봉 자리에 앉으면(landed) 판을 걷는다.
 */
/** rx · rz · h — 3D 판에서 고른 표는 이미 기울어 떠 있다. 그 자세에서 이어진다 */
export type LiftFrom = { x: number; y: number; w: number; css: number; rx?: number; rz?: number; h?: number };
export type Lift = {
  no: number; from: LiftFrom;
  /** 판이 있던 자리 — 개봉 화면이 흐름을 차지해도 판이 움직이지 않게 못 박는다 */
  box: { left: number; top: number; width: number; height: number };
  /** 3D 표가 떠서 칸이 비었다 */
  gone: boolean;
};
type Ticket = { no: number; title: string; store: string; font: string };
type Mod = typeof import('./fx3d/open3d');
let mod: Mod | null = null;

const tileOf = (no: number) => document.querySelector<HTMLElement>(`.tk2[data-pos="${no}"]`);

/** 칸을 고른 순간 — 표 겉면을 미리 그려 둔다. 「열기」를 누르면 기다림 없이 뜬다 */
export function primeLift(art: Art, t: Ticket) {
  if (!liftOn()) return;
  const el = tileOf(t.no);
  import('./fx3d/open3d').then((m) => {
    mod = m;
    void m.ticketFace(art, t);
    if (el) void m.tileFace(art, t, el.offsetWidth);
  }).catch(() => {});
}

export function useLift() {
  const [lift, setLift] = useState<Lift | null>(null);
  const tok = useRef(0);
  /** 3D 가 준비됐으면 시작하고 true. 아니면 false — 부른 쪽이 예전처럼 카드를 돌려 내보낸다 */
  const begin = useCallback((no: number) => {
    if (!liftOn() || !mod?.getOpen()?.warmed) return false;
    const el = tileOf(no), page = el?.closest<HTMLElement>('.page'), host = el?.closest<HTMLElement>('.bd');
    if (!el || !page || !host) return false;
    const r = el.getBoundingClientRect(), p = page.getBoundingClientRect(), h = host.getBoundingClientRect();
    const my = ++tok.current;
    const p3 = liveBoard()?.handoff(no);
    setLift({
      no, from: p3 ? { ...p3, x: h.left + p3.x, y: h.top + p3.y, css: el.offsetWidth }
        : { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, css: el.offsetWidth },
      box: { left: p.left - h.left, top: p.top - h.top, width: p.width, height: p.height }, gone: false,
    });
    // 3D 가 끝내 앉지 못해도 판이 화면을 덮은 채 남지 않게
    setTimeout(() => { if (tok.current === my) { boardShots.drop(); setLift(null); } }, 5000);
    return true;
  }, []);
  const shown = useCallback(() => { boardShots.lifted(); setLift((l) => (l && !l.gone ? { ...l, gone: true } : l)); }, []);
  const clear = useCallback(() => { tok.current++; boardShots.drop(); setLift(null); }, []);
  return { lift, begin, shown, clear };
}
