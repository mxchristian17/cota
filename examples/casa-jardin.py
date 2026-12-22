# Agrega el jardín a casa.cota: árboles, cercos, pastos altos y césped cortado cerca de la cámara, como mallas.
# Es la escena de docs/images/render-house.jpg. El resultado pesa 31 MB, por eso no está en el repositorio.
# Uso, desde la raíz del repositorio: python3 examples/casa-jardin.py  -> examples/casa-jardin.cota
import json,math,os,random
random.seed(7)
HERE=os.path.dirname(os.path.abspath(__file__))
R=json.load(open(os.path.join(HERE,'casa.cota'),encoding='utf-8'))
leaf=lambda i,n,c,t:{'id':i,'name':n,'color':c,'roughness':.55,'specular':.5,'translucency':.35,'translucencyColor':t}
IDS={'Follaje':'M101','Follaje 2':'M102','Follaje oscuro':'M103','Pasto alto':'M104','Brizna':'M105','Corteza':'M106'}
R['materials']+=[leaf('M101','Leaves','#4f6f2a','#a9c94e'),leaf('M102','Light leaves','#647f33','#bcd35c'),
 leaf('M103','Dark leaves','#35502a','#86a845'),leaf('M104','Tall grass','#8a9150','#cfcf86'),leaf('M105','Grass blades','#5d7440','#a3b868'),
 {'id':'M106','name':'Bark','color':'#5d4c3e','roughness':.95}]
def add(p,m,t='SOLID3D'): R['entities'].append({'id':f"e{len(R['entities'])+1}",'type':t,'layer':'0','props':p,'material':IDS[m]})
def box(x0,y0,z0,x1,y1,z1,m): add({'op':'BOX','origin':[round(x0,4),round(y0,4),round(z0,4)],'width':round(x1-x0,4),'depth':round(y1-y0,4),'height':round(z1-z0,4)},m)
def mesh(v,f,m): add({'vertices':[[round(c,3) for c in p] for p in v],'faces':f},m,'MESH3D')
# Vegetación
def leafquad(c,size,V,F):
    a=random.uniform(0,2*math.pi);t=random.uniform(-.9,.9);b=random.uniform(0,2*math.pi)
    u=(math.cos(a)*math.cos(t),math.sin(a)*math.cos(t),math.sin(t))
    r=(math.cos(b),math.sin(b),random.uniform(-.6,.6))
    v=(u[1]*r[2]-u[2]*r[1],u[2]*r[0]-u[0]*r[2],u[0]*r[1]-u[1]*r[0]);l=math.sqrt(sum(q*q for q in v)) or 1;v=[q/l for q in v]
    n=len(V);w=size*.42
    V+= [[c[i]-u[i]*size/2 for i in range(3)],[c[i]+v[i]*w/2 for i in range(3)],[c[i]+u[i]*size/2 for i in range(3)],[c[i]-v[i]*w/2 for i in range(3)]]
    F.append([n,n+1,n+2,n+3])
def tube(p,q,r0,r1,V,F,k=9):
    d=[q[i]-p[i] for i in range(3)];l=math.sqrt(sum(x*x for x in d));d=[x/l for x in d]
    a=(0,0,1) if abs(d[2])<.9 else (1,0,0);u=(d[1]*a[2]-d[2]*a[1],d[2]*a[0]-d[0]*a[2],d[0]*a[1]-d[1]*a[0]);m=math.sqrt(sum(x*x for x in u));u=[x/m for x in u]
    w=(d[1]*u[2]-d[2]*u[1],d[2]*u[0]-d[0]*u[2],d[0]*u[1]-d[1]*u[0]);n=len(V)
    for c,r in ((p,r0),(q,r1)):
        for j in range(k):
            t=2*math.pi*j/k;V.append([c[i]+r*(u[i]*math.cos(t)+w[i]*math.sin(t)) for i in range(3)])
    for j in range(k): F.append([n+j,n+(j+1)%k,n+k+(j+1)%k,n+k+j])
def tree(x,y,h,rad,leaves,size,m):
    V,F=[],[];tips=[]
    def grow(p,d,l,r,lev):
        q=[p[i]+d[i]*l for i in range(3)];tube(p,q,r,r*.68,V,F,9 if lev<2 else 5)
        if lev>=3: tips.append(q);return
        if lev>=1: tips.append(q)
        for _ in range(4 if lev==0 else 3):
            a=random.uniform(0,2*math.pi);s=random.uniform(.45,.95)
            nd=[d[0]*.6+s*math.cos(a),d[1]*.6+s*math.sin(a),d[2]*.65+random.uniform(.1,.4)];n=math.sqrt(sum(c*c for c in nd))
            grow(q,[c/n for c in nd],l*random.uniform(.58,.78),r*.6,lev+1)
    grow([x,y,-.05],[random.uniform(-.05,.05),random.uniform(-.05,.05),1],h*.36,h*.022,0)
    mesh(V,F,'Corteza')
    for part in range(2):
        V,F=[],[]
        for _ in range(leaves//2):
            t=random.choice(tips);g=[9]*3
            while sum(c*c for c in g)>2.6: g=[random.gauss(0,1) for _ in range(3)]
            leafquad([t[i]+g[i]*rad*(.3 if i<2 else .24) for i in range(3)],size*random.uniform(.7,1.3),V,F)
        mesh(V,F,m if part==0 else m+' 2')
def hedge(x0,y0,x1,y1,h,n,size,m):
    box(x0+.12,y0+.12,0,x1-.12,y1-.12,h-.12,'Follaje oscuro')
    V,F=[],[]
    for _ in range(n):
        p=[random.uniform(x0,x1),random.uniform(y0,y1),random.uniform(0,h)];s=random.choice([0,1,2,2])
        if s<2: p[s]=(x0,x1)[random.random()>.5] if s==0 else (y0,y1)[random.random()>.5]
        else: p[2]=h
        p=[c+random.gauss(0,.05) for c in p];leafquad(p,size*random.uniform(.7,1.3),V,F)
    mesh(V,F,m)
tree(-7.5,-2.0,7.5,2.6,26000,.085,'Follaje');tree(19.5,1.5,8.0,2.8,26000,.09,'Follaje');tree(-14.5,-19.5,8.5,3.0,14000,.12,'Follaje')
for x,y,h in ((-11,13,10),(-4,15,11.5),(3.5,14.5,10.5),(10,16,12),(17,14,10.5),(24,12,11.5),(-18,9,10),(31,9,11),(-24,16,12),(38,17,13),(-31,8,11)): tree(x,y,h,h*.34,9000,.17,'Follaje')
hedge(-44,11.0,44,12.0,2.3,16000,.17,'Follaje oscuro')
hedge(15.6,-1.4,17.2,-.5,.75,2600,.09,'Follaje');hedge(-3.0,-1.05,-1.8,-.35,.6,1800,.08,'Follaje')
# Pastos ornamentales junto a la terraza
def grass(x,y,n,h,m):
    V,F=[],[]
    for _ in range(n):
        a=random.uniform(0,2*math.pi);r=random.uniform(0,.12);l=h*random.uniform(.6,1.1);bend=random.uniform(.1,.6)*h;w=.006
        p=[x+r*math.cos(a),y+r*math.sin(a)];s=(-math.sin(a)*w,math.cos(a)*w);k=len(V);N=4
        for j in range(N+1):
            t=j/N;q=(p[0]+math.cos(a)*bend*t*t,p[1]+math.sin(a)*bend*t*t,l*(t-.25*t*t));g=1-t*.85
            V+=[[q[0]+s[0]*g,q[1]+s[1]*g,q[2]],[q[0]-s[0]*g,q[1]-s[1]*g,q[2]]]
        for j in range(N): F.append([k+2*j,k+2*j+1,k+2*j+3,k+2*j+2])
    mesh(V,F,m)
for k in range(9): grass(2.25+random.uniform(-.1,.1),-4.7+.55*k,260,.85,'Pasto alto')
for k in range(7): grass(13.4+.55*k+random.uniform(-.1,.1),-6.0+random.uniform(-.2,.2),260,.9,'Pasto alto')
# Césped cercano a la cámara: hojas de verdad
V,F=[],[]
for _ in range(120000):
    x=random.uniform(-7,3.4);y=random.triangular(-18.6,-5,-16)
    if -1.1<x<1.7 and y>-11.6: continue
    a=random.uniform(0,2*math.pi);l=random.uniform(.04,.085);b_=random.uniform(.0,.03);w=.004;k=len(V)
    V+=[[x-math.sin(a)*w,y+math.cos(a)*w,0],[x+math.sin(a)*w,y-math.cos(a)*w,0],[x+math.cos(a)*b_,y+math.sin(a)*b_,l]];F.append([k,k+1,k+2])
mesh(V,F,'Brizna')
out=os.path.join(HERE,'casa-jardin.cota')
json.dump(R,open(out,'w',encoding='utf-8'),separators=(',',':'))
print(out,len(R['entities']),'objects')
