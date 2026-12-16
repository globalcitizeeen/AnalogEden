import { luzFiltrada, filterGLSL } from "./backlight.js";
import { crearBrisa, ciclo } from "./breeze.js";
import { sotobosque, shadowGLSL } from "./undergrowth.js";
import { musgo } from "./moss.js";
import { fronda } from "./fern.js";
import * as THREE from "three";
import { panorama, feet } from "./optics.js";
import { amber } from "./amber.js";
// El plano de apoyo se conserva en y=0. La cota del suelo y la base
// de la piedra suben juntas, sin cambiar el encuadre del reproductor.
const lift = 0.027;
const eye = new THREE.Vector3(0.286095, 0.588988, 2.330056);
const aim = new THREE.Vector3(0, 0.124, 0);
function photo(fov, aspect, pos = eye, target = aim) {
  const c = new THREE.PerspectiveCamera(fov, aspect, 0.003, 40);
  c.position.copy(pos);
  c.lookAt(target);
  c.updateMatrixWorld(true);
  return c;
}
function proj(c) {
  return c.projectionMatrix.clone().multiply(c.matrixWorldInverse);
}
function reader(src) {
  const buffer =
    src instanceof ArrayBuffer
      ? src
      : Uint8Array.from(atob(src.slice(src.indexOf(",") + 1)), (x) =>
          x.charCodeAt(0),
        ).buffer;
  let offset = 0;
  function take(type, count) {
    const a =
      offset % type.BYTES_PER_ELEMENT
        ? new type(
            buffer.slice(offset, offset + count * type.BYTES_PER_ELEMENT),
          )
        : new type(buffer, offset, count);
    offset += a.byteLength;
    return a;
  }
  return (animated) => {
    const [n, k] = take(Uint32Array, 2),
      geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.BufferAttribute(take(Float32Array, 3 * n), 3),
    );
    geo.setIndex(new THREE.BufferAttribute(take(Uint32Array, k), 1));
    if (animated)
      for (let i = 1; i < 4; i++)
        geo.setAttribute(
          "delta" + i,
          new THREE.BufferAttribute(take(Int16Array, 3 * n), 3, true),
        );
    return geo;
  };
}
// La distancia al plano de los carretes se mide sobre el eje óptico.
// Usamos el alfa libre del material opaco para guardar el desenfoque.
// El primer plano recibe un radio mayor que la vegetación del fondo.
const focoGLSL = `
 float focoVegetal(){
   float focal=-(viewMatrix*vec4(0.,.092,.028,1.)).z;
   float separation=1.-focal*gl_FragCoord.w;
   float radius=smoothstep(.027,.41,abs(separation));
   return separation<0.?1.-.74*radius:1.-.55*radius;
 }
`;
// La vegetación distante se apoya en una superficie curva que se une al suelo.
export function backdropGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 168, 112);
  const c = photo(36, 2112 / 1112),
    v = new THREE.Vector3();
  const { position: p, uv } = g.attributes;
  for (let i = 0; i < p.count; i++) {
    let u = uv.getX(i),
      w = uv.getY(i);
    const x = (2 * u - 1) * 1.32,
      y = (2 * w - 1) * 1.22;
    v.set(x, y, 0.4).unproject(c).sub(eye).normalize();
    const floor = (-0.218 - eye.y) / Math.min(-0.001, v.y);
    const back = 3.2 + Math.abs(x) * 0.21;
    const t =
      Math.min(floor, back) -
      0.4 * Math.max(0, 1 - Math.abs(floor - back) / 1.6) ** 2;
    v.multiplyScalar(t).add(eye);
    p.setXYZ(i, v.x, v.y, v.z);
    uv.setXY(i, 0.5 + x * 0.5, 0.5 + y * 0.5);
  }
  return g;
}
function fondo(scene, map, time, cuticula, renderer, source, air) {
  const g = backdropGeometry();
  map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
  const shadow = sotobosque(
    scene,
    g,
    time,
    amplitud,
    cuticula,
    renderer,
    source,
    air,
  );
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      mapa: { value: map },
      clock: time,
      bajoSol: { value: shadow.texture },
    },
    vertexShader: `varying vec2 coord; varying vec3 pos;
 void main(){pos=position;coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `${shadowGLSL}\n${focoGLSL}
 varying vec2 coord;varying vec3 pos; uniform sampler2D mapa;uniform float clock;
 void main(){
   float outer=smoothstep(.326,.406,max(abs(coord.x-.5),abs(coord.y-.5)));
   // Perspectiva aérea en metros, con el plano de foco en el grabador.
   float extra=distance(cameraPosition,pos+vec3(0.,${lift},0.))-distance(cameraPosition,vec3(0.,.11,0.));
   float farLayer=smoothstep(.06,.79,extra)*smoothstep(-.214,.072,pos.y);
   vec3 c=texture2D(mapa,coord,.55+outer*.88+.92*farLayer).rgb;
   float sun=sin(clock+coord.x*9.+coord.y*3.)+.56*sin(2.*clock+coord.x*24.);
   // El rincón izquierdo usa la misma cubierta vegetal que el primer plano.
   // Se proyecta sobre el suelo curvo antes del sombreado y de la oclusión.
   vec2 baseUV=vec2(abs(coord.x),coord.y);
   float perfil=.429+.012*sin(baseUV.x*51.)+.006*sin(baseUV.x*127.);
   float prado=(1.-smoothstep(.188,.226,baseUV.x))*
     (1.-smoothstep(perfil,perfil+.043,baseUV.y))*smoothstep(.20,.27,baseUV.y);
   if(prado>0.){
     vec2 uvA=vec2(.092+baseUV.x*.82,.114+(baseUV.y-.29)*.76);
     vec2 uvB=vec2(.848-baseUV.x*.71,.105+(baseUV.y-.23)*.65);
     vec3 layer=texture2D(mapa,uvA,.19).rgb;
     vec3 patchB=texture2D(mapa,uvB,.13).rgb;
     float blend=smoothstep(-.35,.38,sin(pos.x*24.+pos.z*7.)+.4*cos(53.*pos.z));
     vec3 earth=mix(layer,patchB,.22+.56*blend);
     float tint=.49+.32*smoothstep(.26,.36,baseUV.y)+.2*sin(pos.x*18.-pos.z*24.);
     c=mix(c,earth*tint,prado);
   }
   float glade=.5+.5*sin(61.*pos.x+37.*pos.z+sun*.16);
   float floorSun=(1.-smoothstep(-.196,-.085,pos.y))*smoothstep(.346,.44,length(pos.xz));
   c*=.75+.036*sun+.60*floorSun*glade;
   // Bajo la hoja rayada hay sotobosque en sombra, sin una segunda silueta.
   vec2 px=vec2(coord.x,1.-coord.y)*vec2(2112.,1112.);
   float under=length((px-vec2(643.,739.))/vec2(74.,71.));
   if(under<1.25){
     vec3 bed=texture2D(mapa,coord-vec2(.095,.009),.38).rgb;
     c=mix(.36*bed,c,smoothstep(.91,1.24,under));
   }
   // Quitar las siluetas de la foto por debajo de la vegetación con relieve.
   if(px.x>1340.&&px.x<1860.&&px.y>590.&&px.y<915.){
     float d=min(length((px-vec2(1496.,711.))/vec2(74.,92.)),
                 length((px-vec2(1436.,816.))/vec2(72.,70.)));
     d=min(d,length((px-vec2(1423.,690.))/vec2(57.,25.)));
     float gap=length((px-vec2(1680.,714.))/vec2(134.,58.));
     vec2 sampleUV=vec2(.63,.099)+(px-vec2(1510.,744.))*vec2(.00054,-.00061);
     vec3 moss=texture2D(mapa,sampleUV,.47).rgb;
     c=mix(c,moss*mix(.075,.46,smoothstep(670.,857.,px.y)),
           max(1.-smoothstep(.86,1.22,d),.87*(1.-smoothstep(.55,1.29,gap))));
     vec2 root=(pos.xz-vec2(.53,.24))*vec2(7.,6.);
     c*=1.-.50*exp(-dot(root,root));
   }
   if(abs(pos.x)>.34&&abs(pos.x)<1.28&&pos.z<.53&&pos.z>-.54&&pos.y<-.09){
     float lit=penumbra(pos,2.2);
     c*=mix(vec3(.39,.46,.40),vec3(1.),lit);
   }
   // Oclusión en el musgo bajo los dos pecíolos.
   vec2 local=pos.xz-(pos.x<0.?vec2(-.839,.593):vec2(.934,.387));
   float shade=exp(-dot(local,local)*23.)*.52+exp(-dot(local,local)*610.)*.36;
   shade+=.35*exp(-dot(pos.xz-vec2(-.57,.074),pos.xz-vec2(-.57,.074))*78.);
   // Sombras de contacto bajo la mata rayada y el borde del musgo.
   vec2 plant=(pos.xz-vec2(-.463,.294))*vec2(6.8,8.7);
   c*=1.-.71*exp(-dot(plant,plant));
   float dist=(length(pos.xz)-.377)*12.;
   c*=1.-.41*exp(-dist*dist)*smoothstep(-.07,.18,pos.z)*(1.-smoothstep(-.20,-.115,pos.y));
   c*=1.-shade*(1.-smoothstep(-.22,-.08,pos.y));
   c*=1.-.36*(1.-smoothstep(.302,.37,length(pos.xz)))*(1.-smoothstep(-.21,-.12,pos.y));
   // Luz dispersada por el aire en la abertura de la copa.
   vec2 sky=(pos.xy-vec2(-.34,.49))*vec2(1.62,1.81);
   float clearing=exp(-dot(sky,sky));
   float air=farLayer*(.105+.20*clearing);
   c=mix(c,vec3(.028,.024,.011)+clearing*vec3(.034,.019,.002),air);
   gl_FragColor=vec4(c,focoVegetal());
   #include <colorspace_fragment>
 }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "Jardín · sotobosque y suelo";
  mesh.frustumCulled = false;
  scene.add(mesh);
  pasto(scene, g);
  return shadow;
}
// Pasto entre los helechos. Cada mata se apoya en un triángulo de la
// misma malla de suelo para que sus raíces se mantengan fijas al orbitar.
function pasto(scene, ground) {
  const { position: p, uv } = ground.attributes,
    ids = ground.index.array;
  const verts = [],
    colors = [],
    base = new THREE.Vector3(),
    q = new THREE.Vector3();
  let seed = 879;
  function rnd() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i],
      b = ids[i + 1],
      c = ids[i + 2];
    const x = Math.abs(uv.getX(a)),
      y = uv.getY(a);
    if (x > 0.215 || y < 0.246 || y > 0.449) continue;
    for (let k = 0; k < 9; k++) {
      let f = rnd(),
        g = rnd();
      if (f + g > 1) {
        f = 1 - f;
        g = 1 - g;
      }
      base
        .fromBufferAttribute(p, a)
        .multiplyScalar(1 - f - g)
        .addScaledVector(q.fromBufferAttribute(p, b), f)
        .addScaledVector(q.fromBufferAttribute(p, c), g);
      const fleck =
        Math.sin(25 * base.x - 13 * base.z) +
        0.64 * Math.sin(58 * base.z + base.x * 14);
      const energy = (0.24 + 0.7 * rnd()) * (0.69 + 0.32 * fleck);
      const h =
        (0.006 + 0.017 * rnd()) *
        (0.83 + 0.26 * fleck) *
        THREE.MathUtils.smoothstep(y, 0.246, 0.312) *
        (1 - THREE.MathUtils.smoothstep(y, 0.38, 0.43)) *
        (1 - THREE.MathUtils.smoothstep(x, 0.168, 0.215));
      if (h < 0.003) continue;
      for (let j = 0; j < 4; j++) {
        const t = j * 1.57 + rnd(),
          l = h * (0.52 + 0.65 * rnd()),
          dx = Math.cos(t),
          dz = Math.sin(t),
          w = l * 0.088;
        const { x, y, z } = base;
        verts.push(
          x - dz * w,
          y - 0.002,
          z + dx * w,
          x + dz * w,
          y - 0.002,
          z - dx * w,
          x + l * 0.6 * dx,
          y + l * 0.85,
          z + l * 0.6 * dz,
        );
        const bright = energy * (0.42 + rnd());
        colors.push(
          0.005,
          0.01,
          0.001,
          0.009,
          0.016,
          0.001,
          0.137 * bright,
          0.18 * bright,
          0.009 * bright,
        );
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const turf = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      vertexColors: true,
      toneMapped: false,
    }),
  );
  turf.name = "Pasto del claro izquierdo";
  scene.add(turf);
}
// Una misma interpolación para la malla visible y su proyección solar.
const amplitud = 1.18 * 1.25;
const windGLSL = `
 vec3 sway(vec4 base,vec4 tip,vec3 d1,vec3 d2,vec3 d3){
   // La influencia de los modos es nula en la inserción del pecíolo.
   float reach=smoothstep(.002,.092,length(d1));
   vec3 weights=mix(base,tip,reach).xyz;
   return (d1*weights.x+d2*weights.y+d3*weights.z)*.163835;
 }`;

// Sólo el filodendro y la fronda se interponen entre el sol y la piedra.
// El mapa cubre 72 cm y se actualiza una vez por posición de la brisa.
function sombras(scene, renderer, key, time) {
  const ray = key.position.clone().sub(key.target.position);
  const slope = new THREE.Vector2(ray.x / ray.y, ray.z / ray.y);
  const lightScene = new THREE.Scene(),
    cam = new THREE.Camera();
  const map = new THREE.WebGLRenderTarget(256, 256, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  function project(name) {
    const leaf = scene.getObjectByName(name),
      geo = leaf.geometry;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...leaf.material.uniforms, slope: { value: slope } },
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      vertexShader: `
     attribute vec3 delta1,delta2,delta3;
     uniform vec4 flow[2];uniform mat4 start;uniform vec2 slope;
     varying vec4 q;
     ${windGLSL}
     void main(){
      q=start*vec4(position,1.);
      vec3 p=(modelMatrix*vec4(position+sway(flow[0],flow[1],delta1,delta2,delta3)*${amplitud},1.)).xyz;
      gl_Position=vec4((p.xz-p.y*slope)/.36,1.-p.y,1.);
     }`,
      fragmentShader:
        name === "Helecho"
          ? "void main(){gl_FragColor=vec4(1.);}"
          : `
     varying vec4 q;uniform sampler2D leaves;
     void main(){
       if(texture2D(leaves,.5+.5*q.xy/q.w,-.32).a<.29)discard;
       gl_FragColor=vec4(1.);
     }`,
    });
    const caster = new THREE.Mesh(geo, mat);
    caster.frustumCulled = false;
    leaf.updateWorldMatrix(true, false);
    caster.matrixAutoUpdate = false;
    caster.matrix.copy(leaf.matrixWorld);
    lightScene.add(caster);
    // La luz filtrada de la copa lejana sigue el recorrido de las puntas.
    const a = geo.attributes.delta1;
    let tip = 0;
    for (let i = 1; i < a.count; i++) if (a.getX(i) > a.getX(tip)) tip = i;
    return [1, 2, 3].map((i) =>
      new THREE.Vector3().fromBufferAttribute(geo.attributes["delta" + i], tip),
    );
  }
  const uniforms = {
    broadFlow: scene.getObjectByName("Filodendro").material.uniforms.flow,
    fernFlow: scene.getObjectByName("Helecho").material.uniforms.flow,
    shade: { value: map.texture },
    slope: { value: slope },
    broad: { value: project("Filodendro") },
    fern: { value: project("Helecho") },
  };
  let last = -1;
  const clear = new THREE.Color();
  return {
    uniforms,
    update() {
      if (time.value === last) return;
      const target = renderer.getRenderTarget(),
        alpha = renderer.getClearAlpha();
      renderer.getClearColor(clear);
      renderer.setRenderTarget(map);
      renderer.setClearColor(0, 0);
      renderer.render(lightScene, cam);
      renderer.setRenderTarget(target);
      renderer.setClearColor(clear, alpha);
      last = time.value;
    },
  };
}
// Tanto el vidrio como la piedra consultan la misma luz de las hojas.
// El mapa de sombra próxima se combina con la luz difusa de la copa.
const sunOnGlass = `
 uniform vec4 broadFlow[2],fernFlow[2];uniform vec3 broad[3],fern[3];uniform vec2 slope;uniform sampler2D shade;
 ${windGLSL}
 vec2 projectTip(vec3 p){return (p.xz-p.y*slope)*${amplitud};}
 vec2 leafMotion(vec2 field){
   vec2 leaf=projectTip(sway(broadFlow[0],broadFlow[1],broad[0],broad[1],broad[2]));
   vec2 frond=projectTip(sway(fernFlow[0],fernFlow[1],fern[0],fern[1],fern[2]));
   float zone=smoothstep(-.23,.23,field.x+.085*sin(23.*field.y));
   return mix(leaf,frond,zone)*(.92+.19*sin(19.*field.x+14.*field.y));
 }
 float glassLight(vec2 offset){
   vec2 center=vec2(.175,.089);
   vec2 uv=center+offset;
   vec2 d=leafMotion(uv);
   vec2 sky=vec2(.104,.071)+offset*.45-d;
   float through=textureLod(face,.5+sky*vec2(1.,-1.)/.68,4.4).g;
   float shadeNear=textureLod(shade,.5+uv/.72,2.2).r;
   return (.57+.68*smoothstep(.086,.44,through))*(1.-.54*shadeNear);
 }
`;
function pedestal(scene, geometry, face, side, time, shade) {
  const sideView = proj(
    photo(
      20,
      2,
      new THREE.Vector3(0.12, 0.107, 1.33),
      new THREE.Vector3(0, -0.104, 0),
    ),
  );
  const m = new THREE.ShaderMaterial({
    toneMapped: false,
    side: THREE.DoubleSide,
    uniforms: {
      ...shade,
      face: { value: face },
      sidePhoto: { value: side },
      sideView: { value: sideView },
      clock: time,
    },
    vertexShader: `varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 v;uniform sampler2D face,sidePhoto;uniform mat4 sideView;uniform float clock;
 uniform sampler2D bank;
 ${sunOnGlass}
 // Cavidades de calcita irregulares, medidas en coordenadas de la piedra.
 float pit52(vec2 uv,vec2 incidence){
   vec2 id=floor(uv);
   vec3 seed=fract(vec3(id.xyx)*vec3(.1031,.1030,.0973));
   seed+=dot(seed,seed.yzx+33.33);
   vec3 f=fract((seed.xxy+seed.yzz)*seed.zyx);
   vec2 p=fract(uv)-.5-(f.xy-.5)*.42;
   float span=length(fwidth(uv));
   p.y*=1.03+.72*f.y;
   p.x+=p.y*(f.x-.5);
   float d=length(p),size=.07+.157*f.z;
   float aa=.028+.35*span;
   float dip=1.-smoothstep(size-aa,size+aa,d);
   float edge=1.-smoothstep(.015,.067+aa,abs(d-size));
   float facing=dot(p,incidence)/max(.001,d);
   return smoothstep(.31,.88,f.z)*(1.-smoothstep(.40,1.1,span))*
     (-.59*dip+.49*edge*facing);
 }
 // Separo la luz de baja frecuencia del grano del travertino. Las UV
 // de los poros, los pies del grabador y la cáustica quedan fijas.
 vec3 dapples(sampler2D surface,vec2 uv,vec2 delta,float lod){
   vec3 rest=textureLod(surface,uv,lod).rgb;
   vec3 moved=textureLod(surface,uv-delta,lod).rgb;
   // El sol tiñe cada canal de forma distinta. Mantener el grano en
   // cada uno evita que persista un contorno gris al correrse la luz.
   vec3 floorLight=vec3(.021,.014,.007);
   return clamp((floorLight+moved)/(floorLight+rest),vec3(.27,.22,.14),vec3(3.4,4.25,6.));
 }
 void main(){
   float r=length(v.xz);
   vec2 t=.5+vec2(v.x,-v.z)/.68;
   vec3 top=texture2D(face,t).rgb;
   float a=atan(v.x,v.z)-.09;
   a=.09+sign(a)*mix(abs(a),1.11-.55*(abs(a)-1.11),smoothstep(.91,1.17,abs(a)));
   vec3 p=vec3(r*sin(a),v.y,r*cos(a));
   vec4 uv=sideView*vec4(p,1.);
   vec4 back=texture2D(sidePhoto,uv.xy/uv.w*.5+.5);
   // La toma lateral ya incluye oclusión. Recuperar el poro en las
   // zonas cerradas de sombra con otra muestra del propio travertino.
   vec2 st=uv.xy/uv.w*.5+.5;
   vec3 wall=mix(vec3(.124,.068,.026),back.rgb,smoothstep(.1,.87,back.a));
   vec2 sampleUV=vec2(.51+.81*(st.x-.5),.425+.31*st.y+.008*sin(18.*a));
   vec3 grain=texture2D(sidePhoto,sampleUV).rgb;
   float repairAmount=(1.-smoothstep(-.16,-.075,v.y))*(1.-smoothstep(.004,.098,wall.g));
   float left=1.-smoothstep(-.20,.18,v.x);
   vec3 bounce=vec3(.021,.013,.003)+grain*vec3(.38,.45,.31);
   wall+=repairAmount*bounce*(.67+.33*left);
   wall=wall*vec3(1.02,1.10,1.04)+vec3(.011,.008,.0018);
   wall*=.78+.22*smoothstep(-.21,-.146,v.y);
   float clear=exp(-pow(abs(7.*(v.x+.12-.27*v.y)),2.));
   wall*=.97+.23*clear;
   vec2 field=v.xz-slope*v.y;
   vec2 drift=leafMotion(field);
   float lid=smoothstep(-.014,-.002,v.y);
   if(lid>0.){
     float foot=length((v.xz-vec2(.006,0.))/vec2(.118,.052));
     float amber=length(v.xz-vec2(.194,.092));
     float mask=smoothstep(1.,1.35,foot)*smoothstep(.078,.107,amber)
               *(1.-smoothstep(.293,.325,r));
     // La muestra desplazada tampoco debe copiar la huella del vidrio.
     // De otro modo aparece una segunda cáustica en la cresta de la ráfaga.
     mask*=smoothstep(.057,.084,length(v.xz-drift-vec2(.218,.091)));
     // Sombra propia del aparato en la mitad posterior.
     mask*=1.-smoothstep(.022,.086,-v.z)*smoothstep(-.07,.025,v.x);
     vec3 light=dapples(face,t,drift*vec2(1.,-1.)/.68,3.14);
     top*=mix(vec3(1.),light,mask);
     // La envolvente queda anclada al pie del vaso. La abertura entre
     // las hojas cambia qué arcos de la cáustica quedan encendidos.
     vec2 glass=v.xz-vec2(.175,.089);
     float gap=length(glass);
     if(gap<.128){
       vec2 caustic=(glass-vec2(.049,.007))/vec2(.047,.034);
       float ring=length(caustic);
       ring+=.03*caustic.y*caustic.x+.036*sin(4.2*caustic.x+caustic.y);
       float lightIn=glassLight(vec2(-.015,.011)+.037*caustic);
       float arc=exp(-pow(abs(ring-.89)*9.,2.));
       float flame=exp(-pow(abs(ring-.84)*29.,2.));
       float spill=smoothstep(.194,.233,v.x)*smoothstep(.054,.062,gap);
       float pool=exp(-ring*ring*1.45);
       float zone=1.-smoothstep(.85,1.24,ring);
       top*=1.+zone*(lightIn-.92)*.67;
       float speckle=.73+.42*smoothstep(.08,.6,top.r);
       top+=vec3(1.,.52,.035)*(arc*.53+.31*pool)*spill*lightIn*speckle;
       top+=vec3(1.,.73,.225)*flame*spill*lightIn*lightIn*.64;
       top*=1.-.45*exp(-pow(abs(gap-.055)*202.,2.))-.14*exp(-pow(abs(gap-.056)*77.,2.));
     }
   }
   if(lid<1.){
     float edge=(1.-smoothstep(.6,1.08,abs(a)))*smoothstep(-.192,-.117,v.y)
               *(1.-smoothstep(-.04,-.009,v.y))*smoothstep(.09,.29,back.a);
     vec4 shifted=sideView*vec4(p-vec3(drift.x,0.,drift.y),1.);
     vec3 light=dapples(sidePhoto,st,st-(shifted.xy/shifted.w*.5+.5),3.32);
     wall*=mix(vec3(1.),light,.95*edge);
   }
   vec3 c=mix(wall,top*vec3(1.10,1.13,1.045),lid);
   vec2 uvSide=vec2(.325*atan(v.x,v.z),v.y);
   vec2 pores=mix(uvSide,vec2(v.x,v.z),step(.5,lid));
   vec2 angle=mix(vec2(.59,-.75),vec2(.72,-.61),lid);
   float coarse=pit52(pores*vec2(91.,105.),angle);
   float fine=pit52((pores+vec2(.29,.156))*206.,angle);
   float rounded=1.-smoothstep(.001,.011,abs(v.y+.007));
   c*=1.+(.47+.44*rounded)*coarse+.34*fine;
   if(v.y<-.047){
     float crest=texture2D(bank,vec2(.5+atan(v.x,v.z)/3.56,.5)).r*.17-.20;
     float contact=1.-smoothstep(-.006,.022,v.y-crest);
     c=mix(c,c*vec3(.49,.58,.41)+vec3(.004,.006,.0003),contact);
   }
   vec2 uvSun=.5+field/.72;
   float foliage=textureLod(shade,uvSun,1.6).r;
   float reach=1.-smoothstep(.33,.358,max(abs(field.x),abs(field.y)));
   c*=1.-vec3(.36,.31,.25)*foliage*reach;
   vec2 halo=(field-drift-vec2(-.119,.056))*vec2(6.4,8.6);
   c*=1.+vec3(.18,.135,.064)*exp(-dot(halo,halo))*(1.-foliage*reach);
   gl_FragColor=vec4(c,1.);
   #include <colorspace_fragment>
 }`,
  });
  let mesh = new THREE.Mesh(geometry, m);
  mesh.name = "Travertine pedestal";
  scene.add(mesh);
}
// La lámina se inclina sobre el pecíolo. La proyección de la textura
// conserva sus coordenadas originales mientras cambia la posición 3D.
function colocar(mesh) {
  const name = mesh.name;
  const left = name.endsWith("izquierdo"),
    right = name.endsWith("derecho");
  if (left || right) {
    const base = left
      ? new THREE.Vector3(-0.7338, -0.0273, 0.5631)
      : new THREE.Vector3(0.8457, -0.011, 0.3526);
    const offset = left
      ? new THREE.Vector3(-0.018, -0.052, 0.021)
      : new THREE.Vector3(-0.012, -0.047, -0.024);
    if (name.startsWith("Borde")) {
      mesh.scale.setScalar(left ? 0.95 : 0.81);
      mesh.rotation.set(
        left ? -0.38 : 0.12,
        left ? 0.2 : -0.31,
        left ? 0.21 : -0.08,
        "YXZ",
      );
      mesh.position
        .copy(base)
        .add(offset)
        .sub(
          base.clone().multiply(mesh.scale).applyQuaternion(mesh.quaternion),
        );
    } else {
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = THREE.MathUtils.smoothstep(
          pos.getY(i),
          -0.234,
          base.y - 0.012,
        );
        pos.setXYZ(
          i,
          pos.getX(i) + offset.x * t,
          pos.getY(i) + offset.y * t,
          pos.getZ(i) + offset.z * t,
        );
      }
    }
  }
  if (name === "Pecíolo filodendro") {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = 1 - THREE.MathUtils.smoothstep(pos.getY(i), -0.199, 0.023);
      pos.setXYZ(
        i,
        pos.getX(i) - 0.216 * t - 0.048 * Math.sin(Math.PI * t),
        pos.getY(i) - 0.036 * t,
        pos.getZ(i) - 0.13 * t,
      );
    }
  }
}

function hojas(scene, get, map, time, vecina, lateral, air) {
  // Factor común sobre los desplazamientos locales. El reloj y la luz siguen su ciclo original.

  const sun = proj(photo(27, 2));
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: { leaves: { value: map }, start: { value: sun }, clock: time },
    vertexShader: `
 attribute vec3 delta1,delta2,delta3;
 varying vec4 q;varying float light,coverage,pool;varying vec3 worldBlade;
 uniform mat4 start;uniform float clock;uniform vec4 flow[2];
 ${windGLSL}
 void main(){
  q=start*vec4(position,1.);
  vec3 desplazamiento=sway(flow[0],flow[1],delta1,delta2,delta3);
  float exposure=flow[1].x-.26;
  light=1.+.074*exposure+.022*flow[1].w*sin(position.x*17.+position.y*8.);
  // Contraluz filtrada, concentrada en la hoja alta de la derecha.
  vec2 spot=(position.xy+desplazamiento.xy*${amplitud}-vec2(.514,.417))*vec2(7.3,8.6);
  pool=exp(-dot(spot,spot))*(.93+.11*exposure);
  float nearBlade=smoothstep(-.175,-.02,position.z);
  pool*=mix(.35,1.72,nearBlade);
  vec2 sunPatch=(position.xy-vec2(-.645,.274))*vec2(7.,7.);
  light*=.93+.65*exp(-dot(sunPatch,sunPatch));
  coverage=1.;
  #ifdef EDGE
    float reach=smoothstep(-.207,.18,position.y);
    float breakLight=.84+.16*sin(clock+position.x*21.+position.y*10.);
    light*=mix(.11,.74,reach)*breakLight;
    coverage=smoothstep(-.228,-.175,position.y);
    vec3 base=position.x<0.?vec3(-.7338,-.0273,.5631):vec3(.8457,-.011,.3526);
    float flex=smoothstep(.012,.39,length(position-base))*smoothstep(-.13,.045,position.y);
    float wind=1.47*exposure+.29*flow[1].w*sin(position.x*9.+position.y*11.);
    desplazamiento+=vec3(.009,.002,.006)*wind*flex;
  #endif
  vec3 p=position+desplazamiento*${amplitud};
  #ifdef REAR_STEM
    // El pecíolo vuelve detrás del helecho al llegar al suelo.
    float base=1.-smoothstep(-.217,.115,position.y);
    p.x+=.044*base*base;
    light*=1.-.79*base;
    coverage=smoothstep(-.202,-.093,position.y);
  #endif
  worldBlade=(modelMatrix*vec4(p,1.)).xyz;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 }`,
    fragmentShader: `${focoGLSL}\nvarying vec4 q;varying float light,coverage,pool;varying vec3 worldBlade;uniform sampler2D leaves;
 void main(){
   #ifdef EDGE
    vec4 s=texture2D(leaves,.5+.5*q.xy/q.w,.62);
    if(s.a<.09)discard;
    gl_FragColor=vec4(light*s.rgb,smoothstep(.10,.84,s.a)*coverage);
   #else
   vec4 s=texture2D(leaves,.5+.5*q.xy/q.w,-.32);
   if(s.a<.29)discard;
   // Las diferencias locales del atlas conservan la red de nervaduras
   // bajo el contraluz. El relieve sigue la malla ya deformada.
   vec3 transmitted=vec3(.59,1.34,.032)*pool;
   #ifdef BLADE
    vec3 N=normalize(cross(dFdx(worldBlade),dFdy(worldBlade)));
    vec3 V=normalize(cameraPosition-worldBlade);
    vec3 L=normalize(vec3(-.77,.61,-.29));
    float incline=abs(dot(L,N));
    vec2 uvBlade=.5+.5*q.xy/q.w;
    vec4 tissue=textureLod(leaves,uvBlade,3.24);
    float filaments=clamp((s.g-tissue.g)/(.035+tissue.g),-.51,.63);
    float conduction=clamp(.81+filaments*.63,.44,1.19);
    float back=.31+.69*max(0.,-dot(L,N));
    vec2 windowSpot=(worldBlade.xy-vec2(-.46,.40))*vec2(6.,8.);
    float left=exp(-dot(windowSpot,windowSpot));
    float key=min(1.3,pool*.88+.85*left);
    float edge=pow(1.-clamp(dot(V,N),0.,1.),3.);
    float openSky=key*(.83+.19*incline+.13*edge);
    transmitted+=vec3(.56,.83,.036)*openSky*conduction*(.59+.56*back);
    s.rgb*=1.+.29*key*filaments;
    s.rgb+=vec3(.036,.046,.0016)*openSky*conduction*smoothstep(.024,.19,s.g);
   #endif
   #ifdef REAR_STEM
    gl_FragColor=vec4((light+transmitted)*s.rgb,coverage);
   #else
    gl_FragColor=vec4((light+transmitted)*s.rgb,focoVegetal());
   #endif
   #endif
   #include <colorspace_fragment>
 }`,
  });
  // Dos proyecciones independientes evitan que la hoja delantera quede
  // impresa sobre la trasera cuando cambia el ángulo de la cámara.
  const rear = m.clone();
  rear.uniforms = { ...m.uniforms, leaves: { value: vecina } };
  const stem = rear.clone();
  stem.uniforms = rear.uniforms;
  stem.defines = { REAR_STEM: 1 };
  stem.transparent = true;
  stem.depthWrite = false;
  stem.side = THREE.FrontSide;
  const edges = m.clone();
  edges.uniforms = {
    clock: time,
    leaves: { value: lateral },
    start: { value: proj(photo(36, 2112 / 1112)) },
  };
  edges.defines = { EDGE: 1 };
  edges.transparent = true;
  edges.forceSinglePass = true;
  // Los tallos son superficies opacas independientes. La luz lateral
  // sigue las normales y la base pierde contraste al entrar en el musgo.
  const petiole = new THREE.ShaderMaterial({
    toneMapped: false,
    transparent: true,
    vertexShader: `varying float h,d,v;
 void main(){
   h=position.y;
   vec3 n=normalize(normal);
   d=dot(n,normalize(vec3(-.7,.52,.42)))*.5+.5;
   v=dot(n,normalize(cameraPosition-position));
   gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`,
    fragmentShader: `varying float h,d,v;
 void main(){
   float k=smoothstep(-.192,-.026,h);
   vec3 col=mix(vec3(.006,.009,.001),vec3(.095,.116,.012),d*d);
   col*=.20+.67*k;
   col+=vec3(.031,.026,.006)*pow(d,9.)*k;
   gl_FragColor=vec4(col,smoothstep(-.197,-.109,h)*smoothstep(.01,.26,v));
   #include <colorspace_fragment>
 }`,
  });
  const byName = {
    "Pecíolo izquierdo": petiole,
    "Pecíolo derecho": petiole,
    "Pecíolo filodendro": petiole,
    "Monstera trasera": rear,
    "Pecíolo trasero": stem,
  };
  for (const name of [
    "Monstera",
    "Filodendro",
    "Pecíolo monstera",
    "Pecíolo filodendro",
    "Helecho",
    "Monstera trasera",
    "Pecíolo trasero",
    "Borde izquierdo",
    "Pecíolo izquierdo",
    "Borde derecho",
    "Pecíolo derecho",
  ]) {
    const geo = get(true);
    if (name === "Helecho") {
      scene.add(fronda(geo, air.Helecho, windGLSL, amplitud));
      continue;
    }
    const template = byName[name] || (name.startsWith("Borde ") ? edges : m);
    let material = template;
    if (template !== petiole) {
      // Los tallos con pesos de Blender nulos conservan la fase de su planta.
      const flow =
        air[name] ||
        (name === "Pecíolo trasero" ? air["Monstera trasera"] : air.Monstera);
      material = template.clone();
      material.uniforms = { ...template.uniforms, flow };
      if (["Monstera", "Monstera trasera", "Filodendro"].includes(name))
        material.defines = { BLADE: 1 };
    }

    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    colocar(mesh);
    if (material === petiole) geo.computeVertexNormals();
    scene.add(mesh);
  }
}
// Eje común para el cono de luz directa y la dispersión en el aire.
// Ambos se definen en metros en la escena, sin coordenadas de pantalla.
// Polvo en suspensión dentro del haz. La distribución se fija una vez,
// con órbitas cerradas para que la brisa pueda pausar y volver al origen.
function particulas(root, hit, axis, time, sun) {
  const side = new THREE.Vector3(axis.y, -axis.x, 0).normalize();
  const depth = new THREE.Vector3().crossVectors(side, axis);
  const points = [],
    seeds = [],
    p = new THREE.Vector3();
  let state = 12541;
  const rand = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 126; i++) {
    const t = 0.049 + rand() * 1.02,
      theta = rand() * 2 * Math.PI;
    const radius = (0.119 - 0.042 * t) * Math.sqrt(rand());
    p.copy(hit)
      .addScaledVector(axis, t)
      .addScaledVector(side, radius * Math.cos(theta))
      .addScaledVector(depth, radius * Math.sin(theta));
    points.push(p.x, p.y, p.z);
    seeds.push(rand() * 6.283185, rand(), rand());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 3));
  const height = { value: 1 },
    size = new THREE.Vector2();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      axis: { value: axis },
      hit: { value: hit },
      clock: time,
      height,
      ...sun.uniforms,
    },
    vertexShader: `
     ${filterGLSL}
     attribute vec3 seed;
     uniform vec3 axis,hit;uniform float height,clock;
     varying float energy;
     void main(){
       float t=clock*(4.+floor(7.*seed.y))/7.+seed.x;
       vec3 p=position+vec3(.013*sin(t),.008*cos(t)+.003*sin(2.*t),.008*sin(t+seed.z*5.));
       p.xy+=wind54()*(.26+.54*seed.z);
       vec3 offset=p-hit;
       float s=dot(axis,offset);
       vec3 beam=beam54(p);
       float aperture=opening54(beam.xy,2.45);
       float lit=exp(-dot(beam.xy,beam.xy)*224.)*smoothstep(.02,.14,s)
        *smoothstep(.16,.96,aperture)*(1.-smoothstep(.79,1.09,s));
       vec4 eye=modelViewMatrix*vec4(p,1.);
       gl_Position=projectionMatrix*eye;
       float px=height*projectionMatrix[1][1]*.5/max(.1,-eye.z);
       gl_PointSize=clamp(px*(.0016+.0032*seed.y),1.4,6.);
       energy=lit*(.21+.69*seed.z)*(.67+.33*sin(t*2.+seed.y));
     }`,
    fragmentShader: `
     varying float energy;
     void main(){
       vec2 uv=2.*gl_PointCoord-1.;
       float r=dot(uv,uv);
       float fall=max(0.,exp(-4.8*r)-.0083);
       gl_FragColor=vec4(vec3(1.,.83,.52)*energy*fall,1.);
     }`,
  });
  const dust = new THREE.Points(geo, mat);
  dust.name = "Polvo a contraluz";
  dust.onBeforeRender = (renderer) => {
    height.value = renderer.getDrawingBufferSize(size).y;
  };
  dust.renderOrder = 7;
  root.add(dust);
}

function claro(root, time, sun) {
  const { hit, axis } = sun;
  const length = 1.48;
  const spot = new THREE.SpotLight(0xffe0aa, 25.2, 2.35, 0.092, 0.77, 2);
  spot.target.position.copy(hit);
  spot.position.copy(hit).addScaledVector(axis, length);
  spot.castShadow = true;
  spot.shadow.mapSize.set(512, 512);
  spot.shadow.camera.near = 1.12;
  spot.shadow.camera.far = 2.35;
  spot.shadow.normalBias = 0.00036;
  spot.shadow.bias = -0.00021;
  root.add(spot, spot.target);

  // Integración analítica transversal de haces gaussianos. La prueba
  // de profundidad deja que las hojas delanteras oculten la columna.
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      axis: { value: axis },
      hit: { value: hit },
      clock: time,
      ...sun.uniforms,
    },
    vertexShader: `
   varying vec3 point;
   void main(){
     vec4 p=modelMatrix*vec4(position,1.);
     point=p.xyz;
     gl_Position=projectionMatrix*viewMatrix*p;
   }`,
    fragmentShader: `
   uniform vec3 axis,hit;uniform float clock;
   varying vec3 point;
   ${filterGLSL}
   float gauss(float x){return exp(-x*x);}
   void main(){
     vec3 ray=normalize(point-cameraPosition);
     vec3 across=normalize(cross(axis,ray));
     vec3 along=cross(ray,across);
     float s=dot(point-hit,along)/max(.1,dot(axis,along));
     float x=dot(point-hit,across);
     float u=clamp(s/1.48,0.,1.);
     float breath=.8*gust54.x+.52*gust54.y+.18*gust54.z;
     // Aberturas desfasadas en profundidad. La separación aparente se
     // modifica al orbitar aunque los rayos sigan apuntando al mismo sitio.
     vec3 side=normalize(vec3(axis.y,-axis.x,0.));
     vec3 depth=cross(side,axis);
     vec2 view=vec2(dot(side,across),dot(depth,across));
     float width=mix(1.,.68,u);
     float shift=.009*breath*(1.-u);
     float d=(x-shift)/width;
     // El aire se ilumina de forma desigual entre las hojas.
     float canopy=.5+.5*sin(s*10.7+2.1+sin(d*28.+s*4.2)+.28*breath);
     float scatter=.5+.5*sin(s*21.5-d*36.+sin(s*8.)+.16*cos(clock));
     float shaft=(.72+.12*scatter)*gauss(d/.033);
     shaft+=(.12+.24*canopy)*gauss((d-dot(view,vec2(.059,.047)))/.015);
     shaft+=(.12+.16*scatter)*gauss((d-dot(view,vec2(-.063,.032)))/.021);
     shaft+=.16*gauss((d-dot(view,vec2(.024,-.022)))/.0065);
     shaft+=.11*canopy*gauss((d-dot(view,vec2(-.095,-.038)))/.012);
     float fog=.43*gauss(d/.091)+.17*gauss(x/.131);
     float fade=smoothstep(-.048,.068,s)*(1.-smoothstep(1.14,1.46,s));
     // Tres muestras en profundidad sobre el rayo de cámara. El follaje
     // modula sólo la componente directa de la dispersión.
     vec2 plane=vec2(dot(ray,side),dot(ray,depth));
     vec2 center=view*x/width;
     float lod=3.24-1.09*u;
     float light=.50*opening54(center,lod)
       +.25*opening54(center-.033*plane,lod)+.25*opening54(center+.033*plane,lod);
     shaft*=.39+1.27*light;
     fog*=.74+.26*light;
     float glow=(.263+.179*u)*(.98+.062*breath)*fade;
     glow*=.74+.26*canopy+.09*scatter;
     glow*=1.-smoothstep(.133,.171,abs(x));
     gl_FragColor=vec4(vec3(1.,.78,.39)*glow*(shaft+fog),1.);
   }`,
  });
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.174, 0.174, length + 0.31, 32),
    mat,
  );
  beam.name = "Luz filtrada sobre el grabador";
  beam.position.copy(hit).addScaledVector(axis, length * 0.5);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  beam.renderOrder = 6;
  root.add(beam);
  particulas(root, hit, axis, time, sun);
  return (t) => {
    const flow = sun.update();
    const breath = 0.8 * flow.x + 0.52 * flow.y + 0.18 * flow.z;
    spot.intensity = 25.2 * (0.96 + 0.06 * breath);
    spot.target.position.y = hit.y + 0.005 * breath;
  };
}

export function buildGarden(still, loop, reduce, assets, renderer, images) {
  const root = new THREE.Group();
  root.name = "Jardín de sombra";
  const texture = (src) => {
    let tex = new THREE.TextureLoader(images).load(src);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  const time = { value: 0 },
    get = reader(assets.mallas);
  const rock = texture(assets.middle);
  const ground = new THREE.Group();
  ground.position.y = lift;
  root.add(ground);
  const { env, source } = panorama(assets.hdr, renderer);
  const cuticula = texture(assets.plants);
  const forest = texture(assets.forest);
  const breeze = crearBrisa();
  const undergrowth = fondo(
    ground,
    forest,
    time,
    cuticula,
    renderer,
    source,
    breeze.plants,
  );
  const bank = musgo(ground, lift);
  const rockMesh = get(false);
  // Conservar el radio de los dos biseles sin aplastar los poros.
  const pos = rockMesh.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Picaduras del bisel, sin variar la superficie de apoyo ni la altura.
    const x = pos.getX(i),
      z = pos.getZ(i),
      a = Math.atan2(x, z);
    const edge = THREE.MathUtils.smoothstep(Math.hypot(x, z), 0.314, 0.323);
    const wear =
      edge *
      THREE.MathUtils.smoothstep(y, -0.018, -0.007) *
      (0.0004 +
        0.0017 *
          Math.pow(Math.max(0, Math.sin(17 * a + 0.74 * Math.cos(9 * a))), 6) +
        0.00032 * Math.sin(47 * a));
    pos.setXYZ(
      i,
      x - wear * Math.sin(a),
      y + lift * THREE.MathUtils.clamp((-y - 0.016) / 0.19, 0, 1) - 0.67 * wear,
      z - wear * Math.cos(a),
    );
  }
  hojas(
    ground,
    get,
    cuticula,
    time,
    texture(assets.vecina),
    texture(assets.lateral),
    breeze.plants,
  );
  feet(root);

  let running = !reduce,
    active = false,
    last = 0;
  const key = new THREE.DirectionalLight(0xffe4bf, 1.84);
  key.position.set(-0.58, 0.72, 0.52);
  key.target.position.set(0, 0.09, 0);
  root.add(key.target);
  const sunDir = key.position.clone().sub(key.target.position).normalize();
  const foliage = sombras(root, renderer, key, time);
  const face = texture(assets.stone);
  amber(
    root,
    assets,
    texture(assets.travertine),
    time,
    sunDir,
    { ...foliage.uniforms, face: { value: face } },
    sunOnGlass,
  );
  pedestal(root, rockMesh, face, texture(assets.side), time, {
    ...foliage.uniforms,
    bank: { value: bank },
  });
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, {
    left: -0.17,
    right: 0.17,
    top: 0.16,
    bottom: -0.16,
    near: 0.35,
    far: 1.7,
  });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.00054;
  key.shadow.bias = -0.00019;
  const rim = new THREE.DirectionalLight(0xffc974, 2.8);
  rim.position.set(-0.6, 0.87, -0.4);
  const fill = new THREE.HemisphereLight(0xffedc5, 0xe4ad70, 0.29);
  root.add(key, fill, rim);
  const sun = luzFiltrada(cuticula, breeze.plants);
  const sunlight = claro(root, time, sun);
  return {
    root,
    rock,
    env,
    source,
    forest,
    sun,
    time,
    exposure: 1,
    envIntensity: 1.11,
    look: {
      curve: 0,
      split: 0,
      lift: 0,
      warm: 0,
      halo: 0,
      mist: 0,
      grain: 0,
      vig: 0,
    },
    bokeh: null,
    cam: {
      dir: new THREE.Vector3(0.2861, 0.462, 2.33),
      shift: new THREE.Vector3(0, 0.032, 0),
      fov: 24.15,
      dist: 2.398,
    },
    activate(on) {
      root.visible = active = on;
    },
    breeze(on) {
      running = on;
    },
    update(camera) {
      const now = performance.now();
      if (active && running && last)
        time.value =
          (time.value + (Math.min(300, now - last) * Math.PI) / 6000) % ciclo;
      last = now;
      if (active) {
        breeze.update(time.value);
        foliage.update();
        undergrowth.update();
      }
      const t = time.value;
      sunlight(t);
      key.intensity = 1.82 + 0.12 * Math.sin(t) + 0.05 * Math.sin(3 * t + 0.1);
      rim.intensity = 2.24 + 0.17 * Math.cos(2 * t);
    },
  };
}
