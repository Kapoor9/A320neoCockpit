"""Traffic aircraft for the cockpit's outside world, from real open-source airframes (like your own A320neo):
  b777  777-300ER  github.com/franck-vmd/Boeing-777-Flightgear            GPL v2
  a350  A350-900   github.com/FGMEMBERS/A350XWB (Sbyx, Jormappapa et al.)  GPL v2+
  b737  737 MAX 8  github.com/YV3399/737-800YV (737-800 airframe: the MAX has the same nose, cockpit and body), with
                   split winglets, and the MAX's own engines and tail cone from parts.py      GPL v2
  a320  A320neo    assets/models/a320neo.glb (FlightGear A320-family, see README)             GPL v2
Only the outside is used; textures and airline liveries are not. Parts are painted by one shader by number ("reg"):
0 body, 1 fin / winglet, 2 nacelle, 3 bare metal, 4 wing grey, 5 tyre, 6 fan, 7 gear leg, 8 exhaust, 9 dark, 10 cockpit
glass, 11 cockpit window frame.   python3 tools/fleet/build_fleet.py <folder with the three clones' .ac files>"""
import sys, os, re, json, struct, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'model')]
import bpy, bmesh, numpy as np
from ac3d import read_ac
import parts as P
SRC = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/fg'; OUT = os.path.join(HERE, '..', '..', 'assets', 'models', 'fleet.bin')

R777 = [(r'^Fuselage(\.00[2345]|raccord)?$|^entry[1-7][lr](\.001)?$|^entry8r\.001$|^Apu[DG]$|^[RL][FR]door', 0), (r'^(Tail|Rudder|LRudder)$', 1), (r'^moteur\d|^Reversers\d(\.002)?$', 2), (r'^Reversers\d\.001|^LHEngChrome$', 8),
        (r'^[LR]slat', 3), (r'^Wings4$', 9), (r'^WingsLight', 10), (r'^Wings|^[LR](flap|brake|aileron)|^[LR]H(stab|elevator)|^hinge1', 4)]
R350 = [(r'^Fuselage(\.003)?$|^Cube\.005$|^doors$|^(left|right)?\.?door', 0), (r'^Fuselage\.000$', 11), (r'^Windshield$', 10), (r'^rudder|^winglet', 1), (r'^Nacelle|^eng\.reverser', 2), (r'^Cube\.030|^engine_chrome', 8), (r'^slat', 3), (r'^wing\.|^flap|^aileron|^sb\d|^hstab|^elevator|^Engine\.', 4)]
R737 = [(r'^fuselage$|^door[LR]|^Eexit|^cargodoor|^(lh|rhwtob)fairing', 0), (r'^windows\.ext', 10), (r'^windows\.frame', 11), (r'^vstab$|^rudder$|winglet', 1), (r'^slat|^(lh|rh)?i?oble|^ible', 3), (r'^ngww|^(lh|rh)ww', 9),
        (r'^(obwing|winginbd|panel|lowerpanel|rhpanel|rhlowerpanel|flap|aftflap|rhflap|rhaftflap|spoiler|fairing\d|FairingPylon)|aileron|stab$|elevator', 4)]
R320 = [(r'^Fuselage$|^Door[LR]\d$|^Cargo\d$|^MLGGearDoor.$|^NLGForewardDoor.$|^MLGWingDoor[LR]1$', 0), (r'^Windsheild$', 10), (r'^Rudder$|^Sharklet$|^Fin', 1), (r'^EngineLEAP.$|^Reverser.DoorLEAP$', 2), (r'^IntakeLEAP|^Slat', 3), (r'^Exhaust', 8),
        (r'^(Wings|Flap[LR]|Spoiler[LR]|Aileron|Fairing|Hstabs|Elevator|PylonLEAP)', 4), (r'^Static-Elements$', -1)]
# where each source's frame sits: (x of the nose wheel, height of the body axis in the file, height it stands at)
SPEC = dict(
  b777=dict(files=['Boeing-777-Flightgear/x/777-VMD/Models/Liveries-300ER/777-300.ac'], rules=R777, x0=-24.525, yc=0.0, ax=5.6, T=P.B777, near=16000, far=0, nose=-6.2, len=73.3, H=3.1, W=3.1, tl=20,
    win=dict(y=.187, h=.19, z0=2.0, z1=53.3, p=.5435), doors=[(.93,1.07,2.0),(11.46,1.07,2.0),(26.7,1.07,2.0),(41.15,1.07,2.0),(54.25,1.07,2.0)], exits=[], eng=(9.89, 2.71, 19.25, 1.98, 5.6), li=dict(x=31.0,y=7.25,z=40.1,ty=6.9,tz=67.2,top=8.8,topz=24.6)),
  a350=dict(files=['A350XWB/x/Models/A350XWB-900.ac'], rules=R350, x0=4.655, yc=1.535, ax=5.5, T=P.A350, near=15000, far=7500, nose=-4.56, len=65.4, H=3.045, W=3.04, tl=20,
    win=dict(y=.19, h=.20, z0=2.9, z1=48.4, p=.655), doors=[(2.15,1.07,2.0),(14.25,1.07,2.0),(33.35,1.07,2.0),(48.0,1.07,2.0)], exits=[], eng=(10.37, 2.49, 17.43, 1.96, 5.9), li=dict(x=32.2,y=8.6,z=41.2,ty=6.8,tz=60.8,top=8.6,topz=24)),
  b737=dict(files=['737-800YV/x/Models/%s.ac' % n for n in ('737-800', 'LWing', 'RWing', 'HorzStab', 'VertStab', 'winglet2')], rules=R737, x0=-15.5, yc=.58, ax=3.27, T=P.B737, near=12500, far=4000, nose=-4.31, len=38.1, H=2.0, W=1.88, tl=12,
    win=dict(y=.244, h=.165, z0=2.45, z1=24.85, p=.5085), doors=[(.93,.86,1.75),(27.6,.86,1.75)], exits=[(12.54,.5,.95),(13.28,.5,.95)], eng=(4.83, 1.72, 8.45, 1.16, 3.35), li=dict(x=17.2,y=3.9,z=19.4,ty=5.0,tz=33.9,top=5.35,topz=14.5)),
  a320=dict(files=None, rules=R320, ax=4.12, T=P.A320, near=12500, far=7500, nose=-5.0, len=37.4, H=2.07, W=1.975, tl=12.5,
    win=dict(y=.333, h=.165, z0=.7, z1=22.8, p=.5525), doors=[(-.3,.86,1.85),(24.3,.86,1.85)], exits=[(9.279,.5,.95),(10.129,.5,.95)], eng=(5.63, 2.06, 6.3, 1.2, 3.4), li=dict(x=16.9,y=4.96,z=15.72,ty=5.3,tz=32.6,top=6.42,topz=9.9)))
P.B777['ax'], P.A350['ax'], P.B737['ax'], P.A320['ax'] = 5.6, 5.5, 3.27, 4.12
P.A350['gear']['z'], P.B777['gear']['z'], P.B737['gear']['z'] = 28.8, 31.4, 15.8

def rule(rules, n):
    for r, k in rules:
        if re.search(r, n): return k
    return None
def source(t, S):
    """-> list of (name, reg, verts in our frame, faces)"""
    out = []
    if S['files']:
        for f in S['files']:
            for q in read_ac(os.path.join(SRC, f))[1]:
                k = rule(S['rules'], q['name']); v = q['verts']
                if k is None or v is None or not len(v): continue
                v = np.array(v); w = np.c_[-v[:, 2], v[:, 1] - S['yc'] + S['ax'], v[:, 0] - S['x0']]
                out.append((q['name'], k, w, [list(dict.fromkeys(x['idx'])) for x in q['faces']]))
    else:
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, '..', '..', 'assets', 'models', 'a320neo.glb'))
        for o in [o for o in bpy.data.objects if o not in before]:
            if o.type == 'MESH':
                k = rule(S['rules'], o.name); v = np.array([list(o.matrix_world @ x.co) for x in o.data.vertices]); w = np.c_[v[:, 0], v[:, 2], -v[:, 1]]; F = [list(p.vertices) for p in o.data.polygons]
                if k == -1:   # "Static-Elements": the fin and other fixed bits - keep the fin
                    F = [f for f in F if w[f][:, 1].min() > 5.7 and w[f][:, 2].min() > 20]; k = 1
                if k is not None: out.append((o.name, k, w, F))
            bpy.data.objects.remove(o)
    return out

def assemble(t, S):
    V, F, R = [], [], []; b = 0; ex, ey, ez, eR, eL = S['eng']
    def add(v, f, r):
        nonlocal b
        V.extend(map(tuple, v)); F.extend([tuple(int(i) + b for i in q) for q in f]); R.extend(r); b += len(v)
    for n, k, v, f in source(t, S):
        f = [q for q in f if len(q) > 2]; r = [k] * len(f)
        if k in (2, 8) and t != 'b737':   # nacelles: polished lip, dark inlet duct, by place
            for i, q in enumerate(f):
                c = v[q].mean(0); rr = math.hypot(abs(c[0]) - ex, c[1] - ey); a = (c[2] - ez) / eR
                if a < .16 and k == 2: r[i] = 3
                elif rr < eR * .84 and .1 < a < .9: r[i] = 9
        if re.match(r'entry[1-5]', n):   # cabin doors: only the outer skin (the source models the inside of each door too)
            q0 = np.hypot(v[:, 0], v[:, 1] - S['ax']); top = q0.max(); ok = [i for i, q in enumerate(f) if q0[q].min() > top - (.42 if n[5] in '15' else .13) and abs(v[q][:, 0]).min() > 1.6]; f = [f[i] for i in ok]; r = [r[i] for i in ok]
        if t == 'a320' and k == 0: r = [1 if v[q][:, 1].min() > S['ax'] + S['H'] + .12 and v[q][:, 2].min() > 22 else 0 for q in f]   # the fin is part of its body mesh
        add(v, f, r)
    m = P.Mesh(); P.gear(m, S['T'])
    for s in (-1, 1):
        if t == 'b737': P.engine(m, S['T']['eng'], s, S['T'], 2.35)
        else:   # fan disc and spinner
            P.revolve(m, [(.30 * eL, .84 * eR), (.295 * eL, .27 * eR), (.2 * eL, .15 * eR), (.13 * eL, .01 * eR)][::-1], (s * ex, ey, ez), [6, 6, 6], 24)
    if t == 'b777':   # its cockpit windows are one opening: glass across it, and the posts between the panes
        lo = [(-29.335,.57,0),(-29.33,.57,.1),(-29.25,.57,.26),(-29.18,.57,.38),(-29.1,.57,.53),(-28.98,.57,.75),(-28.88,.55,.93),(-28.67,.52,1.17),(-28.52,.5,1.31),(-28.14,.39,1.58),(-27.55,.49,1.79)]
        hi = [(-28.94,.97,0),(-28.87,.98,.15),(-28.79,1.0,.29),(-28.72,1.01,.41),(-28.65,1.02,.52),(-28.56,1.03,.64),(-28.47,1.04,.76),(-28.15,1.06,1.1),(-27.94,1.06,1.3),(-27.68,1.05,1.44),(-27.55,1.0,1.54)]
        T = lambda p, s, o=0: (s * (p[2] + o), p[1] + S['ax'] + o * .3, p[0] - S['x0'] - o)
        for s in (-1, 1):
            m.grid([[T(p, s) for p in lo], [T(p, s) for p in hi]], 10, close=False)
            for a, c, w in ((lo[0], hi[0], .035), (lo[6], hi[6], .05), (lo[8], (-28.05,1.06,1.2), .045)):
                d = np.array([.35 if a is lo[6] else .1, 0, .8 if a is lo[0] else .6]); d /= np.linalg.norm(d); d *= w; q = [np.array(a) - d, np.array(a) + d, np.array(c) + d, np.array(c) - d]
                if a is lo[0]: q = [np.array(a), np.array(a) + d, np.array(c) + d, np.array(c)]
                m.grid([[T(q[0], s, .012), T(q[1], s, .012)], [T(q[3], s, .012), T(q[2], s, .012)]], 11, close=False)
    add(m.v, m.f, m.r); return V, F, R

def build(t, S, target, base=None):
    V, F, R = base; me = bpy.data.meshes.new(t); me.from_pydata(V, [], F); me.update(); me.attributes.new('reg', 'INT', 'FACE').data.foreach_set('value', R); me.validate(clean_customdata=False)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.004); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=.0005); 
    # cabin windows are holes in some sources: close them (the shader paints the windows)
    E = {e for e in bm.edges if e.is_boundary}
    while E:
        st = [E.pop()]; comp = []
        while st:
            e = st.pop(); comp.append(e)
            for v in e.verts:
                for g in v.link_edges:
                    if g in E: E.discard(g); st.append(g)
        c = np.array([v.co[:] for e in comp for v in e.verts]); d = np.ptp(c, axis=0)
        if 6 <= len(comp) <= 60 and d.max() < .55 and abs(c[:, 0]).min() > S['W'] * .75 and all(e.link_faces[0][bm.faces.layers.int['reg']] == 0 for e in comp): bmesh.ops.holes_fill(bm, edges=comp, sides=80)
    bmesh.ops.triangulate(bm, faces=bm.faces); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    L = bm.faces.layers.int['reg']; keep = bm.verts.layers.deform.verify()
    for v in bm.verts:   # how freely the far-model reducer may simplify here: the nose and cockpit are kept, the rest thinned
        g = any(f[L] in (10, 11) for f in v.link_faces); nose = v.co.z < S['nose'] + 5.5 and v.co.y > S['ax'] - S['H'] - .1
        gear = any(f[L] in (5, 7) for f in v.link_faces); v[keep][0] = .02 if g else (.12 if target < 9000 else .2) if nose else .2 if gear and target > 9000 else 1.0
    bm.to_mesh(me); n = len(bm.faces); bm.free(); ob = bpy.data.objects.new(t, me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob; ob.vertex_groups.new(name='thin')
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    for _ in range(5):
        if len(me.polygons) <= target * 1.15: break
        d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = max(.05, target / len(me.polygons)); d.vertex_group = 'thin'; d.vertex_group_factor = 1.0; bpy.ops.object.modifier_apply(modifier='d')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(34 if target > 9000 else 40)); return ob, n

if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True); head, blob = {}, bytearray()
    def put(a): blob.extend(b'\0' * (-len(blob) % 4)); o = len(blob); blob.extend(a.tobytes()); return o
    for t, S in SPEC.items():
        base = assemble(t, S); lods = []
        for target in (S['near'], S['far']):
            if not target: lods.append(lods[0]); continue   # does not reduce cleanly, and only a few are ever parked: the near model again
            ob, n = build(t, S, target, base); p, nr, r, ix = P.pack(ob); lods.append(dict(n=len(p), i=len(ix), p=put(p), nr=put(nr), r=put(r), ix=put(ix)))
            print(t, 'from', n, '->', len(ix) // 3, 'tris', len(p), 'verts | span', (np.ptp(p[:, 0]) / 400).round(2), 'len', (np.ptp(p[:, 2]) / 400).round(2), 'top', p[:, 1].max() / 400, 'low', p[:, 1].min() / 400)
        ob = P.to_blender(t + '_far', P.aircraft(S['T']), .16); p, nr, r, ix = P.pack(ob); lods.append(dict(n=len(p), i=len(ix), p=put(p), nr=put(nr), r=put(r), ix=put(ix))); print(t, 'far away', len(ix) // 3)   # far away: a clean simple shape (parts.py)
        e = S['eng']; head[t] = dict(lods=lods, ax=S['ax'], H=S['H'], W=S['W'], nose=S['nose'], len=S['len'], tl=S['tl'], win=S['win'], mask=int(t == 'a350'), doors=S['doors'], exits=S['exits'], li=S['li'], eng=dict(x=e[0], y=e[1], z=e[2], R=e[3], L=e[4]), wb=S['T']['gear']['z'])
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 4)
    with open(OUT, 'wb') as f: f.write(struct.pack('<I', len(h)) + h + blob)
    print('fleet.bin', os.path.getsize(OUT) // 1024, 'KB')
