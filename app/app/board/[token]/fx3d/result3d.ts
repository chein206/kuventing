/**
 * 결과 화면 3D 층 — 개봉에서 열린 그 쪽지가 제자리에서 한 번 뒤집혀 상품이 되고, 금속 색종이가 내린다.
 * 넘겨받은 쪽지가 없으면(평면 개봉에서 왔거나 스위치를 끔) 등급 쪽지가 멀리서 날아온다.
 *
 * 왜 3D 인가: 평면 색종이 · 평면 버튼은 "그림"으로 읽힌다. 색종이 한 장 한 장이
 * 실제로 돌면서 빛을 받아 번쩍여야 손님이 "터졌다"고 느낀다. 그건 빛을 계산해야 나온다.
 *
 * 렌더러 · 색종이 · 빛줄기는 core.ts 에서 개봉 화면과 같이 쓴다. 지키는 것도 거기 적었다.
 */
import {
  AmbientLight, BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DirectionalLight, Group, type Material, Mesh,
  MeshBasicMaterial, MeshMatcapMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial,
  SRGBColorSpace, type Texture, Vector3,
} from 'three';
import {
  c01, Confetti, eOutBack, eOutCubic, FOV, getGl, type Gl, loadImg, makeBokeh, makeRays, type Runner, sstep, TIER,
  type TierDef,
} from './core';
import type { Frame } from '@/lib/boardArt';
import { bakeOn, deskOn, flipOn } from '@/lib/fxSwitch';
import { cardGeometry, FLIP, flipAngle, type Lent, reclaim, take } from './flip';
import { coinTex, emblemTex, loadBake, metalTex, primeEmblems } from './baked';
import { cardBackCanvas, coinCanvas, frameCanvas, metalOf, printCanvas, shadowCanvas, type SlipInfo } from './paint';
import { tierOf, type Tier } from '../grade';

export { preload } from './core';

/** 이번 판의 그림 — 이것만 알면 표를 여는 동안 미리 그려 둘 수 있다(prep) */
export type Look = {
  grade: string;
  tier: Tier;
  /** 카드 앞면 사진 (상품 또는 피날레 보너스). 없으면 등급 글자를 크게 찍는다 */
  front: string | null;
  /** 그림(할인권 SVG)이면 자르지 않는다 */
  flat: boolean;
  /** 그림 둘레 바탕 — 테마가 정한다(밝은 교환권은 밝은 바탕에) */
  mat?: string;
  /** 사진 밝기(1 = 그대로) — 밝은 판의 밝은 사진이 바래지 않게 테마가 낮춘다 */
  print?: number;
  slip: SlipInfo;
  /** 액자 색 — 있으면(구운 재료) mat · print 대신 이것을 쓴다 */
  frame?: Frame;
  /** 밝은 판이면 빛줄기를 줄이고 빛 망울은 끈다 — 밝은 바탕에 더한 빛은 바래 보인다 */
  dark: boolean;
};
export type PlayOpts = Look & {
  /** 캔버스를 붙일 곳 — 카운터 화면 전체(.bd) */
  host: HTMLElement;
  /** 카드와 메달이 앉을 자리. 글자 층에서 자리를 비워 두고, 그 위치를 재서 3D 를 맞춘다 */
  cardSlot: HTMLElement;
  coinSlot: HTMLElement;
  /** WebGL 이 도중에 죽으면 부른다 — 글자 화면으로 내려간다 */
  onLost?: () => void;
  /** 팡파레를 울릴 순간 — 앞면이 돌아오기 시작할 때(CUE). 카드가 다 뒤집히기 조금 전이다 */
  onReveal?: () => void;
};

/**
 * 카드 · 메달 · 그늘은 한 번만 만들어 두고 판마다 그림(텍스처)만 갈아 끼운다.
 * 재질을 판마다 새로 만들고 버리면 셰이더도 같이 버려져, 결과가 뜰 때마다 다시 굽느라 멈칫한다.
 */
/**
 * 팡파레 시작 시각(초). 앞면은 0.94초쯤부터 돌아오며 보이고 1.12초에 다 뒤집혀 색종이가 터진다.
 * 1.12초에 걸었더니 상품이 먼저 보이고 음악이 뒤따랐다(사장님) — 태블릿의 소리 출력 지연(수십 ms)과
 * 첫 박이 차오르는 시간까지 감안해 당긴다. 0.85 에서 사장님이 0.2초 더 당김 → 0.65(카드가 돌며 다가오는 중)
 */
const CUE = 0.65;

type Kit = {
  card: Group; box: Mesh; coin: Group; shadow: Mesh; shMat: MeshBasicMaterial;
  /** 이번 판 그림을 끼운다. 버릴 텍스처를 돌려준다 */
  dress(o: Look, img: HTMLImageElement | null, metal: string): Texture[];
  /** 카드 뒷면(등급 쪽지) — 진짜 쪽지를 넘겨받으면 안 그린다 */
  rear(o: Look): Texture[];
  /** 그림이 없을 때 끼워 두는 1px 자리로 되돌린다 — 재질이 "그림 있음" 셰이더를 계속 쓰게 한다 */
  bare(): void;
  /** 구운 재료가 오면 한 번 — 셰이더를 굽기 전에 */
  ready?(): void;
};
/** 겉면만 다른 부분 — 카드 여섯 면과 메달 */
type Skin = Pick<Kit, 'dress' | 'rear' | 'bare' | 'ready'> & { box: Material[]; coin: Mesh[] };

/**
 * 카드 앞뒤(구운 재료) — 빛을 받지 않는다. 받은 사진의 색이 그대로 나온다.
 * 조명을 받게 하면 주변 빛이 더해져 밝은 사진이 하얗게 날아가고, 판마다 밝기를 따로 맞춰야 했다.
 * 옆으로 돌아갈 때만 어두워지고, 광택 한 줄이 지나간다
 */
const CARD_VS = `varying vec2 vUv; varying float vF;
  void main(){ vUv = uv; vF = normalize(normalMatrix * normal).z;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const CARD_FS = `uniform sampler2D map; uniform float uSheen; uniform float uSheenA; uniform vec3 uGloss; varying vec2 vUv; varying float vF;
  void main(){
    float sx = vUv.x + (1.0 - vUv.y) * 0.45;
    gl_FragColor = vec4(texture2D(map, vUv).rgb * mix(0.4, 1.0, smoothstep(0.1, 0.95, vF))
      + vec3(1.0, 0.96, 0.88) * exp(-pow((sx - uSheen) * 9.0, 2.0)) * uSheenA, 1.0);
    // 손으로 기울이면 창문 빛 두 줄이 사진 위를 미끄러진다. 밝은 곳은 덜 더해 사진이 날아가지 않게
    if (uGloss.z > 0.001) {
    float gx = (vUv.x - 0.5) + (vUv.y - 0.5) * 0.38 - uGloss.x + uGloss.y * 0.38;
    float g = (smoothstep(0.24, 0.05, abs(gx)) + 0.5 * smoothstep(0.07, 0.01, abs(gx + 0.31))) * mix(0.45, 1.0, vUv.y) * uGloss.z;
    gl_FragColor.rgb += (1.0 - gl_FragColor.rgb) * g; }
    #include <colorspace_fragment>
  }`;

class Stage implements Runner {
  scene = new Scene();
  cam = new PerspectiveCamera(FOV, 800 / 1280, 10, 20000);
  private rays = makeRays(true);
  private rays2 = makeRays(true);
  private bok = makeBokeh(100);
  private conf: Confetti;
  /** 앞면을 훑는 광택 — 대각선 한 줄이 지나간다(위치 · 세기) */
  private sheen = { uSheen: { value: -1 }, uSheenA: { value: 0 } };
  /** 손으로 기울일 때 흐르는 창문 빛(가로 · 세로 자리, 세기) */
  private gloss = { value: new Vector3() };
  /** 3단계 — 만들 때 정해지고 도중에 안 바뀐다 */
  private flip = flipOn();
  /** 개봉에서 넘겨받은 쪽지 */
  private lent: Lent | null = null;
  private from = new Vector3(); private fromRx = 0; private fromK = 1;
  /** 미리 그려 둔 판 — 같은 판이면 play 가 다시 그리지 않는다 */
  private made = '';
  /** 기울기 — hand 는 손가락(-1~1, 없으면 null), tilt 는 용수철로 따라가는 지금 각도, spin 은 그 빠르기 */
  private hand: { x: number; y: number } | null = null;
  private tilt = { x: 0, y: 0 }; private spin = { x: 0, y: 0 }; private held = 0;
  private kit: Kit;
  private tex: Texture[] = [];
  private live = false;
  private warming: Promise<unknown> | null = null;
  private opts: PlayOpts | null = null;
  private T: TierDef = TIER.A;
  private t0 = 0; private token = 0; private nextM = 0;
  private cardAt = new Vector3(); private coinAt = new Vector3(); private cardSize = 440; private coinK = 1;
  private revealed = false; private cued = false; private shake = 0; private punch = 0;
  private rayK = 1; private bokK = 1;
  private reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private gl: Gl) {
    this.scene.environment = gl.env;
    this.rays2.u.uSpin.value = -1.3; this.rays2.u.uN.value = 6;
    this.scene.add(this.rays.mesh, this.rays2.mesh, this.bok.pts);
    // 조명 — 물리 단위라 예전 값에 π 를 곱한 크기다
    this.scene.add(new AmbientLight(0xffffff, .7));
    const dl = new DirectionalLight(0xfff0dc, 2.7); dl.position.set(-400, 600, 900); this.scene.add(dl);
    this.conf = new Confetti(this.scene, 680);
    // 상품 사진 앞으로는 색종이가 지나가지 않는다
    if (deskOn()) this.conf.front = -40;
    // 손으로 기울이면 카드 한쪽이 뒤로 85px 쯤 들어간다 — 그보다 뒤로
    if (this.flip) this.conf.front = -110;
    this.kit = this.makeKit();
  }

  private makeKit(): Kit {
    const dot = document.createElement('canvas'); dot.width = dot.height = 1;
    const ph = new CanvasTexture(dot); ph.colorSpace = SRGBColorSpace;
    const skin = bakeOn() ? this.bakedSkin(ph) : this.litSkin(ph);
    // 상자는 1 크기로 만들고 칸 크기만큼 늘린다 — 화면마다 칸 크기가 달라도 같은 상자를 쓴다
    const box = this.flip
      ? new Mesh(cardGeometry(), [skin.box[4], skin.box[5], skin.box[0]])
      : new Mesh(new BoxGeometry(1, 1, 1), skin.box);
    const card = new Group(); card.add(box);
    const coin = new Group(); coin.add(...skin.coin);

    // 카드 아래 그늘 — 밝은 판에서 카드가 떠 보이게 한다
    const shMat = new MeshBasicMaterial({ map: new CanvasTexture(shadowCanvas()), transparent: true, depthWrite: false, opacity: .7 });
    const shadow = new Mesh(new PlaneGeometry(1, 1), shMat);
    shadow.renderOrder = -1;

    for (const o of [card, coin, shadow]) { o.visible = false; this.scene.add(o); }
    return { card, box, coin, shadow, shMat, dress: skin.dress, rear: skin.rear, bare: skin.bare, ready: skin.ready };
  }

  /** 구운 재료 — 사진은 원래 색 그대로, 금속은 구운 스튜디오를 비춘다(실시간 조명 없음) */
  private bakedSkin(ph: Texture): Skin {
    const face = (sheen: boolean) => new ShaderMaterial({ vertexShader: CARD_VS, fragmentShader: CARD_FS,
      uniforms: { map: { value: ph }, uSheen: this.sheen.uSheen, uSheenA: sheen ? this.sheen.uSheenA : { value: 0 },
        uGloss: sheen ? this.gloss : { value: new Vector3() } } });
    const fm = face(true), bm = face(false);
    const edge = new MeshMatcapMaterial({ matcap: ph }), side = new MeshMatcapMaterial({ matcap: ph });
    const cm = new MeshMatcapMaterial({ matcap: ph, map: ph, normalMap: ph });
    // 메달 — 옆면은 원통, 앞뒤는 원판. 원통 뚜껑은 그림이 90도 돌아가 붙어서 따로 붙인다
    const rim = new Mesh(new CylinderGeometry(52, 52, 11, 64, 1, true), side); rim.rotation.x = Math.PI / 2;
    const cap = new CircleGeometry(52, 64);
    const a = new Mesh(cap, cm), b = new Mesh(cap, cm);
    a.position.z = 5.5; b.position.z = -5.5; b.rotation.y = Math.PI;
    return {
      box: [edge, edge, edge, edge, fm, bm], coin: [rim, a, b],
      ready: () => { for (const m of [edge, side, cm]) if (m.matcap === ph) m.matcap = metalTex('gold'); },
      dress: (o, img) => {
        const front = new CanvasTexture(frameCanvas(img, o.flat, o.grade, o.frame!));
        front.colorSpace = SRGBColorSpace; front.anisotropy = 8;
        const c = this.flip ? emblemTex(o.grade) : coinTex(o.grade), metal = metalTex(metalOf(o.grade));
        fm.uniforms.map.value = front;
        cm.map = c.tone; cm.normalMap = c.normal; cm.matcap = side.matcap = metal;
        // 테두리는 판(피날레면 금), 메달은 등급 — 피날레의 D 메달은 은이다
        edge.matcap = o.tier === 'L' ? metalTex('gold') : metal;
        return [front, c.tone, c.normal];
      },
      rear: (o) => { const t = this.rearTex(o); bm.uniforms.map.value = t; return [t]; },
      bare: () => { fm.uniforms.map.value = ph; bm.uniforms.map.value = ph; cm.map = ph; cm.normalMap = ph; },
    };
  }

  private rearTex(o: Look) {
    const t = new CanvasTexture(cardBackCanvas(o.grade, o.slip, o.dark));
    t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  /** 예전 재료 — 조명을 받는 재질(스위치를 끄면 쓴다) */
  private litSkin(ph: Texture): Skin {
    const edge = new MeshStandardMaterial({ color: 0xd9b45c, metalness: 1, roughness: .22, envMapIntensity: 1.4 });
    const fm = new MeshStandardMaterial({ map: ph, emissiveMap: ph, emissive: 0xffffff, emissiveIntensity: .5,
      roughness: .4, metalness: 0, envMapIntensity: .3 });
    /*
     * 앞면 광택 — 예전엔 점광원을 카드 앞으로 지나가게 했는데, 무광 인화지에서 넓고 뿌연 흰 얼룩이 됐다.
     * 사진 위에 대각선으로 가는 빛 한 줄만 얹는다(광택지가 빛을 받아 반짝 하는 정도)
     */
    fm.onBeforeCompile = (sh) => {
      sh.uniforms.uSheen = this.sheen.uSheen; sh.uniforms.uSheenA = this.sheen.uSheenA;
      sh.fragmentShader = 'uniform float uSheen; uniform float uSheenA;\n' + sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        #ifdef USE_MAP
          float sx = vMapUv.x + (1.0 - vMapUv.y) * 0.45;
          gl_FragColor.rgb += vec3(1.0, 0.96, 0.88) * exp(-pow((sx - uSheen) * 9.0, 2.0)) * uSheenA;
        #endif`);
    };
    const bm = new MeshStandardMaterial({ map: ph, roughness: .75, metalness: 0 });
    const cm = new MeshStandardMaterial({ color: 0xd9b45c, metalness: 1, roughness: .3, map: ph, bumpMap: ph, bumpScale: 3, envMapIntensity: 1.5 });
    const side = new MeshStandardMaterial({ color: 0xd9b45c, metalness: 1, roughness: .2, envMapIntensity: 1.5 });
    const coinMesh = new Mesh(new CylinderGeometry(52, 52, 11, 64), [side, cm, cm]);
    coinMesh.rotation.x = Math.PI / 2;
    return {
      box: [edge, edge, edge, edge, fm, bm], coin: [coinMesh],
      dress: (o, img, metal) => {
        const front = new CanvasTexture(printCanvas(img, o.flat, o.grade, o.mat));
        const face = new CanvasTexture(coinCanvas(o.grade));
        for (const t of [front, face]) { t.colorSpace = SRGBColorSpace; t.anisotropy = 8; }
        fm.map = front; fm.emissiveMap = front;
        // 밝기는 값(uniform)만 바꾼다 — 셰이더를 다시 굽지 않는다
        const gain = o.print ?? 1;
        fm.color.setScalar(gain); fm.emissiveIntensity = .5 * gain;
        cm.map = face; cm.bumpMap = face;
        // 카드 테두리는 판(피날레면 피날레 금), 메달은 등급 — 피날레의 D 메달은 은이다
        edge.color.set(metal);
        const medal = TIER[tierOf(o.grade, false)].metal;
        for (const m of [cm, side]) m.color.set(medal);
        return [front, face];
      },
      rear: (o) => { const t = this.rearTex(o); bm.map = t; return [t]; },
      bare: () => { fm.map = ph; fm.emissiveMap = ph; bm.map = ph; cm.map = ph; cm.bumpMap = ph; },
    };
  }

  /**
   * 셰이더를 미리 굽는다. 티켓을 고르는 동안 불러 두면 결과가 뜰 때 멈칫하지 않는다.
   * 한 번 구운 것은 재질이 살아 있는 한 다시 굽지 않는다.
   */
  warm() {
    if (!this.warming) this.warming = (async () => {
      if (this.kit.ready) { await loadBake(); this.kit.ready(); }
      await this.gl.compile(this.scene, this.cam);
    })();
    return this.warming;
  }

  /** 등급 엠블럼을 미리 새긴다 — 셰이더를 다 데운 뒤에 */
  async prime(grades: string[]) {
    if (!this.flip || !bakeOn()) return;
    await this.warm();
    await primeEmblems(grades);
  }

  /** 이번 판 그림을 그려 끼운다. 그 사이 다른 판이 시작했으면 false */
  private async dressUp(o: Look, my: number, calm: boolean) {
    const img = o.front ? await loadImg(o.front) : null;
    if (my !== this.token) return false;
    if (this.kit.ready) { await loadBake([o.grade]); if (my !== this.token) return false; }
    // 미리 그릴 때는 손님이 표를 만지는 중이다 — 그리기와 올리기를 나눠 한가한 틈에 하나씩
    const rest = () => (calm ? new Promise<void>((ok) => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(() => ok(), { timeout: 400 }); else setTimeout(ok, 60);
    }) : null);
    if (calm) { await rest(); if (my !== this.token) return false; }
    this.tex = this.kit.dress(o, img, TIER[o.tier].metal);
    for (const t of this.tex) {
      if (calm) { await rest(); if (my !== this.token) return false; }
      this.gl.r.initTexture(t);
    }
    this.made = keyOf(o);
    return true;
  }

  /** 표를 여는 동안 결과 그림을 미리 그려 둔다 — 화면에는 아무것도 안 보인다 */
  async prep(o: Look) {
    if (!this.flip || !this.gl.ok || this.live || this.opts || this.made === keyOf(o)) return;
    const my = ++this.token;
    this.release();
    await this.warm();
    if (my === this.token) await this.dressUp(o, my, true);
  }

  /** 결과 화면이 열릴 때 */
  async play(o: PlayOpts) {
    if (!this.gl.ok) throw new Error('webgl');
    const my = ++this.token, have = this.flip && !this.live && this.made === keyOf(o);
    this.gl.halt(this);
    if (!have) this.release();
    this.opts = o; this.T = TIER[o.tier];
    this.gl.attach(o.host);

    if (!have && !await this.dressUp(o, my, false)) return;
    const K = this.kit, T = this.T;
    if (this.flip) this.borrow(take());
    if (!this.lent) { const b = K.rear(o); this.tex.push(...b); this.gl.r.initTexture(b[0]); }
    K.coin.scale.setScalar(.001);

    this.rays.u.uCol.value.set(T.ray); this.rays2.u.uCol.value.set(T.ray2);
    this.rays.u.uAmp.value = 0; this.rays2.u.uAmp.value = 0;
    this.bok.u.uCol.value.set(T.bokeh); this.bok.u.uAmp.value = 0;
    // 밝은 판에 더한 빛은 바래 보인다 — 빛줄기는 줄이고 빛 망울은 끈다. 금속은 밝은 주변을 비춘다
    this.rayK = o.dark ? 1 : this.flip ? .25 : .45; this.bokK = o.dark ? 1 : 0;
    this.scene.environment = o.dark ? this.gl.env : this.gl.envLight;
    this.sheen.uSheenA.value = 0; this.gloss.value.set(0, 0, 0);
    this.hand = null; this.held = 0;
    this.tilt.x = this.tilt.y = this.spin.x = this.spin.y = 0;
    this.conf.setTier(T);

    // 셰이더는 보통 이미 구워져 있다
    await this.warm();
    if (my !== this.token) return;

    for (const x of [K.card, K.coin, K.shadow]) x.visible = true;
    this.live = true;
    this.revealed = false; this.cued = false; this.shake = 0; this.punch = 0;
    this.t0 = 0;
    this.gl.run(this);
  }

  /** 개봉에서 온 쪽지 · 색종이 · 빛 망울을 이 장면에 옮겨 놓는다 */
  private borrow(l: Lent | null) {
    this.lent = l;
    if (!l) return;
    l.conf.front = this.conf.front;
    this.scene.add(l.slip, l.conf.foil, l.conf.paper, l.bok.pts);
    // 첫 그림부터 앞뒤를 카메라 쪽으로 가린다(turn) — 카메라 자리는 첫 update 끝에야 정해진다
    this.cam.position.set(0, 0, this.gl.D);
    this.from.copy(l.slip.position); this.fromRx = l.slip.rotation.x; this.fromK = l.slip.scale.x;
  }
  private giveBack() { const l = this.lent; this.lent = null; l?.give(); }

  /** 손가락 — 카드 가운데에서 오른쪽 · 위가 +1. 떼면 null */
  touch(x: number | null, y = 0) {
    const c = (v: number) => Math.max(-1, Math.min(1, v));
    this.hand = x === null || !this.flip ? null : { x: c(x), y: c(y) };
  }

  /** 결과 화면을 떠날 때 — 캔버스를 떼고 이번 판 그림을 돌려준다. 렌더러와 재질은 남긴다 */
  stop() {
    this.token++;
    const host = this.opts?.host;
    this.gl.release(this);
    if (host) this.gl.drop(host);
    this.release();
    reclaim();
    this.opts = null;
  }

  private release() {
    this.live = false; this.made = '';
    this.giveBack();
    const K = this.kit;
    for (const x of [K.card, K.coin, K.shadow]) x.visible = false;
    K.bare();
    this.tex.forEach((t) => t.dispose()); this.tex = [];
    this.conf.parkAll();
  }

  resize() {
    const g = this.gl;
    g.fitCam(this.cam);
    const big = Math.max(g.W, g.H) * 3;
    this.rays.mesh.scale.set(big, big, 1); this.rays2.mesh.scale.set(big, big, 1);
    this.bok.u.uBox.value.set(g.W * .95, g.H * .7, 1300);
    this.conf.W = g.W; this.conf.H = g.H; this.conf.D = g.D;
    this.measure();
  }
  lighten() { this.conf.rainTarget = Math.round(this.conf.rainTarget * .6); }
  lost() { this.live = false; this.opts?.onLost?.(); }

  /** 글자 층에 비워 둔 자리를 재서 3D 좌표로 옮긴다 */
  private measure() {
    const o = this.opts; if (!o) return;
    const c = this.gl.canvas.getBoundingClientRect();
    const at = (el: HTMLElement, v: Vector3) => {
      const b = el.getBoundingClientRect();
      v.set(b.left + b.width / 2 - c.left - c.width / 2, c.top + c.height / 2 - (b.top + b.height / 2), 0);
      return b;
    };
    const cb = at(o.cardSlot, this.cardAt);
    const nb = at(o.coinSlot, this.coinAt);
    // 칸이 정사각형이 아닐 수 있다(남는 높이를 받아 늘어난다) — 들어가는 가장 큰 정사각형
    this.cardSize = Math.max(120, Math.min(cb.width, cb.height));
    this.coinK = nb.height ? Math.min(1.2, nb.height / 104) : 1;
    this.kit.box.scale.set(this.cardSize, this.cardSize, this.flip ? this.cardSize : 10);
    for (const R of [this.rays, this.rays2]) R.mesh.position.set(this.cardAt.x, this.cardAt.y, -560);
  }

  update(dt: number, t: number) {
    if (!this.live) return;
    // 첫 그림이 나오는 순간부터 센다 — 준비가 길어져도 앞부분을 건너뛰지 않는다
    if (!this.t0) this.t0 = t;
    const K = this.kit, T = this.T;
    const lt = t - this.t0;
    // 처음 몇 초는 글자 층이 자리 잡는 중일 수 있다(글꼴 · QR) — 자리를 계속 다시 잰다
    if (lt < 2.5 && t >= this.nextM) { this.nextM = t + .1; this.measure(); }
    this.rays.u.uTime.value = t; this.rays2.u.uTime.value = t;
    this.bok.u.uTime.value = t; this.bok.u.uScale.value = this.gl.uScale;
    this.conf.update(dt, t);

    const fade = eOutCubic(c01(lt / 1.2));
    this.rays.u.uAmp.value = T.rayAmp * fade * this.rayK;
    this.rays2.u.uAmp.value = T.ray2Amp * fade * this.rayK;
    this.bok.u.uAmp.value = fade * this.bokK;
    if (this.flip) this.lean(dt);
    if (this.lent) this.turn(this.lent, dt, t, lt, fade);
    else this.fly(lt);

    if (!this.cued && lt >= CUE) { this.cued = true; this.opts?.onReveal?.(); }
    if (!this.revealed && lt >= 1.12) {
      this.revealed = true;
      this.punch = 1; this.shake = this.reduce ? 0 : T.shake;
      // 카드 뒤 테두리 안쪽에서 고리로 터뜨린다 — 뒤집혀 나온 상품을 덮지 않고 둘레로 쏟아진다
      this.conf.burst(new Vector3(this.cardAt.x, this.cardAt.y, -30), T.burst, T.power, this.cardSize);
      this.conf.startRain(Math.round(T.rain * (this.reduce ? .5 : 1) * (this.gl.lite ? .6 : 1)));
    }

    // 등급 메달 — 튀어나온다
    const kc = c01((lt - 1.3) / .55);
    K.coin.scale.setScalar(Math.max(.001, eOutBack(kc)) * this.coinK);
    if (this.flip) {
      // 한 바퀴 돌아 정면을 보고 멈춘다. 그 뒤로는 살짝 흔들려 새긴 글자에 빛이 흐른다
      const ks = eOutCubic(c01((lt - 1.3) / 1.3));
      K.coin.rotation.y = -Math.PI * 2 * (1 - ks) + (Math.sin(lt * 1.25) * .2 + this.tilt.y * 1.1) * ks;
      K.coin.rotation.x = (Math.sin(lt * .9 + 1) * .12 + this.tilt.x * 1.1) * ks;
    } else K.coin.rotation.y += dt * 2.5; // 예전 — 계속 돈다
    K.coin.position.set(this.coinAt.x, this.coinAt.y + Math.sin(lt * 2) * 3, 0);

    // 앞면을 훑고 지나가는 광택 한 줄 — 3.2초마다
    const cyc = (lt - 1.4) % 3.2;
    if (lt > 1.4 && cyc < 1.15) {
      this.sheen.uSheen.value = -0.5 + 2.4 * (cyc / 1.15);
      this.sheen.uSheenA.value = 0.11 * T.glint;
    } else this.sheen.uSheenA.value = 0;
    if (this.flip) this.sheen.uSheenA.value *= 1 - this.held;

    // 카메라 — 천천히 숨 쉬듯 흔들리고, 터질 때 한 번 다가왔다 물러난다
    const p = this.cam.position;
    p.set(Math.sin(t * .31) * 24, Math.sin(t * .23) * 16, this.gl.D * (1 + this.punch * .08));
    if (this.shake > 0) {
      p.x += (Math.random() - .5) * 34 * this.shake; p.y += (Math.random() - .5) * 34 * this.shake;
      this.shake = Math.max(0, this.shake - dt * 1.4);
    }
    this.punch = Math.max(0, this.punch - dt * 1.7);
    this.cam.lookAt(0, 0, 0);
  }

  /** 넘겨받은 쪽지가 없을 때 — 등급 쪽지가 멀리서 날아와 뒤집힌다 */
  private fly(lt: number) {
    const K = this.kit;
    // 쪽지가 멀리서 돌며 날아오고, 도착 직전에 뒤집혀 앞면(상품)이 나온다
    const k = c01(lt / 1.25), c = K.card, settle = Math.max(0, lt - 1.25);
    c.position.set(this.cardAt.x, this.cardAt.y - 100 * (1 - eOutCubic(k)), -1300 * (1 - eOutCubic(k)));
    // 뒷면인 채로 날아와 딱 한 번 뒤집힌다. 여러 바퀴 돌리면 0.3초쯤 상품이 먼저 비친다.
    // 앞면이 돌아오는 때는 0.94초 그대로 — 팡파레(CUE)를 그 박자에 맞춰 두었다
    c.rotation.y = Math.PI * (1 - sstep(.5, 1, k)) + .6 * (1 - k) * (1 - k) + (k >= 1 ? Math.sin(settle * 1.1) * .075 + this.tilt.y : 0);
    c.rotation.x = -(1 - eOutCubic(k)) + (k >= 1 ? Math.sin(settle * .9) * .045 + this.tilt.x : 0);
    if (k >= 1) c.position.y += Math.sin(settle * 1.3) * 7;
    c.scale.setScalar(.5 + .5 * eOutBack(k));
    // 그늘은 늘 카드 뒤에 — 뒤집히는 동안 카드 한쪽이 그늘 판보다 뒤로 가면 뒷면에 회색 삼각형이 걸린다
    const back = (Math.abs(Math.sin(c.rotation.y)) + Math.abs(Math.sin(c.rotation.x))) * this.cardSize * .55 * c.scale.x;
    K.shadow.position.set(this.cardAt.x + 10, c.position.y - 26, c.position.z - 60 - back);
    K.shadow.scale.set(this.cardSize * 1.5, this.cardSize * 1.5, 1);
    K.shMat.opacity = (this.opts?.dark ? .7 : .42) * eOutCubic(k);
  }

  /**
   * 그 자리에서 뒤집기 — 아래쪽 끝이 손님 쪽으로 들리며 세로로 한 번 넘어간다.
   * 옆면만 보이는 순간에 쪽지를 카드로 바꾼다. 세로로 넘기면 그때 높이가 0 이라, 납작한 쪽지가
   * 네모난 카드가 되어도 모양이 튀지 않는다. 폭은 넘어가는 동안 천천히 맞춘다
   */
  private turn(l: Lent, dt: number, t: number, lt: number, fade: number) {
    const K = this.kit, c = K.card, S = this.cardSize, dark = !!this.opts?.dark;
    const th = flipAngle(lt), half = c01(th / (Math.PI / 2)), k = c01((lt - FLIP.mid) / (FLIP.end - FLIP.mid));
    const go = sstep(.04, 1.25, lt), settle = Math.max(0, lt - FLIP.end), idle = sstep(0, 1, settle) * (1 - this.held);
    // 화면 앞으로 들렸다가 내려앉는다
    const lift = Math.pow(Math.sin(Math.PI * c01((lt - .08) / 1.45)), 2);
    const p = c.position.lerpVectors(this.from, this.cardAt, go);
    p.y += S * .05 * lift + Math.sin(settle * 1.3) * 7 * idle; p.z += S * .42 * lift;
    const rz = Math.sin(Math.PI * c01((lt - .2) / 1.3)) * -.045;

    // 옆면이 되는 때의 폭 — 쪽지 폭과 카드 폭의 사이
    const w0 = l.w * this.fromK, wm = w0 + (S - w0) * .55;
    const s = l.slip;
    s.position.copy(p);
    s.rotation.set(this.fromRx * (1 - half) + .1 * Math.sin(Math.PI * c01(lt / .5)) - th, 0, rz);
    s.scale.setScalar(this.fromK * (1 + (wm / w0 - 1) * sstep(.1, FLIP.mid, lt)));
    c.rotation.set(Math.PI - th + Math.sin(settle * .9) * .045 * idle + this.tilt.x * k,
      Math.sin(settle * 1.1) * .075 * idle + this.tilt.y * k, rz);
    c.scale.setScalar(1 + (wm / S - 1) * (1 - eOutCubic(k)));
    // 종이에서 카드로 — 두께가 차오른다
    c.scale.z *= .25 + .75 * sstep(0, .35, k);

    // 앞뒤는 카메라에서 본 방향으로 가린다 — 화면 가운데가 아니면 90도보다 조금 이르거나 늦다
    s.updateMatrixWorld();
    const e = s.matrixWorld.elements, q = this.cam.position;
    const paper = th < Math.PI * .75 && e[8] * (q.x - p.x) + e[9] * (q.y - p.y) + e[10] * (q.z - p.z) > 0;
    s.visible = paper; c.visible = !paper;
    l.time.value = t; l.tilt.set(Math.sin(t * .8) * .06, s.rotation.x * .9);

    // 넘겨받은 빛줄기 세기에서 이어 간다. 빛은 카드를 따라 올라간다
    this.rays.u.uAmp.value = l.ray + (this.T.rayAmp * this.rayK - l.ray) * fade;
    for (const R of [this.rays, this.rays2]) R.mesh.position.set(p.x, this.from.y + (this.cardAt.y - this.from.y) * go, -560);
    l.bok.u.uTime.value = t; l.bok.u.uScale.value = this.gl.uScale;
    if (lt < 1) l.bok.u.uAmp.value = .6 * this.bokK * (1 - lt); else l.bok.pts.visible = false;
    // 다 떨어지면 안 그린다 — 안 보여도 수백 장을 매번 훑는 값이 든다
    l.conf.update(dt, t); l.conf.foil.visible = l.conf.paper.visible = !l.conf.still;

    const back = (Math.abs(Math.sin(th)) + Math.abs(Math.sin(this.tilt.x)) + Math.abs(Math.sin(this.tilt.y))) * S * .55;
    K.shadow.position.set(p.x + 10, p.y - 26, p.z - 60 - back);
    K.shadow.scale.set((w0 + (S - w0) * go) * 1.5, (l.h * this.fromK * (1 - k) + S * k) * 1.5, 1);
    // 들려 있는 동안은 그늘이 옅다 — 밝은 판에서 회색 구름처럼 떠 보인다
    K.shMat.opacity = (dark ? .7 : .42) * sstep(0, .5, lt) * (1 - (dark ? .4 : .8) * lift);
  }

  /** 손가락을 따라 기운다 — 떼면 용수철처럼 한 번 지나쳤다가 제자리로 */
  private lean(dt: number) {
    const h = this.hand, A = .36;
    this.held += ((h ? 1 : 0) - this.held) * Math.min(1, dt * (h ? 9 : 2.5));
    const step = (key: 'x' | 'y', to: number) => {
      this.spin[key] += ((to - this.tilt[key]) * 130 - this.spin[key] * (h ? 21 : 11)) * dt;
      this.tilt[key] += this.spin[key] * dt;
    };
    step('x', h ? -h.y * A : 0); step('y', h ? h.x * A : 0);
    // 빛은 기운 만큼 반대로 미끄러진다
    this.gloss.value.set(-this.tilt.y * 1.7, -this.tilt.x * 1.7, .1 * this.held);
  }
}

const keyOf = (o: Look) => JSON.stringify([o.grade, o.tier, o.front, o.flat, o.mat, o.print, o.slip, o.frame, o.dark]);

let stage: Stage | null = null;
/** 결과 장면은 하나만 — 몇 번을 열든 같은 것을 다시 쓴다. WebGL 이 안 되면 null */
export function getStage() {
  const gl = getGl();
  if (!gl) return null;
  if (!stage) stage = new Stage(gl);
  return stage;
}
export type { Stage };
