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
import bpy, os, csv, math, json, numpy as np
from mathutils import Vector
if 'UnknownSubstance_Draft04' not in bpy.data.objects:
    bpy.ops.wm.open_mainfile(filepath=os.path.join(os.path.dirname(os.path.dirname(bpy.data.filepath)),'draft04','XRay_and_UnknownSubstance_Draft04.blend'))
OUT=os.path.join(os.path.dirname(os.path.dirname(bpy.data.filepath)),'draft05'); os.makedirs(OUT,exist_ok=True)
rock=bpy.data.objects['UnknownSubstance_Draft04']
rock.data=rock.data.copy(); rock.name='UnknownSubstance_Centaurus_Preview'
mat=rock.data.materials[0].copy(); rock.data.materials.clear(); rock.data.materials.append(mat)
lines=[[71683,68702,66657,68002,68282,67472,67464,65936,65109],[67464,68933],[67472,71352,73334],[68002,61932,60823,59196,56480,56561]]
rows=list(csv.DictReader(open(os.path.join(os.path.dirname(OUT),'draft04','centaurus_stars.csv'),encoding='utf-8-sig')))
stars={int(r['id'].split()[1]):np.array([-float(r['ra'])*math.cos(math.radians(49)),float(r['dec'])]) for r in rows}
arr=np.array(list(stars.values())); lo=arr.min(axis=0); hi=arr.max(axis=0)
scale=min(.31/(hi[0]-lo[0]),.215/(hi[1]-lo[1])); stars={k:(v-(lo+hi)/2)*scale for k,v in stars.items()}
# An orthographic target angle is provisional; it is not a final puzzle angle.
direction=Vector((0,-1,1)).normalized(); right=Vector((1,0,0)); up=direction.cross(right).normalized()
rock.data.calc_loop_triangles(); uv=rock.data.uv_layers.active.data
SIZE=2048; mask=np.zeros((SIZE,SIZE),dtype=np.float32)
def draw_at(x,y):
    result=np.zeros_like(x)
    for line in lines:
        for aa,bb in zip(line,line[1:]):
            a,b=stars[aa],stars[bb]; d=b-a
            t=np.clip(((x-a[0])*d[0]+(y-a[1])*d[1])/np.dot(d,d),0,1)
            dist=np.sqrt((x-a[0]-t*d[0])**2+(y-a[1]-t*d[1])**2)
            result=np.maximum(result,np.clip((.00125-dist)/.0003,0,1)*.72)
    for sid,p in stars.items():
        radius=.0042 if sid in [71683,68702,68933] else .0027
        dist=np.sqrt((x-p[0])**2+(y-p[1])**2)
        result=np.maximum(result,np.clip((radius-dist)/.0004,0,1))
    return result
for tri in rock.data.loop_triangles:
    if tri.normal.dot(direction)<.08: continue
    tuv=np.array([uv[i].uv[:] for i in tri.loops])*SIZE
    xmin,ymin=np.maximum(np.floor(tuv.min(axis=0)).astype(int),0)
    xmax,ymax=np.minimum(np.ceil(tuv.max(axis=0)).astype(int),SIZE-1)
    if xmin>xmax or ymin>ymax: continue
    yy,xx=np.mgrid[ymin:ymax+1,xmin:xmax+1]; x=xx+.5; y=yy+.5
    a,b,c=tuv; denom=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
    if abs(denom)<1e-8: continue
    w0=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/denom
    w1=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/denom; w2=1-w0-w1
    inside=(w0>=-.001)&(w1>=-.001)&(w2>=-.001)
    coords=[rock.data.vertices[i].co for i in tri.vertices]
    px=sum(w*v.dot(right) for w,v in zip([w0,w1,w2],coords)); py=sum(w*v.dot(up) for w,v in zip([w0,w1,w2],coords))
    value=draw_at(px,py)
    region=mask[ymin:ymax+1,xmin:xmax+1]; region[inside]=value[inside]
img=bpy.data.images.new('Centaurus_Emissive_Mask',width=SIZE,height=SIZE,alpha=False)
img.colorspace_settings.name='Non-Color'
pixels=np.ones((SIZE,SIZE,4),dtype=np.float32); pixels[:,:,:3]=mask[:,:,None]
img.pixels.foreach_set(pixels.ravel()); img.update(); img.filepath_raw=os.path.join(OUT,'Centaurus_Emissive_Mask.png'); img.file_format='PNG'; img.save(); img.pack(); img.filepath='//Centaurus_Emissive_Mask.png'
n=mat.node_tree.nodes; l=mat.node_tree.links; bs=next(n for n in n if n.type=='BSDF_PRINCIPLED')
tex=n.new('ShaderNodeTexImage'); tex.image=img; tex.label='Centaurus white emission mask'
tint=n.new('ShaderNodeMixRGB'); tint.blend_type='MULTIPLY'; tint.inputs[0].default_value=1; tint.inputs[2].default_value=(.22,.62,1,1)
l.new(tex.outputs['Color'],tint.inputs[1]); l.new(tint.outputs[0],bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value=3
# Preserve source texture paths when moving this preview to its own folder.
for node in n:
    if node.type=='TEX_IMAGE' and node.image!=img:
        import shutil
        name=os.path.basename(node.image.filepath.lstrip('/')); src=os.path.join(os.path.dirname(OUT),'draft04',name)
        if os.path.isfile(src): shutil.copy2(src,os.path.join(OUT,name))
for node in bpy.data.objects['SubsurfaceCavity_Draft04'].data.materials[0].node_tree.nodes:
    if node.type=='TEX_IMAGE':
        import shutil
        name=os.path.basename(node.image.filepath.lstrip('/')); shutil.copy2(os.path.join(os.path.dirname(OUT),'draft04',name),os.path.join(OUT,name))
for a in [area for window in bpy.context.window_manager.windows for area in window.screen.areas]:
    if a.type=='VIEW_3D':
        s=a.spaces.active; s.shading.type='RENDERED'; s.overlay.show_overlays=False
        s.region_3d.view_location=(0,0,-.08); s.region_3d.view_distance=1.35; s.region_3d.view_rotation=direction.to_track_quat('Z','Y')
with open(os.path.join(OUT,'pattern_projection.json'),'w',encoding='utf-8') as f:
    json.dump({'stars':{k:v.tolist() for k,v in stars.items()},'lines':lines,'provisional_elevation_degrees':45,'projection':'orthographic onto existing UV; emission mask on front-facing facets','source_coordinates':'SIMBAD HIP identifiers','source_lines':'Stellarium western skyculture','crystal_diameter_m':.48,'usdz_exported':False},f,indent=2)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'Centaurus_Emission_Preview_Draft05.blend'))
print('17 stars: surface emission mask baked to 2048px. 48cm crystal retained; 45-degree provisional projection.')
