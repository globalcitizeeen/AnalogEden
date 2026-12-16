import { filterGLSL } from "./backlight.js";
import * as THREE from "three";

// Cámaras de la toma auxiliar del jardín y de los dos mapas de iluminación.
// Todas las medidas se expresan en metros tras convertir el modelo GLTF.
export function view23(x, y, r, fov, aspect, h, z) {
  const c = new THREE.PerspectiveCamera(fov, aspect, 0.003, 10),
    a = new THREE.Vector3(0, h, z);
  c.position.copy(a).add(new THREE.Vector3(x, y, 1).setLength(r));
  c.lookAt(a);
  c.updateMatrixWorld(true);
  return c.projectionMatrix.clone().multiply(c.matrixWorldInverse);
}
export function lightingMaps(assets, middle, images, source, sun) {
  const load = (url) => {
    const t = new THREE.TextureLoader(images).load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const u = {
    ...sun.uniforms,
    canopy51: { value: source },
    floorLight: { value: middle },
    lightView: { value: view23(0.075, 0.202, 1.17, 34, 16 / 9, 0.085, 0.013) },
    lowA: { value: load(assets.lowA) },
    highA: { value: load(assets.highA) },
    frontVP: { value: view23(0.035, 0.17, 0.865, 16.9, 1, 0.095, 0) },
    overVP: { value: view23(0.237, 0.392, 0.865, 16.9, 1, 0.095, 0) },
    inGarden: { value: 1 },
  };
  // Proyección sólo sobre el material de la carcasa y las seis teclas.
  // El acrílico, la cinta, las inscripciones, los mandos y la manija se iluminan aparte.
  function attach(m, key = false) {
    const previous = m.onBeforeCompile;
    m.customProgramCacheKey = () => (key ? "teclas23" : "cuerpo23");
    m.onBeforeCompile = (shader, r) => {
      previous.call(m, shader, r);
      Object.assign(shader.uniforms, u);
      shader.vertexShader =
        "varying vec3 filmLocal; uniform mat4 frontVP, overVP; varying vec4 sunA, sunB;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
        filmLocal=position*.001;
        vec4 rest=vec4(filmLocal+vec3(0.,.001,.043),1.);
        sunA=frontVP*rest;
        sunB=overVP*rest;
      `,
        );
      shader.fragmentShader =
        `
      varying vec3 filmLocal;
      varying vec4 sunA,sunB;
      uniform sampler2D lowA,highA,floorLight,canopy51;uniform mat4 lightView;
      uniform float inGarden;
      ${filterGLSL}
      float filmDither(vec2 p){
       return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))))-.5;
      }
     ` +
        shader.fragmentShader.replace(
          "#include <colorspace_fragment>",
          `
      if(inGarden>.5){
       vec4 fromA=texture2D(lowA,.5+.5*sunA.xy/sunA.w);
       vec4 fromB=texture2D(highA,.5+.5*sunB.xy/sunB.w);
       vec3 viewer=normalize(cameraPosition-vec3(0.,.095,0.));
       float facing=smoothstep(.01,.27,dot(viewer-vec3(.035,.167,.985),vec3(.72,.693,0.)));
       vec2 weights=vec2(1.-facing,facing)*smoothstep(vec2(.4),vec2(.985),vec2(fromA.a,fromB.a));
       float total=weights.x+weights.y;
       vec3 cycles=(fromA.rgb*weights.x+fromB.rgb*weights.y)/max(total,.0001);
       float liveGrain=filmDither(gl_FragCoord.xy);
       float useLight=min(1.,total);
       ${
         key
           ? `
        useLight*=1.-smoothstep(.005,.034,cycles.r-cycles.g*1.3);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,cycles,.86*useLight);
       `
           : `
        // En los otros colores se conserva la componente especular casi neutra.
        float redLight=max(0.,cycles.r-.94*cycles.g);
        useLight*=smoothstep(.003,.043,redLight);
        vec3 spec=vec3(.94*cycles.g,cycles.g,cycles.b);
        vec3 tinted=spec+redLight*coatTint/max(.001,max(coatTint.r,max(coatTint.g,coatTint.b)))*.99;
        tinted=mix(tinted,cycles,smoothstep(.65,.86,coatTint.r/(.001+coatTint.r+coatTint.g+coatTint.b)));
        vec3 surface54=cameraPosition-inverseTransformDirection(normalize(vViewPosition),viewMatrix)*length(vViewPosition);
        vec3 section=beam54(surface54);
        float light54=opening54(section.xy,3.28);
        float strike=exp(-dot(section.xy,section.xy)*215.)*smoothstep(-.080,.028,section.z);
        float wind=.018*gust54.x+.012*gust54.y;
        float leftCorner=smoothstep(.1,.185,filmLocal.y)*(1.-smoothstep(-.105,.032,filmLocal.x));
        float speck=cloud22(filmLocal.xy*vec2(33.,71.)+vec2(0.,wind));
        float leafLight=smoothstep(.5,.86,speck)*leftCorner;
        tinted*=1.+wind-.13*leafLight;
        gl_FragColor.rgb=mix(gl_FragColor.rgb,tinted,.725*useLight);
        gl_FragColor.rgb+=vec3(1.,.88,.61)*glimmer*(.23+gloss*.64);gl_FragColor.rgb*=1.+.035*grain22+.046*(gloss-.5);
        // Reflejo del entorno en la laca. La rugosidad se fija al plástico,
        // mientras el reflejo recorre los hombros al cambiar el punto de vista.
        vec3 R51=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        vec2 uv51=equirectUv(vec3(R51.x,R51.y,-R51.z));
        uv51+=wind54()*vec2(.63,.35)*smoothstep(-.26,.35,R51.y);
        vec3 env51=textureLod(canopy51,uv51,2.75+1.33*gloss).rgb;
        float grazing51=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
        float fres51=(.026+.115*pow(grazing51,3.))*smoothstep(-.83,.36,R51.y);
        fres51*=mix(.31,1.,smoothstep(.008,.07,filmLocal.y));
        vec2 mould=filmLocal.xy+filmLocal.z*vec2(.83,-.67);
        float visible=1.-smoothstep(.65,1.7,530.*length(fwidth(mould)));
        float fine=(cloud22(mould*530.)-.5)*visible;
        gl_FragColor.rgb*=1.+.095*fine;
        gl_FragColor.rgb+=env51/(1.+env51*.85)*fres51*(.81+.33*gloss+.29*fine);
        // Prolongar el patrón de luz moteada de la piedra por el frente del plástico.
        vec2 trail=vec2(filmLocal.x+.24*filmLocal.y,.065+.65*filmLocal.y+.84*filmLocal.z);
        trail-=.69*wind54();
        vec4 foot=lightView*vec4(trail.x,0.,trail.y,1.);
        vec2 aperture=foot.xy/foot.w*.5+.5;
        vec3 transmitted=textureLod(floorLight,aperture,2.5).rgb;
        float ray=smoothstep(.32,.70,transmitted.g);
        float screenEdge=1.-smoothstep(.066,.097,abs(filmLocal.x));
        float lit=ray*(.44+.56*screenEdge);
        float down=smoothstep(.007,.059,filmLocal.y);
        // Más rebote del travertino y un reflejo cálido, sin lavar el negro de la tapa.
        gl_FragColor.rgb*=mix(.78,1.41+.35*lit,down);
        gl_FragColor.rgb+=vec3(.052,.030,.012)*leftCorner*down;
        gl_FragColor.rgb+=vec3(.037,.023,.011)*lit*down+vec3(.014,.011,.006)*leafLight;
        // El mismo claro alcanza la laca y se refleja en el borde redondeado.
        float blade=opening54(.21*R51.xy+vec2(.04,-.058),3.3+gloss);
        float softSky=(.003+.028*grazing51)*smoothstep(-.16,.38,R51.y);
        gl_FragColor.rgb*=1.+strike*(.41*light54-.18);
        gl_FragColor.rgb+=vec3(1.,.84,.52)*(strike*light54*(.037+.024*gloss)+softSky*blade);
        gl_FragColor.rgb+=vec3(.006,.0037,.0018)*exp(-abs(filmLocal.y-.023)*73.);
       `
       }
       gl_FragColor.rgb=max(vec3(.00015),gl_FragColor.rgb*(1.+liveGrain*.044)+liveGrain*.0012);
      }
      #include <colorspace_fragment>
     `,
        );
    };
  }
  return {
    attach,
    active: (on) => {
      u.inGarden.value = on ? 1 : 0;
    },
  };
}
export function smokedWindow(m, garden) {
  m.customProgramCacheKey = () => "acrilico23";
  m.onBeforeCompile = (shader) => {
    shader.uniforms.jungle = { value: garden.source };
    shader.uniforms.foliage51 = { value: garden.forest };
    Object.assign(shader.uniforms, garden.sun.uniforms);
    shader.vertexShader =
      "varying vec3 glassPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nglassPoint=position*.001;",
      );
    shader.fragmentShader =
      `uniform sampler2D jungle,foliage51; ${filterGLSL} varying vec3 glassPoint;
    float dust23(vec2 x){
      vec3 p=fract(vec3(x.xyx)*vec3(.1099,.1153,.1113));p+=dot(p,p.yzx+33.33);
      return fract((p.x+p.y)*p.z);
    }
    ` +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
     vec3 wR=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
     vec2 look=equirectUv(vec3(wR.x,wR.y,-wR.z));
     vec3 trees=textureLod(jungle,look,1.65).rgb;
     float gleam=dot(outgoingLight,vec3(.3,.59,.11));
     float fres=pow(1.-max(0.,dot(normalize(vViewPosition),normal)),2.);
     vec2 p=glassPoint.xy;
     float margin=min(.0793-abs(p.x),.0453-abs(p.y-.089));
     float top=smoothstep(.055,.14,p.y);
     float grain=dust23(floor(p*3600.));
     float glint=pow(grain,67.)*.006;
     vec3 veil=(trees/(1.+trees*2.7))*(.145+.155*fres)*(.42+.58*top);
     float closed=smoothstep(.76,.97,abs(inverseTransformDirection(normal,viewMatrix).z));
     // Reflejo aproximado de la copa en el acrílico. Se proyecta en
     // función de la normal de la tapa, incluso durante su apertura.
     vec2 gardenUV=vec2(.39,.813)+vec2(-.43,.51)*wR.xy+p*vec2(-1.86,2.4);
     gardenUV+=wind54()*vec2(1.05,.7)*(.66+.25*sin(gardenUV.y*8.));
     vec3 foliage=textureLod(foliage51,gardenUV,1.7).rgb;
     float edgeView=1.-clamp(dot(normalize(vViewPosition),normal),0.,1.);
     float reflection=.117+.21*pow(edgeView,3.);
     float across=p.y-.33*p.x;
     float band=exp(-pow(abs((across-.127)*172.),2.))*.010+exp(-pow(abs((across-.112)*74.),2.))*.004;
     outgoingLight=mix(.071,.105,closed)*mix(vec3(gleam),outgoingLight,.46)+veil*mix(.12,1.,closed)+glint*.53;
     outgoingLight+=foliage/(1.+foliage*1.4)*reflection*(.53+.94*top)*mix(.29,1.,closed);
     outgoingLight+=vec3(1.,.93,.74)*band*closed*(.34+smoothstep(-.035,.06,-p.x));
     outgoingLight+=vec3(1.,.84,.63)*(.0032+.027*top)*exp(-abs(margin)*1680.);
     // El reflejo cambia de posición con la normal del acrílico al abrir.
     vec2 reflected=p*vec2(-.94,1.15)+vec2(.012,-.096)+wR.xy*vec2(-.124,.137);
     float sky54=opening54(reflected,2.55);
     vec3 window54=cameraPosition-inverseTransformDirection(normalize(vViewPosition),viewMatrix)*length(vViewPosition);
     vec3 beamGlass=beam54(window54);
     float clear54=opening54(beamGlass.xy,3.04);
     float castLight54=exp(-dot(beamGlass.xy,beamGlass.xy)*214.);
     outgoingLight+=vec3(.053,.055,.035)*sky54*top*(.048+.22*closed+.24*edgeView)
       +vec3(.052,.041,.018)*clear54*castLight54*closed*smoothstep(-.072,.012,beamGlass.z);
     outgoingLight*=.94+.12*grain;
     // Acabado neutro del acrílico. Se preserva el texto claro bajo la ventana.
     outgoingLight+=vec3(.0043,.0046,.0054)*(.75+.25*top);
     float centre=1.-smoothstep(.012,.047,abs(p.y-.091));
     float clarity=(.106+.107*centre)*(1.-.42*edgeView);
     diffuseColor.a=1.-mix(.172,clarity,closed);
     float lip=1.-smoothstep(.00001,.0019,max(.00001,margin));
     diffuseColor.a=mix(diffuseColor.a,.97,lip);
     outgoingLight+=vec3(.028,.029,.03)*lip*top;
     #include <opaque_fragment>
    `,
      );
  };
}

// Una sola respuesta óptica para el fondo y toda la geometría en tiempo real.
// Se lee el color ya expuesto en pantalla, por eso no hay una segunda conversión sRGB.
export function lens23(renderer, travel) {
  const output = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const u = {
    negative: { value: null },
    px: { value: new THREE.Vector2() },
    density: { value: 1 },
    aperture: { value: 1 },
  };
  const pass = new THREE.ShaderMaterial({
    uniforms: u,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    vertexShader:
      "varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
    varying vec2 v;
    uniform sampler2D negative;
    uniform vec2 px;
    uniform float density,aperture;
    float noise23(vec2 p){
      vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z)-.5;
    }
    vec4 quad(vec2 p){
      return .25*(texture2D(negative,v+p)+texture2D(negative,v-p)+
       texture2D(negative,v+vec2(-p.x,p.y))+texture2D(negative,v+vec2(p.x,-p.y)));
    }
    void main(){
      vec4 c=texture2D(negative,v);
      vec4 blur=quad(px*.74*density);
      vec4 wide=quad(px*vec2(2.9,1.7)*density);
      vec3 spread=wide.rgb;
      vec3 film=mix(c.rgb,blur.rgb,.35);
      film=mix(film,spread,.044);
      film+=.074*max(spread-.52,0.)*vec3(1.,.83,.59);
      // La vegetación escribe un círculo de confusión en alfa. Rechazar las
      // muestras enfocadas evita arrastrar la carcasa y las teclas al fondo.
      float nearEdge=1.-smoothstep(.21,.43,min(c.a,min(blur.a,wide.a)));
      float strength=max(1.-c.a,.67*nearEdge);
      if(strength>.035){
        float radius=min(7.3,aperture*strength);
        vec2 r=px*density*radius;
        vec3 sum=c.rgb*c.rgb;
        float weight=1.;
        vec2 spoke=vec2(1.,0.);
        for(int i=0;i<14;i++){
          vec2 offset=spoke*sqrt((float(i)+.5)/14.);
          vec4 tap=texture2D(negative,v+offset*r);
          float allow=smoothstep(.02,.20,(1.-tap.a)/max(.1,strength));
          // El primer plano se difunde también hacia fuera de su contorno.
          float w=mix(allow,1.,nearEdge)*(1.+.80*tap.g);
          sum+=tap.rgb*tap.rgb*w;
          weight+=w;
          spoke=mat2(-.737369,.675490,-.675490,-.737369)*spoke;
        }
        film=mix(film,sqrt(sum/weight),.966*smoothstep(.3,1.4,radius));
      }
      float grain=noise23(gl_FragCoord.xy)*.014+noise23(floor(gl_FragCoord.xy/1.61))*.006;
      film+=grain*(.47+.56*smoothstep(.02,.36,film.g));
      gl_FragColor=vec4(film,1.);
    }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pass);
  mesh.frustumCulled = false;
  output.add(mesh);
  const size = new THREE.Vector2();
  return function resolve() {
    renderer.getDrawingBufferSize(size);
    let tex = u.negative.value;
    if (!tex || tex.image.width !== size.x || tex.image.height !== size.y) {
      if (tex) tex.dispose();
      tex = new THREE.FramebufferTexture(size.x, size.y);
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      u.negative.value = tex;
      u.px.value.set(1 / size.x, 1 / size.y);
      u.density.value = Math.min(1.5, Math.max(1, size.y / 940));
    }
    u.aperture.value = 6.8 + 3.8 * THREE.MathUtils.smoothstep(travel.z, 0, 1);
    renderer.copyFramebufferToTexture(tex);
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(output, cam);
    renderer.autoClear = auto;
  };
}
