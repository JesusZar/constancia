// Fechas y lógica de rachas.
// Todas las fechas se manejan como texto "AAAA-MM-DD" en hora local.

export function ymd(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseYmd(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12); // mediodía: evita problemas de horario de verano
}

export function addDays(s, n) {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export const weekday = (s) => parseYmd(s).getDay(); // 0 = domingo

// ¿Esta tarea toca ese día?
export function isScheduled(task, day) {
  return (
    task.start_date <= day &&
    (!task.archived_on || day < task.archived_on) &&
    task.days.includes(weekday(day))
  );
}

export function checkKey(taskId, day) {
  return taskId + "|" + day;
}

export function buildCheckMap(checks) {
  const map = new Map();
  for (const c of checks) map.set(checkKey(c.task_id, c.day), c.kind);
  return map;
}

// Estado de un día: 'rest' (no tocaba nada), 'complete', 'partial' o 'missed'
export function dayStatus(tasks, checkMap, day, area = null) {
  let scheduled = 0,
    done = 0,
    full = 0;
  for (const t of tasks) {
    if (area && t.area !== area) continue;
    if (!isScheduled(t, day)) continue;
    scheduled++;
    const k = checkMap.get(checkKey(t.id, day));
    if (k) done++;
    if (k === "full") full++;
  }
  let status = "rest";
  if (scheduled > 0) {
    status = done === scheduled ? "complete" : done > 0 ? "partial" : "missed";
  }
  return { scheduled, done, full, ratio: scheduled ? done / scheduled : 0, status };
}

/*
  Reglas de racha:
  - Un día cuenta si completas TODAS las tareas que tocaban ese día
    (la versión mínima también cuenta).
  - Los días sin tareas programadas (descanso) no rompen ni suman.
  - "Nunca fallar dos veces": un día fallado no rompe la racha,
    pero dos días programados fallados seguidos la reinician.
  - Hoy, mientras no lo completes, queda pendiente (no cuenta como fallo).
*/
export function computeStreak(tasks, checkMap, today, area = null) {
  const relevant = tasks.filter((t) => !area || t.area === area);
  if (!relevant.length) {
    return { current: 0, best: 0, atRisk: false, todayDone: false, perfectDays: 0 };
  }
  const earliest = relevant.reduce(
    (min, t) => (t.start_date < min ? t.start_date : min),
    relevant[0].start_date
  );

  // ---- racha actual (hacia atrás desde hoy)
  let current = 0;
  let misses = 0;
  let lastPastMissed = null; // ¿el día programado más reciente antes de hoy se falló?
  const todayStatus = dayStatus(relevant, checkMap, today);
  const todayDone = todayStatus.status === "complete" || todayStatus.status === "rest";

  for (let d = today; d >= earliest; d = addDays(d, -1)) {
    const st = dayStatus(relevant, checkMap, d);
    if (st.status === "rest") continue;
    if (st.status === "complete") {
      current++;
      misses = 0;
      if (d < today && lastPastMissed === null) lastPastMissed = false;
      continue;
    }
    if (d === today) continue; // pendiente
    if (lastPastMissed === null) lastPastMissed = true;
    misses++;
    if (misses >= 2) break;
  }
  const atRisk = current > 0 && lastPastMissed === true && !todayDone;

  // ---- mejor racha y días perfectos (hacia adelante)
  let best = 0,
    run = 0,
    miss = 0,
    perfectDays = 0;
  for (let d = earliest; d <= today; d = addDays(d, 1)) {
    const st = dayStatus(relevant, checkMap, d);
    if (st.status === "rest") continue;
    if (st.status === "complete") {
      run++;
      miss = 0;
      perfectDays++;
      best = Math.max(best, run);
    } else if (d !== today) {
      miss++;
      if (miss >= 2) run = 0;
    }
  }

  return { current, best: Math.max(best, current), atRisk, todayDone, perfectDays };
}
