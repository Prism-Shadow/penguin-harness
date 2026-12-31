/** The night, as GLSL: road, tunnel, houses, cars, lines of light, and the lens they are seen by. */
import { COURSE_GLSL, LAP, TUNNEL } from "./course";

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

/** Shared by the pictures: chance, and the colours of the night. */
const PAINT = `
uniform float uTime;uniform float uRain;uniform float uBoost;
const vec3 BLUE=vec3(.16,.40,1.);const vec3 HAZE=vec3(.012,.026,.066);
/* pow() knows no negative numbers. */
float sq(float x){return x*x;}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float inside(float s,float a,float b,float soft){s=mod(s,${LAP}.);return smoothstep(a-soft,a,s)*smoothstep(b+soft,b,s);}
float tunnel(float s){return inside(s,${TUNNEL.from}.,${TUNNEL.to}.,1.);}
vec3 haze(vec3 c,float d){float f=1.-exp(-d*d/(420.*420.));return mix(c,HAZE*(1.+uRain*.9),f*.92);}
/* The street lamps stand every 40 m, on one side and then the other. */
float lamps(float s,float x,float wide,float far){float a=mod(s,80.)-20.;float b=mod(s,80.)-60.;
return exp(-a*a/wide-(x-4.6)*(x-4.6)/far)+exp(-b*b/wide-(x+4.6)*(x+4.6)/far);}
`;

const pair = (vertex: string, fragment: string) => ({
  vertex: HEAD + vertex,
  fragment: HEAD + fragment,
});

const SCREEN = `out vec2 vUv;void main(){vUv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
gl_Position=vec4(vUv*2.-1.,1.,1.);}`;

/** Behind everything: the glow over the city, its far skyline, stars, and the ring of points. */
export const SKY = pair(
  `uniform vec2 uLens;uniform mat3 uView;out vec3 vDir;void main(){
vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
vDir=transpose(uView)*vec3(p/uLens,1.);gl_Position=vec4(p,1.,1.);}`,
  `${PAINT}in vec3 vDir;out vec4 o;void main(){vec3 d=normalize(vDir);
float a=atan(d.x,d.z),e=d.y;
vec3 c=mix(HAZE*1.5,vec3(.0012,.002,.0055),smoothstep(0.,.42,e));
c+=vec3(.03,.075,.2)*exp(-abs(e)*13.)*(.55+.45*noise(vec2(a*3.,1.)));
float dry=1.-uRain;
vec2 g=vec2(a*70.,e*70.);vec2 cell=floor(g);float star=hash(cell);
vec2 q=fract(g)-.5;c+=vec3(.6,.75,1.)*step(.965,star)*smoothstep(.13,.0,length(q))*smoothstep(.1,.3,e)*dry*.9*fract(star*91.);
for(int i=0;i<2;i++){float f=float(i);float w=mix(90.,54.,f);float n=floor(a*w);float r=hash(vec2(n,3.+f));
float top=mix(.035,.055,f)*r*r+.012+.1*step(.965,r)*r;
if(e<top){vec2 u=vec2(fract(a*w)*5.,e*330.);vec2 k=floor(u);
float lit=step(.76,hash(k+n*7.))*step(.25,fract(u.x))*step(.35,fract(u.y));
c=mix(vec3(.004,.009,.024)*(1.6-f*.6),c,.12)+vec3(.35,.55,1.)*lit*.28*(1.-f*.35);}}
o=vec4(c,1.);}`,
);

const STRIP = `${COURSE_GLSL}uniform float uS;layout(location=0) in vec3 aAt;
out vec3 vR;out vec3 vP;void main(){float s=uS+aAt.x;vR=vec3(aAt.y,aAt.z,s);vP=bend(s,aAt.y,aAt.z);gl_Position=lens(vP);}`;

/** The carriageways and the walls beside them. */
export const ROAD = pair(
  STRIP,
  `${PAINT}uniform vec4 uCar;in vec3 vR;in vec3 vP;out vec4 o;
float mark(float x,float c,float w){float a=max(fwidth(x),1e-4);return clamp((w-abs(x-c))/a+.5,0.,1.)*min(1.,2.*w/a);}
void main(){float x=vR.x,h=vR.y,s=vR.z,d=length(vP);float tn=tunnel(s);
float fade=exp(-d*.012);vec3 c;
if(h>.02||x>6.95||(x<-6.95&&x>-7.9)){
 c=vec3(.006,.009,.017)+vec3(.02,.035,.075)*h*.4;
 c+=BLUE*.34*exp(-(.98-h)*5.5)*(1.-tn*.6);
 float joint=mod(s,10.);c*=1.-.5*smoothstep(.12,.0,abs(joint-5.)*1.)*fade;
 c+=vec3(.5,.7,1.)*lamps(s,x,60.,40.)*.03*(1.-tn);
}else{
 float grain=hash(floor(vec2(x*22.,s*9.)));
 float worn=noise(vec2(x*2.3,s*.035))*.6+noise(vec2(x*11.,s*.21))*.4;
 c=vec3(.0085,.0115,.019)*(.75+.7*worn);c*=1.-uRain*.45;
 c+=vec3(.012,.018,.03)*grain*exp(-d*.07);
 float lane=0.;float dash=smoothstep(0.,.25,mod(s,12.))*smoothstep(5.4,5.1,mod(s,12.));
 bool own=x>-7.5;
 if(own){lane+=(mark(x,-1.85,.075)+mark(x,1.85,.075))*dash;lane+=mark(x,-5.75,.09)+mark(x,5.75,.09);}
 else{lane+=(mark(x,-12.4,.075)+mark(x,-16.,.075))*dash*.6+mark(x,-9.1,.09)*.6;}
 float pool=lamps(s,x,95.,34.)*(1.-tn);
 vec3 light=vec3(.62,.76,1.)*pool*.42;
 if(!own)light*=.3;
 /* The own headlights. */
 float ds=s-uCar.x-2.2,dx=x-uCar.y-ds*uCar.z;
 float w=.9+max(ds,0.)*.085;float beam=smoothstep(-.5,7.,ds)*exp(-max(ds,0.)*.024);
 beam*=exp(-sq((dx-.55)/w))+exp(-sq((dx+.55)/w));
 light+=vec3(.86,.93,1.)*beam*.34;
 /* Light strips of the tunnel, and the lit edges of the road. */
 light+=vec3(.55,.75,1.)*tn*(.12+.5*exp(-sq((abs(x)-3.4)/1.6))*(.35+.65*smoothstep(3.,0.,abs(mod(s,10.)-5.))));
 c+=light*(vec3(.115,.12,.135)*(.55+.9*worn)*(1.-uRain*.35)+lane*1.15)+lane*vec3(.05,.065,.1);
 c+=BLUE*(exp(-(6.95-x)*1.25)+(own?exp(-(x+6.95)*1.25):0.))*.13*(1.-tn*.7);
 /* Standing water holds the sky. */
 float graze=pow(1.-clamp(-normalize(vP).y*2.2,0.,1.),3.);
 float pud=smoothstep(.35,.75,noise(vec2(x*.55,s*.06)+3.));
 c+=(HAZE*2.2+vec3(.01,.03,.08))*graze*(.10+uRain*(.7+1.3*pud));
 c+=vec3(1.,.05,.03)*exp(-sq((x-uCar.y)/1.1)-sq((s-uCar.x+3.3)/1.1))*.055;
 c+=vec3(.25,.5,1.)*uBoost*exp(-sq((x-uCar.y)/1.3)-sq((s-uCar.x+4.2)/1.8))*.38;
}
o=vec4(haze(c,d),1.);}`,
);

/** The tunnel's walls and roof; the strip is there all along and shows only inside it. */
export const TUBE = pair(
  STRIP,
  `${PAINT}in vec3 vR;in vec3 vP;out vec4 o;void main(){float s=mod(vR.z,${LAP}.);
if(s<${TUNNEL.from}.||s>${TUNNEL.to}.)discard;float x=vR.x,h=vR.y,d=length(vP);
float rib=mod(s,10.);vec3 c=vec3(.012,.017,.03);
float seam=smoothstep(.0,.35,abs(rib-5.)-.05);c*=.45+.55*seam;
float near=exp(-sq((abs(x)-3.4)/1.5))*step(5.,h)+exp(-sq((h-5.4)/2.2))*.35;
c+=vec3(.16,.27,.5)*near*(.25+.75*exp(-sq((rib-5.)/2.6)));
c+=vec3(.05,.1,.22)*smoothstep(.25,.0,abs(h-1.9))*1.6;
float gate=min(s-${TUNNEL.from}.,${TUNNEL.to}.-s);c+=BLUE*exp(-gate*.35)*1.2;
o=vec4(haze(c,d*.8),1.);}`,
);

/** The houses along the road, by the windows that are lit. */
export const HOUSES = pair(
  `${COURSE_GLSL}layout(location=0) in vec3 aAt;layout(location=1) in vec3 aN;
layout(location=3) in vec4 iAt;layout(location=4) in vec2 iMore;
out vec3 vP;out vec2 vFace;flat out vec2 vCells;flat out float vSeed;out float vSide;out float vH;void main(){
float s=iAt.x+aAt.z*iAt.w,x=iAt.y+aAt.x*iAt.z;float y=aAt.y*iMore.x-14.;
vP=bend(s,x,y);gl_Position=lens(vP);vSeed=iMore.y;vH=aAt.y*iMore.x;
float across=abs(aN.x)>.5?aAt.z*iAt.w:aAt.x*iAt.z;vFace=vec2(across,aAt.y*iMore.x);
vCells=vec2(abs(aN.x)>.5?iAt.w:iAt.z,iMore.x);vSide=abs(aN.y)>.5?2.:abs(aN.x);}`,
  `${PAINT}in vec3 vP;in vec2 vFace;flat in vec2 vCells;flat in float vSeed;in float vSide;in float vH;out vec4 o;void main(){
float d=length(vP);vec3 c=vec3(.0035,.006,.0135)+vec3(.012,.026,.066)*exp(-vH*.035)*1.1;
if(vSide<1.5){vec2 size=vec2(1.7+fract(vSeed*7.)*1.6,3.1);vec2 g=(vFace+vec2(200.,0.))/size;vec2 k=floor(g),f=fract(g);
vec2 a=fwidth(g);float seen=1.-smoothstep(.35,1.1,max(a.x,a.y));
float floorLit=step(.55,hash(vec2(k.y,vSeed*91.)));
float r=hash(k+vSeed*513.);float lit=step(mix(.93,.62,floorLit),r);
vec2 w=smoothstep(vec2(.16,.3)-a,vec2(.16,.3)+a,f)*smoothstep(vec2(.84,.78)+a,vec2(.84,.78)-a,f);
vec3 tone=mix(vec3(.42,.62,1.),vec3(1.,.80,.55),step(.86,fract(r*57.)));
c+=tone*(lit*w.x*w.y*seen*(.25+.75*fract(r*13.))*.62+(1.-seen)*.035);
float edge=smoothstep(.0,.6,vCells.x*.5-abs(vFace.x));c+=vec3(.02,.04,.1)*(1.-edge)*.8;
float crown=smoothstep(1.2,.2,vCells.y-vH)*step(.6,fract(vSeed*31.));c+=BLUE*crown*.5;}
o=vec4(haze(c,d*.72),1.);}`,
);

/** A car: paint that mirrors the lamps it passes under, dark glass, a lamp across the tail. */
export const CAR = pair(
  `${COURSE_GLSL}uniform vec4 uAt;uniform vec4 uPose;layout(location=0) in vec3 aAt;layout(location=1) in vec3 aN;layout(location=2) in float aSkin;
out vec3 vP;out vec3 vN;out vec3 vL;out vec3 vR;flat out float vSkin;
void main(){vec3 p=aAt;p.y*=uPose.w;vec3 n=aN;
if(aSkin!=6.){float r=uPose.x,q=uPose.z;
p.xy=vec2(p.x*cos(r)-(p.y-.4)*sin(r),(p.y-.4)*cos(r)+p.x*sin(r)+.4);n.xy=vec2(n.x*cos(r)-n.y*sin(r),n.y*cos(r)+n.x*sin(r));
p.y+=p.z*q;}
float w=uPose.y;p.xz=vec2(p.x*cos(w)+p.z*sin(w),p.z*cos(w)-p.x*sin(w));n.xz=vec2(n.x*cos(w)+n.z*sin(w),n.z*cos(w)-n.x*sin(w));
vR=vec3(uAt.y+p.x,p.y,uAt.x+p.z);vP=bend(vR.z,vR.x,vR.y);vN=n;vL=aAt;vSkin=aSkin;gl_Position=lens(vP);}`,
  `${PAINT}uniform vec3 uPaint;uniform vec2 uGlow;in vec3 vP;in vec3 vN;in vec3 vL;in vec3 vR;flat in float vSkin;out vec4 o;
vec3 env(vec3 r){float up=r.y;float tn=tunnel(vR.z);
vec3 c=mix(HAZE*2.6+vec3(.01,.03,.08),vec3(.003,.006,.014),smoothstep(0.,.45,up));
c=mix(c,vec3(.005,.007,.012),smoothstep(.02,-.1,up));
c+=vec3(.05,.12,.3)*exp(-sq((up-.05)/.07));
c+=BLUE*exp(-sq((up-.02)/.045))*smoothstep(.35,.9,abs(r.x))*.9*(1.-tn);
vec2 g=vec2(atan(r.x,r.z)*9.,up*26.);c+=vec3(.3,.5,1.)*step(.8,hash(floor(g)))*smoothstep(.55,.1,up)*step(.03,up)*.10;
if(up>.03){vec2 q=r.xz/up*(8.2-vR.y);float s=vR.z+q.y,x=vR.x+q.x;
c+=vec3(.8,.9,1.)*lamps(s,x,3.2,9.)*2.6*(1.-tn);
float strip=exp(-sq((abs(x*.75)-3.4)/.4))*smoothstep(3.2,2.8,abs(mod(s,10.)-5.));c+=vec3(.6,.8,1.)*strip*2.2*tn;}
return c;}
void main(){vec3 v=normalize(vP),n=normalize(vN);if(dot(n,v)>0.)n=-n;float d=length(vP);
if(vSkin==6.){vec2 q=abs(vL.xz)/vec2(1.5,2.85);float a=smoothstep(1.,.35,length(pow(q,vec2(2.4))));o=vec4(0.,0.,0.,a*.93);return;}
vec3 r=reflect(v,n);float f=pow(1.-max(dot(-v,n),0.),5.);
float over=lamps(vR.z,vR.x,120.,60.)*(1.-tunnel(vR.z))+tunnel(vR.z)*.55;
vec3 light=vec3(.10,.13,.20)*(.55+.45*n.y)+vec3(.75,.86,1.)*max(n.y,0.)*over*.42
+vec3(.05,.1,.24)*max(abs(n.x),0.)*.7+vec3(.10,.13,.19)*max(-n.z,0.);
vec3 c;
if(vSkin==0.||vSkin==7.){vec3 paint=vSkin==7.?mix(BLUE,vec3(.04,.18,.9),.4):uPaint;
c=paint*light+env(r)*(.055+.945*f)*1.05;
vec3 r2=reflect(v,normalize(n+vec3(hash(floor(vL.xz*240.))-.5,0.,hash(floor(vL.zy*240.))-.5)*.10));c+=env(r2)*paint*.10;
c*=mix(.35,1.,smoothstep(.16,.42,vL.y));}
else if(vSkin==1.){c=vec3(.002,.003,.006)+env(r)*(.07+.93*f)*.95;}
else if(vSkin==2.){c=vec3(.010,.012,.016)*(.4+light*3.)+env(r)*(.015+.25*f);}
else if(vSkin==3.){c=vec3(2.6,.07,.045)*uGlow.x;c+=vec3(1.2,.5,.4)*uGlow.x*step(abs(vL.y-.711),.0035);}
else if(vSkin==4.){c=vec3(.021,.022,.025)*(.35+light*3.)+env(r)*(.01+.05*f);}
else c=vec3(.16,.17,.19)*light+env(r)*.25;
if(vL.z<-2.1&&vSkin!=3.)c+=vec3(1.,.04,.03)*uGlow.x*exp(-sq((vL.y-.7)/.085))*.13*step(.4,vL.y)*step(abs(vL.x),.95);
c+=vec3(.2,.45,1.)*uGlow.y*max(-n.z,0.)*exp(-sq((vL.y-.42)/.22))*.7;
o=vec4(haze(c,d*.7),1.);}`,
);

/**
 * Every light that is a line: edges of the road, lamps, traces of tail lamps, rain. A line is
 * drawn in road space from one end to the other, never thinner than a pixel, with its own glow.
 */
export const LINES = pair(
  `${COURSE_GLSL}uniform float uMirror;uniform vec2 uPixel;uniform float uNear;
layout(location=0) in vec3 aAt;layout(location=3) in vec4 iA;layout(location=4) in vec4 iB;layout(location=5) in vec4 iC;
out vec2 vAt;out vec3 vC;flat out float vSoft;
void main(){vec3 a=iA.xyz,b=vec3(iA.w,iB.xy);float t=aAt.x;
float cut=b.x-a.x>.001?clamp((uNear-a.x)/(b.x-a.x),0.,1.):0.;t=max(t,cut);
vec3 p=mix(a,b,t);float e=.02;vec3 q=mix(a,b,t+e),z=mix(a,b,t-e);
if(uMirror>0.){p.z*=-1.;q.z*=-1.;z.z*=-1.;}
vec4 c=lens(bend(p.x,p.y,p.z)),d=lens(bend(q.x,q.y,q.z)),f=lens(bend(z.x,z.y,z.z));
vec2 sc=1./uPixel;float cw=max(c.w,.3);
vec2 dir=(d.xy/max(d.w,.3)-f.xy/max(f.w,.3))*sc;float len=length(dir);dir=len>1e-3?dir/len:vec2(0.,1.);
float real=iB.z*uLens.y/cw*sc.y*(1.+uMirror*1.6);float core=max(real,.75);
float soft=iC.w;float reach=core*mix(4.2,1.6,soft)+1.;
vec2 off=(dir*aAt.z+vec2(-dir.y,dir.x)*aAt.y)*reach;
gl_Position=vec4(c.xy+off*uPixel*c.w,c.z,c.w);if(c.w<.2)gl_Position=vec4(2.,2.,2.,1.);
vAt=vec2(aAt.z,aAt.y)*reach/core;vSoft=soft;
float dim=min(1.,real/core);
vC=iC.xyz*mix(dim,1.,.12)*mix(1.,t*t,iB.w)*exp(-c.w*mix(.0036,.0011,step(iB.w,.0)));
if(uMirror>0.)vC*=exp(-max(-p.z,0.)*.10);}`,
  `${PAINT}uniform float uMirror;in vec2 vAt;in vec3 vC;flat in float vSoft;out vec4 o;void main(){float d=length(vAt);
float core=exp(-d*d*1.6),halo=exp(-d*.95)*.30*smoothstep(4.2,2.4,d);
vec3 c=mix(vC*(core+halo)+dot(vC,vec3(.33))*exp(-d*d*4.)*.55,vC*max(0.,1.-d*d*.39)*max(0.,1.-d*d*.39),vSoft);
if(uMirror>0.){float ripple=.35+.65*noise(vec2(gl_FragCoord.x*.02,gl_FragCoord.y*.12+uTime*6.));c=vC*exp(-d*d*.8)*mix(.16,1.35*ripple,uRain);}
o=vec4(c,0.);}`,
);

/** Keeps what is bright, small. */
export const BRIGHT = pair(
  SCREEN,
  `uniform sampler2D uMap;uniform vec2 uStep;uniform float uFloor;in vec2 vUv;out vec4 o;void main(){vec3 c=vec3(0.);
for(int i=0;i<4;i++){vec2 k=vec2(i&1,i>>1)*2.-1.;vec3 t=min(texture(uMap,vUv+k*uStep).rgb,vec3(3.));c+=t/(1.+dot(t,vec3(.2)));}
c*=.25;float l=max(c.r,max(c.g,c.b));o=vec4(c*smoothstep(uFloor,uFloor*3.+.001,l),1.);}`,
);
export const BLUR = pair(
  SCREEN,
  `uniform sampler2D uMap;uniform vec2 uStep;in vec2 vUv;out vec4 o;void main(){
vec3 c=texture(uMap,vUv).rgb*.227;c+=(texture(uMap,vUv+uStep*1.385).rgb+texture(uMap,vUv-uStep*1.385).rgb)*.316;
c+=(texture(uMap,vUv+uStep*3.231).rgb+texture(uMap,vUv-uStep*3.231).rgb)*.0703;o=vec4(c,1.);}`,
);

/** The lens: what rushes past smears, light blooms, grain and a darker rim. */
export const LENS = pair(
  SCREEN,
  `${PAINT}uniform sampler2D uMap;uniform sampler2D uGlowA;uniform sampler2D uGlowB;uniform vec2 uSize;uniform vec2 uFar;uniform float uRush;uniform float uShock;
uniform vec3 uKeep;uniform int uTaps;in vec2 vUv;out vec4 o;
/* 0 on the own car, 1 away from it. */
float sharp(vec2 at){vec2 q=abs(at-uKeep.xy)/uKeep.z*vec2(1.,uSize.y/uSize.x*1.35);return smoothstep(.86,1.02,max(q.x,q.y));}
void main(){vec2 uv=vUv;float asp=uSize.x/uSize.y;
uv.x+=sin(uTime*61.)*uShock*.005;uv.y+=cos(uTime*53.)*uShock*.006;
vec2 away=uv-uFar;float r=length(away*vec2(asp,1.));
float amount=uRush*smoothstep(.10,.9,r)*sharp(uv);
vec3 c=texture(uMap,uv).rgb;float all=1.;
if(amount>.002){float jit=hash(gl_FragCoord.xy+fract(uTime)*61.);
for(int i=1;i<=uTaps;i++){float k=(float(i)-jit*.9)/float(uTaps+1);vec2 at=uv-away*k*amount;float w=sharp(at)*(1.-k*.5);c+=min(texture(uMap,at).rgb,vec3(4.))*w;all+=w;}}
c/=all;
c+=texture(uGlowA,uv).rgb*.55+texture(uGlowB,uv).rgb*.75;
c=1.-exp(-c*1.75);c=pow(c,vec3(.86));
vec2 q=vUv-.5;c*=1.-dot(q,q)*.75;
c+=(hash(gl_FragCoord.xy+fract(uTime*7.)*113.)-.5)*.016;
o=vec4(c,1.);}`,
);
