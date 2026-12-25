# the airfield's outline: everything paved, grown and rounded, so bays and rivers between the runways stay water
import json,re,sys,glob,math,numpy as np,cv2
for f in sorted(glob.glob('/home/claude/a320neocockpit/src/world/apt/k???.js')):
    s=open(f).read(); i=s.index('export default ')+15; head=s[:i]; D=json.loads(s[i:].rstrip().rstrip(';'))
    P=np.array(D['nodes']+[r[k] for r in D['runways'] for k in 'ab']+[x['stop'] for x in D['stands']],float); lo=P.min(0)-500; C=5.0; W,H=((P.max(0)+500-lo)/C).astype(int)
    T=lambda p:np.round((np.array(p,float)-lo)/C).astype(np.int32); m=np.zeros((H,W),np.uint8)
    for r in D['runways']:
        a,b=np.array(r['a']),np.array(r['b']); u=(b-a)/np.linalg.norm(b-a); cv2.line(m,tuple(T(a-u*70).tolist()),tuple(T(b+u*70).tolist()),1,int((r['w']+150)/C))
    for e in D['edges']: cv2.polylines(m,[T(e['pts'])],0,1,int(120/C))
    for x in D['stands']: cv2.circle(m,tuple(T(x['stop']).tolist()),int(85/C),1,-1); cv2.line(m,tuple(T(x['stop']).tolist()),tuple(T(x['laneAt']).tolist()),1,int(110/C))
    t=D['terminal']
    for lv,p in t['polys']+([[0,t['land']]] if t['land'] else []): cv2.fillPoly(m,[T(np.array(p).reshape(-1,2))],1)
    K=lambda r:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*r+1,2*r+1)); m=cv2.copyMakeBorder(m,60,60,60,60,cv2.BORDER_CONSTANT)
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,K(int(130/C))); 
    k=26
    while True:   # one piece
        cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
        if len(cs)==1 or k>400: break
        m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,K(k)); k+=12
    c=max(cs,key=cv2.contourArea); ap=cv2.approxPolyDP(c,2.2,True)[:,0,:]-60
    D['fence']=[[int(round(x*C+lo[0])),int(round(y*C+lo[1]))] for x,y in ap]
    open(f,'w').write(head+json.dumps(D,separators=(',',':'))+';\n'); print(f[-7:-3],len(cs),len(ap),end=' | ')
