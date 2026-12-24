// Fase 2 — Voz: grabaciones de 1 minuto, tema del día, lectura mensual,
// historial y comparación "primera vs más reciente".
// También "Mi guion": ensayar un guion propio en español (no se guarda el audio).
import { ymd, parseYmd } from "./streaks.js";
import { langCode } from "./vocab.js";

// ---------- Transcripción y fluidez ----------
const FILLERS = {
  en: ["um", "uh", "er", "ah", "like", "you know", "i mean", "basically", "actually", "kind of", "sort of"],
  es: ["eh", "este", "o sea", "pues", "bueno", "como que", "tipo"],
  fr: ["euh", "ben", "genre", "en fait", "du coup"],
  pt: ["tipo", "né", "então", "assim"],
  de: ["äh", "ähm", "also", "halt", "quasi"],
  it: ["ehm", "cioè", "tipo", "allora"],
};
function countFillers(text, lang) {
  const out = {};
  for (const f of FILLERS[lang] || FILLERS.en) {
    const m = text.toLowerCase().match(new RegExp(`(^|[^\\p{L}])${f.replace(/ /g, "\\s+")}(?=$|[^\\p{L}])`, "giu"));
    if (m) out[f] = m.length;
  }
  return out;
}
const countWords = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export function speechStats(rec, language) {
  const text = (rec.transcript || "").toLowerCase();
  if (!text.trim()) return null;
  const words = rec.word_count ?? text.split(/\s+/).filter(Boolean).length;
  const wpm = rec.duration_sec ? Math.round((words / rec.duration_sec) * 60) : 0;
  const found = countFillers(text, langCode(language).slice(0, 2));
  const fillers = Object.values(found).reduce((a, b) => a + b, 0);
  return { words, wpm, fillers };
}

// Resultados de un ensayo. Palabras como "este" o "bueno" pueden ser parte del
// guion, así que solo cuentan como muletilla las veces que se dijeron de más.
export function rehearsalStats({ script, transcript, duration }) {
  const perMin = (n) => (duration ? Math.round((n / duration) * 60) : 0);
  const scriptWords = countWords(script);
  if (!transcript?.trim()) return { heard: false, scriptWords, wpm: perMin(scriptWords) };
  const written = countFillers(script, "es");
  const extra = Object.entries(countFillers(transcript, "es"))
    .map(([word, n]) => ({ word, n: n - (written[word] || 0) }))
    .filter((f) => f.n > 0)
    .sort((a, b) => b.n - a.n);
  const words = countWords(transcript);
  return {
    heard: true,
    scriptWords,
    words,
    wpm: perMin(words),
    fillers: extra.reduce((a, f) => a + f.n, 0),
    extra,
  };
}

const transcribeOn = () => {
  try {
    return localStorage.getItem("constancia-transcribe") !== "0";
  } catch {
    return true;
  }
};

const MAX_SEC = 60;
const SCRIPT_MAX_SEC = 300; // los guiones pueden durar más que la práctica de 1 minuto
const SCRIPT_MAX_CHARS = 4000;
const SCRIPT_LANG = "es-MX";
const MIN_SEC = 3;
const METER_BARS = 32;

const TOPICS = [
  "Describe tu rutina de la mañana.",
  "¿Qué comiste hoy? Explica cómo se prepara.",
  "Cuenta algo que aprendiste esta semana.",
  "Describe tu lugar favorito de tu ciudad.",
  "¿Qué harías con un día libre sin responsabilidades?",
  "Habla de una persona que admiras y por qué.",
  "Describe la última película o serie que viste.",
  "Explica cómo funciona algo que usas todos los días.",
  "¿Cuál es tu meta para este mes y cómo la vas a lograr?",
  "Cuenta un recuerdo de tu infancia.",
  "Describe el clima de hoy y cómo te hace sentir.",
  "¿Qué canción escuchas mucho últimamente y por qué?",
  "Explica tu carrera a alguien que no sabe nada de ella.",
  "Describe tu habitación con detalle.",
  "¿Qué viaje te gustaría hacer y qué harías ahí?",
  "Cuenta qué hiciste ayer, de la mañana a la noche.",
  "Da tu opinión sobre las redes sociales.",
  "Describe a tu mejor amigo o amiga.",
  "¿Qué hábito quieres construir y cómo lo harás?",
  "Explica una receta paso a paso.",
  "Habla de un problema que resolviste recientemente.",
  "¿Qué te pone de buen humor?",
  "Describe la comida típica de tu región.",
  "Cuenta una anécdota graciosa.",
  "¿Cómo sería tu casa ideal?",
  "Habla de un libro, video o podcast que te gustó.",
  "¿Qué consejo le darías a tu yo de hace cinco años?",
  "Describe tu entrenamiento o actividad física de hoy.",
  "Explica por qué estás aprendiendo este idioma.",
  "¿Qué tecnología te gustaría que existiera?",
  "Describe una tradición de tu familia o tu país.",
  "Cuenta cómo fue tu fin de semana.",
  "¿Prefieres la playa o la montaña? Explica por qué.",
  "Habla de un error del que aprendiste algo.",
  "Describe el proyecto en el que estás trabajando.",
  "¿Qué harías si ganaras la lotería?",
  "Explica cómo llegar de tu casa a tu lugar favorito.",
  "Describe un día perfecto para ti.",
  "Habla de un deporte que te guste o que practiques.",
  "¿Qué te gustaría aprender además de este idioma?",
  "Describe a tu familia.",
  "Cuenta qué planes tienes para mañana.",
  "¿Qué es lo mejor y lo peor de vivir en tu ciudad?",
  "Explica con tus palabras cómo funciona internet.",
  "Describe la última foto que tomaste.",
  "¿Qué te motiva a seguir con tus metas?",
  "Habla de tu música favorita y cómo la descubriste.",
  "Describe un objeto importante para ti.",
  "¿Cómo te imaginas dentro de un año?",
  "Cuenta una noticia reciente y da tu opinión.",
];

const ICON_MIC =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';
const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
const ICON_PAUSE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="5.5" width="3.5" height="13" rx="1"/><rect x="13.5" y="5.5" width="3.5" height="13" rx="1"/></svg>';
const ICON_TRASH =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9.5 7V4.5h5V7"/></svg>';

const fmtDur = (s) => {
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
const fmtShort = (day) =>
  parseYmd(day).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
const fmtLongYear = (day) =>
  parseYmd(day).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
const monthKey = (day) => day.slice(0, 7);
const monthLabel = (day) =>
  parseYmd(day).toLocaleDateString("es-MX", { month: "long", year: "numeric" });

function pickMime() {
  const opts = [
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
  ];
  if (!window.MediaRecorder?.isTypeSupported) return "";
  return opts.find((t) => MediaRecorder.isTypeSupported(t)) || "";
}

export function createVoice(ctx) {
  // ctx: { state, toast, esc, rerender, onAudioSaved(day) }
  const { state, toast, esc } = ctx;
  const v = {
    recordings: [],
    settings: {},
    urls: {},
    mode: "libre",
    topicOffset: 0,
    rec: null, // { status: 'recording' | 'preview' | 'saving', ... }
    playingId: null,
    compareKind: "lectura",
    script: { uid: null, text: "" },
  };

  const player = new Audio();
  player.preload = "auto";
  player.addEventListener("ended", () => setPlaying(null));
  player.addEventListener("pause", () => setPlaying(null));

  function setPlaying(id) {
    v.playingId = id;
    for (const b of document.querySelectorAll("[data-act='v-play']")) {
      const on = b.dataset.id === id;
      b.classList.toggle("playing", on);
      b.innerHTML = on ? ICON_PAUSE : ICON_PLAY;
      b.setAttribute("aria-label", on ? "Pausar" : "Reproducir");
    }
  }

  // ---------------------------------------------------------------
  // Datos
  // ---------------------------------------------------------------
  async function load() {
    v.recordings = await state.store.listRecordings();
    refreshUrls();
  }

  // Los enlaces se piden por adelantado para que "play" sea inmediato
  // (Safari en iPhone exige reproducir justo al tocar).
  async function refreshUrls() {
    try {
      v.urls = await state.store.audioUrls(v.recordings.slice(0, 300));
    } catch {
      /* se reintenta al reproducir */
    }
  }

  function reset() {
    stopRecording(true);
    player.pause();
    v.recordings = [];
    v.urls = {};
  }

  // ---------------------------------------------------------------
  // Tema del día
  // ---------------------------------------------------------------
  function topicFor(day) {
    const n = Math.round(parseYmd(day).getTime() / 86400000);
    const i = (((n * 17 + v.topicOffset) % TOPICS.length) + TOPICS.length) % TOPICS.length;
    return TOPICS[i];
  }

  // ---------------------------------------------------------------
  // Mi guion (se guarda solo en este dispositivo, por usuario)
  // ---------------------------------------------------------------
  const scriptKey = () => `constancia-guion-${state.user?.id ?? "demo"}`;

  function getScript() {
    const key = scriptKey();
    if (v.script.uid !== key) {
      let text = "";
      try {
        text = localStorage.getItem(key) || "";
      } catch {
        /* sin almacenamiento */
      }
      v.script = { uid: key, text };
    }
    return v.script.text;
  }

  function openScript() {
    ctx.openSheet(`
      <form id="script-form">
        <h2>Mi guion</h2>
        <label class="field"><span>Pega o escribe tu guion <small>(en español)</small></span>
          <textarea name="script" rows="10" maxlength="${SCRIPT_MAX_CHARS}" placeholder="Ej. ¿Por qué un motor eléctrico gira? Hoy te lo explico con un imán y un pedazo de cable…">${esc(getScript())}</textarea></label>
        <div class="dlg-actions">
          <span class="spacer"></span>
          <button type="button" class="btn" data-sheet="close">Cancelar</button>
          <button type="submit" class="btn primary">Guardar</button>
        </div>
      </form>`);
    const f = document.getElementById("script-form");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = f.script.value.trim();
      const key = scriptKey();
      v.script = { uid: key, text };
      try {
        localStorage.setItem(key, text);
      } catch {
        toast("Tu guion se perderá al cerrar la app: no hay espacio en este dispositivo.", 5000);
      }
      ctx.closeSheet();
      ctx.rerender();
    });
  }

  // ---------------------------------------------------------------
  // Grabación
  // ---------------------------------------------------------------
  async function startRecording() {
    if (v.rec) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      toast("Este navegador no permite grabar audio.", 4000);
      return;
    }
    if (v.mode === "lectura" && !state.settings.reading_text) {
      openSettings();
      return;
    }
    if (v.mode === "guion" && !getScript()) {
      openScript();
      return;
    }
    player.pause();

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      toast("Necesito permiso para usar el micrófono. Actívalo en los ajustes del navegador.", 5000);
      return;
    }

    const mimeType = pickMime();
    let mr;
    try {
      mr = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64000,
      });
    } catch {
      mr = new MediaRecorder(stream);
    }

    const chunks = [];
    mr.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);

    let ac = null,
      analyser = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ac = new AC();
      analyser = ac.createAnalyser();
      analyser.fftSize = 1024;
      ac.createMediaStreamSource(stream).connect(analyser);
    } catch {
      /* sin medidor */
    }

    const rec = {
      status: "recording",
      mr,
      stream,
      ac,
      analyser,
      t0: performance.now(),
      kind: v.mode,
      maxSec: v.mode === "guion" ? SCRIPT_MAX_SEC : MAX_SEC,
      script: v.mode === "guion" ? getScript() : null,
      topic: v.mode === "libre" ? topicFor(ymd()) : (state.settings.reading_text || "").slice(0, 300),
      levels: Array(METER_BARS).fill(0),
      raf: 0,
      discard: false,
    };
    v.rec = rec;

    mr.onstop = () => {
      cleanupStream(rec);
      if (rec.discard) {
        try {
          rec.recognizer?.abort();
        } catch {
          /* nada */
        }
        v.rec = null;
        ctx.rerender();
        return;
      }
      const mime = (mr.mimeType || mimeType || "audio/mp4").split(";")[0];
      const blob = new Blob(chunks, { type: mime });
      rec.duration = Math.min(rec.duration ?? (performance.now() - rec.t0) / 1000, rec.maxSec);
      Object.assign(rec, { status: "preview", blob, mime, url: URL.createObjectURL(blob) });
      ctx.rerender();
      finishRecognition(rec).then(() => {
        rec.heardDone = true;
        if (v.rec === rec && (rec.transcript || rec.kind === "guion")) ctx.rerender();
      });
    };

    mr.start(1000);
    startRecognition(rec);
    if (rec.kind === "guion") keepAwake(rec);
    ctx.rerender();
    tick();
  }

  // Un guion largo da tiempo a que el teléfono apague la pantalla mientras lees.
  async function keepAwake(rec) {
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (rec.status === "recording" && v.rec === rec) rec.wakeLock = lock;
      else lock.release();
    } catch {
      /* no disponible */
    }
  }

  // Transcripción en vivo con el reconocimiento de voz del sistema (gratis).
  function startRecognition(rec) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    rec.finals = [];
    rec.interim = "";
    if (!SR || !transcribeOn()) return;
    try {
      const r = new SR();
      r.lang = rec.kind === "guion" ? SCRIPT_LANG : langCode(state.settings?.language);
      r.continuous = true;
      r.interimResults = true;
      r.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) rec.finals.push(t.trim());
          else interim += t;
        }
        rec.interim = interim.trim();
        const el = document.getElementById("live-text");
        if (el) el.textContent = [...rec.finals, rec.interim].join(" ").slice(-220);
      };
      // Safari a veces corta el reconocimiento: se reinicia mientras sigas grabando.
      r.onend = () => {
        if (v.rec === rec && rec.status === "recording") {
          try {
            r.start();
          } catch {
            /* sin reconocimiento */
          }
        } else {
          rec.recDone?.();
        }
      };
      r.onerror = () => {};
      r.start();
      rec.recognizer = r;
    } catch {
      /* sin transcripción */
    }
  }

  function finishRecognition(rec) {
    if (!rec.recognizer) return Promise.resolve();
    return new Promise((res) => {
      rec.recDone = res;
      try {
        rec.recognizer.stop();
      } catch {
        res();
      }
      setTimeout(res, 1500);
    }).then(() => {
      rec.transcript = [...rec.finals, rec.interim].join(" ").replace(/\s+/g, " ").trim();
    });
  }

  function tick() {
    const rec = v.rec;
    if (!rec || rec.status !== "recording") return;
    const el = (performance.now() - rec.t0) / 1000;
    if (el >= rec.maxSec) {
      stopRecording();
      return;
    }
    const time = document.getElementById("rec-time");
    if (time) time.textContent = `${fmtDur(el)} / ${fmtDur(rec.maxSec)}`;
    const ring = document.getElementById("rec-ring");
    if (ring) ring.style.strokeDashoffset = String(339.3 * (1 - el / rec.maxSec));

    if (rec.analyser) {
      const buf = new Uint8Array(rec.analyser.fftSize);
      rec.analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += ((x - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / buf.length);
      rec.levels.push(Math.min(1, rms * 4));
      rec.levels.shift();
      const bars = document.querySelectorAll("#meter i");
      bars.forEach((b, i) => (b.style.transform = `scaleY(${0.08 + rec.levels[i] * 0.92})`));
    }
    rec.raf = requestAnimationFrame(tick);
  }

  function stopRecording(discard = false) {
    const rec = v.rec;
    if (!rec || rec.status !== "recording") return;
    rec.discard = discard;
    rec.duration = (performance.now() - rec.t0) / 1000;
    cancelAnimationFrame(rec.raf);
    try {
      rec.mr.stop();
    } catch {
      cleanupStream(rec);
      v.rec = null;
    }
  }

  function cleanupStream(rec) {
    cancelAnimationFrame(rec.raf);
    rec.stream?.getTracks().forEach((t) => t.stop());
    rec.wakeLock?.release().catch(() => {});
    try {
      rec.ac?.close();
    } catch {
      /* ya cerrado */
    }
  }

  function discardPreview() {
    if (v.rec?.url) URL.revokeObjectURL(v.rec.url);
    v.rec = null;
    ctx.rerender();
  }

  async function savePreview() {
    const rec = v.rec;
    if (!rec || rec.status !== "preview") return;
    if (rec.duration < MIN_SEC) {
      toast("Graba al menos 3 segundos.");
      return;
    }
    rec.status = "saving";
    ctx.rerender();
    try {
      const row = await state.store.saveRecording({
        day: ymd(),
        kind: rec.kind,
        topic: rec.topic,
        duration_sec: Math.round(rec.duration * 10) / 10,
        blob: rec.blob,
        mime: rec.mime,
        transcript: rec.transcript ? rec.transcript.slice(0, 5000) : null,
        word_count: rec.transcript ? rec.transcript.split(/\s+/).filter(Boolean).length : null,
      });
      v.recordings.unshift(row);
      v.urls[row.id] = rec.url; // reproducir el archivo local mientras tanto
      v.rec = null;
      toast("Audio guardado 🎙️");
      await ctx.onAudioSaved(row.day);
      refreshUrls();
    } catch (e) {
      rec.status = "preview";
      toast("No se guardó: " + e.message, 5000);
    }
    ctx.rerender();
  }

  // ---------------------------------------------------------------
  // Reproducción
  // ---------------------------------------------------------------
  async function play(id) {
    if (v.playingId === id) {
      player.pause();
      return;
    }
    let url = v.urls[id];
    if (!url) {
      const rec = v.recordings.find((r) => r.id === id);
      try {
        const m = await state.store.audioUrls([rec]);
        url = m[id];
        v.urls[id] = url;
      } catch (e) {
        toast("No se pudo cargar el audio: " + e.message, 4000);
        return;
      }
    }
    player.src = url;
    player
      .play()
      .then(() => setPlaying(id))
      .catch(() => toast("Toca otra vez para reproducir."));
  }

  async function remove(id) {
    const rec = v.recordings.find((r) => r.id === id);
    if (!rec) return;
    if (!confirm(`¿Borrar el audio del ${fmtLongYear(rec.day)}? No se puede deshacer.`)) return;
    if (v.playingId === id) player.pause();
    try {
      await state.store.deleteRecording(rec);
      v.recordings = v.recordings.filter((r) => r.id !== id);
      toast("Audio borrado");
    } catch (e) {
      toast("No se pudo borrar: " + e.message, 4000);
    }
    ctx.rerender();
  }

  // ---------------------------------------------------------------
  // Ajustes (idioma y texto de lectura)
  // ---------------------------------------------------------------
  const $dlg = document.getElementById("voice-dialog");
  const $vform = document.getElementById("voice-form");

  function openSettings() {
    $vform.language.value = state.settings.language || "";
    $vform.reading_text.value = state.settings.reading_text || "";
    $vform.transcribe.checked = transcribeOn();
    $vform.querySelector(".no-sr").hidden = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    $dlg.showModal();
  }

  document.getElementById("voice-cancel").addEventListener("click", () => $dlg.close());
  $vform.addEventListener("submit", async (e) => {
    e.preventDefault();
    const s = {
      language: $vform.language.value.trim() || null,
      reading_text: $vform.reading_text.value.trim() || null,
    };
    try {
      localStorage.setItem("constancia-transcribe", $vform.transcribe.checked ? "1" : "0");
    } catch {
      /* nada */
    }
    try {
      await ctx.saveSettings(s);
      $dlg.close();
      toast("Ajustes guardados");
      ctx.rerender();
    } catch (err) {
      toast("No se guardó: " + err.message, 4000);
    }
  });

  // ---------------------------------------------------------------
  // Vista
  // ---------------------------------------------------------------
  function render() {
    const today = ymd();
    const lang = state.settings.language || "el idioma que aprendes";
    const todays = v.recordings.filter((r) => r.day === today);
    const thisMonth = monthKey(today);
    const readingDone = v.recordings.some((r) => r.kind === "lectura" && monthKey(r.day) === thisMonth);

    return `
      <header class="top">
        <h1>Voz</h1>
        <button class="btn" data-act="v-settings">⚙︎ Ajustes</button>
      </header>

      ${recorderCard(today, lang, todays.length, readingDone)}
      ${v.mode === "guion" ? "" : compareCard() + historyList()}
    `;
  }

  function recorderCard(today, lang, countToday, readingDone) {
    const r = v.rec;
    const recording = r?.status === "recording";
    const locked = !!r; // no cambiar de modo mientras grabas o revisas

    const seg = `
      <div class="seg v-seg three">
        <button class="${v.mode === "libre" ? "on" : ""}" data-act="v-mode" data-mode="libre" ${locked ? "disabled" : ""}>Tema libre</button>
        <button class="${v.mode === "lectura" ? "on" : ""}" data-act="v-mode" data-mode="lectura" ${locked ? "disabled" : ""}>Lectura del mes</button>
        <button class="${v.mode === "guion" ? "on" : ""}" data-act="v-mode" data-mode="guion" ${locked ? "disabled" : ""}>Mi guion</button>
      </div>`;

    let prompt;
    if (v.mode === "libre") {
      const topic = r ? r.topic : topicFor(today);
      prompt = `
        <div class="v-topic">
          <div class="label">Tema de hoy</div>
          <p>${esc(topic)}</p>
          <div class="v-sub">Habla en ${esc(lang)} durante 1 minuto.</div>
          ${!locked ? `<button class="link-btn" data-act="v-next-topic">↻ Otro tema</button>` : ""}
        </div>`;
    } else if (v.mode === "guion") {
      prompt = scriptPrompt(r);
    } else if (!state.settings.reading_text) {
      prompt = `
        <div class="v-topic">
          <div class="label">Lectura del mes</div>
          <p class="muted">Elige un texto corto en ${esc(lang)} (un párrafo) y léelo en voz alta una vez al mes. Como siempre es el mismo, vas a notar clarito cómo mejora tu pronunciación.</p>
          <button class="btn primary" data-act="v-settings">Escribir mi texto</button>
        </div>`;
    } else {
      prompt = `
        <div class="v-topic">
          <div class="label">Lectura del mes · ${readingDone ? '<span class="ok-text">✔ grabada este mes</span>' : "pendiente este mes"}</div>
          <div class="v-reading">${esc(state.settings.reading_text)}</div>
          ${!locked ? `<button class="link-btn" data-act="v-settings">Editar texto</button>` : ""}
        </div>`;
    }

    let action;
    if (!r || recording) {
      action = `
        <div class="rec-wrap">
          <button class="rec-btn ${recording ? "on" : ""}" data-act="${recording ? "v-stop" : "v-record"}"
            aria-label="${recording ? "Detener" : "Grabar"}">
            <svg class="rec-ring" viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="54" class="track"/>
              <circle cx="60" cy="60" r="54" class="prog" id="rec-ring"
                style="stroke-dasharray:339.3;stroke-dashoffset:${recording ? 339.3 : 339.3}"/>
            </svg>
            <span class="rec-icon">${recording ? ICON_STOP : ICON_MIC}</span>
          </button>
          ${
            recording
              ? `<div class="rec-time" id="rec-time">0:00 / ${fmtDur(r.maxSec)}</div>
                 <div class="meter" id="meter">${"<i></i>".repeat(METER_BARS)}</div>
                 ${r.recognizer ? `<div class="live-text" id="live-text">Escuchando…</div>` : ""}
                 <button class="link-btn" data-act="v-cancel">Cancelar</button>`
              : `<div class="rec-hint">${
                  v.mode === "guion"
                    ? getScript()
                      ? "Toca para grabar y lee tu guion · hasta 5 minutos"
                      : "Primero agrega tu guion"
                    : countToday
                    ? `✔ Hoy ya grabaste ${countToday === 1 ? "un audio" : countToday + " audios"}. Puedes grabar otro.`
                    : "Toca para grabar · se detiene sola al minuto"
                }</div>`
          }
        </div>`;
    } else if (r.kind === "guion") {
      action = scriptResults(r);
    } else {
      const saving = r.status === "saving";
      action = `
        <div class="v-preview">
          <div class="label">Escúchate antes de guardar · ${fmtDur(r.duration)}</div>
          <audio controls src="${r.url}" preload="auto"></audio>
          ${
            r.recognizer
              ? `<div class="transcript">${r.transcript ? esc(r.transcript) : '<span class="muted">Transcribiendo…</span>'}</div>
                 ${statsLine({ transcript: r.transcript, duration_sec: r.duration })}`
              : ""
          }
          <div class="v-actions">
            <button class="btn" data-act="v-discard" ${saving ? "disabled" : ""}>Repetir</button>
            <button class="btn primary" data-act="v-save" ${saving ? "disabled" : ""}>${saving ? "Guardando…" : "Guardar"}</button>
          </div>
        </div>`;
    }

    return `<section class="card v-card">${seg}${prompt}${action}</section>`;
  }

  function scriptPrompt(r) {
    const text = r ? r.script : getScript();
    if (!text) {
      return `
        <div class="v-topic">
          <div class="label">Mi guion</div>
          <p class="muted">Pega el guion de tu próximo video, léelo en voz alta y mira tu ritmo y tus muletillas en español.</p>
          <button class="btn primary" data-act="v-script">Agregar mi guion</button>
        </div>`;
    }
    const n = countWords(text);
    return `
      <div class="v-topic">
        <div class="label">Mi guion · ${n} ${n === 1 ? "palabra" : "palabras"}</div>
        <div class="v-reading ${r?.status === "recording" ? "script-live" : ""}" tabindex="0">${esc(text)}</div>
        ${!r ? `<button class="link-btn" data-act="v-script">Editar guion</button>` : ""}
      </div>`;
  }

  function scriptResults(r) {
    const waiting = r.recognizer && !r.heardDone;
    const st = rehearsalStats(r);
    const cell = (value, label) => `<div><b>${value}</b><span>${label}</span></div>`;
    let detail;
    if (waiting) {
      detail = `<p class="muted small">Transcribiendo…</p>`;
    } else if (st.heard) {
      detail = `
        <p class="muted small">Se escucharon ${st.words} palabras; tu guion tiene ${st.scriptWords}.${
          st.extra.length
            ? ` Muletillas que no están en el guion: ${st.extra.map((f) => `«${esc(f.word)}» ×${f.n}`).join(", ")}.`
            : ""
        }</p>
        <details class="tr-details"><summary>Ver transcripción</summary><p>${esc(r.transcript)}</p></details>`;
    } else {
      detail = `<p class="muted small">No hubo transcripción, así que no se contaron muletillas. El ritmo es un estimado: supone que leíste el guion completo. ${
        transcribeOn()
          ? "La transcripción funciona en Chrome y en Safari, si el navegador lo permite."
          : "Activa «Transcribir mientras grabo» en Ajustes."
      }</p>`;
    }
    return `
      <div class="v-preview">
        <div class="label">Resultados del ensayo</div>
        <div class="script-stats">
          ${cell(fmtDur(r.duration), "duración")}
          ${cell(waiting ? "…" : (st.heard ? "" : "~") + st.wpm, "palabras por minuto")}
          ${cell(waiting ? "…" : st.heard ? st.fillers : "–", st.fillers === 1 ? "muletilla" : "muletillas")}
        </div>
        ${detail}
        <audio controls src="${r.url}" preload="auto"></audio>
        <p class="muted small">Este audio no se guarda en tu historial de idiomas.</p>
        <div class="v-actions">
          <button class="btn" data-act="v-script-edit">Editar guion</button>
          <button class="btn primary" data-act="v-script-again">Ensayar otra vez</button>
        </div>
        <button class="link-btn" data-act="v-discard">Terminar</button>
      </div>`;
  }

  function compareCard() {
    const list = v.recordings
      .filter((r) => r.kind === v.compareKind)
      .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    const tabs = `
      <div class="seg v-seg small">
        <button class="${v.compareKind === "lectura" ? "on" : ""}" data-act="v-compare" data-kind="lectura">Lecturas</button>
        <button class="${v.compareKind === "libre" ? "on" : ""}" data-act="v-compare" data-kind="libre">Tema libre</button>
      </div>`;

    let body;
    if (list.length < 2) {
      body = `<p class="muted">${
        v.compareKind === "lectura"
          ? "Cuando tengas dos lecturas (por ejemplo, este mes y el siguiente) podrás escucharlas una tras otra."
          : "Cuando tengas dos audios podrás comparar el primero con el más reciente."
      }</p>`;
    } else {
      const first = list[0];
      const last = list[list.length - 1];
      const days = Math.round((parseYmd(last.day) - parseYmd(first.day)) / 86400000);
      body = `
        <div class="v-compare">
          ${compareRow("Primera", first)}
          ${compareRow("Más reciente", last)}
        </div>
        <p class="muted small">${list.length} grabaciones · ${days} ${days === 1 ? "día" : "días"} entre la primera y la última</p>`;
    }
    return `
      <h2 class="section-title">Día 1 vs hoy</h2>
      <section class="card">${tabs}${body}</section>`;
  }

  function compareRow(label, r) {
    return `
      <div class="v-row">
        ${playBtn(r.id)}
        <div class="v-row-text">
          <span class="name">${label}</span>
          <span class="min">${fmtLongYear(r.day)} · ${fmtDur(r.duration_sec)}${statsText(r) ? " · " + statsText(r) : ""}</span>
        </div>
      </div>`;
  }

  function statsText(r) {
    const st = speechStats(r, state.settings?.language);
    if (!st) return "";
    return `${st.wpm} pal/min · ${st.fillers} ${st.fillers === 1 ? "muletilla" : "muletillas"}`;
  }
  function statsLine(r) {
    const t = statsText(r);
    return t ? `<div class="muted small">${t}</div>` : "";
  }

  function playBtn(id) {
    const on = v.playingId === id;
    return `<button class="play-btn ${on ? "playing" : ""}" data-act="v-play" data-id="${id}" aria-label="${on ? "Pausar" : "Reproducir"}">${on ? ICON_PAUSE : ICON_PLAY}</button>`;
  }

  function historyList() {
    if (!v.recordings.length) {
      return `
        <h2 class="section-title">Historial</h2>
        <div class="card empty small-empty"><p>Tus grabaciones aparecerán aquí.</p></div>`;
    }
    const groups = new Map();
    for (const r of v.recordings) {
      const k = monthKey(r.day);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    return `
      <h2 class="section-title">Historial</h2>
      ${[...groups.values()]
        .map(
          (list) => `
        <div class="v-month">
          <div class="label">${esc(monthLabel(list[0].day))} · ${list.length}</div>
          <ul class="v-list">
            ${list
              .map(
                (r) => `
              <li class="v-row">
                ${playBtn(r.id)}
                <div class="v-row-text">
                  <span class="name">${esc(fmtShort(r.day))} <span class="badge ${r.kind}">${r.kind === "lectura" ? "Lectura" : "Libre"}</span></span>
                  <span class="min">${statsText(r) || (r.topic ? esc(r.topic) : "")}</span>
                  ${r.transcript ? `<details class="tr-details"><summary>Ver transcripción</summary><p>${esc(r.transcript)}</p></details>` : ""}
                </div>
                <span class="dur">${fmtDur(r.duration_sec)}</span>
                <button class="icon-btn trash" data-act="v-delete" data-id="${r.id}" aria-label="Borrar audio">${ICON_TRASH}</button>
              </li>`
              )
              .join("")}
          </ul>
        </div>`
        )
        .join("")}`;
  }

  // ---------------------------------------------------------------
  // Eventos
  // ---------------------------------------------------------------
  function handle(el, act) {
    switch (act) {
      case "v-record":
        return startRecording();
      case "v-stop":
        return stopRecording();
      case "v-cancel":
        return stopRecording(true);
      case "v-save":
        return savePreview();
      case "v-discard":
        return discardPreview();
      case "v-script":
        return openScript();
      case "v-script-edit":
        discardPreview();
        return openScript();
      case "v-script-again":
        discardPreview();
        return startRecording();
      case "v-play":
        return play(el.dataset.id);
      case "v-delete":
        return remove(el.dataset.id);
      case "v-settings":
        return openSettings();
      case "v-mode":
        v.mode = el.dataset.mode;
        return ctx.rerender();
      case "v-compare":
        v.compareKind = el.dataset.kind;
        return ctx.rerender();
      case "v-next-topic":
        v.topicOffset++;
        return ctx.rerender();
    }
  }

  // Si sales de la pantalla mientras grabas, la grabación se detiene
  // y queda lista para revisar.
  function onLeave() {
    stopRecording();
  }

  return {
    load,
    reset,
    render,
    handle,
    onLeave,
    refreshUrls,
    get recordings() {
      return v.recordings;
    },
  };
}
