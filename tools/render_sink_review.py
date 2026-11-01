import bpy
from mathutils import Vector
from pathlib import Path
root=Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(root/'tools/wc-monument.blend'))
def pos(x,y,z):return (x,-z,y)
for xyz,power,size in [((-2,3,2),450,3),((-4,2,-1),120,2)]:
 d=bpy.data.lights.new('Review light','AREA');d.energy=power;d.size=size;o=bpy.data.objects.new('Review light',d);bpy.context.collection.objects.link(o);o.location=pos(*xyz);o.rotation_euler=(Vector(pos(-4,1,1))-o.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=pos(-2.1,1.9,2.8));cam=bpy.context.object;cam.rotation_euler=(Vector(pos(-4.05,.95,1))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=48
sc=bpy.context.scene;sc.camera=cam;sc.render.engine='CYCLES';sc.cycles.samples=20;sc.cycles.use_denoising=True;sc.render.resolution_x=700;sc.render.resolution_y=900;sc.render.resolution_percentage=100;sc.world.color=(.15,.15,.15);sc.render.filepath=str(root/'tools/sink-review.png');bpy.ops.render.render(write_still=True)
