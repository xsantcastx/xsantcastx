"""Render one Poly Haven glTF (CC0) as a lit cut-out: python render_model.py <name> <turn in degrees> <out.png>. Models in /tmp/ph/<name>/."""
import bpy,sys,math,os
from mathutils import Vector
name,rot,out=sys.argv[-3],float(sys.argv[-2]),sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f'/tmp/ph/{name}/{name}.gltf')
obs=[o for o in bpy.data.objects if o.type=='MESH']
pts=[o.matrix_world@Vector(c) for o in obs for c in o.bound_box]
lo=Vector([min(p[i] for p in pts) for i in range(3)]);hi=Vector([max(p[i] for p in pts) for i in range(3)]);c=(lo+hi)/2;s=max(hi-lo)
print(name,hi-lo)
a=math.radians(rot);cam=bpy.data.objects.new('c',bpy.data.cameras.new('c'));bpy.context.collection.objects.link(cam)
cam.data.type='ORTHO';cam.data.ortho_scale=s*1.1;cam.location=c+Vector((math.sin(a)*4*s,-math.cos(a)*4*s,0.3*s));cam.rotation_euler=(c-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.clip_end=100*s
bpy.context.scene.camera=cam
def L(az,el,e,col,sz=0.05):
    l=bpy.data.objects.new('l',bpy.data.lights.new('l','SUN'));l.data.energy=e;l.data.color=col;l.data.angle=sz;b=a+math.radians(az);el=math.radians(el)
    d=Vector((math.sin(b)*math.cos(el),-math.cos(b)*math.cos(el),math.sin(el)));l.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler();bpy.context.collection.objects.link(l)
L(-50,50,4.5,(1,.95,.88));L(120,20,3,(.6,.7,1));L(20,10,.5,(1,.8,.6))
w=bpy.data.worlds.new('w');bpy.context.scene.world=w;w.use_nodes=True;w.node_tree.nodes['Background'].inputs[1].default_value=.15 if 'Background' in w.node_tree.nodes else 0
r=bpy.context.scene.render;r.engine='CYCLES';bpy.context.scene.cycles.samples=24;bpy.context.scene.cycles.use_denoising=True;r.film_transparent=True;r.resolution_x=r.resolution_y=int(os.environ.get('RES',600));r.filepath=out;r.image_settings.file_format='PNG'
bpy.ops.render.render(write_still=True)
