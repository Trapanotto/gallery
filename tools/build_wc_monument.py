"""White ceramic WC on a circular stone plinth, modelled in Blender."""
import bpy, math
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
def pos(x,y,z):return(x,-z,y)
def material(name,color,rough=.4,metal=0):
 m=bpy.data.materials.new(name);m.use_nodes=True;p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal;return m
ceramic=material('Glazed white porcelain',(.82,.815,.80),.22)
stone=material('Honed circular limestone',(.65,.61,.54),.45)

plaster=material('Quiet warm mineral plaster',(.56,.55,.51),.9)
floor=material('Grey polished stone',(.18,.18,.17),.26)
steel=material('Chrome flush button',(.7,.71,.72),.14,.92)
seam=material('Seat shadow joint',(.14,.15,.14),.5)
ink=material('Stone inscription',(.045,.046,.04),.9)
paper=material('Soft white paper',(.91,.90,.86),.96)
def surface(m,name,scale):
 im=bpy.data.images.load(str(ROOT/'public/textures'/('wc-'+name+'-v2.webp')));im.pack();nodes=m.node_tree.nodes;n=nodes.new('ShaderNodeTexImage');n.image=im;tex=nodes.new('ShaderNodeTexCoord');mapping=nodes.new('ShaderNodeVectorMath');mapping.operation='SCALE';mapping.inputs[3].default_value=scale;m.node_tree.links.new(tex.outputs['Object'],mapping.inputs[0]);m.node_tree.links.new(mapping.outputs[0],n.inputs['Vector']);n.projection='BOX';n.projection_blend=.18
 m.node_tree.links.new(n.outputs['Color'],nodes.get('Principled BSDF').inputs['Base Color'])
 # Explicit box UVs are assigned before export, so the texture also works in WebGL.
 return im
for m,n,sc in [(paper,'paper',1),(stone,'plinth',1),(floor,'floor',.5),(plaster,'wall',.5)]:surface(m,n,sc)
def finish(o,name,m):
 o.name=name;o.data.materials.append(m)
 for p in o.data.polygons:p.use_smooth=True
 return o
def box(name,x,y,z,w,h,d,m,bevel=.02):
 bpy.ops.mesh.primitive_cube_add(size=1,location=pos(x,y,z));o=bpy.context.object;o.dimensions=(w,d,h);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 if bevel:
  mod=o.modifiers.new('Rounded edges','BEVEL');mod.width=bevel;mod.segments=4;o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
 return finish(o,name,m)
def cylinder(name,r,h,y,m):
 bpy.ops.mesh.primitive_cylinder_add(vertices=128,radius=r,depth=h,location=pos(0,y,0));o=finish(bpy.context.object,name,m);mod=o.modifiers.new('Stone edge bevel','BEVEL');mod.width=.018;mod.segments=3;o.modifiers.new('Weighted normals','WEIGHTED_NORMAL');return o
cylinder('Circular monolithic stone plinth',2.25,.54,.27,stone)
cylinder('Plinth recessed foot',2.20,.018,.018,floor)
base=.54
def shell(name,rings,m):
 vertices=[];faces=[];N=64
 for y,rx,rz,zc in rings:
  for i in range(N):
   a=2*math.pi*i/N;vertices.append(pos(math.cos(a)*rx,y+base,math.sin(a)*rz+zc))
 for j in range(len(rings)-1):
  for i in range(N):a=j*N+i;b=j*N+(i+1)%N;faces.append((a,b,b+N,a+N))
 if name not in ['Seat rim','WC seat ring']:
  faces.append(tuple(reversed(range(N))));faces.append(tuple((len(rings)-1)*N+i for i in range(N)))
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(vertices,[],faces);mesh.update();o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);finish(o,name,m)
 sub=o.modifiers.new('Smooth porcelain profile','SUBSURF');sub.levels=2;sub.render_levels=2
 return o
shell('Sculpted ceramic pedestal foot',[(0,.225,.46,-.14),(.015,.24,.49,-.14),(.035,.24,.49,-.14),(.18,.205,.43,-.15),(.32,.19,.405,-.17),(.34,.21,.43,-.18),(.36,.225,.44,-.18)],ceramic)
shell('Rounded toilet bowl',[(.24,.18,.22,.015),(.3,.24,.30,.045),(.43,.31,.39,.075),(.56,.345,.435,.075),(.605,.346,.435,.075),(.618,.33,.425,.075),(.618,.28,.37,.075),(.56,.265,.34,.075),(.45,.17,.22,.04),(.40,.09,.11,.01)],ceramic)
shell('Ceramic rear flowing support',[(.02,.21,.22,-.40),(.08,.22,.23,-.41),(.22,.19,.19,-.43),(.34,.18,.18,-.46),(.46,.215,.205,-.49),(.55,.25,.23,-.49),(.61,.25,.23,-.49),(.63,.24,.22,-.49)],ceramic)
shell('WC seat ring',[(.638,.337,.427,.075),(.645,.35,.44,.075),(.683,.35,.44,.075),(.697,.333,.423,.075),(.697,.245,.333,.075),(.683,.233,.32,.075),(.645,.233,.32,.075),(.638,.245,.333,.075),(.638,.337,.427,.075)],ceramic)
lid=shell('Closed porcelain seat lid',[(.708,.345,.438,.075),(.717,.35,.445,.075),(.735,.347,.44,.075),(.749,.32,.42,.075)],ceramic)
hinge=bpy.data.objects.new('WC lid pivot',None);bpy.context.collection.objects.link(hinge);hinge.location=pos(0,base+.714,-.34);bpy.context.view_layer.update();lid.parent=hinge;lid.matrix_parent_inverse=hinge.matrix_world.inverted()
for xx in [-.15,.15]:
 o=cylinder('Seat hinge mounting',.038,.023,base+.633,steel);o.location.x=xx;o.location.y=.32
 box('Lid hinge knuckle',xx,base+.702,-.335,.058,.052,.067,ceramic,.015)
water=material('Bowl water',(.28,.43,.47),.08)
w=cylinder('WC water',.13,.005,base+.425,water)
box('Cistern smooth ceramic',0,base+.94,-.60,.52,.56,.32,ceramic,.045)
box('Cistern fitted lid',0,base+1.233,-.60,.54,.045,.34,ceramic,.018)
box('Integrated cistern support deck',0,base+.605,-.48,.50,.10,.50,ceramic,.027)
bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=.032,depth=.009,location=pos(0,base+1.26,-.59));finish(bpy.context.object,'Flush button',steel)
# Fuse the intersecting ceramic sections; retain the actual hollow bowl interior.
bpy.ops.object.select_all(action='DESELECT')
body_names=['Sculpted ceramic pedestal foot','Rounded toilet bowl','Ceramic rear flowing support','Integrated cistern support deck']
for name in body_names:
 o=bpy.data.objects[name];bpy.context.view_layer.objects.active=o;o.select_set(True)
 for mod in list(o.modifiers):bpy.ops.object.modifier_apply(modifier=mod.name)
 o.select_set(False)
for name in body_names:bpy.data.objects[name].select_set(True)
bpy.context.view_layer.objects.active=bpy.data.objects[body_names[0]];bpy.ops.object.join()
o=bpy.context.object;o.name='Continuous sculpted ceramic body'
remesh=o.modifiers.new('Unified porcelain body','REMESH');remesh.mode='VOXEL';remesh.voxel_size=.006;remesh.use_smooth_shade=True;bpy.ops.object.modifier_apply(modifier=remesh.name)
smooth=o.modifiers.new('Soft ceramic transitions','SMOOTH');smooth.factor=1.3;smooth.iterations=5;bpy.ops.object.modifier_apply(modifier=smooth.name)
dec=o.modifiers.new('Web mesh reduction','DECIMATE');dec.ratio=.45;bpy.ops.object.modifier_apply(modifier=dec.name)
for f in o.data.polygons:f.use_smooth=True
bpy.ops.object.select_all(action='DESELECT')
# Freestanding chrome toilet-paper holder, including the hollow roll and hanging sheet.
def rod(name,a,b,r,m):
 av=Vector(pos(*a));bv=Vector(pos(*b));bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=r,depth=(bv-av).length,location=(av+bv)/2);o=bpy.context.object;o.rotation_euler=(bv-av).to_track_quat('Z','Y').to_euler();return finish(o,name,m)
rod('Paper holder weighted foot',(.9,base+.015,.02),(.9,base+.045,.02),.13,steel)
rod('Paper holder upright',(.9,base+.04,.02),(.9,base+1.00,.02),.014,steel)
rod('Paper holder spindle',(.68,base+.94,.02),(.92,base+.94,.02),.011,steel)
verts=[];faces=[];N=128
for xx,rr in [(.7,.072),(.87,.072),(.7,.017),(.87,.017)]:
 for i in range(N):
  a=2*math.pi*i/N;verts.append(pos(xx,base+.94+rr*math.cos(a),.02+rr*math.sin(a)))
for i in range(N):
 j=(i+1)%N
 for a,b,c,d in [(i,j,N+j,N+i),(2*N+i,3*N+i,3*N+j,2*N+j),(i,2*N+i,2*N+j,j),(N+i,N+j,3*N+j,3*N+i)]:faces.append((a,b,c,d))
me=bpy.data.meshes.new('Paper roll mesh');me.from_pydata(verts,[],faces);me.update();o=bpy.data.objects.new('Hollow toilet paper roll',me);bpy.context.collection.objects.link(o);finish(o,o.name,paper)
verts=[];faces=[];rows=[]
for j in range(13):
 a=(math.pi/2)*(j/12);rows.append((base+.94+.073*math.cos(a),.02+.073*math.sin(a)))
for j in range(1,17):rows.append((base+.94-j*.017,.093+.003*math.sin(j*.28)))
for j,(y,z) in enumerate(rows):
 for i in range(9):verts.append(pos(.7+.17*i/8,y,z+.0007*math.sin(i*1.5+j*.4)))
for j in range(len(rows)-1):
 for i in range(8):a=j*9+i;faces.append((a,a+1,a+10,a+9))
me=bpy.data.meshes.new('Continuous tangent tissue');me.from_pydata(verts,[],faces);me.update()
o=bpy.data.objects.new('Hanging paper sheet',me);bpy.context.collection.objects.link(o);finish(o,o.name,paper);o.modifiers.new('Paper thickness','SOLIDIFY').thickness=.0006

# Put the complete exhibit at the centre of the enlarged room.
for obj in list(bpy.data.objects):
 if obj.parent is None:obj.location.y+=21
exec((ROOT/'tools/build_sink.py').read_text(encoding='utf-8-sig'))
# Reference sanctuary palette.
slate=material('Sanctuary split charcoal slate',(.17,.15,.13),.88)
surface(slate,'slate',.3)
bronze=material('Sanctuary brushed bronze',(.32,.19,.075),.29,.72)
rib=material('Sanctuary black ribs',(.012,.011,.009),.7)
glow=material('Sanctuary warm hidden LED',(1,.72,.38),.4)
bs=glow.node_tree.nodes.get('Principled BSDF');bs.inputs['Emission Color'].default_value=(1,.64,.27,1);bs.inputs['Emission Strength'].default_value=5
# Tall gallery chamber with a true open circular roof, matching the reference proportions.
box('Room floor',0,-.10,-21,50.4,.20,50.4,floor,0)
box('Room rear',0,37.5,-46,50,75,.18,slate)
for x in [-25,25]:box('Room side wall',x,37.5,-21,.18,75,50,slate)
for x in [-13.375,13.375]:box('Room entrance return',x,37.5,4,23.25,75,.18,slate)
box('Room entrance lintel',0,39.4,4,3.5,71.2,.18,slate)
box('Entrance threshold',0,-.065,4.5,3.5,.12,1,floor)
# Include each exact rectangular corner in the roof boundary: no diagonal corner gaps.
verts=[];faces=[]
angles=sorted(set([2*math.pi*i/128 for i in range(128)]+[math.atan2(z,x)%(2*math.pi) for x in [-25.1,25.1] for z in [-25.1,25.1]]))
N=len(angles)
for a in angles:
 cx=math.cos(a);sz=math.sin(a);outer=min(25.1/max(abs(cx),1e-6),25.1/max(abs(sz),1e-6))
 for r,y in [(1.6,75),(outer,75),(1.6,75.55)]:verts.append(pos(r*cx,y,-21+r*sz))
for i in range(N):
 j=(i+1)%N;faces.extend([(3*i,3*j,3*j+1,3*i+1),(3*i,3*i+2,3*j+2,3*j)])
me=bpy.data.meshes.new('Open oculus roof');me.from_pydata(verts,[],faces);me.update();o=bpy.data.objects.new('Deep circular daylight opening',me);bpy.context.collection.objects.link(o);finish(o,o.name,plaster)
# Monumental ribbed pilasters and concealed vertical light on the rear and side walls.
for x in [-15,15]:
 box('Sanctuary bronze rear pier',x,37.5,-45.7,3.2,75,.35,bronze,.035)
 for i in range(11):box('Sanctuary rear rib',x-1.3+i*.26,37.5,-45.38,.13,75,.23,rib,.015)
 for edge in [-1.8,1.8]:box('Sanctuary rear light seam',x+edge,37.5,-45.48,.085,75,.035,glow,.008)
for x in [-24.76,24.76]:
 for z in [-37,-15,-3]:
  box('Sanctuary side bronze pier',x,37.5,z,.25,75,1.5,bronze,.025)
  box('Sanctuary side vertical glow',x-(.16 if x>0 else -.16),37.5,z,.035,75,.075,glow,.006)
 box('Sanctuary side floor glow',x,.10,-21,.04,.07,49.6,glow,.005)
box('Sanctuary rear floor glow',0,.1,-45.7,49.6,.07,.04,glow,.005)
# Slim bronze wall sconces with concealed upper and lower apertures.
for x in [-24.55,24.55]:
 for z in [-37,-15,-3]:
  box('Sanctuary wall sconce bronze',x,5.8,z,.32,1.5,.30,bronze,.035)
  for y in [5.03,6.57]:box('Sanctuary wall sconce diffuser',x,y,z,.23,.025,.22,glow,.007)
# Narrow bronze reveals frame the rough stone centre panel.
for x in [-12.9,12.9]:box('Sanctuary central stone bronze reveal',x,37.5,-45.65,.075,75,.12,bronze,.01)
# A bronze halo behind the exhibit; a real open ring, not a flat picture.
bpy.ops.mesh.primitive_torus_add(major_radius=6,minor_radius=.075,major_segments=160,minor_segments=12,location=pos(0,6.15,-45.80),rotation=(math.pi/2,0,0));finish(bpy.context.object,'Sanctuary bronze halo',bronze)
bpy.ops.mesh.primitive_torus_add(major_radius=2.21,minor_radius=.018,major_segments=160,minor_segments=8,location=pos(0,.045,-21));finish(bpy.context.object,'Sanctuary plinth underglow',glow)
box('Sink overhead lamp housing',24.54,2.65,.8,.42,.075,.65,steel,.015)
lamp=material('Sink lamp warm diffuser',(1,.83,.60),.5)
lamp.node_tree.nodes.get('Principled BSDF').inputs['Emission Color'].default_value=(1,.83,.60,1)
lamp.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value=4
box('Sink overhead lamp diffuser',24.54,2.605,.8,.36,.015,.58,lamp,.006)
# A single hinged entrance door, animated by the gallery runtime.
for x in [-1.25,1.25]:box('Door wall infill',x,1.9,4,1,3.8,.18,plaster)
box('Door head infill',0,3.28,4,1.5,1.04,.18,plaster)
pivot=bpy.data.objects.new('WC door pivot',None);bpy.context.collection.objects.link(pivot);pivot.location=pos(-.75,0,4.02);bpy.context.view_layer.update()
parts=[]
parts.append(box('WC door leaf',0,1.38,4.02,1.49,2.75,.16,plaster,.015))
for zz in [3.92,4.12]:parts.append(box('WC door handle',.51,1.18,zz,.26,.065,.075,steel,.012))
for label,zz,rot in [('WC',4.101,math.pi/2)]:
 c=bpy.data.curves.new('Door label','FONT');c.body=label;c.align_x='CENTER';c.size=.19;c.extrude=.001;o=bpy.data.objects.new('WC door sign',c);bpy.context.collection.objects.link(o);o.location=pos(0,3.02,zz);o.rotation_euler=(rot,0,0);o.data.materials.append(ink)
for x in [-.78,.78]:box('Door rebated stop',x,1.4,3.92,.12,2.8,.10,plaster,.002)
box('Door top rebated stop',0,2.79,3.92,1.65,.12,.10,plaster,.002)
for o in parts:o.parent=pivot;o.matrix_parent_inverse=pivot.matrix_world.inverted()
# Bake conventional UV coordinates for the packed tile textures.
for o in list(bpy.data.objects):
 if o.type=='MESH' and o.data.materials and o.data.materials[0] in [stone,floor,plaster,paper,slate]:
  bpy.context.view_layer.objects.active=o;o.select_set(True)
  bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.uv.smart_project(island_margin=.02);bpy.ops.object.mode_set(mode='OBJECT');o.select_set(False)
for m in [stone,floor,plaster,sinkstone,paper,slate]:
 for n in m.node_tree.nodes:
  if n.type=='TEX_IMAGE':
   for link in list(n.inputs['Vector'].links):m.node_tree.links.remove(link)
   n.projection='FLAT'
bpy.ops.object.select_all(action='SELECT')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'tools/wc-monument.blend'))
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/wc-monument.glb'),export_format='GLB',use_selection=True,export_apply=True)
# Review render, kept with the Blender source.
def light(name,xyz,target,power,size):
 d=bpy.data.lights.new(name,'AREA');d.energy=power;d.shape='DISK';d.size=size;o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o);o.location=pos(*xyz);o.rotation_euler=(Vector(pos(*target))-o.location).to_track_quat('-Z','Y').to_euler()
# Side reference review at the actual exhibit position, with the lid opened.
hinge.rotation_euler.x=-math.radians(98)
light('Large softbox',(3,5,-26),(0,1,-29),900,4);light('Rim softbox',(-3,3,-31),(0,1,-29),700,3)
bpy.ops.object.camera_add(location=pos(3.6,1.65,-28.8));cam=bpy.context.object;cam.rotation_euler=(Vector(pos(0,1.18,-29.12))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=2.05;bpy.context.scene.camera=cam
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=32;scene.cycles.use_denoising=True;scene.render.resolution_x=1000;scene.render.resolution_y=1000;scene.render.resolution_percentage=100;scene.world.color=(.15,.15,.15);scene.render.filepath=str(ROOT/'tools/wc-monument-preview.png');bpy.ops.render.render(write_still=True)
