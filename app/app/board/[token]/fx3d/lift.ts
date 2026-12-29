/**
 * 판에서 들려 올라오는 표의 움직임 — 시간(초)만 받아 자리 · 기울기를 돌려준다. 그리는 일은 open3d 가 한다.
 *
 *   0.00 ~ 0.24  칸에 놓인 채 왼쪽 아래 모서리가 들린다(손끝으로 집는 자리)
 *   0.12 ~ 0.94  떠올라 한 바퀴 돌며 개봉 자리로 간다. 뒷면이 보이는 사이에 칸 그림이 큰 표 그림으로 바뀐다
 *   0.40 ~ 0.84  판이 뒤로 물러난다(캔버스 바탕이 차오른다)
 */
import { ShaderMaterial, Vector2 } from 'three';
import { c01, sstep } from './core';

export const LIFT = { peel: .22, from: .12, to: .94, veil0: .4, veil1: .84 };
/** 모서리를 집는 방향 — 접히는 선에 수직(왼쪽 아래 → 오른쪽 위) */
const PEEL = .9;

export type LiftPose = {
  /** 간 거리 0~1 · 떠 있는 정도 0~1 · 돈 각도(라디안) · 화면에서 비스듬한 정도 */
  go: number; up: number; spin: number; roll: number;
  /** 들린 모서리의 길이(표 폭 대비) · 종이가 휜 정도 */
  peel: number; bow: number;
  veil: number; done: boolean;
};
const pose: LiftPose = { go: 0, up: 0, spin: 0, roll: 0, peel: 0, bow: 0, veil: 0, done: false };

/** calm(움직임 줄이기)이면 돌지 않고 곧장 간다 */
export function liftAt(t: number, calm: boolean): LiftPose {
  const u = c01((t - LIFT.from) / (LIFT.to - LIFT.from));
  // 튕기듯 떠나 천천히 앉는다
  pose.go = 1 - Math.pow(1 - u, 2.7);
  pose.up = Math.pow(Math.sin(Math.PI * Math.pow(u, .62)), 1.25);
  const r = u * u * (3 - 2 * u);
  pose.spin = calm ? 0 : Math.PI * 2 * (r * .55 + pose.go * .45);
  pose.roll = calm ? 0 : -.2 * Math.sin(Math.PI * Math.pow(u, .7));
  pose.peel = calm ? 0 : .5 * sstep(-.03, LIFT.peel, t) * (1 - sstep(LIFT.from + .06, LIFT.from + .36, t));
  pose.bow = calm ? 0 : Math.sin(Math.PI * u) * (1 - u * .4);
  pose.veil = sstep(LIFT.veil0, LIFT.veil1, t);
  pose.done = u >= 1;
  return pose;
}
/** 모서리에서 q 만큼 들린 접히는 선 — 셰이더의 uAx · uC(표 폭 W, 높이 H) */
export function peelLine(q: number, W: number, H: number, ax: Vector2) {
  const c = Math.cos(PEEL), s = Math.sin(PEEL);
  ax.set(c, s);
  return W / 2 - (W / 2 * c + H / 2 * s) + q;
}

/** 판 위에 드리우는 그늘 — 표가 뜰수록 넓고 옅다. 가운데가 표 가운데인 네모 하나 */
export const dropMat = () => new ShaderMaterial({
  uniforms: { uHalf: { value: new Vector2(1, 1) }, uBlur: { value: 10 }, uK: { value: 0 } },
  transparent: true, depthWrite: false, depthTest: false,
  vertexShader: 'varying vec2 vP; uniform vec2 uHalf; uniform float uBlur; void main(){ vP = position.xy * 2.0 * (uHalf + uBlur); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 0.0, 1.0); }',
  fragmentShader: `uniform vec2 uHalf; uniform float uBlur; uniform float uK; varying vec2 vP;
    void main(){ vec2 a = smoothstep(vec2(-uBlur), vec2(uBlur), vP + uHalf) * smoothstep(vec2(-uBlur), vec2(uBlur), uHalf - vP);
      gl_FragColor = vec4(0.03, 0.02, 0.015, a.x * a.y * uK); }`,
});
