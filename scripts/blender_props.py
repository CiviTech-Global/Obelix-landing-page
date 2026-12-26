"""Models the dining-room props for Obélix and exports public/models/props.glb
   blender -b -P scripts/blender_props.py -- <out.glb>
Vertex colour layer on every mesh: R = baked ambient occlusion, G = convex edge wear.
"""
import bpy, bmesh, math, sys, random
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

out = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
col = bpy.context.scene.collection
random.seed(7)

def mesh_obj(name, bm, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o

def lathe(name, pts, seg=40):
    bm = bmesh.new(); rings = []
    for r, y in pts:
        if r < 1e-5: rings.append([bm.verts.new((0, 0, y))])
        else: rings.append([bm.verts.new((r*math.cos(2*math.pi*i/seg), r*math.sin(2*math.pi*i/seg), y)) for i in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i+1) % seg
            if len(a) == 1 and len(b) == 1: continue
            if len(a) == 1: bm.faces.new((a[0], b[j], b[i]))
            elif len(b) == 1: bm.faces.new((a[i], a[j], b[0]))
            else: bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm)

def tube(bm, pts, rad, seg=8, closed=False, flat=1.0):
    """sweep a circle along pts with parallel transport"""
    pts = [Vector(p) for p in pts]; n = len(pts); rings = []; up = None
    for i, p in enumerate(pts):
        t = ((pts[(i+1) % n] - pts[i-1]) if closed else (pts[min(i+1, n-1)] - pts[max(i-1, 0)])).normalized()
        if up is None: up = t.orthogonal().normalized()
        up = (up - t*up.dot(t)).normalized(); side = t.cross(up)
        r = rad(i/(n-1)) if callable(rad) else rad
        rings.append([bm.verts.new(p + (up*math.cos(a)*flat + side*math.sin(a))*r) for a in [2*math.pi*k/seg for k in range(seg)]])
    for i in range(n if closed else n-1):
        a, b = rings[i], rings[(i+1) % n]
        for k in range(seg): bm.faces.new((a[k], a[(k+1) % seg], b[(k+1) % seg], b[k]))
    if not closed:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])

def box(bm, c, s, rot=None, bevel=0.0):
    r = bmesh.ops.create_cube(bm, size=1.0)
    M = Matrix.Translation(c) @ (rot or Matrix()) @ Matrix.Diagonal((*s, 1))
    bmesh.ops.transform(bm, matrix=M, verts=r['verts'])
    if bevel:
        es = {e for v in r['verts'] for e in v.link_edges}
        bmesh.ops.bevel(bm, geom=list(es), offset=bevel, segments=2, affect='EDGES', profile=0.6)

def arc(r, a0, a1, n, z=0, cx=0, cy=0):
    return [(cx + r*math.cos(a0+(a1-a0)*i/n), cy + r*math.sin(a0+(a1-a0)*i/n), z) for i in range(n+1)]

# --- Bentwood brasserie chair, faces +Y (the sitter looks toward +Y), slatted back like the real room
bm = bmesh.new()
for z, r, rad in ((0.445, 0.205, 0.016), (0.24, 0.165, 0.009)):
    tube(bm, arc(r, 0, 2*math.pi*(31/32), 31, z), rad, 8, True)
seat = bmesh.ops.create_circle(bm, cap_ends=True, radius=0.2, segments=32)
bmesh.ops.translate(bm, vec=(0, 0, 0.455), verts=seat['verts'])
for sx in (-1, 1):
    tube(bm, [(sx*0.15, 0.13, 0.44), (sx*0.165, 0.155, 0.25), (sx*0.185, 0.19, 0)], lambda t: 0.017-0.005*t, 8)
hoop = []
for i in range(41):
    t = i/40; a = math.pi*t
    if t < .3: k = t/.3; hoop.append((-0.185+0.02*k, -0.21+0.05*k-0.02*k*k, 0.47*k))
    elif t > .7: k = (1-t)/.3; hoop.append((0.185-0.02*k, -0.21+0.05*k-0.02*k*k, 0.47*k))
    else:
        k = (t-.3)/.4; aa = math.pi*(1-k)
        hoop.append((0.185*math.cos(aa)*(1-.1*math.sin(aa)), -0.18-0.085*math.sin(aa)**.6, 0.47+0.43*math.sin(aa)**.62))
tube(bm, hoop, 0.0145, 8)
for i in range(5):
    x = (i-2)*0.052; top = 0.875 - abs(i-2)*0.018
    tube(bm, [(x*0.85, -0.175, 0.45), (x, -0.215, 0.65), (x*1.1, -0.258, top)], 0.012, 6, False, 0.45)
mesh_obj('chair', bm)

# --- Glassware
lathe('wineglass', [(0, .002), (.036, .002), (.037, .004), (.02, .008), (.006, .016), (.0042, .03), (.0042, .09), (.007, .1), (.022, .112), (.036, .135), (.0425, .16), (.0425, .182), (.038, .21), (.0335, .23), (.0327, .23), (.037, .21), (.0412, .182), (.0412, .16), (.0345, .136), (.021, .1145), (0, .108)], 36)
lathe('wine', [(0, .1095), (.0205, .1155), (.034, .137), (.0404, .16), (.0406, .166), (.0395, .1652), (0, .165)], 36)
lathe('tumbler', [(0, .003), (.03, .003), (.0315, .006), (.036, .1), (.035, .1), (.0302, .012), (0, .011)], 28)
lathe('bottle', [(0, .008), (.02, .004), (.036, .003), (.0375, .008), (.0375, .19), (.034, .212), (.018, .24), (.0142, .255), (.0142, .29), (.0158, .291), (.0158, .3), (.0138, .301), (0, .301)], 24)

# --- Plate with a rolled rim
lathe('plate', [(0, .006), (.07, .006), (.084, .009), (.132, .019), (.1355, .0205), (.1365, .019), (.134, .0165), (.085, .004), (.07, .001), (0, .001)], 56)

# --- Cloche lid: thin silver dome with knob
dome = [(.118*math.cos(a), .012+.105*math.sin(a)) for a in [math.pi/2*i/22 for i in range(22)]]
lathe('cloche', [(.114, .010), (.121, .008), (.124, .011), (.121, .0145)] + dome + [(.007, .1175), (.006, .124), (.0125, .13), (.0145, .138), (.0115, .146), (0, .149)], 64)

# --- Candle: wax with a softly slumped rim, plus brass holder
bm = bmesh.new(); seg = 32; prof = [(0, .100), (.006, .099), (.0095, .1015), (.0112, .104), (.0116, .101), (.0114, .07), (.0116, .03), (.0118, 0), (0, 0)]
rings = []
for r, z in prof:
    ring = []
    for i in range(seg):
        a = 2*math.pi*i/seg; dz = .004*noise.noise(Vector((math.cos(a)*1.3, math.sin(a)*1.3, 3))) if z > .09 and r > .008 else 0
        rr = r + (.0011*max(0, noise.noise(Vector((math.cos(a)*2.4, math.sin(a)*2.4, z*22)))) if .02 < z < .102 and r > .011 else 0)
        ring.append(bm.verts.new((rr*math.cos(a), rr*math.sin(a), z+dz)))
    rings.append(ring)
for a, b in zip(rings, rings[1:]):
    for i in range(seg): bm.faces.new((a[i], a[(i+1) % seg], b[(i+1) % seg], b[i]))
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
mesh_obj('candle', bm)
lathe('holder', [(0, .001), (.044, .001), (.0455, .0035), (.043, .006), (.018, .009), (.009, .016), (.007, .03), (.0105, .038), (.007, .046), (.008, .058), (.0165, .064), (.0175, .067), (.0145, .068), (.0125, .066), (.0122, .06), (0, .06)], 40)

# --- Flatware
def flat(name, pts, w, th):
    bm = bmesh.new(); n = len(pts)
    top, bot = [], []
    for (y, z), ww in zip(pts, w):
        top.append([bm.verts.new((sx*ww, y, z+th*(1-.5*abs(sx)))) for sx in (-1, -.5, 0, .5, 1)])
        bot.append([bm.verts.new((sx*ww, y, z)) for sx in (-1, 1)])
    for i in range(n-1):
        for k in range(4): bm.faces.new((top[i][k], top[i][k+1], top[i+1][k+1], top[i+1][k]))
        bm.faces.new((bot[i][1], bot[i][0], bot[i+1][0], bot[i+1][1]))
        bm.faces.new((bot[i][0], top[i][0], top[i+1][0], bot[i+1][0])); bm.faces.new((top[i][4], bot[i][1], bot[i+1][1], top[i+1][4]))
    bm.faces.new((*top[0][::-1], *bot[0])); bm.faces.new((*top[-1], *bot[-1][::-1]))
    return bm
hy = [-.1, -.095, -.085, -.06, -.02, .01, .03]
hz = [.002, .002, .002, .003, .006, .007, .006]
bm = flat('fork', list(zip(hy+[.045, .06], hz+[.004, .003])), [.004, .0085, .0095, .007, .0042, .0036, .0045, .0105, .0118], .0022)
for i in range(4):
    x = (i-1.5)*.0063
    tube(bm, [(x, .058, .0035), (x, .08, .004), (x*1.02, .104, .0075)], lambda t: .0021*(1-.55*t), 6)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); mesh_obj('fork', bm)
bm = flat('knife', list(zip(hy+[.034, .06, .09, .112, .118], [.002]*12)), [.004, .0085, .0095, .0075, .0055, .005, .0052, .0085, .0098, .0096, .006, .0015], .0026)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); mesh_obj('knife', bm)

# --- Macaron: shells with ruffled "feet" (displacement by fractal noise) and filling
def macaron_shell(bm, flip):
    pts = [(0, .0135), (.008, .0131), (.0145, .0115), (.0185, .0085), (.0197, .0055), (.0192, .004), (.0205, .0032), (.0204, .001), (.018, .0)]
    rs = []; seg = 72
    for k, (r, z) in enumerate(pts):
        ring = []
        for i in range(seg):
            a = 2*math.pi*i/seg; f = 0
            if k in (6, 7): f = .0011*noise.fractal(Vector((math.cos(a)*9, math.sin(a)*9, k*2.0)), 1, 2, 4)
            zz = z*(1 if flip > 0 else -1)
            ring.append(bm.verts.new(((r+f)*math.cos(a), (r+f)*math.sin(a), zz + flip*.0028 + f*.5)))
        rs.append(ring)
    for a, b in zip(rs, rs[1:]):
        for i in range(seg): bm.faces.new((a[i], a[(i+1) % seg], b[(i+1) % seg], b[i]))
bm = bmesh.new(); macaron_shell(bm, 1); macaron_shell(bm, -1)
bmesh.ops.translate(bm, vec=(0, 0, .0163), verts=bm.verts); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); mesh_obj('macaron', bm)
lathe('filling', [(0, .0128), (.017, .0128), (.0188, .0145), (.019, .0163), (.0188, .018), (.017, .0197), (0, .0197)], 40)

# --- Napkin, folded
bm = bmesh.new(); g = 18
for layer in range(3):
    vs = [[bm.verts.new((((i/g)-.5)*(.1-.004*layer), ((j/g)-.5)*(.19-.006*layer), .003+.0035*layer+.0025*noise.noise(Vector((i*.23, j*.17, layer*3))))) for i in range(g+1)] for j in range(g+1)]
    for j in range(g):
        for i in range(g): bm.faces.new((vs[j][i], vs[j][i+1], vs[j+1][i+1], vs[j+1][i]))
mesh_obj('napkin', bm)

# --- Pendant: shallow enamel dome + globe
lathe('pendant', [(.012, .30), (.014, .2), (.022, .185), (.05, .175), (.12, .14), (.175, .08), (.2, .02), (.202, 0), (.198, 0), (.194, .02), (.168, .078), (.115, .133), (.05, .165), (0, .17)], 48)
lathe('globe', [(.065*math.sin(math.pi*i/14), .075-.065*math.cos(math.pi*i/14)) for i in range(15)], 28)

# --- Banquette module, 1.2 m, channel-tufted, faces +Y
bm = bmesh.new()
box(bm, (0, .3, .1), (1.2, .52, .2), None, .006)
def cushion(w, h, d, M, ch=6):
    nx, ny = 48, 12; vs = []
    for j in range(ny+1):
        row = []
        for i in range(nx+1):
            u, v = i/nx, j/ny
            puff = abs(math.sin(math.pi*u*ch))**.45
            edge = min(1, (min(v, 1-v)*7))**.5
            row.append(bm.verts.new(M @ Vector(((u-.5)*w, (v-.5)*h, d*(.35+.65*puff)*edge))))
        vs.append(row)
    for j in range(ny):
        for i in range(nx): bm.faces.new((vs[j][i], vs[j][i+1], vs[j+1][i+1], vs[j+1][i]))
box(bm, (0, .3, .28), (1.2, .55, .16), None, .02)
cushion(1.2, .56, .1, Matrix.Translation((0, .31, .355)))
box(bm, (0, .03, .62), (1.2, .08, .74), None, .015)
cushion(1.2, .6, .1, Matrix.Translation((0, .075, .70)) @ Matrix.Rotation(-math.pi/2 - .08, 4, 'X') @ Matrix.Rotation(math.pi, 4, 'Z') )
mesh_obj('banquette', bm)

# ---------- bake AO + edge wear to vertex colour ----------
def bake(o, floor=True, rays=40, dist=None):
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    size = max(o.dimensions) or 1; md = dist or size*.45
    dirs = []
    for i in range(rays):
        z = 1-(i+.5)/rays; a = i*2.399963; r = math.sqrt(max(0, 1-z*z)); dirs.append(Vector((r*math.cos(a), r*math.sin(a), z)))
    vals = []
    for v in bm.verts:
        n = v.normal; q = Vector((0, 0, 1)).rotation_difference(n); hit = 0; w = 0
        for d in dirs:
            dd = q @ d; c = d.z; w += c; p = v.co + n*size*.004
            h = tree.ray_cast(p, dd, md)
            if h[0] is not None: hit += c*(1-h[3]/md)**.6
            elif floor and dd.z < 0 and p.z/-dd.z < md: hit += c*.6*(1-(p.z/-dd.z)/md)
        ao = max(0, 1-hit/w)
        cv = [e.calc_face_angle_signed(0) for e in v.link_edges if len(e.link_faces) == 2]
        wear = min(1, max(0, max(cv, default=0))/1.0)
        vals.append((ao, wear))
    bm.free()
    at = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for i, (a, b) in enumerate(vals): at.data[i].color = (a, b, 0, 1)
    me.color_attributes.active_color = at
for o in list(col.objects): bake(o, floor=o.name not in ('pendant', 'globe', 'wineglass', 'tumbler'))
print('VERTS', {o.name: len(o.data.vertices) for o in col.objects})
kw = dict(filepath=out, export_format='GLB', export_yup=True, export_materials='NONE', export_texcoords=False, export_apply=True)
try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE', export_all_vertex_colors=True)
except TypeError as e: print('fallback', e); bpy.ops.export_scene.gltf(**kw)
