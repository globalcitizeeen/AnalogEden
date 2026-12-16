// Motor del cassette. El ambiente del jardín tiene una salida independiente.
// Las amplitudes del retardo están en segundos. El desgaste cambia el timbre
// y la estabilidad sin depender de la velocidad de dibujo del jardín.
const profiles = {
  nueva: {
    push: 0.1,
    drive: 1.05,
    trim: 1.0,
    wow: 0.00024,
    flutter: 0.000014,
    reel: 0.00006,
    hiss: 0.0035,
    cutoff: 15800,
    shelf: -1,
    loss: 0,
  },
  usada: {
    push: 0.32,
    drive: 1.48,
    trim: 1.073,
    wow: 0.00068,
    flutter: 0.000035,
    reel: 0.00022,
    hiss: 0.0075,
    cutoff: 12400,
    shelf: -2.8,
    loss: 0.22,
  },
  gastada: {
    push: 0.39,
    drive: 2.05,
    trim: 1.164,
    wow: 0.00148,
    flutter: 0.000071,
    reel: 0.00061,
    hiss: 0.015,
    cutoff: 8400,
    shelf: -5.5,
    loss: 0.55,
  },
  estirada: {
    push: 0.43,
    drive: 2.7,
    trim: 1.281,
    wow: 0.0031,
    flutter: 0.000134,
    reel: 0.00135,
    hiss: 0.023,
    cutoff: 6100,
    shelf: -8,
    loss: 1,
  },
};

function curve(fn) {
  return Float32Array.from({ length: 4097 }, (_, i) => fn(i / 2048 - 1));
}

// El último tramo deja margen para resonancias y golpes de tecla simultáneos.
export function deckOutput(ac) {
  const mix = ac.createGain(),
    guard = ac.createWaveShaper();
  mix.gain.value = 0.8 / 4;
  guard.curve = curve((x) => {
    const a = Math.abs(4 * x);
    return a <= 0.72
      ? 4 * x
      : Math.sign(x) * (0.72 + 0.24 * Math.tanh((a - 0.72) / 0.24));
  });
  mix.connect(guard).connect(ac.destination);
  return mix;
}

// Posiciones en la cinta, en segundos. La clave es estable al recargar y
// no contiene la URL temporal del adelanto ni la URL blob de un archivo.
export function tapeMark(key, block, span) {
  let hash = 2166136261;
  for (const ch of key + "|" + block)
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  const random = () => {
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  };
  return {
    time: (block + 0.24 + 0.52 * random()) * span,
    depth: 0.42 + 0.58 * random(),
  };
}

export function createDeck(ac, output, noise, id, speaker) {
  const gain = (value) => {
    const g = ac.createGain();
    g.gain.value = value;
    return g;
  };
  const filter = (type, hz, db = 0, q = 0) => {
    const b = ac.createBiquadFilter();
    b.type = type;
    b.frequency.value = hz;
    b.gain.value = db;
    if (q) b.Q.value = q;
    return b;
  };
  const tone = (rate, depth) => {
    const osc = ac.createOscillator(),
      level = gain(depth);
    osc.frequency.value = rate;
    osc.connect(level);
    osc.start();
    return { level, rate: osc.frequency };
  };
  let profile = profiles[id],
    running = "stop";
  const input = gain(1),
    base = 0.016,
    delay = ac.createDelay(0.05);
  delay.delayTime.value = base;
  const wow = tone(0.53, profile.wow),
    flutter = tone(7.3, profile.flutter);
  const reel = tone(0.69, profile.reel);
  // Dos escalas de deriva rompen el vibrato regular. El carrete se frena al llenarse.
  tone(0.137, 0.074).level.connect(wow.rate);
  tone(0.83, 1.27).level.connect(flutter.rate);
  for (const mod of [wow, flutter, reel]) mod.level.connect(delay.delayTime);

  // El tirón del capstan varía despacio. El búfer de control dura 47 s y
  // vuelve al primer valor sin un salto de velocidad al cerrar el bucle.
  const drift = ac.createBufferSource(),
    tension = gain(profile.wow * 0.34);
  const envelope = ac.createBuffer(1, 470000, 10000);
  const samples = envelope.getChannelData(0);
  const points = Array.from({ length: 79 }, () => 2 * Math.random() - 1);
  for (let i = 0; i < samples.length; i++) {
    const k = (i * points.length) / samples.length,
      j = Math.floor(k),
      u = k - j;
    const a = points[j],
      b = points[(j + 1) % points.length];
    samples[i] = a + (b - a) * u * u * (3 - 2 * u);
  }
  drift.buffer = envelope;
  drift.loop = true;
  drift.connect(tension).connect(delay.delayTime);
  drift.start();

  // Realce de grabación y corrección al leer. Un único saturador continuo
  // redondea los picos antes de aplicar las pérdidas del cabezal.
  const bias = filter("highshelf", 3400, 3.5),
    deBias = filter("highshelf", 3400, -3.5);
  const bump = filter("peaking", 105, 1.7, 0.85);
  const pre = gain(profile.drive / 3.5),
    sat = ac.createWaveShaper();
  sat.curve = curve((x) => Math.tanh(3.5 * x));
  sat.oversample = "2x";
  const post = gain(profile.trim / profile.drive);
  const shelf = filter("highshelf", 4600, profile.shelf),
    lp = filter("lowpass", profile.cutoff);
  const contact = filter("highshelf", 2300),
    drop = gain(1);
  // La energía reciente del tema empuja la cinta un poco más al llegar
  // una nota fuerte. Rectificar antes de mezclar evita que el estéreo en
  // contrafase cancele el detector. La misma envolvente gobierna ambos lados.
  const rectify = ac.createWaveShaper(),
    history = filter("lowpass", 8);
  rectify.curve = curve((x) => Math.abs(x));
  history.channelCount = 1;
  history.channelCountMode = "explicit";
  history.Q.value = -3;
  const field = ac.createWaveShaper();
  field.curve = curve((x) => Math.tanh(3.7 * Math.max(0, x)));
  bump.connect(rectify).connect(history).connect(field);
  const strength = gain(profile.push),
    excitation = gain(1),
    recovery = gain(1);
  field.connect(strength);
  strength.connect(excitation.gain);
  // Ganancia recíproca para conservar los pasajes suaves. Los picos
  // se redondean más y la zona alta se comprime durante el ataque.
  const inverse = ac.createWaveShaper();
  inverse.curve = curve((x) => 1 / (1 + Math.max(0, x)) - 1);
  strength.connect(inverse).connect(recovery.gain);
  strength.connect(gain(-7)).connect(shelf.gain);
  input
    .connect(delay)
    .connect(filter("highpass", 38))
    .connect(bump)
    .connect(bias)
    .connect(excitation)
    .connect(pre)
    .connect(sat)
    .connect(post)
    .connect(recovery)
    .connect(deBias)
    .connect(shelf)
    .connect(lp)
    .connect(contact)
    .connect(drop);

  const hiss = ac.createBufferSource(),
    hissLevel = gain(0),
    texture = gain(1);
  hiss.buffer = noise(5);
  hiss.loop = true;
  hiss
    .connect(filter("highpass", 2400))
    .connect(filter("lowpass", 10800))
    .connect(texture)
    .connect(hissLevel);
  tone(0.34, 0.055).level.connect(texture.gain);
  tone(1.27, 0.026).level.connect(texture.gain);
  hiss.start();

  // Avance y rebobinado. La velocidad del carrete que recoge cinta da
  // el tono del roce. El ruido de la mecánica sale fuera del cabezal.
  const wind = filter("bandpass", 420, 0, 5.8),
    winding = gain(0);
  hiss.connect(wind).connect(winding).connect(output);
  function windRate() {
    const active = running === "rew" || running === "ff";
    const hz = running === "rew" ? 290 : 430;
    target(wind.frequency, active ? hz + 1630 * (lastRate ?? 0.55) : 420, 0.13);
  }

  const direct = gain(speaker ? 0 : 1),
    cabinet = gain(1),
    speakerLevel = gain(speaker ? 1 : 0);
  cabinet.channelCount = 1;
  cabinet.channelCountMode = "explicit";
  for (const node of [drop, hissLevel]) {
    node.connect(direct);
    node.connect(cabinet);
  }
  direct.connect(output);
  const distance = gain(1),
    air = filter("highshelf", 3700, -0.9);
  const pan = ac.createStereoPanner?.();
  // Compensar el reparto del parlante mono entre dos canales al centrarlo.
  cabinet.gain.value = pan ? Math.SQRT2 : 1;
  const cone = filter("lowpass", 6200);
  cabinet
    .connect(filter("highpass", 192))
    .connect(filter("peaking", 345, 1.35, 1.12))
    .connect(filter("peaking", 1820, 2.4, 0.9))
    .connect(cone);
  const body = gain(0.982);
  cone.connect(body);
  // Vibración del plástico excitada por la propia música. Los modos cortos
  // se estimaron a partir de los impactos del pestillo en la grabación.
  const flex = ac.createWaveShaper();
  flex.curve = curve((x) => Math.tanh(1.45 * x) / 1.45);
  cone.connect(filter("lowpass", 1550)).connect(flex);
  for (const [hz, q, amount] of [
    [272, 5.2, 0.144],
    [492, 7.4, 0.11],
    [1090, 6, 0.052],
  ]) {
    flex
      .connect(filter("bandpass", hz, 0, q))
      .connect(gain(amount))
      .connect(body);
  }
  body.connect(air).connect(distance).connect(speakerLevel);
  if (pan) speakerLevel.connect(pan).connect(output);
  else speakerLevel.connect(output);

  // Tres reflexiones tempranas sin realimentación. El envío se toma
  // después del selector de parlante para preservar la salida directa.
  const garden = gain(1);
  speakerLevel
    .connect(filter("highpass", 260))
    .connect(filter("lowpass", 3500))
    .connect(garden);
  for (const [seconds, side, amount] of [
    [0.009, -0.21, 0.038],
    [0.019, 0.64, 0.027],
    [0.034, -0.72, 0.018],
  ]) {
    const bounce = ac.createDelay(0.05),
      direction = ac.createStereoPanner?.();
    bounce.delayTime.value = seconds;
    garden.connect(gain(amount)).connect(bounce);
    if (direction) {
      direction.pan.value = side;
      bounce.connect(direction).connect(output);
    } else bounce.connect(output);
  }

  const target = (param, value, tau = 0.09) =>
    param.setTargetAtTime(value, ac.currentTime, tau);
  let anchor = null,
    nextBlock = 0,
    mark;
  function resetContact() {
    anchor = null;
    for (const [param, value] of [
      [drop.gain, 1],
      [contact.gain, 0],
      [delay.delayTime, base],
    ]) {
      param.cancelScheduledValues(ac.currentTime);
      target(param, value, param === delay.delayTime ? 0.16 : 0.025);
    }
  }
  // La posición del tema manda. Programar con el reloj de audio por
  // adelantado evita depender de la cadencia de los fotogramas del jardín.
  function locate(seconds, key, playing = true) {
    if (running !== "play" || !profile.loss) return;
    if (!playing || !Number.isFinite(seconds)) {
      if (anchor) resetContact();
      return;
    }
    const now = ac.currentTime,
      origin = now - seconds;
    const span = 3.2 / profile.loss;
    if (
      !anchor ||
      anchor.key !== key ||
      Math.abs(anchor.origin - origin) > 0.12
    ) {
      if (anchor) resetContact();
      anchor = { key, origin };
      nextBlock = Math.floor(seconds / span);
      mark = null;
    }
    if (nextBlock * span > seconds + 1.6) return;
    mark ??= tapeMark(key, nextBlock, span);
    if (mark.time > seconds + 1.6) return;
    const { time, depth } = mark;
    nextBlock++;
    mark = null;
    if (time < seconds - 0.035) return;
    const amount = profile.loss * depth;
    const t = Math.max(now, origin + time),
      end = t + 0.025 + amount * 0.095;
    contact.gain.setValueAtTime(0, t);
    contact.gain.linearRampToValueAtTime(-15 * amount, t + 0.018);
    contact.gain.setTargetAtTime(0, end, 0.034);
    drop.gain.setValueAtTime(1, t);
    drop.gain.linearRampToValueAtTime(1 - 0.49 * amount, t + 0.024);
    drop.gain.setTargetAtTime(1, end, 0.041);
    if (amount > 0.55) {
      delay.delayTime.setValueAtTime(base, t);
      delay.delayTime.setTargetAtTime(base + 0.0035 * amount, t, 0.18);
      delay.delayTime.setTargetAtTime(base, end + 0.18, 0.25);
    }
  }
  function transport(mode) {
    running = mode;
    windRate();
    target(winding.gain, mode === "ff" || mode === "rew" ? 0.13 : 0, 0.058);
    resetContact();
    target(
      hissLevel.gain,
      profile.hiss * (mode === "play" ? 1 : mode === "rec" ? 1.4 : 0),
      0.055,
    );
  }
  function select(next) {
    const p = profiles[next];
    if (profile === p) return;
    profile = p;
    // Las rampas exponenciales recíprocas mantienen estable el nivel
    // incluso al cambiar de estado varias veces seguidas.
    for (const [param, value] of [
      [pre.gain, p.drive / 3.5],
      [post.gain, p.trim / p.drive],
    ]) {
      const now = ac.currentTime,
        current = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(current, now);
      param.exponentialRampToValueAtTime(value, now + 0.24);
    }
    target(strength.gain, p.push);
    target(tension.gain, p.wow * 0.34, 0.2);
    target(wow.level.gain, p.wow, 0.2);
    target(flutter.level.gain, p.flutter, 0.2);
    target(reel.level.gain, p.reel, 0.2);
    target(lp.frequency, p.cutoff);
    target(shelf.gain, p.shelf);
    transport(running);
  }
  function setSpeaker(on) {
    target(direct.gain, on ? 0 : 1, 0.04);
    target(speakerLevel.gain, on ? 1 : 0, 0.04);
  }
  let lastX, lastZ, lastRate;
  function follow(x, zoom, hz) {
    if (!Number.isFinite(hz)) return;
    if (lastRate === undefined || Math.abs(hz - lastRate) > 0.002) {
      lastRate = hz;
      target(reel.rate, hz, 0.24);
      if (running === "rew" || running === "ff") windRate();
    }
    const z = Math.max(0, Math.min(1, zoom));
    if (
      lastX !== undefined &&
      Math.abs(x - lastX) < 0.004 &&
      Math.abs(z - lastZ) < 0.004
    )
      return;
    lastX = x;
    lastZ = z;
    if (pan) target(pan.pan, 0.12 * x);
    target(distance.gain, 1 + 0.085 * z);
    target(garden.gain, 1 - 0.72 * z, 0.14);
    target(air.gain, -0.9 + 1.25 * z - 0.55 * Math.abs(x));
  }
  return { input, select, setSpeaker, transport, follow, locate };
}
