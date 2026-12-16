import * as THREE from "three";

// Reconstrucción de la fronda sobre el eje de Blender. Cada sección
// hereda los tres desplazamientos del raquis, incluida su sombra.
export function fronda(original, flow, wind, amplitud) {
  const V = THREE.Vector3,
    { sin, cos, PI, pow } = Math,
    smooth = THREE.MathUtils.smoothstep;
  const verts = [],
    uv = [],
    info = [],
    tri = [],
    moves = [[], [], []];
  const positions = original.attributes.position;
  const point = (i, a = positions) => new V().fromBufferAttribute(a, i);
  function ring(j) {
    const p = new V();
    for (let i = 0; i < 8; i++) p.add(point(j * 8 + i));
    return p.multiplyScalar(0.125);
  }
  const rest = Array.from({ length: 97 }, (_, i) => ring(i));
  const stem = new THREE.CatmullRomCurve3(rest);
  const rise = new THREE.CatmullRomCurve3([
    new V(-0.31, -0.245, -0.47),
    new V(-0.268, 0.153, -0.427),
    new V(-0.186, 0.348, -0.351),
    new V(-0.098, 0.438, -0.282),
    new V(-0.041, 0.453, -0.235),
    rest[0],
  ]);
  // Coordenada longitudinal común a la curva ascendente y al extremo libre.
  function sample(t) {
    const p =
      t < 0 ? rise.getPointAt(Math.max(0, 1 + t * 0.36)) : stem.getPoint(t);
    const j = Math.max(0, t * 96),
      lo = Math.min(95, Math.floor(j));
    let motion = moves.map((_, i) => {
      const attr = original.attributes["delta" + (i + 1)];
      return point(8 * lo, attr).lerp(point(8 * (lo + 1), attr), j - lo);
    });
    return { p, motion };
  }
  function basis(t) {
    const T = sample(Math.min(1, t + 0.004))
      .p.sub(sample(Math.max(-2.7777, t - 0.004)).p)
      .normalize();
    const X = new V(1, 0.083 + 0.173 * sin(t * 3), 0.08);
    X.addScaledVector(T, -X.dot(T))
      .normalize()
      .applyAxisAngle(T, 0.21 * sin(t * 4.3) - 0.19);
    return [T, X, X.clone().cross(T).normalize()];
  }
  function put(p, motion, u, v, t, id, shade) {
    verts.push(...p.toArray());
    uv.push(u, v);
    info.push(t, id, shade);
    motion.forEach((d, i) => moves[i].push(d.x, d.y, d.z));
  }
  function join(i, j, w) {
    if (i && j) {
      const k = verts.length / 3 - 1;
      tri.push(k - w - 1, k - 1, k, k - w - 1, k, k - w);
    }
  }
  for (let i = 0; i <= 260; i++) {
    const t = i < 140 ? (i / 140 - 1) / 0.36 : (i - 140) / 120;
    const { p, motion } = sample(t),
      [, X, Y] = basis(t),
      r = 0.00036 + 0.0012 * (1 - t) + 0.00042 * Math.max(0, -t);
    for (let j = 0; j <= 8; j++) {
      const a = (j * PI) / 4;
      put(
        p
          .clone()
          .addScaledVector(X, r * cos(a))
          .addScaledVector(Y, r * sin(a)),
        motion,
        0,
        0,
        t,
        -1,
        0.72,
      );
      join(i, j, 9);
    }
  }
  // La inserción alterna a ambos lados. La longitud, el giro y la
  // curvatura varían a medida que se estrecha la punta.
  for (let i = 0; i < 32; i++)
    for (let side of [-1, 1]) {
      const id = i * 2 + (side > 0 ? 1 : 0),
        phase = id * 2.399;
      const t =
        -0.692 + i * 0.05365 + (side > 0 ? 0.013 : 0) + 0.004 * sin(phase);
      const { p, motion } = sample(t),
        [T, X, Y] = basis(t);
      const full =
        (0.04 + 0.96 * smooth(t, -0.71, -0.146)) *
        (1 - 0.9 * pow(Math.max(0, t), 2.12));
      const span = 0.113 * full * (0.94 + 0.09 * sin(phase * 3) + 0.038 * side);
      const width =
        0.0092 * (0.4 + 0.6 * full) * (0.93 + 0.14 * cos(phase * 4.1));
      const shade =
        (0.71 + 0.29 * cos(phase)) * (0.46 + 0.54 * smooth(t, -0.48, -0.02));
      const outward = X.clone()
        .multiplyScalar(side)
        .addScaledVector(T, 0.16 + 0.29 * t + 0.142 * cos(phase))
        .normalize();
      const across = T.clone()
        .addScaledVector(outward, -T.dot(outward))
        .normalize();
      const N = outward.clone().cross(across).normalize().multiplyScalar(side);
      for (let k = 0; k <= 40; k++) {
        const u = k / 40,
          h = sin(PI * u),
          tip = u * u;
        const center = p
          .clone()
          .addScaledVector(outward, u * span)
          .addScaledVector(
            T,
            span * (0.11 * tip - 0.087 * h + 0.021 * sin(6 * u + phase) * u),
          )
          .addScaledVector(
            N,
            span * (0.092 * h + 0.047 * u * sin(phase + u * 3.1) - 0.086 * tip),
          );
        center.y +=
          span * (0.06 * h - 0.172 * tip + 0.044 * u * cos(3.2 * phase));
        const tilt =
          0.23 * sin(phase * 2) +
          0.37 * u * sin(phase + 2.35 * u) +
          side * 0.22;
        const cross = across.clone().applyAxisAngle(outward, tilt);
        const normal = N.clone().applyAxisAngle(outward, tilt);
        const w =
          width *
          (0.33 + 0.67 * smooth(u, 0, 0.125)) *
          pow(1 - u, 0.61) *
          (0.94 + 0.33 * sin(u * PI));
        for (let q = 0; q <= 6; q++) {
          const v = q / 3 - 1,
            a = Math.abs(v),
            teeth = sin(79 * u + phase + v * 1.4);
          const pt = center
            .clone()
            .addScaledVector(cross, w * v * (1 + 0.072 * teeth))
            .addScaledVector(
              normal,
              w *
                (0.28 * a -
                  0.39 * v * v +
                  0.09 * teeth * a -
                  0.054 * cos(v * PI)),
            );
          const bend = motion.map((d, j) =>
            d
              .clone()
              .addScaledVector(normal, 0.016 * tip * full * sin(phase + j * 2)),
          );
          put(pt, bend, u, v, t, id, shade);
          join(k, q, 7);
        }
      }
    }
  const g = new THREE.BufferGeometry();
  for (const [key, arr, n] of [
    ["position", verts, 3],
    ["uv", uv, 2],
    ["blade", info, 3],
    ...moves.map((a, i) => ["delta" + (i + 1), a, 3]),
  ])
    g.setAttribute(key, new THREE.Float32BufferAttribute(arr, n));
  g.setIndex(tri);
  g.computeVertexNormals();
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: { flow },
    vertexShader: `
   attribute vec3 delta1,delta2,delta3,blade;
   uniform vec4 flow[2];
   varying vec3 data,N,P;varying vec2 st;
   ${wind}
   void main(){
     vec3 d=sway(flow[0],flow[1],delta1,delta2,delta3)*${amplitud};
     P=(modelMatrix*vec4(position+d,1.)).xyz;data=blade;st=uv;
     N=normal+vec3(-d.z,d.x,-d.y)*4.;
     gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
   }`,
    fragmentShader: `
   varying vec3 data,N,P;varying vec2 st;
   void main(){
     vec3 V=normalize(cameraPosition-P),n=normalize(N),L=normalize(vec3(-.56,.76,.34));
     if(dot(n,V)<0.)n=-n;
     float t=data.x,id=data.y,u=st.x,a=abs(st.y);
     float slope=dot(n,L),front=max(0.,slope),back=max(0.,-slope);
     float gap=sin(43.*P.x+28.*P.z+3.*sin(P.y*24.))+.56*cos(71.*P.y-26.*P.x);
     float sun=.12+.88*smoothstep(-.53,.73,gap);
     float reach=smoothstep(-1.7,-.13,t)*(.41+.59*smoothstep(.24,.41,P.y));
     float wax=pow(max(0.,dot(n,normalize(V+L))),38.);
     float tone=.5+.37*sin(id*2.41+u*3.)+.13*sin(64.*u+id+st.y*2.);
     float line=1.-smoothstep(.018,.067+fwidth(st.y)*.65,a);
     float veins=sin(104.*u-5.*a+id+sin(14.*u));
     float rib=pow(max(0.,veins),5.)*(1.-smoothstep(.009,.04,fwidth(u)));
     float edge=smoothstep(.76,1.,a)*(1.-smoothstep(.14,.52,fwidth(st.y)));
     vec3 skin=mix(vec3(.024,.039,.002),vec3(.097,.129,.009),tone);
     skin*=.79+.23*u+.12*rib+.16*line;
     vec3 leaf=skin*(.25+front*.56+sun*(front*1.84+.23))+
       vec3(.28,.34,.028)*sun*back*(1.-.65*line);
     leaf+=vec3(.15,.17,.033)*line*(.22+.33*sun)*(1.-.66*u);
     leaf+=vec3(1.,.84,.49)*sun*(wax*.28+.029*edge+.022*pow(max(0.,1.-dot(n,V)),3.));
     leaf*=mix(.52,1.,data.z)*(.63+.37*smoothstep(.0,.36,u));
     if(id<0.)leaf=mix(vec3(.017,.026,.002),vec3(.22,.23,.046),front*front)*(.4+sun);
     gl_FragColor=vec4(leaf*(.17+.98*reach),1.);
     #include <colorspace_fragment>
   }`,
  });
  const fern = new THREE.Mesh(g, m);
  fern.name = "Helecho";
  return fern;
}
