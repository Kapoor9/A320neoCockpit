# Minimal AC3D (.ac) reader: objects with names, world-space vertices (loc/rot applied down the tree), faces with UVs,
# material index and texture name. Enough for the FlightGear A320 family models.
import numpy as np
def read_ac(path):
    lines = open(path, encoding='latin-1').read().split('\n'); i = 0; mats = []; objs = []
    def tok(): nonlocal i; l = lines[i]; i += 1; return l
    assert tok().startswith('AC3D')
    while lines[i].startswith('MATERIAL'):
        l = tok(); p = l.split(); name = l.split('"')[1]; rgb = [float(x) for x in p[p.index('rgb') + 1:p.index('rgb') + 4]]
        tr = float(p[p.index('trans') + 1]); mats.append({'name': name, 'rgb': rgb, 'trans': tr})
    def obj(M, T, parent):
        nonlocal i
        l = tok(); kind = l.split()[1]; o = {'kind': kind, 'name': '', 'tex': None, 'verts': None, 'faces': [], 'parent': parent}
        loc = np.zeros(3); rot = np.eye(3); verts = []
        while True:
            l = tok(); k = l.split(' ', 1)[0]
            if k == 'name': o['name'] = l.split('"')[1] if '"' in l else l.split()[1]
            elif k == 'texture': o['tex'] = l.split('"')[1]
            elif k == 'loc': loc = np.array([float(x) for x in l.split()[1:4]])
            elif k == 'rot': rot = np.array([float(x) for x in l.split()[1:10]]).reshape(3, 3)
            elif k == 'data': tok()
            elif k == 'numvert':
                n = int(l.split()[1]); verts = np.array([[float(x) for x in tok().split()[:3]] for _ in range(n)]) if n else np.zeros((0, 3))
            elif k == 'numsurf':
                for _ in range(int(l.split()[1])):
                    flags = int(tok().split()[1], 16); m = 0
                    while True:
                        l2 = tok()
                        if l2.startswith('mat'): m = int(l2.split()[1])
                        elif l2.startswith('refs'):
                            refs = [tok().split() for _ in range(int(l2.split()[1]))]
                            o['faces'].append({'mat': m, 'idx': [int(r[0]) for r in refs], 'uv': [(float(r[1]), float(r[2])) if len(r) > 2 else (0, 0) for r in refs], 'smooth': bool(flags & 0x10), 'type': flags & 0xF})
                            break
            elif k == 'kids':
                nk = int(l.split()[1])
                # AC3D: a child's loc/rot are relative to its parent
                M2 = M @ rot.T if False else M @ rot; T2 = T + M @ loc
                o['verts'] = (verts @ M2.T + T2) if len(verts) else verts
                objs.append(o)
                for _ in range(nk): obj(M2, T2, o['name'])
                return
    obj(np.eye(3), np.zeros(3), None)
    return mats, objs
if __name__ == '__main__':
    import sys
    mats, objs = read_ac(sys.argv[1])
    allv = np.concatenate([o['verts'] for o in objs if len(o['verts'])])
    print(len(mats), 'materials,', len(objs), 'objects,', len(allv), 'verts; bounds', allv.min(0).round(2), allv.max(0).round(2))
