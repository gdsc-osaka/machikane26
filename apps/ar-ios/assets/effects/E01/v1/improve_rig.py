"""Sol review iteration 1: restore floor context and distinguish scan from a hole rim."""
import bpy, pathlib, json, math
out=pathlib.Path(bpy.data.filepath).parent
assert out.name=='v1' and out.parent.name=='E01'
scene=bpy.context.scene
scene.camera.data.lens=32
floor=bpy.data.objects['Opaque floor outside scan - PREVIEW ONLY']
mat=floor.data.materials[0]
bs=mat.node_tree.nodes.get('Principled BSDF')
bs.inputs['Base Color'].default_value=(.105,.135,.155,1)
bs.inputs['Roughness'].default_value=.82
# Flat zero-thickness disk, used solely to render the covered-floor comparison.
mesh=bpy.data.meshes.new('Covered floor preview disk')
verts=[(0,0,.0005)]+[(.4*math.cos(math.tau*i/160),.4*math.sin(math.tau*i/160),.0005) for i in range(160)]
mesh.from_pydata(verts,[],[(0,i+1,(i+1)%160+1) for i in range(160)])
disk=bpy.data.objects.new('CLOSED FLOOR PREVIEW - DO NOT EXPORT',mesh)
bpy.data.collections['PreviewRig_DO_NOT_EXPORT'].objects.link(disk)
disk.data.materials.append(mat)
disk.hide_render=True
scene.render.filepath=str(out/'after.png')
bpy.ops.wm.save_as_mainfile(filepath=str(out/'E01_production.blend'))
def render_pair():
    bpy.ops.render.render(write_still=True)
    disk.hide_render=False
    scene.render.filepath=str(out/'covered.png')
    bpy.ops.render.render(write_still=True)
    disk.hide_render=True
    scene.render.filepath=str(out/'after.png')
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'E01_production.blend'))
    rock=bpy.data.objects['UnknownSubstance_Draft04']
    points=[rock.matrix_world @ v.co for v in rock.data.vertices]
    (out/'parameters.json').write_text(json.dumps({
       'version':'E01-v1','inputGeometry':'Draft04','diameterBoundingSphereM':.48,'centerDepthM':.25,
       'scanDiameterM':.8,'physicalRim':False,'floorZ':0,'scanUIThicknessM':0,
       'crystalMaxZ':max(p.z for p in points),'crystalMinZ':min(p.z for p in points),
       'cameraLocation':list(scene.camera.location),'cameraLensMm':32,'cameraAim':[0,0,-.13],
       'cameraNote':'production composition, not game correct angle/distance',
       'timelineMs':6000,'seed':1,'fixtures':['standard','depth-section'],
       'timeline':{'coveredUntilMs':700,'revealFromMs':700,'revealUntilMs':2600,'terminalHoldFromMs':2600},
       'artifact':'Blender stills composited in browser; no RealityKit implementation',
       'targetIntegration':'Use original mesh and cavity; exclude PreviewRig, closed disk, UI camera lights. Runtime scan clips floor in AR; no physical hole rim.'
    },ensure_ascii=False,indent=2),encoding='utf-8')
    print('E01 after and covered renders complete')
    return None
bpy.app.timers.register(render_pair,first_interval=.1)
print('Saved composition/material iteration and scheduled paired renders')
