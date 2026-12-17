# Repaints the FlightGear A320 textures in the sim's own original livery (writes /tmp/a320fg/*.png, which
# import_fg_a320neo.py then uses). The original atlas is unpainted primer with a registration and engine-maker badges;
# here every painted surface gets its colour from where it sits on the aircraft (baked through the UVs), the panel
# lines, windows and doors are kept from the original's shading, and the registration and badges are removed.
# Livery: white body, navy belly that sweeps up toward the tail, a bright blue line above it, navy fin with blue and
# sky-blue diagonal bands, navy sharklets, light-grey wings and tailplane. No names, no logos.
import os, sys, numpy as np
from PIL import Image, ImageFilter, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ac3d import read_ac
FG = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/legoboyvdlp/a320-family'
RES = os.path.join(FG, 'Models', 'Fuselage', 'res'); OUT = '/tmp/a320fg'; os.makedirs(OUT, exist_ok=True)
NGX, GY = -13.655, -4.39
WHITE, NAVY, BLUE, SKY, GREY, RADOME = np.array([238, 240, 242]), np.array([22, 38, 92]), np.array([30, 127, 214]), np.array([125, 192, 240]), np.array([196, 200, 206]), np.array([214, 217, 221])

src = Image.open(os.path.join(RES, 'Fuse-Main.png')).convert('RGBA'); W, H = src.size
A = np.asarray(src).astype(np.float32); rgb = A[..., :3]
lum = rgb @ np.array([0.299, 0.587, 0.114])
base = np.asarray(Image.fromarray(lum.astype(np.uint8)).filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(10))).astype(np.float32)
detail = np.clip(lum / np.maximum(base, 1), 0.04, 1.25)          # panel lines, windows, door outlines, placards
detail[base < 45] = 1.0   # big dark areas of the old paint (the black radome, stripes) are paint, not detail
sat = rgb.max(-1) - rgb.min(-1)

out = rgb.copy(); painted = np.zeros((H, W), bool); nose = np.zeros((H, W), bool)
mats, objs = read_ac(os.path.join(RES, 'A320-216.ac'))
def cat(n):
    if n.startswith(('Wings', 'Flap', 'Aileron', 'Spoiler', 'Slat', 'Hstabs', 'Elevator', 'Fairing')): return 'grey'
    if n.startswith('Sharklet'): return 'navy'
    if n.startswith('Rudder'): return 'fin'
    return 'body'
def body_col(p):   # p: (N,3) in sim coords (x right, y up, z aft)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    c = np.tile(WHITE.astype(np.float32), (len(p), 1))
    # fin (above the crown, aft): navy with diagonal bands
    fin = (y > 6.05) & (z > 22.0)
    s = (z - 22.0) - (y - 6.0) * 0.62   # along-fin coordinate leaning back like the leading edge
    c[fin] = NAVY
    for (o, w, col) in ((3.2, 0.55, BLUE), (4.05, 0.22, SKY), (4.55, 0.1, WHITE)):
        m = fin & (s > o) & (s < o + w); c[m] = col
    # belly: below a line that runs low under the cabin and rises over the tail cone
    yb = 1.78 + np.clip((z - 15.0) / 17.0, 0, 1) ** 1.5 * 3.0
    yl = np.where(z < 15.0, 2.95, 2.95 + np.clip((z - 15.0) / 17.5, 0, 1) ** 1.6 * 2.45)
    belly = (y < yl) & ~fin
    c[belly] = NAVY
    acc = (y >= yl) & (y < yl + 0.14) & ~fin & (z > -3.6); c[acc] = BLUE
    # radome: light grey ahead of the seam
    c[(z < -3.62) & ~belly] = WHITE
    return c
for o in objs:
    if o['tex'] != 'Fuse-Main.png' or not len(o['verts']): continue
    k = cat(o['name']); V = o['verts']; S = np.stack([-V[:, 2], V[:, 1] - GY, V[:, 0] - NGX], 1)
    for f in o['faces']:
        if f['type'] != 0 or len(f['idx']) < 3: continue
        uv = np.array(f['uv']) * [W, H]; uv[:, 1] = H - uv[:, 1]; P = S[f['idx']]
        for t in range(1, len(f['idx']) - 1):
            tri = uv[[0, t, t + 1]]; tp = P[[0, t, t + 1]]
            x0, y0 = np.floor(tri.min(0)).astype(int) - 1; x1, y1 = np.ceil(tri.max(0)).astype(int) + 1
            x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, W - 1), min(y1, H - 1)
            if x1 < x0 or y1 < y0: continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            (ax, ay), (bx, by), (cx, cy) = tri; den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9: continue
            l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den; l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den; l3 = 1 - l1 - l2
            m = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
            if not m.any(): continue
            pts = (l1[m, None] * tp[0] + l2[m, None] * tp[1] + l3[m, None] * tp[2])
            col = {'grey': lambda p: np.tile(GREY.astype(np.float32), (len(p), 1)), 'navy': lambda p: np.tile(NAVY.astype(np.float32), (len(p), 1)), 'fin': body_col, 'body': body_col}[k](pts)
            yy, xx = gy[m].astype(int), gx[m].astype(int)
            out[yy, xx] = col; painted[yy, xx] = True
            nz = pts[:, 2] < -3.3
            if nz.any(): nose[yy[nz], xx[nz]] = True
# grow the paint a few pixels past the UV islands' edges so seams don't show the old colour
img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
grown = np.asarray(img.filter(ImageFilter.MaxFilter(5))).astype(np.float32)
# keep the original's detail (multiply), except saturated reds/yellows of placards & markings (kept as they were)
d = detail[..., None]; keep = (sat > 70)[..., None] & ~painted[..., None]
res = np.where(painted[..., None], out * np.where(d < 0.9, d, 1.0), rgb)
res = np.where(keep, rgb, res)
# remove the registration lettering (it sat on the rear fuselage, both sides): flatten detail there
reg = np.zeros((H, W), bool)
for (x0, y0, x1, y1) in ((2620, 420, 2940, 530), (2620, 1240, 2900, 1340)):
    reg[y0:y1, x0:x1] = True
res[reg & painted] = out[reg & painted]
# the nose: clean even paint all the way to the tip (the old black radome and its seam ring are gone)
res[nose & painted] = out[nose & painted]
Image.fromarray(np.dstack([np.clip(res, 0, 255), A[..., 3:]]).astype(np.uint8), 'RGBA').save(os.path.join(OUT, 'Fuse-Main.png'))
# engines: remove the maker badges (paint the cowl white there)
e = Image.open(os.path.join(RES, 'engine-leap1a.png')).convert('RGB'); dr = ImageDraw.Draw(e); s = e.size[0] / 1400
for (y0, y1) in ((115, 155), (370, 412), (990, 1032), (1244, 1287)):
    dr.rectangle((int(210 * s), int(y0 * s), int(328 * s), int(y1 * s)), fill=(240, 241, 243))
e.save(os.path.join(OUT, 'engine-leap1a.png'))
print('repainted', painted.sum(), 'px')
