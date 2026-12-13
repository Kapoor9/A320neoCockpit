# Builds a tiny local 3D Tiles set at the airport (flat ground 30 m above ours, a tower inside the fence and one
# outside) to test the photo-scenery code without internet: open cockpit.html?phototest=/tmp-tiles/tileset.json
import json, math, struct, sys, os
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
lat, lon, h = math.radians(28.55563), math.radians(77.09519), 210.0
a, f = 6378137.0, 1 / 298.257223563; e2 = f * (2 - f)
N = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
X = ((N + h) * math.cos(lat) * math.cos(lon), (N + h) * math.cos(lat) * math.sin(lon), (N * (1 - e2) + h) * math.sin(lat))
E = (-math.sin(lon), math.cos(lon), 0); Nn = (-math.sin(lat) * math.cos(lon), -math.sin(lat) * math.sin(lon), math.cos(lat)); Up = (math.cos(lat) * math.cos(lon), math.cos(lat) * math.sin(lon), math.sin(lat))
T = [*E, 0, *Nn, 0, *Up, 0, *X, 1]   # column-major ENU frame
pos, col, idx = [], [], []
def quad(p, c):
    b = len(pos) // 3
    for v in p: pos.extend(v); col.extend(c)
    idx.extend([b, b + 1, b + 2, b, b + 2, b + 3])
def box(e, n, w, hh, c):   # glTF y-up: x = east, y = up, z = -north
    x0, x1, z0, z1 = e - w, e + w, -n - w, -n + w
    quad([(x0, hh, z0), (x0, hh, z1), (x1, hh, z1), (x1, hh, z0)], c)
    for (p, q) in [((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x1, z1), (x0, z1)), ((x0, z1), (x0, z0))]:
        quad([(p[0], 0, p[1]), (q[0], 0, q[1]), (q[0], hh, q[1]), (p[0], 0, p[1])][:3] + [(p[0], hh, p[1])], c)
S, G = 7000, 70
for i in range(-S, S, 500):
    for j in range(-S, S, 500):
        c = (0.35, 0.55, 0.3) if ((i + j) // 500) % 2 else (0.55, 0.5, 0.35)
        quad([(i, 0, j), (i, 0, j + 500), (i + 500, 0, j + 500), (i + 500, 0, j)], c)
box(0, 1000, 25, 60, (0.9, 0.2, 0.2))      # inside the fence: must be pressed flat
box(-500, -3600, 25, 60, (0.2, 0.3, 0.9))  # outside: stays standing
pb = struct.pack('<%df' % len(pos), *pos); cb = struct.pack('<%df' % len(col), *col); ib = struct.pack('<%dI' % len(idx), *idx)
xs, ys, zs = pos[0::3], pos[1::3], pos[2::3]
g = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
     "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "COLOR_0": 1}, "indices": 2, "material": 0}]}],
     "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1]}, "extensions": {"KHR_materials_unlit": {}}}], "extensionsUsed": ["KHR_materials_unlit"],
     "buffers": [{"byteLength": len(pb) + len(cb) + len(ib)}],
     "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(pb)}, {"buffer": 0, "byteOffset": len(pb), "byteLength": len(cb)}, {"buffer": 0, "byteOffset": len(pb) + len(cb), "byteLength": len(ib)}],
     "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(pos) // 3, "type": "VEC3", "min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]},
                   {"bufferView": 1, "componentType": 5126, "count": len(col) // 3, "type": "VEC3"},
                   {"bufferView": 2, "componentType": 5125, "count": len(idx), "type": "SCALAR"}]}
js = json.dumps(g).encode(); js += b' ' * (-len(js) % 4); bin_ = pb + cb + ib; bin_ += b'\0' * (-len(bin_) % 4)
glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bin_
open(os.path.join(out, 'ground.glb'), 'wb').write(glb)
ts = {"asset": {"version": "1.1"}, "geometricError": 2000, "root": {"transform": T, "boundingVolume": {"sphere": [0, 0, 0, 11000]}, "geometricError": 0, "refine": "REPLACE", "content": {"uri": "ground.glb"}}}
json.dump(ts, open(os.path.join(out, 'tileset.json'), 'w'))
print('ok', len(pos) // 3, 'vertices')
