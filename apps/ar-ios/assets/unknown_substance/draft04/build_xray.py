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
import bpy, bmesh, math, random, os, shutil
from mathutils import Vector
ROOT=_AR_ASSET_ROOT
OUT=os.path.join(ROOT,'draft04'); os.makedirs(OUT,exist_ok=True)
random.seed(80425)
rock=bpy.data.objects['UnknownSubstance_Draft03']
rock.name='UnknownSubstance_Draft04'
for v in rock.data.vertices: v.co*=8/7
rock.location.z=-.25
rock['bounding_sphere_diameter_m']=.48
rock['center_depth_m']=.25
for name in ['ObservationHole','Preview floor - not exported']:
    o=bpy.data.objects.get(name)
    if o: bpy.data.objects.remove(o,do_unlink=True)
for name in ['BaseColor','Roughness','Metallic','Normal']:
    file='UnknownSubstance_'+name+'.png'
    shutil.copy2(os.path.join(ROOT,'draft03',file),os.path.join(OUT,file))
asset=bpy.data.collections.new('XRay_Underground_Asset'); bpy.context.scene.collection.children.link(asset)
overlay=bpy.data.collections.new('Scan_UI_PREVIEW_ONLY'); bpy.context.scene.collection.children.link(overlay)
preview=bpy.data.collections['PreviewRig_DO_NOT_EXPORT']
def meshobject(name,verts,faces,col):
    me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); me.update()
    ob=bpy.data.objects.new(name,me); col.objects.link(ob); return ob
def flatmat(name,color,rough=.8,emission=0):
    m=bpy.data.materials.new(name); m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(*color,1); bs.inputs['Roughness'].default_value=rough
    bs.inputs['Emission Color'].default_value=(*color,1); bs.inputs['Emission Strength'].default_value=emission
    return m
# Reuse only the procedural source material factory; bake it below before delivery.
source=open(os.path.join(ROOT,'draft03','build_hole.py'),encoding='utf-8-sig').read()
exec(source[source.index('def material('):source.index('mats=[')])
mats=[material('Subsurface soil',(.045,.03,.019),(.17,.108,.061),.94),material('Subsurface shale',(.039,.045,.047),(.16,.175,.17),.92),material('Subsurface sandstone',(.062,.041,.026),(.2,.14,.081),.93)]
N=80; verts=[]; faces=[]; ids=[]
# The cavity extends beyond the scan window, so the surface cuts through geology.
rings=[(.49,-.012),(.50,-.07),(.475,-.14),(.49,-.21),(.455,-.28),(.435,-.35),(.40,-.405),(.30,-.447),(.16,-.459)]
noise=[random.uniform(-1,1) for i in range(N)]
for j,(r,z) in enumerate(rings):
    for i in range(N):
        a=math.tau*i/N
        rr=r+.025*math.sin(3*a+.5)+.012*math.sin(7*a+j*.5)+.01*noise[i]
        zz=min(-.008,z+.012*math.sin(5*a+j)+.004*noise[i])
        verts.append((rr*math.cos(a)*1.08+.018,rr*math.sin(a)*.97,zz))
for j in range(len(rings)-1):
    for i in range(N):
        faces.append((j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i))
        ids.append((0 if j<2 else 1 if j<4 else 2 if j<6 else 1) if (i+j)%17 else 2)
verts.append((.018,0,-.463)); mid=len(verts)-1
for i in range(N): faces.append(((len(rings)-1)*N+i,(len(rings)-1)*N+(i+1)%N,mid)); ids.append(1)
cavity=meshobject('SubsurfaceCavity_Draft04',verts,faces,asset)
for m in mats: cavity.data.materials.append(m)
for p,idx in zip(cavity.data.polygons,ids): p.material_index=idx
bm=bmesh.new(); bm.from_mesh(cavity.data); bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces)); bm.to_mesh(cavity.data); bm.free()
for o in bpy.context.selected_objects: o.select_set(False)
cavity.select_set(True); bpy.context.view_layer.objects.active=cavity
tri=cavity.modifiers.new('Portable triangulation','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier=tri.name)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.008); bpy.ops.object.mode_set(mode='OBJECT')
cavity['floor_plane_z']=0; cavity['depth_m']=.463; cavity['scan_window_diameter_m']=.8
# This annulus simulates the opaque floor outside the runtime clipping mask.
fv=[]; ff=[]
for outer in [False,True]:
    for i in range(N):
        a=math.tau*i/N; r=1.15/max(abs(math.cos(a)),abs(math.sin(a))) if outer else .4
        fv.append((r*math.cos(a),r*math.sin(a),0))
for i in range(N): ff.append((i,(i+1)%N,(i+1)%N+N,i+N))
floor=meshobject('Opaque floor outside scan - PREVIEW ONLY',fv,ff,preview)
floor.data.materials.append(flatmat('Floor preview',(.18,.17,.15),.9))
# Flush, thin scan outline: no raised geological lip or surface rubble.
sv=[]; sf=[]
for r in [.3985,.4005]:
    for i in range(160):
        a=math.tau*i/160; sv.append((r*math.cos(a),r*math.sin(a),.0004))
for i in range(160): sf.append((i,(i+1)%160,(i+1)%160+160,i+160))
ring=meshobject('Scan boundary - UI prototype',sv,sf,overlay)
ring.data.materials.append(flatmat('Restrained cyan scan',(.015,.4,.48),.55,.25))
# Four short registration marks keep the boundary recognisably digital.
tv=[]; tf=[]
for k in range(4):
    a=k*math.pi/2; start=len(tv)
    for r,w in [(.407,-.001),(.429,-.001),(.429,.001),(.407,.001)]:
        tv.append((r*math.cos(a)-w*math.sin(a),r*math.sin(a)+w*math.cos(a),.0004))
    tf.append(tuple(range(start,start+4)))
ticks=meshobject('Scan registration marks - UI prototype',tv,tf,overlay); ticks.data.materials.append(ring.data.materials[0])
fill=bpy.data.objects['Cavity inspection fill']; fill.location=(0,-.1,-.025); fill.data.energy=2.2
fill.rotation_euler=(Vector((0,0,-.3))-fill.location).to_track_quat('-Z','Y').to_euler()
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        s=area.spaces.active; s.overlay.show_overlays=False; s.shading.type='RENDERED'
        s.region_3d.view_location=(0,0,0); s.region_3d.view_distance=1.6
        s.region_3d.view_rotation=Vector((0,-math.cos(math.radians(30)),math.sin(math.radians(30)))).to_track_quat('Z','Y')
bpy.context.scene.render.engine='BLENDER_EEVEE'
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'XRay_and_UnknownSubstance_Draft04_source.blend'))
print('Draft04 geometry: 48cm crystal, center -25cm, flush 80cm scan window; no raised lip')
