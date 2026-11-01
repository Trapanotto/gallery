import bpy,math
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'tools/wc-monument.blend'))
def pos(x,y,z):return(x,-z,y)
hinge=bpy.data.objects['WC lid pivot']
# Review render, kept with the Blender source.
def light(name,xyz,target,power,size):
 d=bpy.data.lights.new(name,'AREA');d.energy=power;d.shape='DISK';d.size=size;o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o);o.location=pos(*xyz);o.rotation_euler=(Vector(pos(*target))-o.location).to_track_quat('-Z','Y').to_euler()
# Side reference review at the actual exhibit position, with the lid opened.
hinge.rotation_euler.x=-math.radians(98)
light('Large softbox',(3,5,-26),(0,1,-29),900,4);light('Rim softbox',(-3,3,-31),(0,1,-29),700,3)
bpy.ops.object.camera_add(location=pos(3.6,1.65,-28.8));cam=bpy.context.object;cam.rotation_euler=(Vector(pos(0,1.18,-29.12))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=2.05;bpy.context.scene.camera=cam
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=12;scene.cycles.use_denoising=True;scene.render.resolution_x=1000;scene.render.resolution_y=1000;scene.render.resolution_percentage=100;scene.world.color=(.15,.15,.15);scene.render.filepath=str(ROOT/'tools/wc-monument-preview.png');bpy.ops.render.render(write_still=True)
