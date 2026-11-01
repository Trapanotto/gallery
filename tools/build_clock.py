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
cyl('Case body',.62,.15,0,gold);cyl('Dark bezel inset',.588,.025,.08,dark);cyl('Enamel face',.557,.022,.101,ivory)
for r,t,z in [(.61,.016,.06),(.581,.013,.105),(.55,.008,.119),(.395,.002,.117)]:ring('Turned bezel',r,t,z,gold)
for i in range(60):
 a=i*math.tau/60;r=.52;bar('Minute engraving',math.sin(a)*r,math.cos(a)*r,.119,.006 if i%5 else .013,.022 if i%5 else .04,.003,dark,-a)
nums=['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI']
for i,t in enumerate(nums):
 a=i*math.tau/12;bpy.ops.object.text_add(location=(math.sin(a)*.455,math.cos(a)*.455,.12));o=bpy.context.object;o.data.body=t;o.data.align_x='CENTER';o.data.align_y='CENTER';o.data.size=.065;o.data.extrude=.001;finish(o,'Roman '+t,dark)
# Sculpted tapered hands, set to ten past ten.
for n,length,width,angle,z in [('Hour',.27,.025,-math.pi/3,.135),('Minute',.38,.016,math.pi/3,.145)]:
 verts=[(-width,-.05,0),(-width*.65,length*.78,0),(0,length,0),(width*.65,length*.78,0),(width,-.05,0)]
 me=bpy.data.meshes.new(n);me.from_pydata(verts,[],[[0,1,2,3,4]]);o=bpy.data.objects.new(n,me);bpy.context.collection.objects.link(o);o.location.z=z;o.rotation_euler.z=angle;finish(o,n,steel)
bar('Seconds hand',-math.sin(-.3)*.16,math.cos(-.3)*.16,.154,.004,.44,.003,gold,-.3);cyl('Axle boss',.034,.018,.16,gold);cyl('Axle jewel',.012,.02,.171,steel)
for i in range(12):
 a=i*math.tau/12;r=.602;bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=8,radius=.009,location=(math.sin(a)*r,math.cos(a)*r,.092));finish(bpy.context.object,'Bezel rivet',gold)
# Rotate dial upright, then lift onto the supported display foot.
for o in list(bpy.context.scene.objects):
 o.location=Vector((o.location.x,-o.location.z,o.location.y+1.03));o.rotation_euler=(Quaternion((1,0,0),math.pi/2) @ o.rotation_euler.to_quaternion()).to_euler()
bar('Pedestal foot',0,0,.045,.65,.32,.09,dark)
bar('Brass support',0,0,.23,.08,.10,.34,gold)
# Crown and suspension ring atop the case.
bar('Winding neck',0,0,1.69,.13,.10,.10,gold)
for i in range(9):bar('Crown knurl',-.08+i*.02,0,1.755,.011,.115,.05,gold)
os.makedirs('public/models',exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('tools/soft-time-clock.blend'))
bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/models/soft-time-clock.glb'),export_format='GLB',export_yup=True)
