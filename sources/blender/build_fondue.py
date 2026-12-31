import bpy, math, os
from mathutils import Vector, Quaternion
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
def mat(n,c,m,r):
 a=bpy.data.materials.new(n);a.diffuse_color=(*c,1);a.use_nodes=True;p=a.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*c,1);p.inputs['Metallic'].default_value=m;p.inputs['Roughness'].default_value=r;return a
gold=mat('Brushed antique brass',(.38,.22,.065),.8,.3);dark=mat('Engraved charcoal',(.016,.023,.026),.35,.32);ivory=mat('Porcelain dial',(.8,.76,.62),.05,.34);steel=mat('Blued steel hands',(.012,.05,.09),.75,.22)
def finish(o,n,m):
 o.name=n;o.data.materials.append(m)
 if o.type=='MESH':
  for p in o.data.polygons:p.use_smooth=True
 return o
def cyl(n,r,d,z,m):
 bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=d,location=(0,0,z));return finish(bpy.context.object,n,m)
def ring(n,r,t,z,m):
 bpy.ops.mesh.primitive_torus_add(major_radius=r,minor_radius=t,major_segments=128,minor_segments=12,location=(0,0,z));return finish(bpy.context.object,n,m)
def bar(n,x,y,z,w,h,d,m,a=0):
 bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z));o=bpy.context.object;o.scale=(w,h,d);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.rotation_euler.z=a;b=o.modifiers.new('Soft machined edges','BEVEL');b.width=.003;b.segments=3;bpy.context.view_layer.objects.active=o;bpy.ops.object.modifier_apply(modifier=b.name);return finish(o,n,m)
red=mat('Glazed oxblood ceramic',(.34,.022,.015),.05,.20)
cream=mat('Warm ceramic interior',(.72,.61,.40),.02,.27)
cheese=mat('Melted fondue',(.77,.51,.16),0,.36)
wood=mat('Walnut fork handles',(.105,.046,.018),.05,.48)
metal=mat('Polished stainless steel',(.48,.53,.56),.88,.23)
# Closed lathed profile includes underside, rounded wall, lip and inner bowl.
profile=[(0,.035),(.27,.035),(.33,.05),(.38,.10),(.42,.20),(.45,.34),(.46,.39),(.455,.42),(.435,.432),(.415,.42),(.412,.385),(.39,.25),(.34,.14),(.26,.105),(0,.105)]
v=[];f=[];N=128
for r,z in profile:
 for i in range(N):
  a=i*math.tau/N;v.append((r*math.cos(a),r*math.sin(a),z))
for j in range(len(profile)-1):
 for i in range(N):f.append((j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i))
me=bpy.data.meshes.new('Thick ceramic vessel');me.from_pydata(v,[],f);me.update();o=bpy.data.objects.new('Fondue caquelon',me);bpy.context.collection.objects.link(o);finish(o,o.name,red);o.data.materials.append(cream)
for p in me.polygons:p.material_index=1 if p.index//N>=8 else 0
sub=o.modifiers.new('Fine ceramic curves','SUBSURF');sub.levels=1;bpy.context.view_layer.objects.active=o;bpy.ops.object.modifier_apply(modifier=sub.name)
def beam(n,a,b,r,m):
 p=Vector(a);q=Vector(b);v=q-p;bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=r,depth=v.length,location=(p+q)/2);o=bpy.context.object;o.rotation_mode='QUATERNION';o.rotation_quaternion=Vector((0,0,1)).rotation_difference(v.normalized());return finish(o,n,m)
# Traditional long ceramic handle, extending from the sidewall.
beam('Ceramic handle',(.46,0,.29),(.84,0,.37),.063,red)
for x,z in [(.48,.295),(.82,.366)]:
 bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=16,radius=.064,location=(x,0,z));finish(bpy.context.object,'Rounded handle end',red)
cyl('Fondue surface',.402,.014,.335,cheese)
for i in range(17):
 a=i*2.4;r=.09+.018*(i%11)
 bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=8,radius=.011,location=(math.cos(a)*r,math.sin(a)*r,.344));o=bpy.context.object;o.scale.z=.22;finish(o,'Small surface bubble',cheese)
for x,y,tx,ty in [(-.19,.05,-.36,.12),(.13,.16,.22,.29)]:
 beam('Fork steel shaft',(x,y,.28),(tx,ty,.76),.007,metal)
 beam('Walnut handle',(tx,ty,.76),(tx+(tx-x)*.42,ty+(ty-y)*.42,.96),.024,wood)
 for d in [-.014,.014]:beam('Fork tine',(x+d,y,.29),(x+d,y,.25),.004,metal)
# Small white Swiss cross on the front of the glazed pot.
# Single symmetric outline avoids overlapping bars and mismatched front surfaces.
w=.015;reach=.05
outline=[(-w,reach),(w,reach),(w,w),(reach,w),(reach,-w),(w,-w),(w,-reach),(-w,-reach),(-w,-w),(-reach,-w),(-reach,w),(-w,w)]
verts=[(x,-.44,.25+z) for x,z in outline]
me=bpy.data.meshes.new('Symmetric Swiss cross');me.from_pydata(verts,[],[tuple(range(12))]);me.update()
o=bpy.data.objects.new('Swiss cross',me);bpy.context.collection.objects.link(o);finish(o,o.name,ivory)
solid=o.modifiers.new('Enamel thickness','SOLIDIFY');solid.thickness=.003
bpy.context.view_layer.objects.active=o;bpy.ops.object.modifier_apply(modifier=solid.name)
for part in bpy.context.scene.objects:part.location.z-=.035
os.makedirs('public/models',exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('tools/fondue-caquelon.blend'))
bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/models/fondue-caquelon.glb'),export_format='GLB',export_yup=True)
