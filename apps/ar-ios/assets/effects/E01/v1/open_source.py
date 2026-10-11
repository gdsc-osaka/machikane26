"""Sol: open adopted geometry and save a separate production scene before edits."""
import os
import bpy, pathlib, json, hashlib
root = pathlib.Path(os.environ["AR_IOS_ROOT"]).resolve() if os.environ.get("AR_IOS_ROOT") else next((p for p in pathlib.Path(bpy.data.filepath).resolve().parents if (p / "MachikaneAR.swiftpm").is_dir()), None)
if root is None:
    raise RuntimeError("Open a transferred input blend or set AR_IOS_ROOT to apps/ar-ios.")
source = root / 'assets/unknown_substance/draft04/XRay_and_UnknownSubstance_Draft04.blend'
out = root / 'assets/effects/E01/v1'
out.mkdir(parents=True, exist_ok=True)
source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'E01_production.blend'))
data = {'input': str(source), 'inputSha256': source_hash, 'output': str(out),
        'camera': bpy.context.scene.camera.name if bpy.context.scene.camera else None,
        'objects': [{'name': o.name, 'type': o.type, 'location': list(o.location),
                     'dimensions': list(o.dimensions)} for o in bpy.context.scene.objects],
        'images': [{'name': i.name, 'filepath': i.filepath} for i in bpy.data.images]}
(out / 'input_inventory.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(data, ensure_ascii=False))
