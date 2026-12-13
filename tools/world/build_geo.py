# Map data for the flight planner (vendor/geo/):
#   airports.json - airports with scheduled airline service (large and medium, OurAirports, public domain):
#                   [icao, iata, name, city, country, lat, lon, elevation ft, [[runway end, lat, lon, heading, length m, width m, displaced m], ...]]
#   land.json     - world land outlines (Natural Earth 1:50m land, public domain), simplified, as [[lon, lat, ...], ...] rings
import csv, json, math, sys, os
SRC = sys.argv[1]; OUT = sys.argv[2]
ap = {}
with open(os.path.join(SRC, 'airports.csv'), newline='', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        if r['type'] not in ('large_airport', 'medium_airport') or r['scheduled_service'] != 'yes': continue
        icao = r['icao_code'] or r['gps_code'] or r['ident']
        if not icao or len(icao) != 4: continue
        ap[r['ident']] = [icao, r['iata_code'] or '', r['name'], r['municipality'] or '', r['iso_country'], round(float(r['latitude_deg']), 5), round(float(r['longitude_deg']), 5), int(float(r['elevation_ft'] or 0)), []]
def num(x):
    try: return float(x)
    except: return None
with open(os.path.join(SRC, 'runways.csv'), newline='', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        a = ap.get(r['airport_ident'])
        if not a or r['closed'] == '1': continue
        la1, lo1, la2, lo2 = num(r['le_latitude_deg']), num(r['le_longitude_deg']), num(r['he_latitude_deg']), num(r['he_longitude_deg'])
        L = num(r['length_ft']); W = num(r['width_ft'])
        if None in (la1, lo1, la2, lo2) or not L or L < 5000: continue
        if r['surface'][:3].upper() not in ('ASP', 'CON', 'PEM', 'BIT', 'ASF', 'CEM', 'TAR') and 'ASP' not in r['surface'].upper() and 'CON' not in r['surface'].upper(): continue
        def brg(a1, o1, a2, o2):
            y = math.sin(math.radians(o2 - o1)) * math.cos(math.radians(a2)); x = math.cos(math.radians(a1)) * math.sin(math.radians(a2)) - math.sin(math.radians(a1)) * math.cos(math.radians(a2)) * math.cos(math.radians(o2 - o1))
            return round((math.degrees(math.atan2(y, x)) + 360) % 360, 1)
        a[8].append([r['le_ident'], round(la1, 6), round(lo1, 6), brg(la1, lo1, la2, lo2), round(L * 0.3048), round((W or 150) * 0.3048), round((num(r['le_displaced_threshold_ft']) or 0) * 0.3048)])
        a[8].append([r['he_ident'], round(la2, 6), round(lo2, 6), brg(la2, lo2, la1, lo1), round(L * 0.3048), round((W or 150) * 0.3048), round((num(r['he_displaced_threshold_ft']) or 0) * 0.3048)])
out = [a for a in ap.values() if a[8]]
out.sort(key=lambda a: a[0])
json.dump(out, open(os.path.join(OUT, 'airports.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print('airports', len(out), os.path.getsize(os.path.join(OUT, 'airports.json')))
# land: simplify (Douglas-Peucker, 0.03 degrees), drop tiny islands
G = json.load(open(os.path.join(SRC, 'ne_50m_land.geojson')))
def dp(pts, eps):
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy) or 1e-12
    dmax, idx = 0, 0
    for i in range(1, len(pts) - 1):
        d = abs(dy * pts[i][0] - dx * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / L
        if d > dmax: dmax, idx = d, i
    if dmax > eps: return dp(pts[:idx + 1], eps)[:-1] + dp(pts[idx:], eps)
    return [a, b]
rings = []
for ft in G['features']:
    geom = ft['geometry']; polys = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
    for poly in polys:
        ring = poly[0]
        if len(ring) < 8: continue
        xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
        if (max(xs) - min(xs)) * (max(ys) - min(ys)) < 0.05: continue
        k = max(range(len(ring)), key=lambda i: (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2)   # closed ring: split at its far point
        s = dp(ring[:k + 1], 0.03)[:-1] + dp(ring[k:], 0.03)
        if len(s) >= 4: rings.append([round(v, 2) for p in s for v in p])
json.dump(rings, open(os.path.join(OUT, 'land.json'), 'w'), separators=(',', ':'))
print('land rings', len(rings), os.path.getsize(os.path.join(OUT, 'land.json')))
