import json,numpy as np
D='/tmp/ioniq/'
j=json.load(open(D+'scene.gltf')); B=np.fromfile(D+'scene.bin',np.uint8); N=j['nodes']; A=j['accessors']; BV=j['bufferViews']
CT={5126:np.float32,5125:np.uint32,5123:np.uint16,5121:np.uint8}; NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def acc(i):
    a=A[i]; bv=BV[a['bufferView']]; t=CT[a['componentType']]; n=NC[a['type']]; o=bv.get('byteOffset',0)+a.get('byteOffset',0); s=bv.get('byteStride',0) or n*np.dtype(t).itemsize; k=np.dtype(t).itemsize
    ix=o+np.arange(a['count'])[:,None]*s+np.arange(n*k)[None]; return B[ix].copy().view(t).reshape(a['count'],n)
def mat(n):
    if 'matrix' in n: return np.array(n['matrix'],float).reshape(4,4).T
    m=np.eye(4)
    if 'rotation' in n:
        x,y,z,w=n['rotation']; m[:3,:3]=[[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]
    if 'scale' in n: m[:3,:3]=m[:3,:3]*np.array(n['scale'])
    if 'translation' in n: m[:3,3]=n['translation']
    return m
P=[]
def walk(i,M,path):
    n=N[i]; M=M@mat(n); path=path+[n.get('name','')]
    if 'mesh' in n:
        for p in j['meshes'][n['mesh']]['primitives']:
            v=acc(p['attributes']['POSITION']).astype(float); nm=acc(p['attributes']['NORMAL']).astype(float); uv=acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(v),2),np.float32)
            v=(v@M[:3,:3].T+M[:3,3])*100; nm=nm@np.linalg.inv(M[:3,:3]); nm/=np.maximum(np.linalg.norm(nm,axis=1,keepdims=True),1e-9); f=acc(p['indices']).reshape(-1,3).astype(int)
            P.append(dict(path=path,mat=p['material'],v=v,n=nm,uv=uv,f=f))
    for c in n.get('children',[]): walk(c,M,path)
for r in j['scenes'][0]['nodes']: walk(r,np.eye(4),[])
def short(m): return j['materials'][m]['name'].replace('hHyundai_Ioniq5NRewardRecycled_2023','').replace('_Material1','')
def comps(p):   # connected parts, by welded position
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    _,w=np.unique(np.round(p['v'],5),axis=0,return_inverse=True); w=w.ravel(); f=w[p['f']]; n=w.max()+1; g=coo_matrix((np.ones(len(f)*2),(np.r_[f[:,0],f[:,1]],np.r_[f[:,1],f[:,2]])),(n,n)); return connected_components(g,False)[1][f[:,0]]
