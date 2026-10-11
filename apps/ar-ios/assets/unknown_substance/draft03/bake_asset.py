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
OUT=os.path.join(_AR_ASSET_ROOT,'draft03')
def bake_asset(obj,prefix,output_dir=None):
    bake_out = output_dir or OUT
    bpy.context.view_layer.objects.active=obj
    for o in bpy.context.selected_objects: o.select_set(False)
    obj.select_set(True)
    sources=[]
    for m in obj.data.materials:
        n=m.node_tree.nodes; l=m.node_tree.links
        bs=next(x for x in n if x.type=='BSDF_PRINCIPLED'); out=next(x for x in n if x.type=='OUTPUT_MATERIAL')
        src=[]
        for socket in ['Base Color','Roughness','Metallic']:
            inp=bs.inputs[socket]
            if inp.is_linked: src.append(inp.links[0].from_socket)
            else:
                value=n.new('ShaderNodeRGB' if socket=='Base Color' else 'ShaderNodeValue')
                value.outputs[0].default_value=inp.default_value; src.append(value.outputs[0])
        em=n.new('ShaderNodeEmission'); target=n.new('ShaderNodeTexImage')
        sources.append((m,bs,out,em,target,src))
    scene=bpy.context.scene; scene.render.engine='CYCLES'; scene.cycles.device='CPU'; scene.cycles.samples=8
    scene.render.bake.margin=12; scene.render.bake.use_selected_to_active=False; scene.render.bake.normal_space='TANGENT'
    images={}
    for i,name in enumerate(['BaseColor','Roughness','Metallic','Normal']):
        img=bpy.data.images.new(prefix+'_'+name,width=2048,height=2048,alpha=False)
        img.colorspace_settings.name='sRGB' if i==0 else 'Non-Color'
        for m,bs,out,em,target,src in sources:
            n=m.node_tree.nodes; l=m.node_tree.links; target.image=img
            for node in n: node.select=False
            target.select=True; n.active=target
            if i==3: l.new(bs.outputs[0],out.inputs['Surface'])
            else:
                l.new(src[i],em.inputs['Color']); l.new(em.outputs[0],out.inputs['Surface'])
        bpy.ops.object.bake(type='NORMAL' if i==3 else 'EMIT')
        img.filepath_raw=os.path.join(bake_out,prefix+'_'+name+'.png'); img.file_format='PNG'; img.save(); img.pack()
        img.filepath='//'+os.path.basename(img.filepath); images[name]=img
    final=bpy.data.materials.new(prefix+'_BakedPBR'); final.use_nodes=True
    n=final.node_tree.nodes; l=final.node_tree.links; n.clear()
    bs=n.new('ShaderNodeBsdfPrincipled'); bs.location=(300,0)
    out=n.new('ShaderNodeOutputMaterial'); out.location=(620,0); l.new(bs.outputs[0],out.inputs[0])
    for i,name in enumerate(images):
        node=n.new('ShaderNodeTexImage'); node.image=images[name]; node.label=name; node.location=(-350,260-i*210)
        if name=='Normal':
            normal=n.new('ShaderNodeNormalMap'); normal.location=(-70,-400)
            l.new(node.outputs[0],normal.inputs['Color']); l.new(normal.outputs[0],bs.inputs['Normal'])
        else: l.new(node.outputs[0],bs.inputs[{'BaseColor':'Base Color','Roughness':'Roughness','Metallic':'Metallic'}[name]])
    obj.data.materials.clear(); obj.data.materials.append(final)
    for p in obj.data.polygons: p.material_index=0
    scene.render.engine='BLENDER_EEVEE'
    print(prefix,'PBR baked')

if bpy.context.object.name=='UnknownSubstance_Draft03':
    bake_asset(bpy.context.object,'UnknownSubstance')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'UnknownSubstance_Draft03.blend'))
