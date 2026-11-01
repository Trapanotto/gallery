# Executed by build_wc_monument.py with its Blender helpers available.
sinkstone=material('Sink charcoal veined marble',(.12,.115,.10),.23)
surface(sinkstone,'sink-marble',1)
# A continuous turned stone shell, with a genuinely concave bowl.
sink_before=set(bpy.data.objects)
sx,sz=-24.43,.8
profile=[(.035,.405),(.015,.42),(.035,.43),(.99,.43),(1.04,.425),(1.055,.412),(1.048,.387),(1.00,.345),(.93,.265),(.875,.15),(.86,.045)]
verts=[];faces=[];N=128
for y,r in profile:
 for i in range(N):
  a=2*math.pi*i/N;verts.append(pos(sx+r*math.cos(a),y,sz+r*math.sin(a)))
for j in range(len(profile)-1):
 for i in range(N):faces.append((j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i))
faces.append(tuple(reversed(range(N))));faces.append(tuple((len(profile)-1)*N+i for i in range(N)))
me=bpy.data.meshes.new('Continuous carved marble basin');me.from_pydata(verts,[],faces);me.update()
o=bpy.data.objects.new('Sink carved monolithic basin',me);bpy.context.collection.objects.link(o);finish(o,o.name,sinkstone)
# Cylindrical unwrap keeps the veins continuous around the stone column.
uv=me.uv_layers.new(name='UVMap')
for poly in me.polygons:
 ids=[me.loops[i].vertex_index for i in poly.loop_indices]
 seamcross=any(v%N==0 for v in ids) and any(v%N==N-1 for v in ids)
 for li in poly.loop_indices:
  vi=me.loops[li].vertex_index;j=vi//N;i=vi%N
  uv.data[li].uv=((1 if seamcross and i==0 else i/N)*2.5,profile[j][0]/1.055)
brushed=material('Sink brushed stainless steel',(.43,.42,.385),.27,.95)
rod('Sink drain', (sx,.864,sz),(sx,.873,sz),.048,brushed)
rod('Sink drain shadow',(sx,.858,sz),(sx,.862,sz),.052,seam)
rod('Sink tap column',(sx-.38,.99,sz),(sx-.38,1.64,sz),.029,brushed)
rod('Sink tap control',(sx-.38,1.645,sz),(sx-.38,1.72,sz),.030,brushed)
rod('Sink tap control seam',(sx-.38,1.637,sz),(sx-.38,1.642,sz),.0295,seam)
# Smooth swept metal spout with a downward outlet.
curve=bpy.data.curves.new('Curved tap spout','CURVE');curve.dimensions='3D';curve.resolution_u=24;curve.bevel_depth=.027;curve.bevel_resolution=5
sp=curve.splines.new('BEZIER');sp.bezier_points.add(3)
for bp,xyz in zip(sp.bezier_points,[(sx-.38,1.53,sz),(sx-.20,1.53,sz),(sx-.10,1.49,sz),(sx,1.38,sz)]):
 bp.co=pos(*xyz);bp.handle_left_type='AUTO';bp.handle_right_type='AUTO'
o=bpy.data.objects.new('Sink tap curved spout',curve);bpy.context.collection.objects.link(o);o.data.materials.append(brushed)
bpy.context.view_layer.objects.active=o;o.select_set(True);bpy.ops.object.convert(target='MESH');o.select_set(False)
rod('Sink aerator',(sx,1.374,sz),(sx,1.385,sz),.023,seam)
flow=material('Sink flowing water',(.62,.80,.87),.1)
ps=flow.node_tree.nodes.get('Principled BSDF');ps.inputs['Alpha'].default_value=.48
flow.surface_render_method='DITHERED'
rod('Sink water stream',(sx,.875,sz),(sx,1.374,sz),.009,flow)
for i in range(3):
 bpy.ops.mesh.primitive_torus_add(major_radius=.035+i*.026,minor_radius=.0017,major_segments=48,minor_segments=8,location=pos(sx,.883+i*.001,sz))
 finish(bpy.context.object,'Sink ripple '+str(i),flow)

# Mirror the complete assembly onto the right wall, with the tap facing into the room.
sink_group=bpy.data.objects.new('Sink assembly',None);bpy.context.collection.objects.link(sink_group)
for obj in set(bpy.data.objects)-sink_before:
 if obj!=sink_group:obj.parent=sink_group
sink_group.scale.x=-1;sink_group.location.z=-.015
