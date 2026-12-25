from load import *
import subprocess,struct,os
G0=.114   # the tyres' contact with the ground
drop={'EngineA','ManufacturerPlateA'}
parts={}   # (group, material) -> list of (v,n,uv,f)
def add(g,m,v,n,uv,f):
    if len(f): 
        u,ix=np.unique(f,return_inverse=True); parts.setdefault((g,m),[]).append((v[u],n[u],uv[u],ix.reshape(-1,3)))
C=np.array([.375,.955,.476]); AX=np.array([0,-.474,.88]); AX/=np.linalg.norm(AX)
for p in P:
    nm=short(p['mat']); path=' '.join(p['path'])
    if '3DWheel' in path and 'Callip' not in path:
        if 'Front L' in path: add('wheel',p['mat'],p['v'],p['n'],p['uv'],p['f'])
        continue
    if nm in drop: continue
    f=p['f']; g=np.full(len(f),'body',object)
    if nm in('InteriorA','InteriorTillingA','Coloured','BadgeA','LightA','TexturedA','Base') and 'Callip' not in path:
        c=comps(p)
        for k in range(c.max()+1):
            s=c==k; q=p['v'][np.unique(f[s])]; d=q-C; h=d@AX; r=np.linalg.norm(d-np.outer(h,AX),axis=1)
            if r.max()<.225 and h.min()>-.12 and h.max()<.07 and np.linalg.norm(q.mean(0)-C)<.21: g[s]='steer'
        if nm in('InteriorA','InteriorTillingA'): g[g=='body']='in'
    if 'Callip' in path: g[:]='body'
    for k in set(g): add(k,p['mat'],p['v'],p['n'],p['uv'],f[g==k])
M={k:(np.concatenate([a[0] for a in L]),np.concatenate([a[1] for a in L]),np.concatenate([a[2] for a in L]),np.concatenate([a[3]+o for a,o in zip(L,np.cumsum([0]+[len(a[0]) for a in L[:-1]]))])) for k,L in parts.items()}
for k,m in M.items(): print(k[0],short(k[1]),len(m[0]),len(m[3]))
# shade: everything opaque throws it
glass={i for i,m in enumerate(j['materials']) if m.get('alphaMode')=='BLEND' and 'Window' in m['name'] or m['name']=='red_glass'}
T=np.concatenate([m[0][m[3]].reshape(-1,9) for k,m in M.items() if k[1] not in glass]).astype(np.float32); T.tofile('t.bin')
Q=np.concatenate([np.hstack([m[0],m[1]]) for m in M.values()]).astype(np.float32); Q.tofile('p.bin'); subprocess.run(['./ao','t.bin','p.bin','o.bin'],check=True); ao=np.fromfile('o.bin',np.float32); print('ao',ao.mean())
bin_=bytearray(); bv=[]; ac=[]; mesh=[]; nodes=[]; mats=[]; tex=[]; img=[]; mm={}
def view(b,target=None,stride=None):
    while len(bin_)%4: bin_.append(0)
    o=len(bin_); bin_.extend(b); d=dict(buffer=0,byteOffset=o,byteLength=len(b)); 
    if target: d['target']=target
    if stride: d['byteStride']=stride
    bv.append(d); return len(bv)-1
def texture(ti):
    im=j['images'][j['textures'][ti]['source']]['uri']; 
    if im not in mm: img.append(dict(bufferView=view(open(D+im,'rb').read()),mimeType='image/png')); tex.append(dict(source=len(img)-1,sampler=0)); mm[im]=len(tex)-1
    return mm[im]
o=0; ch=[]
for (g,mi),(v,n,uv,f) in M.items():
    a=ao[o:o+len(v)]; o+=len(v); src=j['materials'][mi]; pb=src.get('pbrMetallicRoughness',{}); key=('m',mi)
    if key not in mm:
        q=dict(name=short(mi),pbrMetallicRoughness={k:x for k,x in pb.items() if k in('baseColorFactor','metallicFactor','roughnessFactor')}); 
        if 'baseColorTexture' in pb: q['pbrMetallicRoughness']['baseColorTexture']=dict(index=texture(pb['baseColorTexture']['index']))
        if 'normalTexture' in src and short(mi) not in('EngineA',): q['normalTexture']=dict(index=texture(src['normalTexture']['index']))
        if src.get('alphaMode'): q['alphaMode']=src['alphaMode']
        mats.append(q); mm[key]=len(mats)-1
    piv=np.array([0,G0,0]) if g in('body','in') else C if g=='steer' else np.array([.79,.477,1.483]); 
    w=v-piv; lo,hi=w.min(0),w.max(0); c0=(lo+hi)/2; h=(hi-lo).max()/2; pq=np.zeros((len(v),4),np.int16); pq[:,:3]=np.round((w-c0)/h*32767); nq=np.zeros((len(v),4),np.int8); nq[:,:3]=np.round(n*127); cq=np.full((len(v),4),255,np.uint8); cq[:,:3]=np.round(a*255)[:,None]
    A2=[]
    for arr,ct,ty,nr in((pq[:,:4],5122,'VEC3',True),(nq,5120,'VEC3',True),(uv.astype(np.float32),5126,'VEC2',False),(cq,5121,'VEC4',True)):
        d=dict(bufferView=view(arr.tobytes(),34962,arr.shape[1]*arr.itemsize),componentType=ct,count=len(v),type=ty)
        if nr: d['normalized']=True
        if ct==5122: d['min']=pq[:,:3].min(0).tolist(); d['max']=pq[:,:3].max(0).tolist()
        ac.append(d); A2.append(len(ac)-1)
    big=len(v)>65535; ac.append(dict(bufferView=view(f.astype(np.uint32 if big else np.uint16).tobytes(),34963),componentType=5125 if big else 5123,count=f.size,type='SCALAR'))
    mesh.append(dict(primitives=[dict(attributes=dict(POSITION=A2[0],NORMAL=A2[1],TEXCOORD_0=A2[2],COLOR_0=A2[3]),indices=len(ac)-1,material=mm[key])])); nodes.append(dict(name=f'{g}:{short(mi)}',mesh=len(mesh)-1,translation=c0.tolist(),scale=[h]*3))
J=dict(asset=dict(version='2.0',generator='tools/model/ioniq',copyright='"2024_hyundai_ioniq_5_n" by 007 (sketchfab.com/tangwang920), CC BY 4.0, modified'),extensionsUsed=['KHR_mesh_quantization'],extensionsRequired=['KHR_mesh_quantization'],scene=0,scenes=[dict(nodes=list(range(len(nodes))))],nodes=nodes,meshes=mesh,materials=mats,textures=tex,images=img,samplers=[dict(magFilter=9729,minFilter=9987,wrapS=10497,wrapT=10497)],accessors=ac,bufferViews=bv,buffers=[dict(byteLength=len(bin_))])
while len(bin_)%4: bin_.append(0)
J['buffers'][0]['byteLength']=len(bin_); js=json.dumps(J,separators=(',',':')).encode(); js+=b' '*(-len(js)%4)
open('/tmp/car/car.glb','wb').write(struct.pack('<III',0x46546C67,2,12+8+len(js)+8+len(bin_))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(bin_),0x004E4942)+bin_); print('MB',os.path.getsize('/tmp/car/car.glb')/1e6)
