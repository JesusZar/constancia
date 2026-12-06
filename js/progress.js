// Resumen semanal, logros e ideas a partir de tus datos.
import { ymd, addDays, weekday, dayStatus, computeStreak } from "./streaks.js";

export const mondayOf = (d) => addDays(d, -((weekday(d) + 6) % 7));
const localDay = (iso) => ymd(new Date(iso));

// data: { tasks, checks(Map), recordings, photos, notes, vocab }
export function weekSummary(data, mon, today = ymd()) {
  const sun = addDays(mon, 6);
  let scheduled = 0,
    done = 0,
    perfect = 0,
    activeDays = 0;
  for (let d = mon; d <= sun && d <= today; d = addDays(d, 1)) {
    const st = dayStatus(data.tasks, data.checks, d);
    if (st.status === "rest") continue;
    // hoy solo cuenta si ya está completo
    if (d === today && st.status !== "complete") continue;
    activeDays++;
    scheduled += st.scheduled;
    done += st.done;
    if (st.status === "complete") perfect++;
  }
  const inWeek = (d) => d >= mon && d <= sun;
  const recs = data.recordings.filter((r) => inWeek(r.day));
  const notes = data.notes.filter((n) => inWeek(n.day));
  const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null);
  return {
    mon,
    sun,
    pct: scheduled ? Math.round((done / scheduled) * 100) : null,
    perfect,
    activeDays,
    audios: recs.length,
    minutes: Math.round(recs.reduce((a, r) => a + (r.duration_sec || 0), 0) / 6) / 10,
    photo: data.photos.some((p) => inWeek(p.day)),
    words: data.vocab.filter((w) => inWeek(localDay(w.created_at))).length,
    practiceMin: Math.round(
      [...(data.practice || new Map())].filter(([d]) => inWeek(d)).reduce((a, [, s]) => a + s, 0) / 60
    ),
    mood: avg(notes.filter((n) => n.mood).map((n) => n.mood)),
    energy: avg(notes.filter((n) => n.energy).map((n) => n.energy)),
  };
}

export function achievements(data, today = ymd()) {
  const best = computeStreak(data.tasks, data.checks, today).best;
  const perfect = computeStreak(data.tasks, data.checks, today).perfectDays;
  const audios = data.recordings.length;
  const lecturas = new Set(data.recordings.filter((r) => r.kind === "lectura").map((r) => r.day.slice(0, 7))).size;
  const photoWeeks = new Set(data.photos.map((p) => mondayOf(p.day))).size;
  const words = data.vocab.length;
  const mastered = data.vocab.filter((w) => w.interval_days >= 21).length;
  const notes = data.notes.length;
  const wp = [...(data.wordProgress || new Map()).values()];
  const practiced = wp.length;
  const masteredTop = wp.filter((p) => p.interval_days >= 21).length;
  const goalDays = [...(data.practice || new Map()).values()].filter((s) => s >= 1200).length;
  const measures = data.measures.length;

  const mk = (id, emoji, title, desc, value, goal) => ({
    id,
    emoji,
    title,
    desc,
    got: value >= goal,
    progress: `${Math.min(value, goal)}/${goal}`,
    ratio: Math.min(1, value / goal),
  });

  return [
    mk("s3", "🔥", "Arrancando", "Racha de 3 días", best, 3),
    mk("s7", "🔥", "Una semana", "Racha de 7 días", best, 7),
    mk("s30", "🏅", "Un mes", "Racha de 30 días", best, 30),
    mk("s100", "💯", "Cien días", "Racha de 100 días", best, 100),
    mk("s365", "👑", "Un año", "Racha de 365 días", best, 365),
    mk("p10", "✨", "Días perfectos", "10 días con todo completo", perfect, 10),
    mk("p50", "🌟", "Imparable", "50 días perfectos", perfect, 50),
    mk("a1", "🎙️", "Primera voz", "Graba tu primer audio", audios, 1),
    mk("a10", "🗣️", "Platicador", "10 audios grabados", audios, 10),
    mk("a50", "🎧", "Podcaster", "50 audios grabados", audios, 50),
    mk("l3", "📖", "Lector constante", "Lectura mensual en 3 meses distintos", lecturas, 3),
    mk("f1", "📸", "Punto de partida", "Tu primera foto de progreso", photoWeeks, 1),
    mk("f4", "🗓️", "Un mes de fotos", "Foto en 4 semanas distintas", photoWeeks, 4),
    mk("f12", "📈", "Tres meses", "Foto en 12 semanas distintas", photoWeeks, 12),
    mk("f26", "🏋️", "Medio año", "Foto en 26 semanas distintas", photoWeeks, 26),
    mk("d100", "🗣️", "Primeras 100", "Practica 100 de las 1500 palabras", practiced, 100),
    mk("d500", "🚀", "Medio camino", "Practica 500 de las 1500 palabras", practiced, 500),
    mk("d1500", "🏆", "Las 1500", "Practica las 1500 palabras", practiced, 1500),
    mk("dm300", "🧠", "Vocabulario sólido", "Domina 300 de las 1500", masteredTop, 300),
    mk("g7", "⏱", "Disciplina", "7 días con 20 min de vocabulario", goalDays, 7),
    mk("w10", "📝", "Coleccionista", "10 palabras guardadas", words, 10),
    mk("w100", "📚", "Diccionario", "100 palabras guardadas", words, 100),
    mk("m25", "🧠", "Memoria de acero", "25 palabras dominadas", mastered, 25),
    mk("n7", "💭", "Autoconocimiento", "7 notas del día", notes, 7),
    mk("me1", "📏", "Medido", "Registra tus medidas", measures, 1),
  ];
}

// ¿Se relaciona tu energía con cumplir tus tareas?
export function energyInsight(data) {
  const hi = [],
    lo = [];
  for (const n of data.notes) {
    if (!n.energy) continue;
    const st = dayStatus(data.tasks, data.checks, n.day);
    if (st.status === "rest" || n.day === ymd()) continue;
    (n.energy >= 4 ? hi : n.energy <= 2 ? lo : []).push(st.ratio);
  }
  if (hi.length < 3 || lo.length < 3) return null;
  const avg = (a) => Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 100);
  return { hi: avg(hi), lo: avg(lo), nHi: hi.length, nLo: lo.length };
}
