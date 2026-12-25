import json,math,re,collections,os
import xml.etree.ElementTree as ET
BUF=json.load(open('us.json')); A={a[0]:a for a in json.load(open('/home/claude/a320neocockpit/vendor/geo/airports.json'))}
def gpath(k,kind): return f'b/Airports/{k[0]}/{k[1]}/{k[2]}/{k}.{kind}.xml'
class Apt: pass
def bez(p0,p1,p2,p3,n):
    return [tuple((1-t)**3*p0[i]+3*(1-t)**2*t*p1[i]+3*(1-t)*t*t*p2[i]+t**3*p3[i] for i in(0,1)) for t in [j/n for j in range(1,n+1)]]
def parse(k):
    a=A[k]; o=Apt(); o.k=k; o.name=a[2]; o.city=a[3]; o.lat,o.lon,o.elev=a[5],a[6],a[7]
    f_=math.radians(o.lat); KY=111132.92-559.82*math.cos(2*f_)+1.175*math.cos(4*f_); KX=111412.84*math.cos(f_)-93.5*math.cos(3*f_)+.118*math.cos(5*f_);   # metres per degree at this latitude (WGS84), so the airport fits the photo scenery
    EN=lambda la,lo:((lo-o.lon)*KX,(la-o.lat)*KY); o.EN=EN
    o.rw=[(r[0],EN(r[1],r[2]),r[3],r[4],r[5],r[6]) for r in a[8]]
    o.lines=[];o.pave=[];o.signs=[];o.freq={};o.start=[];o.tn={};o.te=[]
    mode=None;pts=[];name=''
    def flush():
        nonlocal pts
        if not pts: return
        # pts: (p, ctrl or None, linetype)
        segs=[];cur=[pts[0][0]];ct=pts[0][2]; allp=[pts[0][0]]
        N=len(pts)
        closed=pts[-1][3]
        idx=list(range(N-1))+([N-1] if closed else [])
        for i in idx:
            p,c,lt,_=pts[i]; q,c2,lt2,_=pts[(i+1)%N]
            c1=c if c else p; cq=(2*q[0]-c2[0],2*q[1]-c2[1]) if c2 else q
            if c or c2:
                L=math.dist(p,q); s=bez(p,c1,cq,q,max(4,min(16,int(L/6)+2)))
            else: s=[q]
            allp+=s
            if lt in (1,7,51,57): segs.append((p,s,lt))
        if mode=='110': o.pave.append(allp)
        ch=None
        for p,s,lt in segs:
            if ch and math.dist(ch[-1],p)<.05: ch+=s
            else:
                ch=[p]+s; o.lines.append(ch)
        pts=[]
    for l in BUF.get(k,[]):
        w=l.split()
        if not w: continue
        c=w[0]
        if c in('110','120','130'): flush(); mode=c; name=' '.join(w[4:] if c=='110' else w[1:])
        elif c in('111','112','113','114','115','116'):
            p=EN(float(w[1]),float(w[2])); b=c in('112','114','116'); ctl=EN(float(w[3]),float(w[4])) if b else None
            r=w[5:] if b else w[3:]; codes=[int(x) for x in r if x.isdigit()]; lt=next((x for x in codes if x<100),0)
            end=c in('113','114','115','116'); pts.append((p,ctl,lt,c in('113','114')))
            if end:
                flush()
                if mode=='110': mode='hole'
        elif c=='20': o.signs.append((EN(float(w[1]),float(w[2])),float(w[3]),w[6] if len(w)>6 else ''))
        elif c in('15',): o.start.append((EN(float(w[1]),float(w[2])),float(w[3]),' '.join(w[4:])))
        elif c=='1300': o.start.append((EN(float(w[1]),float(w[2])),float(w[3]),' '.join(w[6:])))
        elif c=='1201': o.tn[int(w[4])]=EN(float(w[1]),float(w[2]))
        elif c=='1202': o.te.append((int(w[1]),int(w[2]),w[4],w[5] if len(w)>5 else ''))
        elif c in('50','51','52','53','54','55','56'): o.freq.setdefault(c,[]).append((int(w[1])/100,' '.join(w[2:])))
        if c not in('111','112','113','114','115','116','110','120','130'): flush()
    flush()
    dm=lambda s:(lambda v:-v if s[0] in'SW' else v)(float(s[1:].split()[0])+float(s[1:].split()[1])/60)
    o.gp=[];o.gn={};o.ga=[];o.jet=[]
    p=gpath(k,'groundnet')
    if os.path.exists(p):
        r=ET.parse(p).getroot()
        for x in r.iter('Parking'): o.gp.append(dict(i=int(x.get('index')),p=EN(dm(x.get('lat')),dm(x.get('lon'))),hdg=float(x.get('heading')),name=(x.get('name') or '')+(x.get('number') or ''),type=x.get('type'),rad=float(x.get('radius') or 18),pb=x.get('pushBackRoute')))
        for x in r.iter('node'): o.gn[int(x.get('index'))]=(EN(dm(x.get('lat')),dm(x.get('lon'))),x.get('isOnRunway')=='1')
        for x in r.iter('arc'): o.ga.append((int(x.get('begin')),int(x.get('end')),(x.get('name') or '').strip(),x.get('isPushBackRoute')=='1'))
    p=gpath(k,'jetways')
    if os.path.exists(p):
        for x in ET.parse(p).getroot().iter('jetway'):
            g=lambda n,d=0:float(x.findtext(n) or d)
            o.jet.append(dict(p=EN(g('latitude-deg'),g('longitude-deg')),hdg=g('heading-deg'),ext=g('initial-position/jetway-extension-m'),gate=x.findtext('gate') or '',air=x.findtext('airline') or ''))
    return o
