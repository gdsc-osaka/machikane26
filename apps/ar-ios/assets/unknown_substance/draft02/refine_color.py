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
OUT=os.path.join(_AR_ASSET_ROOT,'draft02')
rock=bpy.data.objects['UnknownSubstance_CrystalCluster']; final=rock.active_material
with bpy.data.libraries.load(os.path.join(OUT,'UnknownSubstance_Draft02_source.blend'),link=False) as (src,dst):
    dst.objects=['UnknownSubstance_CrystalCluster']
source=dst.objects[0]; bpy.context.scene.collection.objects.link(source)
source.hide_set(False); source.hide_render=False; rock.hide_set(True); rock.hide_render=True
for o in bpy.context.selected_objects: o.select_set(False)
source.select_set(True); bpy.context.view_layer.objects.active=source
image=bpy.data.images.new('UnknownSubstance_Draft02_BaseColor_refined',width=2048,height=2048,alpha=False)
image.colorspace_settings.name='sRGB'
for m in source.data.materials:
    n=m.node_tree.nodes; l=m.node_tree.links; bs=n.get('Principled BSDF'); out=n.get('Material Output')
    socket=bs.inputs['Base Color'].links[0].from_socket
    if 'matrix' not in m.name:
        ramp=socket.node.color_ramp
        while len(ramp.elements)>1: ramp.elements.remove(ramp.elements[-1])
        colors=[(.2,(.055,.032,.018,1)),(.4,(.32,.11,.045,1)),(.54,(.25,.19,.05,1)),(.68,(.045,.23,.16,1)),(.86,(.023,.15,.2,1)),(.99,(.035,.065,.22,1)),(1.12,(.26,.12,.055,1)),(1.28,(.23,.18,.07,1))]
        # Blender ramps end at 1, so use a wider continuous terminal transition.
        colors=colors[:5]+[(1,(.24,.17,.07,1))]
        ramp.elements[0].position=colors[0][0]; ramp.elements[0].color=colors[0][1]
        for pos,color in colors[1:]: ramp.elements.new(pos).color=color
    em=n.new('ShaderNodeEmission'); l.new(socket,em.inputs['Color']); l.new(em.outputs[0],out.inputs['Surface'])
    target=n.new('ShaderNodeTexImage'); target.image=image
    for node in n: node.select=False
    target.select=True; n.active=target
scene=bpy.context.scene; scene.render.engine='CYCLES'; scene.cycles.samples=8
bpy.ops.object.bake(type='EMIT')
image.filepath_raw=os.path.join(OUT,'UnknownSubstance_BaseColor.png'); image.file_format='PNG'; image.save(); image.pack()
image.filepath='//UnknownSubstance_BaseColor.png'
next(n for n in final.node_tree.nodes if n.type=='TEX_IMAGE' and n.label=='BaseColor').image=image
bpy.data.objects.remove(source,do_unlink=True)
rock.hide_set(False); rock.hide_render=False; rock.select_set(True); bpy.context.view_layer.objects.active=rock
scene.render.engine='BLENDER_EEVEE'
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'UnknownSubstance_Draft02.blend'))
print('Smoothed oxide colors; removed narrow bands at crystal tips')
