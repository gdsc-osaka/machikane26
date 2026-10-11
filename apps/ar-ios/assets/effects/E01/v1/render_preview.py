"""Sol production rig; does not export preview floor, UI, lights, or guides."""
import bpy, pathlib, math, json
from mathutils import Vector
out=pathlib.Path(bpy.data.filepath).parent
assert out.name=='v1' and out.parent.name=='E01', 'Separate production scene required'
scene=bpy.context.scene
scene.render.engine='BLENDER_EEVEE'
scene.render.resolution_x=960
scene.render.resolution_y=720
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.film_transparent=False
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.035,.045,.065,1)
scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.35
scene.view_settings.view_transform='AgX'
for name in ['Cube','Light']:
    obj=bpy.data.objects.get(name)
    if obj: obj.hide_render=True; obj.hide_set(True)
camera=scene.camera
camera.location=(0,-1.1*math.cos(math.pi/4),1.1*math.sin(math.pi/4))
camera.rotation_euler=(Vector((0,0,-.13))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='PERSP'; camera.data.lens=42
camera.data.clip_start=.01
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_perspective='CAMERA'
        area.spaces.active.shading.type='MATERIAL'
scene.render.filepath=str(out/'before.png')
bpy.ops.wm.save_as_mainfile(filepath=str(out/'E01_production.blend'))
def render_once():
    bpy.ops.render.render(write_still=True)
    (out/'render_done.json').write_text(json.dumps({'image':'before.png','camera':list(camera.location),'aim':[0,0,-.13],'view':'production-only, not game answer'}),encoding='utf-8')
    return None
bpy.app.timers.register(render_once,first_interval=.1)
print('Saved separate camera/lighting rig and scheduled before render')
