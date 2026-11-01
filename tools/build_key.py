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
# Upright antique key with pierced ornamental bow.
cyl('Low display foot',.32,.045,.0225,dark)
cyl('Turned key shaft',.044,1.12,.60,gold)
for z in [.11,.15,.94,.98,1.02]:
 cyl('Shaft collar',.062,.025,z,gold)
 ring('Collar bead',.059,.006,z+.012,gold)
# Three stepped teeth join the lower shaft.
bar('Key bit web',.13,0,.20,.25,.08,.22,gold)
for x,h in [(.08,.10),(.16,.16),(.24,.09)]:
 bar('Cut key tooth',x,0,.09-h*.2,.055,.10,h,gold)
# Open oval handle in the vertical XZ plane.
o=ring('Pierced oval bow',.27,.038,0,gold);o.rotation_euler.x=math.pi/2;o.location.z=1.35;o.scale.y=1.13
for depth in [-.024,.024]:
 o=ring('Raised bow border',.27,.008,0,gold);o.rotation_euler.x=math.pi/2;o.location=(0,depth,1.35);o.scale.y=1.13
# Four small scrolls inside the bow, with a central open rosette.
for x,z in [(-.105,1.35),(.105,1.35),(0,1.455),(0,1.245)]:
 o=ring('Filigree scroll',.067,.010,0,gold);o.rotation_euler.x=math.pi/2;o.location=(x,0,z)
o=ring('Rosette center',.035,.011,0,gold);o.rotation_euler.x=math.pi/2;o.location=(0,-.006,1.35)
for i in range(32):
 a=i*math.tau/32
 bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=8,radius=.008,location=(math.sin(a)*.27,-.036,1.35+math.cos(a)*.27))
 finish(bpy.context.object,'Bow beading',gold)
# Fine longitudinal fluting around the shaft.
for i in range(12):
 a=i*math.tau/12
 bpy.ops.mesh.primitive_cylinder_add(vertices=12,radius=.003,depth=.70,location=(math.sin(a)*.044,math.cos(a)*.044,.56))
 finish(bpy.context.object,'Shaft fluting',gold)
os.makedirs('public/models',exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('tools/ornate-key.blend'))
bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/models/ornate-key.glb'),export_format='GLB',export_yup=True)
