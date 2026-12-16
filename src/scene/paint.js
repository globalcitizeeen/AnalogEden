import * as THREE from "three";
// Retain the previous gradient so a second color can interrupt a repaint.
export function createPaint() {
  const flow = {
    past: { value: new Float32Array(64 * 3) },
    progress: { value: 1 },
    edge: { value: 1.12 },
  };
  let flowStart = 0;
  function paintProgress(p) {
    flow.progress.value = p;
    // La esquina superior izquierda empieza cerca de 0,11. La zona
    // difusa ya debe tocarla en el primer fotograma. El final no cambia.
    flow.edge.value = -0.145 + 1.265 * p + 0.232 * (1 - p) ** 2;
  }
  function applyPigment(c, bodyMat, instant = false) {
    const next = new THREE.Color(c.hex);
    if (c.id === "rojo") next.setRGB(0.337, 0.009, 0.012);
    if (bodyMat.color.equals(next)) return;

    if (!instant) {
      const past = flow.past.value,
        count = past.length / 3;
      const from = bodyMat.color;
      for (let i = 0; i < count; i++) {
        const gap = flow.edge.value - i / (count - 1);
        const f =
          flow.progress.value === 1
            ? 1
            : THREE.MathUtils.smoothstep(gap, -0.115, 0.115);
        const k = 3 * i;
        past[k] += f * (from.r - past[k]);
        past[k + 1] += f * (from.g - past[k + 1]);
        past[k + 2] += f * (from.b - past[k + 2]);
      }
    }
    bodyMat.color.copy(next);
    flowStart = performance.now();
    paintProgress(instant ? 1 : 0);
  }
  function updatePigment(now) {
    if (flow.progress.value >= 1) return;
    const t = THREE.MathUtils.clamp((now - flowStart) / 1900, 0, 1);
    paintProgress(0.68 * t + 0.32 * t * t * (3 - 2 * t));
  }
  return { flow, applyPigment, updatePigment, finishPaint: () => paintProgress(1) };
}
