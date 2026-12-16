import * as THREE from "three";

// Relieve en coordenadas del jardín. Una sola malla para el tapiz, los
// brotes y las matitas. La semilla fija mantiene el detalle entre visitas.
export function musgo(root, lift) {
  let seed = 317;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const { sin, cos, floor, max, min, pow } = Math;
  const smooth = THREE.MathUtils.smoothstep;
  const table = Float32Array.from({ length: 65536 }, () => random() - 0.5);
  function noise(x, y) {
    let i = floor(x),
      j = floor(y),
      u = x - i,
      v = y - j;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    const a = (i + j * 257) & 65535;
    return (
      (1 - v) * (table[a] * (1 - u) + table[(a + 1) & 65535] * u) +
      v * (table[(a + 257) & 65535] * (1 - u) + table[(a + 258) & 65535] * u)
    );
  }
  function height(x, z, r) {
    const puff =
      0.4 * noise(11 * x, 11 * z) +
      0.31 * noise(21 * x, 21 * z) +
      0.18 * noise(39 * x, 39 * z) +
      0.08 * noise(74 * x, 74 * z) +
      0.04 * noise(x * 149, z * 149);
    const mound = 0.5 + 0.5 * sin(36 * x + 14 * z + 3 * noise(23 * x, 23 * z));
    const width =
      0.493 + 0.087 * noise(9 * x, 9 * z) + 0.013 * sin(x * 39 + z * 10);
    const edge = 1 - smooth(r, width - 0.154, width + 0.059);
    return (
      -0.223 +
      edge *
        (0.047 + 0.012 * mound + 0.078 * puff - 0.008 * smooth(x, 0.04, 0.31)) *
        smooth(z, -0.11, 0.05)
    );
  }
  // Sol rasante desde la izquierda, con claros entre las hojas.
  function light(x, z, r, h) {
    const slope = (height(x - 0.005, z - 0.003, r) - h) * 132;
    const clear =
      0.16 +
      0.84 *
        smooth(
          0.63 * noise(x * 10, z * 11) +
            0.35 * noise(30 * x, 30 * z) +
            0.19 * sin(37 * x - 43 * z),
          -0.19,
          0.26,
        );
    const ao =
      (0.36 + 0.64 * smooth(r, 0.321, 0.358)) *
      (0.79 + 0.21 * sin(139 * x + 68 * z + noise(x * 56, z * 56) * 4));
    return (
      ao *
      (0.11 + clear * (0.13 + 1.85 * pow(max(0, min(1, 0.63 - slope)), 2.5))) *
      (0.6 + 0.4 * smooth(h, -0.217, -0.163))
    );
  }
  const xyz = [],
    rgb = [],
    tri = [];
  function vertex(x, y, z, b, g = 1) {
    xyz.push(x, y, z);
    rgb.push(
      0.164 * b,
      0.183 * b * g,
      0.009 * b,
      smooth(y, -0.206, -0.175) * (0.65 + 0.35 * smooth(z, 0.06, 0.275)),
    );
    return xyz.length / 3 - 1;
  }
  const cols = 292,
    rows = 47;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const a = -2.06 + (4.12 * i) / cols,
        r = 0.306 + (0.258 * j) / rows;
      const x = r * sin(a),
        z = r * cos(a),
        h = height(x, z, r);
      const k = vertex(
        x,
        h,
        z,
        light(x, z, r, h) * (0.14 + 0.52 * random()),
        0.97 + 0.17 * noise(x * 88, z * 88),
      );
      if (j && i)
        tri.push(k - cols - 2, k - 1, k, k - cols - 2, k, k - cols - 1);
    }
  // Los filamentos se agrupan en pequeños penachos con puntas traslúcidas.
  for (let j = 0; j < 21500; j++) {
    const a = -1.84 + 3.68 * random(),
      r = 0.324 + 0.207 * random();
    const x = r * sin(a),
      z = r * cos(a),
      h = height(x, z, r);
    if (h < -0.219) continue;
    const lux = light(x, z, r, h) * (0.41 + random() * 1.26),
      s = 0.003 + 0.0055 * random() + 0.002 * noise(x * 75, z * 75);
    const green = 0.92 + 0.26 * random();
    for (let k = 0; k < 3; k++) {
      const t = random() * 6.28,
        l = s * (0.7 + 0.7 * random()),
        w = 0.00075 + 0.00068 * random();
      const dx = cos(t) * w,
        dz = sin(t) * w;
      const id = vertex(x - dx, h - 0.001, z - dz, lux * 0.23, green);
      vertex(x + dx, h - 0.001, z + dz, lux * 0.25, green);
      vertex(
        x + l * 0.68 * sin(t),
        h + l,
        z - l * 0.68 * cos(t),
        lux * (1.13 + 1.88 * random()),
        green,
      );
      tri.push(id, id + 1, id + 2);
    }
  }
  // Hojitas redondas, de nervadura elevada, en los huecos del musgo.
  for (const [angle, spread, count] of [
    [-0.91, 0.23, 24],
    [-0.42, 0.13, 8],
    [0.65, 0.26, 33],
    [1.35, 0.15, 12],
  ]) {
    for (let j = 0; j < count; j++) {
      const a = angle + (random() - 0.5) * spread * 2,
        r = 0.341 + random() * 0.049;
      const x = r * sin(a),
        z = r * cos(a),
        y = height(x, z, r);
      if (y < -0.199) continue;
      const scale = 0.68 + random() * 0.88;
      for (let k = 0; k < 4; k++) {
        const t = k * 1.57 + random(),
          dx = sin(t),
          dz = cos(t),
          length = scale * (0.017 + 0.018 * random());
        const rise = 0.012 + random() * 0.024,
          shade = (0.32 + random() * 0.87) * (0.21 + 0.77 * light(x, z, r, y)),
          green = 1.11 + random() * 0.3;
        for (let i = 0; i <= 8; i++) {
          const u = i / 8,
            w =
              length *
              0.34 *
              Math.sqrt(max(0, 1 - (2 * u - 1) ** 2)) *
              (0.26 + u);
          const bend = rise * (1 - (1 - u) ** 2) - length * 0.31 * u ** 3;
          for (let q = -1; q <= 1; q++) {
            const idx = vertex(
              x + dx * u * length + dz * w * q,
              y - 0.002 + bend - 0.19 * w * Math.abs(q),
              z + dz * u * length - dx * w * q,
              (0.18 + 0.72 * u) *
                shade *
                (q === 0 ? 1.15 : q === 1 ? 0.68 : 0.43),
              green,
            );
            if (i && q > -1)
              tri.push(idx - 4, idx - 1, idx, idx - 4, idx, idx - 3);
          }
        }
      }
    }
  }
  // Cojines trepadores. Las raíces nacen dentro de la roca y se funden
  // con el tapiz horizontal. El perfil sirve también para la oclusión.
  const arc = 1.78,
    N = 512;
  const contact = new Uint8Array(N * 4);
  const bump = (x) => Math.exp(-x * x);
  function bank(a) {
    const x = 0.325 * sin(a),
      z = 0.325 * cos(a);
    const clumps =
      0.046 * bump((a + 0.91) / 0.24) +
      0.028 * bump((a + 0.43) / 0.13) +
      0.014 * bump((a + 0.063) / 0.12) +
      0.052 * bump((a - 0.63) / 0.29) +
      0.028 * bump((a - 1.32) / 0.16);
    return (
      Math.max(-0.193, height(x, z, 0.325) - 0.004) +
      clumps * (0.69 + 0.64 * noise(26 * x, 26 * z)) +
      0.003 +
      0.014 * noise(a * 34, 7) +
      0.004 * sin(51 * a)
    );
  }
  for (let i = 0; i < N; i++) {
    const a = arc * ((2 * i) / (N - 1) - 1);
    contact[4 * i] = Math.round(
      255 * smoothClamp((bank(a) + lift + 0.2) / 0.17),
    );
    contact[4 * i + 3] = 255;
  }
  function smoothClamp(t) {
    return Math.min(1, Math.max(0, t));
  }
  const contactMap = new THREE.DataTexture(contact, N, 1);
  contactMap.magFilter = contactMap.minFilter = THREE.LinearFilter;
  contactMap.needsUpdate = true;
  for (let j = 0; j <= 17; j++) {
    for (let i = 0; i < N; i++) {
      const a = arc * ((2 * i) / (N - 1) - 1),
        u = j / 17,
        dx = sin(a),
        dz = cos(a);
      const crest = bank(a);
      const width =
        0.017 +
        0.021 * smooth(crest, -0.179, -0.123) +
        0.008 * noise(23 * a, 2);
      const r = 0.32 + u * width;
      const h = height(r * dx, r * dz, r);
      const y =
        crest +
        (h - crest - 0.008) * Math.pow(u, 1.86) +
        0.006 * noise(a * 54, j * 0.48);
      const patch = smooth(
        noise(a * 12, j * 0.29) + 0.2 * sin(28 * a + j * 0.27),
        -0.24,
        0.34,
      );
      const lux =
        (0.41 + 0.57 * smooth(-dx, -0.64, 0.71)) *
        (0.37 + 0.18 * random() + 1.29 * patch * patch);
      const k = vertex(r * dx, y, r * dz, lux * (0.16 + 0.35 * random()), 1.17);
      if (j && i) tri.push(k - N - 1, k - 1, k, k - N - 1, k, k - N);
    }
  }
  // El pelo corto brota directamente de los vértices de la nueva superficie.
  const first = xyz.length / 3 - 18 * N;
  for (let i = 0; i < 8200; i++) {
    const k = first + Math.floor((0.15 + 0.77 * random()) * 18 * N);
    const x = xyz[k * 3],
      h = xyz[k * 3 + 1],
      z = xyz[k * 3 + 2];
    if (h < -0.193 || Math.hypot(x, z) < 0.325) continue;
    const s = 0.003 + 0.005 * random(),
      lux = rgb[k * 4] * 12.8;
    const green = 0.99 + 0.29 * random(),
      w = 0.0012;
    for (let j = 0; j < 3; j++) {
      const t = random() * 6.283,
        dx = cos(t),
        dz = sin(t);
      const n = vertex(x - dx * w, h - 0.001, z - dz * w, lux * 0.3, green);
      vertex(x + dx * w, h - 0.001, z + dz * w, lux * 0.3, green);
      vertex(
        x - dz * s * 0.63,
        h + s * (0.68 + 0.55 * random()),
        z + dx * s * 0.63,
        lux * (0.9 + 1.58 * random()),
        green,
      );
      tri.push(n, n + 1, n + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(rgb, 4));
  geo.setIndex(tri);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  mat.forceSinglePass = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Musgo y brotes al pie del travertino";
  root.add(mesh);
  return contactMap;
}
