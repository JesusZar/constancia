import { createStore } from "./store.js";
import { createVoice } from "./voice.js";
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
const voice = createVoice({
  state,
  toast,
  esc,
  rerender: () => render(),
  onAudioSaved: (day) => autoCheck("audio", day),
});

// Marca sola las tareas configuradas para completarse con un audio.
async function autoCheck(kind, day) {
  const marked = [];
  for (const t of state.tasks) {
    if (t.auto_check !== kind || !isScheduled(t, day)) continue;
    const key = checkKey(t.id, day);
    if (state.checks.get(key) === "full") continue;
    const prev = state.checks.get(key);
    state.checks.set(key, "full");
    try {
      await state.store.setCheck(t.id, day, "full");
      marked.push(t.name);
    } catch {
      if (prev) state.checks.set(key, prev);
      else state.checks.delete(key);
    }
  }
  if (marked.length) toast(`🎙️ Audio guardado · ✔ ${marked.join(", ")}`, 3500);
}

// ---------------------------------------------------------------
// Datos
// ---------------------------------------------------------------
async function loadData() {
  try {
    const [tasks, checks] = await Promise.all([
      state.store.listTasks(),
      state.store.listChecks(),
      voice.load(),
    ]);
    state.tasks = tasks;
    state.checks = buildCheckMap(checks);
    state.loadedFor = state.user?.id ?? "demo";
  } catch (e) {
    toast("No se pudieron cargar tus datos: " + e.message, 4000);
  }
}

async function setUser(user) {
  const prevId = state.user?.id ?? (state.user ? "demo" : null);
  state.user = user;
  const id = user?.id ?? (user ? "demo" : null);
  if (!user) {
    voice.reset();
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
  else if (state.view === "voz") $app.innerHTML = demoBanner() + voice.render();
  else if (state.view === "rachas") renderRachas();
  else renderTareas();
}

function demoBanner() {
  return state.store.mode === "demo"
    ? `<div class="banner demo">Modo demo: los datos solo se guardan en este dispositivo. Conecta Supabase para sincronizar con tu iPhone y tu compu.</div>`
    : "";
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

async function toggleCheck(taskId, kind) {
  const day = state.day;
  const key = checkKey(taskId, day);
  const prev = state.checks.get(key) ?? null;
  const next = prev === kind ? null : kind;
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
    await state.store.setCheck(taskId, day, next);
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
    <header class="top"><h1>Rachas</h1></header>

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

    <h2 class="section-title">Últimas 20 semanas</h2>
    ${heatmap(t0)}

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
function renderTareas() {
  const archived = state.tasks.filter((t) => t.archived_on);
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
                    <span class="min">${daysSummary(t.days)}${t.min_version ? " · Mínimo: " + esc(t.min_version) : ""}${t.auto_check === "audio" ? " · 🎙️ se marca con un audio" : ""}</span>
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

    <section class="account card">
      <div><div class="label">Sesión</div><div>${esc(state.user.email)}</div></div>
      ${state.store.mode === "cloud" ? `<button class="btn" data-act="sign-out">Cerrar sesión</button>` : ""}
    </section>`;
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
  $form.auto_audio.checked = task?.auto_check === "audio";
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
  const auto_check = $form.auto_audio.checked ? "audio" : null;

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
  if (act === "go-voz") {
    state.view = "voz";
    render();
    return window.scrollTo({ top: 0 });
  }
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
  if (act === "go-rachas") {
    state.view = "rachas";
    return render();
  }
  if (act === "go-tareas") {
    state.view = "tareas";
    return render();
  }
  if (act === "load-template") return loadTemplate();
  if (act === "new-task") return openTaskDialog();
  if (act === "edit-task") return openTaskDialog(state.tasks.find((t) => t.id === el.dataset.id));
  if (act === "toggle-auth") {
    state.authMode = state.authMode === "login" ? "signup" : "login";
    return render();
  }
  if (act === "sign-out") {
    await state.store.signOut();
    return setUser(null);
  }
});

$tabbar.addEventListener("click", (e) => {
  const b = e.target.closest("[data-view]");
  if (!b) return;
  if (state.view === "voz" && b.dataset.view !== "voz") voice.onLeave();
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
