export function jardinSonoro(src) {
  const el = new Audio();
  const quiet = 0.12,
    underMusic = 0.06;
  let muted = false,
    playing = false,
    pending = false,
    fade,
    attempt = 0;
  let ctx, gain;
  el.preload = "auto";
  el.loop = true;
  el.playsInline = true;
  // Preparar la atenuación antes del primer play, incluso en móviles
  // que dejan el volumen del elemento de audio fijo en 1.
  try {
    el.volume = quiet;
  } catch {}
  if (Math.abs(el.volume - quiet) > 0.001) {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      gain = ctx.createGain();
      gain.gain.value = quiet;
      ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination);
    } catch {
      // Si no podemos limitar el nivel, evitar una reproducción a volumen pleno.
      return {
        start() {},
        element: el,
        duck() {},
        toggle() {
          return false;
        },
      };
    }
  }
  el.src = src;
  function syncState() {
    if (muted || document.hidden) return;
    const audible =
      !el.paused && el.readyState >= 2 && (!ctx || ctx.state === "running");
    document.body.dataset.ambiente = audible ? "activo" : "pendiente";
  }
  ctx?.addEventListener("statechange", syncState);
  function volume() {
    clearInterval(fade);
    const level = playing ? underMusic : quiet;
    if (gain) {
      gain.gain.setTargetAtTime(level, ctx.currentTime, 0.2);
      return;
    }
    fade = setInterval(() => {
      const delta = level - el.volume;
      if (Math.abs(delta) < 0.001) {
        el.volume = level;
        clearInterval(fade);
      } else el.volume = Math.min(quiet, el.volume + delta * 0.2);
    }, 46);
  }
  // Se intenta al abrir. Un bloqueo de reproducción automática no es un
  // error del usuario y se puede resolver en el siguiente gesto normal.
  function start() {
    if (muted || document.hidden) return;
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    if (!el.paused || pending) return;
    const id = ++attempt;
    pending = true;
    function failed() {
      if (id !== attempt) return;
      pending = false;
      document.body.dataset.ambiente = "pendiente";
    }
    try {
      Promise.resolve(el.play()).then(() => {
        if (attempt === id) {
          pending = false;
          syncState();
        }
      }, failed);
    } catch {
      failed();
    }
  }
  el.addEventListener("playing", () => {
    if (muted || document.hidden) {
      pause();
      return;
    }
    syncState();
  });
  function pause() {
    ++attempt;
    pending = false;
    el.pause();
    document.body.dataset.ambiente = muted ? "silencio" : "pausa";
  }
  document.addEventListener("visibilitychange", () =>
    document.hidden ? pause() : start(),
  );
  addEventListener("pagehide", pause);
  addEventListener("pageshow", start);
  for (const name of ["pointerdown", "pointerup", "touchend", "click"])
    addEventListener(name, start, { capture: true, passive: true });
  addEventListener(
    "keydown",
    (e) => {
      if (
        e.target.closest?.("input") ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.repeat
      )
        return;
      if (e.key.toLowerCase() === "m") toggle();
      else start();
    },
    true,
  );
  function toggle() {
    muted = !muted;
    if (muted) pause();
    else start();
    return !muted;
  }
  start();
  return {
    start,
    element: el,
    duck(on) {
      playing = on;
      volume();
    },
    toggle,
  };
}
