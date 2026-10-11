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
import bpy, math, random, os
from mathutils import Vector
OUT=os.path.join(_AR_ASSET_ROOT,'draft03')
hole=bpy.data.objects['ObservationHole']; random.seed(3040)
# Remove the preview floor shelf exposed along the irregular inner lip.
floor=bpy.data.objects['Preview floor - not exported']
for v in floor.data.vertices[:72]:
    p=v.co; factor=.382/math.hypot(p.x,p.y); p.x*=factor; p.y*=factor
# Break the regular cylindrical profile with local chips and fracture ledges.
for j in range(4,15):
    for i in range(72):
        v=hole.data.vertices[j*72+i]; r=math.hypot(v.co.x,v.co.y)
        delta=random.uniform(-.010,.010)
        v.co.x*=1+delta/r; v.co.y*=1+delta/r; v.co.z+=random.uniform(-.008,.008)
for m in hole.data.materials:
    n=m.node_tree.nodes; l=m.node_tree.links; bs=n.get('Principled BSDF')
    ramp=bs.inputs['Base Color'].links[0].from_node
    if 'shale' in m.name:
        ramp.color_ramp.elements[0].color=(.025,.027,.028,1)
        ramp.color_ramp.elements[1].color=(.105,.096,.08,1)
    coord=next(x for x in n if x.type=='TEX_COORD')
    z=n.new('ShaderNodeSeparateXYZ'); l.new(coord.outputs['Generated'],z.inputs[0])
    depth=n.new('ShaderNodeMapRange'); depth.inputs['To Min'].default_value=.42; depth.inputs['To Max'].default_value=1
    l.new(z.outputs['Z'],depth.inputs['Value'])
    mul=n.new('ShaderNodeMixRGB'); mul.blend_type='MULTIPLY'; mul.inputs[0].default_value=1
    l.new(ramp.outputs[0],mul.inputs[1]); l.new(depth.outputs['Result'],mul.inputs[2]); l.new(mul.outputs[0],bs.inputs['Base Color'])
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        s=area.spaces.active; s.shading.type='RENDERED'; s.region_3d.view_distance=1.15
        s.region_3d.view_rotation=Vector((.4,-.75,2.1)).to_track_quat('Z','Y')
bpy.context.view_layer.objects.active=hole
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'ObservationHole_Draft03_source.blend'))
print('Irregular fractures and darker depth added; preview floor shelf removed')
