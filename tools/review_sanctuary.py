import bpy,math
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'tools/wc-monument.blend'))
def pos(x,y,z):return (x,-z,y)
def light(x,y,z,power,size,target):
 d=bpy.data.lights.new('Review softbox','AREA');d.energy=power;d.shape='DISK';d.size=size;o=bpy.data.objects.new('Review softbox',d);bpy.context.collection.objects.link(o);o.location=pos(x,y,z);o.rotation_euler=(Vector(pos(*target))-o.location).to_track_quat('-Z','Y').to_euler()
light(0,15,-21,2400,4,(0,0,-21))
for x in [-18,18]:light(x,14,-42,4500,8,(x,15,-46))
light(0,5,0,1200,12,(0,5,-30))
bpy.ops.object.camera_add(location=pos(0,2.2,2));cam=bpy.context.object;cam.rotation_euler=(Vector(pos(0,9,-32))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=21;bpy.context.scene.camera=cam
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=12;scene.cycles.use_denoising=True;scene.render.resolution_x=1100;scene.render.resolution_y=750;scene.render.resolution_percentage=100;scene.world.color=(.025,.025,.025);scene.render.filepath=str(ROOT/'tools/sanctuary-preview.png');bpy.ops.render.render(write_still=True)
