"""
구운 재료를 앱에서 쓰는 크기로 묶는다 → public/fx3d/*.webp   (bake-fx.py 다음에 돌린다)

  python scripts/pack-fx.py <bake-fx 가 내보낸 폴더>        numpy · scipy · Pillow

글자 한 장 = 2×2 칸 흑백:  [ 좌우 기울기 | 위아래 기울기 ]
                           [ 글자 자리   | 둘레 그늘     ]
색 채널에 나눠 담지 않는 이유 — 손실 WebP 는 색을 반으로 줄여 담아서 기울기가 뭉개진다. 밝기는 그대로 남는다.
기울기는 0.5 가 평평함, 위쪽이 +. 앱은 fx3d/baked.ts 에서 한 번 풀어 텍스처로 만든다.
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'fx3d')
os.makedirs(OUT, exist_ok=True)
CELL = 384       # 글자 한 칸(px) — 태블릿에서 글자 판은 약 330px 로 보인다
BIG = 2048
BEVEL = .026     # 깎인 폭(글자 크기 = 1)
SLOPE = 1.5      # 바깥 끝의 가파르기
total = 0


def load(name):
    a = np.asarray(Image.open(os.path.join(SRC, name)).convert('RGB'), dtype=np.float64)
    return a[..., 0] / 255


def small(a, n):
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((n, n), Image.BOX if a.shape[0] % n == 0 else Image.LANCZOS))


def gray(a):
    return (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)


def save(im, name, q):
    global total
    p = os.path.join(OUT, name)
    im.save(p, 'WEBP', quality=q, method=6)
    n = os.path.getsize(p); total += n
    print(f'{name:14s} {im.size[0]}x{im.size[1]}  {n / 1024:.1f} KB')


def slopes(h):
    """높이(px 단위) → 표면 방향의 x · y. 그림의 아래쪽이 +행이므로 y 는 뒤집는다"""
    gy, gx = np.gradient(h)
    nx, ny = -gx, gy
    k = 1 / np.sqrt(nx * nx + ny * ny + 1)
    return nx * k, ny * k


for ch in 'ABCDEFGH':
    m = load(f'{ch}_m.png')
    assert m.shape == (BIG, BIG), m.shape
    ink = m > .5
    w = BEVEL * BIG
    d = nd.distance_transform_edt(ink)
    t = np.clip(d / w, 0, 1)
    h = SLOPE * w * (t - t * t / 2)              # 바깥은 가파르고 안으로 갈수록 눕는다
    out = nd.distance_transform_edt(~ink)
    h -= np.where(ink, 0, 5.0 * np.exp(-out / (w * .7)))   # 눌린 둘레 — 종이가 글자 쪽으로 살짝 꺼진다
    h = nd.gaussian_filter(h, 3.2)
    nx, ny = slopes(h)
    ao = load(f'{ch}_ao.png')
    ao = np.where(small(m, ao.shape[0]) > .5, 1, ao)       # 그늘은 종이 쪽만
    ao = nd.gaussian_filter(ao, 1)
    top = np.hstack([small(nx, CELL) * .5 + .5, small(ny, CELL) * .5 + .5])
    bot = np.hstack([small(m, CELL), small(ao, CELL)])
    save(Image.fromarray(gray(np.vstack([top, bot]))), f'l-{ch.lower()}.webp', 86)

for name in ('gold', 'copper', 'silver'):
    im = Image.open(os.path.join(SRC, f'mat_{name}.png')).convert('RGB').resize((192, 192), Image.LANCZOS)
    save(im, f'm-{name}.webp', 90)

# ---- 종이 — 면 섬유가 얽힌 결. 이음새 없이 반복된다. 같은 2×2 칸(넷째 칸은 비움)
N, rng = 256, np.random.default_rng(12)
fy, fx = np.meshgrid(np.fft.fftfreq(N), np.fft.fftfreq(N), indexing='ij')
f = np.hypot(fx, fy)


def noise(lo, hi):
    s = np.fft.fft2(rng.standard_normal((N, N))) * np.exp(-(f / hi) ** 2) * (1 - np.exp(-(f / lo) ** 2))
    a = np.real(np.fft.ifft2(s))
    return a / a.std()


S = 3
fib = np.zeros((N * S, N * S))
for _ in range(620):
    x, y, a = rng.uniform(0, N * S), rng.uniform(0, N * S), rng.uniform(0, 2 * np.pi)
    turn, n, v = rng.normal(0, .012), int(rng.uniform(30, 130)), rng.uniform(.4, 1)
    for i in range(n):
        x += np.cos(a); y += np.sin(a); a += turn + rng.normal(0, .02)
        k = v * np.sin(np.pi * i / n)
        j0, i0 = int(y) % (N * S), int(x) % (N * S)
        fib[j0, i0] = max(fib[j0, i0], k)
fib = nd.gaussian_filter(fib, 1.5, mode='wrap')
fib = fib.reshape(N, S, N, S).mean((1, 3)); fib /= fib.max()
h = noise(.02, .09) * .32 + noise(.1, .3) * .16 + fib * 1.9
h = np.pad(h, 8, mode='wrap')
nx, ny = slopes(h * .9)
nx, ny = nx[8:-8, 8:-8], ny[8:-8, 8:-8]
tone = .5 + .012 * noise(.015, .06) + .028 * noise(.12, .4) + .15 * (fib - fib.mean())
sheet = np.vstack([np.hstack([nx * .5 + .5, ny * .5 + .5]), np.hstack([tone, np.full((N, N), .5)])])
save(Image.fromarray(gray(sheet)), 'paper.webp', 62)
print(f'합계 {total / 1024:.1f} KB')
