/**
 * 속도 재기 — 주소에 ?perf=1 을 붙였을 때만 받는다(평소 손님 화면에는 실리지 않는다).
 * 매장 태블릿에서 한 판 돌려 보고 왼쪽 위 글자를 사진 찍으면 된다.
 *
 *  ms   최근 300프레임의 가운데값 / 느린 5% / 가장 느린 것
 *  멈춤  0.1초 넘게 굳은 횟수와 가장 긴 것(화면 단계별)
 *  그림  한 프레임에 GPU 에 시킨 그리기 수 · 삼각형 · 올라가 있는 텍스처 · 셰이더
 */
import { getGl } from './core';

export function startPerf(step: () => string) {
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:6px;top:6px;z-index:99999;margin:0;padding:8px 10px;border-radius:8px;'
    + 'background:rgba(0,0,0,.78);color:#9f9;font:600 13px/1.45 monospace;pointer-events:none;white-space:pre';
  document.body.append(box);
  const dts: number[] = [];
  const stall = new Map<string, { n: number; max: number }>();
  let last = performance.now(), shown = 0, raf = 0, draws = '3D 아직 안 돎', hooked = false;

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = now - last; last = now;
    // 화면이 가려져 있던 시간은 멈춤이 아니다
    if (document.visibilityState !== 'visible' || dt > 20000) return;
    dts.push(dt); if (dts.length > 300) dts.shift();
    const at = step();
    if (dt > 100) {
      const s = stall.get(at) ?? { n: 0, max: 0 };
      s.n++; s.max = Math.max(s.max, dt); stall.set(at, s);
    }
    // 대기 화면에서는 렌더러를 만들지 않는다 — 뽑기에 들어온 뒤에만 붙는다
    if (!hooked && at !== 'attract' && at !== 'pin') {
      const gl = getGl();
      if (gl) {
        hooked = true;
        gl.probe = () => {
          const i = gl.r.info;
          draws = `그리기 ${i.render.calls} · 삼각 ${i.render.triangles} · 텍스처 ${i.memory.textures} · 셰이더 ${i.programs?.length ?? 0}`
            + `\n해상도 x${gl.pr}${gl.lite ? ' · 절약 모드' : ''} · ${gl.W}x${gl.H}`;
        };
      }
    }
    if (now - shown < 500) return;
    shown = now;
    const s = [...dts].sort((a, b) => a - b), q = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(0);
    box.textContent = `${at}  ${q(.5)} / ${q(.95)} / ${q(1)} ms\n${draws}\n`
      + ([...stall].map(([k, v]) => `멈춤 ${k} ${v.n}번 · 최대 ${v.max.toFixed(0)}ms`).join('\n') || '멈춤 없음');
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf); box.remove();
    if (hooked) { const gl = getGl(); if (gl) gl.probe = null; }
  };
}
