import * as THREE from "three";
const V = THREE.Vector3,
  pi = Math.PI,
  { sin, cos, pow, abs } = Math;

// La altura se toma de los mismos triángulos que se ven al orbitar.
function suelo(geo) {
  const ray = new THREE.Raycaster(),
    mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
  return (x, z) => {
    ray.set(new V(x, 1, z), new V(0, -1, 0));
    const hit = ray.intersectObject(mesh, false)[0];
    return new V(x, (hit?.point.y ?? -0.218) - 0.013, z);
  };
}

// El mapa local contiene la profundidad de las hojas vistas desde el sol.
// Las posiciones están expresadas en el mismo espacio que el suelo.
const lightSpace = `
 vec3 solar(vec3 p){
   vec3 L=normalize(vec3(-.58,.63,.52)),U=normalize(vec3(.52,0.,.58));
   vec3 v=p-(p.x<0.?vec3(-.465,-.106,.243):vec3(.695,-.103,.141));
   return vec3(dot(v,U)/.78,dot(v,cross(L,U))/.78,-dot(v,L)/1.6)+.5;
 }`;
export const shadowGLSL =
  lightSpace +
  `
 uniform highp sampler2DShadow bajoSol;
 float penumbra(vec3 p,float radius){
   vec3 q=solar(p);
   float edge=max(abs(q.x-.5),abs(q.y-.5));
   if(edge>=.5||q.z<=0.||q.z>=1.)return 1.;
   q.x=q.x*.5+(p.x<0.?0.:.5);
   q.z-=.0016;
   vec2 d=vec2(.947,.321)*radius/384.;
   float visible=texture(bajoSol,q)*2.;
   for(int i=0;i<8;i++){
     visible+=texture(bajoSol,q+vec3(d*vec2(.5,1.),0.));
     d=mat2(.70710678,.70710678,-.70710678,.70710678)*d;
   }
   return mix(visible*.1,1.,smoothstep(.445,.498,edge));
 }`;

function sombrasBajas(g, numIndices, wind, time, renderer, flows) {
  const target = new THREE.WebGLRenderTarget(768, 384);
  const depth = new THREE.DepthTexture(768, 384, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  target.depthTexture = depth;
  const stage = new THREE.Scene(),
    camera = new THREE.Camera();
  const geo = new THREE.BufferGeometry();
  for (const key of ["position", "motion", "params", "uv"])
    geo.setAttribute(key, g.attributes[key]);
  geo.setIndex(g.index);
  geo.setDrawRange(0, numIndices);
  const caster = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: flows,
      side: THREE.DoubleSide,
      colorWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: 1.3,
      polygonOffsetUnits: 2,
      vertexShader: `${lightSpace}
    ${wind}
    void main(){vec3 p=breeze(gust());vec3 q=solar(p);q.x=q.x*.5+(p.x<0.?0.:.5);gl_Position=vec4(2.*q-1.,1.);}`,
      fragmentShader: "void main(){gl_FragColor=vec4(1.);}",
    }),
  );
  caster.frustumCulled = false;
  stage.add(caster);
  let last = -1;
  return {
    texture: depth,
    update() {
      if (last === time.value) return;
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try {
        if (!renderer.autoClear || !renderer.autoClearDepth)
          renderer.clearDepth();
        renderer.render(stage, camera);
        last = time.value;
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
  };
}

export function sotobosque(
  scene,
  ground,
  time,
  amplitud,
  cuticula,
  renderer,
  source,
  air,
) {
  const raiz = suelo(ground);
  const pos = [],
    index = [],
    motion = [],
    params = [],
    uv = [],
    veil = [],
    crowns = [];
  // Se agrupan tallos y hojas en una sola malla. El peso de la brisa es
  // continuo en cada unión y se anula en el nacimiento del tallo.
  function grid(n, m, phase, energy, kind, fn) {
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= m; j++) {
        const s = i / n,
          t = (j / m) * 2 - 1,
          k = pos.length / 3;
        const [p, w] = fn(s, t);
        pos.push(p.x, p.y, p.z);
        uv.push(s, t);
        motion.push(phase, w);
        params.push(energy, kind);
        if (i && j) index.push(k - m - 2, k - 1, k, k - m - 2, k, k - m - 1);
      }
  }
  function shoot(
    root,
    offset,
    axis,
    width,
    arch,
    roll,
    bend,
    phase,
    energy,
    kind,
  ) {
    const base = root.clone().add(new V(...offset)),
      dir = new V(...axis);
    const length = dir.length(),
      side = new V(dir.z, 0, -dir.x).normalize();
    const mid = root
      .clone()
      .lerp(base, 0.44)
      .addScaledVector(side, 0.009 * sin(phase * 4));
    mid.y += 0.035;
    const stem = new THREE.QuadraticBezierCurve3(root, mid, base);
    const flex = root.distanceTo(base) * 0.019;
    grid(12, 6, phase, energy, kind >= 2 ? -kind : -1, (s, t) => {
      const p = stem.getPoint(s),
        r = (0.006 + 0.015 * length) * (0.67 - 0.36 * s);
      const axis = stem.getTangent(s),
        a = axis
          .clone()
          .cross(new V(0, 0, 1))
          .normalize();
      const radius = r * (0.84 + 0.18 * pow(s, 10)) * (1 + 0.12 * cos(pi * t));
      p.addScaledVector(a, radius * cos(t * pi)).addScaledVector(
        a.cross(axis),
        radius * sin(t * pi),
      );
      return [p, flex * s * s];
    });
    // La guía central determina el marco local de cada sección. Los lóbulos
    // se extienden detrás del pecíolo y terminan en una hendidura redondeada.
    const heart = kind === 1 || kind === 7,
      hero = kind !== 0;
    const twist = 0.38 * sin(phase * 4.76) + 0.19,
      lean = 0.082 * cos(phase * 3.7);
    const start = pos.length / 3;
    grid(
      heart ? 78 : hero ? 52 : 18,
      heart ? 36 : hero ? 24 : 10,
      phase,
      energy,
      kind,
      (s, t) => {
        const a = abs(t),
          h = s === 1 ? 0 : Math.max(0, sin(s * pi)),
          lobe = heart ? pow(1 - s, 4) : 0;
        const wide = kind === 1;
        const edge = wide
          ? (pow(h, 0.63) * (0.99 + 0.28 * cos(s * pi)) + 0.42 * lobe) *
            (1 - 0.53 * pow(s, 5))
          : (pow(h, heart ? 0.62 : 0.8) * (0.97 + 0.21 * cos(s * pi)) +
              0.32 * lobe) *
            (1 - 0.16 * pow(s, 6));
        const w = width * edge;
        const curl = arch * (1 + 0.1 * cos(phase * 3)),
          ridge = pi * s;
        const tangent = dir.clone();
        tangent.y += curl * pi * cos(ridge);
        tangent.addScaledVector(side, bend * pi * cos(ridge)).normalize();
        const across = side
          .clone()
          .addScaledVector(tangent, -tangent.dot(side))
          .normalize()
          .applyAxisAngle(
            tangent,
            roll + twist * (s - 0.39) + 0.085 * sin(5 * s + phase),
          );
        const normal = tangent.clone().cross(across).normalize();
        const p = base.clone().addScaledVector(dir, s);
        p.y += curl * h;
        p.addScaledVector(side, bend * h);
        const scallop =
          sin(17 * s + t * 2 + phase) + 0.38 * sin(36 * s + phase * 5 + t);
        p.addScaledVector(across, w * t * (1 + 0.022 * scallop + lean * t));
        p.addScaledVector(
          dir,
          -(wide ? 0.32 : 0.194) *
            lobe *
            pow(Math.max(0, sin(a * pi * 0.73)), 0.72),
        );
        if (wide) {
          p.y -= length * (0.108 * s ** 5 + 0.037 * a * a * h);
          p.addScaledVector(side, 0.043 * length * s * s * sin(phase * 4));
        }
        const rib =
          s -
          0.26 * a +
          0.081 * a * a +
          0.018 * t * sin(12 * s + phase) +
          0.011 * sin(17 * s + phase) +
          0.012 * t;
        const relief = cos(
          2 * pi * rib * (kind === 7 ? 10.6 : heart ? 6.7 : 5.3),
        );
        const fold =
          0.2 * a -
          0.47 * t * t +
          0.085 * t * sin(phase + 8 * s) +
          0.052 * a * a * scallop;
        const ridgeDepth = heart ? 0.032 : 0.022;
        const bowl = heart
          ? 0.095 * a * sin(phase + t * 2 + 5 * s) +
            0.058 * t * t * sin(phase * 8 + s * 18)
          : 0;
        p.addScaledVector(
          normal,
          w *
            (fold +
              bowl -
              ridgeDepth * relief * sin(a * 2.5) +
              0.031 * Math.exp(-20 * a)),
        );
        return [p, flex + length * (0.023 * s + 0.013 * s * s)];
      },
    );
    // Volúmenes de oclusión de las láminas grandes para las que nacen debajo.
    if (hero) {
      const center = base.clone().addScaledVector(dir, 0.43);
      center.y += arch * 0.83;
      crowns.push({ center, start, end: pos.length / 3, r: width * 0.94 });
    }
  }
  // El grupo izquierdo brota del mismo triángulo de suelo. Cada pecíolo
  // llega a la hendidura de una lámina con diferente edad y orientación.
  const calathea = raiz(-0.47, 0.201);
  shoot(
    calathea,
    [0.019, 0.145, 0.013],
    [-0.038, -0.089, 0.142],
    0.068,
    0.033,
    -0.23,
    0.009,
    2.44,
    0.91,
    7,
  );
  shoot(
    calathea,
    [-0.042, 0.102, 0.006],
    [-0.101, -0.055, 0.074],
    0.049,
    0.03,
    -0.83,
    -0.015,
    3.91,
    0.64,
    7,
  );
  shoot(
    calathea,
    [0.031, 0.099, 0.019],
    [0.061, -0.04, 0.098],
    0.039,
    0.028,
    0.48,
    -0.012,
    2.01,
    0.82,
    7,
  );
  shoot(
    calathea,
    [-0.016, 0.095, 0.07],
    [-0.043, -0.055, 0.103],
    0.031,
    0.015,
    -0.21,
    0.006,
    1.72,
    0.71,
    7,
  );
  // Dos coronas a distintas alturas entre la monstera y el musgo.
  const right = raiz(0.53, 0.255);
  shoot(
    right,
    [-0.083, 0.147, 0.017],
    [-0.078, -0.047, 0.105],
    0.054,
    0.036,
    -0.45,
    0.016,
    0.73,
    0.91,
    1,
  );
  shoot(
    right,
    [0.023, 0.208, -0.018],
    [0.045, -0.062, 0.147],
    0.075,
    0.036,
    0.54,
    -0.018,
    1.13,
    1.16,
    1,
  );
  shoot(
    right,
    [0.009, 0.114, 0.056],
    [-0.032, -0.031, 0.082],
    0.032,
    0.012,
    -0.14,
    0.012,
    1.85,
    0.87,
    1,
  );
  shoot(
    right,
    [0.08, 0.129, 0.012],
    [0.092, -0.033, 0.062],
    0.043,
    0.027,
    0.72,
    -0.012,
    2.73,
    0.66,
    1,
  );
  const rear = raiz(0.58, 0.078);
  shoot(
    rear,
    [0.055, 0.236, -0.046],
    [-0.022, -0.053, 0.115],
    0.058,
    0.032,
    -0.22,
    0.012,
    0.82,
    0.58,
    1,
  );
  shoot(
    rear,
    [0.05, 0.137, 0.006],
    [0.113, 0.032, 0.055],
    0.047,
    0.046,
    -0.27,
    0.015,
    1.42,
    0.56,
    1,
  );
  // Rosetas en el claro, con hojas más pequeñas hacia el fondo.
  for (let i = 0; i < 5; i++) {
    const root = raiz(
      0.687 + 0.068 * i,
      0.058 - 0.054 * i + 0.028 * cos(i * 4),
    );
    for (let j = 0; j < 7; j++) {
      const angle = i * 3.77 + j * 2.4,
        x = cos(angle),
        z = sin(angle),
        f = 0.81 + 0.23 * sin(j * 13 + i * 19);
      shoot(
        root,
        [x * 0.018, 0.031 * f, z * 0.018],
        [x * 0.107 * f, 0.044 * f + 0.041 * cos(j * 9 + i), z * 0.107 * f],
        0.018 * f,
        0.032 * f,
        0.76 * sin(angle),
        0.014 * x,
        angle,
        0.26 + 0.22 * f,
        0,
      );
    }
  }
  // Cojines de musgo. Las bases de las pequeñas láminas quedan enterradas.
  // La semilla fija conserva las mismas siluetas entre sesiones.
  let seed = 7561;
  function rnd() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function cushion(center, r, h) {
    const slope = 0.15 + 0.31 * rnd();
    for (let i = 0; i < 64; i++) {
      const phi = rnd() * pi * 2,
        d = Math.sqrt(rnd()),
        radius = r * d;
      const x = center.x + radius * cos(phi),
        z = center.z + radius * sin(phi);
      const base = center.y + 0.009 - 0.07 * (z - center.z),
        len = 0.008 + h * (1 - 0.68 * d * d) * (0.72 + 0.49 * rnd());
      const width = 0.00072 + 0.00094 * rnd(),
        theta = phi + 1.9 * rnd() - 0.95;
      const dx = cos(theta),
        dz = sin(theta),
        lean = 0.0015 + slope * d * len;
      const tint = 0.42 + 0.7 * rnd();
      grid(1, 1, theta, tint, 6, (s, t) => {
        const w = t * width * (1 - 0.85 * s);
        return [
          new V(
            x + dx * lean * s - w * dz,
            base + s * len,
            z + dz * lean * s + w * dx,
          ),
          0.00047 * s,
        ];
      });
    }
  }
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4,
      r = 0.138 + 0.018 * sin(1.73 * i);
    cushion(
      raiz(0.536 + r * cos(a), 0.24 + 0.89 * r * sin(a)),
      0.024 + 0.012 * rnd(),
      0.015 + 0.015 * rnd(),
    );
  }
  // Brotes de cobertura entre las raíces, con un patrón reproducible.
  for (let i = 0; i < 57; i++) {
    const r = 0.018 * Math.sqrt(i),
      a = i * 2.4;
    const center = raiz(0.533 + r * cos(a), 0.25 + r * sin(a));
    if (i % 2 === 0) cushion(center, 0.031, 0.018 + 0.015 * rnd());
    for (let j = 0; j < 4; j++) {
      const u = a + j * 1.57,
        len = 0.022 + 0.009 * sin(31 * i + 23 * j);
      grid(8, 6, u + 3 * i, 0.93 + 0.53 * cos(3 * i + j), 3, (s, t) => {
        const w =
          0.59 * len * t * Math.sqrt(4 * s * (1 - s)) * (0.66 + 0.63 * s);
        const h =
          s * (0.023 + 0.013 * cos(u * 3) + 0.008 * sin(i)) +
          0.019 * sin(pi * s) -
          0.17 * abs(w) +
          w * 0.54 * sin(u);
        const p = center
          .clone()
          .add(
            new V(
              len * s * cos(u) - w * sin(u),
              h,
              len * s * sin(u) + w * cos(u),
            ),
          );
        return [p, s * s * 0.0016];
      });
    }
  }
  const numIndices = index.length;
  // Hojas en el plano más cercano. Se alejan del centro por perspectiva
  // cuando la cámara avanza. Las longitudes y alturas varían entre lados.
  const left = raiz(-0.694, 0.898),
    near = raiz(0.865, 0.855);
  shoot(
    left,
    [0.006, 0.189, -0.055],
    [0.437, -0.117, 0.105],
    0.076,
    0.092,
    0.35,
    -0.037,
    2.2,
    0.53,
    2,
  );
  shoot(
    left,
    [-0.016, 0.237, -0.092],
    [0.334, -0.119, -0.078],
    0.055,
    0.112,
    0.31,
    0.019,
    1.52,
    0.63,
    2,
  );
  shoot(
    left,
    [0.017, 0.127, 0.023],
    [0.374, -0.122, 0.15],
    0.084,
    0.087,
    0.38,
    0.018,
    2.85,
    0.46,
    2,
  );
  shoot(
    left,
    [-0.014, 0.266, -0.079],
    [0.154, -0.159, 0.113],
    0.046,
    0.066,
    -0.25,
    0.02,
    2.1,
    0.35,
    2,
  );
  shoot(
    near,
    [0.005, 0.223, -0.041],
    [-0.391, -0.117, 0.02],
    0.093,
    0.075,
    -0.5,
    0.025,
    5.6,
    0.52,
    2,
  );
  shoot(
    near,
    [0.025, 0.29, -0.026],
    [-0.198, -0.072, -0.096],
    0.088,
    0.091,
    -0.42,
    -0.026,
    5.21,
    0.72,
    2,
  );
  shoot(
    near,
    [-0.023, 0.134, 0.025],
    [-0.408, -0.074, 0.063],
    0.1,
    0.057,
    -0.43,
    0.018,
    4.98,
    0.58,
    2,
  );
  shoot(
    near,
    [0.017, 0.187, 0.045],
    [-0.279, -0.157, 0.163],
    0.09,
    0.044,
    -0.63,
    -0.03,
    5.3,
    0.31,
    2,
  );
  const low = raiz(-0.293, 0.92),
    bud = raiz(0.494, 0.938);
  shoot(
    low,
    [0.028, 0.085, -0.016],
    [0.24, -0.073, 0.05],
    0.055,
    0.088,
    0.65,
    -0.037,
    2.2,
    0.47,
    2,
  );
  shoot(
    low,
    [0.034, 0.063, 0.01],
    [-0.18, -0.093, 0.106],
    0.069,
    0.108,
    -0.72,
    0.037,
    1.6,
    0.66,
    2,
  );
  shoot(
    bud,
    [-0.013, 0.071, 0.016],
    [-0.256, -0.066, 0.047],
    0.078,
    0.091,
    -0.61,
    0.023,
    5.05,
    0.42,
    2,
  );
  // Limbo bajo y más corto que también entra en el encuadre vertical.
  shoot(
    low,
    [0.047, 0.115, 0.056],
    [0.283, -0.119, 0.046],
    0.053,
    0.139,
    0.32,
    -0.026,
    1.78,
    0.42,
    4,
  );
  shoot(
    bud,
    [-0.03, 0.128, 0.035],
    [-0.292, -0.118, 0.039],
    0.06,
    0.14,
    -0.39,
    0.03,
    5.32,
    0.56,
    5,
  );
  // La oclusión ambiental es estática. En las hojas cercanas al objetivo,
  // fuera del mapa de sombras, se estima también la luz que deja pasar la copa.
  const L = new V(-0.58, 0.63, 0.52).normalize(),
    delta = new V();
  for (let i = 0; i < pos.length / 3; i++) {
    let sky = 1,
      beam = 1;
    for (const { center, start, end, r } of crowns) {
      if (i >= start && i < end) continue;
      delta.fromArray(pos, i * 3).sub(center);
      const d = delta.lengthSq() / (r * r),
        along = delta.dot(L) / r;
      if (d > 19) continue;
      sky *= 1 - 0.56 * Math.exp(-0.74 * d);
      if (along < 0)
        beam *= 1 - 0.87 * Math.exp(-1.44 * (d - along * along) + 0.16 * along);
    }
    veil.push(sky, beam);
  }
  const g = new THREE.BufferGeometry();
  for (const [key, data, n] of [
    ["position", pos, 3],
    ["uv", uv, 2],
    ["motion", motion, 2],
    ["params", params, 2],
    ["veil", veil, 2],
  ])
    g.setAttribute(key, new THREE.Float32BufferAttribute(data, n));
  g.setIndex(index);
  g.computeVertexNormals();
  // El pase de profundidad y el material visible comparten la deformación.
  const flows = {
    leftFlow: air.PrimerPlano,
    rightFlow: air.PrimerPlanoDerecho,
    lowFlow: air.Sotobosque,
    stripeFlow: air.Rayada,
  };
  const wind = `
   attribute vec2 motion,params;
   uniform vec4 leftFlow[2],rightFlow[2],lowFlow[2],stripeFlow[2];
   vec4 gust(){
     float kind=abs(params.y);
     bool nearCamera=kind==2.||kind==4.||kind==5.;
     vec4 base=nearCamera?(position.x<0.?leftFlow[0]:rightFlow[0]):lowFlow[0];
     vec4 tip=nearCamera?(position.x<0.?leftFlow[1]:rightFlow[1]):lowFlow[1];
     if(kind==7.){base=stripeFlow[0];tip=stripeFlow[1];}
     // En la unión la hoja tiene u=0 y el pecíolo u=1. Ambos comparten
     // el mismo peso y el mismo vector base en toda la circunferencia.
     return mix(base,tip,params.y<0.?0.:smoothstep(0.,1.,uv.x));
   }
   vec3 breeze(vec4 stream){
     float wave=1.67*(stream.x-.26)+.24*stream.w*sin(motion.x);
     vec3 p=position+motion.y*${amplitud}*vec3(wave,.31*stream.w,-.37*wave+.16*stream.y);
     if(params.y>=0.){
       float flex=stream.w*cos(motion.x-uv.x*1.85)+.61*(stream.x-.28);
       p.y+=motion.y*uv.x*(uv.y*.44+.20)*flex;
       p.z+=motion.y*uv.x*uv.y*.24*flex;
     }
     return p;
   }`;
  const shadow = sombrasBajas(g, numIndices, wind, time, renderer, flows);
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      ...flows,
      clock: time,
      bajoSol: { value: shadow.texture },
      cuticula: { value: cuticula },
      panorama: { value: source },
    },
    vertexShader: `
   ${wind}
   attribute vec2 veil;
   varying vec3 detail;
   varying vec2 uvLeaf,style;
   varying vec3 n,world,local;
   void main(){
     vec4 stream=gust();
     float wave=1.67*(stream.x-.26)+.24*stream.w*sin(motion.x);
     vec3 p=breeze(stream);
     // En retrato, abrir los dos brotes hacia dentro desde su raíz.
     float portrait=1.-smoothstep(.58,1.12,projectionMatrix[1][1]/projectionMatrix[0][0]);
     if(abs(params.y)>3.5&&abs(params.y)<5.5){
       float k=portrait*smoothstep(-.21,-.05,position.y);
       p+=k*vec3(abs(params.y)<4.5?.088:-.103,.052,0.);
     }
     local=p;detail=vec3(veil,motion.x);uvLeaf=uv;style=params;world=(modelMatrix*vec4(p,1.)).xyz;
     n=normal+motion.y*vec3(1.8*wave,0.,1.5*stream.w);
     if(params.y>=0.)n+=uv.x*vec3(.055*stream.w*cos(motion.x-uv.x*1.85),0.,.032*wave);
     gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
   }`,
    fragmentShader: `
   varying vec2 uvLeaf,style;
   ${shadowGLSL}
   varying vec3 n,world,detail,local;
   uniform sampler2D cuticula,panorama;
   uniform float clock;
   float speck(vec2 p){
     vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
     q+=dot(q,q.yzx+33.33);
     return fract((q.x+q.y)*q.z);
   }
   float fleck(vec2 p){
     vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
     return mix(mix(speck(i),speck(i+vec2(1.,0.)),f.x),
                mix(speck(i+vec2(0.,1.)),speck(i+vec2(1.)),f.x),f.y);
   }
   // Muestras del filodendro original. La coordenada longitudinal sigue
   // la nervadura y se invierte el lado según la orientación de cada hoja.
   vec3 surface(float s,float t,float seed){
     float u=.071+.81*s+.037*cos(3.6*seed);
     float halfWidth=142.*sqrt(max(.0,1.-pow(abs(2.*u-1.),2.)));
     float side=t*sign(cos(8.*seed))*(.74+.13*sin(seed*5.));
     vec2 pixel=vec2(493.-114.*u+halfWidth*side,593.-341.*u-34.*abs(side));
     return texture2D(cuticula,vec2(pixel.x/2048.,1.-pixel.y/1024.)).rgb;
   }
   void main(){
     float x=uvLeaf.x,t=uvLeaf.y,y=abs(t),kind=floor(style.y+.5),seed=detail.z;
     if(kind==6.){
       float lit=penumbra(local,1.75);
       float dap=.52+.48*sin(36.*world.x+51.*world.z+.13*sin(clock));
       vec3 moss=mix(vec3(.004,.007,.0007),vec3(.096,.127,.006),x*x);
       gl_FragColor=vec4(moss*style.x*(.25+lit*(.26+.7*dap))*detail.x,1.);
       #include <colorspace_fragment>
       return;
     }
     bool closeLeaf=abs(kind)==2.||(abs(kind)>3.5&&abs(kind)<5.5);
     vec3 N=normalize(n),V=normalize(cameraPosition-world);
     if(dot(N,V)<0.)N=-N;
     vec3 L=normalize(vec3(-.58,.63,.52)),H=normalize(L+V);
     vec3 skin=surface(x,t,seed);
     float ribbon=x-.26*y+.081*y*y+.018*t*sin(12.*x+seed)+.011*sin(17.*x+seed)+.012*t;
     float rib=ribbon*(kind==7.?10.6:kind==1.?6.7:5.3);
     float delta=max(fwidth(rib),.015);
     float lateral=(1.-smoothstep(.0,.033+delta*.74,abs(fract(rib+.5)-.5)))
       *(1.-smoothstep(.12,.47,delta))*smoothstep(.0,.12,y)*(1.-.66*y);
     float thin=max(fwidth(t),.004);
     float vein=1.-smoothstep(.0,.023*(1.-x)+thin*.77,y);
     float rim=smoothstep(.965-thin*.38,1.,y);
     float pattern=.51+.49*cos(6.283*rib);
     float grain=clamp(dot(skin,vec3(5.,11.,2.)),.07,1.6);
     vec2 cell=vec2(x*1.8,t*.62)+seed;
     float pores=fleck(cell*37.);
     float pigment=fleck(cell*8.7);
     float shift=.16*sin(seed*16.)+.18*cos(seed*7.);
     float stria=sin(rib*13.+.76*grain+seed)*.5+.5;
     vec3 P=world+vec3(.004*sin(clock+seed),0.,.003*sin(clock*2.+seed));
     vec2 q=P.xz-P.y*L.xz/L.y;
     float canopyLight=sin(26.*q.x-16.*q.y)+.63*sin(42.*q.y+9.*q.x)+.23*sin(100.*q.x+54.*q.y);
     float visibility=closeLeaf?detail.y:penumbra(local+sign(dot(N,L))*N*.0028,1.22);
     float windowLight=exp(-dot((q-vec2(.603,.225))*vec2(7.,13.),(q-vec2(.603,.225))*vec2(7.,13.)));
     float sun=smoothstep(-.53,.91,canopyLight+shift+.46*(pigment-.5))*visibility;
     sun+=windowLight*(.35+.71*grain)*visibility;
     if(kind==7.)sun+=visibility*(.19+.22*smoothstep(-.22,-.054,world.y));
     float light=max(dot(N,L),0.);
     float transmit=max(dot(-N,L),0.);
     float face=clamp(dot(N,V),0.,1.);
     // Micropliegues y nervaduras finas. Las líneas se atenúan a distancia.
     float branch=fract(rib+.5)-.5;
     float filament=sin(31.*rib+7.*y+1.2*pigment);
     float crisp=1.-smoothstep(.08,.29,delta);
     float capillary=pow(.5+.5*filament,7.)*crisp*(1.-y*y);
     vec3 T=normalize(cross(N,vec3(0.,0.,1.))+.0001);
     vec3 polished=normalize(N+T*(.023*stria+.038*(pores-.5)+.06*sin(6.28*branch)*crisp));
     if(kind==1.||kind==7.){
       float shoulder=sin(6.283*rib)*smoothstep(.04,.46,y)*(1.-smoothstep(.16,.37,delta));
       polished=normalize(polished+T*(.062*shoulder+.025*(pigment-.5)));
     }
     float spec=max(dot(H,polished),0.);
     float skyLobe=pow(max(0.,dot(N,normalize(V+vec3(-.91,.47,.04)))),46.);
     float reflection=(.19*pow(spec,20.)+1.18*pow(spec,92.)+.58*skyLobe)
       *(.16+.94*grain)*(.53+.67*pattern+.3*stria);
     float gloss=reflection*(.21+.63*sun)+.086*pow(1.-face,3.)*(.14+.86*sun);
     vec3 warm=vec3(1.,.84,.46);
     vec3 body=mix(vec3(.019,.037,.004),vec3(.046,.073,.006),.5+.48*sin(4.7*seed));
     if(kind==1.)body=mix(vec3(.011,.028,.002),vec3(.04,.063,.004),.64+.34*sin(seed*14.));
     if(kind==7.){
       // Bandas de pigmento siguiendo las costillas, de contorno irregular.
       float stroke=cos(6.283*rib+.57*pigment+sin(26.*x+seed)*.2);
       float stripe=smoothstep(-.13,.91,stroke)*smoothstep(.035,.36,y)*(1.-smoothstep(.67,.99,y));
       stripe*=1.-smoothstep(.18,.48,delta);
       body=mix(vec3(.013,.033,.002),vec3(.074,.116,.017),.20+.56*stripe+.16*pigment);
     }
     if(closeLeaf)body=vec3(.008,.016,.002);
     body*=(.26+.96*grain+.115*pattern)*(.55+.47*pigment+.38*pores);
     body+=vec3(.010,.014,.002)*capillary;
     body+=vec3(.094,.122,.017)*((vein*(1.-.68*x)+.26*lateral+.19*rim)*(closeLeaf?.26:1.));
     vec3 leaf=body*(.38+.41*light+.19*N.y+sun*(.36+1.63*light))
       +vec3(.104,.132,.007)*transmit*sun*(1.-.55*vein)
       +warm*gloss*(closeLeaf?.40:kind==0.?.22:.54);
     if(kind==1.||kind==7.){
       float minor=rib*5.+.33*sin(11.*t+seed)+.13*sin(31.*x);
       float fine=(1.-smoothstep(.0,.087+delta,abs(fract(minor+.5)-.5)))*(1.-smoothstep(.053,.15,delta));
       float forks=pow(max(0.,cos(39.*y+sin(40.*x+seed)+rib*6.28)),5.)*
          smoothstep(.06,.39,y)*(1.-smoothstep(.043,.117,thin));
       float blade=smoothstep(.007,.078,x)*(1.-smoothstep(.84,1.,x));
       float cloud=fleck(cell*3.6+vec2(seed,3.15));
       float mossLight=.5+.5*sin(23.*world.x-28.*world.y+seed);
       if(kind==1.){
         // Venas laterales que nacen del nervio central y se afinan
         // siguiendo los surcos de la lámina. El borde recibe luz rasante.
         float vascular=pow(max(0.,cos(6.283*rib)),12.)*(1.-smoothstep(.04,.21,delta));
         float costa=exp(-y*42.)*(1.-.66*x);
         float tissue=(.47+.46*pigment+.19*cloud)*(.82+.18*cos(rib*6.28));
         leaf*=mix(vec3(.52,.69,.54),vec3(.94,1.01,.85),tissue);
         float mapLight=.39+.52*sun+.24*light;
         leaf+=vec3(.168,.197,.043)*(vascular*pow(max(0.,1.-y),1.4)*.73+costa)*mapLight;
         leaf+=vec3(.090,.127,.006)*pow(y,2.)*blade*sun*(.31+.65*pattern)*(.54+.46*cloud);
         leaf+=vec3(1.,.81,.48)*sun*.21*pow(max(0.,dot(H,N)),51.)*grain;
       }
       float edgeTint=rim*(.21+.46*sun+.21*mossLight);
       float distal=smoothstep(.55,.98,x);

       float freckle=smoothstep(.82,.968,pores)*smoothstep(.39,.74,cloud);
       leaf*=.81+.33*(pigment-.47)+.17*(pores-.5)+.08*forks+.27*cloud;
       leaf=mix(leaf,vec3(.093,.063,.012),freckle*.59);
       leaf+=vec3(.052,.032,.005)*distal*distal*rim*(.57+.43*sin(seed*12.));
       leaf+=vec3(.076,.092,.016)*(.29+sun)*blade*(.67*lateral+.25*fine+.67*vein);
       leaf+=vec3(.068,.064,.009)*edgeTint;
       leaf+=vec3(.066,.105,.009)*(.17+transmit*.57)*sun*blade*(1.-.6*vein);
     }
     if(kind==3.)leaf=vec3(.07,.102,.005)*(.23+.73*light+.68*sun)*(.11+.98*x)*(.58+.57*pigment)
       +warm*(gloss*.19+.017*rim+.007*vein);
     if(kind<0.)leaf=vec3(.046,.065,.006)*(.28+.72*light+.39*sun)*(.55+.39*x);
     leaf+=vec3(.07,.056,.011)*smoothstep(.875,.98,pores)*smoothstep(.56,.8,pigment);
     float grazing=pow(1.-face,2.)*sun;
     if(kind>=0.){
       leaf*=mix(vec3(.47,.55,.43),vec3(1.),visibility);
       leaf+=vec3(.088,.114,.009)*(rim*.63+.14*pattern+.19*grain)*grazing;
       leaf+=vec3(.235,.205,.065)*rim*sun*(.26+.70*light);
     }
     // El mismo entorno HDR que se refleja en el ABS, filtrado según la
     // rugosidad de la cutícula. Sólo el hemisferio de la copa aporta luz.
     if(kind==1.||kind==7.||kind==2.||kind==4.||kind==5.){
       vec3 R=reflect(-V,polished);
       vec2 envUV=vec2(.5+atan(R.z,R.x)*.15915494,.5+asin(clamp(R.y,-1.,1.))*.31830989);
       float roughness=3.35+1.35*pigment+.46*pores;
       vec3 sky=textureLod(panorama,envUV,roughness).rgb;
       vec3 canopy=sky/(1.+sky*.79);
       float fresnel=.027+.33*pow(1.-face,4.);
       leaf+=canopy*vec3(1.,.97,.64)*fresnel*smoothstep(-.09,.31,R.y)
         *(.39+.61*visibility)*(.37+.58*grain)*(closeLeaf?.87:1.24);
     }
     // Unas pocas gotas pequeñas sobre la cara expuesta. La distancia se
     // evalúa sobre la lámina y el brillo se desplaza con la vista.
     if(kind==1.&&(seed<.78||abs(seed-1.13)<.01)){
       vec2 center=seed<1.?vec2(.54,.33):vec2(.68,-.41);
       vec2 drop=(uvLeaf-center)*vec2(59.,26.);
       vec2 bead=(uvLeaf-center-vec2(-.037,.127))*vec2(97.,42.);
       if(seed>1.&&dot(bead,bead)<dot(drop,drop))drop=bead;
       float d=length(drop),aa=clamp(fwidth(d),.14,.84);
       float lens=1.-smoothstep(1.-aa,1.+aa,d);
       vec2 spot=drop-vec2(-.34,-.25)-.42*V.xy;
       float pin=exp(-dot(spot,spot)*7.);
       float glow=exp(-9.*dot(drop-vec2(.4,.27),drop-vec2(.4,.27)));
       leaf=mix(leaf,leaf*(.39+.26*d)+warm*(pin*.54+.12*glow),lens*visibility);
     }
     float ground=mix(.37,1.,smoothstep(-.182,-.108,world.y));
     if(kind==3.)ground=(.42+.46*x)*(.73+.33*sin(world.x*59.+world.z*29.));
     // El círculo de confusión varía con la profundidad de cada punto
     // de la lámina, incluso durante la aproximación de la cámara.
     float focusDepth=-(viewMatrix*vec4(0.,.092,.028,1.)).z;
     float separation=focusDepth*gl_FragCoord.w-1.;
     float defocus=closeLeaf?.94*smoothstep(.065,.49,separation):0.;
     gl_FragColor=vec4(max(leaf,vec3(.0003))*style.x*detail.x*ground,1.-defocus);
     #include <colorspace_fragment>
   }`,
  });
  const plant = new THREE.Mesh(g, m);
  plant.name = "Sotobosque derecho y hojas de primer plano";
  scene.add(plant);
  return shadow;
}
