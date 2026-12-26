"""Simulates a linen tablecloth falling over a square two-top and exports public/models/cloth.glb
   blender -b -P scripts/blender_cloth.py -- <out.glb>
"""
import bpy, bmesh, math, sys
from mathutils import Vector
out = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection
TOP, H, SIZE, N = .76, .75, 1.36, 72
bm = bmesh.new(); r = bmesh.ops.create_cube(bm, size=1)
bmesh.ops.scale(bm, vec=(TOP, TOP, .04), verts=r['verts']); bmesh.ops.translate(bm, vec=(0, 0, H-.02), verts=r['verts'])
bmesh.ops.bevel(bm, geom=list(bm.edges), offset=.012, segments=3, affect='EDGES')
me = bpy.data.meshes.new('t'); bm.to_mesh(me); bm.free(); t = bpy.data.objects.new('t', me); col.objects.link(t)
bpy.context.view_layer.objects.active = t; m = t.modifiers.new('c', 'COLLISION'); t.collision.thickness_outer = .004; t.collision.cloth_friction = 25
bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=N, y_segments=N, size=SIZE/2)
for v in bm.verts: v.co.z = H+.012 + .0015*math.sin(v.co.x*31+v.co.y*17)
me = bpy.data.meshes.new('cloth'); bm.to_mesh(me); bm.free(); c = bpy.data.objects.new('cloth', me); col.objects.link(c)
bpy.context.view_layer.objects.active = c
s = c.modifiers.new('cloth', 'CLOTH').settings
s.quality = 7; s.mass = .25; s.tension_stiffness = 25; s.compression_stiffness = 25; s.shear_stiffness = 8; s.bending_stiffness = .35; s.air_damping = 2
c.modifiers['cloth'].collision_settings.distance_min = .004; c.modifiers['cloth'].collision_settings.collision_quality = 3
c.modifiers['cloth'].point_cache.frame_end = 70; sc.frame_end = 70
for f in range(1, 71): sc.frame_set(f)
dg = bpy.context.evaluated_depsgraph_get(); ev = c.evaluated_get(dg); m2 = bpy.data.meshes.new_from_object(ev)
o = bpy.data.objects.new('tablecloth', m2); col.objects.link(o)
bpy.data.objects.remove(c); bpy.data.objects.remove(t)
zs = [v.co.z for v in m2.vertices]; print('CLOTH z', min(zs), max(zs), len(zs))
for v in m2.vertices: v.co.z = min(v.co.z, H+.005) if abs(v.co.x) < TOP/2-.02 and abs(v.co.y) < TOP/2-.02 else v.co.z
sm = o.modifiers.new('s', 'SMOOTH'); sm.factor = .4; sm.iterations = 2
for p in m2.polygons: p.use_smooth = True
at = m2.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
m2.calc_loop_triangles()
nb = [[] for _ in m2.vertices]
for e in m2.edges: a, b = e.vertices; nb[a].append(b); nb[b].append(a)
for v in m2.vertices:  # concavity of folds -> occlusion; darker toward the floor
    cav = sum((m2.vertices[i].co - v.co).normalized().dot(v.normal) for i in nb[v.index])/max(1, len(nb[v.index]))
    ao = max(.35, min(1, 1-cav*2.2)) * (0.72+.28*min(1, v.co.z/H))
    at.data[v.index].color = (ao, 0, 0, 1)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_materials='NONE', export_texcoords=False, export_apply=True, export_vertex_color='ACTIVE', export_all_vertex_colors=True)
