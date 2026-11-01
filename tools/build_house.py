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
timber=mat('Warm larch timber',(.23,.105,.042),0,.62)
plaster=mat('Lime plaster',(.70,.66,.55),0,.85)
slate=mat('Slate tiles',(.075,.10,.12),.12,.55)
stone=mat('Foundation granite',(.27,.29,.28),0,.85)
glass=mat('Dark blue window glass',(.028,.075,.10),.3,.16)
shutter=mat('Forest green shutters',(.035,.09,.064),0,.55)
bar('Foundation',0,0,.09,1.0,.76,.18,stone)
bar('House walls',0,0,.48,.92,.68,.64,plaster)
# Individual timber cladding and corner posts.
for j in range(10):
 z=.31+j*.047
 for side in [-1,1]:bar('Horizontal facade board',0,side*.346,z,.92,.025,.041,timber)
for x in [-.44,.44]:
 for y in [-.33,.33]:bar('Corner post',x,y,.48,.045,.045,.64,timber)
# Solid gables and slate roof planes.
verts=[(-.46,-.34,.8),(.46,-.34,.8),(0,-.34,1.12),(-.46,.34,.8),(.46,.34,.8),(0,.34,1.12)]
me=bpy.data.meshes.new('Gabled attic');me.from_pydata(verts,[],[(0,1,2),(3,5,4),(0,3,4,1),(0,2,5,3),(1,4,5,2)]);me.update();o=bpy.data.objects.new('Attic',me);bpy.context.collection.objects.link(o);finish(o,o.name,timber)
for side in [-1,1]:
 for row in range(9):
  x=side*(.03+row*.061);z=1.145-abs(x)*.696
  for col in range(12):
   o=bar('Individual slate shingle',x,-.415+col*.075,z,.072,.081,.017,slate);o.rotation_euler.y=side*.608
for side in [-1,1]:
 y=side*.37
 for x in [-.26,.26]:
  bar('Window recess',x,y,.56,.19,.03,.22,dark)
  bar('Window glass',x,y+side*.018,.56,.15,.015,.18,glass)
  for dx in [-.087,0,.087]:bar('Window mullion',x+dx,y+side*.033,.56,.012,.014,.21,ivory)
  for z in [.46,.56,.66]:bar('Window crossbar',x,y+side*.035,z,.185,.015,.01,ivory)
  for dx in [-.145,.145]:
   bar('Window shutter',x+dx,y,.56,.07,.025,.22,shutter)
   for j in range(7):bar('Shutter louvre',x+dx,y+side*.018,.475+j*.027,.063,.009,.008,timber)
bar('Front door',0,-.369,.30,.15,.03,.30,timber)
for x in [-.06,.06]:bar('Door panel',x*.5,-.391,.30,.045,.012,.22,dark)
bar('Door handle',.048,-.405,.30,.015,.015,.025,gold)
for j in range(3):bar('Entrance step',0,-.43-j*.045,.105-j*.025,.24,.10,.025,stone)
# Balcony with individual balusters.
bar('Balcony deck',0,-.49,.42,.85,.22,.04,timber)
bar('Balcony rail',0,-.60,.60,.87,.028,.025,timber)
for i in range(13):bar('Carved baluster',-.40+i*.066,-.60,.51,.017,.022,.18,timber)
bar('Stone chimney',.22,.12,1.10,.12,.13,.38,stone)
bar('Chimney cap',.22,.12,1.30,.16,.17,.025,slate)
os.makedirs('public/models',exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('tools/alpine-house.blend'))
bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/models/alpine-house.glb'),export_format='GLB',export_yup=True)
