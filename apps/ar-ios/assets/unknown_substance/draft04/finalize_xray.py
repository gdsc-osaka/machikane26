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
import bpy, os, json
ROOT=_AR_ASSET_ROOT; OUT=os.path.join(ROOT,'draft04')
cavity=bpy.data.objects['SubsurfaceCavity_Draft04']
# A natural central rock shelf supports the mineral; deeper pockets remain at the sides.
for v in cavity.data.vertices:
    j=v.index//80
    if j==7: v.co.z+=.070
    elif j==8: v.co.z+=.093
    elif j>=9: v.co.z=-.367
cavity.data.update()
bpy.context.view_layer.objects.active=cavity
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'XRay_and_UnknownSubstance_Draft04_source.blend'))
utility=open(os.path.join(ROOT,'draft03','bake_asset.py'),encoding='utf-8-sig').read()
exec(utility.split("if bpy.context.object.name==")[0])
OUT=os.path.join(ROOT,'draft04')
bake_asset(cavity,'SubsurfaceCavity',output_dir=os.path.join(ROOT,'draft04'))
rock=bpy.data.objects['UnknownSubstance_Draft04']
rock.data.calc_loop_triangles(); cavity.data.calc_loop_triangles()
report={'crystal_diameter_m':.48,'crystal_center_depth_m':.25,'scan_diameter_m':.8,'physical_surface_rim':False,'crystal_triangles':len(rock.data.loop_triangles),'cavity_triangles':len(cavity.data.loop_triangles),'maps_per_asset':4,'map_resolution':2048,'usdz_exported':False,'realitykit_verified':False,'preview_floor_and_scan_ui_export':False}
with open(os.path.join(OUT,'validation.json'),'w',encoding='utf-8') as f: json.dump(report,f,ensure_ascii=False,indent=2)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'XRay_and_UnknownSubstance_Draft04.blend'))
print(report)
