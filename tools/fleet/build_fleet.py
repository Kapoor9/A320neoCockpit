"""Traffic aircraft for the cockpit's outside world, modelled in Blender: A320neo, 737 MAX 8, 777-300ER, A350-900.
Low-poly but lofted from real proportions (published length, span, height, wheelbase, track).  Run:
    python3 tools/fleet/build_fleet.py            (needs: pip install bpy)
Writes assets/models/fleet.bin (all types, a near and a far version of each; read by src/world/fleet.js).
Frame while modelling = the game's: x right, y up, z aft, nose-wheel contact point at 0, metres.
Part numbers ("reg", painted by the shader): 0 fuselage, 1 fin / winglet (airline colour), 2 nacelle, 3 bare metal,
4 wing grey, 5 tyre, 6 fan, 7 gear leg, 8 exhaust, 9 dark (intake duct)."""
import bpy, math, json, struct, os, sys
import numpy as np
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'models', 'fleet.bin')

def pchip(xs, ys):                       # smooth curve through points, no overshoot
    xs, ys = np.array(xs, float), np.array(ys, float); h = np.diff(xs); d = np.diff(ys) / h; m = np.zeros(len(xs))
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        if d[i-1] * d[i] > 0: w1, w2 = 2*h[i] + h[i-1], h[i] + 2*h[i-1]; m[i] = (w1 + w2) / (w1 / d[i-1] + w2 / d[i])
    def f(x):
        x = min(max(x, xs[0]), xs[-1]); i = min(max(np.searchsorted(xs, x) - 1, 0), len(h) - 1); t = (x - xs[i]) / h[i]
        return (2*t**3 - 3*t*t + 1)*ys[i] + (t**3 - 2*t*t + t)*h[i]*m[i] + (3*t*t - 2*t**3)*ys[i+1] + (t**3 - t*t)*h[i]*m[i+1]
    return f

class Mesh:
    def __init__(s): s.v, s.f, s.r = [], [], []
    def grid(s, rings, reg, close=True, cap0=False, cap1=False):   # loft: rings of equal length; reg = number or f(i, j)
        b, n = len(s.v), len(rings[0]); [s.v.extend(map(tuple, r)) for r in rings]
        for i in range(len(rings) - 1):
            for j in range(n if close else n - 1):
                k = (j + 1) % n; s.f.append((b+i*n+j, b+i*n+k, b+(i+1)*n+k, b+(i+1)*n+j)); s.r.append(reg(i, j) if callable(reg) else reg)
        R = lambda i, j: reg(i, j) if callable(reg) else reg
        if cap0: s.f.append(tuple(b+j for j in reversed(range(n)))); s.r.append(R(0, 0))
        if cap1: e = b + (len(rings)-1)*n; s.f.append(tuple(e+j for j in range(n))); s.r.append(R(len(rings)-2, 0))

# ------------------------------------------------------------------ parts
def fuselage(m, T, seg=28):
    N, L = T['nose'], T['len']; H, W = T['H'], T['W']; ns = T['ns']; tl = T['tl']
    top, bot, hw = pchip(*zip(*ns['top'])), pchip(*zip(*ns['bot'])), pchip(*zip(*ns['hw'])); nl = ns['top'][-1][0]
    tt, tb, tw = pchip(*zip(*tl['top'])), pchip(*zip(*tl['bot'])), pchip(*zip(*tl['hw'])); tz = L - tl['len']
    ds = [0.0] + [nl * (i / 17) ** 2.0 for i in range(1, 18)] + [nl + (tz - nl) * i / 4 for i in range(1, 4)] + [tz + tl['len'] * (i / 11) for i in range(12)]
    rings = []
    for d in ds:
        if d <= tz: t, b, w = top(d), bot(d), max(hw(d), 0.012)
        else: u = (d - tz) / tl['len']; t, b, w = tt(u) * H, tb(u) * H, tw(u) * W
        if d <= nl: t = max(t, b + 0.024)
        # widest point: at the axis along the cabin, following the middle of the section in the nose and tail
        c = (t + b) / 2 if d < nl or d > tz else 0.0; k = min(1, d / nl) if d < nl else 1; c = c * (1 if d > tz else 1 - 0.25 * k)
        c = min(max(c, b + (t-b)*0.3), t - (t-b)*0.3)
        rings.append([(w * math.sin(a), T['ax'] + c + ((t - c) if math.cos(a) >= 0 else (c - b)) * math.cos(a), N + d) for a in [2*math.pi*j/seg for j in range(seg)]])
    m.grid(rings, lambda i, j: 0, cap0=True, cap1=True)
    # APU outlet
    # wing-to-body fairing: a long smooth bulge under and beside the wing root
    z0, z1, w, dep = T['fair']; R = []
    for i in range(11):
        u = i / 10; e = math.sin(math.pi * u) ** 0.55; zc = z0 + (z1 - z0) * u
        R.append([(w * (0.55 + 0.45*e) * math.sin(a) * (1 if e > 0 else 0.6), T['ax'] - H*0.52 - (dep * e + 0) * max(0, math.cos(a)) * 1.0 + H*0.22*max(0, -math.cos(a)) * e - H*0.28*max(0, math.cos(a)), zc) for a in [2*math.pi*j/16 for j in range(16)]])
    m.grid(R, 0, cap0=True, cap1=True)

AF = [(1, 0), (.72, .55), (.42, .95), (.2, .92), (.07, .62), (.015, .3), (0, 0), (.015, -.26), (.07, -.46), (.25, -.62), (.5, -.5), (.75, -.2)]   # aerofoil: x/c, y in half-thickness
def surface(m, st, reg=4, le=3, cap=True):
    """A lifting surface through stations (x, y, zLE, chord, thickness/chord); works along any path (wing, winglet, fin)."""
    st = [np.array(s, float) for s in st]; rings = []
    for i, s in enumerate(st):
        a, b = st[max(0, i-1)], st[min(len(st)-1, i+1)]; t = np.array([b[0]-a[0], b[1]-a[1]]); t /= np.linalg.norm(t); n = np.array([-t[1], t[0]])
        if (n[1] < -1e-6) or (abs(n[1]) < 1e-6 and n[0] > 0): n = -n
        rings.append([(s[0] + n[0]*y*s[4]*s[3]*.5, s[1] + n[1]*y*s[4]*s[3]*.5, s[2] + x*s[3]) for x, y in AF])
    m.grid(rings, (lambda i, j: le if j in (4, 5, 6, 7) else reg) if le is not None else reg, cap1=cap, cap0=cap)

def revolve(m, prof, c, reg, seg=22, shape=None, cap1=False):
    rings = []
    for k, (z, r) in enumerate(prof):
        ring = []
        for j in range(seg):
            a = 2*math.pi*j/seg; x, y, zz = r*math.sin(a), r*math.cos(a), z
            if shape: x, y, zz = shape(k, j, x, y, zz)
            ring.append((c[0]+x, c[1]+y, c[2]+zz))
        rings.append(ring)
    m.grid(rings, (lambda i, j: reg[i]) if isinstance(reg, list) else reg, cap1=cap1)

def engine(m, E, s, T, wingy, seg=24):
    R, L, c = E['R'], E['L'], (s*E['x'], E['y'], E['z']); flat = E.get('flat', 1); ch = E.get('chev')
    droop = lambda k, j, x, y, z: (x * (1 + (1-flat)*.35*max(0, -y)/R), y * (flat if y < 0 else 1), z + (y / R) * 0.05 * R * (k < 5))
    def nac(k, j, x, y, z):
        x, y, z = droop(k if k < 9 else 9, j, x, y, z)
        if ch and k == 9: z += (0.07 if j % 2 else -0.06) * R * 1.5        # saw-tooth nozzle edge
        return x, y, z
    # duct -> lip -> cowl -> nozzle
    revolve(m, [(.30*L, .80*R), (.10*L, .79*R), (.025*L, .82*R), (0, .885*R), (.015*L, .935*R), (.08*L, .985*R), (.28*L, R), (.55*L, .985*R), (.8*L, .90*R), (L, .76*R)], c, [9, 9, 3, 3, 3, 2, 2, 2, 2], seg, nac)
    revolve(m, [(.26*L, .81*R), (.255*L, .27*R), (.17*L, .14*R), (.12*L, .01*R)][::-1], c, [6, 6, 6], seg)       # spinner and fan disc
    revolve(m, [(L*.985, .745*R), (.80*L, .72*R)], c, 9, seg, nac if False else None)                             # inside of the nozzle
    revolve(m, [(.78*L, .74*R), (.80*L, .57*R), (1.0*L, .54*R), (1.0*L + .42*R, .44*R), (1.0*L + .75*R, .35*R)], c, [9, 2 if not ch else 3, 8, 8], 18)   # core cowl
    revolve(m, [(L + .70*R, .34*R), (L + .72*R, .25*R), (L + 1.0*R, .19*R), (L + 1.5*R, .03*R)], c, 8, 12, cap1=True)     # exhaust plug
    # pylon: from the cowl top back under the wing
    x, w = c[0], .13*R + .06; z0, zb = c[2] + .22*L, E['pz']; yt = c[1] + R*.93
    P = [(z0, yt-.1, yt+.02, .02), (z0+.25*L, yt-.35, yt+.12*R+.03, w), (c[2]+.95*L, c[1]+.5*R, wingy-.02, w), (zb-1.4*R, wingy-.42*R, wingy, w*.8), (zb+.4*R, wingy-.12, wingy-.04, .03)]
    m.grid([[(x-wd, a, z), (x+wd, a, z), (x+wd, (a+b)/2, z), (x+wd*.8, b, z), (x-wd*.8, b, z), (x-wd, (a+b)/2, z)] for z, a, b, wd in P], 4, cap0=True, cap1=True)

def tube(m, a, b, r, reg, seg=8, r2=None):
    a, b = np.array(a, float), np.array(b, float); d = b - a; d /= np.linalg.norm(d); u = np.cross(d, [0, 0, 1] if abs(d[2]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(d, u)
    m.grid([[tuple(p + rr*(math.cos(2*math.pi*j/seg)*u + math.sin(2*math.pi*j/seg)*v)) for j in range(seg)] for p, rr in ((a, r), (b, r2 or r))], reg, cap0=True, cap1=True)
def wheel(m, x, z, r, w, seg=14):
    pr = [(-.5*w, .45*r), (-.42*w, .55*r), (-.5*w, .62*r), (-.42*w, .93*r), (-.2*w, r), (.2*w, r), (.42*w, .93*r), (.5*w, .62*r), (.42*w, .55*r), (.5*w, .45*r)]
    m.grid([[(x + dx, r + rr*math.cos(2*math.pi*j/seg), z + rr*math.sin(2*math.pi*j/seg)) for j in range(seg)] for dx, rr in pr], lambda i, j: 7 if i in (0, 1, 7, 8) else 5, cap0=True, cap1=True)
def plate(m, p, t, reg):   # thin quad with thickness along x
    m.grid([[(q[0]+d, q[1], q[2]) for q in p] for d in (-t/2, t/2)], reg, cap0=True, cap1=True)

def gear(m, T):
    G = T['gear']; r, w = G['wr'], G['ww']
    for s in (-1, 1):
        x = s*G['x']; ya = G['top']
        tube(m, (x, r, G['z']), (x, ya*.55, G['z']), .10*T['k'], 3); tube(m, (x, ya*.5, G['z']), (x - s*.15, ya, G['z']-.1), .17*T['k'], 7)
        tube(m, (x, ya*.55, G['z']), (x - s*1.5*T['k'], ya, G['z']-.1), .08*T['k'], 7); tube(m, (x, ya*.6, G['z']), (x, ya, G['z']+1.1*T['k']), .06*T['k'], 7)
        n, p = G['n'], G['pitch']; z0 = G['z'] - (n-1)*p/2
        if n > 1: tube(m, (x, r, z0), (x, r, z0+(n-1)*p), .15*T['k'], 7)
        for k in range(n):
            tube(m, (x-w, r, z0+k*p), (x+w, r, z0+k*p), .08*T['k'], 7, 6)
            for q in (-1, 1): wheel(m, x + q*(w*.5 + G['gap']), z0 + k*p, r, w)
        if G['door']: plate(m, [(x + s*.42*T['k'], ya*.98, G['z']-.55*T['k']), (x + s*.42*T['k'], ya*.98, G['z']+.65*T['k']), (x + s*.40*T['k'], ya*.42, G['z']+.5*T['k']), (x + s*.40*T['k'], ya*.42, G['z']-.4*T['k'])], .05, 4)
    r, w, y = G['nr'], G['nw'], T['ax'] - T['H']*.86
    tube(m, (0, r, 0), (0, y*.6, 0), .075*T['k'], 3); tube(m, (0, y*.5, 0), (0, y+.35, .05), .12*T['k'], 7); tube(m, (0, y*.62, 0), (0, y+.2, -1.3*T['k']), .06*T['k'], 7)
    for q in (-1, 1):
        wheel(m, q*(w*.5+.1), 0, r, w, 12); plate(m, [(q*.42*T['k'], y+.25, .5), (q*.42*T['k'], y+.25, 1.9*T['k']), (q*.5*T['k'], y-.5*T['k'], 1.8*T['k']), (q*.5*T['k'], y-.5*T['k'], .55)], .04, 0)

def aircraft(T):
    m = Mesh(); fuselage(m, T)
    for s in (-1, 1):
        for path in T['wing']: surface(m, [(s*x, y, z, c, t) for x, y, z, c, t in path['p']], path.get('reg', 4), path.get('le', 3))
        surface(m, [(s*x, y, z, c, t) for x, y, z, c, t in T['stab']])
        for x, y, z, l, r in T['canoe']:       # flap-track fairings under the trailing edge
            m.grid([[(s*x + rr*.55*math.cos(a), y + rr*math.sin(a) + dy, z + d*l) for a in [2*math.pi*j/7 for j in range(7)]] for d, rr, dy in ((0, .02, .12*r), (.25, .8*r, 0), (.6, r, -.1*r), (1, .03, .25*r))], 4, cap0=True, cap1=True)
        engine(m, T['eng'], s, T, T['eng']['wy'])
    surface(m, T['fin'], 1, None); gear(m, T)
    for x, y, z, h, c in T.get('ant', []): plate(m, [(0, y, z), (0, y, z+c), (0, y+h, z+c*1.0), (0, y+h, z+c*.55)], .05, 0)
    return m

# ------------------------------------------------------------------ the four types
def nose(top, bot, hw): return dict(top=top, bot=bot, hw=hw)
A320 = dict(nose=-5.07, len=37.57, ax=4.12, H=2.07, W=1.975, k=1.0, fair=(7.2, 18.6, 2.08, .30),
  ns=nose([(0,-.62),(.04,-.42),(.13,-.22),(.34,-.03),(.58,.13),(.93,.36),(1.2,.56),(1.77,1.08),(2.25,1.44),(3.1,1.78),(4.2,1.98),(6.2,2.07)], [(0,-.62),(.04,-.80),(.13,-1.0),(.34,-1.17),(.58,-1.31),(.93,-1.47),(1.41,-1.62),(2.25,-1.78),(3.1,-1.87),(4.4,-1.97),(6.2,-2.07)], [(0,0),(.04,.2),(.13,.36),(.34,.56),(.58,.73),(.93,.93),(1.41,1.17),(1.77,1.33),(2.25,1.51),(3.1,1.73),(4.2,1.89),(6.2,1.975)]),
  tl=dict(len=12.6, top=[(0,1),(.4,.99),(.7,.93),(.9,.84),(1,.76)], bot=[(0,-1),(.15,-.95),(.4,-.55),(.7,.03),(.9,.38),(1,.52)], hw=[(0,1),(.2,.97),(.45,.79),(.7,.50),(.9,.23),(1,.09)]),
  wing=[dict(p=[(0,2.55,8.0,8.2,.14),(1.9,2.62,9.35,6.9,.15),(6.4,3.0,11.75,3.95,.118),(12,3.45,14.7,2.65,.11),(16.6,3.86,17.1,1.62,.105),(17.15,3.98,17.45,1.5,.10)]),
        dict(reg=1, le=None, p=[(17.15,3.98,17.45,1.5,.10),(17.5,4.12,17.75,1.36,.09),(17.72,4.45,18.1,1.2,.08),(17.82,5.2,18.75,.95,.075),(17.9,6.35,19.6,.5,.07)])],
  stab=[(0,5.1,26.6,4.0,.10),(1.0,5.15,27.2,3.4,.10),(6.22,5.67,30.2,1.35,.09)],
  fin=[(0,5.2,23.6,7.4,.09),(0,6.05,25.2,5.65,.10),(0,11.95,30.0,1.95,.09)],
  canoe=[(4.0,2.55,14.6,3.2,.26),(8.4,2.95,14.6,3.0,.24),(12.4,3.28,16.0,2.5,.2)],
  eng=dict(x=5.75,y=2.12,z=7.45,R=1.22,L=3.55,wy=2.95,pz=14.6),
  gear=dict(x=3.79,z=12.64,n=1,pitch=0,wr=.58,ww=.42,gap=.22,top=2.6,door=True,nr=.38,nw=.22), ant=[(0,6.17,4,.35,.4),(0,6.17,14,.35,.4)],
  win=dict(y=.24,h=.17,z0=1.4,z1=25.2,p=.533), ck=dict(zc=-2.12, w=[(1.5,45,.52,.45,1.24,1.24),(47.5,77,.43,.43,1.22,1.22),(80,100,.43,.55,1.21,.90)]), doors=[(.55,.81,1.85),(26.0,.81,1.85)], exits=[(9.9,.5,1.0),(11.0,.5,1.0)],
  li=dict(x=17.7,y=4.2,z=17.9,ty=5.4,tz=32.4,top=6.3,topz=12.5))
B737 = dict(nose=-3.95, len=38.15, ax=3.27, H=2.0, W=1.88, k=.92, fair=(8.0, 20.4, 1.98, .26),
  # the 737's own nose: pointed, low, with a steep two-piece windscreen standing on it
  ns=nose([(0,-.47),(.05,-.33),(.14,-.21),(.3,-.08),(.55,.08),(1.05,.31),(1.5,.52),(2.0,.95),(2.5,1.26),(3.2,1.52),(4.5,1.85),(6.4,2.0)], [(0,-.47),(.05,-.62),(.14,-.75),(.3,-.88),(.55,-1.03),(1.05,-1.26),(2.2,-1.62),(3.2,-1.83),(4.8,-1.97),(6.4,-2.0)], [(0,0),(.05,.18),(.14,.32),(.3,.50),(.55,.68),(1.05,.95),(1.6,1.17),(2.2,1.37),(3.2,1.61),(4.8,1.81),(6.4,1.88)]),
  tl=dict(len=13.2, top=[(0,1),(.45,.985),(.75,.92),(.92,.82),(1,.70)], bot=[(0,-1),(.12,-.95),(.38,-.68),(.62,-.32),(.88,.09),(1,.30)], hw=[(0,1),(.2,.96),(.45,.77),(.7,.48),(.9,.22),(1,.10)]),
  wing=[dict(p=[(0,2.0,9.3,9.0,.14),(1.8,2.1,10.75,7.3,.15),(5.6,2.5,12.9,4.35,.12),(11.5,3.12,16.1,2.85,.11),(16.5,3.68,18.85,1.62,.10),(17.0,3.76,19.15,1.5,.10)]),
        dict(reg=1, le=None, p=[(17.0,3.76,19.15,1.5,.10),(17.3,3.95,19.4,1.35,.08),(17.5,4.4,19.8,1.15,.07),(17.8,5.6,20.75,.75,.07),(17.95,6.25,21.5,.28,.07)]),
        dict(reg=1, le=None, p=[(16.95,3.72,19.35,1.2,.08),(17.3,3.35,19.75,.95,.07),(17.75,2.72,20.45,.3,.07)])],
  stab=[(0,4.15,30.0,4.4,.10),(1.0,4.3,30.6,3.8,.10),(7.17,5.1,34.15,1.3,.09)],
  # the long dorsal fillet in front of the fin is a 737 trademark
  fin=[(0,5.0,23.6,10.3,.03),(0,5.45,25.4,8.6,.04),(0,6.5,28.75,5.35,.09),(0,12.2,33.65,1.85,.09)],
  canoe=[(3.2,2.0,16.9,2.6,.24),(7.9,2.5,16.2,2.8,.22),(11.8,2.88,17.6,2.3,.18)],
  eng=dict(x=4.83,y=1.72,z=8.55,R=1.16,L=3.35,wy=2.42,pz=15.4,flat=.90,chev=True),
  gear=dict(x=2.86,z=15.6,n=1,pitch=0,wr=.56,ww=.40,gap=.2,top=2.0,door=True,nr=.34,nw=.2), ant=[(0,5.25,5,.33,.4),(0,5.25,16,.33,.4)],
  win=dict(y=.26,h=.165,z0=2.2,z1=28.4,p=.508), ck=dict(zc=-1.2, w=[(1.8,46,.50,.47,1.06,1.06),(49,76,.45,.29,1.05,1.04),(79,102,.29,.56,1.03,.90)]), doors=[(1.35,.8,1.83),(29.2,.8,1.8)], exits=[(14.0,.5,.95),(15.0,.5,.95)],
  li=dict(x=17.2,y=3.95,z=19.4,ty=5.0,tz=34.2,top=5.35,topz=14.5))
B777 = dict(nose=-5.9, len=73.2, ax=5.45, H=3.1, W=3.1, k=1.55, fair=(16.5, 38.5, 3.3, .42),
  ns=nose([(0,-.6),(.05,-.36),(.14,-.18),(.3,-.02),(.6,.19),(1.0,.42),(1.35,.66),(1.9,1.29),(2.54,1.78),(3.2,2.10),(4.7,2.48),(6.3,2.80),(7.8,3.01),(9.8,3.1)], [(0,-.6),(.05,-.80),(.14,-.95),(.3,-1.12),(.6,-1.36),(1.04,-1.62),(2.1,-2.02),(3.6,-2.46),(5.5,-2.84),(7.1,-3.01),(9.8,-3.1)], [(0,0),(.05,.30),(.14,.52),(.3,.78),(.6,1.09),(1.04,1.40),(2.1,1.92),(3.6,2.42),(5.5,2.82),(7.4,3.02),(9.8,3.1)]),
  tl=dict(len=20.5, top=[(0,1),(.4,.99),(.7,.93),(.9,.84),(1,.78)], bot=[(0,-1),(.18,-.90),(.45,-.53),(.7,-.14),(.9,.17),(1,.32)], hw=[(0,1),(.2,.97),(.45,.79),(.7,.48),(.88,.20),(.96,.07),(1,.02)]),
  wing=[dict(p=[(0,3.55,18.0,17.0,.13),(3.0,3.7,20.5,14.0,.14),(10.4,4.35,25.8,8.6,.115),(20,5.35,32.5,5.7,.10),(28.4,6.35,38.35,3.3,.095),(30.4,6.62,40.1,2.35,.09),(31.7,6.8,41.7,1.4,.085),(32.4,6.9,42.9,.45,.08)])],
  stab=[(0,6.7,57.0,8.4,.10),(1.6,6.8,58.2,7.4,.10),(10.75,7.7,65.2,2.6,.09)],
  fin=[(0,8.1,52.0,12.2,.06),(0,8.85,54.4,10.0,.10),(0,18.6,63.5,3.5,.09)],
  canoe=[(6.2,3.75,31.6,6.0,.5),(13.6,4.35,32.6,5.4,.42),(19.4,4.9,35.6,4.4,.36),(24.6,5.45,38.0,3.6,.28)],
  eng=dict(x=9.6,y=3.02,z=18.3,R=2.02,L=5.7,wy=4.2,pz=30.4),
  gear=dict(x=5.49,z=31.22,n=3,pitch=1.45,wr=.67,ww=.5,gap=.42,top=3.9,door=True,nr=.54,nw=.38), ant=[(0,8.5,9,.4,.6),(0,8.5,26,.4,.6)],
  win=dict(y=.22,h=.19,z0=2.0,z1=56.2,p=.533), ck=dict(zc=-3.0, w=[(1.5,46,.60,.54,1.36,1.38),(48.5,76,.52,.40,1.38,1.36),(78.5,100,.40,.66,1.35,1.08)]), doors=[(.9,1.07,1.95),(13.3,1.07,1.95),(26.5,1.07,1.95),(42.5,1.07,1.95),(57.0,1.07,1.95)], exits=[],
  li=dict(x=31.8,y=6.9,z=41.9,ty=7.2,tz=67.2,top=8.7,topz=27))
A350 = dict(nose=-4.75, len=65.1, ax=5.35, H=3.045, W=2.98, k=1.5, fair=(14.2, 36.0, 3.2, .42),
  # one unbroken curve from the tip over the windscreen (no step), as on the real nose
  ns=nose([(0,-1.31),(.06,-1.05),(.16,-.88),(.33,-.68),(.7,-.36),(1.17,-.02),(1.8,.47),(2.57,1.15),(3.4,1.70),(4.25,2.09),(6.2,2.61),(9.0,2.94),(11.8,3.045)], [(0,-1.31),(.06,-1.55),(.16,-1.72),(.33,-1.92),(.7,-2.16),(1.45,-2.44),(2.85,-2.79),(4.25,-2.98),(5.8,-3.04),(11.8,-3.045)], [(0,0),(.06,.36),(.16,.60),(.33,.86),(.7,1.23),(1.45,1.72),(2.85,2.28),(4.25,2.62),(6.2,2.87),(8.5,2.97),(11.8,2.98)]),
  tl=dict(len=21.1, top=[(0,1),(.22,.99),(.45,.92),(.7,.79),(.86,.69),(1,.52)], bot=[(0,-1),(.08,-.98),(.22,-.87),(.38,-.65),(.59,-.32),(.8,0),(1,.33)], hw=[(0,1),(.2,.97),(.45,.79),(.7,.50),(.9,.22),(1,.09)]),
  wing=[dict(p=[(0,3.4,15.6,16.0,.13),(2.9,3.55,18.0,13.2,.14),(10.8,4.25,23.6,7.9,.115),(20,5.15,29.8,5.1,.10),(27.2,5.95,34.7,3.2,.095),(29.4,6.35,36.35,2.55,.09),(30.7,6.85,37.6,2.05,.085)]),
        dict(reg=4, p=[(30.7,6.85,37.6,2.05,.085),(31.55,7.45,38.7,1.55,.08),(32.1,8.15,39.8,1.05,.075),(32.38,8.85,40.9,.4,.07)])],
  stab=[(0,6.8,52.6,7.6,.10),(1.5,6.9,53.7,6.6,.10),(9.4,7.6,59.5,2.4,.09)],
  fin=[(0,7.7,47.4,10.4,.03),(0,8.25,49.4,8.3,.05),(0,8.9,50.9,6.7,.10),(0,16.3,58.2,3.45,.09),(0,17.0,59.2,2.6,.08)],
  canoe=[(6.0,3.6,29.0,5.6,.46),(13.0,4.2,29.8,5.0,.4),(19.2,4.8,32.6,4.0,.32),(24.4,5.35,34.9,3.2,.25)],
  eng=dict(x=10.45,y=2.92,z=16.9,R=1.95,L=5.6,wy=4.05,pz=28.0),
  gear=dict(x=5.3,z=28.66,n=2,pitch=2.0,wr=.7,ww=.52,gap=.45,top=3.8,door=True,nr=.53,nw=.38), ant=[(0,8.35,8,.4,.6),(0,8.35,23,.4,.6)],
  win=dict(y=.20,h=.20,z0=2.3,z1=50.4,p=.533), ck=dict(zc=-1.3, mask=1, w=[(1.5,41,.50,.38,1.20,1.24),(43.5,72,.35,.27,1.25,1.22),(75,99,.27,.50,1.21,.82)]), doors=[(1.2,1.07,1.95),(14.6,1.07,1.95),(35.6,1.07,1.95),(51.2,1.07,1.95)], exits=[],
  li=dict(x=31.6,y=7.6,z=38.9,ty=7.0,tz=60.2,top=8.55,topz=24))
TYPES = dict(a320=A320, b737=B737, b777=B777, a350=A350)

# ------------------------------------------------------------------ Blender: mesh, tidy normals, far version, export
def to_blender(name, m, ratio):
    me = bpy.data.meshes.new(name); me.from_pydata(m.v, [], m.f); me.update()
    at = me.attributes.new('reg', 'INT', 'FACE'); at.data.foreach_set('value', m.r)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    if ratio < 1: d = ob.modifiers.new('far', 'DECIMATE'); d.ratio = ratio; bpy.ops.object.modifier_apply(modifier='far')
    t = ob.modifiers.new('tri', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='tri')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38 if ratio == 1 else 50)); return ob
def pack(ob):
    me = ob.data; reg = [a.value for a in me.attributes['reg'].data]; P, N, R, I, key = [], [], [], [], {}
    cn = me.corner_normals
    for p in me.polygons:
        for li in p.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co; n = cn[li].vector; k = (*[round(c*400) for c in v], *[round(c*127) for c in n], reg[p.index])
            if k not in key: key[k] = len(P); P.append(k[:3]); N.append(k[3:6]); R.append(k[6])
            I.append(key[k])
    return np.array(P, '<i2'), np.array(N, 'i1'), np.array(R, 'u1'), np.array(I, '<u2')

if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True); head, blob = {}, b''
    def put(a):
        global blob
        blob += b'\0' * (-len(blob) % 4); o = len(blob); blob += a.tobytes(); return o
    for name, T in TYPES.items():
        m = aircraft(T); lods = []
        for ratio in (1, .16):
            ob = to_blender(f'{name}{"" if ratio == 1 else "_far"}', m, ratio); P, N, R, I = pack(ob); lods.append(dict(n=len(P), i=len(I), p=put(P), nr=put(N), r=put(R), ix=put(I)))
            print(name, ratio, 'verts', len(P), 'tris', len(I)//3, 'span', round((P[:,0].max()-P[:,0].min())/400, 2), 'len', round((P[:,2].max()-P[:,2].min())/400, 2), 'height', round(P[:,1].max()/400, 2), 'low', P[:,1].min()/400)
        head[name] = dict(lods=lods, ax=T['ax'], H=T['H'], W=T['W'], nose=T['nose'], len=T['len'], tl=T['tl']['len'], win=T['win'], ck=T['ck'], doors=T['doors'], exits=T['exits'], li=T['li'], eng={k: T['eng'][k] for k in ('x', 'y', 'z', 'R', 'L')}, wb=T['gear']['z'])
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 4)
    with open(OUT, 'wb') as f: f.write(struct.pack('<I', len(h)) + h + blob)
    print('fleet.bin', os.path.getsize(OUT) // 1024, 'KB')
    if '--blend' in sys.argv: bpy.ops.wm.save_as_mainfile(filepath='/tmp/fleet.blend')
