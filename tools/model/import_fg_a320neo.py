# Converts the FlightGear A320 family exterior (https://github.com/legoboyvdlp/A320-family, GPL-2.0, by Josh Davidson,
# Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran) into the sim's A320neo model:
#   python3 tools/model/import_fg_a320neo.py <path to A320-family checkout>  ->  assets/models/a320neo.glb
# Takes the fuselage/wings/tail/gear (A320-216.ac) and the CFM LEAP-1A engines (CFMLEAP1A.ac), keeps the sharklets
# (not the older wingtip fences), groups the landing-gear parts under hinge nodes (from the model's own gear animation
# axes in fuselage.xml), and repaints the textures in an original livery (repaint_fg.py) - no airline or maker marks.
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ac3d import read_ac

FG = sys.argv[-1] if len(sys.argv) > 1 and os.path.isdir(sys.argv[-1]) else '/home/claude/legoboyvdlp/a320-family'
RES = os.path.join(FG, 'Models', 'Fuselage', 'res')
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TEXDIR = '/tmp/a320fg'; os.makedirs(TEXDIR, exist_ok=True)
NGX, GY = -13.655, -4.39       # nose wheel axle (fore-aft) and the ground, in the model's own frame
def sim(p):                     # FlightGear .ac (x aft, y up, z left) -> sim (x right, y up, z aft; origin under the nose wheel)
    return (-p[2], p[1] - GY, p[0] - NGX)
B = lambda x, y, z: (x, -z, y)  # sim -> Blender (the glTF export turns Blender z-up back into y-up)
SKIP = ('WingtipFence', 'ULD45', 'NurbsPath')
NOSE_GEAR = {'NLGFitting', 'NLGFitting.Placards', 'NLGFittingLower', 'NLGFittingLower.Placards', 'NLGFittingPanel', 'NLGSlidingTubeAxle', 'NLGWheels', 'NLGTorqueLink1', 'NLGTorqueLink2', 'NLGDragStrutAssembly1', 'NLGDragStrutAssembly2', 'NLGLockStay1', 'NLGLockStay2'}
def main_gear(side): return {f'MLGFitting{side}', f'MLGFitting{side}.Placards', f'MLGWheels{side}', f'MLGCables{side}1', f'MLGCables{side}2', f'MLGSlidingTubeAxle{side}', f'SideStay{side}2', f'MLGTorqueLink{side}1', f'MLGTorqueLink{side}2', f'MLGSlaveLink{side}1', f'MLGSlaveLink{side}2', f'MLGWingDoor{side}1', f'MLGWingDoor{side}1.Inner'}
GEAR_OTHER = ('SideStay', 'MLGLockStay', 'MLGLockstayActuator', 'NLGLockStay', 'GearLDoorActuator')   # linkages: hidden while the gear is away

bpy.ops.wm.read_factory_settings(use_empty=True)
REPAINT = {f: os.path.join(TEXDIR, f) for f in ('Fuse-Main.png', 'engine-leap1a.png')}
def tex_path(t):
    if t in REPAINT and os.path.exists(REPAINT[t]): return REPAINT[t]
    return os.path.join(RES, t)
MATS = {}
def material(acm, tex):
    key = (acm['name'], tex)
    if key in MATS: return MATS[key]
    m = bpy.data.materials.new(acm['name'] + ('@' + tex if tex else '')); m.use_nodes = True; bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*acm['rgb'], 1); bs.inputs['Roughness'].default_value = 0.45
    if 'glass' in acm['name']:
        bs.inputs['Roughness'].default_value = 0.05; bs.inputs['Alpha'].default_value = 0.35 if acm['name'] == 'glass' else 0.8
        if acm['name'] != 'glass': bs.inputs['Emission Color'].default_value = (*acm['rgb'], 1); bs.inputs['Emission Strength'].default_value = 3.0
    if tex:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(tex_path(tex)); m.node_tree.links.new(t.outputs['Color'], bs.inputs['Base Color'])
        if tex != 'Fuse-Main.png' and t.image.size[0] > 2048: t.image.scale(2048, 2048)   # gear and small parts: 2k is plenty
        bs.inputs['Base Color'].default_value = (1, 1, 1, 1)
    MATS[key] = m; return m

def pivot(name, p1, p2, parent=None):
    """an empty at a hinge, its local X axis along the hinge (p1 -> p2, in the model's frame)"""
    a, b = Vector(B(*sim(p1))), Vector(B(*sim(p2))); ax = (b - a).normalized()
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e)
    up = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((0, 1, 0)); y = up.cross(ax).normalized(); z = ax.cross(y)
    e.matrix_world = Matrix(((ax.x, y.x, z.x, a.x), (ax.y, y.y, z.y, a.y), (ax.z, y.z, z.z, a.z), (0, 0, 0, 1)))
    return e
body = bpy.data.objects.new('a320neo', None); bpy.context.scene.collection.objects.link(body)
# hinge axes from the model's gear animations (fuselage.xml): x aft, y right, z up there -> .ac (x, z, -y)
fg2ac = lambda x, y, z: (x, z, -y)
hinge = {
  'gear_N': pivot('gear_N', fg2ac(-13.3241, -0.47053, -2.01238), fg2ac(-13.3241, 0.4696, -2.01238)),
  'gear_L': pivot('gear_L', fg2ac(-1.35004, -3.84617, -1.05491), fg2ac(-2.02267, -3.85672, -1.17403)),
  'gear_R': pivot('gear_R', fg2ac(-1.35004, 3.84617, -1.05491), fg2ac(-2.02267, 3.85672, -1.17403)),
}
for h in hinge.values(): h.parent = body; h.matrix_parent_inverse = body.matrix_world.inverted()
other = bpy.data.objects.new('gear_links', None); bpy.context.scene.collection.objects.link(other); other.parent = body

def build(path):
    mats, objs = read_ac(path); n = 0
    for o in objs:
        if o['kind'] != 'poly' or not len(o['verts']) or not o['faces'] or any(s in o['name'] for s in SKIP): continue
        bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
        vs = [bm.verts.new(B(*sim(p))) for p in o['verts']]; used = {}
        for f in o['faces']:
            if f['type'] != 0 or len(set(f['idx'])) < 3: continue
            acm = mats[f['mat']] if f['mat'] < len(mats) else mats[0]; key = (acm['name'], o['tex'])
            if key not in used: used[key] = len(used)
            try: face = bm.faces.new([vs[k] for k in f['idx']])
            except ValueError: continue   # duplicate face
            face.material_index = used[key]; face.smooth = True
            for lp, uv in zip(face.loops, f['uv']): lp[uvl].uv = uv
        if not bm.faces: bm.free(); continue
        me = bpy.data.meshes.new(o['name']); bm.to_mesh(me); bm.free()
        for (mn, tx) in used: me.materials.append(material(next(m for m in mats if m['name'] == mn), tx))
        ob = bpy.data.objects.new(o['name'], me); bpy.context.scene.collection.objects.link(ob)
        nm = o['name']
        par = hinge['gear_N'] if nm in NOSE_GEAR else hinge['gear_L'] if nm in main_gear('L') else hinge['gear_R'] if nm in main_gear('R') else other if nm.startswith(GEAR_OTHER) else body
        mw = ob.matrix_world.copy(); ob.parent = par; ob.matrix_world = mw
        # crease-angle smoothing like FlightGear's (sharp edges stay sharp)
        mod = ob.modifiers.new('smooth', 'NODES') if False else None
        me.shade_smooth() if hasattr(me, 'shade_smooth') else None
        n += 1
    return n
print('parts', build(os.path.join(RES, 'A320-216.ac')), build(os.path.join(RES, 'CFMLEAP1A.ac')))
# sharp edges: split normals at > 40 degrees
for ob in bpy.data.objects:
    if ob.type == 'MESH':
        bpy.context.view_layer.objects.active = ob; ob.select_set(True)
        try: bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
        except Exception: pass
        ob.select_set(False)
out = os.path.join(ROOT, 'assets', 'models', 'a320neo.glb')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=86, export_apply=True)
print('wrote', out, os.path.getsize(out) // 1024, 'KB')
