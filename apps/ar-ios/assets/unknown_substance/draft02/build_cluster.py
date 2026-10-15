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
import bpy, math, random, os, bmesh
from mathutils import Vector
from mathutils.noise import noise_vector
OUT=os.path.join(_AR_ASSET_ROOT,'draft02')
os.makedirs(OUT,exist_ok=True)
random.seed(20261005)
for o in list(bpy.context.scene.objects):
    if o.type=='MESH':
        o.hide_set(True); o.hide_render=True
        if o.name=='UnknownSubstance_CrystalCluster': o.name='UnknownSubstance_CrystalCluster_previous'
col=bpy.data.collections.new('UnknownSubstance_Draft02'); bpy.context.scene.collection.children.link(col)
def move(o):
    for c in list(o.users_collection): c.objects.unlink(o)
    col.objects.link(o)
def pbr(name, color, metallic, rough, micro):
    m=bpy.data.materials.new(name); m.use_nodes=True
    n=m.node_tree.nodes; l=m.node_tree.links
    bs=n.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(*color,1)
    bs.inputs['Metallic'].default_value=metallic; bs.inputs['Roughness'].default_value=rough
    coord=n.new('ShaderNodeTexCoord'); noise=n.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value=85 if micro else 18; noise.inputs['Detail'].default_value=2
    l.new(coord.outputs['Generated'],noise.inputs['Vector'])
    ramp=n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color=(*(v*.65 for v in color),1)
    ramp.color_ramp.elements[1].color=(*(v*1.1 for v in color),1)
    l.new(noise.outputs['Fac'],ramp.inputs[0]); l.new(ramp.outputs[0],bs.inputs['Base Color'])
    bump=n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value=.1 if micro else .25
    bump.inputs['Distance'].default_value=.00014 if micro else .00055
    l.new(noise.outputs['Fac'],bump.inputs['Height']); l.new(bump.outputs[0],bs.inputs['Normal'])
    return m
palette=[
    pbr('Oxide_Petrol',(.025,.14,.16),.85,.31,True),
    pbr('Oxide_Cobalt',(.027,.052,.17),.86,.3,True),
    pbr('Oxide_Verdigris',(.06,.20,.14),.80,.35,True),
    pbr('Oxide_Copper',(.29,.095,.042),.83,.34,True),
    pbr('Oxide_PaleGold',(.3,.22,.07),.82,.33,True),
    pbr('Oxide_Titanium',(.11,.15,.16),.84,.38,True),
]
matrix=pbr('Dark_mineral_matrix',(.026,.03,.033),.72,.48,False)
objects=[]
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3,radius=1)
base=bpy.context.object; base.name='Mineral_Matrix'; move(base)
for v in base.data.vertices:
    p=v.co.copy(); nv=noise_vector(p*3.5); p*=1+.16*nv.x
    p.x*=1.04; p.y*=.87; p.z=p.z*.33-.29
    p.z=max(p.z,-.54+.025*nv.y)
    v.co=p
dec=base.modifiers.new('Stone fracture surfaces','DECIMATE'); dec.ratio=.23
bpy.ops.object.modifier_apply(modifier=dec.name)
base.data.materials.append(matrix); objects.append(base)
def crystal(idx,x,y,r,h,tiny=False):
    r*=1.23; h*=.73
    sides=random.choice([5,6,6,7]); turn=random.uniform(0,math.tau)
    axis=Vector((x*.22+random.uniform(-.22,.22),y*.22+random.uniform(-.22,.22),1)).normalized()
    rot=axis.to_track_quat('Z','Y')
    z=-.04-random.uniform(.03,.11)
    pos=Vector((x,y,z)); vv=[]
    radii=[r*random.uniform(.85,1.12) for i in range(sides)]
    for level,scale in [(0,1),(.39,.92)]:
        for i in range(sides):
            a=turn+math.tau*i/sides
            vv.append(pos+rot@Vector((math.cos(a)*radii[i]*scale,math.sin(a)*radii[i]*scale,h*level)))
    faces=[tuple(reversed(range(sides)))]
    for i in range(sides): faces.append((i,(i+1)%sides,(i+1)%sides+sides,i+sides))
    if idx%5==0:
        # A broken, off-center termination breaks the repetition of perfect points.
        for i in range(sides):
            a=turn+math.tau*i/sides
            vv.append(pos+rot@Vector((math.cos(a)*r*.32,math.sin(a)*r*.32,h*(.9+.06*math.cos(a)))))
        for i in range(sides): faces.append((i+sides,(i+1)%sides+sides,(i+1)%sides+2*sides,i+2*sides))
        faces.append(tuple(range(sides*2,sides*3)))
    else:
        vv.append(pos+rot@Vector((random.uniform(-r*.25,r*.25),random.uniform(-r*.2,r*.2),h)))
        for i in range(sides): faces.append((i+sides,(i+1)%sides+sides,2*sides))
    mesh=bpy.data.meshes.new('CrystalFacetMesh'); mesh.from_pydata(vv,[],faces); mesh.update()
    o=bpy.data.objects.new('Crystal_%02d'%idx,mesh); col.objects.link(o)
    for m in palette: mesh.materials.append(m)
    primary=random.choice([0,0,1,2,3,5])
    for p in mesh.polygons:
        p.material_index=primary
    bpy.context.view_layer.objects.active=o; o.select_set(True)
    if not tiny:
        mod=o.modifiers.new('Crystal edge micro bevel','BEVEL'); mod.width=.007; mod.segments=1
        bpy.ops.object.modifier_apply(modifier=mod.name)
    o.select_set(False); objects.append(o)

idx=0
for ring,count in [(0,1),(.3,6),(.59,11),(.86,17)]:
    for i in range(count):
        a=math.tau*i/count+random.uniform(-.15,.15)+ring*.8
        x=ring*math.cos(a)+random.uniform(-.035,.035); y=ring*math.sin(a)*.82+random.uniform(-.035,.035)
        radius=random.uniform(.13,.19) if ring>.7 else random.uniform(.19,.24)
        height=random.uniform(.42,.61) if ring>.7 else random.uniform(.66,1.02)
        crystal(idx,x,y,radius,height); idx+=1
for i in range(24):
    a=math.tau*i/24+random.uniform(-.06,.06); r=random.uniform(.89,1.04)
    crystal(idx,r*math.cos(a),r*.82*math.sin(a),random.uniform(.055,.095),random.uniform(.17,.32),True); idx+=1
for o in bpy.context.selected_objects: o.select_set(False)
for o in objects: o.select_set(True)
bpy.context.view_layer.objects.active=base; bpy.ops.object.join()
rock=bpy.context.object; rock.name='UnknownSubstance_CrystalCluster'
center=Vector(tuple((min(v.co[i] for v in rock.data.vertices)+max(v.co[i] for v in rock.data.vertices))/2 for i in range(3)))
for v in rock.data.vertices: v.co-=center
radius=max(v.co.length for v in rock.data.vertices)
for v in rock.data.vertices: v.co*=.21/radius
bm=bmesh.new(); bm.from_mesh(rock.data)
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces)); bm.to_mesh(rock.data); bm.free()
tri=rock.modifiers.new('Triangulated portable mesh','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier=tri.name)
for p in rock.data.polygons: p.use_smooth=False
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.006)
bpy.ops.object.mode_set(mode='OBJECT')
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        s=area.spaces.active; s.overlay.show_overlays=False; s.shading.type='MATERIAL'
        s.shading.studiolight_rotate_z=.3; s.region_3d.view_location=(0,0,0)
        s.region_3d.view_rotation=Vector((.85,-1.2,.75)).to_track_quat('Z','Y'); s.region_3d.view_distance=.77
rock['design']='Amethyst-like dense cluster with bismuth-inspired static metallic oxide colors; no emission or transmission.'
# Broad oxide color bands, shared across facets instead of toy-like face painting.
for j,m in enumerate(palette):
    n=m.node_tree.nodes; l=m.node_tree.links; bs=n.get('Principled BSDF')
    coord=next(x for x in n if x.type=='TEX_COORD')
    broad=n.new('ShaderNodeTexNoise'); broad.noise_dimensions='4D'
    broad.inputs['Scale'].default_value=2.5; broad.inputs['Detail'].default_value=1
    broad.inputs['W'].default_value=j*.13
    l.new(coord.outputs['Generated'],broad.inputs['Vector'])
    z=n.new('ShaderNodeSeparateXYZ'); l.new(coord.outputs['Generated'],z.inputs[0])
    mix=n.new('ShaderNodeMath'); mix.operation='MULTIPLY_ADD'
    l.new(broad.outputs['Fac'],mix.inputs[0]); mix.inputs[1].default_value=.42
    l.new(z.outputs['Z'],mix.inputs[2])
    ramp=n.new('ShaderNodeValToRGB')
    colors=[(.20,(.055,.032,.018,1)),(.42,(.32,.11,.045,1)),(.54,(.25,.19,.05,1)),(.63,(.045,.23,.16,1)),(.76,(.023,.15,.20,1)),(.98,(.035,.065,.22,1))]
    ramp.color_ramp.elements.remove(ramp.color_ramp.elements[1])
    ramp.color_ramp.elements[0].position=colors[0][0]; ramp.color_ramp.elements[0].color=colors[0][1]
    for pos,c in colors[1:]: ramp.color_ramp.elements.new(pos).color=c
    l.new(mix.outputs[0],ramp.inputs[0]); l.new(ramp.outputs[0],bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value=.3
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'UnknownSubstance_Draft02_source.blend'))
print('Cluster created:',idx,'crystals;',len(rock.data.polygons),'triangles')
