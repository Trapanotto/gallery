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
blue=mat('Midnight enamel',(.022,.07,.095),.45,.28)
cyl('Tiered foot',.52,.06,.03,dark);cyl('Brass base rim',.49,.018,.068,gold)
def beam(n,a,b,r,m):
 p=Vector(a);q=Vector(b);v=q-p;bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=r,depth=v.length,location=(p+q)/2);o=bpy.context.object;o.rotation_mode='QUATERNION';o.rotation_quaternion=Vector((0,0,1)).rotation_difference(v.normalized());return finish(o,n,m)
for y in [-.18,.18]:
 for x in [-.34,.34]:beam('A-frame support',(x,y,.08),(0,y,.96),.025,gold)
beam('Wheel axle',(0,-.23,.96),(0,.23,.96),.045,dark)
for depth in [-.10,.10]:
 for r,t in [(.60,.015),(.55,.006),(.11,.012)]:
  o=ring('Wheel concentric rim',r,t,0,gold);o.rotation_euler.x=math.pi/2;o.location=(0,depth,.96)
 for i in range(16):
  a=i*math.tau/16;beam('Radial spoke',(0,depth,.96),(math.sin(a)*.60,depth,.96+math.cos(a)*.60),.005,gold)
for i in range(8):
 a=i*math.tau/8;x=math.sin(a)*.60;z=.96+math.cos(a)*.60
 beam('Gondola pivot',(x,-.13,z),(x,.13,z),.008,gold)
 beam('Suspension',(x,0,z),(x,0,z-.10),.009,gold)
 bar('Enamel gondola',x,0,z-.17,.13,.15,.085,blue)
 for dx in [-.06,.06]:
  for dy in [-.065,.065]:beam('Cabin pillar',(x+dx,dy,z-.14),(x+dx,dy,z-.075),.004,gold)
 bar('Cabin canopy',x,0,z-.07,.15,.17,.015,gold)
# Crescent centerpiece, open rather than a solid disc.
o=ring('Central medallion',.068,.012,0,blue);o.rotation_euler.x=math.pi/2;o.location=(0,-.13,.96)
os.makedirs('public/models',exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('tools/dream-wheel.blend'))
bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/models/dream-wheel.glb'),export_format='GLB',export_yup=True)
