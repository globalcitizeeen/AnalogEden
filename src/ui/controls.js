const tr = window.gardenText;
// Coordenadas CSS, independientes de la densidad de píxeles. Se actualizan con la cámara.
import * as THREE from "three";
const captions = [
  tr("Expulsar"),
  tr("Avanzar"),
  tr("Rebobinar"),
  tr("Reproducir"),
  tr("Detener"),
  tr("REC · Simulación"),
];
const grip = "manija",
  lid = "tapa",
  file = "casete",
  entry = "entrar";
export function wireDeck({ canvas, camera, read, perform }) {
  const ray = new THREE.Raycaster(),
    ndc = new THREE.Vector2();
  const status = document.getElementById("deckAnnouncement");
  let gesture = null;
  const pointers = new Set();
  function project(obj, x, y, z, r) {
    const p = new THREE.Vector3(x, y, z)
      .applyMatrix4(obj.matrixWorld)
      .project(camera);
    return {
      x: r.left + ((1 + p.x) * r.width) / 2,
      y: r.top + ((1 - p.y) * r.height) / 2,
    };
  }
  function pick(ev) {
    const { model, handle, keys, open, phase } = read();
    if (!model || !["reproductor", "jardin"].includes(phase)) return null;
    const r = canvas.getBoundingClientRect(),
      x = ev.clientX,
      y = ev.clientY;
    const finger = ev.pointerType !== "mouse";
    const v = (obj, a, b, c) => project(obj, a, b, c, r);
    ndc.set((2 * (x - r.left)) / r.width - 1, 1 - (2 * (y - r.top)) / r.height);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(model, true)[0];
    let direct = null;
    for (let o = hit?.object; o; o = o.parent) {
      const k = keys.indexOf(o);
      if (k !== -1) return k;
      if (o === handle) return grip;
      if (o.name === "Casete") {
        direct = open ? file : lid;
        break;
      }
      if (
        /Bisagra de la puerta|Acrílico|Marco del compartimento|Mecanismo/.test(
          o.name,
        )
      )
        direct = lid;
    }
    // Rellenar los huecos entre teclas con la tecla más cercana. Dar prioridad
    // a la propia geometría y limitar la extensión detrás de la fila.
    if (camera.position.z > 0.08) {
      const centers = keys.map((node, i) =>
        v(node, -57.75 + 23.5 * i, 185, -16),
      );
      const [a, b] = centers,
        step = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / step,
        uy = (b.y - a.y) / step;
      let closest = null,
        best = Infinity;
      for (const [i, p] of centers.entries()) {
        const dx = x - p.x,
          dy = y - p.y;
        const along = Math.abs(dx * ux + dy * uy),
          across = -dx * uy + dy * ux;
        const half = Math.max(
          step * 0.55,
          Math.min(step * 0.83, finger ? 22 : 9),
        );
        const top = Math.max(
          step * 0.38,
          Math.min(step * 0.6, finger ? 15 : 5),
        );
        const bottom = Math.max(
          step * 0.41,
          Math.min(step * 0.86, finger ? 24 : 8),
        );
        const score = along * along + across * across * 0.32;
        if (
          along <= half &&
          across >= -top &&
          across <= bottom &&
          score < best
        ) {
          best = score;
          closest = i;
        }
      }
      const rail = v(handle, 0, 183, -43);
      const row = centers[2];
      const above = (x - row.x) * -uy + (y - row.y) * ux;
      if (
        !read().up &&
        above < -step * 0.31 &&
        Math.abs(x - rail.x) < step * 3.55 &&
        y < rail.y + 4 + (x - rail.x) * uy &&
        y > rail.y - (finger ? 23 : 13) + (x - rail.x) * uy
      )
        return grip;
      if (closest !== null && direct === null) return closest;
      if (direct !== null) return direct;
      const line = (a, b, margin) => {
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const f = THREE.MathUtils.clamp(
          ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1),
          0,
          1,
        );
        return Math.hypot(x - a.x - f * dx, y - a.y - f * dy) < margin;
      };
      const h = (x, y) => v(handle, x, y, -43);
      const pad = Math.min(finger ? 23 : 12, Math.max(7, step * 0.85));
      if (line(h(-87, 182), h(87, 182), pad)) return grip;
      for (const sign of [-1, 1]) {
        const shoulder = h(sign * 91, 177),
          side = h(sign * 104, 155);
        if (
          line(shoulder, side, pad) ||
          line(side, h(sign * 105, 101), pad * 0.87)
        )
          return grip;
      }
    }
    if (direct !== null) return direct;
    return hit && phase === "jardin" ? entry : null;
  }
  function caption(part) {
    return typeof part === "number"
      ? captions[part]
      : part === grip
        ? read().up
          ? tr("Bajar manija")
          : tr("Levantar manija")
        : part === entry
          ? tr("Escuchar")
          : part === file
            ? tr("Elegir archivo")
            : read().open
              ? tr("Cerrar tapa")
              : tr("Abrir tapa");
  }
  function hide() {
    canvas.style.cursor = "grab";
  }
  function cancel() {
    gesture = null;
    hide();
  }
  canvas.addEventListener("pointerdown", (e) => {
    pointers.add(e.pointerId);
    if (pointers.size > 1 || !e.isPrimary || e.button !== 0) {
      cancel();
      return;
    }
    const part = pick(e);
    gesture = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      part,
      phase: read().phase,
      limit: e.pointerType === "mouse" ? 5 : 12,
    };
    try {
      if (!canvas.hasPointerCapture(e.pointerId))
        canvas.setPointerCapture(e.pointerId);
    } catch {}
  });
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (pointers.size) {
        if (gesture && gesture.id === e.pointerId) {
          const g = gesture;
          if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > g.limit) {
            cancel();
            return;
          }
          // Un pequeño temblor del dedo no debe rotar la cámara.
          if (g.part !== null) e.stopImmediatePropagation();
        }
        return;
      }
      if (e.pointerType !== "mouse" || e.buttons) return;
      const part = pick(e);
      if (part === null) {
        hide();
        return;
      }

      canvas.style.cursor = "pointer";
    },
    true,
  );
  canvas.addEventListener("pointerup", (e) => {
    pointers.delete(e.pointerId);
    const g = gesture;
    gesture = null;
    if (
      !g ||
      g.id !== e.pointerId ||
      g.phase !== read().phase ||
      g.part === null ||
      Math.hypot(e.clientX - g.x, e.clientY - g.y) > g.limit
    ) {
      hide();
      return;
    }
    status.textContent = caption(g.part);
    perform(g.part);
    canvas.style.cursor = e.pointerType === "mouse" ? "pointer" : "grab";
  });
  function lost(e) {
    pointers.delete(e.pointerId);
    if (gesture?.id === e.pointerId) cancel();
  }
  canvas.addEventListener("pointercancel", lost);
  canvas.addEventListener("lostpointercapture", lost);
  canvas.addEventListener("pointerleave", () => {
    if (!pointers.size) hide();
  });
  canvas.addEventListener("wheel", cancel, { passive: true });
  window.addEventListener("blur", () => {
    pointers.clear();
    cancel();
  });
  return { changed: cancel };
}
