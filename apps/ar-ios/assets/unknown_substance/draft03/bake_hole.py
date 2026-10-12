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
import bpy, os
OUT=os.path.join(_AR_ASSET_ROOT,'draft03')
bpy.context.view_layer.objects.active=bpy.data.objects['ObservationHole']
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'ObservationHole_Draft03_source.blend'))
exec(compile(open(os.path.join(OUT,'bake_asset.py'),encoding='utf-8').read(),'bake_asset.py','exec'))
bake_asset(bpy.data.objects['ObservationHole'],'ObservationHole')
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        from mathutils import Vector
        s=area.spaces.active; s.shading.type='RENDERED'; s.region_3d.view_distance=1.38
        s.region_3d.view_location=(0,0,-.18); s.region_3d.view_rotation=Vector((.4,-.75,2.1)).to_track_quat('Z','Y')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'ObservationHole_and_UnknownSubstance_Draft03.blend'))
print('Hole and crystal assembly saved')
