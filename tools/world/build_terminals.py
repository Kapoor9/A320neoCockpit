import json,subprocess,cv2,numpy as np,sys
R='./'
def data(f): return json.loads(subprocess.check_output(['node','--input-type=module','-e',f"const m=await import('{R}src/world/apt/{f}-data.js');console.log(JSON.stringify(m.default||Object.values(m)[0]))"]))
OUT={}
K=lambda r:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*r+1,2*r+1))
own={'kjfk':lambda s:s['term']=='T5' and s['num']=='17','wsss':lambda s:s['id']=='B6'}
ims=[]
for f in ['kjfk','wsss']:
  D=data(f); S=[s for s in D['stands'] if s.get('laneNode') is not None and s.get('laneAt')]; B=[s for s in S if s['bridge']]
  ow=next((s for s in S if own[f](s)),None); print(f,'own',ow['id'],ow['stop'],ow['hdg'])
  P=np.array([s['stop'] for s in B]); lo=np.floor(P.min(0)-200); hi=P.max(0)+200; W,H=(hi-lo).astype(int)
  T=lambda p:np.round(np.array(p)-lo).astype(np.int32)
  def quad(m,s,a0,a1,w0,w1,v=1):
    h=np.radians(s['hdg']); d=np.array([np.sin(h),np.cos(h)]); r=np.array([d[1],-d[0]]); o=np.array(s['stop'])
    cv2.fillPoly(m,[T([o+d*a0-r*w0,o+d*a0+r*w0,o+d*a1+r*w1,o+d*a1-r*w1])],v)
  forb=np.zeros((H,W),np.uint8)
  for e in D['edges']: cv2.polylines(forb,[T(e['pts'])],0,1,34 if e['kind']!='runway' else 120)
  for s in S:
    sp=max(s['span'],28)/2
    quad(forb,s,11,-6,4,sp*.55); quad(forb,s,-4,-(40 if s['span']<45 else 62),sp+4,sp+4)
  h=np.radians(ow['hdg']); d=np.array([np.sin(h),np.cos(h)]); r=np.array([d[1],-d[0]]); o=np.array(ow['stop'],float)
  quad(forb,ow,24,-10,20,24)
  tot=np.zeros((H,W),np.uint8); lst=[]
  cen=P.mean(0)
  for term in sorted({s['term'] for s in B}):
    m=np.zeros((H,W),np.uint8)
    for s in B:
      if s['term']==term:
        a=26 if s is ow else 14
        quad(m,s,a,a+24,max(s['span'],28)/2+6,max(s['span'],28)/2+4)
    if m.sum()<900: continue
    m=cv2.copyMakeBorder(m,80,80,80,80,cv2.BORDER_CONSTANT); m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,K(46))[80:-80,80:-80]
    m[(forb>0)|(tot>0)]=0; m=cv2.morphologyEx(m,cv2.MORPH_OPEN,K(6))
    head=cv2.morphologyEx(m,cv2.MORPH_OPEN,K(27)) 
    tot|=cv2.dilate(m,K(6)); lst.append((term,m,head))
  free=((cv2.dilate(forb,K(14))==0)).astype(np.uint8); n,lab,st,_=cv2.connectedComponentsWithStats(cv2.morphologyEx(free,cv2.MORPH_OPEN,K(24)))
  yy,xx=np.mgrid[0:H,0:W]; c0=cen-lo
  big=np.isin(lab,[i for i in range(1,n) if st[i,4]>60000]).astype(np.uint8)
  hd=[]
  for term,m,head in lst:
    d2=(xx-c0[0])**2+(yy-c0[1])**2; z=np.where((m>0)&(cv2.dilate(big,K(30))>0),d2,1e12); 
    h2=np.zeros_like(m)
    if z.min()<1e12:
      ay,ax=np.unravel_index(z.argmin(),z.shape); dk=((xx-ax)**2+(yy-ay)**2<125**2).astype(np.uint8)
      band=cv2.dilate(m,K(68))&cv2.dilate(big,K(8))&dk; band[forb>0]=0; band[(tot>0)&(m==0)]=0
      h2=cv2.morphologyEx(band,cv2.MORPH_OPEN,K(22)); h2=cv2.morphologyEx(h2|(m&dk),cv2.MORPH_CLOSE,K(10))*((forb==0)); h2=cv2.morphologyEx(h2,cv2.MORPH_OPEN,K(20)); m=m|h2; tot|=cv2.dilate(m,K(6))
    hd.append((term,m,cv2.erode(cv2.morphologyEx(head|h2,cv2.MORPH_OPEN,K(16)),K(2))))
  lst=hd
  im=np.full((H,W,3),40,np.uint8); im[forb>0]=(70,60,60); polys=[]
  for term,m,head in lst:
    for lv,mm in ((0,m),(1,head)):
      cs,hy=cv2.findContours(mm,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE)
      for i,c in enumerate(cs):
        if hy[0][i][3]>=0 or cv2.contourArea(c)<(700 if lv==0 else 2600): continue
        ap=cv2.approxPolyDP(c,3.2,True)[:,0,:]
        if len(ap)<4: continue
        polys.append(dict(term=term,lv=lv,pts=[[float(x+lo[0]),float(y+lo[1])] for x,y in ap],area=int(cv2.contourArea(ap))))
        cv2.fillPoly(im,[ap],(170,140,90) if lv==0 else (90,170,230))
  for s in S:
    h=np.radians(s['hdg']); d=np.array([np.sin(h),np.cos(h)]); a=np.array(s['stop']); cv2.line(im,tuple(T(a).tolist()),tuple(T(a-d*36).tolist()),(0,200,0) if s is not ow else (255,0,255),5)
  # car parks and the control tower in the land side middle
  occ=cv2.dilate(((tot>0)|(forb>0)|(big==0)).astype(np.uint8),K(26)); parks=[]; rng=np.random.RandomState(4); ang={'kjfk':-0.52,'wsss':1.16}[f]
  tw=None
  for w,d,n in ((26,26,1),(110,66,6),(70,50,8)):
    k=0
    for t in range(4000):
      if k>=n: break
      x,y=rng.randint(60,W-60),rng.randint(60,H-60); c,sn=np.cos(ang),np.sin(ang); q=np.array([[a*w/2*c-b*d/2*sn+x,a*w/2*sn+b*d/2*c+y] for a,b in((-1,-1),(1,-1),(1,1),(-1,1))]).astype(np.int32)
      if q.min()<0 or q[:,0].max()>=W or q[:,1].max()>=H: continue
      if n==1 and np.hypot(x-c0[0],y-c0[1])>420: continue
      if n>1 and (tw is None or np.hypot(x+lo[0]-tw[0],y+lo[1]-tw[1])>{'kjfk':460,'wsss':330}[f]): continue
      z=np.zeros((H,W),np.uint8); cv2.fillPoly(z,[q],1)
      if (z&occ).any(): continue
      occ|=cv2.dilate(z,K(30)); k+=1
      if n==1: tw=[float(x+lo[0]),float(y+lo[1])]
      else: parks.append([float(x+lo[0]),float(y+lo[1]),w,d,int(rng.choice([10,13,16])),round(float(ang),2)])
      cv2.fillPoly(im,[q],(120,120,200))
  # the land side: the open middle the tower stands in, up to the buildings' walls
  opn=cv2.morphologyEx(((cv2.dilate(forb,K(6))==0)&(tot==0)).astype(np.uint8),cv2.MORPH_OPEN,K(20)); n2,lb=cv2.connectedComponents(opn); land=[]
  R0={'kjfk':860,'wsss':900}[f]; zone=((xx+lo[0]-tw[0])**2+(yy+lo[1]-tw[1])**2<R0**2)
  L=((lb==lb[int(tw[1]-lo[1]),int(tw[0]-lo[0])])&zone).astype(np.uint8); L=cv2.morphologyEx(cv2.dilate(L,K(11)),cv2.MORPH_CLOSE,K(8)); L[forb>0]=0
  cs,_=cv2.findContours(L,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); c=max(cs,key=cv2.contourArea); ap=cv2.approxPolyDP(c,3.5,True)[:,0,:]; land=[float(v) for q in ap for v in (q+lo)]; print('land',cv2.contourArea(c),len(ap)); cv2.polylines(im,[ap],1,(255,255,255),3)
  js=dict(land=land,tower=tw,parks=parks,polys=[[p['lv'],[v for q in p['pts'] for v in q]] for p in polys]); open(f'/tmp/{f}-t.json','w').write(json.dumps(js,separators=(',',':')))
  OUT[f]=polys; print(len(polys),sum(len(p['pts']) for p in polys),[ (p['term'],p['lv'],p['area']) for p in polys][:40])
  im=im[::-1].copy(); s0=1000/max(im.shape); ims.append(cv2.resize(im,None,fx=s0,fy=s0,interpolation=cv2.INTER_AREA))
hh=max(i.shape[0] for i in ims); cv2.imwrite('/tmp/plan.jpg',np.hstack([cv2.copyMakeBorder(x,0,hh-x.shape[0],0,0,cv2.BORDER_CONSTANT) for x in ims]))
json.dump(OUT,open('/tmp/terms.json','w'))

t="// Terminal outlines (east, north metres; lv 0 the piers and gate level, lv 1 the high halls), car parks and the tower.\n// Grown from the real gate positions and headings of each airport (tools/world/build_terminals.py): in front of every\n// contact gate, joined pier by pier, clear of parked aircraft and taxi lanes. Shapes resemble the real terminals.\n"
def cl(p): return open(p).read().replace('.0,',',').replace('.0]',']')
open('./src/world/apt/terminals.js','w').write(t+'export const TERMINALS = {\n  KJFK: '+cl('/tmp/kjfk-t.json')+',\n  WSSS: '+cl('/tmp/wsss-t.json')+',\n};\n')
