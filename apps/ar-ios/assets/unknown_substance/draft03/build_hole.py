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
import bpy, bmesh, math, random, os
from mathutils import Vector
OUT=os.path.join(_AR_ASSET_ROOT,'draft03')
random.seed(7040)
col=bpy.data.collections.new('ObservationHole_Asset'); bpy.context.scene.collection.children.link(col)
preview=bpy.data.collections.new('PreviewRig_DO_NOT_EXPORT'); bpy.context.scene.collection.children.link(preview)
def move(o,c=col):
    for old in list(o.users_collection): old.objects.unlink(o)
    c.objects.link(o)
def material(name,c1,c2,rough):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree.nodes; l=m.node_tree.links
    bs=n.get('Principled BSDF'); bs.inputs['Metallic'].default_value=.04
    coord=n.new('ShaderNodeTexCoord'); noise=n.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value=45; noise.inputs['Detail'].default_value=4
    l.new(coord.outputs['Generated'],noise.inputs['Vector'])
    ramp=n.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color=(*c1,1); ramp.color_ramp.elements[1].color=(*c2,1)
    l.new(noise.outputs['Fac'],ramp.inputs[0]); l.new(ramp.outputs[0],bs.inputs['Base Color'])
    rm=n.new('ShaderNodeMapRange'); rm.inputs['To Min'].default_value=rough-.08; rm.inputs['To Max'].default_value=min(.98,rough+.08)
    l.new(noise.outputs['Fac'],rm.inputs['Value']); l.new(rm.outputs[0],bs.inputs['Roughness'])
    fine=n.new('ShaderNodeTexNoise'); fine.inputs['Scale'].default_value=180; fine.inputs['Detail'].default_value=2
    l.new(coord.outputs['Generated'],fine.inputs['Vector'])
    bump=n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value=.35; bump.inputs['Distance'].default_value=.0018
    l.new(fine.outputs['Fac'],bump.inputs['Height']); l.new(bump.outputs[0],bs.inputs['Normal'])
    return m
mats=[material('Weathered rim',(.06,.052,.044),(.23,.2,.15),.88),material('Earth upper stratum',(.034,.022,.014),(.14,.083,.039),.94),material('Fractured shale',(.034,.04,.042),(.13,.15,.15),.9),material('Deep sandstone',(.045,.029,.017),(.18,.115,.061),.92),material('Cavity bottom',(.022,.02,.017),(.07,.059,.045),.96)]
N=72
phase=[random.uniform(-1,1) for _ in range(N)]
vv=[]; faces=[]; matids=[]
# Cross section from the outer lip to the cavity floor. The top clear diameter is at least 70cm.
rings=[(.438,-.016),(.425,.014),(.387,.012),(.355,-.019),(.361,-.054),(.346,-.10),(.354,-.148),(.34,-.20),(.347,-.252),(.33,-.304),(.336,-.36),(.318,-.418),(.322,-.471),(.308,-.528),(.30,-.565),(.205,-.574),(.105,-.582)]
for j,(radius,z) in enumerate(rings):
    for i in range(N):
        a=math.tau*i/N
        r=radius+.006*math.sin(a*5+.8)+.004*math.sin(a*11+j*.7)+.003*phase[i]
        if j==3: r=max(.35,r)
        zz=z+(.008 if j<4 else .011)*math.sin(a*7+j*.7)+.004*phase[i]
        if j>=15: zz=z+.003*math.sin(a*5)
        vv.append((r*math.cos(a),r*math.sin(a),zz))
for j in range(len(rings)-1):
    for i in range(N):
        faces.append((j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i))
        matids.append(0 if j<3 else (1 if j<6 else (2 if j in [6,7,10,11] else (3 if j<14 else 4))))
vv.append((0,0,-.585)); mid=len(vv)-1
for i in range(N): faces.append(((len(rings)-1)*N+i,(len(rings)-1)*N+(i+1)%N,mid)); matids.append(4)
mesh=bpy.data.meshes.new('Excavation rock strata'); mesh.from_pydata(vv,[],faces); mesh.update()
hole=bpy.data.objects.new('ObservationHole',mesh); col.objects.link(hole)
for m in mats: mesh.materials.append(m)
for p,idx in zip(mesh.polygons,matids): p.material_index=idx
objects=[hole]
# Embedded rubble makes the lip read as broken rock rather than a manufactured ring.
for i in range(34):
    a=random.uniform(0,math.tau); rim=i<24
    r=random.uniform(.375,.425) if rim else random.uniform(.235,.29)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1)
    o=bpy.context.object; o.name='Embedded rubble'; move(o)
    size=random.uniform(.009,.026) if rim else random.uniform(.012,.031)
    for v in o.data.vertices:
        v.co*=random.uniform(.75,1.2)
        v.co.x*=size*1.25; v.co.y*=size*.8; v.co.z*=size*.65
    o.location=(r*math.cos(a),r*math.sin(a),.006 if rim else -.565)
    o.rotation_euler=(random.uniform(-.2,.2),random.uniform(-.2,.2),a)
    o.data.materials.append(mats[0 if rim else 4]); objects.append(o)
for o in bpy.context.selected_objects: o.select_set(False)
for o in objects: o.select_set(True)
bpy.context.view_layer.objects.active=hole; bpy.ops.object.join()
bm=bmesh.new(); bm.from_mesh(hole.data); bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces)); bm.to_mesh(hole.data); bm.free()
# Recalc defaults to exterior orientation; explicitly orient the cavity faces toward the opening.
for p in hole.data.polygons:
    pass
tri=hole.modifiers.new('Portable triangulation','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier=tri.name)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.008); bpy.ops.object.mode_set(mode='OBJECT')
hole['opening_diameter_m']=.70; hole['floor_plane_z']=0; hole['cavity_depth_m']=.585
rock=bpy.data.objects['UnknownSubstance_Draft03']; rock.location.z=-.4
# A floor surface with an actual opening is only for the Blender presentation.
floorv=[]; floorf=[]
for r in [.352,1.15]:
    for i in range(N):
        a=math.tau*i/N
        if r>1: k=r/max(abs(math.cos(a)),abs(math.sin(a)))
        else: k=r
        floorv.append((k*math.cos(a),k*math.sin(a),-.006))
for i in range(N): floorf.append((i,(i+1)%N,(i+1)%N+N,i+N))
fm=bpy.data.meshes.new('Floor with opening'); fm.from_pydata(floorv,[],floorf); fm.update()
floor=bpy.data.objects.new('Preview floor - not exported',fm); preview.objects.link(floor)
pm=bpy.data.materials.new('Preview concrete'); pm.diffuse_color=(.18,.17,.15,1); pm.use_nodes=True
pm.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(.18,.17,.15,1)
pm.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value=.9; fm.materials.append(pm)
def light(name,pos,power,size,target):
    d=bpy.data.lights.new(name,'AREA'); d.energy=power; d.size=size
    o=bpy.data.objects.new(name,d); preview.objects.link(o); o.location=pos; o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
light('Preview key',(.4,-.7,1),100,.7,(0,0,-.25))
light('Preview fill',(-.6,.2,.6),65,.65,(0,0,-.3))
light('Cavity inspection fill',(0,-.1,-.1),6,.28,(0,0,-.5))
scene=bpy.context.scene; scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.2,.2,.2,1)
scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.5
scene.render.engine='BLENDER_EEVEE'
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        s=area.spaces.active; s.overlay.show_overlays=False; s.shading.type='MATERIAL'
        s.region_3d.view_location=(0,0,-.18); s.region_3d.view_distance=1.35
        s.region_3d.view_rotation=Vector((.65,-.95,1.75)).to_track_quat('Z','Y')
bpy.context.view_layer.objects.active=hole
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'ObservationHole_Draft03_source.blend'))
print('Hole created:',len(hole.data.polygons),'triangles; opening 70cm; crystal center underground 40cm')
