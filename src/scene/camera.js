const tr = window.gardenText;
// Órbita limitada con el eje en el grabador. El ojo viaja sobre un arco
// y cambia su distancia durante Escuchar. No se desplaza el área de imagen.
export function encuadre(canvas, camera, THREE, enabled, grip = () => 0) {
  const held = new Map(),
    lim = THREE.MathUtils.clamp;
  const current = { z: 0, x: 0, y: 0 },
    target = { ...current };
  const home = new THREE.Vector3(0.286095, 0.588988, 2.330056);
  const aim = new THREE.Vector3(0, 0.124, 0);
  const offset = new THREE.Spherical().setFromVector3(home.clone().sub(aim));
  const orbit = offset.clone();
  let last = 0,
    travel = null,
    apple = 0,
    scrolling = 0,
    trackpad = false;
  canvas.tabIndex = 0;
  canvas.style.touchAction = "none";
  canvas.setAttribute(
    "aria-label",
    tr(
      "Jardín de sombra. Mantené presionado y arrastrá para girar alrededor del grabador. Usá la pinza para el zoom.",
    ),
  );
  function base() {
    return Math.max(1, camera.aspect / 1.935);
  }
  function maxZoom() {
    return Math.max(1.12, Math.min(2.79, 3.51 * camera.aspect) / base());
  }
  function constrain(v) {
    v.z = lim(v.z, 0, 1.04);
    v.x = lim(v.x, -1, 1);
    v.y = lim(v.y, -1, 1);
  }
  function adjust(dx, dy, factor = 1) {
    if (!enabled()) return;
    if (travel) {
      if (dx || dy) travel.xy = true;
      if (factor !== 1) travel.zoom = true;
    }
    target.x += dx / Math.min(350, canvas.clientWidth * 0.39);
    target.y += dy / Math.min(250, canvas.clientHeight * 0.37);
    if (factor > 0 && factor !== 1)
      target.z += Math.log(factor) / Math.log(maxZoom());
    constrain(target);
  }
  function measure() {
    const [a, b] = held.values();
    if (!a) return;
    return b
      ? [(a.x + b.x) * 0.5, (a.y + b.y) * 0.5, Math.hypot(a.x - b.x, a.y - b.y)]
      : [a.x, a.y, 0];
  }
  function begin(e) {
    if (!enabled() || e.button !== 0 || held.size >= 2) return;
    held.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
  }
  function drag(e) {
    if (!held.has(e.pointerId) || !enabled()) return;
    const a = measure();
    held.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const b = measure();
    if (apple) return;
    canvas.classList.add("moving");
    adjust(b[0] - a[0], b[1] - a[1], a[2] > 8 && b[2] > 8 ? b[2] / a[2] : 1);
  }
  function end(e) {
    held.delete(e.pointerId);
    if (!held.size) canvas.classList.remove("moving");
  }
  canvas.addEventListener("pointerdown", begin);
  canvas.addEventListener("pointermove", drag);
  for (const k of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(k, end);
  addEventListener("blur", () => {
    held.clear();
    apple = 0;
    canvas.classList.remove("moving");
  });
  // Safari utiliza GestureEvent para la pinza del trackpad.
  for (const k of ["gesturestart", "gesturechange", "gestureend"])
    canvas.addEventListener(
      k,
      (e) => {
        if (!enabled()) return;
        e.preventDefault();
        if (k === "gestureend") {
          apple = 0;
          return;
        }
        if (apple && e.scale > 0) adjust(0, 0, e.scale / apple);
        apple = e.scale || 1;
      },
      { passive: false },
    );
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!enabled()) return;
      e.preventDefault();
      if (apple) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 320 : 1;
      const dx = e.deltaX * unit,
        dy = e.deltaY * unit;
      if (e.ctrlKey || e.metaKey) {
        adjust(0, 0, Math.exp(-lim(dy, -95, 95) * 0.009));
        return;
      }
      // Mantener el mismo gesto durante toda la inercia del trackpad.
      const t = performance.now();
      if (!scrolling || t - scrolling > 180)
        trackpad =
          !e.deltaMode &&
          (Math.abs(dx) > 0 || Math.abs(dy) < 65 || !Number.isInteger(dy));
      if (dx || e.shiftKey) trackpad = true;
      scrolling = t;
      if (trackpad) {
        adjust(-(e.shiftKey && !dx ? dy : dx), e.shiftKey ? 0 : -dy);
      } else adjust(0, 0, Math.exp(-lim(dy, -180, 180) * 0.0022));
    },
    { passive: false },
  );
  function reset() {
    if (travel) travel.xy = travel.zoom = true;
    Object.assign(target, { z: 0, x: 0, y: 0 });
  }
  addEventListener("keydown", (e) => {
    if (
      !enabled() ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.target.closest?.("input,textarea,select,[contenteditable=true]")
    )
      return;
    const w = Math.min(350, canvas.clientWidth * 0.39) * 0.2,
      h = Math.min(250, canvas.clientHeight * 0.37) * 0.2;
    switch (e.key) {
      case "ArrowLeft":
        adjust(w, 0);
        break;
      case "ArrowRight":
        adjust(-w, 0);
        break;
      case "ArrowUp":
        adjust(0, h);
        break;
      case "ArrowDown":
        adjust(0, -h);
        break;
      case "+":
      case "=":
        adjust(0, 0, 1.15);
        break;
      case "-":
      case "_":
        adjust(0, 0, 1 / 1.15);
        break;
      case "0":
      case "Home":
        reset();
        break;
      default:
        return;
    }
    e.preventDefault();
  });
  function paint() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!(w * h)) return;
    camera.aspect = w / h;
    constrain(current);
    const z = Math.min(1, current.z);
    orbit.theta = offset.theta + 0.035 * z - current.x * (0.3 + 0.05 * z);
    const pitch =
      Math.PI / 2 -
      offset.phi +
      0.105 * z +
      current.y * (current.y < 0 ? 0.054 + 0.096 * z : 0.106 + 0.045 * z);
    orbit.phi = Math.PI / 2 - pitch;
    const scale = Math.pow(maxZoom(), current.z);
    orbit.radius =
      (offset.radius * (1 + 0.1 * (1 - z))) / Math.pow(scale, 0.64);
    aim.y =
      0.136 -
      0.078 * z +
      0.022 * grip() * THREE.MathUtils.smoothstep(z, 0.54, 1);
    camera.position.setFromSpherical(orbit).add(aim);
    camera.lookAt(aim);
    camera.fov = 24.15;
    camera.zoom = base() * Math.pow(scale, 0.36);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }
  function step(now) {
    const k = 1 - Math.exp(-Math.min(200, Math.max(0, now - last)) / 51);
    last = now;
    constrain(target);
    for (const key of ["x", "y", "z"]) {
      let v = target[key] - current[key];
      current[key] += Math.abs(v) < 0.00001 ? v : v * k;
    }
    paint();
  }
  return {
    paint,
    current,
    target,
    reset,
    step,
    begin() {
      travel = { xy: false, zoom: false };
      Object.assign(target, current);
    },
    move(from, z, t, now) {
      if (!travel) return;
      if (!travel.xy) {
        target.x = current.x = from.x * (1 - t);
        target.y = current.y = from.y * (1 - t);
      }
      if (!travel.zoom) target.z = current.z = from.z * (1 - t) + z * t;
      if (t === 1) travel = null;
      step(now);
    },
  };
}
