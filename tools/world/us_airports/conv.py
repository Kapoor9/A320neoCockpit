# FlightGear airport data -> the sim's ground layout (see the header written into tools/world/us_airports.py)
from parse import *
import numpy as np
from collections import defaultdict,Counter
def seg_int(p,q,r,s):
    d=(q[0]-p[0])*(s[1]-r[1])-(q[1]-p[1])*(s[0]-r[0])
    if abs(d)<1e-9: return None
    t=((r[0]-p[0])*(s[1]-r[1])-(r[1]-p[1])*(s[0]-r[0]))/d; u=((r[0]-p[0])*(q[1]-p[1])-(r[1]-p[1])*(q[0]-p[0]))/d
    return (t,u) if -1e-6<=t<=1+1e-6 and -1e-6<=u<=1+1e-6 else None
def proj(p,a,b):
    dx,dy=b[0]-a[0],b[1]-a[1]; l=dx*dx+dy*dy or 1e-9; t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l)); c=(a[0]+dx*t,a[1]+dy*t); return math.dist(p,c),t,c
plen=lambda l:sum(math.dist(a,b) for a,b in zip(l,l[1:]))
def runways(o):
    R=[];used=set()
    for i,r in enumerate(o.rw):
        if i in used: continue
        n=int(r[0][:2]);  opp=f'{(n+17)%36+1:02d}'+{'L':'R','R':'L','C':'C'}.get(r[0][2:],'')
        j=next((j for j,s in enumerate(o.rw) if j not in used and j!=i and s[0]==opp),None)
        if j is None: continue
        used|={i,j}; a,b=(r,o.rw[j]) if n<=18 else (o.rw[j],r)
        R.append(dict(id=a[0]+'/'+b[0],le=a[0],he=b[0],a=[round(v,1) for v in a[1]],b=[round(v,1) for v in b[1]],w=max(30,min(61,a[4])),dLe=round(a[5]*.3048,1),dHe=round(b[5]*.3048,1)))
    return R
def rS(r,p):
    dx,dy=r['b'][0]-r['a'][0],r['b'][1]-r['a'][1];L=math.hypot(dx,dy);u=(dx/L,dy/L);n=(-u[1],u[0]);q=(p[0]-r['a'][0],p[1]-r['a'][1]);return q[0]*u[0]+q[1]*u[1],q[0]*n[0]+q[1]*n[1],L,u,n
def convert(k,src=None,verbose=True):
    o=parse(k); o.rw=[((('0'+r[0]) if not r[0][1:2].isdigit() else r[0]),)+r[1:] for r in o.rw]; RW=runways(o)
    def onrw(p,tol=None):
        for r in RW:
            s,d,L,_,_=rS(r,p)
            if -40<s<L+40 and abs(d)<(tol or r['w']/2): return r['id']
    stands=[];lead=[]
    segs=[]     # polylines of the taxi network: (pts, name)
    src=src or ('gn' if len(o.ga)>=400 else 'ln')
    if src=='gn':
        P={g['i']:g for g in o.gp}; und={};nm={}
        for a,b,n,pb in o.ga:
            q=(min(a,b),max(a,b)); und[q]=und.get(q,False) or pb
            n=n.strip().upper()
            if 1<=len(n)<=3 and n[0].isalpha() and n.isalnum(): nm[q]=n
        for (a,b),pb in und.items():
            if a in P or b in P or pb or a not in o.gn or b not in o.gn: continue
            if math.dist(o.gn[a][0],o.gn[b][0])>.5: segs.append(([o.gn[a][0],o.gn[b][0]],nm.get((a,b))))
    else:
        jp=np.array([j['p'] for j in o.jet]) if o.jet else np.zeros((0,2))
        ls=[]
        seen=set()
        for l in o.lines:
            key=(round(l[0][0]),round(l[0][1]),round(l[-1][0]),round(l[-1][1]),round(plen(l)))
            if key in seen or (key[2],key[3],key[0],key[1],key[4]) in seen: continue
            seen.add(key); L=plen(l); ch=math.dist(l[0],l[-1])
            if L<12: continue
            ls.append(l)
        # free lines (touch nothing else at both ends): a stand's lead-in when straight and with one end by a jet bridge or a pier
        def touch(p,me):
            for m in ls:
                if m is me: continue
                for a,b in zip(m,m[1:]):
                    if abs(a[0]-p[0])>120 and abs(b[0]-p[0])>120: continue
                    if proj(p,a,b)[0]<6: return True
            return False
        for l in ls:
            L=plen(l); straight=math.dist(l[0],l[-1])/L>.9
            if L<170 and straight:
                t0,t1=touch(l[0],l),touch(l[-1],l)
                if not(t0 and t1) and (t0==t1 or L<130):
                    if len(jp):
                        d0=np.hypot(*(jp-np.array(l[0])).T).min(); d1=np.hypot(*(jp-np.array(l[-1])).T).min()
                    else: d0=d1=999
                    if t0: end=1
                    elif t1: end=0
                    else: end=0 if d0<d1 else 1
                    if min(d0,d1)<75 or (t0!=t1 and min(d0,d1)<120): 
                        m=l if end==1 else l[::-1]
                        i=max(0,len(m)-2)
                        while i>0 and math.dist(m[i],m[-1])<12: i-=1
                        h=math.degrees(math.atan2(m[-1][0]-m[i][0],m[-1][1]-m[i][1]))%360
                        stands.append(dict(stop=m[-1],hdg=h,name='',span=36,src='line',tail=m[0])); continue
            segs.append((l,None))
    # ---- the network: split every line at crossings and touching ends, merge near nodes
    if src=='ln':
        S=[([tuple(p) for p in l],n) for l,n in segs]; bb=[(min(p[0] for p in l)-15,max(p[0] for p in l)+15,min(p[1] for p in l)-15,max(p[1] for p in l)+15) for l,_ in S]
        cuts=[{0.0,float(len(l)-1)} for l,_ in S]
        for i in range(len(S)):
            for j in range(i+1,len(S)):
                if bb[i][0]>bb[j][1] or bb[j][0]>bb[i][1] or bb[i][2]>bb[j][3] or bb[j][2]>bb[i][3]: continue
                A_,B_=S[i][0],S[j][0]
                for x in range(len(A_)-1):
                    for y in range(len(B_)-1):
                        t=seg_int(A_[x],A_[x+1],B_[y],B_[y+1])
                        if t: cuts[i].add(round(x+t[0],4)); cuts[j].add(round(y+t[1],4))
                for (P_,Q_,qi) in ((A_,B_,j),(B_,A_,i)):
                    for e in (0,-1):
                        best=min(((proj(P_[e],Q_[y],Q_[y+1]),y) for y in range(len(Q_)-1)),key=lambda z:z[0][0])
                        if best[0][0]<12: cuts[qi].add(round(best[1]+best[0][1],4))
        raw=[]
        for (l,n),c in zip(S,cuts):
            at=lambda f:(lambda i:(l[i][0]+(l[i+1][0]-l[i][0])*(f-i),l[i][1]+(l[i+1][1]-l[i][1])*(f-i)))(min(int(f),len(l)-2))
            c=sorted(c)
            for f0,f1 in zip(c,c[1:]):
                pts=[at(f0)]+[l[i] for i in range(math.ceil(f0+1e-6),math.ceil(f1-1e-6))]+[at(f1)]
                raw.append((pts,n))
        TOL=9
    else: raw=segs; TOL=1.5
    nodes=[];grid=defaultdict(list)
    def node(p):
        g=(int(p[0]//12),int(p[1]//12)); b=None;bd=TOL
        for dx in(-1,0,1):
            for dy in(-1,0,1):
                for i in grid[(g[0]+dx,g[1]+dy)]:
                    d=math.dist(nodes[i],p)
                    if d<bd: b,bd=i,d
        if b is None: nodes.append((p[0],p[1])); b=len(nodes)-1; grid[g].append(b)
        return b
    E={}
    for pts,n in raw:
        a,b=node(pts[0]),node(pts[-1])
        if a==b: continue
        pts=[nodes[a]]+[tuple(p) for p in pts[1:-1]]+[nodes[b]]; L=plen(pts); q=(min(a,b),max(a,b))
        if q in E and abs(E[q]['len']-L)<max(6,L*.05): continue
        if q in E: q=(q[0],q[1],len(E))
        E[q]=dict(a=a,b=b,pts=pts,len=L,given=n)
    E=list(E.values())
    # keep the part that belongs together: the biggest connected piece, joining others that end on a runway both have
    def adjf():
        J=defaultdict(list)
        for i,e in enumerate(E): J[e['a']].append(i);J[e['b']].append(i)
        return J
    # taxi lines that end short of the runway centreline: carried on to it
    J=adjf()
    if src=='ln':
        for u in [u for u in J if len(J[u])==1]:
            p=nodes[u]
            for r in RW:
                s,d,L,uu,n=rS(r,p)
                if 0<s<L and 1<abs(d)<r['w']/2+25:
                    c=(r['a'][0]+uu[0]*s,r['a'][1]+uu[1]*s); nodes.append(c); E.append(dict(a=u,b=len(nodes)-1,pts=[p,c],len=abs(d),given=None)); break
    # what meets a runway meets it on its centreline: nodes nearly there go onto it, lines across it get one
    for r in RW:
        near=set()
        for i,p in enumerate(nodes):
            s,d,L,u,n=rS(r,p)
            if -8<s<L+8 and .05<abs(d)<17 and not any(q is not r and abs(rS(q,p)[1])<1 and -8<rS(q,p)[0]<rS(q,p)[2]+8 for q in RW): nodes[i]=(r['a'][0]+u[0]*s,r['a'][1]+u[1]*s); near.add(i)
        for e in E:
            e['pts'][0]=nodes[e['a']]; e['pts'][-1]=nodes[e['b']]
        out=[]
        for e in E:
            P=e['pts']; done=False
            for x in range(len(P)-1):
                s0,d0,L,u,n=rS(r,P[x]); s1,d1,*_=rS(r,P[x+1])
                if d0*d1<0 and min(abs(d0),abs(d1))>1:
                    t=d0/(d0-d1); s=s0+(s1-s0)*t
                    if -5<s<L+5:
                        c=(r['a'][0]+u[0]*s,r['a'][1]+u[1]*s); j=next((i for i,p in enumerate(nodes) if math.dist(p,c)<9 and abs(rS(r,p)[1])<1),None)
                        if j is None: nodes.append(c); j=len(nodes)-1
                        A_=P[:x+1]+[nodes[j]]; B_=[nodes[j]]+P[x+1:]
                        if j not in (e['a'],e['b']): out+=[dict(e,b=j,pts=A_,len=plen(A_)),dict(e,a=j,pts=B_,len=plen(B_))]; done=True; break
            if not done: out.append(e)
        E=out
    # runway centrelines join what enters them (the traffic rolls along them)
    for r in RW:
        on=[]
        for i,p in enumerate(nodes):
            s,d,L,_,_=rS(r,p)
            if -8<s<L+8 and abs(d)<1: on.append((s,i))
        on.sort()
        for (s0,i),(s1,j) in zip(on,on[1:]):
            if s1-s0>2 and not any({e['a'],e['b']}=={i,j} for e in E): E.append(dict(a=i,b=j,pts=[nodes[i],nodes[j]],len=s1-s0,given=None,rw=r['id']))
    J=adjf(); seen=set(); comps=[]
    for s0 in list(J):
        if s0 in seen: continue
        c=[];st=[s0];seen.add(s0)
        while st:
            u=st.pop();c.append(u)
            for i in J[u]:
                v=E[i]['b'] if E[i]['a']==u else E[i]['a']
                if v not in seen: seen.add(v);st.append(v)
        comps.append(c)
    main=set(max(comps,key=len)); tot=sum(e['len'] for e in E); E=[e for e in E if e['a'] in main]; kept=sum(e['len'] for e in E)/tot
    # ---- stands
    gates=[]
    if src=='gn' or len(o.ga)>0 or True:
        for g in o.gp:
            if g['type']!='gate' or 'Hold' in g['name'] or 'ga' in g['name'].lower().split('_')[0:1]: continue
            if src!='gn' and len(o.gp)<30: continue
            stands.append(dict(stop=g['p'],hdg=g['hdg']%360,name=re.sub(r'(?i)^(gate|stand|terminal)[_ ]*','',g['name']),span=max(28,min(72,g['rad']*2)),src='gn',pb=int(g['pb']) if g['pb'] and g['pb'].lstrip('-').isdigit() else None))
    # by a jet bridge?
    for s in stands: s['jet']=any(math.dist(j['p'],s['stop'])<48 for j in o.jet)
    # jet bridges with no stand yet: the stand beside it, nose to the wall (the wall's direction from its neighbours)
    if o.jet:
        JP=[j['p'] for j in o.jet]
        for i,j in enumerate(o.jet):
            h=math.radians(j['hdg']); out=(math.sin(h),math.cos(h))
            nb=sorted((x for x in range(len(JP)) if x!=i and 8<math.dist(JP[x],JP[i])<75 and abs((o.jet[x]['hdg']-j['hdg']+180)%360-180)<55),key=lambda x:math.dist(JP[x],JP[i]))[:2]
            if nb:
                v=np.array([np.array(JP[x])-np.array(JP[i]) for x in nb]); v=v/np.linalg.norm(v,axis=1)[:,None]; v=v*np.sign(v@v[0])[:,None]; v=v.sum(0); v/=np.linalg.norm(v); n=np.array([v[1],-v[0]]); n=n if n@np.array(out)>0 else -n
                if n@np.array(out)>.5: out=(float(n[0]),float(n[1]))
            f=(-out[0],-out[1]); r=(f[1],-f[0]); stop=(j['p'][0]+out[0]*24+r[0]*13,j['p'][1]+out[1]*24+r[1]*13)
            if any(math.dist(stop,s['stop'])<37 or math.dist(j['p'],s['stop'])<30 for s in stands): continue
            stands.append(dict(stop=stop,hdg=math.degrees(math.atan2(*f))%360,name='',span=36,src='jet',jet=True))
    # drop stands on taxiways or runways, or on top of each other
    good=[];rank={'line':0,'gn':1,'jet':2}
    for s in sorted(stands,key=lambda s:(rank[s['src']],not s['jet'])):
        h=math.radians(s['hdg']); mid=(s['stop'][0]-math.sin(h)*16,s['stop'][1]-math.cos(h)*16)
        if any(math.dist(s['stop'],t['stop'])<(9 if s['src']==t['src']!='jet' else 26) or math.dist(mid,t['mid'])<24 for t in good): continue
        if any(rS(r,mid)[1]**2<(r['w']/2+75)**2 and -60<rS(r,mid)[0]<rS(r,mid)[2]+60 for r in RW): continue
        s['mid']=mid; good.append(s)
    stands=good
    # taxi lines running through parked aircraft (painted lead-ins that are part of the network): cut off dead ends there
    # the push-back point: from the stand straight back to the first taxi line, else the nearest network point behind
    def attach(s):
        h=math.radians(s['hdg']); f=(math.sin(h),math.cos(h)); o_=s['stop']; far=(o_[0]-f[0]*190,o_[1]-f[1]*190); best=None
        for i,e in enumerate(E):
            if e.get('rw'): continue
            for x in range(len(e['pts'])-1):
                p,q=e['pts'][x],e['pts'][x+1]
                if max(p[0],q[0])<min(o_[0],far[0])-1 or min(p[0],q[0])>max(o_[0],far[0])+1: continue
                t=seg_int(o_,far,p,q)
                if t and t[0]*190>42 and (not best or t[0]<best[0]): best=(t[0],i,x,t[1],(p[0]+(q[0]-p[0])*t[1],p[1]+(q[1]-p[1])*t[1]))
        if best: return best
        back=(o_[0]-f[0]*65,o_[1]-f[1]*65); bd=90
        for i,e in enumerate(E):
            if e.get('rw'): continue
            for x in range(len(e['pts'])-1):
                d,t,c=proj(back,e['pts'][x],e['pts'][x+1])
                w=(c[0]-o_[0])*-f[0]+(c[1]-o_[1])*-f[1]
                if d<bd and w>38: bd=d;best=(d,i,x,t,c)
        return best
    # gates with no taxi line behind them in the data: a taxilane along the back of the pier, joined to the network
    far=[s for s in stands if not attach(s)]
    if far:
        body=[(s['stop'],s['mid'],(2*s['mid'][0]-s['stop'][0],2*s['mid'][1]-s['stop'][1])) for s in stands]
        clear=lambda a,b:not any(proj(c,a,b)[0]<21 for t in body for c in t)
        Q=[]
        for s in far:
            h=math.radians(s['hdg']); Q.append((s['stop'][0]-math.sin(h)*66,s['stop'][1]-math.cos(h)*66))
        joined={};todo=set(range(len(Q)))
        def tonet(p):
            b=None;bd=520
            for i,e in enumerate(E):
                if e.get('rw') or e.get('new'): continue
                for u in (e['a'],e['b']):
                    d=math.dist(nodes[u],p)
                    if d<bd and not onrw(nodes[u],95) and clear(p,nodes[u]): bd=d;b=u
            return bd,b
        net={i:tonet(Q[i]) for i in todo}
        while todo:
            best=None
            for i in todo:
                if net[i][1] is not None and (best is None or net[i][0]*1.5<best[0]): best=(net[i][0]*1.5,i,('n',net[i][1]))
                for j,u in joined.items():
                    d=math.dist(Q[i],Q[j])
                    if d<330 and (best is None or d<best[0]) and clear(Q[i],Q[j]): best=(d,i,('q',u))
            if not best: break
            d,i,(kd,u)=best; todo.discard(i); p=Q[i]
            if math.dist(nodes[u],p)<14: joined[i]=u; continue
            nodes.append(p); v=len(nodes)-1; joined[i]=v; E.append(dict(a=u,b=v,pts=[nodes[u],p],len=math.dist(nodes[u],p),given=None,new=1))
        for i,s in enumerate(far):
            if i in joined: s['ln0']=joined[i]
    split=defaultdict(list); keep=[]
    for s in stands:
        if 'ln0' in s: s['ln']=s['ln0']; keep.append(s); continue
        b=attach(s)
        if not b: continue
        split[b[1]].append((b[2]+b[3],b[4],s)); keep.append(s)
    for i,lst in split.items():
        e=E[i]; lst.sort(key=lambda z:z[0]); pts=e['pts']; cur=e['a']; f0=0.0; cp=pts[0]; out=[]
        for f,c,s in lst:
            seg=[cp]+[pts[x] for x in range(int(math.floor(f0))+1,int(math.ceil(f-1e-9))) if x>f0]+[c]
            if plen(seg)<7: s['ln']=cur; continue
            if math.dist(c,pts[-1])<7: s['ln']=e['b']; continue
            nodes.append(c); n=len(nodes)-1; out.append(dict(e,a=cur,b=n,pts=seg,len=plen(seg))); s['ln']=n; cur=n;f0=f;cp=c
        seg=[cp]+[pts[x] for x in range(int(math.floor(f0))+1,len(pts)-1)]+[pts[-1]]
        out.append(dict(e,a=cur,b=e['b'],pts=seg,len=plen(seg))); E[i]=None; E+=out
    E=[e for e in E if e]; stands=keep; lanes={s['ln'] for s in stands}
    # dead ends without a use (cut painted bits): pruned
    ch=True
    while ch:
        J=adjf(); dead={i for u in J if len(J[u])==1 and u not in lanes for i in J[u] if not E[i].get('rw') and E[i]['len']<120 and not onrw(nodes[u],40)}
        ch=bool(dead); E=[e for i,e in enumerate(E) if i not in dead]
    # merge chains
    for e in E:
        m=e['pts'][len(e['pts'])//2]; mm=((e['pts'][0][0]+e['pts'][-1][0])/2,(e['pts'][0][1]+e['pts'][-1][1])/2)
        ra,rb=onrw(e['pts'][0],16),onrw(e['pts'][-1],16); e['rw']=e.get('rw') or (ra if ra and ra==rb and onrw(m,16) and e['len']>5 and all(onrw(p,18) for p in e['pts']) else None)
    ch=True
    while ch:
        ch=False; J=adjf()
        for u in list(J):
            if len(J[u])!=2 or u in lanes: continue
            i,j=J[u]
            if i==j or E[i] is None or E[j] is None: continue
            a,b=E[i],E[j]
            if a.get('rw')!=b.get('rw') or bool(onrw(nodes[u],16))!=bool(a.get('rw')): continue
            pa=a['pts'] if a['b']==u else a['pts'][::-1]; pb=b['pts'] if b['a']==u else b['pts'][::-1]; na=a['a'] if a['b']==u else a['b']; nb=b['b'] if b['a']==u else b['a']
            if na==nb: continue
            g=a if a['len']>=b['len'] else b; g=g if g.get('given') else (a if a.get('given') else b)
            E[i]=dict(a=na,b=nb,pts=pa+pb[1:],len=a['len']+b['len'],given=g.get('given'),rw=a.get('rw')); E[j]=None
            for x in J[nb]: pass
            J[nb]=[i if x==j else x for x in J[nb]]; J[u]=[]; ch=True
        E=[e for e in E if e]
    # thin out points on nearly straight pieces
    def rdp(p,eps=.35):
        if len(p)<3: return p
        d=[proj(q,p[0],p[-1])[0] for q in p[1:-1]]; m=max(range(len(d)),key=d.__getitem__)
        return rdp(p[:m+2],eps)[:-1]+rdp(p[m+1:],eps) if d[m]>eps else [p[0],p[-1]]
    for e in E: e['pts']=rdp(e['pts'])
    # ---- names: from the data, else the airport's own location signs, else letters
    votes=defaultdict(Counter)
    for p,h,t in o.signs:
        m=re.search(r'@L\}?([A-Z]{1,2}\d{0,2})',t.replace('{@L}','{@L}')) or re.search(r'\{@L\}([A-Z]{1,2}\d{0,2})',t)
        if not m: continue
        cand=sorted((min(proj(p,a,b)[0] for a,b in zip(e['pts'],e['pts'][1:])),i) for i,e in enumerate(E) if not e.get('rw') and abs(e['pts'][0][0]-p[0])<900 and abs(e['pts'][0][1]-p[1])<900)[:2]
        for q,(d,i) in enumerate(cand):
            if d<45: votes[i][m.group(1)]+=(1 if q==0 else .45)
    for i,v in votes.items():
        if not E[i].get('given'): E[i]['given']=v.most_common(1)[0][0]
    J=adjf()
    def dirn(i,u):
        p=E[i]['pts']; a,b=(p[0],p[min(1,len(p)-1)]) if E[i]['a']==u else (p[-1],p[-2]); return math.atan2(b[0]-a[0],b[1]-a[1])
    used=set();ways=[]
    for i0 in sorted(range(len(E)),key=lambda i:-E[i]['len']):
        if i0 in used or E[i0].get('rw'): continue
        way=[i0];used.add(i0)
        for start in (E[i0]['b'],E[i0]['a']):
            c,u=i0,start
            while True:
                hin=dirn(c,u)+math.pi;best=None;ba=math.radians(40)
                for j in J[u]:
                    if j in used or E[j].get('rw'): continue
                    dh=abs((dirn(j,u)-hin+math.pi)%(2*math.pi)-math.pi)
                    if dh<ba: best,ba=j,dh
                if best is None: break
                used.add(best);way.append(best);u=E[best]['b'] if E[best]['a']==u else E[best]['a'];c=best
        ways.append(way)
    real=0
    for w in ways:
        c=Counter()
        for i in w:
            if E[i].get('given'): c[E[i]['given']]+=E[i]['len']
        if c:
            b=[(l,n) for n,l in c.items()]; g=max(b)[1]
            for i in w:
                E[i]['name']=E[i].get('given') if E[i].get('given') and E[i]['len']>150 else g
                real+=E[i]['len']
        else:
            for i in w: E[i]['name']=None
    # unnamed bits: the name of the named taxiway they touch
    for _ in range(6):
        for i,e in enumerate(E):
            if e.get('rw') or e.get('name'): continue
            c=Counter(E[j]['name'] for u in(e['a'],e['b']) for j in J[u] if E[j].get('name') and not E[j].get('rw'))
            if c: e['nn']=c.most_common(1)[0][0]
        for e in E:
            if e.get('nn'): e['name']=e.pop('nn')
    L_=iter([c for c in 'ABCDEFGHJKLMNPQRSTUVWYZ' if c not in {e.get('name') for e in E}]+['Z']*9999)
    for w in ways:
        if any(not E[i].get('name') for i in w):
            n=next(L_) if sum(E[i]['len'] for i in w)>500 else 'Z'
            for i in w: E[i]['name']=E[i].get('name') or n
    for e in E:
        e['runway']=e.get('rw')
        if e.get('rw'): e['kind']='runway';e['name']=e['rw']
        else:
            r=onrw(e['pts'][0],16) or onrw(e['pts'][-1],16); e['kind']='conn' if r else 'taxi'; e['runway']=r
    # ---- holding points
    holds=[]
    for ei,e in enumerate(E):
        if e['kind']=='runway': continue
        for r in RW:
            off=0
            for p,q in zip(e['pts'],e['pts'][1:]):
                sp,dp,L,u,n=rS(r,p);sq,dq,*_=rS(r,q)
                for side in(-85,85):
                    if (dp-side)*(dq-side)<0:
                        t=(side-dp)/(dq-dp);s=sp+(sq-sp)*t
                        if -100<s<L+100:
                            hp=[round(p[0]+(q[0]-p[0])*t,1),round(p[1]+(q[1]-p[1])*t,1)]; g=math.copysign(1,side)
                            holds.append(dict(name=e['name'],runway=r['id'],p=hp,edge=ei,at=round(off+math.dist(p,hp),1),dir=[round(g*n[0],4),round(g*n[1],4)]))
                off+=math.dist(p,q)
    ids={}
    for e in E:
        for u in(e['a'],e['b']): ids.setdefault(u,len(ids))
    inv=sorted(ids,key=ids.get); rd=lambda p:[round(p[0],1),round(p[1],1)]
    # gate names: from the data, else pier letters round the terminal with numbers
    S=[s for s in stands if s['ln'] in ids]
    if S:
        # piers: groups of stands close together
        gr=[-1]*len(S); g=0
        for i in range(len(S)):
            if gr[i]>=0: continue
            st=[i];gr[i]=g
            while st:
                x=st.pop()
                for y in range(len(S)):
                    if gr[y]<0 and math.dist(S[x]['stop'],S[y]['stop'])<78: gr[y]=g;st.append(y)
            g+=1
        c=np.mean([s['stop'] for s in S],axis=0); order=sorted(range(g),key=lambda q:math.atan2(*(np.mean([S[i]['stop'] for i in range(len(S)) if gr[i]==q],axis=0)-c)))
        LET='ABCDEFGHJKLMNPQRSTUVWXYZ'
        have=set()
        for s in S:
            n=re.sub(r'[^A-Za-z0-9]','',s['name'])[:5].upper(); m=re.match(r'^([A-Z]{0,2})0*(\d{1,3}[A-Z]?)$',n)
            s['nm']=(m.group(1)+m.group(2)) if m and (m.group(1)+m.group(2)) not in have else None
            if s['nm']: have.add(s['nm'])
        li=0
        for q in order:
            mem=[i for i in range(len(S)) if gr[i]==q]; ct=np.mean([S[i]['stop'] for i in mem],axis=0); mem.sort(key=lambda i:math.atan2(*(np.array(S[i]['stop'])-ct)))
            ex=Counter(re.match(r'[A-Z]*',S[i]['nm']).group(0) for i in mem if S[i]['nm']); L=ex.most_common(1)[0][0] if ex else None
            if not L: L=LET[li%len(LET)]; li+=1
            n=1
            for i in mem:
                if not S[i]['nm']:
                    while f'{L}{n}' in have: n+=1
                    S[i]['nm']=f'{L}{n}'; have.add(S[i]['nm'])
                S[i]['term']=L if len(mem)>2 else L
    out=[dict(id=s['nm'],num=s['nm'],term=s['term'] or 'M',stop=rd(s['stop']),hdg=round(s['hdg'],1),laneAt=rd(nodes[s['ln']]),span=round(s['span'],0),airlines='',bridge=bool(s['jet']),laneNode=ids[s['ln']]) for s in S]
    # fence
    pts=sorted({tuple(rd(nodes[u])) for u in ids}|{tuple(r[x]) for r in RW for x in'ab'}|{tuple(s['stop']) for s in out})
    cr=lambda o_,a,b:(a[0]-o_[0])*(b[1]-o_[1])-(a[1]-o_[1])*(b[0]-o_[0])
    def half(P):
        h=[]
        for p in P:
            while len(h)>1 and cr(h[-2],h[-1],p)<=0: h.pop()
            h.append(p)
        return h[:-1]
    hull=half(pts)+half(pts[::-1]); cx,cy=np.mean(hull,axis=0); fence=[]
    for p in hull:
        v=(p[0]-cx,p[1]-cy);L=math.hypot(*v); fence.append([round(p[0]+v[0]/L*250),round(p[1]+v[1]/L*250)])
    D=dict(icao=k,name=o.name,city=o.city,elev=o.elev,origin=dict(lat=o.lat,lon=o.lon),runways=RW,nodes=[rd(nodes[u]) for u in inv],
        edges=[dict(a=ids[e['a']],b=ids[e['b']],pts=[rd(p) for p in e['pts']],name=e['name'],kind=e['kind'],runway=e['runway']) for e in E],holds=holds,stands=out,fence=fence)
    D['_o']=o
    tl=sum(e['len'] for e in E if e['kind']!='runway')
    if verbose: print(k,src,'nodes',len(ids),'edges',len(E),'km %.0f'%(tl/1000),'kept %.2f'%kept,'named %.2f'%(real/max(1,tl)),'stands',len(out),'bridge',sum(s['bridge'] for s in out),Counter(s['src'] for s in S),'holds',len(holds))
    return D
