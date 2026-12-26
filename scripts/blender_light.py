"""Path-traces the daylight that the real-time renderer cannot: sky light and its bounces.
   blender -b -P scripts/blender_light.py -- city|room <city.json> <out.png>
city: top-down map of sky light reaching street level across the whole modelled area
room: daylight in the dining room, floor on the left half, ceiling on the right
"""
import bpy, json, math, sys
what, src, out = sys.argv[sys.argv.index('--') + 1:][:3]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection
sc.render.engine = 'CYCLES'
pr = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        pr.compute_device_type = kind; pr.get_devices()
        if any(d.type == kind for d in pr.devices):
            for d in pr.devices: d.use = d.type == kind
            sc.cycles.device = 'GPU'; print('DEVICE', kind); break
    except TypeError: pass
sc.view_settings.view_transform = 'Standard' if 'Standard' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else sc.view_settings.view_transform
def mat(name, c):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = 1; return m
def mesh(name, v, f, m):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.materials.append(m); o = bpy.data.objects.new(name, me); col.objects.link(o); return o
def target(o, w, h):
    img = bpy.data.images.new('bake', w, h, float_buffer=True); m = o.data.materials[0]; n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; m.node_tree.nodes.active = n
    uv = o.data.uv_layers.new(name='UV'); return img, uv
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True; bg = world.node_tree.nodes['Background']
bk = sc.render.bake; bk.use_pass_direct = True; bk.use_pass_indirect = True; bk.use_pass_color = False; bk.margin = 2
def run(o, samples):
    sc.cycles.samples = samples; sc.cycles.max_bounces = 5; sc.cycles.use_denoising = False
    for x in col.objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='DIFFUSE')

if what == 'city':
    bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1
    d = json.load(open(src)); H, CX, CZ = 1800, 800, 600; v, f = [], []
    rings = [(b[0]/10, b[1]/10, [(b[k]/10, b[k+1]/10) for k in range(4, len(b), 2)]) for b in d['buildings']]
    rings.append((49, 0, [(-37.5, -18.5), (7.1, -18.5), (7.1, 11.1), (-37.5, 11.1)]))
    for cx, cz in ((850, 747), (796, 775)): rings.append((179, 0, [(cx+17*math.cos(a*math.pi/8), cz+17*math.sin(a*math.pi/8)) for a in range(16)]))
    rings.append((337, 0, [(1256, -466), (1336, -466), (1336, -394), (1256, -394)]))
    for h, b, r in rings:
        n = len(v); k = len(r); v += [(x, -z, b) for x, z in r] + [(x, -z, h) for x, z in r]
        f += [(n+i, n+(i+1) % k, n+k+(i+1) % k, n+k+i) for i in range(k)] + [tuple(range(n+k, n+2*k))]
    mesh('blocks', v, f, mat('stone', (.5, .47, .43)))
    g = mesh('ground', [(CX-H, -(CZ+H), 0), (CX+H, -(CZ+H), 0), (CX+H, -(CZ-H), 0), (CX-H, -(CZ-H), 0)], [(0, 1, 2, 3)], mat('ground', (.35, .35, .33)))
    img, uv = target(g, 1024, 1024)
    for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[i].uv = c
    run(g, 160)
else:
    # the sun comes in from the south-east, matching src/world/shared.ts
    bg.inputs[0].default_value = (.55, .75, 1, 1); bg.inputs[1].default_value = 1.1
    x0, x1, z0, z1, h, sill, head = -11, 7, -7, 11, 4.7, .95, 4.15
    white, teal, dark = mat('floor', (.42, .43, .43)), mat('wall', (.16, .30, .32)), mat('ceil', (.55, .5, .42))
    def quad(n, a, b, c, d, m): return mesh(n, [(p[0], -p[2], p[1]) for p in (a, b, c, d)], [(0, 1, 2, 3)], m)
    quad('w', (x0, 0, z0), (x0, 0, z1), (x0, h, z1), (x0, h, z0), teal); quad('n', (x0, 0, z0), (x1, 0, z0), (x1, h, z0), (x0, h, z0), teal)
    for a, b in ((0, sill), (head, h)): quad('s', (x0, a, z1), (x1, a, z1), (x1, b, z1), (x0, b, z1), teal); quad('e', (x1, a, z0), (x1, a, z1), (x1, b, z1), (x1, b, z0), teal)
    quad('street', (-300, -.1, -300), (300, -.1, -300), (300, -.1, 300), (-300, -.1, 300), mat('street', (.4, .4, .38)))
    li = bpy.data.lights.new('sun', 'SUN'); li.energy = 9; li.color = (1, .93, .82); li.angle = .01; s = bpy.data.objects.new('sun', li); col.objects.link(s)
    from mathutils import Vector
    s.rotation_euler = Vector((.55, -.56, .62)).to_track_quat('Z', 'Y').to_euler()
    v = [(x0, -z1, 0), (x1, -z1, 0), (x1, -z0, 0), (x0, -z0, 0)]; g = mesh('surfaces', v + [(x, y, h) for x, y, _ in v], [(0, 1, 2, 3), (7, 6, 5, 4)], white)
    img, uv = target(g, 256, 128)
    for i, c in enumerate(((0, 0), (.5, 0), (.5, 1), (0, 1), (.5, 1), (1, 1), (1, 0), (.5, 0))): uv.data[i].uv = c
    bk.use_pass_direct = False # the shadow map already draws the direct sun
    run(g, 900)
import array
px = array.array('f', [0])*len(img.pixels); img.pixels.foreach_get(px)
k = 1.0 if what == 'city' else 2.6
print('RANGE', max(px[0::4]), sum(px[0::4])/(len(px)/4))
for i in range(0, len(px), 4):
    for c in range(3): px[i+c] = min(1, max(0, px[i+c]*k))**.5   # stored as a square root for precision in the dark
save = bpy.data.images.new('out', img.size[0], img.size[1], float_buffer=False); save.colorspace_settings.name = 'Non-Color'; save.pixels.foreach_set(px); save.filepath_raw = out; save.file_format = 'PNG'; save.save()
