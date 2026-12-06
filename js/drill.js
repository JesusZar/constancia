// Práctica diaria: las 1500 palabras más usadas del inglés.
// 1) Dices la palabra en inglés: se califica la pronunciación.
// 2) Explicas qué significa (voz en español o escrito): se compara con el
//    significado y, si no coincide palabra por palabra, tú confirmas.
// La calificación final es la menor de las dos y programa el repaso.
// Cuenta el tiempo: 10 min = versión mínima, 20 min = tarea completa.
import { ymd, addDays, parseYmd } from "./streaks.js";

export const GOAL_SEC = 20 * 60;
export const MIN_SEC = 10 * 60;
const SAVE_EVERY = 20; // segundos
const LISTEN_MAX = 6000; // ms

const EXTRA_ACCEPT = {
  a: ["uh", "ah", "eh", "ay"],
  i: ["eye", "aye", "hi"],
  the: ["duh", "da", "thee"],
  an: ["and", "in"],
  of: ["off", "ov"],
  to: ["too", "two"],
  you: ["u", "ya", "yo"],
  okay: ["ok", "o.k."],
  ok: ["okay"],
};

const ICON_MIC =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';
const ICON_SPEAK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const norm = (s) =>
  (s || "")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function lev(a, b) {
  const m = a.length,
    n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

// Clave de sonido aproximada (estilo Metaphone simplificado)
function soundKey(w) {
  let s = w.toLowerCase().replace(/[^a-z]/g, "");
  s = s
    .replace(/^kn|^gn|^pn|^wr/, (m) => m[1])
    .replace(/^x/, "s")
    .replace(/^wh/, "w")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/sch/g, "sk")
    .replace(/th/g, "0")
    .replace(/sh|ch|tch/g, "x")
    .replace(/c(?=[iey])/g, "s")
    .replace(/c|q/g, "k")
    .replace(/dg(?=[iey])/g, "j")
    .replace(/gh(?![aeiou])/g, "")
    .replace(/g(?=[iey])/g, "j")
    .replace(/x/g, "ks")
    .replace(/z/g, "s")
    .replace(/v/g, "f")
    .replace(/(?!^)[aeiouy]/g, "")
    .replace(/(.)\1+/g, "$1")
    .replace(/[wh](?![aeiou])/g, "");
  return s;
}

// Califica lo que reconoció el sistema contra la palabra esperada.
export function gradeSpeech(entry, alternatives) {
  const [word, , , , forms = [], homos = []] = entry;
  const exact = new Set([word, ...homos, ...(EXTRA_ACCEPT[word] || [])].map(norm));
  const near = new Set(forms.map(norm));
  const alts = alternatives.map((a) => ({ ...a, toks: norm(a.text).split(" ").filter(Boolean) })).filter((a) => a.toks.length);
  if (!alts.length) return { grade: null, heard: "" };
  const heard = alternatives[0].text.trim();

  for (let i = 0; i < alts.length; i++) {
    if (alts[i].toks.some((t) => exact.has(t))) {
      const lowConf = alts[i].confidence > 0 && alts[i].confidence < 0.35;
      // Si solo apareció en una alternativa secundaria, el sistema dudó.
      return { grade: i === 0 && !lowConf ? "bien" : "regular", heard };
    }
  }
  if (alts.some((a) => a.toks.some((t) => near.has(t)))) return { grade: "regular", heard };

  const wk = soundKey(word);
  let best = 0;
  for (const a of alts) {
    for (const t of a.toks) {
      const r = 1 - lev(t, word) / Math.max(t.length, word.length);
      best = Math.max(best, r);
      if (wk.length > 1 && soundKey(t) === wk) best = Math.max(best, 0.8);
    }
  }
  return { grade: best >= 0.72 ? "regular" : "mal", heard };
}

// Siguiente repaso según la calificación
export function scheduleWord(p, grade, today = ymd()) {
  let { interval_days: iv = 0, ease = 2.5, reps = 0, lapses = 0, seen = 0 } = p || {};
  seen += 1;
  if (grade === "bien") {
    iv = reps === 0 ? (seen === 1 ? 14 : 4) : Math.max(iv + 3, Math.round(iv * ease));
    ease = Math.min(3, ease + 0.05);
    reps += 1;
  } else if (grade === "regular") {
    // más o menos: vuelve antes de lo que tocaba
    iv = reps === 0 ? 2 : Math.max(2, Math.min(7, Math.round(iv * 0.5)));
    ease = Math.max(1.3, ease - 0.1);
    reps += 1;
  } else {
    iv = 0; // hoy mismo
    ease = Math.max(1.3, ease - 0.2);
    reps = 0;
    lapses += 1;
  }
  return {
    interval_days: iv,
    ease: Math.round(ease * 100) / 100,
    reps,
    lapses,
    seen,
    last_grade: grade,
    due: addDays(today, iv),
  };
}

// ---------- Comparar tu explicación con el significado ----------
const STOP_ES = new Set(
  "el la los las un una unos unas de del a al y o u que es en por para con sin se lo le les su sus mi mis tu tus como cuando donde algo alguien cosa cosas hacer ser estar muy mas pues este esta esto eso esa ese es son significa significado quiere decir dice creo pienso seria osea sea tipo como cuando alguna algun yo tu el ella nos ellos me te si no ya cuando porque pero entonces bueno ehh eh este".split(" ")
);
function normEs(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function stemEs(w) {
  const suf = ["amientos", "imientos", "amiento", "imiento", "aciones", "iciones", "mente", "acion", "icion", "ando", "iendo", "yendo", "aron", "ieron", "aban", "ados", "idos", "adas", "idas", "aba", "ado", "ido", "ada", "ida", "ar", "er", "ir", "es", "os", "as", "o", "a", "e", "s"];
  for (const x of suf) if (w.endsWith(x) && w.length - x.length >= 3) return w.slice(0, -x.length);
  return w;
}
const contentStems = (text) =>
  normEs(text)
    .split(" ")
    .filter((t) => t.length > 1 && !STOP_ES.has(t))
    .map(stemEs);

export function meaningMatches(meaning, answer) {
  const target = new Set(contentStems(meaning.replace(/\(([^)]*)\)/g, " $1 ")));
  const said = contentStems(answer);
  for (const a of said) {
    for (const t of target) {
      if (a === t) return true;
      const short = a.length < t.length ? a : t;
      const long = a.length < t.length ? t : a;
      if (short.length >= 4 && long.startsWith(short)) return true;
    }
  }
  return false;
}

export function createDrill(ctx) {
  // ctx: { state, toast, esc, rerender, onTimeChange(day, seconds) }
  const { state, toast, esc } = ctx;
  const d = {
    words: null, // [[word, ipa, es, ex, forms, homos], …]
    byWord: new Map(),
    progress: new Map(), // word → fila
    s: null, // sesión
  };

  const todaySec = () => state.practice.get(ymd()) || 0;

  async function load() {
    if (!d.words) {
      const mod = await import("./words-en.js");
      d.words = mod.WORDS;
      d.byWord = new Map(d.words.map((w) => [w[0], w]));
    }
    const rows = await state.store.list("word_progress", "word", true);
    d.progress = new Map(rows.map((r) => [r.word, r]));
  }
  function reset() {
    endSession(true);
    d.progress = new Map();
  }

  function stats() {
    const t = ymd();
    let mastered = 0,
      learning = 0,
      due = 0;
    for (const p of d.progress.values()) {
      if (p.interval_days >= 21) mastered++;
      else learning++;
      if (p.due <= t) due++;
    }
    return { mastered, learning, due, fresh: (d.words?.length || 1500) - d.progress.size };
  }

  // ---------------------------------------------------------------
  // Cola de palabras: primero repasos pendientes, mezclados con nuevas
  // ---------------------------------------------------------------
  function buildQueue() {
    const t = ymd();
    const due = [...d.progress.values()]
      .filter((p) => p.due <= t)
      .sort(() => Math.random() - 0.5)
      .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
      .map((p) => p.word);
    const fresh = d.words.map((w) => w[0]).filter((w) => !d.progress.has(w));
    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }
    const q = [];
    while (due.length || fresh.length) {
      if (due.length) q.push(due.shift());
      if (due.length) q.push(due.shift());
      if (fresh.length) q.push(fresh.shift());
      if (q.length > 400) break;
    }
    return q;
  }

  // ---------------------------------------------------------------
  // Sesión y cronómetro
  // ---------------------------------------------------------------
  function startSession() {
    if (!d.words) return toast("Cargando palabras…");
    window.speechSynthesis?.cancel();
    d.s = {
      queue: buildQueue(),
      current: null,
      phase: "ask", // ask | listening | result
      result: null,
      lastTick: Date.now(),
      unsaved: 0,
      timer: null,
      count: 0,
      tally: { bien: 0, regular: 0, mal: 0 },
      reached10: todaySec() >= MIN_SEC,
      reached20: todaySec() >= GOAL_SEC,
    };
    next();
    d.s.timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", onVisibility);
  }

  function onVisibility() {
    if (!d.s) return;
    if (document.visibilityState === "hidden") {
      tick();
      saveTime();
    } else {
      d.s.lastTick = Date.now(); // no contar el tiempo fuera de la app
    }
  }

  function tick() {
    const s = d.s;
    if (!s || document.visibilityState === "hidden") return;
    const now = Date.now();
    const delta = Math.min(5, (now - s.lastTick) / 1000);
    s.lastTick = now;
    const t = ymd();
    const sec = Math.min(86400, (state.practice.get(t) || 0) + delta);
    state.practice.set(t, sec);
    s.unsaved += delta;
    updateClock(sec);
    if (!s.reached10 && sec >= MIN_SEC) {
      s.reached10 = true;
      ctx.onTimeChange(t, sec);
      toast("⏱ 10 minutos: tu tarea ya cuenta como mínimo. ¡Vamos por los 20!", 4000);
    }
    if (!s.reached20 && sec >= GOAL_SEC) {
      s.reached20 = true;
      ctx.onTimeChange(t, sec);
      saveTime();
      celebrate();
    }
    if (s.unsaved >= SAVE_EVERY) saveTime();
  }

  function updateClock(sec) {
    const el = document.getElementById("dr-time");
    if (el) el.textContent = `${fmt(sec)} / ${fmt(GOAL_SEC)}`;
    const bar = document.getElementById("dr-bar");
    if (bar) bar.style.width = Math.min(100, (sec / GOAL_SEC) * 100) + "%";
  }

  async function saveTime() {
    const s = d.s;
    if (s) s.unsaved = 0;
    const t = ymd();
    const seconds = Math.round(state.practice.get(t) || 0);
    try {
      await ctx.sync.run("upsertDay", ["practice_time", { day: t, seconds, updated_at: new Date().toISOString() }]);
    } catch {
      /* se reintenta en el siguiente guardado */
    }
  }

  function endSession(silent = false) {
    const s = d.s;
    if (!s) return;
    tick();
    clearInterval(s.timer);
    stopListening(true);
    document.removeEventListener("visibilitychange", onVisibility);
    saveTime();
    d.s = null;
    if (!silent) {
      const sec = todaySec();
      const msg =
        sec >= GOAL_SEC
          ? "¡Meta de 20 minutos cumplida! 🔥"
          : sec >= MIN_SEC
            ? `Llevas ${Math.floor(sec / 60)} min: cuenta como mínimo. Te faltan ${Math.ceil((GOAL_SEC - sec) / 60)} para completarla.`
            : `Llevas ${Math.floor(sec / 60)} min hoy. Necesitas 10 para el mínimo.`;
      toast(`${s.count} palabras practicadas · ${msg}`, 5000);
      ctx.rerender();
    }
  }

  function celebrate() {
    ctx.openSheet(`
      <div class="celebrate">
        <div class="cel-emoji">🎉</div>
        <h2>¡20 minutos de vocabulario!</h2>
        <p class="muted">Tu tarea de hoy quedó completa. Puedes seguir practicando o pasar a tu lectura.</p>
        <div class="dlg-actions">
          <button class="btn" data-sheet="close" id="cel-end">Terminar</button>
          <span class="spacer"></span>
          <button class="btn primary" data-sheet="close">Seguir practicando</button>
        </div>
      </div>`);
    document.getElementById("cel-end").addEventListener("click", () => endSession());
  }

  function next() {
    const s = d.s;
    if (!s.queue.length) s.queue = buildQueue();
    s.current = s.queue.shift();
    s.phase = "ask";
    s.result = null;
    s.pron = null;
    s.meaning = null;
    s.typeOnly = false;
    ctx.rerender();
  }

  // ---------------------------------------------------------------
  // Escuchar y calificar
  // ---------------------------------------------------------------
  function srSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  // Escucha con el reconocimiento de voz del sistema.
  // onDone(alternativas, textoCompleto, error)
  function listen(lang, maxMs, onDone) {
    const s = d.s;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false;
    window.speechSynthesis?.cancel();
    const r = new SR();
    const long = lang !== "en-US";
    r.lang = lang;
    r.interimResults = true;
    r.continuous = long;
    r.maxAlternatives = long ? 1 : 5;
    const alts = [];
    const finals = [];
    let interim = "";
    let err = null;
    r.onresult = (e) => {
      interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) {
          finals.push(res[0].transcript.trim());
          if (!long) for (let k = 0; k < res.length; k++) alts.push({ text: res[k].transcript, confidence: res[k].confidence || 0 });
        } else interim += res[0].transcript;
      }
      const el = document.getElementById("dr-heard");
      if (el) el.textContent = [...finals, interim].join(" ").trim() || "…";
    };
    r.onerror = (e) => {
      err = e.error;
    };
    r.onend = () => {
      clearTimeout(s.listenTimer);
      if (d.s !== s || s.recognizer !== r) return;
      s.recognizer = null;
      if (!alts.length && !long && interim) alts.push({ text: interim, confidence: 0 });
      const text = [...finals, interim].join(" ").replace(/\s+/g, " ").trim();
      onDone(alts, text, err === "not-allowed" || err === "service-not-allowed" ? "denied" : null);
    };
    s.recognizer = r;
    try {
      r.start();
    } catch {
      s.recognizer = null;
      return false;
    }
    s.listenTimer = setTimeout(() => stopListening(), maxMs);
    return true;
  }

  function stopListening(abort = false) {
    const s = d.s;
    if (!s?.recognizer) return;
    clearTimeout(s.listenTimer);
    const r = s.recognizer;
    try {
      abort ? r.abort() : r.stop();
    } catch {
      /* ya terminó */
    }
    if (abort) s.recognizer = null;
  }

  // ---------- Paso 1: pronunciación ----------
  function startPron() {
    const s = d.s;
    if (!s || s.phase !== "ask") return;
    const ok = listen("en-US", LISTEN_MAX, (alts, _text, err) => {
      if (err === "denied") {
        toast("Necesito permiso de micrófono y reconocimiento de voz. Mientras tanto, califícate tú.", 5000);
        s.phase = "self-pron";
        return ctx.rerender();
      }
      const { grade, heard } = gradeSpeech(d.byWord.get(s.current), alts);
      if (!grade) {
        s.phase = "ask";
        toast("No te escuché. Toca el micrófono y di la palabra en voz alta.");
        return ctx.rerender();
      }
      s.pron = { grade, heard };
      s.phase = "meaning";
      ctx.rerender();
    });
    if (!ok) {
      s.phase = "self-pron";
      return ctx.rerender();
    }
    s.phase = "listening";
    ctx.rerender();
  }

  // ---------- Paso 2: significado ----------
  function startMeaning() {
    const s = d.s;
    if (!s || s.phase !== "meaning") return;
    const ok = listen("es-MX", 12000, (_alts, text, err) => {
      if (err === "denied") {
        toast("No tengo permiso de reconocimiento de voz: escribe tu respuesta.", 4500);
        s.phase = "meaning";
        s.typeOnly = true;
        return ctx.rerender();
      }
      if (!text) {
        s.phase = "meaning";
        toast("No te escuché. Explica en español qué significa, o escríbelo.");
        return ctx.rerender();
      }
      evaluateMeaning(text);
    });
    if (!ok) {
      s.typeOnly = true;
      return ctx.rerender();
    }
    s.phase = "listening-meaning";
    ctx.rerender();
  }

  function evaluateMeaning(answer) {
    const s = d.s;
    const entry = d.byWord.get(s.current);
    if (meaningMatches(entry[2], answer)) {
      s.meaning = { grade: "bien", answer, auto: true };
      return finish();
    }
    // No coincidió con las palabras de la definición: tú decides si es lo mismo.
    s.meaning = { grade: null, answer, auto: false };
    s.phase = "confirm";
    ctx.rerender();
  }

  const RANK = { mal: 0, regular: 1, bien: 2 };
  const worst = (a, b) => (RANK[a] <= RANK[b] ? a : b);

  function finish({ override = false } = {}) {
    const s = d.s;
    applyGrade(worst(s.pron.grade, s.meaning.grade), { override });
  }

  async function applyGrade(grade, { override = false } = {}) {
    const s = d.s;
    const word = s.current;
    const prev = override ? s.result?.prevProgress : d.progress.get(word);
    const patch = scheduleWord(prev, grade);
    if (override && s.result) s.tally[s.result.grade]--;
    else s.count++;
    s.tally[grade]++;
    s.phase = "result";
    s.result = { grade, prevProgress: prev, patch };
    d.progress.set(word, { ...(prev || {}), word, ...patch });
    // Si salió mal, vuelve a aparecer en unas cuantas palabras
    s.queue = s.queue.filter((w) => w !== word);
    if (grade === "mal") s.queue.splice(Math.min(4 + Math.floor(Math.random() * 3), s.queue.length), 0, word);
    ctx.rerender();
    if (!override) setTimeout(() => speak(word), 250);
    try {
      await ctx.sync.run("upsertOn", ["word_progress", { word, ...patch, updated_at: new Date().toISOString() }, "user_id,word"]);
    } catch (e) {
      toast("No se guardó el progreso: " + e.message, 4000);
    }
  }

  function speak(text, rate = 0.9) {
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = rate;
    speechSynthesis.speak(u);
  }

  function nextLabel(patch) {
    if (patch.interval_days === 0) return "Te la vuelvo a preguntar en unos minutos y hoy otra vez.";
    if (patch.interval_days === 1) return "La repasas mañana.";
    return `La vuelves a ver en ${patch.interval_days} días.`;
  }

  // ---------------------------------------------------------------
  // Vista
  // ---------------------------------------------------------------
  function render() {
    if (d.s) return renderSession();
    const st = stats();
    const sec = todaySec();
    const pct = Math.min(100, (sec / GOAL_SEC) * 100);
    return `
      <section class="card drill-home">
        <div class="label">Práctica diaria · 1500 palabras más usadas</div>
        <div class="dh-time">${fmt(sec)} <small>/ 20:00 hoy</small></div>
        <div class="dr-bar-wrap"><div class="bar"><div style="width:${pct}%"></div></div><i class="mark10" title="10 min"></i></div>
        <p class="muted small">${
          sec >= GOAL_SEC
            ? "✔ Meta de hoy cumplida. Puedes seguir practicando."
            : sec >= MIN_SEC
              ? `✔ Mínimo cumplido. Te faltan ${Math.ceil((GOAL_SEC - sec) / 60)} min para completar la tarea.`
              : "Con 10 min la tarea cuenta como mínimo; con 20 queda completa."
        }</p>
        <button class="btn primary block big-start" data-act="d-start" ${d.words ? "" : "disabled"}>${d.words ? "▶ Iniciar práctica" : "Cargando…"}</button>
        <div class="dh-stats">
          <div><b>${st.due}</b><span>por repasar</span></div>
          <div><b>${st.learning}</b><span>aprendiendo</span></div>
          <div><b>${st.mastered}</b><span>dominadas</span></div>
          <div><b>${st.fresh}</b><span>sin ver</span></div>
        </div>
        ${linkHint()}
        ${!srSupported() ? `<p class="muted small">Este navegador no reconoce voz: podrás calificarte tú después de escuchar la pronunciación. En tu iPhone (Safari) o en Chrome funciona el reconocimiento.</p>` : ""}
      </section>`;
  }

  function linkHint() {
    const linked = state.tasks.filter((t) => t.auto_check === "vocab" && !t.archived_on);
    if (linked.length) return `<p class="muted small">⏱ Cuenta para: <b>${linked.map((t) => esc(t.name)).join(", ")}</b></p>`;
    return `<button class="btn block" data-act="d-make-task">Crear la tarea “Vocabulario 20 min” vinculada a este cronómetro</button>`;
  }

  function badge(g) {
    return { bien: "🟢 Bien", regular: "🟡 Más o menos", mal: "🔴 Mal" }[g] || "";
  }

  function renderSession() {
    const s = d.s;
    const sec = todaySec();
    const entry = d.byWord.get(s.current);
    const [word, ipa, es, ex] = entry;
    const rank = d.words.indexOf(entry) + 1;
    const p = d.progress.get(word);
    const top = `
      <div class="dr-top">
        <div class="dr-clock">⏱ <span id="dr-time">${fmt(sec)} / ${fmt(GOAL_SEC)}</span></div>
        <button class="btn" data-act="d-end">Terminar</button>
      </div>
      <div class="dr-bar-wrap"><div class="bar"><div id="dr-bar" style="width:${Math.min(100, (sec / GOAL_SEC) * 100)}%"></div></div><i class="mark10"></i></div>
      <div class="dr-tally"><span class="t-bien">✔ ${s.tally.bien}</span><span class="t-regular">≈ ${s.tally.regular}</span><span class="t-mal">✗ ${s.tally.mal}</span></div>`;
    const head = `
      <div class="dr-rank">#${rank} de 1500 ${p ? `· vista ${p.seen} ${p.seen === 1 ? "vez" : "veces"}` : "· nueva"}</div>
      <div class="dr-word ${s.phase === "ask" || s.phase === "listening" || s.phase === "self-pron" ? "" : "small"}">${esc(word)}</div>`;
    const steps = (n) => `
      <div class="dr-steps"><span class="${n === 1 ? "on" : "done"}">1 · Pronunciación</span><span class="${n === 2 ? "on" : ""}">2 · Significado</span></div>`;

    let body;
    if (s.phase === "ask" || s.phase === "listening") {
      const listening = s.phase === "listening";
      body = `
        <section class="card dr-card">
          ${steps(1)}${head}
          <button class="mic-btn ${listening ? "on" : ""}" data-act="${listening ? "d-stop" : "d-listen"}" aria-label="${listening ? "Detener" : "Decir la palabra"}">${ICON_MIC}</button>
          <div class="dr-heard" id="dr-heard">${listening ? "Escuchando…" : "Toca el micrófono y di la palabra en inglés"}</div>
          ${listening ? "" : `<button class="link-btn" data-act="d-dontknow">No me la sé</button>`}
        </section>`;
    } else if (s.phase === "self-pron") {
      body = `
        <section class="card dr-card">
          ${steps(1)}${head}
          <p class="muted">Dila en voz alta, escucha la pronunciación y califícate.</p>
          <button class="btn" data-act="d-speak">${ICON_SPEAK} Escuchar pronunciación</button>
          <div class="self-grades">
            <button class="g-mal" data-act="d-self-pron" data-g="mal">Mal</button>
            <button class="g-regular" data-act="d-self-pron" data-g="regular">Más o menos</button>
            <button class="g-bien" data-act="d-self-pron" data-g="bien">Bien</button>
          </div>
        </section>`;
    } else if (s.phase === "meaning" || s.phase === "listening-meaning") {
      const listening = s.phase === "listening-meaning";
      body = `
        <section class="card dr-card">
          ${steps(2)}${head}
          <div class="pron-line">Pronunciación: <b>${badge(s.pron.grade)}</b>${s.pron.heard ? ` · escuché “${esc(s.pron.heard)}”` : ""}</div>
          <div class="dr-q">¿Qué significa?</div>
          <p class="muted small">Explícalo con tus palabras, en español. No tiene que ser exacto: si lo entiendes, cuenta.</p>
          ${
            s.typeOnly
              ? ""
              : `<button class="mic-btn ${listening ? "on" : ""}" data-act="${listening ? "d-stop" : "d-listen-meaning"}" aria-label="${listening ? "Detener" : "Explicar el significado"}">${ICON_MIC}</button>
                 <div class="dr-heard" id="dr-heard">${listening ? "Escuchando… toca para terminar" : "Toca el micrófono y explícalo"}</div>`
          }
          ${
            listening
              ? ""
              : `<form class="mean-form" id="mean-form">
                   <input name="answer" autocomplete="off" placeholder="…o escríbelo aquí" ${s.typeOnly ? "autofocus" : ""} />
                   <button class="btn" type="submit">Comprobar</button>
                 </form>
                 <button class="link-btn" data-act="d-mean-dontknow">No sé qué significa</button>`
          }
        </section>`;
    } else if (s.phase === "confirm") {
      body = `
        <section class="card dr-card">
          ${steps(2)}${head}
          <div class="confirm-box">
            <div class="cb-row"><span class="label">Tu respuesta</span><p>“${esc(s.meaning.answer)}”</p></div>
            <div class="cb-row"><span class="label">Significado</span><p class="cb-mean">${esc(es)}</p></div>
            <div class="cb-row"><span class="label">Ejemplo</span><p><i>“${esc(ex)}”</i></p></div>
          </div>
          <div class="dr-q small">¿Quiere decir lo mismo?</div>
          <p class="muted small">No coincidió palabra por palabra. Si lo entendiste aunque lo dijeras diferente, marca “Sí”.</p>
          <div class="self-grades">
            <button class="g-mal" data-act="d-mean" data-g="mal">No</button>
            <button class="g-regular" data-act="d-mean" data-g="regular">Más o menos</button>
            <button class="g-bien" data-act="d-mean" data-g="bien">Sí, lo entendí</button>
          </div>
        </section>`;
    } else {
      const r = s.result;
      const label = { bien: "¡Muy bien!", regular: "Más o menos", mal: "Hay que practicarla" }[r.grade];
      const fixes = (kind, cur) =>
        ["bien", "regular", "mal"]
          .filter((g) => g !== cur)
          .map((g) => `<button class="link-btn" data-act="d-fix-${kind}" data-g="${g}">${{ bien: "bien", regular: "más o menos", mal: "mal" }[g]}</button>`)
          .join("");
      body = `
        <section class="card dr-card result r-${r.grade}">
          <div class="dr-verdict">${label}</div>
          <div class="dr-parts">
            <div><span>Pronunciación</span><b>${badge(s.pron.grade)}</b>${s.pron.heard ? `<small>Escuché “${esc(s.pron.heard)}”</small>` : ""}</div>
            <div><span>Significado</span><b>${badge(s.meaning.grade)}</b>${s.meaning.answer ? `<small>Dijiste “${esc(s.meaning.answer)}”</small>` : ""}</div>
          </div>
          <div class="dr-word small">${esc(word)}</div>
          <div class="dr-ipa">${esc(ipa)}</div>
          <div class="dr-say">
            <button class="btn" data-act="d-speak">${ICON_SPEAK} Pronunciación</button>
            <button class="btn" data-act="d-speak-slow">🐢 Lento</button>
          </div>
          <div class="dr-meaning">${esc(es)}</div>
          <div class="dr-example">
            <span>“${esc(ex)}”</span>
            <button class="icon-btn" data-act="d-speak-ex" aria-label="Escuchar ejemplo">${ICON_SPEAK}</button>
          </div>
          <p class="muted small">${nextLabel(r.patch)}</p>
          <div class="dr-fix">Corregir pronunciación: ${fixes("pron", s.pron.grade)}</div>
          <div class="dr-fix">Corregir significado: ${fixes("mean", s.meaning.grade)}</div>
          <button class="btn primary block big-start" data-act="d-next">Siguiente palabra →</button>
        </section>`;
    }
    return top + body;
  }

  // El formulario de "escríbelo" no pasa por data-act
  function bind(root) {
    const f = root.querySelector("#mean-form");
    f?.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = f.answer.value.trim();
      if (!v) return toast("Escribe qué significa, o toca “No sé qué significa”.");
      evaluateMeaning(v);
    });
  }

  async function makeTask() {
    try {
      const row = await state.store.createTask({
        name: "Vocabulario en inglés (20 min)",
        area: "idioma",
        days: [0, 1, 2, 3, 4, 5, 6],
        min_version: "10 minutos",
        auto_check: "vocab",
        start_date: ymd(),
        sort: state.tasks.length,
      });
      state.tasks.push(row);
      toast("Tarea creada: se marca sola con el cronómetro ✔");
      ctx.onTimeChange(ymd(), todaySec());
      ctx.rerender();
    } catch (e) {
      toast("No se pudo crear: " + e.message, 4500);
    }
  }

  function handle(el, act) {
    const s = d.s;
    switch (act) {
      case "d-start":
        return startSession();
      case "d-end":
        return endSession();
      case "d-listen":
        return startPron();
      case "d-listen-meaning":
        return startMeaning();
      case "d-stop":
        return stopListening();
      case "d-dontknow":
        s.pron = { grade: "mal", heard: "" };
        s.meaning = { grade: "mal", answer: "" };
        return finish();
      case "d-self-pron":
        s.pron = { grade: el.dataset.g, heard: "" };
        s.phase = "meaning";
        return ctx.rerender();
      case "d-mean-dontknow":
        s.meaning = { grade: "mal", answer: "" };
        return finish();
      case "d-mean":
        s.meaning.grade = el.dataset.g;
        return finish();
      case "d-fix-pron":
        s.pron.grade = el.dataset.g;
        return finish({ override: true });
      case "d-fix-mean":
        s.meaning.grade = el.dataset.g;
        return finish({ override: true });
      case "d-next":
        return next();
      case "d-speak":
        return speak(s?.current || "");
      case "d-speak-slow":
        return speak(s?.current || "", 0.55);
      case "d-speak-ex":
        return speak(d.byWord.get(s?.current)?.[3] || "", 0.9);
      case "d-make-task":
        return makeTask();
    }
  }

  return {
    load,
    reset,
    render,
    bind,
    handle,
    stats,
    active: () => !!d.s,
    onLeave: () => endSession(true),
    get progress() {
      return d.progress;
    },
  };
}
