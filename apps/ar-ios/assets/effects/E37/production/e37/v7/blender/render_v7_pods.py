"""Render 6 sub_pod_0..5.png in Blender 5.2 for the exact v7 6-slot formation around muzzle E (0,0),
with all 6 parabolic dishes and pink laser feed horns facing inward in clean 3/4 perspective (never showing the back of the dish).
"""
import bpy, json, math
from pathlib import Path
from mathutils import Vector, Quaternion
from bpy_extras.object_utils import world_to_camera_view

ROOT = Path(__file__).resolve().parents[1]
SOURCE_V5 = ROOT.parent / "v5"
ASSETS = ROOT / "assets"

bpy.context.preferences.filepaths.file_preview_type = 'NONE'
bpy.ops.wm.open_mainfile(filepath=str(SOURCE_V5 / "blender" / "e37_satellites_v5.blend"))
bpy.context.preferences.filepaths.file_preview_type = 'NONE'
bpy.context.preferences.filepaths.save_version = 0

scene = bpy.context.scene
scene.cycles.samples = 48
scene.render.resolution_x = scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.color_mode = 'RGBA'

pod = bpy.data.objects['COLLECTOR | Parabolic Drone Pod']
feed = bpy.data.objects['F | collector feed origin']
pod_set = {pod, *pod.children_recursive}

for o in bpy.data.objects:
    if o.type == 'MESH':
        o.hide_render = (o not in pod_set)

energy_mat = bpy.data.materials.get("Red magenta superconducting coil")
if energy_mat and energy_mat.use_nodes:
    bsdf = energy_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Emission Strength"].default_value = 9.0

def bounds(roots):
    bpy.context.view_layer.update()
    return [o.matrix_world @ Vector(c) for root in roots
            for o in [root, *root.children_recursive] if o.type == "MESH" and not o.hide_render
            for c in o.bound_box]

def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

def fit_camera(scene, roots, direction, width, height, roll=0.0):
    scene.render.resolution_x, scene.render.resolution_y = width, height
    points = bounds(roots)
    lo = Vector(tuple(min(p[i] for p in points) for i in range(3)))
    hi = Vector(tuple(max(p[i] for p in points) for i in range(3)))
    target = (lo + hi) / 2
    cam = scene.camera
    distance = (hi - lo).length * 0.65
    for _ in range(100):
        cam.location = target + Vector(direction).normalized() * distance
        aim(cam, target)
        cam.rotation_euler.rotate_axis("Z", math.radians(roll))
        bpy.context.view_layer.update()
        projected = [world_to_camera_view(scene, cam, p) for p in points]
        if all(p.z > 0 and 0.065 < p.x < 0.935 and 0.065 < p.y < 0.935 for p in projected):
            break
        distance *= 1.065
    else:
        raise RuntimeError("Perspective camera framing failed")

# Exact v7 slots (k=0..5):
# k=0: Top-Left    (+0.14, -0.35) -> aims down-right toward (0,0)
# k=1: Top-Right   (+0.14, +0.35) -> aims down-left toward (0,0)
# k=2: Mid-Left    (-0.11, -0.45) -> aims slightly up-right toward (0,0)
# k=3: Mid-Right   (-0.11, +0.45) -> aims slightly up-left toward (0,0)
# k=4: Bottom-Left (-0.34, -0.32) -> aims up-right toward (0,0)
# k=5: Bottom-Right(-0.34, +0.32) -> aims up-left toward (0,0)
# tz = -0.18 for all 6 so EVERY dish is angled slightly toward the camera in 3/4 view!
v7_slots = [
    ( 0.14, -0.35, -0.18),
    ( 0.14,  0.35, -0.18),
    (-0.11, -0.45, -0.19),
    (-0.11,  0.45, -0.19),
    (-0.34, -0.32, -0.18),
    (-0.34,  0.32, -0.18),
]
rolls = (-8, 8, 6, -6, 10, -10)

up = Vector((0, math.sin(math.radians(18)), math.cos(math.radians(18))))
toward_camera = Vector((0, -math.cos(math.radians(18)), math.sin(math.radians(18))))
cam_dir = (0, -1, math.tan(math.radians(18)))

manifest_path = ASSETS / "asset-manifest.json"
m = json.loads(manifest_path.read_text(encoding="utf-8"))

new_pods = []
for k, (tx, ty, tz) in enumerate(v7_slots):
    axis = (Vector((-ty, 0, 0)) + up * (-tx) - toward_camera * tz).normalized()
    yaw = math.degrees(math.atan2(axis.x, -axis.y))
    pitch = math.degrees(math.asin(axis.z))
    qrot = axis.to_track_quat('Z', 'Y')
    roll = rolls[k]
    pod.location = (0, 0, 0)
    pod.scale = (1, 1, 1)
    pod.rotation_euler = (qrot @ Quaternion((0, 0, 1), math.radians(roll))).to_euler()
    bpy.context.view_layer.update()

    fit_camera(scene, [pod], cam_dir, 1200, 1200)
    name = f"sub_pod_{k}.png"
    scene.render.filepath = str(ASSETS / name)
    bpy.ops.render.render(write_still=True)

    q_orig = world_to_camera_view(scene, scene.camera, pod.matrix_world.translation)
    q_feed = world_to_camera_view(scene, scene.camera, feed.matrix_world.translation)
    q_rear = world_to_camera_view(scene, scene.camera, pod.matrix_world @ Vector((0, 0, -2.13)))
    new_pods.append({
        "file": name,
        "width": 1200,
        "height": 1200,
        "alpha": "straight",
        "projection": "perspective",
        "camera_world": list(scene.camera.location),
        "camera_euler_radians": list(scene.camera.rotation_euler),
        "origin_uv": [q_orig.x, 1.0 - q_orig.y],
        "role": "collector",
        "view_index": k,
        "yaw_degrees": yaw,
        "pitch_degrees": pitch,
        "roll_degrees": roll,
        "target_slot": [tx, ty, tz],
        "feed_uv": [q_feed.x, 1.0 - q_feed.y],
        "feed_F_uv": [q_feed.x, 1.0 - q_feed.y],
        "rear_uv": [q_rear.x, 1.0 - q_rear.y],
        "dish_axis_world": list(axis),
    })

m["assets"] = [a for a in m["assets"] if not a["file"].startswith("sub_pod_")] + new_pods
manifest_path.write_text(json.dumps(m, indent=2), encoding="utf-8")
print("V7 SIX FRONT-FACING SUB_PODS RENDERED SUCCESSFULLY", flush=True)
