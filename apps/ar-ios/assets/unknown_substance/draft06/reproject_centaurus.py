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
import bpy, os, csv, math, json, shutil, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
ROOT=_AR_ASSET_ROOT; OUT=os.path.join(ROOT,'draft06'); os.makedirs(OUT,exist_ok=True)
rock=bpy.data.objects.get('UnknownSubstance_Centaurus_Preview') or bpy.data.objects['UnknownSubstance_Centaurus_Perspective']
rock.name='UnknownSubstance_Centaurus_Perspective'
rock.data=rock.data.copy(); mat=rock.data.materials[0].copy(); rock.data.materials.clear(); rock.data.materials.append(mat)
lines=[[71683,68702,66657,68002,68282,67472,67464,65936,65109],[67464,68933],[67472,71352,73334],[68002,61932,60823,59196,56480,56561]]
rows=list(csv.DictReader(open(os.path.join(ROOT,'draft04','centaurus_stars.csv'),encoding='utf-8-sig')))
stars={int(r['id'].split()[1]):np.array([-float(r['ra'])*math.cos(math.radians(49)),float(r['dec'])]) for r in rows}
arr=np.array(list(stars.values())); lo=arr.min(axis=0); hi=arr.max(axis=0)
scale=min(.27/(hi[0]-lo[0]),.18/(hi[1]-lo[1])); stars={k:(v-(lo+hi)/2)*scale for k,v in stars.items()}
distance=1.1; direction=Vector((0,-1,1)).normalized(); right=Vector((1,0,0)); up=direction.cross(right).normalized()
center=rock.matrix_world.translation.copy(); eye=center+direction*distance
cam=bpy.data.objects.get('Centaurus_Reference_45deg')
if not cam:
    data=bpy.data.cameras.new('Centaurus_Reference_45deg'); cam=bpy.data.objects.new('Centaurus_Reference_45deg',data)
    bpy.data.collections['PreviewRig_DO_NOT_EXPORT'].objects.link(cam)
cam.location=eye; cam.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
cam.data.type='PERSP'; cam.data.lens=32; cam.data.sensor_width=36; cam.data.sensor_fit='HORIZONTAL'; cam.data.clip_start=.01
cam.data.passepartout_alpha=.85
scene=bpy.context.scene; scene.camera=cam; scene.render.resolution_x=1600; scene.render.resolution_y=1200; scene.render.resolution_percentage=100
rock.data.calc_loop_triangles(); uv=rock.data.uv_layers.active.data
SIZE=2048; mask=np.zeros((SIZE,SIZE),dtype=np.float32); covered=np.zeros_like(mask,dtype=bool)
def draw_at(x,y):
    result=np.zeros_like(x)
    for line in lines:
        for aa,bb in zip(line,line[1:]):
            a,b=stars[aa],stars[bb]; d=b-a
            t=np.clip(((x-a[0])*d[0]+(y-a[1])*d[1])/np.dot(d,d),0,1)
            dist=np.sqrt((x-a[0]-t*d[0])**2+(y-a[1]-t*d[1])**2)
            result=np.maximum(result,np.clip((.00145-dist)/.00035,0,1)*.75)
    for sid,p in stars.items():
        radius=.0040 if sid in [71683,68702,68933] else .0026
        dist=np.sqrt((x-p[0])**2+(y-p[1])**2)
        result=np.maximum(result,np.clip((radius-dist)/.00035,0,1))
    return result
for tri in rock.data.loop_triangles:
    coords=[rock.data.vertices[i].co for i in tri.vertices]
    # Actual perspective eye vector, including grazing facets, rather than an orthographic normal cutoff.
    if tri.normal.dot(direction*distance-sum(coords,Vector())/3)<=0: continue
    tuv=np.array([uv[i].uv[:] for i in tri.loops])*SIZE
    xmin,ymin=np.maximum(np.floor(tuv.min(axis=0)).astype(int),0); xmax,ymax=np.minimum(np.ceil(tuv.max(axis=0)).astype(int),SIZE-1)
    if xmin>xmax or ymin>ymax: continue
    yy,xx=np.mgrid[ymin:ymax+1,xmin:xmax+1]; x=xx+.5; y=yy+.5
    a,b,c=tuv; den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
    if abs(den)<1e-8: continue
    w0=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den
    w1=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den; w2=1-w0-w1
    inside=(w0>=0)&(w1>=0)&(w2>=0)
    px=sum(w*v.dot(right) for w,v in zip([w0,w1,w2],coords)); py=sum(w*v.dot(up) for w,v in zip([w0,w1,w2],coords))
    q=sum(w*v.dot(direction) for w,v in zip([w0,w1,w2],coords))
    # Project every texel from the SAME finite camera position. This removes depth-dependent parallax mismatch.
    value=draw_at(px*distance/(distance-q),py*distance/(distance-q))
    region=mask[ymin:ymax+1,xmin:xmax+1]; region[inside]=value[inside]; covered[ymin:ymax+1,xmin:xmax+1][inside]=True
# Texture padding only outside the UV islands; do not fatten the on-surface lines.
padded=mask.copy()
for i in range(5):
    expanded=np.maximum.reduce([padded,np.roll(padded,1,0),np.roll(padded,-1,0),np.roll(padded,1,1),np.roll(padded,-1,1)])
    padded[~covered]=expanded[~covered]
img=bpy.data.images.new('Centaurus_Perspective_Emissive_Mask',width=SIZE,height=SIZE,alpha=False); img.colorspace_settings.name='Non-Color'
pixels=np.ones((SIZE,SIZE,4),dtype=np.float32); pixels[:,:,:3]=padded[:,:,None]
img.pixels.foreach_set(pixels.ravel()); img.update(); img.filepath_raw=os.path.join(OUT,'Centaurus_Perspective_Emissive_Mask.png'); img.file_format='PNG'; img.save(); img.pack(); img.filepath='//Centaurus_Perspective_Emissive_Mask.png'
for node in mat.node_tree.nodes:
    if node.type=='TEX_IMAGE' and 'Centaurus' in node.image.name: node.image=img
for ob in [rock,bpy.data.objects['SubsurfaceCavity_Draft04']]:
    for node in ob.data.materials[0].node_tree.nodes:
        if node.type=='TEX_IMAGE' and node.image!=img:
            name=os.path.basename(node.image.filepath.lstrip('/'))
            src=os.path.join(ROOT,'draft05',name)
            if os.path.isfile(src): shutil.copy2(src,os.path.join(OUT,name))
# Independent ray audit of every star and dense line samples: the entire pattern must land on visible rock.
bvh=BVHTree.FromPolygons([rock.matrix_world@v.co for v in rock.data.vertices],[list(p.vertices) for p in rock.data.polygons])
samples=list(stars.values())
for line in lines:
    for aa,bb in zip(line,line[1:]):
        samples.extend(stars[aa]*(1-t)+stars[bb]*t for t in np.linspace(0,1,101))
miss=0; blocked=0
for p in samples:
    plane=center+right*float(p[0])+up*float(p[1]); ray=(plane-eye).normalized(); hit=bvh.ray_cast(eye,ray)[0]
    if hit is None: miss+=1; continue
    at_floor=eye+ray*(-eye.z/ray.z)
    if at_floor.x**2+at_floor.y**2>.4**2: blocked+=1
report={'projection':'perspective','target_elevation_deg':45,'target_azimuth':'from negative Y','camera_distance_from_crystal_center_m':distance,'camera_position_m':list(eye),'camera_target_m':list(center),'camera_lens_mm':32,'camera_sensor_width_mm':36,'sample_count':len(samples),'missed_rock_samples':miss,'floor_occluded_samples':blocked,'image_size_px':SIZE,'uv_island_padding_px':5,'usdz_exported':False}
with open(os.path.join(OUT,'projection_validation.json'),'w',encoding='utf-8') as f: json.dump(report,f,indent=2)
with open(os.path.join(OUT,'pattern_projection.json'),'w',encoding='utf-8') as f: json.dump({'stars':{k:v.tolist() for k,v in stars.items()},'lines':lines},f,indent=2)
for window in bpy.context.window_manager.windows:
    for a in window.screen.areas:
        if a.type=='VIEW_3D':
            s=a.spaces.active; s.shading.type='RENDERED'; s.overlay.show_overlays=False; s.region_3d.view_perspective='CAMERA'; s.region_3d.view_camera_zoom=10
rock['reference_camera']='Centaurus_Reference_45deg'; rock['reference_distance_m']=distance
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'Centaurus_Perspective_Draft06.blend'))
print(report)
