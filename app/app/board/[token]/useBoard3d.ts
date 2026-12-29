import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Art } from '@/lib/boardArt';
import { boardOn } from '@/lib/fxSwitch';
import { colsFor } from './gridLook';
import type { BoardLayout, BoardScene } from './fx3d/board3d';

/**
 * 티켓 고르기 판을 3D 로 덮는다(3D 보강 4단계 「나」, fx3d/board3d.ts).
 *
 * 글자 층의 칸은 그대로 두고 보이지 않게만 한다(.bd[data-b3]) — 누르기 · 자리 · 줄 수는 글자 층이 정한다.
 * 3D 가 준비되지 않았거나 판이 화면을 넘쳐 스크롤해야 하면(작은 휴대폰) 글자 층이 그대로 보인다.
 */
let scene: BoardScene | null = null;
/** 지금 3D 판이 떠 있으면 그것 — 「열기」를 누를 때 useLift 가 표의 자세를 넘겨받는다 */
export const liveBoard = () => (scene?.live ? scene : null);
/** 개봉 화면으로 넘기는 동안 남겨 둔 판 사진 */
export const boardShots = { lifted: () => scene?.lifted(), drop: () => { if (!scene?.live) unveil(); scene?.dropShots(); } };
const unveil = () => { const b = document.querySelector<HTMLElement>('.bd[data-b3]'); if (b) delete b.dataset.b3; };

type Slot = { pos: number; grade: string | null };

function measure(grid: HTMLElement, host: HTMLElement, slots: Slot[]): BoardLayout | null {
  // 넘치면(스크롤) 3D 를 쓰지 않는다 — 캔버스는 글자 층과 같이 밀리지 않는다
  if (grid.scrollHeight > grid.clientHeight + 2) return null;
  const el = [...grid.children] as HTMLElement[];
  if (!el.length || el.length !== slots.length || el.length > 200) return null;
  const h = host.getBoundingClientRect(), g = grid.getBoundingClientRect(), s = getComputedStyle(grid);
  // 고른 칸은 CSS 로 커져 있다 — 원래 자리(offset)로 잰다
  const ox = g.left - h.left - grid.offsetLeft, oy = g.top - h.top - grid.offsetTop;
  const tw = el[0].offsetWidth, th = el[0].getBoundingClientRect().height / (el[0].getBoundingClientRect().width / tw || 1);
  if (tw < 40 || !th) return null;
  return {
    tw, th, gap: Math.min(parseFloat(s.columnGap) || 0, parseFloat(s.rowGap) || 0),
    plate: { x: g.left - h.left, y: g.top - h.top, w: g.width, h: g.height },
    cells: el.map((e, i) => ({ pos: slots[i].pos, grade: slots[i].grade, x: ox + e.offsetLeft + tw / 2, y: oy + e.offsetTop + th / 2 })),
  };
}

export function useBoard3d(o: {
  /** 미리 준비해 둘 때(상품 목록부터) */
  prep: boolean;
  /** 고르기 화면이 떠 있다 */
  on: boolean;
  art: Art | null; dark: boolean; slots: Slot[]; grades: string[]; sel: number | null;
}) {
  const { prep, on, art, dark, slots, sel } = o;
  const [ready, setReady] = useState<Art | null>(null);
  const cur = useRef({ slots, sel });
  useLayoutEffect(() => { cur.current = { slots, sel }; });
  const gradeKey = o.grades.join('');

  // 상품 목록에서 미리 — 개봉 · 결과 장면이 먼저다. 캔버스가 화면에 붙으면 그 준비가 멈춘다(Gl.compile)
  useEffect(() => {
    if (!prep || !art || !boardOn()) return;
    let alive = true;
    (async () => {
      const [op, rs, bd] = await Promise.all([import('./fx3d/open3d'), import('./fx3d/result3d'), import('./fx3d/board3d')]);
      if (!alive) return;
      const s = bd.getBoard();
      if (!s) return;
      await op.getOpen()?.warm(); await rs.getStage()?.warm();
      if (!alive || !(await s.warm(art, gradeKey.split('')))) return;
      scene = s;
      // 칸 폭을 어림해 번호를 미리 그린다 — 판 둘레 여백(board.css .page · .tgrid)과 위아래 글자 · 버튼 자리를 뺀 크기
      const host = document.querySelector<HTMLElement>('.bd'), at = cur.current;
      if (host && at.slots.length) {
        const w = host.clientWidth - 72, c = colsFor(at.slots.length, w, host.clientHeight - 290, art.photo?.ratio ?? 2, 14, 14);
        s.prime(at.slots, (w - (c - 1) * 14) / c, dark);
      }
      if (alive) setReady(art);
    })().catch(() => {});
    return () => { alive = false; };
  }, [prep, art, dark, gradeKey]);

  const n = slots.length;
  // 화면에 그려지기 전에 붙인다 — 글자 층이 먼저 보였다가 바뀌지 않게
  const entered = useRef(false);
  useLayoutEffect(() => { if (!prep) entered.current = false; }, [prep]);
  useLayoutEffect(() => {
    if (!on || !art || ready !== art || !scene || !n) return;
    const s = scene, grid = document.querySelector<HTMLElement>('.bd .tgrid'), host = grid?.closest<HTMLElement>('.bd');
    if (!grid || !host) return;
    const off = () => { if (s.live) s.hide(); delete host.dataset.b3; };
    const place = () => {
      const l = measure(grid, host, cur.current.slots);
      if (!l) { off(); return; }
      if (s.live) { s.layout(l); return; }
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      if (s.show(host, dark, l, cur.current.sel, accent, !entered.current, off)) { host.dataset.b3 = ''; entered.current = true; }
    };
    place();
    let first = true;
    const ro = new ResizeObserver(() => { if (first) { first = false; return; } place(); });
    ro.observe(grid);
    const seen = () => { if (document.visibilityState === 'visible' && s.live) s.wake(); };
    document.addEventListener('visibilitychange', seen);
    return () => {
      ro.disconnect(); document.removeEventListener('visibilitychange', seen);
      // 개봉 화면에 캔버스를 넘겼으면(handoff) 글자 층은 표가 앉을 때까지 감춘 채로 둔다 — boardShots.drop 이 걷는다
      if (s.live) off();
    };
  }, [on, art, dark, ready, n]);

  useEffect(() => { if (on) liveBoard()?.select(sel); }, [on, sel]);
  useEffect(() => { if (on) liveBoard()?.setGrades(new Map(slots.map((x) => [x.pos, x.grade]))); }, [on, slots]);
}
