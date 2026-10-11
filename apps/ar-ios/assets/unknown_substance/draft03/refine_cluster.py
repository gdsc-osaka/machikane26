import bpy, os
# Transfer copy: open the intended input blend first; do not operate on the original.
_AR_ASSET_ROOT = os.environ.get("AR_ASSET_ROOT")
if not _AR_ASSET_ROOT:
    if not bpy.data.filepath:
        raise RuntimeError("Open an input blend or set AR_ASSET_ROOT before running this script.")
    _AR_ASSET_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(bpy.data.filepath)))
_AR_ASSET_ROOT = os.path.abspath(_AR_ASSET_ROOT)
if not os.path.isdir(os.path.join(_AR_ASSET_ROOT, "draft02")) or not os.path.isdir(os.path.join(_AR_ASSET_ROOT, "draft04")):
    raise RuntimeError("AR_ASSET_ROOT must contain the transferred draft02 and draft04 directories.")
import bpy, bmesh, os, json, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
ROOT=_AR_ASSET_ROOT
OUT=os.path.join(ROOT,'draft03'); os.makedirs(OUT,exist_ok=True)
for o in list(bpy.context.scene.objects):
    if o.type=='MESH': o.hide_set(True); o.hide_render=True
with bpy.data.libraries.load(os.path.join(ROOT,'draft02','UnknownSubstance_Draft02_source.blend'),link=False) as (src,dst):
    dst.objects=['UnknownSubstance_CrystalCluster']
rock=dst.objects[0]; col=bpy.data.collections.new('UnknownSubstance_Draft03'); bpy.context.scene.collection.children.link(col); col.objects.link(rock)
rock.name='UnknownSubstance_Draft03'; rock.hide_set(False); rock.hide_render=False
for o in bpy.context.selected_objects: o.select_set(False)
rock.select_set(True); bpy.context.view_layer.objects.active=rock
bm=bmesh.new(); bm.from_mesh(rock.data); bm.verts.ensure_lookup_table()
groups=[]; unseen=set(bm.verts)
while unseen:
    todo=[unseen.pop()]; group=[]
    while todo:
        v=todo.pop(); group.append(v)
        for edge in v.link_edges:
            other=edge.other_vert(v)
            if other in unseen: unseen.remove(other); todo.append(other)
    groups.append(group)
matrix_faces=[f for f in bm.faces if 'matrix' in rock.data.materials[f.material_index].name]
base_ids={v.index for f in matrix_faces for v in f.verts}
coords=[v.co.copy() for v in bm.verts]
base_tree=BVHTree.FromPolygons(coords,[[v.index for v in f.verts] for f in matrix_faces])
def hit(x,y): return base_tree.ray_cast(Vector((x,y,.5)),Vector((0,0,-1)),2)[0]
reports=[]
for group in groups:
    if any(v.index in base_ids for v in group): continue
    roots=sorted(group,key=lambda v:v.co.z)[:max(5,len(group)//4)]
    shiftxy=Vector((0,0,0))
    for step in range(16):
        if all(hit(v.co.x,v.co.y) is not None for v in roots): break
        center=sum((v.co for v in roots),Vector())/len(roots)
        delta=Vector((-center.x*.035,-center.y*.035,0)); shiftxy+=delta
        for v in group: v.co+=delta
    samples=[(v,hit(v.co.x,v.co.y)) for v in roots]
    if any(p is None for v,p in samples): raise RuntimeError('Unanchored root footprint')
    delta_z=min(p.z-v.co.z for v,p in samples)-.006
    for v in group: v.co.z+=delta_z
    reports.append({'inward_shift_m':shiftxy.length,'vertical_shift_m':delta_z,'root_clearance_m':min(hit(v.co.x,v.co.y).z-v.co.z for v in roots)})
# Recenter and retain the 42cm external diameter after root adjustments.
center=Vector(tuple((min(v.co[i] for v in bm.verts)+max(v.co[i] for v in bm.verts))/2 for i in range(3)))
for v in bm.verts: v.co-=center
scale=.21/max(v.co.length for v in bm.verts)
for v in bm.verts: v.co*=scale
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces)); bm.to_mesh(rock.data); bm.free()
# Re-unwrap because the anchored geometry changed.
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.006); bpy.ops.object.mode_set(mode='OBJECT')
for j,m in enumerate(rock.data.materials):
    n=m.node_tree.nodes; l=m.node_tree.links; bs=n.get('Principled BSDF')
    if 'matrix' in m.name:
        bs.inputs['Metallic'].default_value=.55
        continue
    band=bs.inputs['Base Color'].links[0].from_node.color_ramp
    while len(band.elements)>1: band.elements.remove(band.elements[-1])
    colors=[(0,(.08,.042,.015,1)),(.13,(.55,.27,.035,1)),(.24,(.4,.045,.055,1)),(.34,(.36,.018,.19,1)),(.44,(.026,.06,.4,1)),(.54,(.015,.3,.44,1)),(.64,(.02,.36,.13,1)),(.74,(.5,.3,.025,1)),(.83,(.42,.032,.12,1)),(.92,(.035,.07,.4,1)),(1,(.016,.28,.34,1))]
    band.elements[0].position=0; band.elements[0].color=colors[0][1]
    for pos,color in colors[1:]: band.elements.new(pos).color=color
    # Keep multiple colors visible even on the smaller peripheral crystals.
    mix=bs.inputs['Base Color'].links[0].from_node.inputs[0].links[0].from_node
    mix.inputs[1].default_value=.16
    bs.inputs['Metallic'].default_value=.88
    for node in n:
        if node.type=='MAP_RANGE': node.inputs['To Min'].default_value=.26; node.inputs['To Max'].default_value=.39
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        s=area.spaces.active; s.overlay.show_overlays=False; s.shading.type='MATERIAL'; s.shading.studiolight_rotate_z=.35
        s.region_3d.view_location=(0,0,0); s.region_3d.view_distance=.66
        s.region_3d.view_rotation=Vector((.85,-1.2,.45)).to_track_quat('Z','Y')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'UnknownSubstance_Draft03_source.blend'))
with open(os.path.join(OUT,'root_fix.json'),'w') as f: json.dump({'crystals':len(reports),'root_fix':reports,'renormalization':scale},f,indent=2)
print('Rooted crystals:',len(reports),'minimum root embed before normalization:',min(r['root_clearance_m'] for r in reports))
