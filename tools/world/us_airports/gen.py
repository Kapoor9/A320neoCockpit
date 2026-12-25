import sys,cv2; from conv import *
OUT='/home/claude/a320neocockpit/src/world/apt/'
# icao: menu name, tower name (radio), city, departure control, three-letter fixes used in made-up clearances
T={'KMIA':('Miami','Miami','Miami','Miami Departure'),'KFLL':('Fort Lauderdale','Lauderdale','Fort Lauderdale','Miami Departure'),'KMCO':('Orlando','Orlando','Orlando','Orlando Departure'),'KTPA':('Tampa','Tampa','Tampa','Tampa Departure'),
'KATL':('Atlanta','Atlanta','Atlanta','Atlanta Departure'),'KCLT':('Charlotte','Charlotte','Charlotte','Charlotte Departure'),'KIAD':('Washington Dulles','Dulles','Washington','Potomac Departure'),'KDCA':('Washington Reagan','Washington','Washington','Potomac Departure'),
'KBWI':('Baltimore','Baltimore','Baltimore','Potomac Departure'),'KPHL':('Philadelphia','Philadelphia','Philadelphia','Philadelphia Departure'),'KEWR':('Newark','Newark','Newark','New York Departure'),'KLGA':('New York LaGuardia','LaGuardia','New York','New York Departure'),
'KBOS':('Boston','Boston','Boston','Boston Departure'),'KBDL':('Hartford','Bradley','Hartford','Bradley Departure'),'KSTL':('St. Louis','Saint Louis','Saint Louis','Saint Louis Departure'),'KMSP':('Minneapolis','Minneapolis','Minneapolis','Minneapolis Departure'),
'KDFW':('Dallas Fort Worth','Regional','Dallas','Regional Departure'),'KIAH':('Houston','Houston','Houston','Houston Departure'),'KDEN':('Denver','Denver','Denver','Denver Departure'),'KPHX':('Phoenix','Phoenix','Phoenix','Phoenix Departure'),
'KSEA':('Seattle','Seattle','Seattle','Seattle Departure'),'KPDX':('Portland','Portland','Portland','Portland Departure'),'KSFO':('San Francisco','San Francisco','San Francisco','NorCal Departure'),'KLAX':('Los Angeles','Los Angeles','Los Angeles','SoCal Departure'),'KSAN':('San Diego','Lindbergh','San Diego','SoCal Departure')}
K=lambda r:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*r+1,2*r+1))
def fq(v):
    c=round(v*100)%10; return f'{v:.2f}5' if c in(2,7) else (f'{v:.1f}' if c==0 else f'{v:.2f}')
def terminals(D,ow):
    S=D['stands']; B=[s for s in S if s['bridge']]
    P=np.array([s['stop'] for s in B],float); lo=np.floor(P.min(0)-200); hi=P.max(0)+200; W,H=(hi-lo).astype(int)
    TT=lambda p:np.round(np.array(p)-lo).astype(np.int32)
    def quad(m,s,a0,a1,w0,w1,v=1):
        h=np.radians(s['hdg']); d=np.array([np.sin(h),np.cos(h)]); r=np.array([d[1],-d[0]]); o=np.array(s['stop'],float)
        cv2.fillPoly(m,[TT([o+d*a0-r*w0,o+d*a0+r*w0,o+d*a1+r*w1,o+d*a1-r*w1])],v)
    forb=np.zeros((H,W),np.uint8)
    for e in D['edges']: cv2.polylines(forb,[TT(e['pts'])],0,1,34 if e['kind']!='runway' else 120)
    for s in S:
        sp=max(s['span'],28)/2; quad(forb,s,11,-6,4,sp*.55); quad(forb,s,-4,-(40 if s['span']<45 else 62),sp+4,sp+4); cv2.line(forb,tuple(TT(s['stop']).tolist()),tuple(TT(s['laneAt']).tolist()),1,30)
    quad(forb,ow,24,-10,20,24)
    tot=np.zeros((H,W),np.uint8); lst=[]; cen=P.mean(0)
    for term in sorted({s['term'] for s in B}):
        m=np.zeros((H,W),np.uint8)
        for s in B:
            if s['term']==term: a=26 if s is ow else 14; quad(m,s,a,a+24,max(s['span'],28)/2+6,max(s['span'],28)/2+4)
        if m.sum()<900: continue
        m=cv2.copyMakeBorder(m,80,80,80,80,cv2.BORDER_CONSTANT); m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,K(46))[80:-80,80:-80]
        m[(forb>0)|(tot>0)]=0; m=cv2.morphologyEx(m,cv2.MORPH_OPEN,K(6)); head=cv2.morphologyEx(m,cv2.MORPH_OPEN,K(27)); tot|=cv2.dilate(m,K(6)); lst.append((term,m,cv2.erode(cv2.morphologyEx(head,cv2.MORPH_OPEN,K(16)),K(2))))
    polys=[]
    for term,m,head in lst:
        for lv,mm in((0,m),(1,head)):
            cs,hy=cv2.findContours(mm,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE)
            for i,c in enumerate(cs):
                if hy[0][i][3]>=0 or cv2.contourArea(c)<(700 if lv==0 else 2600): continue
                ap=cv2.approxPolyDP(c,3.2,True)[:,0,:]
                if len(ap)>=4: polys.append([lv,[int(v) for q in ap for v in (q[0]+lo[0],q[1]+lo[1])]])
    # the tower and car parks: open ground by the terminals, clear of everything that taxis
    big=cv2.morphologyEx((cv2.dilate(forb,K(14))==0).astype(np.uint8),cv2.MORPH_OPEN,K(24))
    occ=cv2.dilate(((tot>0)|(forb>0)|(big==0)).astype(np.uint8),K(16)); r0=max(D['runways'],key=lambda r:math.dist(r['a'],r['b'])); ang=math.atan2(r0['b'][1]-r0['a'][1],r0['b'][0]-r0['a'][0]); rng=np.random.RandomState(4); tw=None;parks=[]
    dist=cv2.distanceTransform((occ==0).astype(np.uint8),cv2.DIST_L2,5)
    near=cv2.distanceTransform((tot==0).astype(np.uint8),cv2.DIST_L2,5)
    ok=(dist>16)&(near<260); yy,xx=np.nonzero(ok)
    if len(xx):
        j=np.argmin((xx+lo[0]-cen[0])**2+(yy+lo[1]-cen[1])**2); tw=[float(xx[j]+lo[0]),float(yy[j]+lo[1])]; cv2.circle(occ,(int(xx[j]),int(yy[j])),40,1,-1)
        for w,d,n in((110,66,5),(70,50,6)):
            k=0
            for t in range(1500):
                if k>=n: break
                q0=rng.randint(len(xx)); x,y=xx[q0],yy[q0]; c,sn=math.cos(ang),math.sin(ang); q=np.array([[a*w/2*c-b*d/2*sn+x,a*w/2*sn+b*d/2*c+y] for a,b in((-1,-1),(1,-1),(1,1),(-1,1))]).astype(np.int32)
                if q.min()<0 or q[:,0].max()>=W or q[:,1].max()>=H: continue
                z=np.zeros((H,W),np.uint8); cv2.fillPoly(z,[q],1)
                if (z&occ).any(): continue
                occ|=cv2.dilate(z,K(22)); k+=1; parks.append([float(x+lo[0]),float(y+lo[1]),w,d,int(rng.choice([10,13,16])),round(ang,2)])
    if tw is None: tw=[float(cen[0]),float(cen[1])]   # (never on a stand: checked below)
    # the land side: ground between the piers, within reach of the buildings
    opn=((cv2.dilate(forb,K(6))==0)&(near<150)).astype(np.uint8); opn=cv2.morphologyEx(opn,cv2.MORPH_OPEN,K(18)); land=[]
    cs,_=cv2.findContours(opn,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    if cs:
        c=max(cs,key=cv2.contourArea); ap=cv2.approxPolyDP(c,3.5,True)[:,0,:]; land=[int(v) for q in ap for v in (q+lo)]
    return dict(land=land,tower=tw,parks=parks,polys=polys)
def make(k):
    D=convert(k,verbose=False); o=D.pop('_o'); S=D['stands']; j=sum(s['bridge'] for s in S)
    if j<30 and len(S)>70:   # no jet bridges in the data: the big groups of gates get them
        by=Counter(s['term'] for s in S); 
        for s in S:
            if by[s['term']]>=9 and re.match(r'^[A-Z]{0,2}\d',s['num']): s['bridge']=True
    B=[s for s in S if s['bridge']]
    def room(s): return min(math.dist(s['stop'],t['stop']) for t in S if t is not s)
    def back(s): return math.dist(s['stop'],s['laneAt'])
    def straight(s):
        h=math.radians(s['hdg']); v=(s['laneAt'][0]-s['stop'][0],s['laneAt'][1]-s['stop'][1]); return -(v[0]*math.sin(h)+v[1]*math.cos(h))/math.hypot(*v)
    ow=max(B,key=lambda s:min(room(s),55)*1.0-abs(back(s)-75)*.3-(40 if straight(s)<.97 else 0)-(15 if s['span']>50 else 0))
    D['own']=ow['id']; D['terminal']=terminals(D,ow)
    n=T[k]; f=o.freq; g=lambda c,d:fq(f[c][0][0]) if c in f else d
    D['place']=dict(menu=n[0],name=n[1],city=n[2],departure=n[3],ground=g('53','121.9'),tower=g('54','118.1'),dep=g('56',g('55','124.7')))
    s=json.dumps(D,separators=(',',':')).replace('.0,',',').replace('.0]',']').replace('.0}','}')
    open(OUT+k.lower()+'.js','w').write(f'// {o.name}: ground layout, generated by tools/world/us_airports.py from FlightGear data (apt.dat, TerraSync groundnet\n// and jetways; GPL-2.0-or-later) and OurAirports runway ends (public domain). Do not edit by hand.\nexport default {s};\n')
    print(k,'own',ow['id'],'stands',len(S),'bridges',len(B),'polys',len(D['terminal']['polys']),'land',len(D['terminal']['land'])//2,'parks',len(D['terminal']['parks']),D['place'],len(s)//1000,'KB',flush=True)
    return D
if __name__=='__main__':
    L=sys.argv[1].split(',') if len(sys.argv)>1 else list(T); im=[]
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    f,ax=plt.subplots(5,5,figsize=(26,26))
    for a,k in zip(ax.flat,L):
        D=make(k); a.set_aspect('equal'); a.axis('off')
        for e in D['edges']: a.plot(*zip(*e['pts']),lw=.5,color='#d80')
        if D['terminal']['land']: p=D['terminal']['land']; a.fill(p[::2],p[1::2],color='#ddd')
        for lv,p in D['terminal']['polys']: a.fill(p[::2],p[1::2],color='#c9a' if lv==0 else '#749')
        for p in D['terminal']['parks']: a.plot(p[0],p[1],'s',color='gray',ms=4)
        a.plot(*D['terminal']['tower'],'k*',ms=9)
        for s in D['stands']:
            h=math.radians(s['hdg']); a.plot([s['stop'][0],s['stop'][0]-math.sin(h)*36],[s['stop'][1],s['stop'][1]-math.cos(h)*36],lw=2.4 if s['id']==D['own'] else 1.1,color='r' if s['id']==D['own'] else ('b' if s['bridge'] else 'g'))
        P=np.array([s['stop'] for s in D['stands'] if s['bridge']]); a.set_xlim(P[:,0].min()-250,P[:,0].max()+250); a.set_ylim(P[:,1].min()-250,P[:,1].max()+250); a.set_title(k)
    f.tight_layout(); f.savefig('gen.png',dpi=64)
