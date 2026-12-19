# Ground handling equipment and the jet bridge, modelled in Blender (bevelled panels, real wheels with tyres, rims and
# lug nuts, cab glass, roll cages, hydraulic rams, conveyor rollers, handrails) and exported to one GLB.
# Run:  python3.11 tools/blender/build_gse.py assets/models/gse.glb
# Axes (Blender): X right, Y forward, Z up, metres. Each item is an empty at its ground centre named after it; the
# site places copies. Vehicles face +Y (glTF -Z). Material names carry the behaviour the shader gives them:
#   'Beacon' flashes amber, 'Head' is a headlight, 'Tail' a red tail light, 'Glass' is window glass, 'Hivis' vest paint.
# The jet bridge is built in the stand frame (aircraft nose gear at 0, aircraft along -Y... see JETBRIDGE below).
import bpy, bmesh, math, os, sys, random
from mathutils import Vector, Matrix

OUT = sys.argv[-1] if sys.argv[-1].endswith('.glb') else 'gse.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(7)

def mat(name, rgb, rough=0.5, metal=0.0, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 1.0
    return m

M = {
    'yel': mat('PaintYellow', (0.72, 0.5, 0.02), 0.42), 'white': mat('PaintWhite', (0.78, 0.79, 0.78), 0.38),
    'grey': mat('PaintGrey', (0.32, 0.34, 0.35), 0.45), 'dark': mat('Chassis', (0.06, 0.065, 0.07), 0.55),
    'blue': mat('PaintBlue', (0.04, 0.12, 0.32), 0.4), 'green': mat('PaintGreen', (0.05, 0.2, 0.09), 0.45),
    'red': mat('PaintRed', (0.5, 0.03, 0.03), 0.4), 'orange': mat('PaintOrange', (0.85, 0.22, 0.02), 0.5),
    'tyre': mat('Tyre', (0.02, 0.02, 0.022), 0.88), 'rim': mat('RimMetal', (0.55, 0.56, 0.58), 0.32, 0.9),
    'steel': mat('Steel', (0.5, 0.52, 0.54), 0.35, 0.85), 'galv': mat('Galvanised', (0.6, 0.62, 0.63), 0.45, 0.8),
    'chrome': mat('Chrome', (0.85, 0.86, 0.88), 0.12, 1.0), 'rubber': mat('Rubber', (0.025, 0.025, 0.028), 0.85),
    'belt': mat('BeltRubber', (0.03, 0.03, 0.032), 0.75), 'glass': mat('Glass', (0.02, 0.025, 0.03), 0.05),
    'seat': mat('Seat', (0.03, 0.03, 0.035), 0.8), 'canvas': mat('Canvas', (0.08, 0.16, 0.32), 0.85),
    'beacon': mat('Beacon', (1.0, 0.5, 0.05), 0.3, 0, (1.0, 0.45, 0.04)), 'head': mat('Head', (0.9, 0.9, 0.85), 0.1, 0, (1, 0.95, 0.85)),
    'tail': mat('Tail', (0.5, 0.02, 0.02), 0.2, 0, (0.8, 0.02, 0.01)), 'refl': mat('Reflective', (0.75, 0.76, 0.77), 0.2, 0.3),
    'hivis': mat('HivisVest', (0.75, 0.85, 0.05), 0.7), 'hivisO': mat('HivisOrange', (0.9, 0.3, 0.03), 0.7),
    'trouser': mat('Trousers', (0.03, 0.035, 0.05), 0.85), 'skin': mat('Skin', (0.45, 0.3, 0.22), 0.6),
    'bridge': mat('BridgePanel', (0.6, 0.62, 0.63), 0.4, 0.2), 'bridgeDark': mat('BridgeTrim', (0.12, 0.13, 0.14), 0.5),
    'floor': mat('NonSlip', (0.15, 0.15, 0.16), 0.9), 'cone': mat('ConeOrange', (0.95, 0.25, 0.02), 0.55),
    'bags': [mat('Bag%d' % i, c, r) for i, (c, r) in enumerate([((0.02, 0.02, 0.025), 0.4), ((0.1, 0.11, 0.13), 0.5), ((0.3, 0.03, 0.04), 0.45),
              ((0.03, 0.08, 0.25), 0.45), ((0.22, 0.13, 0.05), 0.7), ((0.45, 0.46, 0.48), 0.35), ((0.04, 0.16, 0.12), 0.6), ((0.55, 0.35, 0.05), 0.5)])],
}

def link(o, parent):
    bpy.context.collection.objects.link(o); o.parent = parent; return o
def obj_from_bm(name, bm, material, parent, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me), parent); o.data.materials.append(material)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o
def apply_mods(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
def bevel(o, w, seg=2):
    m = o.modifiers.new('bev', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(35); m.harden_normals = True
def empty(name, parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(e); e.parent = parent; e.location = loc; return e

def box(name, sx, sy, sz, material, parent, loc=(0, 0, 0), rot=(0, 0, 0), r=0.03, seg=2, taper=None):
    """a bevelled box, sx by sy by sz, centred at loc; taper=(tx, ty) shrinks the top face (hoods, cabs)"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        x, y, z = v.co.x * sx, v.co.y * sy, v.co.z * sz
        if taper and v.co.z > 0: x *= taper[0]; y = y * taper[1] + (taper[2] if len(taper) > 2 else 0)
        v.co = Vector((x, y, z))
    o = obj_from_bm(name, bm, material, parent, smooth=True)
    if r > 0: bevel(o, min(r, sx / 2.1, sy / 2.1, sz / 2.1), seg); apply_mods(o)
    o.location = loc; o.rotation_euler = rot; return o

def cyl(name, r, h, material, parent, loc=(0, 0, 0), rot=(0, 0, 0), seg=24, r2=None, bev=0.0):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    o = obj_from_bm(name, bm, material, parent)
    if bev: bevel(o, bev, 2); apply_mods(o)
    o.location = loc; o.rotation_euler = rot; return o

def tube(name, a, b, r, material, parent, seg=10):
    """a round bar from point a to point b"""
    a, b = Vector(a), Vector(b); d = b - a; o = cyl(name, r, d.length, material, parent, seg=seg)
    o.location = (a + b) / 2; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); return o

def lathe(name, prof, material, parent, steps=32, loc=(0, 0, 0), rot=(0, 0, 0)):
    bm = bmesh.new(); rings = []
    for i in range(steps):
        a = 2 * math.pi * i / steps; rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in prof])
    for i in range(steps):
        A, B = rings[i], rings[(i + 1) % steps]
        for k in range(len(prof) - 1): bm.faces.new((A[k], A[k + 1], B[k + 1], B[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = obj_from_bm(name, bm, material, parent); o.location = loc; o.rotation_euler = rot; return o

def wheel(name, parent, loc, r, w, rim_mat=None, side=1, lugs=5):
    """a tyre (rounded shoulders, sidewall bulge, tread grooves) on a rim with a hub and lug nuts; axle along X"""
    e = empty(name, parent, loc)
    rr = r * 0.58
    prof = [(rr, -w / 2), (r * 0.9, -w / 2), (r * 0.97, -w * 0.44), (r, -w * 0.3), (r, w * 0.3), (r * 0.97, w * 0.44), (r * 0.9, w / 2), (rr, w / 2)]
    t = lathe(name + '_tyre', prof, M['tyre'], e, steps=28); t.rotation_euler = (0, math.pi / 2, 0)
    for k in range(3):   # tread grooves
        z = (k - 1) * w * 0.22; lathe(name + '_gr%d' % k, [(r * 1.002, z - 0.008), (r * 0.985, z - 0.004), (r * 0.985, z + 0.004), (r * 1.002, z + 0.008)], M['rubber'], e, steps=28).rotation_euler = (0, math.pi / 2, 0)
    rim = lathe(name + '_rim', [(0.0, side * w * 0.42), (rr * 0.35, side * w * 0.42), (rr * 0.45, side * w * 0.3), (rr * 0.95, side * w * 0.36), (rr, side * w * 0.46), (rr * 1.02, -side * w * 0.46)], rim_mat or M['rim'], e, steps=28)
    rim.rotation_euler = (0, math.pi / 2, 0)
    for i in range(lugs):
        a = 2 * math.pi * i / lugs; cyl(name + '_lug%d' % i, rr * 0.07, 0.03, M['chrome'], e, loc=(side * w * 0.44, math.cos(a) * rr * 0.25, math.sin(a) * rr * 0.25), rot=(0, math.pi / 2, 0), seg=6)
    return e

def light(name, mat_, parent, loc, r=0.07, d=0.04, axis='Y'):
    rot = (math.pi / 2, 0, 0) if axis == 'Y' else (0, math.pi / 2, 0)
    cyl(name + '_bezel', r * 1.25, d * 0.8, M['dark'], parent, loc=loc, rot=rot, seg=16)
    l = Vector(loc); o = Vector((0, d * 0.45, 0)) if axis == 'Y' else Vector((d * 0.45, 0, 0))
    return cyl(name, r, d * 0.3, mat_, parent, loc=tuple(l + o), rot=rot, seg=16)

def beacon(name, parent, loc):
    cyl(name + '_base', 0.075, 0.05, M['dark'], parent, loc=loc)
    lathe(name, [(0.0, 0.2), (0.04, 0.19), (0.062, 0.15), (0.065, 0.06), (0.065, 0.025), (0.0, 0.025)], M['beacon'], parent, steps=16, loc=loc)

def mirror_x(fn):
    for s in (-1, 1): fn(s)

# ------------------------------------------------------------------ baggage tractor (the TLD / Charlatte class)
def build_tug(root):
    e = empty('tug', root)
    box('tug_frame', 1.42, 2.75, 0.3, M['dark'], e, loc=(0, 0, 0.42), r=0.03)
    box('tug_body', 1.4, 1.35, 0.55, M['yel'], e, loc=(0, 0.62, 0.8), r=0.08, taper=(0.96, 0.92, -0.04))         # engine cover / hood
    box('tug_rear', 1.4, 1.0, 0.5, M['yel'], e, loc=(0, -0.85, 0.78), r=0.08)
    box('tug_fender', 1.5, 0.75, 0.08, M['yel'], e, loc=(0, 0.95, 1.08), r=0.03)
    box('tug_seatbox', 0.9, 0.6, 0.35, M['dark'], e, loc=(0, -0.3, 1.1), r=0.04)
    box('tug_seat', 0.55, 0.5, 0.12, M['seat'], e, loc=(0, -0.35, 1.33), r=0.05); box('tug_back', 0.55, 0.12, 0.55, M['seat'], e, loc=(0, -0.62, 1.62), r=0.05, rot=(0.15, 0, 0))
    box('tug_dash', 1.2, 0.35, 0.4, M['dark'], e, loc=(0, 0.35, 1.25), r=0.05)
    tube('tug_column', (0, 0.32, 1.35), (0, 0.15, 1.72), 0.025, M['dark'], e); lathe('tug_wheel', [(0.17, -0.018), (0.2, 0), (0.17, 0.018)], M['rubber'], e, steps=24, loc=(0, 0.12, 1.75), rot=(0.9, 0, 0))
    # roll cage and canopy
    for x in (-0.62, 0.62):
        tube('tug_pf%s' % x, (x, 0.55, 1.05), (x, 0.42, 2.25), 0.03, M['dark'], e); tube('tug_pr%s' % x, (x, -0.95, 1.03), (x, -0.95, 2.25), 0.03, M['dark'], e)
    box('tug_roof', 1.42, 1.65, 0.07, M['yel'], e, loc=(0, -0.26, 2.29), r=0.03)
    box('tug_screen', 1.15, 0.02, 0.62, M['glass'], e, loc=(0, 0.48, 1.85), rot=(0.18, 0, 0), r=0.0)
    beacon('tug_beacon', e, (0.45, -0.7, 2.33))
    mirror_x(lambda s: light('tug_head%d' % s, M['head'], e, (s * 0.5, 1.33, 0.83)))
    mirror_x(lambda s: light('tug_tail%d' % s, M['tail'], e, (s * 0.55, -1.36, 0.85), r=0.05, axis='Y'))
    box('tug_bumper', 1.5, 0.12, 0.18, M['rubber'], e, loc=(0, 1.36, 0.5), r=0.04); box('tug_hitch', 0.25, 0.3, 0.12, M['steel'], e, loc=(0, -1.48, 0.5), r=0.02)
    for x, y in ((-0.66, 0.85), (0.66, 0.85), (-0.66, -0.85), (0.66, -0.85)): wheel('tug_w%d%d' % (x > 0, y > 0), e, (x, y, 0.33), 0.33, 0.26, side=1 if x > 0 else -1)
    return e

# ------------------------------------------------------------------ baggage cart with bags
def build_cart(root, name='cart', seed=1):
    rnd = random.Random(seed); e = empty(name, root)
    box(name + '_bed', 1.5, 2.6, 0.1, M['galv'], e, loc=(0, 0, 0.6), r=0.02)
    box(name + '_chassis', 1.2, 2.3, 0.14, M['dark'], e, loc=(0, 0, 0.47), r=0.02)
    for x in (-0.72, 0.72):
        for y in (-1.25, 0, 1.25): tube(name + '_post%.1f%.1f' % (x, y), (x, y, 0.65), (x, y, 2.05), 0.025, M['galv'], e, seg=8)
        tube(name + '_rail%.1f' % x, (x, -1.28, 1.2), (x, 1.28, 1.2), 0.02, M['galv'], e, seg=8)
    # curved roof
    bm = bmesh.new(); n = 10; rows = []
    for i in range(n + 1):
        a = math.pi * (0.15 + 0.7 * i / n); x, z = math.cos(a) * 0.85, 1.9 + math.sin(a) * 0.25
        rows.append([bm.verts.new((x, y, z)) for y in (-1.32, 1.32)])
    for i in range(n): bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
    obj_from_bm(name + '_roof', bm, M['canvas'], e)
    box(name + '_curtain', 0.03, 2.5, 1.2, M['canvas'], e, loc=(-0.74, 0, 1.4), r=0.0)   # the closed side
    for k in range(5): box(name + '_fold%d' % k, 0.05, 0.04, 1.1, M['canvas'], e, loc=(0.74, -1.25 + k * 0.03, 1.45), r=0.01)   # the rolled-up curtain bunched at the end
    tube(name + '_draw1', (-0.5, 1.3, 0.45), (0, 2.1, 0.45), 0.03, M['dark'], e); tube(name + '_draw2', (0.5, 1.3, 0.45), (0, 2.1, 0.45), 0.03, M['dark'], e)
    cyl(name + '_eye', 0.06, 0.03, M['steel'], e, loc=(0, 2.13, 0.45), seg=12)
    for x, y in ((-0.6, 1.0), (0.6, 1.0), (-0.6, -1.0), (0.6, -1.0)): wheel(name + '_w%d%d' % (x > 0, y > 0), e, (x, y, 0.21), 0.21, 0.14, side=1 if x > 0 else -1, lugs=4)
    # bags: hard cases and soft holdalls, stacked two to three high
    z0 = 0.65
    for layer in range(3):
        for i in range(8):
            if layer == 2 and rnd.random() < 0.5: continue
            w, d, h = rnd.uniform(0.45, 0.7), rnd.uniform(0.25, 0.4), rnd.uniform(0.3, 0.45)
            x = -0.32 + (i % 2) * 0.64 + rnd.uniform(-0.05, 0.05); y = -0.95 + (i // 2) * 0.62 + rnd.uniform(-0.05, 0.05)
            m = rnd.choice(M['bags']); soft = rnd.random() < 0.4
            b = box(name + '_bag%d%d' % (layer, i), d, w, h, m, e, loc=(x, y, z0 + layer * 0.45 + h / 2), rot=(0, rnd.uniform(-0.1, 0.1), rnd.uniform(-0.25, 0.25) + math.pi / 2), r=0.12 if soft else 0.035, seg=3)
            if not soft: tube(name + '_h%d%d' % (layer, i), (x - 0.06, y, z0 + layer * 0.45 + h + 0.01), (x + 0.06, y, z0 + layer * 0.45 + h + 0.01), 0.012, M['dark'], e, seg=6)
    return e

# ------------------------------------------------------------------ belt loader (boom along +X: it stands with the boom towards the aircraft)
def build_beltloader(root, sill=2.25):
    e = empty('beltloader', root)
    L, xin, top = 7.4, 0.0, sill
    box('bl_chassis', 6.2, 1.7, 0.45, M['white'], e, loc=(3.6, 0, 0.62), r=0.06)
    box('bl_skirt', 6.2, 1.72, 0.12, M['dark'], e, loc=(3.6, 0, 0.36), r=0.03)
    # driver's station at the outer end
    box('bl_cab', 1.4, 1.6, 0.6, M['white'], e, loc=(6.4, 0, 1.15), r=0.08)
    box('bl_seat', 0.5, 0.5, 0.12, M['seat'], e, loc=(6.6, -0.3, 1.52), r=0.05); box('bl_back', 0.12, 0.5, 0.55, M['seat'], e, loc=(6.85, -0.3, 1.8), r=0.05)
    tube('bl_col', (6.1, -0.3, 1.45), (6.3, -0.3, 1.85), 0.025, M['dark'], e); lathe('bl_wheel', [(0.16, -0.015), (0.19, 0), (0.16, 0.015)], M['rubber'], e, steps=20, loc=(6.32, -0.3, 1.88), rot=(0, 1.2, 0))
    for y in (-0.72, 0.72): tube('bl_cp%.1f' % y, (6.95, y, 1.4), (6.95, y, 2.5), 0.03, M['dark'], e); tube('bl_cf%.1f' % y, (5.85, y, 1.4), (5.95, y, 2.5), 0.03, M['dark'], e)
    box('bl_canopy', 1.3, 1.6, 0.06, M['white'], e, loc=(6.45, 0, 2.53), r=0.02)
    beacon('bl_beacon', e, (6.8, 0.55, 2.57))
    # the boom: frame, belt with rollers, guard rails, the rubber bumper at the top
    ang = math.atan2(top - 0.95, L - 1.0)
    boom = empty('bl_boom', e, (xin, 0, top)); boom.rotation_euler = (0, ang, 0)
    box('bl_frame', L, 0.95, 0.2, M['white'], boom, loc=(L / 2, 0, -0.16), r=0.03)
    box('bl_belt', L - 0.1, 0.72, 0.04, M['belt'], boom, loc=(L / 2, 0, -0.04), r=0.01)
    for k in range(int(L / 0.25)): cyl('bl_cleat%d' % k, 0.012, 0.72, M['rubber'], boom, loc=(0.1 + k * 0.25, 0, -0.015), rot=(math.pi / 2, 0, 0), seg=6)
    for y in (-0.46, 0.46):
        box('bl_side%.1f' % y, L, 0.05, 0.16, M['white'], boom, loc=(L / 2, y, 0.04), r=0.01)
        for k in range(7): tube('bl_gp%d%.1f' % (k, y), (0.5 + k * 1.05, y, 0.1), (0.5 + k * 1.05, y, 0.55), 0.018, M['yel'], boom, seg=8)
        tube('bl_gr%.1f' % y, (0.4, y, 0.55), (L - 0.3, y, 0.55), 0.02, M['yel'], boom, seg=8)
    box('bl_bumper', 0.18, 1.0, 0.22, M['rubber'], boom, loc=(-0.02, 0, -0.08), r=0.05)
    # hydraulic rams lifting the boom
    for x0, x1 in ((2.0, 1.6), (5.2, 4.6)):
        tz = top - math.tan(ang) * (x1 - xin) - 0.25
        cyl('bl_ram%.1f' % x0, 0.06, 0.1, M['steel'], e, loc=(x0, 0.2, 0.9)); tube('bl_rb%.1f' % x0, (x0, 0.2, 0.85), (x1, 0.2, tz), 0.06, M['grey'], e)
        tube('bl_rr%.1f' % x0, (x0 + (x1 - x0) * 0.5, 0.2, 0.85 + (tz - 0.85) * 0.5), (x1, 0.2, tz), 0.035, M['chrome'], e)
    for x, y in ((1.6, -0.78), (1.6, 0.78), (5.9, -0.78), (5.9, 0.78)): wheel('bl_w%.1f%.1f' % (x, y), e, (x, y, 0.33), 0.33, 0.24, side=1 if y > 0 else -1)
    for k, (x, b) in enumerate(((1.0, 0.35), (3.0, 0.42))):   # bags riding up the belt
        bx = box('bl_bag%d' % k, 0.6, 0.4, 0.32, M['bags'][k + 2], boom, loc=(x, 0, 0.14), r=0.06)
    return e

# ------------------------------------------------------------------ catering high-loader (box lifted to the door; along +X from the aircraft)
def build_catering(root, sill=3.75):
    e = empty('catering', root)
    box('ct_chassis', 7.2, 2.2, 0.5, M['dark'], e, loc=(4.4, 0, 0.75), r=0.04)
    # truck cab at the outer end
    box('ct_cab', 2.1, 2.35, 1.9, M['white'], e, loc=(8.55, 0, 1.9), r=0.12, taper=(1.0, 0.92, 0.06))
    box('ct_screen', 0.04, 2.05, 0.85, M['glass'], e, loc=(9.58, 0, 2.3), rot=(0, -0.12, 0), r=0.0)
    for y in (-1.18, 1.18): box('ct_side%.1f' % y, 0.9, 0.03, 0.6, M['glass'], e, loc=(8.9, y, 2.35), r=0.0); box('ct_mirror%.1f' % y, 0.06, 0.25, 0.35, M['dark'], e, loc=(9.4, y * 1.13, 2.4), r=0.02)
    box('ct_grille', 0.06, 1.6, 0.5, M['dark'], e, loc=(9.62, 0, 1.35), r=0.02); box('ct_bumper', 0.25, 2.35, 0.3, M['grey'], e, loc=(9.65, 0, 0.95), r=0.05)
    mirror_x(lambda s: light('ct_head%d' % s, M['head'], e, (9.66, s * 0.85, 1.35), r=0.09, axis='X'))
    beacon('ct_beacon', e, (8.6, 0, 2.95))
    # scissor lift and the box body
    for y in (-0.95, 0.95):
        for sg in (-1, 1):
            a, b = (1.6, y, 1.1 if sg > 0 else sill - 0.15), (5.8, y, sill - 0.15 if sg > 0 else 1.1)
            box('ct_arm%.1f%d' % (y, sg), Vector(b).__sub__(Vector(a)).length, 0.12, 0.16, M['grey'], e, loc=tuple((Vector(a) + Vector(b)) / 2), rot=(0, -math.atan2(b[2] - a[2], b[0] - a[0]), 0), r=0.02)
    tube('ct_ram', (3.0, 0, 1.0), (4.2, 0, sill - 0.3), 0.08, M['chrome'], e)
    box('ct_body', 5.8, 2.45, 2.55, M['white'], e, loc=(3.35, 0, sill + 1.22), r=0.06)
    for k in range(12): box('ct_rib%d' % k, 0.05, 2.47, 2.4, M['white'], e, loc=(0.7 + k * 0.48, 0, sill + 1.22), r=0.015)   # the box's stiffening ribs
    box('ct_band', 5.82, 2.47, 0.22, M['red'], e, loc=(3.35, 0, sill + 2.2), r=0.01)
    box('ct_platform', 1.3, 2.6, 0.08, M['galv'], e, loc=(0.0, 0, sill - 0.08), r=0.01)
    for y in (-1.25, 1.25): tube('ct_hr%.1f' % y, (-0.6, y, sill), (-0.6, y, sill + 1.0), 0.025, M['yel'], e); tube('ct_ht%.1f' % y, (-0.6, y, sill + 1.0), (0.6, y, sill + 1.0), 0.025, M['yel'], e)
    for x, y in ((1.3, -1.0), (1.3, 1.0), (5.2, -1.0), (5.2, 1.0), (8.5, -1.0), (8.5, 1.0)): wheel('ct_w%.1f%.1f' % (x, y), e, (x, y, 0.48), 0.48, 0.32, side=1 if y > 0 else -1, lugs=8)
    return e

# ------------------------------------------------------------------ hydrant dispenser (faces +Y)
def build_dispenser(root):
    e = empty('dispenser', root)
    box('hd_chassis', 2.2, 6.0, 0.45, M['dark'], e, loc=(0, 0, 0.7), r=0.04)
    box('hd_cab', 2.3, 1.9, 1.6, M['white'], e, loc=(0, 2.35, 1.75), r=0.12, taper=(1.0, 0.9, -0.08))
    box('hd_screen', 2.05, 0.04, 0.8, M['glass'], e, loc=(0, 3.27, 2.05), rot=(-0.15, 0, 0), r=0.0)
    box('hd_bumper', 2.35, 0.25, 0.3, M['grey'], e, loc=(0, 3.35, 0.9), r=0.05)
    mirror_x(lambda s: light('hd_head%d' % s, M['head'], e, (s * 0.8, 3.36, 1.3), r=0.08))
    beacon('hd_beacon', e, (0, 2.3, 2.6))
    box('hd_bed', 2.2, 3.8, 0.6, M['white'], e, loc=(0, -1.0, 1.2), r=0.05)
    cyl('hd_filter', 0.4, 1.3, M['steel'], e, loc=(-0.55, -0.4, 2.0), bev=0.05)      # the filter vessel
    for k, x in enumerate((-0.5, 0.5)): cyl('hd_reel%d' % k, 0.45, 0.5, M['dark'], e, loc=(x, -2.2, 1.95), rot=(0, math.pi / 2, 0), bev=0.03)
    box('hd_deck', 2.0, 2.4, 0.1, M['galv'], e, loc=(0.0, -1.0, 2.85), r=0.01)
    for x in (-1.0, 1.0):
        for y in (-2.1, -1.0, 0.1): tube('hd_rp%.1f%.1f' % (x, y), (x, y, 2.9), (x, y, 3.9), 0.025, M['yel'], e, seg=8)
        tube('hd_rt%.1f' % x, (x, -2.1, 3.9), (x, 0.1, 3.9), 0.025, M['yel'], e, seg=8)
    tube('hd_hose', (0.8, -0.4, 0.9), (2.6, -0.2, 0.08), 0.06, M['rubber'], e); cyl('hd_pit', 0.35, 0.03, M['steel'], e, loc=(3.0, -0.2, 0.0))
    for x, y in ((-0.95, 2.2), (0.95, 2.2), (-0.95, -2.0), (0.95, -2.0)): wheel('hd_w%.1f%.1f' % (x, y), e, (x, y, 0.45), 0.45, 0.3, side=1 if x > 0 else -1, lugs=8)
    return e

# ------------------------------------------------------------------ conventional pushback tug (faces +Y)
def build_pushback(root):
    e = empty('pushback', root)
    box('pb_body', 2.9, 6.0, 1.05, M['yel'], e, loc=(0, 0, 0.95), r=0.12, taper=(0.98, 0.97))
    box('pb_deck', 2.7, 5.6, 0.05, M['floor'], e, loc=(0, 0, 1.5), r=0.01)
    box('pb_cab', 1.4, 1.6, 0.95, M['yel'], e, loc=(-0.55, 1.6, 1.95), r=0.08)
    box('pb_cabglass', 1.42, 1.62, 0.55, M['glass'], e, loc=(-0.55, 1.6, 2.15), r=0.02)
    box('pb_roof', 1.5, 1.7, 0.08, M['yel'], e, loc=(-0.55, 1.6, 2.47), r=0.03)
    beacon('pb_beacon', e, (-0.55, 1.6, 2.51))
    for y in (-3.05, 3.05): box('pb_bump%.1f' % y, 2.95, 0.3, 0.45, M['rubber'], e, loc=(0, y, 0.7), r=0.08)
    cyl('pb_pin', 0.12, 0.25, M['steel'], e, loc=(0, 3.2, 0.7), rot=(math.pi / 2, 0, 0))
    mirror_x(lambda s: light('pb_head%d' % s, M['head'], e, (s * 1.1, 3.0, 1.15), r=0.09))
    for x, y in ((-1.3, 2.1), (1.3, 2.1), (-1.3, -2.1), (1.3, -2.1)): wheel('pb_w%.1f%.1f' % (x, y), e, (x, y, 0.55), 0.55, 0.45, side=1 if x > 0 else -1, lugs=8)
    return e

# ------------------------------------------------------------------ ground power unit (faces +Y)
def build_gpu(root):
    e = empty('gpu', root)
    box('gpu_body', 1.3, 2.2, 1.15, M['green'], e, loc=(0, 0, 0.88), r=0.06)
    for k in range(9): box('gpu_louvre%d' % k, 1.32, 0.04, 0.05, M['dark'], e, loc=(0, -0.6 + k * 0.05, 1.1 + (k % 2) * 0.0), r=0.0)
    box('gpu_lid', 1.34, 2.24, 0.1, M['dark'], e, loc=(0, 0, 1.5), r=0.03)
    cyl('gpu_reel', 0.3, 0.3, M['dark'], e, loc=(0.75, -0.4, 1.0), rot=(0, math.pi / 2, 0))
    tube('gpu_draw', (0, 1.1, 0.5), (0, 1.9, 0.45), 0.03, M['dark'], e)
    for x, y in ((-0.6, 0.75), (0.6, 0.75), (-0.6, -0.75), (0.6, -0.75)): wheel('gpu_w%.1f%.1f' % (x, y), e, (x, y, 0.27), 0.27, 0.18, side=1 if x > 0 else -1, lugs=4)
    return e

# ------------------------------------------------------------------ crew van (faces +Y)
def build_van(root):
    e = empty('van', root)
    box('van_body', 2.0, 4.6, 1.7, M['white'], e, loc=(0, -0.3, 1.32), r=0.18, seg=3)
    box('van_nose', 1.95, 1.0, 1.0, M['white'], e, loc=(0, 2.3, 0.95), r=0.2, seg=3, taper=(0.95, 0.75, -0.1))
    box('van_screen', 1.75, 0.05, 0.75, M['glass'], e, loc=(0, 1.78, 1.68), rot=(-0.45, 0, 0), r=0.02)
    for y in (-1.01, 1.01): box('van_win%.1f' % y, 0.03, 1.0, 0.55, M['glass'], e, loc=(y, 1.0, 1.72), r=0.02); box('van_rear%.1f' % y, 0.03, 2.2, 0.5, M['glass'], e, loc=(y, -1.2, 1.75), r=0.02)
    box('van_band', 2.02, 4.62, 0.12, M['hivis'], e, loc=(0, -0.3, 1.0), r=0.0)
    box('van_bar', 1.2, 0.25, 0.12, M['beacon'], e, loc=(0, 0.7, 2.24), r=0.04)
    box('van_bumper', 1.95, 0.25, 0.25, M['dark'], e, loc=(0, 2.82, 0.55), r=0.06)
    mirror_x(lambda s: light('van_head%d' % s, M['head'], e, (s * 0.72, 2.75, 0.95), r=0.1))
    mirror_x(lambda s: light('van_tail%d' % s, M['tail'], e, (s * 0.88, -2.62, 1.1), r=0.06))
    for x, y in ((-0.88, 1.75), (0.88, 1.75), (-0.88, -1.8), (0.88, -1.8)): wheel('van_w%.1f%.1f' % (x, y), e, (x, y, 0.36), 0.36, 0.24, side=1 if x > 0 else -1)
    return e

# ------------------------------------------------------------------ ground crew (faces +Y)
def build_person(root, name='crew', vest=None):
    e = empty(name, root)
    for s in (-1, 1):
        tube(name + '_leg%d' % s, (s * 0.1, 0, 0.08), (s * 0.1, 0.02, 0.88), 0.075, M['trouser'], e, seg=10)
        box(name + '_boot%d' % s, 0.13, 0.28, 0.1, M['rubber'], e, loc=(s * 0.1, 0.05, 0.05), r=0.04)
        tube(name + '_arm%d' % s, (s * 0.25, 0, 1.42), (s * 0.29, 0.06, 0.92), 0.055, vest or M['hivis'], e, seg=10)
        cyl(name + '_hand%d' % s, 0.045, 0.1, M['skin'], e, loc=(s * 0.3, 0.07, 0.86))
    lathe(name + '_torso', [(0.0, 0.88), (0.17, 0.9), (0.2, 1.1), (0.22, 1.35), (0.2, 1.45), (0.1, 1.5), (0.0, 1.5)], vest or M['hivis'], e, steps=14).scale = (1.0, 0.7, 1.0)
    for z in (1.05, 1.28): lathe(name + '_tape%.2f' % z, [(0.205, z - 0.025), (0.215, z), (0.205, z + 0.025)], M['refl'], e, steps=14).scale = (1.03, 0.72, 1.0)
    cyl(name + '_neck', 0.05, 0.08, M['skin'], e, loc=(0, 0, 1.53))
    lathe(name + '_head', [(0.0, 1.55), (0.08, 1.57), (0.1, 1.65), (0.095, 1.73), (0.05, 1.78), (0.0, 1.79)], M['skin'], e, steps=14)
    for s in (-1, 1): cyl(name + '_ear%d' % s, 0.05, 0.04, M['dark'], e, loc=(s * 0.1, 0, 1.67), rot=(0, math.pi / 2, 0))
    tube(name + '_band', (-0.1, 0, 1.67), (0.1, 0, 1.67), 0.012, M['dark'], e, seg=6)
    return e

def build_cone(root):
    e = empty('cone', root)
    box('cone_base', 0.38, 0.38, 0.04, M['cone'], e, loc=(0, 0, 0.02), r=0.02)
    lathe('cone_body', [(0.15, 0.04), (0.13, 0.15), (0.055, 0.68), (0.03, 0.7), (0.0, 0.7)], M['cone'], e, steps=18)
    for z0, z1 in ((0.3, 0.38), (0.46, 0.52)): lathe('cone_band%.2f' % z0, [(0.15 - 0.15 * z0 * 0.95 + 0.004, z0), (0.15 - 0.15 * z1 * 0.95 + 0.004, z1)], M['refl'], e, steps=18)
    return e

def build_chock(root):
    e = empty('chock', root)
    bm = bmesh.new(); pts = [(-0.18, 0), (0.18, 0), (0.18, 0.06), (0.02, 0.2), (-0.18, 0.2)]
    for y in (-0.22, 0.22): [bm.verts.new((x, y, z)) for x, z in pts]
    bm.verts.ensure_lookup_table(); n = len(pts)
    bm.faces.new([bm.verts[i] for i in range(n)]); bm.faces.new([bm.verts[n + i] for i in reversed(range(n))])
    for i in range(n): j = (i + 1) % n; bm.faces.new((bm.verts[i], bm.verts[j], bm.verts[n + j], bm.verts[n + i]))
    o = obj_from_bm('chock_body', bm, M['yel'], e); bevel(o, 0.02); apply_mods(o)
    tube('chock_rope', (0.0, 0.22, 0.12), (0.0, 0.6, 0.02), 0.01, M['dark'], e, seg=6)
    return e

# ------------------------------------------------------------------ the jet bridge, in the stand frame
# Stand frame in Blender axes: aircraft nose gear at the origin, aircraft pointing +Y (its tail at -Y), its left side
# at -X. Door L1 sill 3.78 m at Y = +0.1, fuselage side X = -1.98. Rotunda at (-13.5, 21.0). The swinging part is a
# child of the empty 'jb_swing' at the rotunda centre (rotate it about Z to pull back).
def build_jetbridge(root):
    e = empty('jetbridge', root)
    rot = Vector((-13.5, 21.0, 0)); floor = 3.78; cabFace = Vector((-2.05, 0.1, 0)); cabBack = Vector((-5.4, 0.6, 0))
    # rotunda on its column, corrugated
    cyl('jb_column', 0.5, 4.9, M['galv'], e, loc=(rot.x, rot.y, 2.45), seg=20)
    cyl('jb_rotunda', 2.6, 3.3, M['bridge'], e, loc=(rot.x, rot.y, 4.9 + 1.65), seg=40)
    for k in range(40): a = 2 * math.pi * k / 40; box('jb_rrib%d' % k, 0.06, 0.08, 3.2, M['bridge'], e, loc=(rot.x + math.cos(a) * 2.62, rot.y + math.sin(a) * 2.62, 4.9 + 1.65), rot=(0, 0, a), r=0.0)
    cyl('jb_rcap', 2.75, 0.18, M['bridgeDark'], e, loc=(rot.x, rot.y, 8.3), seg=40, bev=0.04)
    sw = empty('jb_swing', e, (rot.x, rot.y, 0))
    d = (cabBack - rot); L = d.length; yaw = math.atan2(d.y, d.x)
    tun = empty('jb_tunnel', sw); tun.rotation_euler = (0, 0, yaw)
    rise = floor + 0.05 - 4.9; tilt = math.atan2(-rise, L)
    secs = [(0.0, 0.42, 3.1, 3.0), (0.36, 0.72, 2.95, 2.85), (0.66, 1.0, 2.8, 2.7)]
    for i, (a, b, w, h) in enumerate(secs):
        ln = (b - a) * L + 0.4; mid = (a + b) / 2 * L; z = 4.9 + rise * (a + b) / 2 + h / 2
        s = empty('jb_sec%d' % i, tun, (mid, 0, z)); s.rotation_euler = (0, tilt, 0)
        box('jb_shell%d' % i, ln, w, h, M['bridge'], s, r=0.12, seg=3)
        nrib = int(ln / 0.32)
        for k in range(nrib):   # the corrugation, both sides and the roof
            x = -ln / 2 + 0.16 + k * 0.32
            for y in (-w / 2 - 0.015, w / 2 + 0.015): box('jb_rib%d_%d_%.1f' % (i, k, y), 0.05, 0.03, h * 0.82, M['bridge'], s, loc=(x, y, -h * 0.05), r=0.0)
        for y in (-w / 2 - 0.035, w / 2 + 0.035): box('jb_win%d%.1f' % (i, y), ln * 0.86, 0.02, 0.62, M['glass'], s, loc=(0, y, h * 0.08), r=0.0)   # window strip
        box('jb_floorline%d' % i, ln, w + 0.04, 0.16, M['bridgeDark'], s, loc=(0, 0, -h / 2 + 0.08), r=0.02)
    # the cab, square to the fuselage, with its bellows canopy and a floor-level service stair
    cc = (cabBack + cabFace) / 2 - rot; cab = empty('jb_cab', sw, (cc.x - 0.3, cc.y, floor - 0.12 + 1.45))
    cw = (cabBack - cabFace).length + 1.2
    box('jb_cabshell', cw, 3.4, 2.9, M['bridge'], cab, r=0.14, seg=3)
    for y in (-1.71, 1.71): box('jb_cabwin%.1f' % y, cw * 0.7, 0.02, 0.8, M['glass'], cab, loc=(0.2, y, 0.25), r=0.0)
    bel = empty('jb_bellows', cab, (cabFace.x - rot.x - (cc.x - 0.3) + 0.0, 0, 0))
    for k in range(9): box('jb_fold%d' % k, 0.07, 3.55 - (k % 2) * 0.08, 3.05 - (k % 2) * 0.08, M['rubber'], bel, loc=(-0.05 - k * 0.06, 0, 0), r=0.02)
    box('jb_canopy', 0.7, 3.8, 0.12, M['bridgeDark'], cab, loc=(-cw / 2 + 0.1, 0, 1.55), r=0.03)
    # drive bogie under the outer section: lift columns, beam, wheels, a guard
    bp = 0.8 * L; bz = 4.9 + rise * 0.8
    bog = empty('jb_bogie', tun, (bp, 0, 0))
    for y in (-1.1, 1.1):
        box('jb_lift%.1f' % y, 0.32, 0.32, bz - 0.9, M['galv'], bog, loc=(0, y, (bz - 0.9) / 2 + 0.9), r=0.03)
        cyl('jb_liftram%.1f' % y, 0.09, 1.2, M['chrome'], bog, loc=(0, y, 1.35))
    box('jb_beam', 0.45, 2.9, 0.4, M['galv'], bog, loc=(0, 0, 0.9), r=0.04)
    for y in (-1.25, 1.25): wheel('jb_w%.1f' % y, bog, (0, y, 0.55), 0.55, 0.42, side=1 if y > 0 else -1, lugs=8)
    box('jb_guard', 0.9, 3.1, 0.08, M['yel'], bog, loc=(0, 0, 1.18), r=0.02)
    beacon('jb_beacon', bog, (0.3, 1.3, 1.25))
    return e

root = empty('GSE')
build_tug(root); build_cart(root, 'cart1', 3); build_cart(root, 'cart2', 11); build_cart(root, 'cart3', 27)
build_beltloader(root); build_catering(root); build_dispenser(root); build_pushback(root); build_gpu(root); build_van(root)
build_person(root, 'crew1'); build_person(root, 'crew2', M['hivisO']); build_cone(root); build_chock(root); build_jetbridge(root)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_materials='EXPORT')
print('exported', OUT, len(bpy.data.objects), 'objects', sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'), 'polys')
