"""
3D 연출 재료 굽기 — 등급 글자(A~H)의 윤곽과 그늘, 금박이 비출 스튜디오(matcap).

쓰는 법 (kuventing/app 에서)
  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P scripts/bake-fx.py -- <중간 폴더>
  python scripts/pack-fx.py <중간 폴더>        → public/fx3d/*.webp

왜 굽나
  - 글자를 기기 글꼴로 그리면 태블릿마다 모양이 다르다(안드로이드에는 Georgia 가 없다).
  - 깎인 모서리 · 글자 둘레의 그늘 · 스튜디오 조명이 비친 금속은 실시간으로 계산하기엔 무겁다.

내보내는 것 (PNG)
  <글자>_m.png   글자 자리(흰색) — 크게 굽는다. 깎인 모서리는 pack-fx.py 가 이 윤곽에서 계산한다
                 (Blender 글자 모서리는 획 끝이 날카로우면 면이 꼬여 점이 박힌다)
  <글자>_ao.png  구석의 그늘 — 글자가 종이에 닿은 자리가 어둡다
  mat_<금속>.png 금속 공 — 표면 방향으로 색을 찾아 쓴다(matcap)
"""
import bpy, math, os, sys

OUT = sys.argv[sys.argv.index('--') + 1]
os.makedirs(OUT, exist_ok=True)
FONT = 'C:/Windows/Fonts/georgiab.ttf'
PX = 512
# 구운 판 한 변 = Blender 글자 크기 1. 대문자 높이가 한 변의 0.54 다 — 쪽지에 앉히는 크기는 fx3d/paint.ts 의 bakedAt
BOX = 1.0

sc = bpy.context.scene


def wipe():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def camera(scale):
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = scale
    o = bpy.data.objects.new('c', cam); o.location = (0, 0, 10)
    sc.collection.objects.link(o); sc.camera = o


def setup(samples, px, raw=True):
    sc.render.engine = 'CYCLES'
    try:
        p = bpy.context.preferences.addons['cycles'].preferences
        p.compute_device_type = 'OPTIX'; p.get_devices()
        for d in p.devices: d.use = True
        sc.cycles.device = 'GPU'
    except Exception as e:
        print('GPU 없이 굽는다', e)
    sc.cycles.samples = samples
    sc.cycles.use_denoising = not raw
    sc.cycles.filter_width = 1.2
    sc.render.resolution_x = sc.render.resolution_y = px
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Raw' if raw else 'Standard'
    sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGB'
    sc.render.image_settings.color_depth = '16'


def emit(name, build):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    build(nt, em)
    return m


def mat_ao(nt, em):
    n = nt.nodes.new('ShaderNodeAmbientOcclusion'); n.samples = 16
    n.inputs['Distance'].default_value = .16
    nt.links.new(n.outputs['Color'], em.inputs['Color'])


def flat(v):
    def f(nt, em): em.inputs['Color'].default_value = (v, v, v, 1)
    return f


def shot(path):
    sc.render.filepath = os.path.join(OUT, path)
    bpy.ops.render.render(write_still=True)


def world(v):
    w = bpy.data.worlds.new('w'); w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (v, v, v, 1)
    sc.world = w
    return w


def letters():
    font = bpy.data.fonts.load(FONT)
    for ch in 'ABCDEFGH':
        wipe(); world(0); camera(BOX)
        cu = bpy.data.curves.new('t', 'FONT'); cu.body = ch; cu.font = font
        cu.size = 1; cu.align_x = 'CENTER'
        # 깎인 모서리 — 좁고 또렷하게. 깎은 만큼 글자가 뚱뚱해지지 않게 안으로 당긴다
        cu.bevel_depth = .021; cu.bevel_resolution = 2; cu.offset = -.0205; cu.extrude = .012
        cu.resolution_u = 32
        o = bpy.data.objects.new('t', cu); sc.collection.objects.link(o)
        bpy.context.view_layer.update()
        # 가운데 맞춤 — 글자 획의 실제 가운데. 자리는 앱이 정한다
        bb = [o.matrix_world @ __import__('mathutils').Vector(c) for c in o.bound_box]
        xs, ys, zs = zip(*[(v.x, v.y, v.z) for v in bb])
        o.location = (-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, -min(zs) - .012)
        print('BOX', ch, round(max(xs) - min(xs), 4), round(max(ys) - min(ys), 4), round(max(zs) - min(zs), 4))
        me = bpy.data.meshes.new('p')
        me.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)])
        p = bpy.data.objects.new('p', me); sc.collection.objects.link(p)
        AO, W, K = emit('ao', mat_ao), emit('w', flat(1)), emit('k', flat(0))
        for tag, a, b, n, px in (('ao', AO, AO, 32, PX), ('m', W, K, 8, PX * 4)):
            setup(n, px)
            cu.materials.clear(); cu.materials.append(a)
            me.materials.clear(); me.materials.append(b)
            shot(f'{ch}_{tag}.png')


def area(loc, size, power, color=(1, 1, 1)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'RECTANGLE'
    l.size, l.size_y = size; l.energy = power; l.color = color
    o = bpy.data.objects.new('a', l); o.location = loc
    d = -__import__('mathutils').Vector(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(o)


METAL = {
    'gold': ((.95, .60, .19), .27),
    'copper': ((.90, .43, .23), .27),
    'silver': ((.82, .86, .92), .25),
}


def matcaps():
    for name, (col, rough) in METAL.items():
        wipe(); setup(256, 256, raw=False)
        w = world(0)
        # 주변 — 위는 밝고 아래는 어둡다. 평평한 글자 면은 공의 한가운데를 비추므로
        # 그 둘레에 밝음 → 어둠 비탈을 둔다. 표가 기울면 이 비탈이 글자를 타고 흐른다
        nt = w.node_tree; bg = nt.nodes['Background']
        tc = nt.nodes.new('ShaderNodeTexCoord'); sx = nt.nodes.new('ShaderNodeSeparateXYZ')
        ramp = nt.nodes.new('ShaderNodeValToRGB'); mp = nt.nodes.new('ShaderNodeMapRange')
        mp.inputs['From Min'].default_value = -1
        nt.links.new(tc.outputs['Generated'], sx.inputs[0]); nt.links.new(sx.outputs['Y'], mp.inputs['Value'])
        nt.links.new(mp.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])
        e = ramp.color_ramp.elements
        e[0].position = 0; e[0].color = (.30, .25, .21, 1)
        e[1].position = 1; e[1].color = (.80, .79, .77, 1)
        for pos, v in ((.22, .20), (.42, .42), (.60, 1.0), (.74, .62)):
            x = e.new(pos); x.color = (v, v * .98, v * .95, 1)
        camera(2.0)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=64, radius=1)
        s = bpy.context.object; bpy.ops.object.shade_smooth()
        m = bpy.data.materials.new('m'); m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*col, 1)
        b.inputs['Metallic'].default_value = 1; b.inputs['Roughness'].default_value = rough
        s.data.materials.append(m)
        area((-4.6, 4.8, 2.6), (4.5, 1.6), 620)         # 왼쪽 위 큰 창 — 깎인 모서리의 왼쪽 위가 번쩍인다
        area((5.2, 1.2, 1.4), (.8, 4.5), 150)           # 오른쪽 가는 띠
        area((-1, -5, 1.0), (4, .6), 45, (1, .82, .6))  # 아래 되비침
        shot(f'mat_{name}.png')


WHAT = sys.argv[-1]
if WHAT != 'metal': letters()
if WHAT != 'letters': matcaps()
print('DONE')
