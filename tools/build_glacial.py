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
ice=mat('Deep glacier blue',(.12,.36,.43),.25,.28)
frost=mat('Frosted ice',(.52,.73,.76),.12,.40)
# An open, tapering arch carved into flowing glacier strata.
for layer in range(5):
 points=[]
 for i in range(65):
  a=math.pi*i/64
  x=math.cos(a)*(.52+layer*.018);z=.06+math.sin(a)*(1.12+layer*.028)
  points.append((x,(layer-2)*.07,z))
 cu=bpy.data.curves.new('Flowing ice arch','CURVE');cu.dimensions='3D';cu.resolution_u=2;cu.bevel_depth=.047;cu.bevel_resolution=5
 sp=cu.splines.new('POLY');sp.points.add(len(points)-1)
 for p,v in zip(sp.points,points):p.co=(*v,1)
 o=bpy.data.objects.new('Glacial stratum',cu);bpy.context.collection.objects.link(o);o.data.materials.append(ice if layer%2 else frost)
# A small golden door within the glacier, standing open into the impossible.
for x in [-.17,.17]:bar('Portal jamb',x,.035,.38,.025,.065,.64,gold)
bar('Portal lintel',0,.035,.71,.365,.065,.028,gold)
door=bar('Open golden door',-.17,-.09,.38,.32,.025,.62,gold)
# Hinge at the left frame; open the leaf about that hinge.
a=-.65;door.location.x=-.17+math.cos(a)*.16;door.location.y=.035+math.sin(a)*.16;door.rotation_euler.z=a
for z in [.22,.51]:
 o=bar('Inset door panel',door.location.x,door.location.y-.019,z,.24,.012,.20,dark);o.rotation_euler.z=a
for j in range(5):bar('Ice stair',0,-.47+j*.085,.025+j*.018,.29,.10,.05,frost)
# Glacial stepping stones anchor the arch to its pedestal.
for x in [-.53,.53]:
 bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=1,location=(x,0,.05));o=bpy.context.object;o.scale=(.10,.23,.05);finish(o,'Ice foot',ice)
os.makedirs('public/models',exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('tools/glacial-dreams.blend'))
bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/models/glacial-dreams.glb'),export_format='GLB',export_yup=True)
