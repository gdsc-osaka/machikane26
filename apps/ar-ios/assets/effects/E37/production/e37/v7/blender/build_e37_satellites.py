"""v6: preserve approved v5 geometry/camera; independently render three physical coils.
blender --background --python-exit-code 1 --python this_file
"""
import bpy, json, sys, math
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT.parent/'v5'
bpy.context.preferences.filepaths.file_preview_type='NONE'
bpy.ops.wm.open_mainfile(filepath=str(SOURCE/'blender/e37_satellites_v5.blend'))
bpy.context.preferences.filepaths.file_preview_type='NONE'
bpy.context.preferences.filepaths.save_version=0
scene=bpy.context.scene
scene.cycles.samples=48
scene.render.resolution_x=scene.render.resolution_y=1200
scene.render.resolution_percentage=100
scene.render.film_transparent=True
scene.render.image_settings.color_mode='RGBA'
assets=ROOT/'assets'; assets.mkdir(parents=True,exist_ok=True)
look=ROOT/'evidence/lookdev';look.mkdir(parents=True,exist_ok=True)
m=json.loads((SOURCE/'assets/asset-manifest.json').read_text(encoding='utf-8'))
base=next(a for a in m['assets'] if a['file']=='central_base.png')
# Restore approved camera exactly, rather than refitting from emission brightness.
scene.camera.location=base['camera_world'];scene.camera.rotation_euler=base['camera_euler_radians']
root=bpy.data.objects['FLAGSHIP | Orbital Wave Synchrotron Emitter']
for o in bpy.data.objects:
    if o.type=='MESH': o.hide_render=o not in root.children_recursive
coils=[[],[],[],[]]
for o in root.children_recursive:
    if o.type!='MESH':continue
    if o.name.startswith('Recessed magenta coil groove'):
        z=o.location.z;idx=min(range(3),key=lambda i:abs(z-[-1.55,.55,2.65][i]));coils[idx].append(o)
    elif o.name.startswith(('Muzzle inner emission ring','Petal resonant luminous inset')):coils[3].append(o)
mats=[]
for i,group in enumerate(coils):
    mat=group[0].data.materials[0].copy();mat.name='v6 independent physical coil '+str(i);mats.append(mat)
    for o in group:o.data.materials.clear();o.data.materials.append(mat)
records=[];renders=[]
for state in range(4):
    for i,mat in enumerate(mats):
        on=(i<state if i<3 else state==3)
        p=mat.node_tree.nodes.get('Principled BSDF')
        p.inputs['Emission Strength'].default_value=14 if on else 0
        p.inputs['Base Color'].default_value=(.22,.006,.065,1) if on else (.012,.016,.024,1)
        p.inputs['Emission Color'].default_value=(1,.004,.28,1)
    name=f'central_ring{state}.png';scene.render.filepath=str(assets/name);bpy.ops.render.render(write_still=True)
    record=dict(base,file=name,width=1200,height=1200,phase=f'ring{state}')
    for i,z in enumerate([-1.55,.55,2.65]):
        q=world_to_camera_view(scene,scene.camera,root.matrix_world@Vector((0,0,z)))
        record[f'ring_{i}_uv']=[q.x,1-q.y]
    records.append(record)
    im=bpy.data.images.load(str(assets/name),check_existing=False);renders.append(list(im.pixels[:]))
# Native Blender image buffer contact sheet, transparent renders on dark plate.
w=4800;h=1200;pixels=[0.0]*(w*h*4)
for k,data in enumerate(renders):
    for y in range(h):
        for x in range(1200):
            a=(y*1200+x)*4;b=(y*w+k*1200+x)*4;alpha=data[a+3]
            pixels[b:b+4]=[data[a+j]*alpha+.012*(1-alpha) for j in range(3)]+[1.0]
sheet=bpy.data.images.new('Cascade lookdev',width=w,height=h,alpha=True);sheet.pixels=pixels;sheet.filepath_raw=str(look/'central-rings-cascade-lookdev.png');sheet.file_format='PNG';sheet.save()
import shutil
for dest,src in [('central_base.png','central_ring0.png'),('central_charged.png','central_ring3.png')]:shutil.copyfile(assets/src,assets/dest)
m['assets']=records+[dict(records[0],file='central_base.png'),dict(records[3],file='central_charged.png')]+[a for a in m['assets'] if a['file'].startswith('sub_pod_')]
m.update(schema='e37.satellite-assets.v6',blender_version=bpy.app.version_string,blend=str(ROOT/'blender/e37_satellites_v6.blend'),samples=48)
for i in range(3):m[f'ring_{i}_uv']=records[0][f'ring_{i}_uv']
m['muzzle_uv']=base['muzzle_uv'];m['origin_uv']=base['origin_uv']
m['lookdev']=['../evidence/lookdev/central-rings-cascade-lookdev.png']
m['orbital_animation']='v6 deterministic collectors-choreography.js, separate initial orbits; Browser Use verification pending'
(assets/'asset-manifest.json').write_text(json.dumps(m,indent=2),encoding='utf-8')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blender/e37_satellites_v6.blend'))
print('V6 FOUR RING STATES COMPLETE',flush=True)
