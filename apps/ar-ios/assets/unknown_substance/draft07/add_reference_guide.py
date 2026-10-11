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
import bpy, os, csv, json, math, shutil, numpy as np
from mathutils import Matrix
ROOT=_AR_ASSET_ROOT; OUT=os.path.join(ROOT,'draft07'); os.makedirs(OUT,exist_ok=True)
cam=bpy.data.objects['Centaurus_Reference_45deg']; bpy.context.scene.camera=cam
col=bpy.data.collections.new('Centaurus_Reference_Guide_DO_NOT_EXPORT'); bpy.context.scene.collection.children.link(col)
# Independently regenerate the ideal chart from catalog coordinates, never from the baked surface texture.
rows=list(csv.DictReader(open(os.path.join(ROOT,'draft04','centaurus_stars.csv'),encoding='utf-8-sig')))
stars={int(r['id'].split()[1]):np.array([-float(r['ra'])*math.cos(math.radians(49)),float(r['dec'])]) for r in rows}
arr=np.array(list(stars.values())); lo=arr.min(axis=0); hi=arr.max(axis=0)
scale=min(.27/(hi[0]-lo[0]),.18/(hi[1]-lo[1])); stars={k:(v-(lo+hi)/2)*scale for k,v in stars.items()}
lines=[[71683,68702,66657,68002,68282,67472,67464,65936,65109],[67464,68933],[67472,71352,73334],[68002,61932,60823,59196,56480,56561]]
N=1024; SIDE=.32; DEPTH=.35; DISTANCE=1.1; ratio=DEPTH/DISTANCE
yy,xx=np.mgrid[0:N,0:N]; x=((xx+.5)/N-.5)*SIDE; y=((yy+.5)/N-.5)*SIDE
alpha=np.zeros((N,N),dtype=np.float32)
for line in lines:
    for aa,bb in zip(line,line[1:]):
        a,b=stars[aa],stars[bb]; d=b-a; t=np.clip(((x-a[0])*d[0]+(y-a[1])*d[1])/np.dot(d,d),0,1)
        dist=np.sqrt((x-a[0]-t*d[0])**2+(y-a[1]-t*d[1])**2)
        alpha=np.maximum(alpha,np.clip((.00235-dist)/.00045,0,1)*.32)
for sid,p in stars.items():
    radius=.004 if sid in [71683,68702,68933] else .0026
    dist=np.sqrt((x-p[0])**2+(y-p[1])**2)
    # Outlined reference stars leave the cyan surface star visible in their centers.
    alpha=np.maximum(alpha,np.clip((.00125-np.abs(dist-(radius+.0015)))/.0004,0,1)*.62)
img=bpy.data.images.new('Centaurus_Reference_Transparent',width=N,height=N,alpha=True); img.colorspace_settings.name='Non-Color'
rgba=np.empty((N,N,4),dtype=np.float32); rgba[:,:,:3]=(.85,.065,.48); rgba[:,:,3]=alpha
img.pixels.foreach_set(rgba.ravel()); img.update(); img.filepath_raw=os.path.join(OUT,'Centaurus_Reference_Transparent.png'); img.file_format='PNG'; img.save(); img.pack(); img.filepath='//Centaurus_Reference_Transparent.png'
half=SIDE*ratio/2
mesh=bpy.data.meshes.new('Transparent reference card'); mesh.from_pydata([(-half,-half,0),(half,-half,0),(half,half,0),(-half,half,0)],[],[(0,1,2,3)]); mesh.update()
uv=mesh.uv_layers.new(name='UVMap')
for loop,point in zip(mesh.polygons[0].loop_indices,[(0,0),(1,0),(1,1),(0,1)]): uv.data[loop].uv=point
guide=bpy.data.objects.new('Centaurus reference watermark - camera child',mesh); col.objects.link(guide); guide.parent=cam; guide.matrix_parent_inverse=Matrix.Identity(4); guide.location=(0,0,-DEPTH)
mat=bpy.data.materials.new('Comparison magenta transparent'); mat.use_nodes=True; nodes=mat.node_tree.nodes; links=mat.node_tree.links; nodes.clear()
out=nodes.new('ShaderNodeOutputMaterial'); mix=nodes.new('ShaderNodeMixShader'); transparent=nodes.new('ShaderNodeBsdfTransparent'); emission=nodes.new('ShaderNodeEmission'); tex=nodes.new('ShaderNodeTexImage'); tex.image=img
emission.inputs['Color'].default_value=(.85,.065,.48,1); emission.inputs['Strength'].default_value=1
links.new(tex.outputs['Alpha'],mix.inputs[0]); links.new(transparent.outputs[0],mix.inputs[1]); links.new(emission.outputs[0],mix.inputs[2]); links.new(mix.outputs[0],out.inputs['Surface'])
opts=mat.bl_rna.properties.get('surface_render_method')
if opts: mat.surface_render_method='BLENDED' if 'BLENDED' in [v.identifier for v in opts.enum_items] else 'DITHERED'
mesh.materials.append(mat)
guide['reference_only']=True; guide['camera_depth_m']=DEPTH; guide['reference_center_distance_m']=DISTANCE
guide['toggle_collection']='Centaurus_Reference_Guide_DO_NOT_EXPORT'
def label(name,text,p,size=.012):
    curve=bpy.data.curves.new(name,'FONT'); curve.body=text; curve.size=size*ratio; curve.align_x='LEFT'
    ob=bpy.data.objects.new(name,curve); col.objects.link(ob); ob.parent=cam; ob.matrix_parent_inverse=Matrix.Identity(4); ob.location=(p[0]*ratio,p[1]*ratio,-DEPTH+.0002)
    m=bpy.data.materials.get('Reference label magenta')
    if not m:
        m=bpy.data.materials.new('Reference label magenta'); m.use_nodes=True
        bs=m.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(.65,.025,.31,1); bs.inputs['Emission Color'].default_value=(.65,.025,.31,1); bs.inputs['Emission Strength'].default_value=1
    curve.materials.append(m)
    return ob
for sid,text,offset in [(71683,'α',(-.021,-.010)),(68702,'β',(.008,-.018)),(68933,'θ',(-.018,.005)),(61932,'γ',(.002,.007)),(56561,'λ',(.009,-.005))]:
    label('Reference star '+text,text,stars[sid]+np.array(offset))
label('Reference legend','CENTAURUS  /  REFERENCE',(-.12,.133),.009)
# Retain all source maps next to the saved copy as well as inside the packed blend.
for ob in [bpy.data.objects['UnknownSubstance_Centaurus_Perspective'],bpy.data.objects['SubsurfaceCavity_Draft04']]:
    for node in ob.data.materials[0].node_tree.nodes:
        if node.type=='TEX_IMAGE':
            name=os.path.basename(node.image.filepath.lstrip('/')); src=os.path.join(ROOT,'draft06',name)
            if os.path.isfile(src): shutil.copy2(src,os.path.join(OUT,name))
stored=json.load(open(os.path.join(ROOT,'draft06','pattern_projection.json'),encoding='utf-8'))
maxerr=max(float(np.linalg.norm(stars[int(k)]-np.array(v))) for k,v in stored['stars'].items())
report={'reference_star_count':len(stars),'lines_match_previous':lines==stored['lines'],'catalog_vs_pattern_max_plane_error_m':maxerr,'camera_parent':cam.name,'camera_local_depth_m':DEPTH,'guide_scale_vs_model_plane':ratio,'preview_only':True}
json.dump(report,open(os.path.join(OUT,'guide_validation.json'),'w',encoding='utf-8'),indent=2)
for window in bpy.context.window_manager.windows:
    for area in window.screen.areas:
        if area.type=='VIEW_3D':
            s=area.spaces.active; s.shading.type='RENDERED'; s.overlay.show_overlays=False; s.region_3d.view_perspective='CAMERA'; s.region_3d.view_camera_zoom=30; s.lock_camera=False
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'Centaurus_Comparison_Draft07.blend'))
print(report)
