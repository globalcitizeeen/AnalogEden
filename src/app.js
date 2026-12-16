import {
  spotifyRef,
  plain,
  itunes,
  itunesSong,
  spotifyMetadata,
} from "./catalog.js";
import { createPaint } from "./scene/paint.js";
import { mechanism } from "./audio/mechanics.js";
import { createDeck, deckOutput } from "./audio/tape.js";
import { wireDeck } from "./ui/controls.js";
import { lightingMaps, smokedWindow, lens23 } from "./scene/lens.js";
import { prepareShell } from "./scene/optics.js";

import { buildGarden } from "./scene/garden.js";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { encuadre } from "./scene/camera.js";

const tr = window.gardenText;

// Keep the deck, camera and UI on the same playback state.
function startGarden() {
  const ASSETS = window.TNT;
  const ambient = window.gardenAmbient;
  const COLORS = [
    { id: "rojo", name: tr("Rojo"), hex: "#D2302A" },
    { id: "azul", name: tr("Azul"), hex: "#4F93D6" },
    { id: "amarillo", name: tr("Amarillo"), hex: "#F2BF14" },
  ];
  // teclas de izquierda a derecha, como en la unidad real
  const KEYS = ["EJECT", "FF", "REW", "PLAY", "STOP", "RECORD"];
  const DOOR_OPEN = THREE.MathUtils.degToRad(42),
    HANDLE_UP = 44,
    HANDLE_GRIP = 2.2,
    KEY_DOWN = 5;
  const TAPE_V = 47.6; // la cinta corre a 4,76 cm/s
  const R_HUB = 11,
    R_FULL = 24; // radio del cubo y del rollo lleno, en mm (el rollo del modelo mide 25)
  const DEMO_LEN = 180; // la melodía de prueba ocupa 3 minutos de cinta
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let reduce = motion.matches;

  const $ = (id) => document.getElementById(id);
  const stage = $("stage");

  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("takentape-jardin26") || "{}");
  } catch (e) {}

  // ---------- escena
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  // El primer fotograma y los siguientes usan el mismo presupuesto de píxeles.
  // No se reduce la resolución al empezar el recorrido.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
  const controls = { target: new THREE.Vector3() };
  const frame = encuadre(
    renderer.domElement,
    camera,
    THREE,
    () => phase !== "cargando",
    () => st.handle,
  );

  // La etiqueta y el perfil de sonido comparten el identificador de cinta.
  const TAPES = [
    { id: "nueva", name: tr("Nueva"), paper: "#F4EEDF", wear: 0 },
    { id: "usada", name: tr("Usada"), paper: "#EFE6D2", wear: 0.3 },
    { id: "gastada", name: tr("Gastada"), paper: "#E7D9B9", wear: 0.65 },
    { id: "estirada", name: tr("Estirada"), paper: "#DDCBA3", wear: 1 },
  ];
  const tapeOf = (id) => TAPES.find((x) => x.id === id) || TAPES[1];
  // ---------- estado
  const st = {
    door: 0,
    handle: 0,
    eject: 0,
    keys: [0, 0, 0, 0, 0, 0],
    color: "rojo",
    tape: tapeOf(saved.tape).id,
    scene: "jardin",
  };
  const tgt = { door: 0, handle: 0, eject: 0, keys: [0, 0, 0, 0, 0, 0] };
  let model,
    bodyMat,
    hinge,
    handle,
    cass,
    cassRest,
    keyNodes = [],
    keyRest = [],
    handleRest = 0;
  let wheels = [],
    packs = [],
    labelTex = null;
  let mode = "stop",
    demoPos = 0,
    title = "",
    artist = "",
    track = null;
  let autostart = false;
  let changingTape = false,
    closeAfterChange = false;

  // El color sólo depende de la coordenada de barrido. Si cambia la
  // selección, conservar el perfil visible sin esperar al barrido anterior.
  const { flow, applyPigment, updatePigment, finishPaint } = createPaint();
  function setColor(id) {
    const c = COLORS.find((x) => x.id === id) || COLORS[0];
    st.color = c.id;
    document.documentElement.style.setProperty("--body", c.hex);
    for (const b of $("colors").children)
      b.setAttribute("aria-pressed", b.dataset.id === c.id);
    if (bodyMat)
      applyPigment(
        c,
        bodyMat,
        reduce || !model || document.body.dataset.phase === "cargando",
      );
    save();
    drawLabel();
  }
  function save() {
    try {
      localStorage.setItem(
        "takentape-jardin26",
        JSON.stringify({ tape: st.tape, scene: st.scene }),
      );
    } catch (e) {}
  }
  $("colors").innerHTML = COLORS.map(
    (c) =>
      `<button data-id="${c.id}" aria-label="${c.name}" style="--c:${c.hex}"><span></span></button>`,
  ).join("");
  function selectPigment(e) {
    const b = e.target.closest("button[data-id]");
    if (b && !b.disabled && b.dataset.id !== st.color) setColor(b.dataset.id);
  }
  $("colors").addEventListener("pointerdown", (e) => {
    if (e.isPrimary && e.button === 0) selectPigment(e);
  });
  // El clic sigue disponible para teclado y tecnologías de asistencia.
  // Al soltar sobre el mismo color no se vuelve a iniciar el barrido.
  $("colors").addEventListener("click", selectPigment);
  // A restored document skips initialization and can retain a partial sweep.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      setColor("rojo");
      finishPaint();
    }
  });

  // ---------- etiqueta del casete: se dibuja en un canvas; la ventana queda transparente
  const LAB = document.createElement("canvas");
  LAB.width = 1024;
  LAB.height = 555;
  function rrect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function drawLabel() {
    const g = LAB.getContext("2d"),
      W = LAB.width,
      H = LAB.height;
    const body = (COLORS.find((x) => x.id === st.color) || COLORS[0]).hex;
    g.clearRect(0, 0, W, H);
    const T = tapeOf(st.tape),
      wear = T.wear;
    g.fillStyle = T.paper;
    g.fillRect(0, 0, W, H);
    // azar fijo: las manchas no saltan cada vez que se redibuja
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // franjas del color del grabador, abajo, como las etiquetas de los 70
    g.globalAlpha = 1 - wear * 0.35;
    g.fillStyle = body;
    g.fillRect(0, H * 0.8, W, H * 0.07);
    g.globalAlpha = 1;
    g.fillStyle = "#2a2220";
    g.fillRect(0, H * 0.89, W, H * 0.025);
    // renglones
    g.strokeStyle = "#b9ae98";
    g.lineWidth = 2;
    for (const y of [0.2, 0.33]) {
      g.beginPath();
      g.moveTo(W * 0.13, H * y);
      g.lineTo(W * 0.96, H * y);
      g.stroke();
    }
    // lado A
    g.fillStyle = "#2a2220";
    rrect(g, W * 0.035, H * 0.07, W * 0.07, H * 0.2, 10);
    g.fill();
    g.fillStyle = "#EFE6D2";
    g.font = "800 72px Archivo, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("A", W * 0.07, H * 0.175);
    // título a mano, achicado hasta que entre
    g.fillStyle = wear > 0.5 ? "#3d4a80" : "#1f2d6e";
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    function escribir(texto, tamano, y) {
      let size = tamano;
      do {
        g.font = "600 " + size + "px Caveat, cursive";
        size -= 2;
      } while (g.measureText(texto).width > W * 0.81 && size > 38);
      g.fillText(texto, W * 0.14, H * y, W * 0.81);
    }
    if (title) escribir(title, artist ? 86 : 94, artist ? 0.189 : 0.286);
    if (title && artist) escribir(artist, 68, 0.327);
    if (wear > 0) {
      // amarillento en los bordes, manchas de uso y rayones
      const vg = g.createRadialGradient(
        W / 2,
        H / 2,
        H * 0.3,
        W / 2,
        H / 2,
        W * 0.62,
      );
      vg.addColorStop(0, "#a0783000");
      vg.addColorStop(1, `rgba(140,100,40,${0.35 * wear})`);
      g.fillStyle = vg;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < Math.round(9 * wear); i++) {
        const x = rnd() * W,
          y = rnd() * H,
          r = 18 + rnd() * 70 * wear;
        const sg = g.createRadialGradient(x, y, r * 0.2, x, y, r);
        sg.addColorStop(0, `rgba(120,85,35,${0.16 * wear})`);
        sg.addColorStop(0.85, `rgba(120,85,35,${0.1 * wear})`);
        sg.addColorStop(1, "rgba(120,85,35,0)");
        g.fillStyle = sg;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      }
      g.strokeStyle = `rgba(255,255,255,${0.45 * wear})`;
      g.lineWidth = 1.5;
      for (let i = 0; i < Math.round(26 * wear); i++) {
        const x = rnd() * W,
          y = rnd() * H,
          a = rnd() * Math.PI,
          l = 20 + rnd() * 120;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.3);
        g.stroke();
      }
      if (wear >= 1) {
        // esquina despegada
        g.fillStyle = "rgba(60,40,20,.18)";
        g.beginPath();
        g.moveTo(W, 0);
        g.lineTo(W - 70, 0);
        g.lineTo(W, 60);
        g.fill();
      }
    }
    // la ventana: un borde impreso y el hueco transparente (coincide con el corte de la carcasa)
    const wx = W * (13 / 90),
      ww = W * (64 / 90),
      wy = H * (1 - 0.6146),
      wh = H * (0.6146 - 0.2254);
    g.fillStyle = "#2a2220";
    rrect(g, wx - 8, wy - 8, ww + 16, wh + 16, 30);
    g.fill();
    g.globalCompositeOperation = "destination-out";
    rrect(g, wx, wy, ww, wh, 24);
    g.fill();
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#2a2220";
    g.font = "600 26px Archivo, sans-serif";
    g.textAlign = "right";
    g.fillText("C-60   LOW NOISE", W * 0.95, H * 0.965);
    if (labelTex) labelTex.needsUpdate = true;
  }
  document.fonts.load("600 80px Caveat").then(drawLabel, drawLabel);

  // El circuito de la cinta se prepara aparte del ambiente.
  addEventListener(
    "pointerdown",
    () => {
      try {
        audio();
      } catch {}
    },
    { capture: true },
  );
  let ac,
    master,
    mechanics,
    deck = null,
    demo = null;
  function noiseBuf(sec) {
    const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate),
      d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function audio() {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = deckOutput(ac);
      mechanics = mechanism(ac, master);
      deck = createDeck(
        ac,
        master,
        noiseBuf,
        st.tape,
        $("btnSpk").getAttribute("aria-pressed") === "true",
      );
      wire(track);
    }
    if (ac.state === "suspended") ac.resume();
    return ac;
  }
  function setSpeaker(on) {
    $("btnSpk").setAttribute("aria-pressed", on);
    deck?.setSpeaker(on);
  }
  $("btnSpk").addEventListener("click", () =>
    setSpeaker($("btnSpk").getAttribute("aria-pressed") !== "true"),
  );

  // melodía de prueba, cuando no hay tema propio; pasa por la misma cadena de cinta
  function startDemo() {
    stopDemo();
    const out = ac.createGain();
    out.connect(deck.input);
    const seq = [0, 4, 7, 11, 9, 7, 4, 2, 0, 4, 7, 12, 11, 7, 9, 4],
      base = 220;
    let step = Math.floor(demoPos / 0.25),
      next = ac.currentTime + 0.05;
    const start = next - demoPos;
    const sched = () => {
      deck.locate(Math.max(0, ac.currentTime - start), "demo");
      while (next < ac.currentTime + 0.3) {
        const o = ac.createOscillator();
        o.type = "triangle";
        o.frequency.value = base * 2 ** (seq[step % seq.length] / 12);
        const g = ac.createGain();
        g.gain.setValueAtTime(0, next);
        g.gain.linearRampToValueAtTime(0.22, next + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, next + 0.42);
        o.connect(g).connect(out);
        o.start(next);
        o.stop(next + 0.45);
        if (step % 4 === 0) {
          const b = ac.createOscillator();
          b.frequency.value = (base / 2) * 2 ** (seq[step % seq.length] / 12);
          const bg = ac.createGain();
          bg.gain.setValueAtTime(0.26, next);
          bg.gain.exponentialRampToValueAtTime(0.001, next + 1.1);
          b.connect(bg).connect(out);
          b.start(next);
          b.stop(next + 1.2);
        }
        step++;
        next += 0.25;
      }
    };
    sched();
    demo = { out, timer: setInterval(sched, 100) };
  }
  function stopDemo() {
    if (!demo) return;
    clearInterval(demo.timer);
    const d = demo;
    demo = null;
    d.out.gain.setTargetAtTime(0, ac.currentTime, 0.04);
    setTimeout(() => d.out.disconnect(), 400);
  }

  // ---------- transporte
  let rateTimer = null,
    rewTimer = null;
  function rampRate(el, from, to, ms, done) {
    // el motor arranca y frena: el tono sube y baja con la velocidad
    clearInterval(rateTimer);
    const t0 = performance.now();
    el.playbackRate = from;
    rateTimer = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      const inertia = k * k * (3 - 2 * k);
      el.playbackRate = from + (to - from) * inertia;
      if (k >= 1) {
        clearInterval(rateTimer);
        if (done) done();
      }
    }, 16);
  }
  function stopTransport() {
    clearInterval(rateTimer);
    clearInterval(rewTimer);
    deck?.transport("stop");
    stopDemo();
    if (track && !track.el.paused) {
      const el = track.el;
      if (mode === "play" && !reduce)
        rampRate(el, el.playbackRate, 0.42, 230, () => {
          el.pause();
          el.playbackRate = 1;
        });
      else {
        el.pause();
        el.playbackRate = 1;
      }
    }
    mode = "stop";
  }
  function startTransport(m) {
    audio();
    stopTransport();
    clearInterval(rateTimer);
    mode = m;
    deck.transport(m);
    const el = track && track.el;
    if (el && m !== "play" && m !== "ff") {
      el.pause();
      el.playbackRate = 1;
    }
    if (m === "play") {
      if (el) {
        el.volume = 1;
        el.playbackRate = 1;
        el.play().catch(() => {
          if (track?.el === el && el.paused && mode === "play") endOfTape();
        });
        if (!reduce) rampRate(el, 0.89, 1, 295);
      } else startDemo();
    } else if (m === "ff") {
      if (el) {
        el.volume = 0.25;
        el.playbackRate = 6;
        el.play().catch(() => {});
      }
    } else if (m === "rew") {
      rewTimer = setInterval(() => {
        if (el) {
          el.currentTime = Math.max(0, el.currentTime - 1.2);
          if (el.currentTime <= 0) endOfTape();
        } else {
          demoPos = Math.max(0, demoPos - 1.2);
          if (demoPos <= 0) endOfTape();
        }
      }, 200);
    }
  }
  function endOfTape() {
    // al final de la cinta el mecanismo suelta las teclas solo
    stopTransport();
    tgt.keys = [0, 0, 0, 0, 0, 0];
    mechanics.release();
    setState("stop");
  }

  const STATE_NAMES = {
    play: tr("Reproduciendo"),
    rec: tr("Grabando"),
    ff: tr("Avance rápido"),
    rew: tr("Rebobinando"),
    stop: tr("Detenido"),
  };
  // El ambiente tiene su propio elemento y nunca cambia este estado.
  function setState(m) {
    ambient?.duck(m !== "stop");
    $("stName").textContent = STATE_NAMES[m];
    status();
  }
  const fmt = (s) =>
    isFinite(s)
      ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0")
      : "–:––";
  const titleSize = new ResizeObserver(([entry]) => {
    // Una vuelta recorre exactamente una copia, a 28 píxeles por segundo.
    const width =
      entry.borderBoxSize?.[0]?.inlineSize ?? entry.target.offsetWidth;
    if (width > 0) entry.target.style.animationDuration = width / 28 + "s";
  });
  function showSongTitle(name, performer = "") {
    const node = $("songTitle");
    const label = [performer, name]
      .map((x) => String(x || "").trim())
      .filter(Boolean)
      .join(" · ");
    if (node.title === label) return;
    titleSize.disconnect();
    node.title = label;
    node.replaceChildren();
    if (!label) return;
    const windowEl = document.createElement("span");
    windowEl.className = "songWindow";
    const line = document.createElement("span");
    line.className = "songLoop";
    line.textContent = label;
    const copy = document.createElement("span");
    copy.setAttribute("aria-hidden", "true");
    copy.textContent = label;
    line.append(copy);
    windowEl.append(line);
    node.append(windowEl);
    titleSize.observe(line);
  }
  function showTrack() {
    // Apple pide un enlace al tema junto a cada adelanto que suena
    const am = $("amLink");
    am.hidden = !(track && track.url);
    if (!am.hidden) {
      am.href = track.url;
      am.lastChild.textContent = track.name;
    }
    const t = $("track");
    t.textContent = track ? track.name : tr("Melodía de prueba");
  }
  let keyRelease;
  function press(i) {
    autostart = false;
    const name = KEYS[i];
    if (
      tgt.keys[i] &&
      name !== "RECORD" &&
      !(name === "PLAY" && mode === "rec")
    )
      return;
    clearTimeout(keyRelease);
    audio();
    mechanics.press(name);
    if (name === "STOP" || name === "EJECT") {
      tgt.keys = [0, 0, 0, 0, 0, 0];
      tgt.keys[i] = 1;
      keyRelease = setTimeout(() => {
        tgt.keys[i] = 0;
        status();
        mechanics.release();
      }, 180);
      stopTransport();
      setState("stop");
      if (name === "EJECT") {
        setDoor(true);
        tgt.eject = 1;
      }
      return;
    }
    tgt.keys = [0, 0, 0, 0, 0, 0];
    if (name === "RECORD") {
      tgt.keys[5] = 1;
      tgt.keys[3] = 1;
    } // RECORD baja junto con PLAY
    else tgt.keys[i] = 1;
    tgt.eject = 0;
    setDoor(false);
    const m = { PLAY: "play", RECORD: "rec", FF: "ff", REW: "rew" }[name];
    startTransport(m);
    setState(m);
  }
  let doorRate = 7;
  function setDoor(open) {
    doorRate = 7;
    if (!open) tgt.eject = 0;
    if (!!tgt.door === open) return;
    tgt.door = open ? 1 : 0;
    $("btnDoor").setAttribute("aria-pressed", open);
    if (open) mechanics?.unlock();
  }
  function setHandle(up) {
    tgt.handle = up ? 1 : 0;
    $("btnHandle").setAttribute("aria-pressed", up);
  }
  $("btnDoor").addEventListener("click", () => {
    autostart = false;
    if (!tgt.door && mode !== "stop") {
      stopTransport();
      tgt.keys = [0, 0, 0, 0, 0, 0];
      setState("stop");
    }
    setDoor(!tgt.door);
  });

  // ---------- un tema propio: se expulsa el casete, se escribe la etiqueta y vuelve a entrar
  function newTrack(src, name, key) {
    const el = new Audio();
    if (/^https?:/.test(src)) el.crossOrigin = "anonymous"; // sin esto WebAudio recibe silencio
    el.preload = "auto";
    el.src = src;
    el.preservesPitch = false;
    el.mozPreservesPitch = false;
    el.webkitPreservesPitch = false;
    el.addEventListener("ended", () => {
      if (track?.el !== el) return;
      endOfTape();
      if (cursor >= 0 && queue[cursor + 1]) playChoice(cursor + 1);
    });
    el.addEventListener("error", () => {
      if (track?.el === el) {
        endOfTape();
        $("status").textContent = tr("Audio no disponible");
      }
    });
    let advancing = false;
    const sync = () => {
      if (track?.el === el)
        deck?.locate(
          el.currentTime,
          key,
          advancing && !el.paused && !el.seeking,
        );
    };
    for (const event of ["playing", "seeked"]) {
      el.addEventListener(event, () => {
        advancing = true;
        sync();
      });
    }
    for (const event of ["pause", "waiting", "seeking"]) {
      el.addEventListener(event, () => {
        advancing = false;
        sync();
      });
    }
    el.addEventListener("timeupdate", sync);
    return { el, name, wired: false };
  }
  function localTrack(file, name) {
    return newTrack(
      URL.createObjectURL(file),
      name,
      "file:" + file.name + "|" + file.size,
    );
  }
  // el audio entra a la cadena de cinta recién cuando hay AudioContext (después del primer toque)
  function wire(t) {
    if (t && !t.wired && ac && deck) {
      ac.createMediaElementSource(t.el).connect(deck.input);
      t.wired = true;
    }
  }
  // cambia el casete: se expulsa, se reescribe la etiqueta y vuelve a entrar
  function putCassette(t, label, play) {
    showSongTitle(t.label || t.name || label, t.artist);
    if (["acercando", "abrir", "abriendo"].includes(phase)) {
      waitingTape = [t, label, play];
      return;
    }
    autostart = !!play;
    ++songsReq; // Una selección o un archivo local cancela las búsquedas anteriores.
    audio();
    stopTransport();
    tgt.keys = [0, 0, 0, 0, 0, 0];
    setState("stop");
    if (track) {
      track.el.pause();
      if (track.el.src.startsWith("blob:")) URL.revokeObjectURL(track.el.src);
    }
    track = t;
    wire(track);
    if (!changingTape) closeAfterChange = play || !tgt.door;
    changingTape = true;
    setDoor(true);
    // Con movimiento reducido la cinta se asienta sin recorrer la bandeja.
    if (reduce) mechanics.seat();
    else tgt.eject = 1;
    const later = (ms, fn) =>
      setTimeout(
        () => {
          if (track === t) fn();
        },
        reduce ? 0 : ms,
      );
    later(700, () => {
      title = label || "";
      artist = t.artist || "";
      drawLabel();
      showTrack();
      status();
    });
    later(1300, () => {
      tgt.eject = 0;
    });
    later(1900, () => {
      if (closeAfterChange) setDoor(false);
      changingTape = false;
    });
    // elegido desde la lista o un link: cuando el casete vuelve a entrar, arranca solo
    if (play)
      later(2130, () => {
        if (mode === "stop" && autostart) press(KEYS.indexOf("PLAY"));
      });
  }
  function loadFile(file) {
    if (
      !file ||
      !/^audio\/|\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(
        file.type + " " + file.name,
      )
    )
      return;
    queue = [];
    cursor = -1;
    const name =
      file.name
        .replace(/\.[^.]+$/, "")
        .replace(/[_]+/g, " ")
        .trim() || tr("Sin nombre");
    putCassette(localTrack(file, name), name.slice(0, 60));
  }

  // ---------- lista de temas (adelantos de iTunes que corresponden al link de Spotify)
  let songsReq = 0,
    songsTimer = null;
  function resultArt(url) {
    const fallback = () => {
      const tile = document.createElement("i");
      tile.setAttribute("aria-hidden", "true");
      tile.append($("searchMusic").querySelector("svg").cloneNode(true));
      return tile;
    };
    if (!url) return fallback();
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.onerror = () => img.replaceWith(fallback());
    img.src = url;
    return img;
  }
  function renderSongs(list, asAlbum = false) {
    const ul = $("list");
    ul.textContent = "";
    for (const t of list) {
      const li = document.createElement("li"),
        b = document.createElement("button");
      const art = t.artwork && t.artwork["150x150"];
      const img = resultArt(art);
      const txt = document.createElement("span"),
        tt = document.createElement("b"),
        ar = document.createElement("small");
      tt.textContent = t.title;
      ar.textContent = t.user ? t.user.name : "";
      txt.append(tt, ar);
      const du = document.createElement("em");
      du.textContent = fmt(t.duration);
      b.append(img, txt, du);
      b.setAttribute("aria-current", !!(track && track.id === t.id));
      b.addEventListener("click", () => {
        queue = asAlbum ? list : [t];
        playChoice(asAlbum ? list.indexOf(t) : 0);
        toggleSongs(false);
        for (const x of ul.querySelectorAll("button"))
          x.setAttribute("aria-current", x === b);
      });
      li.append(b);
      ul.append(li);
    }
  }
  function setTape(id) {
    st.tape = tapeOf(id).id;
    for (const b of $("tapes").children) {
      b.setAttribute("aria-checked", b.dataset.id === st.tape);
      b.tabIndex = b.dataset.id === st.tape ? 0 : -1;
    }
    save();
    drawLabel();
    deck?.select(st.tape);
  }
  $("tapes").innerHTML = TAPES.map(
    (T) =>
      `<button role="radio" tabindex="${T.id === st.tape ? 0 : -1}" data-id="${T.id}" aria-checked="${T.id === st.tape}">${T.name}</button>`,
  ).join("");
  $("tapes").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) {
      setTape(b.dataset.id);
      toggleCinta(false);
      if (e.detail === 0) $("btnCinta").focus({ preventScroll: true });
    }
  });
  $("tapes").addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      e.key
    ];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const i =
      (TAPES.findIndex((T) => T.id === st.tape) + d + TAPES.length) %
      TAPES.length;
    setTape(TAPES[i].id);
    $("tapes").children[i].focus();
  });
  function toggleCinta(open, keyboard = false) {
    const p = $("cinta"),
      on = open ?? p.hasAttribute("inert");
    if (on) {
      toggleSongs(false);
    }
    p.toggleAttribute("inert", !on);
    $("btnCinta").setAttribute("aria-expanded", on);
    if (on && keyboard) $("tapes").querySelector("[aria-checked=true]").focus();
  }
  $("btnCinta").addEventListener("click", (e) =>
    toggleCinta(undefined, e.detail === 0),
  );
  function toggleSongs(open) {
    const p = $("songs"),
      on = open ?? p.hidden;
    if (on) {
      toggleCinta(false);
    }
    p.hidden = !on;
    $("btnSongs").setAttribute("aria-pressed", on);
    document.body.classList.toggle("picking", on);
    if (!on) p.classList.remove("details");
    if (!on) {
      $("q").blur();
      clearTimeout(songsTimer);
      ++songsReq;
    }
    if (on && phase === "reproductor" && matchMedia("(pointer:fine)").matches)
      $("q").focus({ preventScroll: true });
  }
  $("btnSongs").addEventListener("click", () => toggleSongs());
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const syncKeyboard = () =>
      document.documentElement.style.setProperty(
        "--keyboard",
        Math.max(0, innerHeight - vv.height - vv.offsetTop) + "px",
      );
    vv.addEventListener("resize", syncKeyboard);
    vv.addEventListener("scroll", syncKeyboard);
  }
  let offField;
  stage.addEventListener("pointerdown", (e) => {
    offField =
      phase === "reproductor" && !$("songs").hidden && e.isPrimary
        ? [e.clientX, e.clientY]
        : null;
  });
  stage.addEventListener("pointermove", (e) => {
    if (
      offField &&
      Math.hypot(e.clientX - offField[0], e.clientY - offField[1]) > 6
    )
      offField = null;
  });
  stage.addEventListener("pointerup", () => {
    if (offField) toggleSongs(false);
    offField = null;
  });
  stage.addEventListener("pointercancel", () => (offField = null));
  function previewTrack(t) {
    const artistName = t.user?.name || "";
    const name = [t.title, artistName].filter(Boolean).join(" · ");
    const tr = newTrack(t.preview, name, t.id || name);
    tr.id = t.id;
    tr.label = t.title;
    tr.artist = artistName;
    tr.url = t.url;
    return tr;
  }
  $("q").addEventListener("focus", () => {
    if ($("q").value.trim()) $("songs").classList.add("details");
  });
  $("q").addEventListener("input", () => {
    $("songs").classList.toggle("details", !!$("q").value.trim());
  });
  $("q").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") $("songs").classList.add("details");
  });
  $("qHint").textContent = $("q").placeholder;
  let queue = [],
    cursor = -1;
  $("searchMusic").onclick = () => {
    $("q").focus();
    $("q").select();
  };
  $("q").addEventListener("click", () => $("songs").classList.add("details"));
  $("clearQuery").onclick = () => {
    const q = $("q");
    q.value = "";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    q.focus();
  };
  $("openAudio").onclick = () => $("file").click();
  $("q").addEventListener("input", () => {
    clearTimeout(songsTimer);
    ++songsReq;
    renderSongs([]);
    const term = $("q").value.trim();
    $("songsNote").textContent = !term
      ? ""
      : /https?:|spotify:/i.test(term)
        ? tr("Leyendo el enlace…")
        : tr("Buscando «{name}»…", term);
    if (term) songsTimer = setTimeout(search, 480);
  });
  $("q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      clearTimeout(songsTimer);
      search();
    }
  });
  function pickAlbum(al) {
    const request = ++songsReq;
    $("songsNote").textContent = tr("Cargando «{name}»…", al.collectionName);
    renderSongs([]);
    itunes(
      "lookup?id=" +
        encodeURIComponent(al.collectionId) +
        "&entity=song&limit=200",
    )
      .then((rows) => {
        if (request !== songsReq) return;
        const items = rows
          .filter((t) => t.wrapperType === "track" && t.previewUrl)
          .sort(
            (a, b) =>
              a.discNumber - b.discNumber || a.trackNumber - b.trackNumber,
          )
          .map(itunesSong);
        $("songsNote").textContent = items.length
          ? al.collectionName +
            " · " +
            tr("Elegí dónde empezar. Se reproducen los adelantos en orden.")
          : tr("Este álbum no tiene adelantos disponibles.");
        renderSongs(items, true);
      })
      .catch(() => {
        if (request === songsReq)
          $("songsNote").textContent = tr(
            "No se pudo abrir el disco. Probá con otro o cargá tus archivos.",
          );
      });
  }
  function albumResult(al) {
    const li = document.createElement("li"),
      b = document.createElement("button"),
      art = resultArt(al.artworkUrl100),
      name = document.createElement("span"),
      t = document.createElement("b"),
      a = document.createElement("small"),
      info = document.createElement("em");
    t.textContent = al.collectionName;
    a.textContent = al.artistName;
    info.textContent = tr("Álbum") + " ›";
    name.append(t, a);
    b.append(art, name, info);
    b.onclick = () => pickAlbum(al);
    li.append(b);
    return li;
  }
  async function search() {
    const v = $("q").value.trim();
    let req = ++songsReq;
    renderSongs([]);
    if (!v) {
      $("songsNote").textContent = "";
      return;
    }
    if (spotifyRef(v)) {
      return spotifyLink(v);
    }
    if (/https?:|spotify:/i.test(v)) {
      $("songsNote").textContent = tr(
        "No reconocimos ese enlace. Probá por nombre.",
      );
      return;
    }
    await catalog(v, "both", req);
  }
  async function catalog(v, kind, req) {
    $("songsNote").textContent = tr("Buscando «{name}»…", v);
    const lookup = (entity) =>
      itunes(
        "search?term=" +
          encodeURIComponent(v) +
          "&media=music&entity=" +
          entity +
          "&limit=24",
      );
    const parts = await Promise.allSettled([
      kind === "album" ? [] : lookup("song"),
      kind === "song" ? [] : lookup("album"),
    ]);
    if (req !== songsReq) return;
    const songs = (parts[0].value || [])
      .filter((x) => x.previewUrl)
      .map(itunesSong);
    const records = (parts[1].value || []).filter((x) => x.collectionId);
    renderSongs(songs);
    const list = $("list"),
      results = Array.from(list.children);
    // Alternar los dos tipos sin alterar la cola de reproducción de un álbum.
    records.forEach((al, n) =>
      list.insertBefore(albumResult(al), results[n + 1] || null),
    );
    list.scrollTop = 0;
    let message;
    if (!songs.length && !records.length)
      message = parts.some((x) => x.status === "rejected")
        ? "El catálogo no respondió. Podés usar Mis archivos."
        : "Sin resultados con audio. Probá con otro nombre.";
    else if (!songs.length) message = "Elegí un álbum para ver sus canciones.";
    else if (!records.length) message = "Elegí la canción y el artista.";
    else message = "Elegí una canción o un álbum.";
    $("songsNote").textContent = tr(message);
  }
  async function spotifyLink(text) {
    const ref = spotifyRef(text);
    if (!ref) return;
    if ($("songs").hidden) toggleSongs(true);
    $("songs").classList.add("details");
    const req = ++songsReq;
    renderSongs([]);
    $("q").value = text.trim();
    if (!["track", "album"].includes(ref.kind)) {
      $("songsNote").textContent = tr(
        "No reconocimos ese enlace. Probá por nombre.",
      );
      return;
    }
    const kind = ref.kind === "track" ? "song" : "album";
    $("songsNote").textContent = tr("Leyendo el enlace…");
    try {
      const o = await spotifyMetadata(ref);
      if (req !== songsReq) return;
      // Un enlace de canción se reconoce antes de seleccionar el adelanto.
      $("q").value = o.title;
      if (ref.kind === "track" && !track) showSongTitle(o.title, o.author_name);
      await catalog(o.title, kind, req);
    } catch (e) {
      if (req === songsReq)
        $("songsNote").textContent = tr(
          "No pudimos leer el enlace. Probá por nombre.",
        );
    }
  }
  function playChoice(i) {
    const t = queue[i];
    if (!t) return;
    cursor = i;
    const tr = t.local ? localTrack(t.local, t.title) : previewTrack(t);
    tr.artist = t.user?.name || "";
    tr.id = t.id;
    tr.label = t.title;
    putCassette(tr, t.title, true);
  }
  function status() {
    document.body.dataset.audio = String(!!track || mode !== "stop");
    const detail = track ? title || track.name : "";
    const msg =
      (mode === "rec" ? tr("Simulación") : STATE_NAMES[mode]) +
      (detail ? " · " + detail : "");
    $("status").textContent = msg;
    for (const el of $("transport").querySelectorAll("button"))
      el.setAttribute("aria-pressed", !!tgt.keys[+el.dataset.key]);
  }

  addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("cinta").hasAttribute("inert")) {
        toggleCinta(false);
        $("btnCinta").focus({ preventScroll: true });
        return;
      }
      if ($("songs").hidden && !intro) frame.reset();
      toggleSongs(false);
      toggleCinta(false);
    }
  });
  addEventListener("pointerdown", (e) => {
    if (!$("songs").hidden && !e.target.closest("#songs,#colors,#listen")) {
      $("q").blur();
      $("songs").classList.remove("details");
    }
    if (
      !$("cinta").hasAttribute("inert") &&
      !e.target.closest("#cinta, #btnCinta")
    )
      toggleCinta(false);
  });
  $("btnTrack").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", (e) => {
    const files = Array.from(e.target.files);
    e.target.value = "";
    if (!files.length) return;
    if (files.length === 1) {
      loadFile(files[0]);
      toggleSongs(false);
      return;
    }
    queue = files.map((file, i) => ({
      local: file,
      id: "local" + i,
      title: file.name.replace(/\.[^.]+$/, "").replace(/_/g, " "),
      user: { name: "" },
      duration: NaN,
    }));
    playChoice(0);
    toggleSongs(false);
  });
  let dragDepth = 0;
  addEventListener("dragenter", (e) => {
    e.preventDefault();
    if (phase !== "reproductor") return;
    dragDepth++;
    document.body.classList.add("dragging");
  });
  addEventListener("dragleave", () => {
    if (--dragDepth <= 0) {
      dragDepth = 0;
      document.body.classList.remove("dragging");
    }
  });
  addEventListener("dragover", (e) => e.preventDefault());
  addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove("dragging");
    if (phase !== "reproductor") return;
    const f = e.dataTransfer.files[0];
    if (f) loadFile(f);
    else
      spotifyLink(
        e.dataTransfer.getData("text/uri-list") ||
          e.dataTransfer.getData("text/plain"),
      );
  });
  // un link de Spotify pegado en cualquier lugar de la página carga el tema
  addEventListener("paste", (e) => {
    if (phase === "jardin" && $("songs").hidden) return;
    if (e.target.closest && e.target.closest("input, textarea")) return;
    const s = e.clipboardData && e.clipboardData.getData("text");
    if (spotifyRef(s)) {
      e.preventDefault();
      spotifyLink(s);
    }
  });

  // El jardín es la única escena. La primera imagen espera las texturas y el glTF.
  const images = new THREE.LoadingManager();
  const readyImages = new Promise((ok, fail) => {
    images.onLoad = ok;
    images.onError = () =>
      fail(new Error(tr("No se pudo leer una textura del jardín")));
  });
  const garden = buildGarden(
    ASSETS.still,
    ASSETS.loop,
    reduce,
    ASSETS,
    renderer,
    images,
  );
  const resolveLens = lens23(renderer, frame.current),
    surface = lightingMaps(
      ASSETS,
      garden.rock,
      images,
      garden.source,
      garden.sun,
    );
  scene.add(garden.root);
  garden.activate(true);
  surface.active(true);
  scene.environment = garden.env;
  scene.environmentRotation.y = -Math.PI / 2;
  scene.environmentIntensity = garden.envIntensity;
  renderer.toneMappingExposure = garden.exposure;
  $("world").textContent = tr("Jardín de sombra");
  function travel(which) {
    frame.begin();
    intro = {
      t0: performance.now(),
      dur: reduce ? 1 : 3000,
      from: { ...frame.current },
      to: which === "grabador" ? 1 : 0,
    };
  }
  // El reloj del jardín arranca con el primer render, independiente del audio.
  const breezeButton = $("brisa");
  function setBreeze(on) {
    garden.breeze(on);
    breezeButton.setAttribute("aria-pressed", String(on));
    breezeButton.textContent = tr(on ? "Pausar brisa" : "Activar brisa");
  }
  setBreeze(!reduce);
  motion.addEventListener("change", (e) => {
    reduce = e.matches;
    setBreeze(!reduce);
  });
  breezeButton.onclick = () =>
    setBreeze(breezeButton.getAttribute("aria-pressed") !== "true");
  $("btnHandle").onclick = () => {
    setHandle(!tgt.handle);
  };
  $("transport").onclick = (e) => {
    const b = e.target.closest("button[data-key]");
    if (b && model) {
      audio();
      press(+b.dataset.key);
    }
  };
  renderer.domElement.addEventListener(
    "pointerdown",
    () => {
      if (phase === "reproductor" && intro) {
        intro = null;
        controls.enabled = true;
        renderer.domElement.style.filter = "";
      }
    },
    true,
  );

  // ---------- tocar el modelo
  const onDeck = wireDeck({
    canvas: renderer.domElement,
    camera,
    read: () => ({
      model,
      handle,
      keys: keyNodes,
      open: !!tgt.door,
      up: !!tgt.handle,
      phase,
    }),
    perform(part) {
      const initial = phase === "jardin";
      if (initial && (part === "entrar" || part === "tapa")) {
        startListen();
        return;
      }
      if (!initial && phase !== "reproductor") return;

      if (part === "manija") setHandle(!tgt.handle);
      else if (typeof part === "number") press(part);
      else if (part === "casete") $("file").click();
      else if (part === "tapa") $("btnDoor").click();
    },
  });

  // El labio delantero se apoya sobre el hombro curvo. La falda entra en
  // la carcasa y el bisel superior acompaña la subida en ambas esquinas.
  function fitTrayRim(geo) {
    const { position: p, normal: n } = geo.attributes;
    const normal = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i),
        z = p.getZ(i);
      const t = THREE.MathUtils.clamp((-z - 7) / 9, 0, 1);
      const rise = 2.25 * t * t * (3 - 2 * t);
      const slope = (-2.25 * 6 * t * (1 - t)) / 9;
      // Separar los dos anillos del bisel para conservar sus radios en mm.
      const height = y + (y > 176 ? -2.74 : -4.9);
      p.setY(i, height + rise);
      p.setZ(i, z - 0.3 + 0.18 * (height - 176));
      normal.fromBufferAttribute(n, i);
      // Inversa traspuesta de la inclinación y la curva para el brillo del plástico.
      normal.z -= slope * normal.y;
      normal.y -= 0.18 * normal.z;
      normal.normalize();
      n.setXYZ(i, normal.x, normal.y, normal.z);
    }
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }

  // Perfil medido en milímetros desde el piso del aparato. El ancho completo
  // se conserva hasta el control de volumen y la abertura termina en |x| = 79,9.
  function shoulderProfile(mesh, grip = false) {
    const geo = mesh.geometry,
      { position: p, normal: n } = geo.attributes;
    const { smoothstep } = THREE.MathUtils;
    const offset = (x, y, up) => {
      const side = Math.sign(x),
        width = Math.abs(x);
      const shell = 2.25 * smoothstep(y, 92, 170) * smoothstep(width, 80, 98);
      // Al subir, los brazos siguen las guías que convergen hacia el hombro.
      const slide = up
        ? (6.2 + 0.6 * smoothstep(y, 92, 111) - 4.8 * smoothstep(y, 114, 169)) *
          smoothstep(width, 24, 90)
        : 0;
      return -side * (shell + slide);
    };
    const raised = grip && [p.clone(), n.clone()];
    const normal = new THREE.Vector3();
    function shape(pos, norm, up) {
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i);
        if (y < 91 || Math.abs(x) < 24) continue;
        const dx = offset(x, y, up);
        if (!dx) continue;
        // Inversa traspuesta del cambio de perfil para conservar los reflejos del plástico.
        const a = 1 + (offset(x + 0.01, y, up) - offset(x - 0.01, y, up)) * 50;
        const b = (offset(x, y + 0.01, up) - offset(x, y - 0.01, up)) * 50;
        normal.fromBufferAttribute(n, i);
        normal.x /= a;
        normal.y -= normal.x * b;
        normal.normalize();
        norm.setXYZ(i, normal.x, normal.y, normal.z);
        pos.setX(i, x + dx);
      }
    }
    if (grip) {
      shape(raised[0], raised[1], true);
      geo.morphAttributes.position = [raised[0]];
      geo.morphAttributes.normal = [raised[1]];
      mesh.updateMorphTargets();
    }
    shape(p, n, false);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }
  // El visor compacto entrega el modelo directamente en formato GLB.
  function load() {
    return new GLTFLoader().parseAsync(ASSETS.model, "");
  }
  Promise.all([load(), readyImages])
    .then(([gltf]) => {
      const m = gltf.scene;
      let shell = null,
        buttonMat = null;
      m.traverse((o) => {
        o.name = o.name.replace(/_/g, " "); // GLTFLoader cambia los espacios por _
        if (o.isMesh) {
          if (o.parent?.name === "Carcasa" || o.name === "Carcasa")
            shoulderProfile(o);
          if (o.name === "Manija") shoulderProfile(o, true);
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material.name === "Plástico de la carcasa") {
            if (!bodyMat) {
              bodyMat = new THREE.MeshPhysicalMaterial({
                name: o.material.name,
                roughness: 0.263,
                clearcoat: 0.58,
                clearcoatRoughness: 0.112,
                specularIntensity: 0.83,
              });
              prepareShell(bodyMat, garden.time, flow);
            }
            if (o.geometry.attributes.position.count > 10000) {
              if (!shell) {
                shell = bodyMat.clone();
                shell.color = bodyMat.color;
                prepareShell(shell, garden.time, flow);
                surface.attach(shell);
              }
              o.material = shell;
            } else o.material = bodyMat;
          }

          if (o.name === "Reborde de la bandeja") fitTrayRim(o.geometry);
          if (o.name === "Manija") {
            o.material = bodyMat;
          }
          if (o.name === "Panasonic") {
            o.scale.z = 1.32;
            o.scale.y = 1.55;
          }
          if (o.material.name === "Aluminio torneado") {
            o.material = new THREE.MeshStandardMaterial({
              name: "Aluminio fino",
              color: 0xe4e4e5,
              metalness: 0.53,
              roughness: 0.36,
              envMapIntensity: 1.3,
            });
            o.material.onBeforeCompile = (s) => {
              s.vertexShader =
                "varying vec3 mill;\n" +
                s.vertexShader.replace(
                  "#include <begin_vertex>",
                  "#include <begin_vertex>\n mill=position;",
                );
              s.fragmentShader =
                "varying vec3 mill;\n" +
                s.fragmentShader.replace(
                  "#include <opaque_fragment>",
                  `
            vec2 plane=mill.xz;
            vec2 dir=plane/max(length(plane),.025);
            vec3 eyeDir=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
            vec2 axis=normalize(vec2(.65+eyeDir.x,-.85+eyeDir.y));
            float fan=pow(abs(dot(dir,axis)),7.);
            float radius=length(plane);
            float edge=smoothstep(5.75,6.6,radius);
            float groove=.5+.5*cos(37.*radius);
            float line=exp(-abs(radius-6.12)*12.);
            vec3 neutral=vec3(.79,.755,.705);
            outgoingLight=mix(outgoingLight,neutral*(.68+.33*fan+.042*groove-.16*line),.70);
            outgoingLight*=1.-.28*edge;
            #include <opaque_fragment>
          `,
                );
            };
          }
          if (o.material.name === "Tambor blanco") {
            o.material.color.setRGB(0.5, 0.44, 0.335);
            o.material.roughness = 0.41;
            o.material.emissive.setRGB(0.133, 0.092, 0.047);
          }
          if (o.material.name === "Cinta del casete") {
            o.material.roughness = 0.36;
            o.material.onBeforeCompile = (s) => {
              s.vertexShader =
                "varying vec2 reel;\n" +
                s.vertexShader.replace(
                  "#include <begin_vertex>",
                  "#include <begin_vertex>\nreel=position.xz;",
                );
              s.fragmentShader =
                "varying vec2 reel;\n" +
                s.fragmentShader.replace(
                  "#include <opaque_fragment>",
                  `
            float radius=length(reel);
            vec3 eye=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
            vec2 dir=reel/max(radius,.02);
            float sheen=pow(abs(dot(dir,normalize(vec2(.54-eye.x,.9+eye.y)))),6.);
            float layers=cos(radius*5.4)*(1.-smoothstep(.18,.68,fwidth(radius)));
            outgoingLight*=.87+.08*layers;
            outgoingLight+=vec3(.16,.068,.017)*(.28+sheen)*(.93+.07*layers);
            #include <opaque_fragment>
          `,
                );
            };
          }
          if (o.material.name === "Placa negra del logo")
            o.material.roughness = 0.32;
          if (o.material.name === "Teclas negras") {
            if (!buttonMat) {
              buttonMat = o.material.clone();
              buttonMat.roughness = 0.37;
              surface.attach(buttonMat, true);
            }
            o.material = buttonMat;
          }
          if (o.material.name === "Cromo" && o.name === "Panasonic") {
            o.material = o.material.clone();
            o.material.roughness = 0.27;
            o.material.metalness = 0.34;
            o.material.color.setRGB(0.9, 0.91, 0.92);
            o.material.emissive.setRGB(0.078, 0.079, 0.08);
          }
          if (o.material.name === "Impresión blanca")
            o.material.color.setRGB(0.76, 0.74, 0.69);

          if (o.material.name === "Ventana del casete") {
            o.material = new THREE.MeshStandardMaterial({
              transparent: true,
              opacity: 0.13,
              roughness: 0.32,
              color: 0x3a3430,
              depthWrite: false,
            });
            o.renderOrder = 2;
          }
          if (o.material.name === "Acrílico ahumado") {
            o.material = o.material.clone();
            Object.assign(o.material, {
              roughness: 0.19,
              metalness: 0.025,
              transmission: 0,
              transparent: true,
              opacity: 0.89,
              depthWrite: false,
              side: THREE.FrontSide,
              envMapIntensity: 0.083,
            });
            o.material.color.setRGB(0.0016, 0.00165, 0.0019);
            o.renderOrder = 4;
            smokedWindow(o.material, garden);
            o.castShadow = false;
          }
          if (/^Etiqueta del casete/.test(o.material.name)) {
            labelTex = new THREE.CanvasTexture(LAB);
            labelTex.colorSpace = THREE.SRGBColorSpace;
            labelTex.flipY = false;
            labelTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
            o.material = new THREE.MeshStandardMaterial({
              map: labelTex,
              emissiveMap: labelTex,
              emissive: 0xffffff,
              emissiveIntensity: 0.34,
              roughness: 0.88,
              alphaTest: 0.5,
              side: THREE.DoubleSide,
            });
            o.castShadow = false;
          }
        }
      });
      hinge = m.getObjectByName("Bisagra de la puerta");
      handle = m.getObjectByName("Manija");
      handleRest = handle.position.y;
      cass = m.getObjectByName("Casete");
      cassRest = cass.position.clone();
      for (const s of ["-1", "1"]) {
        wheels.push(m.getObjectByName("Rueda " + s));
        packs.push(m.getObjectByName("Cinta " + s));
      }
      for (let i = 1; i <= 6; i++) {
        const k = m.getObjectByName("Pulsador " + i);
        keyNodes.push(k);
        keyRest.push(k.position.y);
      }
      model = m;
      scene.add(model);
      setColor(st.color);
      fit();
      garden.update(camera);
      renderer.render(scene, camera);
      resolveLens();
      // El navegador compone el primer render completo detrás de la entrada.
      // Mostrarlo antes de iniciar el reloj evita adelantar la primera ráfaga.
      const cover = $("firstFrame");
      requestAnimationFrame(() => {
        $("load").remove();
        changePhase("jardin");
        cover.classList.add("ready");
        setTimeout(() => cover.remove(), reduce ? 0 : 240);
      });
      document.fonts.ready.then(drawLabel);
    })
    .catch((err) => {
      $("load").textContent =
        tr("No se pudo cargar el modelo") + " (" + err.message + ")";
    });
  setColor(st.color);

  // ---------- tamaño y animación
  function fit() {
    const w = stage.clientWidth,
      h = stage.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(
      devicePixelRatio || 1,
      2.5,
      Math.max(1, Math.sqrt(4200000 / (w * h))),
    );
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    frame.paint();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(stage);

  // El jardín espera. El viaje y la apertura se encadenan en el mismo reloj del render.
  let phase = "cargando",
    sequenceAt = 0;
  const listen = $("listen");
  const smooth = (t) => t * t * (3 - 2 * t);
  let intro = null,
    waitingTape = null;
  function changePhase(value) {
    phase = value;
    document.body.dataset.phase = value;
    listen.disabled = phase !== "jardin" && phase !== "reproductor";
    stage.inert = phase === "cargando";
    onDeck.changed();
  }
  function startListen() {
    if (!["jardin", "reproductor"].includes(phase) || !model || changingTape)
      return;
    try {
      audio();
    } catch {}
    if (phase === "reproductor" && frame.current.z > 0.95) {
      if (!tgt.door) $("btnDoor").click();
      toggleSongs(true);
      return;
    }
    if (mode !== "stop") {
      stopTransport();
      tgt.keys.fill(0);
      setState("stop");
    }
    setDoor(false);
    travel("grabador");
    intro.arrive = "abrir";
    changePhase("acercando");
    toggleSongs(true);
  }
  listen.onclick = startListen;
  function sequence(now) {
    if (phase === "abrir" && now - sequenceAt >= (reduce ? 0 : 240)) {
      changePhase("abriendo");
      sequenceAt = now;
      setDoor(true);
    }
    if (phase === "abriendo") {
      const u = reduce
        ? 1
        : THREE.MathUtils.clamp((now - sequenceAt) / 950, 0, 1);
      st.door = smooth(1 - (1 - u) ** 1.45);
      if (u >= 1) {
        changePhase("reproductor");
        if (waitingTape) {
          const args = waitingTape;
          waitingTape = null;
          putCassette(...args);
        }
      }
    }
  }
  function frameDist() {
    return 2.398;
  }
  function stepIntro(now) {
    const u = THREE.MathUtils.clamp((now - intro.t0) / intro.dur, 0, 1);
    frame.move(intro.from, intro.to, smooth(u), now);
    if (u === 1) {
      const next = intro.arrive;
      intro = null;
      if (next) {
        sequenceAt = now;
        changePhase(next);
      }
    }
  }

  const ease = (a, b, k) => a + (b - a) * k;
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    if (phase === "cargando") return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const k = reduce ? 1 : 1 - Math.exp(-dt * 12),
      kd = reduce ? 1 : 1 - Math.exp(-dt * 7);
    st.door = ease(
      st.door,
      tgt.door,
      reduce ? 1 : 1 - Math.exp(-dt * doorRate),
    );
    st.handle = ease(st.handle, tgt.handle, kd);
    st.eject = ease(st.eject, tgt.eject, kd);
    // cuánto de la cinta pasó al rollo de la derecha
    const speed = { play: 1, rec: 1, ff: 12, rew: -12, stop: 0 }[mode];
    if (!track && mode !== "stop" && mode !== "rew") {
      demoPos = Math.min(DEMO_LEN, demoPos + dt * (mode === "ff" ? 12 : 1));
      if (demoPos >= DEMO_LEN) endOfTape();
    }
    const f = track
      ? track.el.currentTime / (track.el.duration || 1)
      : demoPos / DEMO_LEN;
    if (model) {
      sequence(now);
      updatePigment(now);
      hinge.rotation.x = st.door * DOOR_OPEN;
      mechanics?.move(st.door, st.eject);
      // Una franja de la empuñadura queda accesible detrás de los pulsadores.
      const restGrip = st.scene === "jardin" ? HANDLE_GRIP : 0;
      handle.morphTargetInfluences[0] = st.handle;
      handle.position.y =
        handleRest + restGrip + st.handle * (HANDLE_UP - restGrip);
      cass.position.set(
        cassRest.x,
        cassRest.y + st.eject * 4,
        cassRest.z + st.eject * 14,
      );
      for (let i = 0; i < 6; i++) {
        st.keys[i] = ease(st.keys[i], tgt.keys[i], Math.min(1, k * 1.6));
        keyNodes[i].position.y = keyRest[i] - st.keys[i] * KEY_DOWN;
      }
      const rr = [
        Math.sqrt(R_HUB ** 2 + (1 - f) * (R_FULL ** 2 - R_HUB ** 2)),
        Math.sqrt(R_HUB ** 2 + f * (R_FULL ** 2 - R_HUB ** 2)),
      ];
      if (deck && speed) {
        const radius = rr[mode === "rew" ? 0 : 1];
        deck.follow(
          frame.current.x,
          frame.current.z,
          TAPE_V / (2 * Math.PI * radius),
        );
      }
      for (let i = 0; i < 2; i++) {
        packs[i].scale.set(rr[i] / 25, rr[i] / 25, 1);
        // las dos bobinas giran igual; la velocidad angular depende del radio del rollo que tira
        if (speed && !reduce)
          wheels[i].rotation.z -= (dt * speed * TAPE_V) / rr[1];
      }
    }
    if (intro) stepIntro(now);
    else frame.step(now);

    garden.update(camera);
    renderer.render(scene, camera);
    resolveLens();
  });
}

startGarden();
