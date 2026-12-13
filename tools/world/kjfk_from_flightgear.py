# JFK ground layout for the sim, from FlightGear's TerraSync airport data (GPL-2.0-or-later):
#   KJFK.groundnet.xml (taxi network, gates, push-back points), KJFK.threshold.xml (runway ends, displaced thresholds)
# Writes src/world/apt/kjfk-data.js: runways, taxi network (junctions joined into polylines), holding points,
# gates and the airport fence. Taxiway names are not in the data: long straight runs get letters (the two rings round
# the terminals become A and B, as at the real airport); the rest are labels, not the real chart's names.
import xml.etree.ElementTree as ET, math, json, sys, collections, os
HERE = os.path.dirname(os.path.abspath(__file__))
G = ET.parse(os.path.join(HERE, 'KJFK.groundnet.xml')).getroot()
TH = ET.parse(os.path.join(HERE, 'KJFK.threshold.xml')).getroot()
O_LAT, O_LON = 40.63975, -73.77893
KX, KY = 111320 * math.cos(math.radians(O_LAT)), 110574
EN = lambda lat, lon: (round((lon - O_LON) * KX, 1), round((lat - O_LAT) * KY, 1))
def dm(s):
    h, rest = s[0], s[1:].split(); v = float(rest[0]) + float(rest[1]) / 60
    return -v if h in 'SW' else v
d = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])

# ---------------------------------------------------------------- runways
WID = {'4L': 46, '4R': 61, '13L': 46, '13R': 61}
rw = []
for r in TH.findall('runway'):
    t = r.findall('threshold'); ends = []
    for x in t:
        des = x.find('rwy').text.lstrip('0'); ends.append((des, EN(float(x.find('lat').text), float(x.find('lon').text)), float(x.find('displ-m').text)))
    ends.sort(key=lambda e: int(''.join(c for c in e[0] if c.isdigit())))
    (le, a, dle), (he, b, dhe) = ends
    rw.append({'id': f'{le}/{he}', 'le': le, 'he': he, 'a': a, 'b': b, 'w': WID[le], 'dLe': dle, 'dHe': dhe})
def rframe(r):
    dx, dy = r['b'][0] - r['a'][0], r['b'][1] - r['a'][1]; L = math.hypot(dx, dy); u = (dx / L, dy / L); n = (-u[1], u[0])
    return L, u, n
def S(r, p):
    L, u, n = rframe(r); q = (p[0] - r['a'][0], p[1] - r['a'][1]); return q[0] * u[0] + q[1] * u[1], q[0] * n[0] + q[1] * n[1], L
def on_runway(p, tol=30):
    for r in rw:
        s, dd, L = S(r, p)
        if -60 < s < L + 60 and abs(dd) < tol: return r['id']
    return None

# ---------------------------------------------------------------- raw network
park = {int(p.get('index')): p for p in G.find('parkingList')}
nodes = {}
for n in G.find('TaxiNodes'):
    i = int(n.get('index')); nodes[i] = {'p': EN(dm(n.get('lat')), dm(n.get('lon'))), 'rw': n.get('isOnRunway') == '1', 'pb': n.get('holdPointType') == 'PushBack'}
und = {}
for s in G.find('TaxiWaySegments'):
    a, b = int(s.get('begin')), int(s.get('end')); k = (min(a, b), max(a, b))
    und[k] = und.get(k, False) or s.get('isPushBackRoute') == '1'
# taxi graph: node-node segments that are not push-back routes
adj = collections.defaultdict(set)
for (a, b), pb in und.items():
    if a in park or b in park or pb: continue
    if a in nodes and b in nodes and d(nodes[a]['p'], nodes[b]['p']) > 0.5: adj[a].add(b); adj[b].add(a)
# keep the biggest connected part
seen, comps = set(), []
for s0 in list(adj):
    if s0 in seen: continue
    comp, st = [], [s0]; seen.add(s0)
    while st:
        u = st.pop(); comp.append(u)
        for v in adj[u]:
            if v not in seen: seen.add(v); st.append(v)
    comps.append(comp)
main = set(max(comps, key=len)); print('nodes in main network', len(main), 'of', len(adj))
for u in list(adj):
    if u not in main: del adj[u]
for u in adj: adj[u] &= main

# ---------------------------------------------------------------- gates (stands)
NOSE_FWD = 0.0   # FlightGear's parking point taken as the nose-wheel stop point
stands = []
for i, p in park.items():
    nm = p.get('name') or ''
    if p.get('type') != 'gate' or not nm.startswith('T'): continue
    term = nm.rstrip('-'); hdg = float(p.get('heading')); pos = EN(dm(p.get('lat')), dm(p.get('lon')))
    fwd = (math.sin(math.radians(hdg)), math.cos(math.radians(hdg)))
    stop = (round(pos[0] + fwd[0] * NOSE_FWD, 1), round(pos[1] + fwd[1] * NOSE_FWD, 1))
    pbn = int(p.get('pushBackRoute') or -1)
    lane = nodes[pbn]['p'] if pbn in nodes else None
    # the push-back end must be on the network: else the nearest network node behind the gate
    if pbn not in main:
        back = (stop[0] - fwd[0] * 60, stop[1] - fwd[1] * 60)
        cand = min(main, key=lambda k: d(nodes[k]['p'], back)); pbn, lane = cand, nodes[cand]['p']
    num = p.get('number'); stands.append({'id': f'{term} {num}', 'num': num, 'term': term, 'stop': stop, 'hdg': round(hdg, 1), 'laneNode': pbn, 'laneAt': lane,
                                          'span': float(p.get('radius')) * 2, 'airlines': p.get('airlineCodes') or '', 'bridge': True})
# gates too close to each other (FlightGear lists some twice, e.g. 20): keep one
uniq = []
for s in stands:
    if any(d(s['stop'], t['stop']) < 8 for t in uniq): continue
    uniq.append(s)
stands = uniq
# junction nodes: degree != 2, on/off runway changes, push-back ends
lanes = {s['laneNode'] for s in stands}
def is_junc(u):
    if len(adj[u]) != 2 or u in lanes: return True
    a, b = adj[u]; return nodes[a]['rw'] != nodes[u]['rw'] or nodes[b]['rw'] != nodes[u]['rw']
junc = [u for u in adj if is_junc(u)]
# chains between junctions -> polylines
edges, done = [], set()
for u in junc:
    for v in adj[u]:
        if (u, v) in done: continue
        chain = [u, v]; prev, cur = u, v
        while not is_junc(cur):
            nxt = [w for w in adj[cur] if w != prev][0]; prev, cur = cur, nxt; chain.append(cur)
        for i in range(len(chain) - 1): done.add((chain[i], chain[i + 1])); done.add((chain[i + 1], chain[i]))
        pts = [nodes[k]['p'] for k in chain]
        L = sum(d(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
        if L < 0.5: continue
        allrw = all(nodes[k]['rw'] for k in chain); mid = pts[len(pts) // 2]
        rid = on_runway(mid, 25) if allrw else None
        kind = 'runway' if rid else 'taxi'
        if not rid and (nodes[chain[0]]['rw'] or nodes[chain[-1]]['rw']):
            kind = 'conn'; rid = on_runway(pts[0] if nodes[chain[0]]['rw'] else pts[-1], 40)
        edges.append({'a': chain[0], 'b': chain[-1], 'pts': pts, 'len': L, 'kind': kind, 'runway': rid})
print('junctions', len(junc), 'edges', len(edges), collections.Counter(e['kind'] for e in edges))

# ---------------------------------------------------------------- names: straight runs of taxi edges
J = {u: [] for u in junc}
for i, e in enumerate(edges): J[e['a']].append(i); J[e['b']].append(i)
def heading_at(e, end):
    p = e['pts'];  a, b = (p[0], p[1]) if end == e['a'] else (p[-1], p[-2])
    return math.atan2(b[0] - a[0], b[1] - a[1])
def go_out(ei, node):   # direction leaving `node` along edge ei
    e = edges[ei]; return heading_at(e, node) if node in (e['a'], e['b']) else 0
used, ways = set(), []
order = sorted(range(len(edges)), key=lambda i: -edges[i]['len'])
for i0 in order:
    if i0 in used or edges[i0]['kind'] == 'runway': continue
    way = [i0]; used.add(i0)
    for start in (edges[i0]['b'], edges[i0]['a']):
        cur_e, node = i0, start
        while True:
            e = edges[cur_e]; other_end = e['a'] if node == e['b'] else e['b']
            hin = go_out(cur_e, node) + math.pi   # arriving direction at node
            best, bang = None, math.radians(55)
            for j in J[node]:
                if j in used or edges[j]['kind'] == 'runway': continue
                dh = abs((go_out(j, node) - hin + math.pi) % (2 * math.pi) - math.pi)
                if dh < bang: best, bang = j, dh
            if best is None: break
            used.add(best); way.append(best) if start == edges[i0]['b'] else way.insert(0, best)
            ne = edges[best]; node = ne['b'] if node == ne['a'] else ne['a']; cur_e = best
    ways.append(way)
# terminal centre: middle of the gates; the two longest runs that circle closest to it are A (inner) and B (outer)
tc = (sum(s['stop'][0] for s in stands) / len(stands), sum(s['stop'][1] for s in stands) / len(stands))
def wlen(w): return sum(edges[i]['len'] for i in w)
def wdist(w): pts = [p for i in w for p in edges[i]['pts']]; return sum(d(p, tc) for p in pts) / len(pts)
long_ways = sorted([w for w in ways if wlen(w) > 700], key=wlen, reverse=True)
ring = sorted([w for w in long_ways if wdist(w) < 1500], key=wdist)[:2]
letters = [c for c in 'CDEFGHJKLMNPQRSTUVWYZ']
names = {}
for k, w in enumerate(ring): names[id(w)] = 'AB'[k]
li = 0
for w in long_ways:
    if id(w) in names: continue
    if li < len(letters): names[id(w)] = letters[li]; li += 1
cnt = collections.Counter()
for w in ways:
    nm = names.get(id(w))
    if not nm:   # short links: named after the long run they leave, numbered
        base = None
        for i in w:
            for end in (edges[i]['a'], edges[i]['b']):
                for j in J.get(end, []):
                    for ww in long_ways:
                        if j in ww and id(ww) in names: base = names[id(ww)]; break
                    if base: break
                if base: break
            if base: break
        base = base or 'Z'; cnt[base] += 1; nm = f'{base}{cnt[base]}'
    for i in w: edges[i]['name'] = nm
for e in edges:
    if e['kind'] == 'runway': e['name'] = e['runway']
print('named runs', len(long_ways), 'ring', [names[id(w)] for w in ring])

# ---------------------------------------------------------------- holding points: 85 m from a runway centreline, on edges leading to it
holds = []
for ei, e in enumerate(edges):
    if e['kind'] == 'runway': continue
    for r in rw:
        hd = 85; off = 0
        for i in range(len(e['pts']) - 1):
            p, q = e['pts'][i], e['pts'][i + 1]; sp, dp, L = S(r, p); sq, dq, _ = S(r, q)
            for side in (-hd, hd):
                if (dp - side) * (dq - side) < 0:
                    t = (side - dp) / (dq - dp); s = sp + (sq - sp) * t
                    if -100 < s < L + 100:
                        hp = (round(p[0] + (q[0] - p[0]) * t, 1), round(p[1] + (q[1] - p[1]) * t, 1))
                        _, u, n = rframe(r)
                        holds.append({'name': e['name'], 'runway': r['id'], 'p': hp, 'edge': ei, 'at': round(off + d(p, hp), 1), 'dir': [round(math.copysign(1, side) * n[0], 4), round(math.copysign(1, side) * n[1], 4)]})
            off += d(p, q)
print('holds', len(holds))

# ---------------------------------------------------------------- fence: hull of everything, 250 m out
pts = [nodes[u]['p'] for u in adj] + [r['a'] for r in rw] + [r['b'] for r in rw]
pts = sorted(set(pts))
def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
lo, up = [], []
for p in pts:
    while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
    lo.append(p)
for p in reversed(pts):
    while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0: up.pop()
    up.append(p)
hull = lo[:-1] + up[:-1]
cx, cy = sum(p[0] for p in hull) / len(hull), sum(p[1] for p in hull) / len(hull)
fence = []
for p in hull:
    v = (p[0] - cx, p[1] - cy); L = math.hypot(*v); fence.append([round(p[0] + v[0] / L * 250), round(p[1] + v[1] / L * 250)])

# ---------------------------------------------------------------- write: node ids renumbered 0..n-1
ids = {u: k for k, u in enumerate(junc)}
out = {'origin': {'lat': O_LAT, 'lon': O_LON}, 'runways': rw,
       'nodes': [nodes[u]['p'] for u in junc],
       'edges': [{'a': ids[e['a']], 'b': ids[e['b']], 'pts': e['pts'], 'name': e['name'], 'kind': e['kind'], 'runway': e['runway']} for e in edges],
       'holds': holds,
       'stands': [{k: v for k, v in s.items() if k != 'laneNode'} | {'laneNode': ids.get(s['laneNode'])} for s in stands],
       'fence': fence}
js = ('// JFK ground layout, generated by tools/world/kjfk_from_flightgear.py from FlightGear TerraSync data\n'
      '// (KJFK.groundnet.xml, KJFK.threshold.xml; GPL-2.0-or-later). Do not edit by hand.\n'
      'export default ' + json.dumps(out, separators=(',', ':')) + ';\n')
open(os.path.join(HERE, '..', '..', 'src', 'world', 'apt', 'kjfk-data.js'), 'w').write(js)
print('stands', len(stands), collections.Counter(s['term'] for s in stands), 'bytes', len(js))
