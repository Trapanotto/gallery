import bpy
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(ROOT/'public/models/foyer.glb'))
targets=[o for o in bpy.data.objects if o.type=='MESH' and ('Right marble return' in o.name.replace('_',' ') or 'Right solid skirting' in o.name.replace('_',' '))]
assert len(targets)==2,[o.name for o in targets]
material=targets[0].data.materials[0]
for o in targets:bpy.data.objects.remove(o,do_unlink=True)
def box(name,x,y,z,w,h,d):
 bpy.ops.mesh.primitive_cube_add(size=1,location=(x,-z,y));o=bpy.context.object;o.name=name;o.dimensions=(w,d,h);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(material)
# One 5m wide entrance centred at z=2.
box('WC right return front',22,5,-4.875,.24,10,10.25)
box('WC right return rear',22,5,8.875,.24,10,10.25)
box('WC entrance lintel',22,6.9,2,.24,6.2,3.5)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'tools/wc-monument-entrance.blend'))
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/foyer-wc-monument.glb'),export_format='GLB',use_selection=True)
