import { createStore } from "./store.js";
import { createVoice } from "./voice.js";
import { createPhysical } from "./physical.js";
import { createVocab } from "./vocab.js";
import { createDrill, GOAL_SEC, MIN_SEC } from "./drill.js";
import { weekSummary, achievements, energyInsight, mondayOf } from "./progress.js";
import { createSync, isNetworkError } from "./sync.js";
import { exportAll, deliverFile } from "./exporter.js";
import { pushSupport, currentSubscription, enablePush, disablePush, sendTest } from "./push.js";
import {
  ymd,
  addDays,
  parseYmd,
  weekday,
  isScheduled,
  buildCheckMap,
  checkKey,
  dayStatus,
  computeStreak,
} from "./streaks.js";

// ---------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------
const AREAS = {
  idioma: { label: "Idioma", emoji: "🗣️" },
  fisico: { label: "Físico", emoji: "💪" },
};
const DAY_LETTER = ["D", "L", "M", "M", "J", "V", "S"]; // por getDay()
const DAY_NAME = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // la semana empieza en lunes
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

const TEMPLATE = [
  { name: "Tarjetas de vocabulario", area: "idioma", days: ALL_DAYS, min_version: "5 tarjetas" },
  { name: "Escuchar podcast o video en el idioma", area: "idioma", days: ALL_DAYS, min_version: "5 minutos" },
  { name: "Hablar 1 minuto en voz alta", area: "idioma", days: ALL_DAYS, min_version: "30 segundos", auto_check: "audio" },
  { name: "Entrenamiento", area: "fisico", days: [1, 2, 3, 4, 5], min_version: "10 min de movilidad" },
  { name: "Caminar 8,000 pasos", area: "fisico", days: ALL_DAYS, min_version: "15 min caminando" },
  { name: "Tomar 2 L de agua", area: "fisico", days: ALL_DAYS, min_version: null },
];

const ICON_MIC_SMALL =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
const ICON_CHECK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

// ---------------------------------------------------------------
// Estado
// ---------------------------------------------------------------
const state = {
  store: null,
  user: null,
  loadedFor: null,
  tasks: [],
  checks: new Map(),
  view: "hoy",
  day: ymd(),
  authMode: "login",
  editingId: null,
  settings: {},
  notes: [],
  offline: false,
  idiomaTab: "voz",
  practice: new Map(), // día → segundos de práctica de vocabulario
};

const $app = document.getElementById("app");
const $tabbar = document.getElementById("tabbar");
const $dialog = document.getElementById("task-dialog");
const $form = document.getElementById("task-form");
const $toast = document.getElementById("toast");

// ---------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------
const today = () => ymd();
const activeTasks = () => state.tasks.filter((t) => !t.archived_on);

function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

function formatLong(day) {
  return parseYmd(day).toLocaleDateString("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function daysSummary(days) {
  const s = [...days].sort().join(",");
  if (s === "0,1,2,3,4,5,6") return "Todos los días";
  if (s === "1,2,3,4,5") return "Lunes a viernes";
  if (s === "0,6") return "Fines de semana";
  return WEEK_ORDER.filter((d) => days.includes(d))
    .map((d) => DAY_NAME[d].slice(0, 3))
    .join(" · ");
}

let toastTimer;
function toast(msg, ms = 2600) {
  $toast.textContent = msg;
  $toast.hidden = false;
  requestAnimationFrame(() => $toast.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $toast.classList.remove("show");
    setTimeout(() => ($toast.hidden = true), 250);
  }, ms);
}

// ---------------------------------------------------------------
// Voz (fase 2)
// ---------------------------------------------------------------
// ---------------------------------------------------------------
// Hoja (diálogo genérico) y ajustes compartidos
// ---------------------------------------------------------------
const $sheet = document.getElementById("sheet");
const $sheetBody = document.getElementById("sheet-body");
function openSheet(html) {
  $sheetBody.innerHTML = html;
  if (!$sheet.open) $sheet.showModal();
}
function closeSheet() {
  if ($sheet.open) $sheet.close();
}
$sheet.addEventListener("click", (e) => {
  if (e.target.closest("[data-sheet='close']")) closeSheet();
});

async function saveSettings(patch) {
  const saved = await state.store.saveSettings(patch);
  state.settings = { ...state.settings, ...patch, ...(saved || {}) };
  render();
}

const sync = createSync({
  getStore: () => state.store,
  onFlush: (left) => {
    if (!left && state.offline) {
      state.offline = false;
      toast("Conexión recuperada ✔ cambios guardados");
      render();
    }
  },
});

const modCtx = {
  state,
  toast,
  esc,
  rerender: () => render(),
  openSheet,
  closeSheet,
  saveSettings,
};
const voice = createVoice({ ...modCtx, onAudioSaved: (day) => autoCheck("audio", day) });
const physical = createPhysical({ ...modCtx, onPhotoSaved: (day) => autoCheck("foto", day) });
const vocab = createVocab(modCtx);
const drill = createDrill({ ...modCtx, sync, onTimeChange: (day, sec) => vocabAutoCheck(day, sec) });

// Tareas que se completan con el cronómetro de vocabulario:
// 10 min → versión mínima, 20 min → completa.
async function vocabAutoCheck(day, sec) {
  for (const t of state.tasks) {
    if (t.auto_check !== "vocab" || !isScheduled(t, day)) continue;
    const key = checkKey(t.id, day);
    const cur = state.checks.get(key);
    const want = sec >= GOAL_SEC ? "full" : sec >= MIN_SEC ? "min" : null;
    if (!want || cur === "full" || cur === want) continue;
    state.checks.set(key, want);
    try {
      await sync.run("setCheck", [t.id, day, want]);
    } catch {
      if (cur) state.checks.set(key, cur);
      else state.checks.delete(key);
    }
  }
  cacheNow();
}

// Marca sola las tareas configuradas para completarse con un audio o una foto.
async function autoCheck(kind, day) {
  const marked = [];
  for (const t of state.tasks) {
    if (t.auto_check !== kind || !isScheduled(t, day)) continue;
    const key = checkKey(t.id, day);
    if (state.checks.get(key) === "full") continue;
    const prev = state.checks.get(key);
    state.checks.set(key, "full");
    try {
      await sync.run("setCheck", [t.id, day, "full"]);
      marked.push(t.name);
    } catch {
      if (prev) state.checks.set(key, prev);
      else state.checks.delete(key);
    }
  }
  if (marked.length) toast(`${kind === "audio" ? "🎙️ Audio" : "📸 Foto"} guardado · ✔ ${marked.join(", ")}`, 3500);
}

// ---------------------------------------------------------------
// Datos
// ---------------------------------------------------------------
async function loadData() {
  const uid = state.user?.id ?? "demo";
  await sync.flush();
  try {
    const [tasks, checks, settings, notes, practice] = await Promise.all([
      state.store.listTasks(),
      state.store.listChecks(),
      state.store.getSettings(),
      state.store.list("notes", "day", true),
      state.store.list("practice_time", "day", true).catch(() => []),
    ]);
    state.tasks = tasks;
    state.checks = buildCheckMap(checks);
    state.settings = settings || {};
    state.notes = notes;
    // conserva lo que se cuenta en este dispositivo si va por delante
    const merged = new Map(practice.map((r) => [r.day, r.seconds]));
    for (const [d0, s0] of state.practice) if (s0 > (merged.get(d0) || 0)) merged.set(d0, s0);
    state.practice = merged;
    state.offline = false;
    state.loadedFor = uid;
    sync.saveCache(uid, { tasks, checks, settings: state.settings, notes, practice });
  } catch (e) {
    const cache = sync.loadCache(uid);
    if (cache && isNetworkError(e)) {
      state.tasks = cache.tasks;
      state.checks = buildCheckMap(cache.checks);
      // los cambios en cola se aplican encima de la copia
      state.settings = cache.settings || {};
      state.notes = cache.notes || [];
      state.practice = new Map((cache.practice || []).map((r) => [r.day, r.seconds]));
      state.offline = true;
      state.loadedFor = uid;
      return;
    }
    toast("No se pudieron cargar tus datos: " + e.message, 4000);
    return;
  }
  // Módulos: si alguno falla, lo demás sigue funcionando
  const results = await Promise.allSettled([voice.load(), physical.load(), vocab.load(), drill.load()]);
  if (results.some((r) => r.status === "rejected")) {
    const err = results.find((r) => r.status === "rejected").reason;
    if (!isNetworkError(err)) toast("Parte de tus datos no cargó: " + err.message, 4000);
  }
}

function cacheNow() {
  const uid = state.user?.id ?? "demo";
  const checks = [...state.checks.entries()].map(([k, kind]) => {
    const [task_id, day] = k.split("|");
    return { task_id, day, kind };
  });
  const practice = [...state.practice].map(([day, seconds]) => ({ day, seconds: Math.round(seconds) }));
  sync.saveCache(uid, { tasks: state.tasks, checks, settings: state.settings, notes: state.notes, practice });
}

async function setUser(user) {
  const prevId = state.user?.id ?? (state.user ? "demo" : null);
  state.user = user;
  const id = user?.id ?? (user ? "demo" : null);
  if (!user) {
    voice.reset();
    physical.reset();
    vocab.reset();
    drill.reset();
    state.practice = new Map();
    state.settings = {};
    state.notes = [];
    state.tasks = [];
    state.checks = new Map();
    state.loadedFor = null;
  } else if (id !== prevId || state.loadedFor !== id) {
    await loadData();
  }
  render();
}

// ---------------------------------------------------------------
// Render principal
// ---------------------------------------------------------------
function render() {
  if (!state.user) {
    $tabbar.hidden = true;
    renderAuth();
    return;
  }
  $tabbar.hidden = false;
  for (const b of $tabbar.querySelectorAll("button")) {
    b.classList.toggle("active", b.dataset.view === state.view);
  }
  if (state.view === "hoy") renderHoy();
  else if (state.view === "idioma") renderIdioma();
  else if (state.view === "fisico") {
    $app.innerHTML = demoBanner() + physical.render();
    physical.bind($app);
  } else if (state.view === "progreso") renderRachas();
  else renderMas();
}

function demoBanner() {
  if (state.offline) {
    const n = sync.pending();
    return `<div class="banner warn">Sin conexión. Puedes marcar tareas y notas; ${n ? `${n} ${n === 1 ? "cambio se enviará" : "cambios se enviarán"}` : "se guardarán"} al volver el internet.</div>`;
  }
  return state.store.mode === "demo"
    ? `<div class="banner demo">Modo demo: los datos solo se guardan en este dispositivo. Conecta Supabase para sincronizar con tu iPhone y tu compu.</div>`
    : "";
}

function renderIdioma() {
  const due = vocab.dueCount() + drill.stats().due;
  const palabras = () => {
    if (drill.active()) return drill.render();
    const mine = vocab.render();
    if (mine.includes('class="card flash"')) return mine; // repaso de mis palabras en curso
    return `<header class="top"><h1>Vocabulary</h1></header>${drill.render()}<h2 class="section-title">Mis palabras</h2>${mine}`;
  };
  $app.innerHTML = `
    ${demoBanner()}
    <div class="seg v-seg top-seg">
      <button class="${state.idiomaTab === "voz" ? "on" : ""}" data-act="idioma-tab" data-tab="voz">🎙️ Voz</button>
      <button class="${state.idiomaTab === "palabras" ? "on" : ""}" data-act="idioma-tab" data-tab="palabras">📚 Palabras${due ? ` <i class="pill">${due}</i>` : ""}</button>
    </div>
    ${state.idiomaTab === "voz" ? voice.render() : palabras()}`;
  if (state.idiomaTab === "palabras") {
    vocab.bind($app);
    drill.bind($app);
  }
}

// ---------------------------------------------------------------
// Pantalla: iniciar sesión
// ---------------------------------------------------------------
function renderAuth() {
  const signup = state.authMode === "signup";
  $app.innerHTML = `
    <main class="auth">
      <div class="brand">
        <img src="icons/icon-192.png" alt="" width="72" height="72" />
        <h1>Constancia</h1>
        <p>Idiomas y cambio físico, un día a la vez.</p>
      </div>
      <form id="auth-form" class="card">
        <label class="field"><span>Correo</span>
          <input type="email" name="email" required autocomplete="email" inputmode="email" />
        </label>
        <label class="field"><span>Contraseña</span>
          <input type="password" name="password" required minlength="8"
            autocomplete="${signup ? "new-password" : "current-password"}" />
        </label>
        <p class="form-error" id="auth-msg" hidden></p>
        <button class="btn primary block" type="submit">${signup ? "Crear cuenta" : "Entrar"}</button>
        <button class="link" type="button" data-act="toggle-auth">
          ${signup ? "Ya tengo cuenta" : "Crear una cuenta nueva"}
        </button>
      </form>
    </main>`;

  const form = document.getElementById("auth-form");
  const msg = document.getElementById("auth-msg");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const password = form.password.value;
    if (password.length < 8) {
      msg.textContent = "La contraseña debe tener al menos 8 caracteres.";
      msg.hidden = false;
      return;
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    msg.hidden = true;
    try {
      if (signup) {
        const r = await state.store.signUp(email, password);
        if (r.needsConfirmation) {
          msg.className = "form-ok";
          msg.textContent =
            "Listo. Te enviamos un correo para confirmar tu cuenta: ábrelo y después entra aquí.";
          msg.hidden = false;
          state.authMode = "login";
        }
      } else {
        const user = await state.store.signIn(email, password);
        await setUser(user);
      }
    } catch (err) {
      msg.className = "form-error";
      msg.textContent = traducirError(err.message);
      msg.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
}

function traducirError(m) {
  if (/invalid login/i.test(m)) return "Correo o contraseña incorrectos.";
  if (/email not confirmed/i.test(m)) return "Primero confirma tu correo (revisa tu bandeja y spam).";
  if (/signups not allowed|signup.*disabled/i.test(m)) return "Los registros nuevos están desactivados.";
  if (/already registered/i.test(m)) return "Ese correo ya tiene cuenta. Entra con tu contraseña.";
  if (/fetch|network/i.test(m)) return "Sin conexión. Revisa tu internet.";
  return m;
}

// ---------------------------------------------------------------
// Pantalla: Hoy
// ---------------------------------------------------------------
function renderHoy() {
  const t0 = today();
  if (state.day > t0) state.day = t0;
  const day = state.day;
  const streak = computeStreak(state.tasks, state.checks, t0);
  const st = dayStatus(state.tasks, state.checks, day);
  const eyebrow = day === t0 ? "Hoy" : day === addDays(t0, -1) ? "Ayer" : "Día anterior";

  let body = "";
  if (!activeTasks().length && !state.tasks.length) {
    body = `
      <div class="empty card">
        <div class="empty-emoji">🌱</div>
        <h2>Empecemos</h2>
        <p>Crea tus tareas diarias o carga una plantilla sugerida y ajústala a tu gusto.</p>
        <button class="btn primary block" data-act="load-template">Cargar plantilla sugerida</button>
        <button class="btn block" data-act="go-tareas">Crear mis propias tareas</button>
      </div>`;
  } else if (st.scheduled === 0) {
    body = `
      <div class="empty card">
        <div class="empty-emoji">😌</div>
        <h2>Día de descanso</h2>
        <p>No tenías tareas programadas este día. Tu racha no se afecta.</p>
      </div>`;
  } else {
    const pct = Math.round(st.ratio * 100);
    const complete = st.status === "complete";
    body = `
      <div class="progress card ${complete ? "complete" : ""}">
        <div class="progress-top">
          <span>${complete ? "¡Día completo! 🎉" : `${st.done} de ${st.scheduled} tareas`}</span>
          <span class="pct">${pct}%</span>
        </div>
        <div class="bar"><div style="width:${pct}%"></div></div>
      </div>
      ${
        day === t0 && streak.atRisk
          ? `<div class="banner warn">Ayer no completaste todo. Si hoy cumples, tu racha de ${streak.current} sigue; si fallas otra vez, se reinicia.</div>`
          : ""
      }
      ${Object.keys(AREAS).map((a) => areaSection(a, day)).join("")}
      <p class="hint">Toca el círculo para marcar la tarea completa, o <b>mín</b> si solo hiciste la versión mínima: también cuenta para la racha.</p>`;
  }

  // Recordatorios del día: foto semanal y palabras por repasar
  let extras = "";
  if (day === t0 && state.tasks.length) {
    const ws = physical.weekStatus(t0);
    if (!ws.done && ws.isPhotoDay) {
      extras += `<button class="card nudge" data-act="go-fisico"><span>📸</span><div><b>Hoy toca tu foto de progreso</b><small>Toma 1 minuto. Toca para abrir la cámara.</small></div><span class="chev">›</span></button>`;
    }
    const due = vocab.dueCount();
    if (due) {
      extras += `<button class="card nudge" data-act="go-palabras"><span>📚</span><div><b>${due} ${due === 1 ? "palabra" : "palabras"} para repasar</b><small>Repasar toma menos de 2 minutos.</small></div><span class="chev">›</span></button>`;
    }
  }
  if (state.tasks.length) body += extras + noteCard(day);

  $app.innerHTML = `
    ${demoBanner()}
    <header class="top">
      <div class="day-nav">
        <button class="icon-btn" data-act="prev-day" aria-label="Día anterior">‹</button>
        <div>
          <div class="eyebrow">${eyebrow}</div>
          <h1>${esc(formatLong(day))}</h1>
        </div>
        <button class="icon-btn" data-act="next-day" aria-label="Día siguiente" ${day >= t0 ? "disabled" : ""}>›</button>
      </div>
      <button class="flame ${streak.current ? "on" : ""} ${streak.atRisk ? "risk" : ""}" data-act="go-rachas" aria-label="Racha actual">
        <span>🔥</span><b>${streak.current}</b>
      </button>
    </header>
    ${body}`;
  bindHoy();
}

function areaSection(area, day) {
  const tasks = state.tasks.filter((t) => t.area === area && isScheduled(t, day));
  if (!tasks.length) return "";
  const st = dayStatus(state.tasks, state.checks, day, area);
  return `
    <section class="area area-${area}">
      <h2><span>${AREAS[area].emoji} ${AREAS[area].label}</span><small>${st.done}/${st.scheduled}</small></h2>
      <ul class="tasks">
        ${tasks
          .map((t) => {
            const kind = state.checks.get(checkKey(t.id, day));
            return `
            <li class="task ${kind ? "done " + kind : ""}">
              <button class="check" data-act="toggle" data-kind="full" data-id="${t.id}"
                aria-label="Marcar ${esc(t.name)} como completa" aria-pressed="${kind === "full"}">${ICON_CHECK}</button>
              <div class="task-text">
                <span class="name">${esc(t.name)}</span>
                ${t.min_version ? `<span class="min">Mínimo: ${esc(t.min_version)}</span>` : ""}
                ${
                  t.auto_check === "audio" && !kind && day === today()
                    ? `<button class="chip" data-act="go-voz">${ICON_MIC_SMALL} Grabar en Voz</button>`
                    : t.auto_check === "foto" && !kind && day === today()
                      ? `<button class="chip fisico" data-act="go-fisico">📸 Tomar foto</button>`
                      : t.auto_check === "vocab" && kind !== "full" && day === today()
                        ? `<button class="chip" data-act="go-palabras">⏱ ${fmtMin(state.practice.get(day) || 0)} / 20 min · Practicar</button>`
                        : ""
                }
              </div>
              ${
                t.min_version
                  ? `<button class="min-btn ${kind === "min" ? "on" : ""}" data-act="toggle" data-kind="min" data-id="${t.id}"
                      aria-label="Marcar versión mínima" aria-pressed="${kind === "min"}">mín</button>`
                  : ""
              }
            </li>`;
          })
          .join("")}
      </ul>
    </section>`;
}

// ---------------------------------------------------------------
// Nota del día (ánimo, energía y una línea)
// ---------------------------------------------------------------
const MOODS = ["😞", "🙁", "😐", "🙂", "😄"];
function noteCard(day) {
  const n = state.notes.find((x) => x.day === day) || {};
  const scale = (field, icons) =>
    icons
      .map(
        (ic, i) =>
          `<button class="${n[field] === i + 1 ? "on" : ""}" data-act="note-set" data-field="${field}" data-val="${i + 1}" aria-label="${field} ${i + 1}">${ic}</button>`
      )
      .join("");
  return `
    <h2 class="section-title">Nota del día</h2>
    <section class="card note-card">
      <div class="note-row"><span class="label">Ánimo</span><div class="scale">${scale("mood", MOODS)}</div></div>
      <div class="note-row"><span class="label">Energía</span><div class="scale energy">${scale("energy", [1, 2, 3, 4, 5].map((k) => "⚡".repeat(1) + `<small>${k}</small>`))}</div></div>
      <form id="note-form" class="note-form">
        <input name="text" maxlength="280" placeholder="¿Algo que quieras recordar de hoy?" value="${esc(n.text || "")}" autocomplete="off" />
        <button class="btn" type="submit">Guardar</button>
      </form>
    </section>`;
}

async function saveNote(day, patch) {
  const cur = state.notes.find((x) => x.day === day);
  const row = { day, mood: cur?.mood ?? null, energy: cur?.energy ?? null, text: cur?.text ?? null, ...patch, updated_at: new Date().toISOString() };
  if (cur) Object.assign(cur, row);
  else state.notes.push(row);
  render();
  try {
    const r = await sync.run("upsertDay", ["notes", row]);
    if (r && r !== "queued") Object.assign(state.notes.find((x) => x.day === day), r);
    if (r === "queued") {
      state.offline = true;
      render();
    }
    cacheNow();
  } catch (e) {
    toast("No se guardó la nota: " + traducirError(e.message), 4000);
  }
}

function bindHoy() {
  const f = document.getElementById("note-form");
  f?.addEventListener("submit", (e) => {
    e.preventDefault();
    saveNote(state.day, { text: f.text.value.trim() || null });
    toast("Nota guardada");
  });
}

const fmtMin = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

async function toggleCheck(taskId, kind) {
  const day = state.day;
  const key = checkKey(taskId, day);
  const prev = state.checks.get(key) ?? null;
  const next = prev === kind ? null : kind;
  const task = state.tasks.find((t) => t.id === taskId);
  if (task?.auto_check === "vocab" && next) {
    const sec = state.practice.get(day) || 0;
    const need = next === "full" ? GOAL_SEC : MIN_SEC;
    if (sec < need) {
      const left = Math.ceil((need - sec) / 60);
      toast(`Esta tarea se completa con práctica: te faltan ${left} min (${next === "full" ? "20 para completarla" : "10 para el mínimo"}).`, 4500);
      return;
    }
  }
  const before = dayStatus(state.tasks, state.checks, day).status;

  if (next) state.checks.set(key, next);
  else state.checks.delete(key);
  render();

  const after = dayStatus(state.tasks, state.checks, day).status;
  if (before !== "complete" && after === "complete") {
    const s = computeStreak(state.tasks, state.checks, today());
    toast(`🔥 ¡Día completo! Racha: ${s.current} ${s.current === 1 ? "día" : "días"}`);
  }

  try {
    const r = await sync.run("setCheck", [taskId, day, next]);
    if (r === "queued") {
      if (!state.offline) {
        state.offline = true;
        render();
      }
      cacheNow();
    }
  } catch (e) {
    if (prev) state.checks.set(key, prev);
    else state.checks.delete(key);
    render();
    toast("No se guardó: " + traducirError(e.message), 4000);
  }
}

async function loadTemplate() {
  const t0 = today();
  try {
    let i = 0;
    for (const t of TEMPLATE) {
      const row = await state.store.createTask({ ...t, start_date: t0, sort: i++ });
      state.tasks.push(row);
    }
    toast("Plantilla cargada. Edítala en la pestaña Tareas.");
  } catch (e) {
    toast("Error: " + traducirError(e.message), 4000);
  }
  render();
}

// ---------------------------------------------------------------
// Pantalla: Rachas
// ---------------------------------------------------------------
function renderRachas() {
  const t0 = today();
  const g = computeStreak(state.tasks, state.checks, t0);
  const per = Object.keys(AREAS).map((a) => [a, computeStreak(state.tasks, state.checks, t0, a)]);

  $app.innerHTML = `
    ${demoBanner()}
    <header class="top"><h1>Progreso</h1></header>

    <div class="streak-main card ${g.current ? "on" : ""}">
      <div class="label">Racha general</div>
      <div class="big-num">🔥 ${g.current}<small>${g.current === 1 ? "día" : "días"}</small></div>
      <div class="sub">Mejor racha: <b>${g.best}</b> · Días perfectos: <b>${g.perfectDays}</b></div>
      ${g.atRisk ? `<div class="banner warn">En riesgo: completa hoy para no perderla.</div>` : ""}
      ${g.current && g.todayDone ? `<div class="banner ok">Hoy ya está completo ✔</div>` : ""}
    </div>

    <div class="streak-pair">
      ${per
        .map(
          ([a, s]) => `
        <div class="streak-small card area-${a}">
          <div class="label">${AREAS[a].emoji} ${AREAS[a].label}</div>
          <div class="mid-num">${s.current}<small> ${s.current === 1 ? "día" : "días"}</small></div>
          <div class="sub">Mejor: ${s.best}${s.atRisk ? ' · <span class="risk-text">en riesgo</span>' : ""}</div>
        </div>`
        )
        .join("")}
    </div>

    ${weeklyCards(t0)}

    <h2 class="section-title">Últimas 20 semanas</h2>
    ${heatmap(t0)}

    ${insightCard()}
    ${achievementsCard(t0)}

    <details class="rules card">
      <summary>¿Cómo funcionan las rachas?</summary>
      <ul>
        <li>Un día cuenta cuando completas <b>todas</b> las tareas que tocaban ese día. La versión mínima también cuenta.</li>
        <li>Los días sin tareas programadas son de descanso: no suman ni rompen la racha.</li>
        <li><b>Nunca fallar dos veces:</b> un día fallado no rompe tu racha, pero dos días fallados seguidos la reinician.</li>
        <li>Si se te olvidó marcar algo, puedes regresar a días anteriores desde la pantalla Hoy.</li>
      </ul>
    </details>`;
}

function progressData() {
  return {
    tasks: state.tasks,
    checks: state.checks,
    recordings: voice.recordings,
    photos: physical.photos,
    measures: physical.measures,
    notes: state.notes,
    vocab: vocab.words,
    practice: state.practice,
    wordProgress: drill.progress,
  };
}

function weeklyCards(t0) {
  const data = progressData();
  const mon = mondayOf(t0);
  const cur = weekSummary(data, mon, t0);
  const prev = weekSummary(data, addDays(mon, -7), t0);
  const fmt = (d) => parseYmd(d).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
  const delta =
    cur.pct != null && prev.pct != null
      ? cur.pct - prev.pct
      : null;
  const row = (icon, label, a, b) => `
    <div class="ws-row"><span>${icon} ${label}</span><b>${a}</b><span class="muted">${b}</span></div>`;
  const moodTxt = (m) => (m == null ? "—" : ["😞", "🙁", "😐", "🙂", "😄"][Math.round(m) - 1] + " " + m);
  return `
    <h2 class="section-title">Resumen semanal</h2>
    <section class="card weekly">
      <div class="ws-head">
        <div>
          <div class="label">Esta semana · ${fmt(cur.mon)}–${fmt(cur.sun)}</div>
          <div class="ws-pct">${cur.pct == null ? "—" : cur.pct + "%"}<small> de tareas cumplidas</small></div>
        </div>
        ${
          delta != null
            ? `<div class="ws-delta ${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)} pts<small>vs semana pasada</small></div>`
            : ""
        }
      </div>
      <div class="ws-table">
        <div class="ws-row ws-th"><span></span><b>Esta</b><span>Pasada</span></div>
        ${row("✨", "Días perfectos", cur.perfect, prev.perfect)}
        ${row("🎙️", "Audios", `${cur.audios} <small>(${cur.minutes} min)</small>`, prev.audios)}
        ${row("📸", "Foto", cur.photo ? "✔" : "—", prev.photo ? "✔" : "—")}
        ${row("⏱", "Práctica vocab.", `${cur.practiceMin} min`, `${prev.practiceMin} min`)}
        ${row("📚", "Palabras nuevas", cur.words, prev.words)}
        ${row("🙂", "Ánimo prom.", moodTxt(cur.mood), moodTxt(prev.mood))}
        ${row("⚡", "Energía prom.", cur.energy ?? "—", prev.energy ?? "—")}
      </div>
    </section>`;
}

function insightCard() {
  const ins = energyInsight(progressData());
  if (!ins) return "";
  return `
    <section class="card insight">
      <div class="label">💡 Algo que notamos</div>
      <p>Los días con energía alta (4–5) cumples en promedio el <b>${ins.hi}%</b> de tus tareas; los días con energía baja (1–2), el <b>${ins.lo}%</b>.
      ${ins.lo < ins.hi - 15 ? "En días bajos, usar la versión mínima te ayuda a no romper la racha." : ""}</p>
    </section>`;
}

function achievementsCard(t0) {
  const list = achievements(progressData(), t0);
  const got = list.filter((a) => a.got).length;
  return `
    <h2 class="section-title">Logros · ${got}/${list.length}</h2>
    <div class="badges">
      ${list
        .map(
          (a) => `
        <div class="badge-card ${a.got ? "got" : ""}" title="${esc(a.desc)}">
          <div class="b-emoji">${a.emoji}</div>
          <div class="b-title">${esc(a.title)}</div>
          <div class="b-desc">${esc(a.desc)}</div>
          ${a.got ? "" : `<div class="b-bar"><i style="width:${Math.round(a.ratio * 100)}%"></i></div><div class="b-prog">${a.progress}</div>`}
        </div>`
        )
        .join("")}
    </div>`;
}

function heatmap(t0) {
  // Empieza en el lunes de hace 19 semanas
  const offset = (weekday(t0) + 6) % 7; // días desde el lunes
  const start = addDays(t0, -offset - 19 * 7);
  const end = addDays(t0, 6 - offset);
  const earliest = state.tasks.reduce(
    (m, t) => (!m || t.start_date < m ? t.start_date : m),
    null
  );

  const cells = [];
  const months = [];
  let col = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const wd = (weekday(d) + 6) % 7;
    if (wd === 0) {
      const dt = parseYmd(d);
      if (dt.getDate() <= 7)
        months.push(
          `<span style="grid-column:${col + 1}">${dt.toLocaleDateString("es-MX", { month: "short" })}</span>`
        );
      col++;
    }
    let cls = "future";
    if (d <= t0) {
      if (!earliest || d < earliest) cls = "none";
      else {
        const st = dayStatus(state.tasks, state.checks, d);
        if (st.status === "rest") cls = "rest";
        else if (st.status === "complete") cls = st.full === st.scheduled ? "l4" : "l3";
        else if (d === t0) cls = st.done ? (st.ratio >= 0.5 ? "l2" : "l1") : "pending";
        else if (st.status === "partial") cls = st.ratio >= 0.5 ? "l2" : "l1";
        else cls = "l0";
      }
    }
    const label = `${formatLong(d)}`;
    cells.push(
      `<button class="cell ${cls} ${d === t0 ? "today" : ""}" data-act="goto-day" data-day="${d}" title="${esc(label)}" aria-label="${esc(label)}" ${d > t0 ? "disabled" : ""}></button>`
    );
  }

  return `
    <div class="heatmap card">
      <div class="hm-months">${months.join("")}</div>
      <div class="hm-body">
        <div class="hm-days"><span>L</span><span></span><span>M</span><span></span><span>V</span><span></span><span>D</span></div>
        <div class="hm-grid">${cells.join("")}</div>
      </div>
      <div class="hm-legend">
        <span><i class="cell l0"></i>Fallado</span>
        <span><i class="cell l2"></i>Parcial</span>
        <span><i class="cell l3"></i>Con mínimos</span>
        <span><i class="cell l4"></i>Completo</span>
        <span><i class="cell rest"></i>Descanso</span>
      </div>
    </div>`;
}

// ---------------------------------------------------------------
// Pantalla: Tareas
// ---------------------------------------------------------------
function renderMas() {
  const archived = state.tasks.filter((t) => t.archived_on);
  const autoLabel = (t) =>
    t.auto_check === "audio"
      ? " · 🎙️ se marca con un audio"
      : t.auto_check === "foto"
        ? " · 📸 se marca con una foto"
        : t.auto_check === "vocab"
          ? " · ⏱ se completa con 20 min de vocabulario"
          : "";
  $app.innerHTML = `
    ${demoBanner()}
    <header class="top">
      <h1>Tareas</h1>
      <button class="btn primary" data-act="new-task">+ Nueva</button>
    </header>

    ${
      !activeTasks().length
        ? `<div class="empty card"><p>Aún no tienes tareas.</p>
            <button class="btn primary block" data-act="load-template">Cargar plantilla sugerida</button></div>`
        : ""
    }

    ${Object.keys(AREAS)
      .map((a) => {
        const list = activeTasks().filter((t) => t.area === a);
        if (!list.length) return "";
        return `
        <section class="area area-${a}">
          <h2><span>${AREAS[a].emoji} ${AREAS[a].label}</span><small>${list.length}</small></h2>
          <ul class="tasks editable">
            ${list
              .map(
                (t) => `
              <li>
                <button class="task-row" data-act="edit-task" data-id="${t.id}">
                  <span class="task-text">
                    <span class="name">${esc(t.name)}</span>
                    <span class="min">${daysSummary(t.days)}${t.min_version ? " · Mínimo: " + esc(t.min_version) : ""}${autoLabel(t)}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
              </li>`
              )
              .join("")}
          </ul>
        </section>`;
      })
      .join("")}

    ${
      archived.length
        ? `<details class="archived card"><summary>Archivadas (${archived.length})</summary>
            <ul>${archived.map((t) => `<li>${esc(t.name)} <small>desde ${esc(t.archived_on)}</small></li>`).join("")}</ul>
           </details>`
        : ""
    }

    <h2 class="section-title">Ajustes</h2>
    ${remindersCard()}
    <section class="card settings-list">
      <button class="set-row" data-act="v-settings"><span>🗣️</span><div><b>Idioma y lectura mensual</b><small>${esc(state.settings.language || "Sin configurar")} · transcripción de audios</small></div><span class="chev">›</span></button>
      <button class="set-row" data-act="f-settings"><span>📸</span><div><b>Fotos</b><small>Día de la foto, poses y modo discreto</small></div><span class="chev">›</span></button>
      <button class="set-row" data-act="export"><span>💾</span><div><b>Exportar mis datos</b><small>Descarga todo (tareas, notas, audios y fotos) en un .zip</small></div><span class="chev">›</span></button>
    </section>

    <section class="account card">
      <div><div class="label">Sesión</div><div>${esc(state.user.email)}</div>
        ${sync.pending() ? `<small class="muted">${sync.pending()} cambios esperando conexión</small>` : ""}</div>
      ${state.store.mode === "cloud" ? `<button class="btn" data-act="sign-out">Cerrar sesión</button>` : ""}
    </section>`;
  bindMas();
}

// ---------------------------------------------------------------
// Recordatorios (push)
// ---------------------------------------------------------------
let pushOn = null; // null = sin revisar
function remindersCard() {
  if (state.store.mode !== "cloud") {
    return `<section class="card"><div class="label">🔔 Recordatorios</div><p class="muted">Disponibles cuando la app está conectada a Supabase.</p></section>`;
  }
  const sup = pushSupport();
  const time = (state.settings.reminder_time || "20:00").slice(0, 5);
  let body;
  if (!sup.ok) body = `<p class="muted">${esc(sup.reason)}</p>`;
  else if (pushOn === null) body = `<p class="muted">Revisando…</p>`;
  else if (!pushOn)
    body = `
      <p class="muted">Te aviso a la hora que elijas si todavía te faltan tareas del día. Si ya completaste todo, no te molesto.</p>
      <div class="rem-row"><label>Hora <input type="time" id="rem-time" value="${time}" /></label>
      <button class="btn primary" data-act="push-on">Activar en este dispositivo</button></div>`;
  else
    body = `
      <div class="rem-row"><label>Hora <input type="time" id="rem-time" value="${time}" /></label>
      <span class="ok-text">✔ Activados en este dispositivo</span></div>
      <div class="rem-actions">
        <button class="btn" data-act="push-test">Enviar prueba</button>
        <button class="btn danger" data-act="push-off">Desactivar</button>
      </div>`;
  return `<section class="card reminders"><div class="label">🔔 Recordatorios</div>${body}</section>`;
}

function bindMas() {
  if (pushOn === null && state.store.mode === "cloud" && pushSupport().ok) {
    currentSubscription()
      .then((sub) => {
        pushOn = !!sub;
        if (state.view === "mas") render();
      })
      .catch(() => {
        pushOn = false;
      });
  }
  document.getElementById("rem-time")?.addEventListener("change", async (e) => {
    try {
      await saveSettings({
        reminder_time: e.target.value,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      toast(`Recordatorio a las ${e.target.value}`);
    } catch (err) {
      toast("No se guardó: " + err.message, 4000);
    }
  });
}

async function pushAction(act) {
  try {
    if (act === "push-on") {
      const time = document.getElementById("rem-time")?.value || "20:00";
      await enablePush(state.store);
      await saveSettings({ reminder_time: time, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      pushOn = true;
      toast("Recordatorios activados 🔔");
    } else if (act === "push-off") {
      await disablePush(state.store);
      pushOn = false;
      toast("Recordatorios desactivados en este dispositivo");
    } else if (act === "push-test") {
      await sendTest(state.store);
      toast("Prueba enviada: debería llegarte en unos segundos");
    }
  } catch (e) {
    toast(e.message, 6000);
  }
  render();
}

// ---------------------------------------------------------------
// Exportar
// ---------------------------------------------------------------
async function runExport() {
  openSheet(`<h2>Preparando tu respaldo…</h2><p class="muted">Junto tus datos, audios y fotos en un .zip.</p><div class="bar"><div id="exp-bar" style="width:2%"></div></div>`);
  try {
    const file = await exportAll(
      {
        state,
        recordings: voice.recordings,
        photos: physical.photos,
        measures: physical.measures,
        vocab: vocab.words,
      },
      (pct) => {
        const b = document.getElementById("exp-bar");
        if (b) b.style.width = pct + "%";
      }
    );
    const mb = (file.size / 1048576).toFixed(1);
    openSheet(`
      <h2>Respaldo listo</h2>
      <p class="muted">${esc(file.name)} · ${mb} MB</p>
      <div class="dlg-actions"><span class="spacer"></span>
        <button class="btn" data-sheet="close">Cerrar</button>
        <button class="btn primary" id="exp-save">Guardar / compartir</button></div>`);
    document.getElementById("exp-save").onclick = () => deliverFile(file);
  } catch (e) {
    closeSheet();
    toast("No se pudo exportar: " + e.message, 5000);
  }
}

// ---------------------------------------------------------------
// Diálogo de tarea (crear / editar)
// ---------------------------------------------------------------
const $daysPicker = document.getElementById("days-picker");
$daysPicker.innerHTML = WEEK_ORDER.map(
  (d) =>
    `<label title="${DAY_NAME[d]}"><input type="checkbox" name="days" value="${d}" /><span>${DAY_LETTER[d]}</span></label>`
).join("");

function setDays(days) {
  for (const cb of $form.querySelectorAll('input[name="days"]')) {
    cb.checked = days.includes(Number(cb.value));
  }
}

function openTaskDialog(task = null) {
  state.editingId = task?.id ?? null;
  document.getElementById("dlg-title").textContent = task ? "Editar tarea" : "Nueva tarea";
  $form.name.value = task?.name ?? "";
  $form.min_version.value = task?.min_version ?? "";
  for (const r of $form.querySelectorAll('input[name="area"]')) {
    r.checked = r.value === (task?.area ?? "idioma");
  }
  setDays(task?.days ?? ALL_DAYS);
  $form.auto_check.value = task?.auto_check || "";
  document.getElementById("archive-btn").hidden = !task;
  document.getElementById("form-error").hidden = true;
  $dialog.showModal();
  if (!task) setTimeout(() => $form.name.focus(), 50);
}

$form.addEventListener("click", (e) => {
  const q = e.target.closest("[data-days]");
  if (q) setDays(q.dataset.days.split(",").map(Number));
});

document.getElementById("cancel-btn").addEventListener("click", () => $dialog.close());

document.getElementById("archive-btn").addEventListener("click", async () => {
  const t = state.tasks.find((x) => x.id === state.editingId);
  if (!t) return;
  if (!confirm(`¿Archivar "${t.name}"? Dejará de aparecer desde hoy, pero tu historial se conserva.`)) return;
  try {
    const row = await state.store.updateTask(t.id, { archived_on: today() });
    Object.assign(t, row);
    $dialog.close();
    toast("Tarea archivada");
    render();
  } catch (e) {
    toast("Error: " + traducirError(e.message), 4000);
  }
});

$form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.getElementById("form-error");
  const name = $form.name.value.trim();
  const area = $form.querySelector('input[name="area"]:checked').value;
  const days = [...$form.querySelectorAll('input[name="days"]:checked')].map((c) => Number(c.value)).sort();
  const min_version = $form.min_version.value.trim() || null;
  const auto_check = $form.auto_check.value || null;

  if (!name) {
    err.textContent = "Escribe un nombre.";
    err.hidden = false;
    return;
  }
  if (!days.length) {
    err.textContent = "Elige al menos un día.";
    err.hidden = false;
    return;
  }

  const t0 = today();
  try {
    if (!state.editingId) {
      const row = await state.store.createTask({
        name,
        area,
        days,
        min_version,
        auto_check,
        start_date: t0,
        sort: state.tasks.length,
      });
      state.tasks.push(row);
      toast("Tarea creada");
    } else {
      const t = state.tasks.find((x) => x.id === state.editingId);
      const daysChanged = [...t.days].sort().join() !== days.join();
      if (daysChanged && t.start_date < t0) {
        // Para no alterar tu historial: se archiva la versión anterior
        // y se crea una nueva con los días nuevos a partir de hoy.
        const old = await state.store.updateTask(t.id, { archived_on: t0 });
        Object.assign(t, old);
        const row = await state.store.createTask({
          name,
          area,
          days,
          min_version,
          auto_check,
          start_date: t0,
          sort: t.sort,
        });
        state.tasks.push(row);
        const todayKind = state.checks.get(checkKey(t.id, t0));
        if (todayKind && days.includes(weekday(t0))) {
          await state.store.setCheck(row.id, t0, todayKind);
          state.checks.set(checkKey(row.id, t0), todayKind);
        }
      } else {
        const row = await state.store.updateTask(t.id, { name, area, days, min_version, auto_check });
        Object.assign(t, row);
      }
      toast("Cambios guardados");
    }
    $dialog.close();
    render();
  } catch (e2) {
    err.textContent = traducirError(e2.message);
    err.hidden = false;
  }
});

// ---------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------
$app.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  if (act.startsWith("v-")) return voice.handle(el, act);
  if (act.startsWith("f-")) return physical.handle(el, act);
  if (act.startsWith("w-")) return vocab.handle(el, act);
  if (act.startsWith("d-")) return drill.handle(el, act);
  const go = (view, extra) => {
    if (state.view === "idioma" && view !== "idioma") {
      voice.onLeave();
      drill.onLeave();
    }
    state.view = view;
    extra?.();
    render();
    window.scrollTo({ top: 0 });
  };
  if (act === "go-voz") return go("idioma", () => (state.idiomaTab = "voz"));
  if (act === "go-palabras") return go("idioma", () => (state.idiomaTab = "palabras"));
  if (act === "go-fisico") return go("fisico");
  if (act === "idioma-tab") {
    if (el.dataset.tab !== "voz") voice.onLeave();
    if (el.dataset.tab !== "palabras") drill.onLeave();
    state.idiomaTab = el.dataset.tab;
    return render();
  }
  if (act === "note-set") {
    const field = el.dataset.field;
    const val = Number(el.dataset.val);
    const cur = state.notes.find((x) => x.day === state.day);
    return saveNote(state.day, { [field]: cur?.[field] === val ? null : val });
  }
  if (act.startsWith("push-")) return pushAction(act);
  if (act === "export") return runExport();
  if (act === "toggle") return toggleCheck(el.dataset.id, el.dataset.kind);
  if (act === "prev-day") {
    state.day = addDays(state.day, -1);
    return render();
  }
  if (act === "next-day") {
    if (state.day < today()) state.day = addDays(state.day, 1);
    return render();
  }
  if (act === "goto-day") {
    state.day = el.dataset.day;
    state.view = "hoy";
    return render();
  }
  if (act === "go-rachas") return go("progreso");
  if (act === "go-tareas") return go("mas");
  if (act === "load-template") return loadTemplate();
  if (act === "new-task") return openTaskDialog();
  if (act === "edit-task") return openTaskDialog(state.tasks.find((t) => t.id === el.dataset.id));
  if (act === "toggle-auth") {
    state.authMode = state.authMode === "login" ? "signup" : "login";
    return render();
  }
  if (act === "sign-out") {
    if (sync.pending() && !confirm("Hay cambios sin enviar por falta de internet. Si cierras sesión se perderán. ¿Continuar?")) return;
    sync.clear();
    await state.store.signOut();
    return setUser(null);
  }
});

$tabbar.addEventListener("click", (e) => {
  const b = e.target.closest("[data-view]");
  if (!b) return;
  if (state.view === "idioma" && b.dataset.view !== "idioma") {
    voice.onLeave();
    drill.onLeave();
  }
  state.view = b.dataset.view;
  if (state.view === "hoy") state.day = today();
  render();
  window.scrollTo({ top: 0 });
});

// Al volver a la app (por ejemplo, después de usarla en otro dispositivo),
// recarga los datos para que todo esté sincronizado.
let lastRefresh = 0;
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !state.user) return;
  if (Date.now() - lastRefresh < 5000) return;
  lastRefresh = Date.now();
  if (state.day > today()) state.day = today();
  await loadData();
  render();
});

// ---------------------------------------------------------------
// Inicio
// ---------------------------------------------------------------
async function init() {
  try {
    state.store = await createStore();
  } catch (e) {
    $app.innerHTML = `<div class="empty card"><h2>Sin conexión</h2><p>No se pudo cargar la app. Revisa tu internet y vuelve a abrirla.</p></div>`;
    return;
  }
  state.store.onAuthChange((user) => {
    // Diferido: Supabase recomienda no hacer consultas dentro de este callback.
    setTimeout(() => {
      const id = user?.id ?? null;
      if (id !== (state.user?.id ?? null)) setUser(user);
    }, 0);
  });
  await setUser(await state.store.getUser());

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

init();
