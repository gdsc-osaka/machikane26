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
import bpy, json, os, numpy as np
from mathutils import Vector
from mathutils.geometry import barycentric_transform
from mathutils.bvhtree import BVHTree
OUT=os.path.dirname(bpy.data.filepath)
rock=bpy.data.objects['UnknownSubstance_Centaurus_Perspective']; cam=bpy.data.objects['Centaurus_Reference_45deg']
data=json.load(open(os.path.join(OUT,'pattern_projection.json'),encoding='utf-8'))
stars={int(k):np.array(v) for k,v in data['stars'].items()}; samples=list(stars.values())
for line in data['lines']:
    for a,b in zip(line,line[1:]): samples.extend(stars[a]*(1-t)+stars[b]*t for t in np.linspace(0,1,101))
verts=[rock.matrix_world@v.co for v in rock.data.vertices]
bvh=BVHTree.FromPolygons(verts,[list(p.vertices) for p in rock.data.polygons])
img=next(node.image for node in rock.data.materials[0].node_tree.nodes if node.type=='TEX_IMAGE' and 'Perspective' in node.image.name)
size=img.size[0]; pixels=np.array(img.pixels[:],dtype=np.float32).reshape(size,size,4)
right=cam.matrix_world.to_quaternion()@Vector((1,0,0)); up=cam.matrix_world.to_quaternion()@Vector((0,1,0)); center=rock.location
values=[]
for point in samples:
    p=center+right*float(point[0])+up*float(point[1]); hit,normal,index,dist=bvh.ray_cast(cam.location,(p-cam.location).normalized())
    if hit is None: values.append(0); continue
    poly=rock.data.polygons[index]; vi=list(poly.vertices); li=list(poly.loop_indices)
    tuvs=[Vector((*rock.data.uv_layers.active.data[i].uv,0)) for i in li]
    uv=barycentric_transform(hit,*[verts[i] for i in vi],*tuvs)
    x,y=uv.x*size-.5,uv.y*size-.5; ix,iy=int(np.floor(x)),int(np.floor(y)); fx,fy=x-ix,y-iy
    def tex(xx,yy): return pixels[min(size-1,max(0,yy)),min(size-1,max(0,xx)),0]
    v=tex(ix,iy)*(1-fx)*(1-fy)+tex(ix+1,iy)*fx*(1-fy)+tex(ix,iy+1)*(1-fx)*fy+tex(ix+1,iy+1)*fx*fy
    values.append(float(v))
report=json.load(open(os.path.join(OUT,'projection_validation.json'),encoding='utf-8'))
report.update({'texture_checked_samples':len(values),'texture_sample_min':min(values),'texture_sample_median':float(np.median(values)),'texture_samples_below_0_25':sum(v<.25 for v in values)})
json.dump(report,open(os.path.join(OUT,'projection_validation.json'),'w',encoding='utf-8'),indent=2)
print(report)
# Actual camera render is a visual reference; viewport inspection is performed separately through Computer Use.
bpy.context.scene.render.filepath=os.path.join(OUT,'Centaurus_Reference45_Render.png'); bpy.ops.render.render(write_still=True)
