import * as THREE from "three";

// El reloj de la escena recorre 2π en 12 s. Los armónicos enteros
// cierran juntos tras 84 s, sin saltos de posición ni de velocidad.
export const ciclo = 14 * Math.PI;
const modes = [
  // oscilaciones, intensidad, fase
  [3, 0.096, -0.8],
  [8, 0.39, 0.05],
  [12, 0.248, -0.37],
  [17, 0.172, -0.6],
  [23, 0.109, -1.13],
  [39, 0.068, -1.35],
  [61, 0.037, -1.9],
  [87, 0.016, 0.45],
];
// Coordenada x en metros, frecuencia natural en Hz, amortiguación,
// demora hasta la punta en segundos y amplitud de la respuesta.
const species = {
  Filodendro: [-0.55, 0.36, 0.74, 0.33, 1.05],
  Helecho: [0.01, 0.85, 0.52, 0.18, 1.01],
  Monstera: [0.524, 0.31, 0.78, 0.37, 1.31],
  "Monstera trasera": [0.45, 0.43, 0.71, 0.29, 0.91],
  "Borde izquierdo": [-0.734, 0.54, 0.72, 0.24, 1.18],
  "Borde derecho": [0.846, 0.46, 0.76, 0.3, 1.16],
  Rayada: [-0.42, 0.72, 0.64, 0.19, 0.89],
  PrimerPlano: [-0.69, 0.57, 0.64, 0.29, 1.07],
  Sotobosque: [0.56, 0.64, 0.72, 0.21, 0.93],
  PrimerPlanoDerecho: [0.865, 0.48, 0.68, 0.33, 1.04],
};

// Respuesta estacionaria de un oscilador amortiguado a cada componente
// del viento. El frente viaja de izquierda a derecha a 0,69 m/s.
// No se integra por fotograma: dos pantallas muestrean la misma trayectoria.
function oscillator([x, hz, damping, delay, gain], tip) {
  const waves = modes.map(([n, a, phase]) => {
    const omega = (n * Math.PI) / 42,
      ratio = n / (84 * hz);
    const spring = 1 - ratio * ratio,
      drag = 2 * damping * ratio;
    const lag =
      omega * ((x + 0.75) / 0.69 + delay * tip - 0.5) +
      Math.atan2(drag, spring);
    return {
      rate: n / 7,
      omega,
      offset: phase - lag,
      amplitude: a / Math.hypot(spring, drag),
    };
  });
  const out = new THREE.Vector4();
  function update(t) {
    let bend = 0,
      speed = 0,
      flutter = 0;
    for (const m of waves) {
      const u = m.rate * t + m.offset;
      const displacement = m.amplitude * Math.sin(u);
      bend += displacement;
      speed += m.amplitude * m.omega * Math.cos(u);
      if (m.omega > 2.5) flutter += displacement;
    }
    // Las tres primeras componentes ponderan las poses de Blender.
    // La última se reserva para los extremos ligeros y las pinnas.
    out.set(
      gain * (0.23 + 0.83 * bend),
      0.29 - 0.34 * speed,
      0.15 + 0.23 * speed,
      0.42 * speed + 2.15 * flutter,
    );
  }
  return { out, update };
}

export function crearBrisa() {
  const plants = {},
    oscillators = [];
  for (const [name, profile] of Object.entries(species)) {
    const base = oscillator(profile, 0),
      tip = oscillator(profile, 1);
    plants[name] = { value: [base.out, tip.out] };
    oscillators.push(base, tip);
  }
  let last = -1;
  return {
    plants,
    update(t) {
      if (t === last) return;
      for (const motion of oscillators) motion.update(t);
      last = t;
    },
  };
}
