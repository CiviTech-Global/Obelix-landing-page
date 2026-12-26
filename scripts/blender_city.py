"""Models the street and river furniture of River North and exports public/models/city.glb
   blender -b -P scripts/blender_city.py -- <out.glb>
Openings (truss webs, wheel arches, windows, fan wells) are real boolean cuts.
Vertex colour: R = baked ambient occlusion, G = convex edge wear, B = part id / 4.
"""
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

out = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
col = bpy.context.scene.collection

def obj(name, bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o
def box(bm, c, s, bevel=0.0, rz=0.0):
    r = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Diagonal((*s, 1)), verts=r['verts'])
    if bevel: bmesh.ops.bevel(bm, geom=list({e for v in r['verts'] for e in v.link_edges}), offset=bevel, segments=1, affect='EDGES', profile=.7)
def cyl(bm, c, r, h, seg=12, axis='Z', r2=None):
    M = Matrix.Translation(c) @ (Matrix.Rotation(math.pi/2, 4, 'X') if axis == 'Y' else Matrix.Rotation(math.pi/2, 4, 'Y') if axis == 'X' else Matrix())
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h, matrix=M)
def prism(bm, poly, y0, y1):
    """extrude an (x, z) polygon along y"""
    a = [bm.verts.new((x, y0, z)) for x, z in poly]; b = [bm.verts.new((x, y1, z)) for x, z in poly]; n = len(poly)
    bm.faces.new(a[::-1]); bm.faces.new(b)
    for i in range(n): bm.faces.new((a[i], a[(i+1) % n], b[(i+1) % n], b[i]))
def build(name, fn):
    bm = bmesh.new(); fn(bm); return obj(name, bm)
def cut(o, fn):
    k = build('cutter', fn); m = o.modifiers.new('cut', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.solver = 'EXACT'; m.object = k
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data = me; bpy.data.objects.remove(k); return o
def part(o, i):
    at = o.data.attributes.new('part', 'FLOAT', 'POINT'); at.data.foreach_set('value', [i/4]*len(o.data.vertices)); return o
def join(name, objs):
    bm = bmesh.new(); lay = bm.verts.layers.float.new('part')
    for o in objs:
        n = len(bm.verts); tmp = bmesh.new(); tmp.from_mesh(o.data); src = tmp.verts.layers.float.get('part'); vs = {}
        for v in tmp.verts: w = bm.verts.new(v.co); w[lay] = v[src]; vs[v] = w
        for f in tmp.faces:
            try: bm.faces.new([vs[v] for v in f.verts])
            except ValueError: pass
        tmp.free(); bpy.data.objects.remove(o)
    return obj(name, bm)

# --- Car, 4.5 m, nose toward +x. parts: 0 paint, 1 glass, 2 rubber and trim, 3 head lamp, 4 tail lamp
body = build('b', lambda bm: prism(bm, [(-2.2, .32), (-2.24, .78), (-2.05, .98), (-1.3, 1.02), (.95, 1.0), (1.95, .86), (2.22, .68), (2.24, .34)], -.88, .88))
cut(body, lambda bm: [cyl(bm, (x, y, .34), .4, .5, 14, 'Y') for x in (-1.38, 1.38) for y in (-.86, .86)])
cabin = build('c', lambda bm: prism(bm, [(-1.75, 1.0), (-1.2, 1.44), (.18, 1.46), (.98, .98)], -.74, .74))
roof = build('r', lambda bm: box(bm, (-.5, 0, 1.47), (1.45, 1.34, .05), .02))
wheels = build('w', lambda bm: [cyl(bm, (x, y, .33), .33, .22, 12, 'Y') for x in (-1.38, 1.38) for y in (-.78, .78)])
head = build('h', lambda bm: [box(bm, (2.2, y, .66), (.1, .34, .13)) for y in (-.62, .62)])
tail = build('t', lambda bm: [box(bm, (-2.2, y, .8), (.1, .34, .12)) for y in (-.62, .62)])
join('car', [part(body, 0), part(cabin, 1), part(roof, 0), part(wheels, 2), part(head, 3), part(tail, 4)])

# --- 'L' car, 14.6 m of fluted stainless steel with cut windows
shell = build('b', lambda bm: box(bm, (0, 0, 2.05), (14.6, 2.75, 2.75), .22))
cut(shell, lambda bm: [box(bm, (-5.6+i*1.6, y, 2.45), (1.2, .3, .95)) for i in range(8) for y in (-1.37, 1.37)] + [box(bm, (x, 0, 2.4), (.3, 1.7, 1.0)) for x in (-7.3, 7.3)])
glass = build('g', lambda bm: box(bm, (0, 0, 2.45), (14.2, 2.52, 1.1)))
band = build('s', lambda bm: [box(bm, (0, y, 1.45), (14.3, .03, .28)) for y in (-1.38, 1.38)])
under = build('u', lambda bm: [box(bm, (x, 0, .42), (2.6, 2.2, .7)) for x in (-4.8, 4.8)] + [box(bm, (0, 0, 3.52), (8, 1.4, .25))])
join('lcar', [part(shell, 0), part(glass, 1), part(band, 3), part(under, 2)])

# --- Bascule bridge girder, 64 m, a plate cut into a truss; two leaves meet at mid-span
def outline():
    top = [(-32+i*4, 1.3+3.9*(abs(-32+i*4)/32)**1.7) for i in range(17)]; low = [(32-i*4, -.7-3.0*(abs(32-i*4)/32)**2.2) for i in range(17)]
    return top + low
girder = build('g', lambda bm: prism(bm, outline(), -.28, .28))
def webs(bm):
    for i in range(16):
        x0, x1 = -32+i*4+.32, -28+i*4-.32
        if x0 < -31.5 or x1 > 31.5: x0 = max(x0, -31.4); x1 = min(x1, 31.4)
        t = lambda x: 1.3+3.9*(abs(x)/32)**1.7-.42; b = lambda x: -.7-3.0*(abs(x)/32)**2.2+.42
        if (i % 2 == 0) == (i < 8): A, B = [(x0, t(x0)), (x0, b(x0)+.55), (x1-.45, t(x1-.45))], [(x1, t(x1)-.5), (x0+.45, b(x0+.45)), (x1, b(x1))]
        else: A, B = [(x1, t(x1)), (x0+.45, t(x0+.45)), (x1, b(x1)+.55)], [(x0, t(x0)-.5), (x0, b(x0)), (x1-.45, b(x1-.45))]
        for T in (A, B): prism(bm, T, -1, 1)
cut(girder, webs)
join('truss', [part(girder, 0)])

# --- Bridgehouse: limestone tower with arched openings, copper mansard
tower = build('t', lambda bm: [box(bm, (0, 0, 4.2), (5, 5, 12.4))])
def openings(bm):
    for a in range(4):
        R = Matrix.Rotation(a*math.pi/2, 4, 'Z'); n = len(bm.verts)
        for x in (-1.25, 0, 1.25): box(bm, (x, 2.5, 7.6), (.8, .7, 1.9)); cyl(bm, (x, 2.5, 8.55), .4, .7, 12, 'Y')
        box(bm, (0, 2.5, 2.4), (1.3, .7, 2.6)); cyl(bm, (0, 2.5, 3.7), .65, .7, 14, 'Y')
        bm.verts.ensure_lookup_table(); bmesh.ops.transform(bm, matrix=R, verts=bm.verts[n:])
cut(tower, openings)
trim = build('c', lambda bm: [box(bm, (0, 0, 10.3), (5.8, 5.8, .5), .08), box(bm, (0, 0, 5.6), (5.4, 5.4, .3), .05), box(bm, (0, 0, .5), (5.6, 5.6, 1), .08)])
pane = build('p', lambda bm: box(bm, (0, 0, 5.2), (4.5, 4.5, 8.2)))
def mansard(bm):
    bmesh.ops.create_cone(bm, cap_ends=True, segments=4, radius1=3.7, radius2=1.7, depth=2.6, matrix=Matrix.Translation((0, 0, 11.8)) @ Matrix.Rotation(math.pi/4, 4, 'Z')); cyl(bm, (0, 0, 13.6), .3, 1.1, 8, 'Z', .06)
join('house', [part(tower, 0), part(trim, 0), part(pane, 1), part(build('m', mansard), 2)])

# --- Architecture-cruise boat, 26 m, and a motor yacht, bow toward +x
def hull(bm, L, W, H, draft):
    n = 14; rows = []
    for i in range(n+1):
        t = i/n; x = (t-.5)*L; w = W/2*(1-max(0, (t-.55)/.45)**2.3)*(.86+.14*min(1, t*5)); sh = H*(1+.35*max(0, t-.6)); w = max(w, .04)
        rows.append([bm.verts.new((x, -w, sh)), bm.verts.new((x, -w*.72, -draft)), bm.verts.new((x, w*.72, -draft)), bm.verts.new((x, w, sh))])
    for a, b in zip(rows, rows[1:]):
        for k in range(3): bm.faces.new((a[k], a[k+1], b[k+1], b[k]))
        bm.faces.new((a[3], a[0], b[0], b[3]))
    bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])
h = build('h', lambda bm: hull(bm, 26, 6.4, 1.3, .5))
cab = build('c', lambda bm: box(bm, (-1.5, 0, 2.35), (17, 5.2, 2.1), .12))
cut(cab, lambda bm: [box(bm, (-8.6+i*2.0, y, 2.5), (1.5, .4, 1.0)) for i in range(8) for y in (-2.6, 2.6)] + [box(bm, (7.0, 0, 2.5), (.5, 3.8, 1.0))])
cg = build('g', lambda bm: box(bm, (-1.5, 0, 2.5), (16.6, 4.7, 1.2)))
deck = build('d', lambda bm: [box(bm, (-1.5, y, 3.95), (17, .05, .9)) for y in (-2.55, 2.55)] + [box(bm, (-8+i*1.5, 0, 3.72), (.5, 3.9, .5)) for i in range(9)])
wheelhouse = build('k', lambda bm: [box(bm, (5.3, 0, 4.4), (2.2, 2.8, 1.9), .12), box(bm, (-6.5, 0, 5.6), (6, 5, .12), .03)] + [cyl(bm, (x, y, 4.6), .05, 2.0, 6) for x in (-9.2, -3.8) for y in (-2.3, 2.3)])
join('tour', [part(h, 0), part(cab, 0), part(cg, 1), part(deck, 3), part(wheelhouse, 0)])
h = build('h', lambda bm: hull(bm, 12, 3.7, 1.1, .35)); c = build('c', lambda bm: prism(bm, [(-3.6, 1.1), (-3.0, 2.2), (.6, 2.25), (2.6, 1.15)], -1.35, 1.35)); t = build('t', lambda bm: [box(bm, (-1.4, 0, 2.95), (3, 2.4, .1), .03)] + [box(bm, (x, y, 2.6), (.08, .08, .7)) for x in (-2.6, -.2) for y in (-1.05, 1.05)])
join('yacht', [part(h, 0), part(c, 1), part(t, 0)])

# --- Café umbrella (part 3 marks alternate gores), rooftop plant, water tank, street lamp
def shade(k):
    def f(bm):
        for i in range(8):
            if i % 2 != k: continue
            a, b = [2*math.pi*(i+j)/8 for j in (0, 1)]; bm.faces.new([bm.verts.new(p) for p in ((0, 0, 2.75), (1.5*math.cos(a), 1.5*math.sin(a), 2.15), (1.5*math.cos(b), 1.5*math.sin(b), 2.15))])
    return f
join('umbrella', [part(build('a', shade(0)), 0), part(build('b', shade(1)), 3), part(build('p', lambda bm: [cyl(bm, (0, 0, 1.3), .035, 2.6, 6), cyl(bm, (0, 0, .72), .5, .05, 12)]), 2)])
ac = build('a', lambda bm: box(bm, (0, 0, .9), (4.2, 2.2, 1.8), .06)); cut(ac, lambda bm: [cyl(bm, (x, 0, 1.75), .82, .7, 16) for x in (-1.05, 1.05)])
join('plant', [part(ac, 0), part(build('f', lambda bm: [box(bm, (x, 0, 1.55), (1.4, .16, .03), 0, r) for x in (-1.05, 1.05) for r in (.3, 1.87)]), 2)])
join('tank', [part(build('t', lambda bm: cyl(bm, (0, 0, 6.2), 2.1, 4.2, 18)), 0), part(build('r', lambda bm: cyl(bm, (0, 0, 9.0), 2.3, 1.5, 18, 'Z', .05)), 2), part(build('l', lambda bm: [box(bm, (x, y, 2), (.2, .2, 4.1)) for x in (-1.3, 1.3) for y in (-1.3, 1.3)] + [box(bm, (0, y, 2.2), (2.8, .1, .1)) for y in (-1.3, 1.3)]), 2)])
join('lamp', [part(build('p', lambda bm: [cyl(bm, (0, 0, 3.1), .1, 6.2, 8, 'Z', .06), cyl(bm, (0, 0, .4), .2, .8, 8, 'Z', .12), box(bm, (0, 0, 6.1), (1.5, .07, .07))]), 2), part(build('g', lambda bm: [bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=.24, matrix=Matrix.Translation((x, 0, 6.42))) for x in (-.7, 0, .7)]), 3)])

def bake(o, rays=28):
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); bm.normal_update(); lay = bm.verts.layers.float['part']
    # hard edges need their own vertices or the shading smears across corners
    bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .62]); bm.normal_update()
    tree = BVHTree.FromBMesh(bm); size = max(o.dimensions); md = min(size*.35, 5); vals = []
    dirs = [Vector((math.sqrt(max(0, 1-z*z))*math.cos(i*2.399963), math.sqrt(max(0, 1-z*z))*math.sin(i*2.399963), z)) for i in range(rays) for z in [1-(i+.5)/rays]]
    for v in bm.verts:
        q = Vector((0, 0, 1)).rotation_difference(v.normal); hit = w = 0
        for d in dirs:
            r = tree.ray_cast(v.co + v.normal*.02, q @ d, md); w += d.z
            if r[0] is not None: hit += d.z*(1-r[3]/md)**.7
        vals.append((max(0, 1-hit/w), 0, v[lay]))
    bm.to_mesh(me); bm.free()
    for a in list(me.attributes):
        if a.name == 'part': me.attributes.remove(a)
    for p in me.polygons: p.use_smooth = True
    at = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(vals): at.data[i].color = (*c, 1)
    me.color_attributes.active_color = at
for o in list(col.objects): bake(o)
print('VERTS', {o.name: len(o.data.vertices) for o in col.objects})
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_materials='NONE', export_texcoords=False, export_apply=True, export_vertex_color='ACTIVE', export_all_vertex_colors=True)
