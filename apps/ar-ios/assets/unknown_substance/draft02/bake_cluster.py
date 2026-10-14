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
import bpy, os, json, bmesh
OUT=os.path.join(_AR_ASSET_ROOT,'draft02')
rock=bpy.data.objects['UnknownSubstance_CrystalCluster']; bpy.context.view_layer.objects.active=rock
for o in bpy.context.selected_objects: o.select_set(False)
rock.select_set(True)
materials=list(rock.data.materials); sources=[]
for m in materials:
    n=m.node_tree.nodes; l=m.node_tree.links; bs=n.get('Principled BSDF')
    noise=next(x for x in n if x.type=='TEX_NOISE' and x.noise_dimensions!='4D')
    rough=n.new('ShaderNodeMapRange'); rough.inputs['To Min'].default_value=.29 if 'matrix' not in m.name else .41
    rough.inputs['To Max'].default_value=.44 if 'matrix' not in m.name else .52
    l.new(noise.outputs['Fac'],rough.inputs['Value']); l.new(rough.outputs['Result'],bs.inputs['Roughness'])
    # A restrained second warm band gives metallic oxide variation on some tips.
    if 'matrix' not in m.name:
        band=bs.inputs['Base Color'].links[0].from_node
        band.color_ramp.elements.new(.97).color=(.24,.105,.042,1)
        band.color_ramp.elements.new(1).color=(.22,.17,.06,1)
    em=n.new('ShaderNodeEmission'); target=n.new('ShaderNodeTexImage')
    metal=n.new('ShaderNodeValue'); metal.outputs[0].default_value=bs.inputs['Metallic'].default_value
    sources.append((m,bs,em,target,bs.inputs['Base Color'].links[0].from_socket,rough.outputs['Result'],metal.outputs[0]))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'UnknownSubstance_Draft02_source.blend'))
scene=bpy.context.scene; scene.render.engine='CYCLES'; scene.cycles.device='CPU'; scene.cycles.samples=8
scene.render.bake.margin=12; scene.render.bake.use_selected_to_active=False; scene.render.bake.normal_space='TANGENT'
images={}
for name in ['BaseColor','Roughness','Metallic','Normal']:
    img=bpy.data.images.new('UnknownSubstance_Draft02_'+name,width=2048,height=2048,alpha=False)
    img.colorspace_settings.name='sRGB' if name=='BaseColor' else 'Non-Color'
    for m,bs,em,target,color,rough,metal in sources:
        n=m.node_tree.nodes; l=m.node_tree.links; out=n.get('Material Output')
        target.image=img
        for node in n: node.select=False
        target.select=True; n.active=target
        for link in list(out.inputs['Surface'].links): l.remove(link)
        if name=='Normal': l.new(bs.outputs['BSDF'],out.inputs['Surface'])
        else:
            for link in list(em.inputs['Color'].links): l.remove(link)
            l.new({'BaseColor':color,'Roughness':rough,'Metallic':metal}[name],em.inputs['Color'])
            l.new(em.outputs[0],out.inputs['Surface'])
    bpy.ops.object.bake(type='NORMAL' if name=='Normal' else 'EMIT')
    img.filepath_raw=os.path.join(OUT,'UnknownSubstance_'+name+'.png'); img.file_format='PNG'; img.save(); img.pack()
    images[name]=img
final=bpy.data.materials.new('UnknownSubstance_Cluster_BakedPBR'); final.use_nodes=True
n=final.node_tree.nodes; l=final.node_tree.links; n.clear()
bs=n.new('ShaderNodeBsdfPrincipled'); bs.location=(300,0)
out=n.new('ShaderNodeOutputMaterial'); out.location=(620,0); l.new(bs.outputs[0],out.inputs['Surface'])
for i,name in enumerate(images):
    node=n.new('ShaderNodeTexImage'); node.image=images[name]; node.label=name; node.location=(-360,260-i*200)
    if name!='Normal': l.new(node.outputs['Color'],bs.inputs[{'BaseColor':'Base Color','Roughness':'Roughness','Metallic':'Metallic'}[name]])
    else:
        normal=n.new('ShaderNodeNormalMap'); normal.location=(-80,-370)
        l.new(node.outputs['Color'],normal.inputs['Color']); l.new(normal.outputs[0],bs.inputs['Normal'])
rock.data.materials.clear(); rock.data.materials.append(final)
for p in rock.data.polygons: p.material_index=0
scene.render.engine='BLENDER_EEVEE'
for img in images.values(): img.filepath='//'+os.path.basename(img.filepath)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'UnknownSubstance_Draft02.blend'))
bm=bmesh.new(); bm.from_mesh(rock.data)
report={'crystals':59,'triangles':len(rock.data.polygons),'radius_m':max(v.co.length for v in rock.data.vertices),'origin':list(rock.location),'non_manifold_edges':sum(not e.is_manifold for e in bm.edges),'maps':{k:list(v.size) for k,v in images.items()},'materials':len(rock.data.materials),'usdz_exported':False,'realitykit_verified':False,'geometry_note':'Intersecting closed crystal shells and matrix in one mesh; internal faces retained.'}
bm.free()
with open(os.path.join(OUT,'validation.json'),'w',encoding='utf-8') as f: json.dump(report,f,indent=2)
print(json.dumps(report))
