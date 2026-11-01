import bpy, math, random, os, json
import numpy as np
from mathutils import Vector
random.seed(41)
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT=os.path.join(ROOT,'public','models'); os.makedirs(OUT,exist_ok=True)
TEXTURES=os.path.join(ROOT,'tools','textures');os.makedirs(TEXTURES,exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
# Coordinates are expressed in the website's Y-up system.
def pos(v): return (v[0],-v[2],v[1])
def image(name, rgb):
 h,w,_=rgb.shape; im=bpy.data.images.new(name,width=w,height=h,alpha=False)
 rgba=np.ones((h,w,4),dtype=np.float32);rgba[:,:,:3]=np.clip(rgb,0,1)
 im.pixels.foreach_set(rgba.ravel());im.filepath_raw=os.path.join(TEXTURES,name+'.png');im.file_format='PNG';im.save();return im
N=1024; y,x=np.mgrid[0:N,0:N].astype(float)/N
rng=np.random.default_rng(41)
cloud=np.zeros((N,N))
for f,a in [(2,.5),(5,.23),(13,.12),(31,.07),(79,.035)]:
 cloud+=a*np.sin(2*math.pi*(x*f+y*round(f*.61))+np.sin(2*math.pi*y*f)*1.5)*np.cos(2*math.pi*(y*round(f*.67)+x))
vein=np.exp(-np.abs(np.sin(2*math.pi*(x*2+y)+cloud*3.8))*65)
fine=np.exp(-np.abs(np.sin(2*math.pi*(x*6-y*3)+cloud*6))*110)
noise=rng.random((N,N))-.5
textures={}
for name,base,veincol in [('ivory',(.70,.64,.53),(-.12,-.105,-.085)),('graphite',(.018,.023,.032),(.23,.225,.21)),('greige',(.34,.32,.285),(.12,.115,.105))]:
 rgb=np.ones((N,N,3))*base
 rgb+=cloud[:,:,None]*(.024 if name!='graphite' else .004)
 rgb+=vein[:,:,None]*np.array(veincol)+fine[:,:,None]*np.array(veincol)*.3+noise[:,:,None]*.018
 textures[name]=image(name+'-marble-basecolor',rgb)
rough=image('stone-roughness',np.repeat((.24+cloud*.07+noise*.04)[:,:,None],3,axis=2))
height=cloud*.04+vein*.008
ny=(np.roll(height,-1,axis=0)-np.roll(height,1,axis=0))*.5;nx=(np.roll(height,-1,axis=1)-np.roll(height,1,axis=1))*.5; normal=np.stack((-nx*35,-ny*35,np.ones_like(nx)),axis=2);normal/=np.linalg.norm(normal,axis=2)[:,:,None]
normal=image('stone-normal',normal*.5+.5);normal.colorspace_settings.name='Non-Color';rough.colorspace_settings.name='Non-Color'
# Wide, staggered oak boards: restrained grain and narrow recessed joints.
board=np.floor(x*12)
u=np.mod(x*12,1)
v=np.mod(y*2+np.mod(board,3)/3,1)
phase=board*2.399
warp=np.sin(2*math.pi*y*2+phase)*.08+np.sin(2*math.pi*y*4+phase)*.025
grain=np.sin(2*math.pi*(u*7+warp))*.006+np.sin(2*math.pi*(u*19+warp*2))*.003
variation=np.sin(phase)*.018+np.cos(phase*2)*.008
joint=(u<.012)|(u>.988)|(v<.003)|(v>.997)
rgb=np.array([.43,.32,.215])[None,None,:]+(grain+variation)[:,:,None]
rgb=np.where(joint[:,:,None],rgb*.72,rgb)
textures['oak']=image('oak-basecolor',rgb)

def mat(name,color,metal=0,roughness=.4,texture=None,emission=0):
 m=bpy.data.materials.new(name);m.use_nodes=True;n=m.node_tree.nodes;p=n.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Metallic'].default_value=metal;p.inputs['Roughness'].default_value=roughness
 if texture:
  t=n.new('ShaderNodeTexImage');t.image=textures[texture];m.node_tree.links.new(t.outputs['Color'],p.inputs['Base Color'])
  r=n.new('ShaderNodeTexImage');r.image=rough;m.node_tree.links.new(r.outputs['Color'],p.inputs['Roughness'])
  t=n.new('ShaderNodeTexImage');t.image=normal;nm=n.new('ShaderNodeNormalMap');nm.inputs['Strength'].default_value=.25;m.node_tree.links.new(t.outputs['Color'],nm.inputs['Color']);m.node_tree.links.new(nm.outputs['Normal'],p.inputs['Normal'])
 if emission:
  p.inputs['Emission Color'].default_value=(*color,1);p.inputs['Emission Strength'].default_value=emission
 if texture=='oak':
  for socket in [p.inputs['Roughness'],p.inputs['Normal']]:
   for link in list(socket.links):m.node_tree.links.remove(link)
  p.inputs['Roughness'].default_value=.26
 return m
ivory=mat('Honed ivory marble',(1,1,1),.08,.23,'ivory');black=mat('Polished midnight marble',(1,1,1),.13,.18,'graphite');greige=mat('Silver taupe limestone',(1,1,1),.08,.25,'greige')
oak=mat('Natural smoked oak',(1,1,1),0,.4,'oak');panel=mat('Graphite anodized wall',(.027,.026,.024),.28,.38);brass=mat('Brushed champagne brass',(.52,.32,.12),.82,.24)
plaster=mat('Warm mineral plaster',(.7,.65,.55),0,.85);dark=mat('Dark gallery mineral plaster',(.012,.017,.025),.04,.7);ceiling=mat('Bronze ceiling',(.19,.16,.12),.3,.53)
warm=mat('Warm LED 2700K',(1,.69,.32),0,.3,emission=5);cool=mat('Ice LED 5500K',(.52,.71,1),0,.3,emission=4)
leaf=mat('Olive foliage',(.12,.16,.065),0,.78);bark=mat('Olive bark',(.13,.10,.055),0,.9)
objects=[]
def finish(o,name,m):
 o.name=name;o.data.materials.append(m);objects.append(o);return o
def cube(name,loc,size,m,bevel=.025):
 bpy.ops.mesh.primitive_cube_add(size=1,location=pos(loc));o=bpy.context.object;o.dimensions=(size[0],size[2],size[1]);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 if bevel:
  mod=o.modifiers.new('Machined edges','BEVEL');mod.width=bevel;mod.segments=2
  o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
 # World-scaled box UVs keep the stone veins consistent.
 for poly in o.data.polygons:
  axis=max(range(3),key=lambda k:abs(poly.normal[k]));axes=[k for k in range(3) if k!=axis]
  for li in poly.loop_indices:
   v=o.data.vertices[o.data.loops[li].vertex_index].co+o.location
   o.data.uv_layers.active.data[li].uv=(v[axes[0]]/4+.5,v[axes[1]]/4+.5)
 return finish(o,name,m)
def curve(name,points,radius,m):
 c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.bevel_depth=radius;c.bevel_resolution=2;s=c.splines.new('POLY');s.points.add(len(points)-1)
 for p,v in zip(s.points,points):p.co=(*pos(v),1)
 o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);finish(o,name,m);return o
def text(name,body,loc,size,m):
 c=bpy.data.curves.new(name,'FONT');c.body=body;c.align_x='CENTER';c.size=size;c.extrude=.001;c.space_character=1.05
 c.font=serif if name.startswith('Title') else sans
 o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);o.location=pos(loc);o.rotation_euler=(math.pi/2,0,0);finish(o,name,m);return o
serif=bpy.data.fonts.load('C:/Windows/Fonts/georgia.ttf');sans=bpy.data.fonts.load('C:/Windows/Fonts/arial.ttf')
def light(name,loc,target,power,color,size=3):
 d=bpy.data.lights.new(name,'AREA');d.energy=power;d.color=color;d.shape='DISK';d.size=size;o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o);o.location=pos(loc);o.rotation_euler=(Vector(pos(target))-o.location).to_track_quat('-Z','Y').to_euler();return o
def export(name,subset):
 bpy.ops.object.select_all(action='DESELECT')
 for o in subset:o.select_set(True)
 bpy.ops.export_scene.gltf(filepath=os.path.join(OUT,name+'.glb'),export_format='GLB',use_selection=True,export_apply=True,export_extras=True,export_lights=False)
# Foyer envelope, aligned to the existing walkable collision plan.
cube('Foyer floor',(0,-.13,2),(44,.22,24),greige)
cube('Foyer ceiling',(0,6.05,2),(44,.18,24),ceiling)
cube('Left ivory return',(-22,3,2),(.24,6,24),ivory);cube('Right marble return',(22,3,2),(.24,6,24),black)
cube('Left solid skirting',(-21.82,.08,2),(.18,.24,24),ivory,.008)
cube('Right solid skirting',(21.82,.08,2),(.18,.24,24),black,.008)
cube('Rear wall',(0,3,14),(44,6,.2),panel)
for x0,w in [(-18,8),(0,20),(18,8)]:
 cube('Front wall backing',(x0,3,-10),(w,6,.22),panel)
 for dx in np.arange(-w/2+1.25,w/2,2.5):cube('Individual stone wall panel',(x0+dx,3,-9.86),(2.48,5.96,.08),ivory if x0<0 else panel,.012)
 cube('Continuous top cove',(x0,5.88,-9.66),(w,.085,.09),warm,.006)
 cube('Recessed plinth light',(x0,.15,-9.60),(w,.09,.10),warm,.006)
# Swept floor inlays with stone UV coordinates.
for side in [-1,1]:
 pts=[]
 for t in np.linspace(0,1,96):
  xx=(1-t)**3*3+3*(1-t)**2*t*(-1)+3*(1-t)*t*t*0+t**3*10
  zz=(1-t)**3*13.9+3*(1-t)**2*t*6+3*(1-t)*t*t*(-3)+t**3*(-9.7)
  pts.append((side*xx,.001,zz))
 verts=[pos((side*21.85,.001,13.9))]+[pos(p) for p in pts]+[pos((side*21.85,.001,-9.7))]
 mesh=bpy.data.meshes.new('Inlay mesh');mesh.from_pydata(verts,[],[list(range(len(verts)))]);mesh.update();o=bpy.data.objects.new('Curved ivory inlay' if side<0 else 'Curved black inlay',mesh);bpy.context.collection.objects.link(o);finish(o,o.name,ivory if side<0 else black)
 uv=mesh.uv_layers.new()
 for p in mesh.polygons:
  for li in p.loop_indices:
   v=mesh.vertices[mesh.loops[li].vertex_index].co;uv.data[li].uv=(v.x/6,v.y/6)
 curve('Brass floor ribbon',pts,.035,brass)
 # Continuous stone surface; no floating slab-joint strips.
# Signage, center flutes, recessed portals.
for x0 in np.linspace(-.72,.72,7):
 cube('Vertical brass flute',(float(x0),3,-9.60),(.075,5.93,.22),brass,.015)
 cube('Flute backlight',(float(x0)+.105,3,-9.53),(.065,5.65,.06),warm,.003)
for side in [-1,1]:
 x0=side*12;m=ivory if side<0 else black;led=warm if side<0 else cool
 cube('Plaque mount',(side*5,3.42,-9.64),(6.86,2.18,.14),brass if side<0 else panel)
 cube('Marble name plaque',(side*5,3.42,-9.53),(6.7,2.04,.08),m,.018)
 text('Title '+str(side),'Helvetia' if side<0 else 'Oneiric',(side*5,3.40,-9.46),1.03,panel if side<0 else plaster)
 text('Subtitle '+str(side),'Schweizer Kunst · Heller Flügel' if side<0 else 'Surreale Kunst · Dunkler Flügel',(side*5,2.90,-9.45),.34,panel if side<0 else plaster)
 # No sub-pixel light strip beneath the plaque frame.
 curve('Wayfinding arrow',[(side*8.92,3.42,-9.43),(side*9.35,3.42,-9.43)],.018,led)
 curve('Arrow head',[(side*9,3.78,-9.43),(side*9.36,3.42,-9.43),(side*9,3.06,-9.43)],.018,led)
 for edge in [-1,1]:
  cube('Portal stone jamb',(x0+edge*2.06,3,-9.80),(.25,6,.48),m)
  cube('Portal brass trim',(x0+edge*1.92,3,-9.51),(.025,5.94,.08),brass)
  cube('Portal linear light',(x0+edge*1.86,3,-9.50),(.062,5.93,.045),led,.006)
 cube('Portal lintel',(x0,5.47,-9.80),(3.8,1.06,.40),m)
 cube('Portal lintel light',(x0,5.96,-9.51),(3.76,.04,.04),led,.005)
 # Flat, legible lettering inlaid in the floor.
 ft=text('Floor text '+str(side),'H E L V E T I A' if side<0 else 'O N E I R I C',(side*3.85,.023,4.6),.50,brass);ft.rotation_euler=(0,0,0)
 curve('Floor underline',[(side*3.85-1.85,.024,5.25),(side*3.85+1.85,.024,5.25)],.013,brass)
 # Flush, solid brass inlay: broad shaft and a filled chevron head.
 arrow=[(-.14,.65),(.14,.65),(.14,-.20),(.60,-.20),(0,-.88),(-.60,-.20),(-.14,-.20)]
 angle=side*math.atan2(12-4.45,2.9+9.8)
 verts=[]
 for ax,az in arrow:
  rx=ax*math.cos(angle)-az*math.sin(angle)
  rz=ax*math.sin(angle)+az*math.cos(angle)
  verts.append(pos((side*4.45+rx*1.2,.025,2.9+rz*1.2)))
 mesh=bpy.data.meshes.new('Solid arrow inlay');mesh.from_pydata(verts,[],[list(range(len(verts)))]);mesh.update()
 o=bpy.data.objects.new('Floor arrow',mesh);bpy.context.collection.objects.link(o);finish(o,'Floor arrow',brass)

 # Olive sapling on a veined stone pedestal.
 tx=side*15.4;cube('Planter pedestal',(tx,.69,-8.6),(1.05,1.38,1.05),m)
 cube('Planter brass rim',(tx,1.42,-8.6),(.83,.06,.83),brass)
 curve('Olive trunk',[(tx,1.45,-8.6),(tx+.06,2.3,-8.6),(tx-.06,3,-8.55)],.045,bark)
 for k in range(54):
  a=random.random()*math.tau;h=random.uniform(2.05,3.6);r=random.uniform(.3,.8);ex=tx+math.cos(a)*r;ez=-8.6+math.sin(a)*r
  curve('Olive twig',[(tx,1.8+(h-2)*.5,-8.6),(ex,h,ez)],.012,bark)
  for j in range(6):
   bpy.ops.mesh.primitive_uv_sphere_add(segments=6,ring_count=3,radius=1,location=pos((ex+random.uniform(-.14,.14),h+random.uniform(-.12,.12),ez+random.uniform(-.14,.14))))
   o=bpy.context.object;o.scale=(.032,.10,.015);o.rotation_euler=(random.random()*3,random.random()*3,a);finish(o,'Olive leaf',leaf)
 light('Portal bounce',(x0,4.5,-8),(x0,1,-4),800,(1,.78,.49) if side<0 else (.60,.76,1),3)
 light('Sign wall wash',(side*5,5.75,-8.9),(side*5,2.5,-9.7),220,(1,.75,.42) if side<0 else (.67,.8,1),4)
cube('Sculpture marble plinth',(0,.59,-8.55),(6.35,1.06,1.55),black,.025)
cube('Floating plinth underlight',(0,.07,-8.55),(6.15,.04,1.4),warm,.008)
# One continuous, grounded mineral: tall broken shoulder at left, low toe at right.
from mathutils import noise as mineral_noise
rockmat=mat('Obsidian mineral body',(.014,.016,.018),.28,.48)
mineral_mats=[rockmat,mat('Mineral charcoal fracture',(.026,.025,.022),.32,.43),mat('Mineral bronze seam',(.19,.105,.032),.68,.36)]
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4,radius=1)
o=bpy.context.object;o.name='Reference mineral monolith'
for v in o.data.vertices:
 q=v.co.copy(); n=mineral_noise.noise_vector(q*2.5)
 x=q.x*1.02
 # The crown leans left; the right flank slopes into a broad low foot.
 height=(q.z+1)*.5
 z=height*(1.30-.43*max(q.x,0))
 x-=.26*height*height
 v.co=(x+n.x*.095,q.y*(.48+.09*height)+n.y*.065,max(0,z+n.z*.075))
# Collapse fine triangles into irregular geological fracture planes.
dec=o.modifiers.new('Broad irregular fractures','DECIMATE');dec.ratio=.12
bpy.context.view_layer.objects.active=o;bpy.ops.object.modifier_apply(modifier=dec.name)
lowest=min(v.co.z for v in o.data.vertices)
for v in o.data.vertices:v.co.z=max(0,v.co.z-lowest)
o.location=pos((0,1.12,-8.55))
finish(o,'Reference mineral monolith',rockmat)
for m in mineral_mats[1:]:o.data.materials.append(m)
for face in o.data.polygons:
 c=face.center
 seam=abs(math.sin(c.x*9+c.z*7+mineral_noise.noise(c*4)*2))
 face.material_index=2 if seam<.10 else (1 if mineral_noise.noise(c*6)>.12 else 0)
 face.use_smooth=False
light('Sculpture spotlight',(0,5.5,-6),(0,1.5,-8.5),450,(1,.7,.35),1.3)
for sx in [-17,17]:
 cube('Recessed ceiling track',(sx,5.94,2),(.07,.045,23),panel,.005)
 for z in [-6,0,6,12]:cube('Ceiling luminaire',(sx,5.91,z),(.12,.025,.40),warm,.004)
light('Foyer soft ceiling',(0,5.8,3),(0,0,0),2200,(1,.83,.64),16)
foyer=list(objects)
for o in foyer:
 o.location.z*=1.2; o.scale.z*=1.2
export('foyer',foyer)
# Gallery shells: reusable Blender assets instantiated ten times per wing.
for wing in ['helvetia','oneiric']:
 start=len(objects);is_dark=wing=='oneiric';wall=dark if is_dark else plaster;led=cool if is_dark else warm
 # Shift construction temporarily into a hidden faraway working collection? Export only this subset.
 cube(wing+' floor',(0,-.12,0),(16,.2,20),black if is_dark else oak)
 cube(wing+' ceiling',(0,5.08,0),(16,.16,20),dark if is_dark else plaster)
 for sx in [-8,8]:cube(wing+' side wall',(sx,2.5,0),(.3,5,20),wall)
 for sx in [-5.1,5.1]:cube(wing+' dividing wall',(sx,2.5,-10),(5.8,5,.3),wall)
 cube('Door lintel',(0,4.3,-10),(4.4,1.4,.3),wall)
 for sx in [-7.80,7.80]:
  cube('Gallery brass skirting',(sx,.07,0),(.03,.08,19.8),brass,.006)
  cube('Gallery floor light',(sx*.993,.16,0),(.09,.085,19.8),led,.004)
  cube('Gallery ceiling cove',(sx,4.94,0),(.04,.035,19.8),led,.004)
 for sx in [-5.4,5.4]:
  cube('Lighting track',(sx,4.77,0),(.055,.065,19),panel,.008)
  for j in range(5):
   z=7-j*3.6;housing=cube('Picture spotlight housing',(sx,4.63,z),(.22,.19,.35),panel,.035)
   lens=cube('Picture spotlight lens',(sx,4.52,z),(.14,.012,.22),warm,.015)
   pivot=Vector(pos((sx,4.63,z)))
   direction=Vector(pos((math.copysign(7.68,sx),2.3,z)))-pivot
   rotation=Vector((0,0,-1)).rotation_difference(direction.normalized())
   for part in [housing,lens]:
    part.location=pivot+rotation@(part.location-pivot)
    part.rotation_mode='QUATERNION';part.rotation_quaternion=rotation
 cube('Gallery bench',(0,.62,-1),(3.8,.20,1.1),black if is_dark else oak,.065)
 for sx in [-1.4,1.4]:cube('Bench leg',(sx,.28,-1),(.11,.56,.85),brass if is_dark else panel,.014)
 for side in [-1,1]:
  for j in range(5):
   z=7-j*3.6
   # Painting planes remain interactive in the website; Blender supplies layered frames.
   cube('Art backboard',(side*7.8,2.3,z),(.15,2.25,2.25),panel,.02)
   for dy in [-1.105,1.105]:cube('Frame horizontal',(side*7.68,2.3+dy,z),(.13,.065,2.26),brass if is_dark else panel,.01)
   for dz in [-1.105,1.105]:cube('Frame vertical',(side*7.68,2.3,z+dz),(.13,2.25,.065),brass if is_dark else panel,.01)
 export(wing+'-gallery',objects[start:])
 # Remove gallery objects from the render, since both were authored at local origin.
 for o in objects[start:]:o.hide_render=True
# Preview the foyer with the first two gallery modules and the actual paintings.
for side,wing in [(-1,'helvetia'),(1,'oneiric')]:
 before=set(bpy.data.objects);bpy.ops.import_scene.gltf(filepath=os.path.join(OUT,wing+'-gallery.glb'))
 for o in set(bpy.data.objects)-before:
  if o.parent is None:o.location+=Vector(pos((side*12,0,-20)))
 for j in range(3):
  path=os.path.join(ROOT,'public','art',str(j)+'-0.webp') if side<0 else os.path.join(ROOT,'public','art','oneiric','painting-%03d.webp'%(j+1))
  if os.path.exists(path):
   m=mat('Preview painting'+str(side)+str(j),(1,1,1),0,.8);p=m.node_tree.nodes.get('Principled BSDF');im=m.node_tree.nodes.new('ShaderNodeTexImage');im.image=bpy.data.images.load(path);m.node_tree.links.new(im.outputs['Color'],p.inputs['Base Color'])
   # Artwork on the outer wall, visible through each portal.
   o=cube('Preview art',(side*19.65,2.3,-13-j*3.6),(.03,2,2),m,0)
 light('Gallery illumination',(side*12,4.6,-15),(side*19,2,-16),1800,(1,.84,.62) if side<0 else (.8,.86,1),6)
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.use_denoising=True
scene.world.color=(.09,.09,.09)
bpy.ops.object.camera_add(location=pos((0,2.8,11)));cam=bpy.context.object;cam.rotation_euler=(Vector(pos((0,.9,-10)))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=24;scene.camera=cam
scene.render.resolution_x=1200;scene.render.resolution_y=800;scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT,'tools','trapanotto-museum.blend'))
scene.render.filepath=os.path.join(ROOT,'tools','blender-reference-render.png');bpy.ops.render.render(write_still=True)
print('MUSEUM ASSETS COMPLETE',flush=True)
