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

// ---------- Compare your explanation with the definition ----------
const STOP_EN = new Set(
  "a an the of to in on at for with by from and or but nor is are was were be been being am it its this that these those you your yours i me my mine we our us they them their he she him her his hers something someone somebody anything thing things stuff when where what which who whom how why if so as than then there here very really just like mean means meant meaning used use uses usually often kind sort some any one ones do does did done can could will would should may might must have has had not no yes about into out up down over more most less such also too get gets got make makes made way ways say says said person people word words basically um uh well okay ok yeah".split(" ")
);
const STOP_ES = new Set(
  "el la los las un una unos unas de del a al y o u que es en por para con sin se lo le les su sus mi mis tu tus como cuando donde algo alguien cosa cosas hacer ser estar muy mas pues este esta esto eso esa ese son significa significado quiere decir dice creo pienso seria osea sea tipo alguna algun yo el ella nos ellos me te si no ya porque pero entonces bueno eh".split(" ")
);
function normTxt(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function stemEn(w) {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("ied")) return w.slice(0, -3) + "y";
  for (const x of ["ingly", "edly", "ness", "ment", "ings", "ing", "ers", "est", "ed", "er", "ly", "es", "s", "e"]) {
    if (w.endsWith(x) && w.length - x.length >= 3) return w.slice(0, -x.length);
  }
  return w;
}
function stemEs(w) {
  const suf = ["amientos", "imientos", "amiento", "imiento", "aciones", "iciones", "mente", "acion", "icion", "ando", "iendo", "yendo", "aron", "ieron", "aban", "ados", "idos", "adas", "idas", "aba", "ado", "ido", "ada", "ida", "ar", "er", "ir", "es", "os", "as", "o", "a", "e", "s"];
  for (const x of suf) if (w.endsWith(x) && w.length - x.length >= 3) return w.slice(0, -x.length);
  return w;
}
const stems = (text, stop, stem) =>
  normTxt(text)
    .split(" ")
    .filter((t) => t.length > 1 && !stop.has(t))
    .map(stem);

function overlap(said, target) {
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

// entry = [word, ipa, spanish, example, forms, homophones, definition]
export function meaningMatches(entry, answer) {
  const [word, , es, , forms = []] = entry;
  const def = entry[6] || "";
  // Repetir la misma palabra no cuenta como explicar su significado
  const own = new Set([word, ...forms].map((w) => stemEn(normTxt(w))));
  const saidEn = stems(answer, STOP_EN, stemEn).filter((t) => !own.has(t));
  const targetEn = new Set(stems(def.replace(/[;,]/g, " "), STOP_EN, stemEn).filter((t) => !own.has(t)));
  if (overlap(saidEn, targetEn)) return true;
  // Si contestó en español, también vale
  const saidEs = stems(answer, STOP_ES, stemEs);
  const targetEs = new Set(stems(es.replace(/\(([^)]*)\)/g, " $1 "), STOP_ES, stemEs));
  return overlap(saidEs, targetEs);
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
    if (!d.words) return toast("Loading words…");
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
      toast("⏱ 10 minutes: your task now counts as the minimum. Keep going for 20!", 4000);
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
          ? "20-minute goal reached! 🔥"
          : sec >= MIN_SEC
            ? `${Math.floor(sec / 60)} min so far: that counts as the minimum. ${Math.ceil((GOAL_SEC - sec) / 60)} more to complete it.`
            : `${Math.floor(sec / 60)} min today. You need 10 for the minimum.`;
      toast(`${s.count} ${s.count === 1 ? "word" : "words"} practiced · ${msg}`, 5000);
      ctx.rerender();
    }
  }

  function celebrate() {
    ctx.openSheet(`
      <div class="celebrate">
        <div class="cel-emoji">🎉</div>
        <h2>20 minutes of vocabulary!</h2>
        <p class="muted">Today's task is complete. You can keep practicing or move on to your reading.</p>
        <div class="dlg-actions">
          <button class="btn" data-sheet="close" id="cel-end">Finish</button>
          <span class="spacer"></span>
          <button class="btn primary" data-sheet="close">Keep practicing</button>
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
    const long = !!s.longListen;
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
    s.longListen = false;
    const ok = listen("en-US", LISTEN_MAX, (alts, _text, err) => {
      if (err === "denied") {
        toast("I need microphone and speech recognition permission. Meanwhile, grade yourself.", 5000);
        s.phase = "self-pron";
        return ctx.rerender();
      }
      const { grade, heard } = gradeSpeech(d.byWord.get(s.current), alts);
      if (!grade) {
        s.phase = "ask";
        toast("I didn't hear you. Tap the microphone and say the word out loud.");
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
    s.longListen = true;
    const ok = listen("en-US", 12000, (_alts, text, err) => {
      if (err === "denied") {
        toast("No speech recognition permission: type your answer.", 4500);
        s.phase = "meaning";
        s.typeOnly = true;
        return ctx.rerender();
      }
      if (!text) {
        s.phase = "meaning";
        toast("I didn't hear you. Explain what it means, or type it.");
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
    if (meaningMatches(entry, answer)) {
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
      toast("Progress not saved: " + e.message, 4000);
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
    if (patch.interval_days === 0) return "You'll see it again in a few minutes, and again today.";
    if (patch.interval_days === 1) return "You'll review it tomorrow.";
    return `You'll see it again in ${patch.interval_days} days.`;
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
        <div class="label">Daily practice · 1,500 most common words</div>
        <div class="dh-time">${fmt(sec)} <small>/ 20:00 today</small></div>
        <div class="dr-bar-wrap"><div class="bar"><div style="width:${pct}%"></div></div><i class="mark10" title="10 min"></i></div>
        <p class="muted small">${
          sec >= GOAL_SEC
            ? "✔ Today's goal is done. You can keep practicing."
            : sec >= MIN_SEC
              ? `✔ Minimum done. ${Math.ceil((GOAL_SEC - sec) / 60)} more minutes to complete the task.`
              : "10 minutes counts as the minimum; 20 minutes completes the task."
        }</p>
        <button class="btn primary block big-start" data-act="d-start" ${d.words ? "" : "disabled"}>${d.words ? "▶ Start practice" : "Loading…"}</button>
        <div class="dh-stats">
          <div><b>${st.due}</b><span>to review</span></div>
          <div><b>${st.learning}</b><span>learning</span></div>
          <div><b>${st.mastered}</b><span>mastered</span></div>
          <div><b>${st.fresh}</b><span>not seen</span></div>
        </div>
        ${linkHint()}
        ${!srSupported() ? `<p class="muted small">This browser can't recognize speech, so you'll grade your pronunciation yourself after listening. It works in Safari on iPhone and in Chrome.</p>` : ""}
      </section>`;
  }

  function linkHint() {
    const linked = state.tasks.filter((t) => t.auto_check === "vocab" && !t.archived_on);
    if (linked.length) return `<p class="muted small">⏱ Counts toward: <b>${linked.map((t) => esc(t.name)).join(", ")}</b></p>`;
    return `<button class="btn block" data-act="d-make-task">Create an “English vocabulary (20 min)” task linked to this timer</button>`;
  }

  function badge(g) {
    return { bien: "🟢 Good", regular: "🟡 So-so", mal: "🔴 Wrong" }[g] || "";
  }

  function renderSession() {
    const s = d.s;
    const sec = todaySec();
    const entry = d.byWord.get(s.current);
    const [word, ipa, , ex] = entry;
    const def = entry[6] || entry[2];
    const rank = d.words.indexOf(entry) + 1;
    const p = d.progress.get(word);
    const top = `
      <div class="dr-top">
        <div class="dr-clock">⏱ <span id="dr-time">${fmt(sec)} / ${fmt(GOAL_SEC)}</span></div>
        <button class="btn" data-act="d-end">Finish</button>
      </div>
      <div class="dr-bar-wrap"><div class="bar"><div id="dr-bar" style="width:${Math.min(100, (sec / GOAL_SEC) * 100)}%"></div></div><i class="mark10"></i></div>
      <div class="dr-tally"><span class="t-bien">✔ ${s.tally.bien}</span><span class="t-regular">≈ ${s.tally.regular}</span><span class="t-mal">✗ ${s.tally.mal}</span></div>`;
    const head = `
      <div class="dr-rank">#${rank} of 1,500 ${p ? `· seen ${p.seen} ${p.seen === 1 ? "time" : "times"}` : "· new"}</div>
      <div class="dr-word ${s.phase === "ask" || s.phase === "listening" || s.phase === "self-pron" ? "" : "small"}">${esc(word)}</div>`;
    const steps = (n) => `
      <div class="dr-steps"><span class="${n === 1 ? "on" : "done"}">1 · Pronunciation</span><span class="${n === 2 ? "on" : ""}">2 · Meaning</span></div>`;

    let body;
    if (s.phase === "ask" || s.phase === "listening") {
      const listening = s.phase === "listening";
      body = `
        <section class="card dr-card">
          ${steps(1)}${head}
          <button class="mic-btn ${listening ? "on" : ""}" data-act="${listening ? "d-stop" : "d-listen"}" aria-label="${listening ? "Stop" : "Say the word"}">${ICON_MIC}</button>
          <div class="dr-heard" id="dr-heard">${listening ? "Listening…" : "Tap the microphone and say the word"}</div>
          ${listening ? "" : `<button class="link-btn" data-act="d-dontknow">I don't know this word</button>`}
        </section>`;
    } else if (s.phase === "self-pron") {
      body = `
        <section class="card dr-card">
          ${steps(1)}${head}
          <p class="muted">Say it out loud, listen to the pronunciation and grade yourself.</p>
          <button class="btn" data-act="d-speak">${ICON_SPEAK} Listen</button>
          <div class="self-grades">
            <button class="g-mal" data-act="d-self-pron" data-g="mal">Wrong</button>
            <button class="g-regular" data-act="d-self-pron" data-g="regular">So-so</button>
            <button class="g-bien" data-act="d-self-pron" data-g="bien">Good</button>
          </div>
        </section>`;
    } else if (s.phase === "meaning" || s.phase === "listening-meaning") {
      const listening = s.phase === "listening-meaning";
      body = `
        <section class="card dr-card">
          ${steps(2)}${head}
          <div class="pron-line">Pronunciation: <b>${badge(s.pron.grade)}</b>${s.pron.heard ? ` · I heard “${esc(s.pron.heard)}”` : ""}</div>
          <div class="dr-q">What does it mean?</div>
          <p class="muted small">Explain it in English, in your own words. It doesn't have to be perfect: if you understand it, it counts.</p>
          ${
            s.typeOnly
              ? ""
              : `<button class="mic-btn ${listening ? "on" : ""}" data-act="${listening ? "d-stop" : "d-listen-meaning"}" aria-label="${listening ? "Stop" : "Explain the meaning"}">${ICON_MIC}</button>
                 <div class="dr-heard" id="dr-heard">${listening ? "Listening… tap to finish" : "Tap the microphone and explain it"}</div>`
          }
          ${
            listening
              ? ""
              : `<form class="mean-form" id="mean-form">
                   <input name="answer" autocomplete="off" placeholder="…or type it here" ${s.typeOnly ? "autofocus" : ""} />
                   <button class="btn" type="submit">Check</button>
                 </form>
                 <button class="link-btn" data-act="d-mean-dontknow">I don't know what it means</button>`
          }
        </section>`;
    } else if (s.phase === "confirm") {
      body = `
        <section class="card dr-card">
          ${steps(2)}${head}
          <div class="confirm-box">
            <div class="cb-row"><span class="label">Your answer</span><p>“${esc(s.meaning.answer)}”</p></div>
            <div class="cb-row"><span class="label">Definition</span><p class="cb-mean">${esc(def)}</p></div>
            <div class="cb-row"><span class="label">Example</span><p><i>“${esc(ex)}”</i></p></div>
          </div>
          <div class="dr-q small">Does it mean the same thing?</div>
          <p class="muted small">Your words don't match the definition exactly. If you understood it, even if you said it differently, choose “Yes”.</p>
          <div class="self-grades">
            <button class="g-mal" data-act="d-mean" data-g="mal">No</button>
            <button class="g-regular" data-act="d-mean" data-g="regular">Partly</button>
            <button class="g-bien" data-act="d-mean" data-g="bien">Yes, I got it</button>
          </div>
        </section>`;
    } else {
      const r = s.result;
      const label = { bien: "Great job!", regular: "Almost there", mal: "Keep practicing this one" }[r.grade];
      const fixes = (kind, cur) =>
        ["bien", "regular", "mal"]
          .filter((g) => g !== cur)
          .map((g) => `<button class="link-btn" data-act="d-fix-${kind}" data-g="${g}">${{ bien: "good", regular: "so-so", mal: "wrong" }[g]}</button>`)
          .join("");
      body = `
        <section class="card dr-card result r-${r.grade}">
          <div class="dr-verdict">${label}</div>
          <div class="dr-parts">
            <div><span>Pronunciation</span><b>${badge(s.pron.grade)}</b>${s.pron.heard ? `<small>I heard “${esc(s.pron.heard)}”</small>` : ""}</div>
            <div><span>Meaning</span><b>${badge(s.meaning.grade)}</b>${s.meaning.answer ? `<small>You said “${esc(s.meaning.answer)}”</small>` : ""}</div>
          </div>
          <div class="dr-word small">${esc(word)}</div>
          <div class="dr-ipa">${esc(ipa)}</div>
          <div class="dr-say">
            <button class="btn" data-act="d-speak">${ICON_SPEAK} Listen</button>
            <button class="btn" data-act="d-speak-slow">🐢 Slow</button>
          </div>
          <div class="dr-def-label label">Definition</div>
          <div class="dr-meaning">${esc(def)}</div>
          <div class="dr-example">
            <span>“${esc(ex)}”</span>
            <button class="icon-btn" data-act="d-speak-ex" aria-label="Listen to the example">${ICON_SPEAK}</button>
          </div>
          <p class="muted small">${nextLabel(r.patch)}</p>
          <div class="dr-fix">Change pronunciation grade: ${fixes("pron", s.pron.grade)}</div>
          <div class="dr-fix">Change meaning grade: ${fixes("mean", s.meaning.grade)}</div>
          <button class="btn primary block big-start" data-act="d-next">Next word →</button>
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
      if (!v) return toast("Type what it means, or tap “I don't know what it means”.");
      evaluateMeaning(v);
    });
  }

  async function makeTask() {
    try {
      const row = await state.store.createTask({
        name: "English vocabulary (20 min)",
        area: "idioma",
        days: [0, 1, 2, 3, 4, 5, 6],
        min_version: "10 minutes",
        auto_check: "vocab",
        start_date: ymd(),
        sort: state.tasks.length,
      });
      state.tasks.push(row);
      toast("Task created: the timer will check it off for you ✔");
      ctx.onTimeChange(ymd(), todaySec());
      ctx.rerender();
    } catch (e) {
      toast("Couldn't create it: " + e.message, 4500);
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
