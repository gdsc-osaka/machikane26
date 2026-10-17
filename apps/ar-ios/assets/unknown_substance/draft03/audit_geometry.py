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
import bpy,bmesh,json,os
from mathutils.bvhtree import BVHTree
OUT=os.path.join(_AR_ASSET_ROOT,'draft03')
rock=bpy.data.objects['UnknownSubstance_Draft03']; hole=bpy.data.objects['ObservationHole']
bm=bmesh.new(); bm.from_mesh(rock.data); bm.verts.ensure_lookup_table()
unseen=set(bm.verts); groups=[]
while unseen:
    todo=[unseen.pop()]; group=set()
    while todo:
        v=todo.pop(); group.add(v)
        for e in v.link_edges:
            other=e.other_vert(v)
            if other in unseen: unseen.remove(other); todo.append(other)
    groups.append(group)
groups.sort(key=lambda g:(max(v.co.x for v in g)-min(v.co.x for v in g))*(max(v.co.y for v in g)-min(v.co.y for v in g)),reverse=True); coords=[v.co.copy() for v in bm.verts]
def tree(group):
    faces={f for v in group for f in v.link_faces}
    return BVHTree.FromPolygons(coords,[[v.index for v in f.verts] for f in faces])
base=tree(groups[0]); intersections=[len(base.overlap(tree(g))) for g in groups[1:]]
report={'crystal_count':len(groups)-1,'crystals_intersecting_matrix':sum(n>0 for n in intersections),'crystal_triangles':len(rock.data.polygons),'crystal_external_radius_m':max(v.co.length for v in rock.data.vertices),'crystal_center_depth_m':-rock.location.z,'crystal_non_manifold_edges':sum(not e.is_manifold for e in bm.edges),'hole_triangles':len(hole.data.polygons),'opening_diameter_m':hole['opening_diameter_m'],'cavity_depth_m':hole['cavity_depth_m'],'pbr_maps':{},'usdz_exported':False,'realitykit_verified':False}
bm.free()
for obj in [rock,hole]:
    report['pbr_maps'][obj.name]={n.label:list(n.image.size) for n in obj.active_material.node_tree.nodes if n.type=='TEX_IMAGE'}
with open(os.path.join(OUT,'validation.json'),'w') as f: json.dump(report,f,indent=2)
print(json.dumps(report))
if report['crystals_intersecting_matrix']!=59: raise RuntimeError('Some crystals still lack matrix intersection')
