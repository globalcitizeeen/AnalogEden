import * as THREE from "three";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
const binary = (url) =>
  url instanceof ArrayBuffer
    ? url
    : Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) =>
        c.charCodeAt(0),
      ).buffer;

// Posiciones y normales en metros, índices del objeto evaluado en Blender.
function amberGeometry(url) {
  const buf = binary(url),
    [nv, ni] = new Uint32Array(buf, 0, 2);
  if (8 + nv * 24 + 2 * ni !== buf.byteLength)
    throw new Error("Malla de vidrio incompleta");
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(buf, 8, nv * 3), 3),
  );
  geo.setAttribute(
    "normal",
    new THREE.BufferAttribute(new Float32Array(buf, 8 + nv * 12, nv * 3), 3),
  );
  geo.setIndex(
    new THREE.BufferAttribute(new Uint16Array(buf, 8 + nv * 24, ni), 1),
  );
  geo.computeBoundingSphere();
  return geo;
}
export function amber(root, assets, stone, clock, sunDir, canopy, sunOnGlass) {
  const d = new RGBELoader().parse(binary(assets.glassLight));
  const sky = new THREE.DataTexture(
    d.data,
    d.width,
    d.height,
    THREE.RGBAFormat,
    d.type,
  );
  sky.colorSpace = THREE.LinearSRGBColorSpace;
  sky.flipY = true;
  sky.generateMipmaps = true;
  sky.minFilter = THREE.LinearMipmapLinearFilter;
  sky.magFilter = THREE.LinearFilter;
  sky.wrapS = THREE.RepeatWrapping;
  sky.needsUpdate = true;
  const surface = new THREE.ShaderMaterial({
    uniforms: {
      ...canopy,
      sunDir: { value: sunDir },
      stone: { value: stone },
      sky: { value: sky },
      clock: clock,
    },
    toneMapped: false,
    vertexShader: `
   varying vec3 P,N;
   void main(){
    P=(modelMatrix*vec4(position,1.)).xyz;
    N=normalize(mat3(modelMatrix)*normal);
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
   }`,
    fragmentShader: `
   varying vec3 P,N;
   uniform sampler2D stone,sky,face;
   uniform float clock;
   ${sunOnGlass}
   uniform vec3 sunDir;
   const vec3 origin=vec3(.175,0.,.089);
   // Sección radial en milímetros, usada sólo tras la primera intersección
   // de la malla real. Fondo de 7.8 mm y labio redondeado.
   float bevel(vec2 v,float b){
     return min(max(v.x,v.y),0.)+length(max(v,vec2(0.)))-b;
   }
   float glassSDF(vec3 p){
     float r=length(p.xz);
     float shell=bevel(vec2(r-53.84,6.62-p.y),5.98);
     float cavity=bevel(vec2(r-(48.48+.045*clamp(p.y-14.,0.,13.)),13.8-p.y),6.);
     float lip=length(vec2(r-57.26,p.y-27.73))-2.37;
     return mix(max(shell,-cavity),lip,smoothstep(27.32,27.75,p.y));
   }
   vec3 gradGlass(vec3 p){
     vec2 e=vec2(.09,0.);
     return normalize(vec3(glassSDF(p+e.xyy)-glassSDF(p-e.xyy),
                           glassSDF(p+e.yxy)-glassSDF(p-e.yxy),
                           glassSDF(p+e.yyx)-glassSDF(p-e.yyx)));
   }
   vec3 sampleWorld(vec3 p,vec3 ray,float blur){
     vec2 uv=vec2(.5+atan(ray.x,ray.z)*.15915494,.5+asin(clamp(ray.y,-1.,1.))*.31830989);
     vec3 radiance=textureLod(sky,uv,blur).rgb;
     vec3 color=radiance/(.9+radiance);
     if(ray.y<-.012){
       vec2 base=origin.xz+.001*(p.xz-ray.xz*(p.y/ray.y));
       vec2 tc=.5+(base-vec2(.13,.038))*vec2(1.,-1.)/.44;
       float mask=smoothstep(0.,.08,min(min(tc.x,tc.y),min(1.-tc.x,1.-tc.y)));
       color=mix(color,textureLod(stone,tc,blur*.53).rgb,mask*smoothstep(.018,.14,-ray.y));
     }
     return color;
   }
   void main(){
    vec3 view=normalize(P-cameraPosition),norm=normalize(N);
    vec3 pos=(P-origin)*1000.;
    float fres=.04+.96*pow(1.-clamp(dot(-view,norm),0.,1.),5.);
    vec3 specDir=reflect(view,norm);
    vec3 refl=sampleWorld(pos,specDir,1.85);
    // Reflejo de la abertura de luz en la copa de los árboles.
    vec3 lobe=specDir-sunDir;
    float glint=exp(-dot(lobe*lobe,vec3(11.,28.,17.)));
    float sun=exp(-dot(lobe,lobe)*95.);
    float light=glassLight((P.xz-origin.xz)*.65);
    float keyLight=.35+.65*light;
    vec2 radial=normalize(P.xz-origin.xz+vec2(.000001));
    float west=dot(radial,normalize(sunDir.xz));
    float sideSun=max(0.,dot(norm,sunDir));
    vec3 dir=refract(view,norm,1./1.5);
    float travel=0.;
    bool inside=true;
    vec3 weight=vec3(1.);
    // Seguir la luz a través del espesor, el hueco y el lado opuesto.
    for(int boundary=0;boundary<5;boundary++){
     float signIn=inside?-1.:1.;
     float t=.43;
     bool found=false;
     for(int stepNo=0;stepNo<22;stepNo++){
       vec3 q=pos+dir*t;
       if(q.y>31.||q.y<-.1||length(q.xz)>61.)break;
       float dist=glassSDF(q)*signIn;
       if(dist<.046){found=true;break;}
       t+=max(.045,dist*.92);
     }
     if(!found)break;
     pos+=dir*t;
     if(inside)travel+=t;
     vec3 n=gradGlass(pos)*signIn;
     if(dot(n,dir)>0.)n=-n;
     vec3 outRay=refract(dir,n,inside?1.5:.66666667);
     if(dot(outRay,outRay)<.01){
       dir=reflect(dir,n);
       weight*=.91;
     }else{
       // Pérdida de energía en cada paso vidrio-aire o aire-vidrio.
       float f=.04+.96*pow(1.-clamp(-dot(n,dir),0.,1.),5.);
       weight*=1.-f;
       dir=outRay;
       inside=!inside;
     }
    }
    float path=clamp(travel,3.2,59.);
    // A través del fondo plano los poros siguen legibles. En el canto,
    // los rayos más largos dispersan la imagen de la piedra.
    vec3 incident=sampleWorld(pos,dir,1.41+1.24*smoothstep(6.,24.,path));
    // La piedra recibe la cáustica de Cycles. Atenuar su rojo al verla a través del vidrio.
    incident.g=max(incident.g,.46*incident.r);
    vec3 transmit=incident*weight*exp(-vec3(.023,.121,.64)*path);
    vec3 through=transmit+vec3(.019,.006,.0003)*(1.-exp(-path*.09));
    float wall=1.-abs(norm.y);
    float rim=smoothstep(.0268,.0296,P.y);
    vec3 rgb=mix(through*vec3(1.15,1.09,.55),refl*vec3(.90,.67,.39),fres);
    // El canto interior y el fondo acumulan más espesor de vidrio.
    float radius=length(P.xz-origin.xz);
    float deep=1.-smoothstep(.054,.059,radius);
    float edgeShade=smoothstep(.021,.026,P.y)*(1.-smoothstep(.027,.030,P.y));
    rgb*=mix(vec3(1.),vec3(.39,.325,.16),max(deep,edgeShade)*(1.-fres));
    // Destellos orientados por la normal y la vista sobre el labio curvo.
    float crest=exp(-pow(abs(P.y-.02988)*1370.,2.));
    float sunnyEdge=rim*(.18+.82*max(0.,west))*smoothstep(.0,.55,sideSun);
    rgb+=keyLight*(vec3(1.,.90,.66)*(glint*.87+sun*2.16)
         +vec3(.98,.36,.029)*sunnyEdge*(.19+.83*crest));
    // Luz transmitida por el borde opuesto y el espesor del fondo.
    float backlit=pow(max(0.,-west),3.);
    float band=exp(-pow(abs(P.y-.008)*260.,2.));
    rgb+=vec3(.35,.093,.001)*light*(wall*(.10+.46*backlit)+band*(.45+.33*backlit));
    // La pared frontal recoge la luz ámbar que atraviesa el lateral opuesto.
    float outer=1.-deep;
    float shoulder=smoothstep(.009,.014,P.y)*(1.-smoothstep(.019,.025,P.y));
    float facing=max(0.,dot(norm,-view));
    rgb+=vec3(.44,.129,.001)*keyLight*outer*shoulder*wall*(.32+.68*facing);
    float r=radius;
    float bottom=1.-smoothstep(.001,.009,P.y);
    float foot=smoothstep(.047,.06,r)*bottom;
    rgb+=vec3(.35,.087,.001)*foot*smoothstep(.145,.219,P.x);
    // Filete del labio que recoge la ventana del dosel. La base
    // está en contacto con el travertino y recibe su rebote ámbar.
    float glancing=pow(1.-facing,3.);
    float rimLine=exp(-pow(abs(P.y-.02994)*2450.,2.));
    vec3 viewOut=normalize(cameraPosition-P);
    float opening=dot(radial,normalize(viewOut.xz));
    float glimmer=exp(-pow(abs(opening-.46)*9.,2.))*max(0.,west);
    rgb+=vec3(1.,.86,.57)*keyLight*rimLine*(.052+.88*glimmer+.12*glancing);
    rgb*=1.-.30*bottom*(1.-smoothstep(.0005,.004,P.y));
    rgb+=vec3(.13,.035,.002)*light*band*max(0.,-west);
    gl_FragColor=vec4(max(vec3(.00035),rgb),1.);
    #include <colorspace_fragment>
   }`,
  });
  const glass = new THREE.Mesh(amberGeometry(assets.amber), surface);
  glass.name = "Amber glass";
  root.add(glass);
}
