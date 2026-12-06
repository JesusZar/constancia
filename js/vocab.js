// Vocabulario con repaso espaciado (versión simple de SM-2)
// y pronunciación con la voz del sistema.
import { ymd, addDays, parseYmd } from "./streaks.js";

export const LANG_CODES = {
  ingles: "en-US",
  english: "en-US",
  frances: "fr-FR",
  aleman: "de-DE",
  italiano: "it-IT",
  portugues: "pt-BR",
  japones: "ja-JP",
  chino: "zh-CN",
  mandarin: "zh-CN",
  coreano: "ko-KR",
  espanol: "es-MX",
  ruso: "ru-RU",
};

export function langCode(language) {
  const k = (language || "inglés")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
  return LANG_CODES[k] || LANG_CODES[k.split(" ")[0]] || "en-US";
}

const ICON_SPEAK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';

// Calcula el siguiente repaso según la respuesta.
export function schedule(card, grade, today = ymd()) {
  let { interval_days: iv = 0, ease = 2.5, reps = 0, lapses = 0 } = card;
  if (grade === "again") {
    reps = 0;
    lapses += 1;
    iv = 1;
    ease = Math.max(1.3, ease - 0.2);
  } else if (grade === "hard") {
    iv = Math.max(1, Math.round((iv || 1) * 1.2));
    ease = Math.max(1.3, ease - 0.15);
    reps += 1;
  } else if (grade === "good") {
    iv = reps === 0 ? 1 : reps === 1 ? 3 : Math.max(iv + 1, Math.round(iv * ease));
    reps += 1;
  } else {
    iv = reps === 0 ? 3 : Math.max(iv + 2, Math.round(iv * ease * 1.3));
    ease = ease + 0.15;
    reps += 1;
  }
  return { interval_days: iv, ease: Math.round(ease * 100) / 100, reps, lapses, due: addDays(today, iv) };
}

export function createVocab(ctx) {
  // ctx: { state, toast, esc, rerender, openSheet, closeSheet }
  const { state, toast, esc } = ctx;
  const w = { words: [], session: null, query: "", showList: false };

  async function load() {
    w.words = await state.store.list("vocab", "created_at", false);
  }
  function reset() {
    w.words = [];
    w.session = null;
  }

  const due = () => w.words.filter((x) => x.due <= ymd());

  function speak(text) {
    if (!window.speechSynthesis) return toast("Tu navegador no tiene voz para leer en voz alta.");
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = langCode(state.settings?.language);
    u.rate = 0.9;
    speechSynthesis.speak(u);
  }

  function openForm(word = null) {
    ctx.openSheet(`
      <form id="vocab-form">
        <h2>${word ? "Editar palabra" : "Palabra nueva"}</h2>
        <label class="field"><span>Palabra o frase</span>
          <input name="term" required maxlength="120" autocomplete="off" autocapitalize="off" value="${esc(word?.term || "")}" placeholder="Ej. to look forward to" /></label>
        <label class="field"><span>Significado</span>
          <input name="meaning" maxlength="300" autocomplete="off" value="${esc(word?.meaning || "")}" placeholder="Ej. tener ganas de algo" /></label>
        <label class="field"><span>Ejemplo <small>(opcional)</small></span>
          <input name="example" maxlength="300" autocomplete="off" value="${esc(word?.example || "")}" placeholder="Ej. I'm looking forward to the trip." /></label>
        <div class="dlg-actions">
          ${word ? `<button type="button" class="btn danger" id="vocab-del">Borrar</button>` : ""}
          <span class="spacer"></span>
          <button type="button" class="btn" data-sheet="close">Cancelar</button>
          <button type="submit" class="btn primary">Guardar</button>
        </div>
      </form>`);
    const f = document.getElementById("vocab-form");
    setTimeout(() => !word && f.term.focus(), 50);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const row = {
        term: f.term.value.trim(),
        meaning: f.meaning.value.trim() || null,
        example: f.example.value.trim() || null,
      };
      if (!row.term) return;
      try {
        if (word) {
          Object.assign(word, await state.store.update("vocab", word.id, row));
        } else {
          w.words.unshift(await state.store.insert("vocab", { ...row, due: ymd() }));
        }
        ctx.closeSheet();
        toast(word ? "Cambios guardados" : "Palabra agregada ✔");
        ctx.rerender();
      } catch (err) {
        toast("No se guardó: " + err.message, 4000);
      }
    });
    document.getElementById("vocab-del")?.addEventListener("click", async () => {
      if (!confirm(`¿Borrar "${word.term}"?`)) return;
      try {
        await state.store.remove("vocab", word.id);
        w.words = w.words.filter((x) => x.id !== word.id);
        ctx.closeSheet();
        ctx.rerender();
      } catch (err) {
        toast("No se pudo borrar: " + err.message);
      }
    });
  }

  function startSession() {
    const list = due().sort(() => Math.random() - 0.5);
    if (!list.length) return;
    w.session = { queue: list.map((x) => x.id), shown: false, done: 0, total: list.length };
    ctx.rerender();
  }

  async function grade(g) {
    const s = w.session;
    const id = s.queue.shift();
    const card = w.words.find((x) => x.id === id);
    const patch = schedule(card, g);
    Object.assign(card, patch);
    if (g === "again") s.queue.push(id); // vuelve a salir en esta sesión
    else s.done++;
    s.shown = false;
    if (!s.queue.length) {
      w.session = null;
      toast(`Repaso terminado: ${s.done} ${s.done === 1 ? "palabra" : "palabras"} 🎉`);
    }
    ctx.rerender();
    try {
      await state.store.update("vocab", id, patch);
    } catch (e) {
      toast("No se guardó el repaso: " + e.message, 4000);
    }
  }

  function render() {
    if (w.session) return renderSession();
    const d = due().length;
    const q = w.query.toLowerCase();
    const list = q
      ? w.words.filter((x) => (x.term + " " + (x.meaning || "")).toLowerCase().includes(q))
      : w.words;
    const learned = w.words.filter((x) => x.interval_days >= 21).length;
    return `
      <section class="card vocab-hero">
        <div class="vh-num">${d}</div>
        <div class="vh-text">
          <b>${d ? (d === 1 ? "palabra para repasar hoy" : "palabras para repasar hoy") : "Nada pendiente hoy 🎉"}</b>
          <span class="muted small">${w.words.length} en total · ${learned} ya dominadas</span>
        </div>
        ${d ? `<button class="btn primary" data-act="w-start">Repasar</button>` : ""}
      </section>
      <button class="btn block" data-act="w-add">+ Agregar palabra</button>
      ${
        w.words.length
          ? `<h2 class="section-title">Tus palabras</h2>
             <input class="search" type="search" placeholder="Buscar…" value="${esc(w.query)}" id="w-search" />
             <ul class="v-list">
               ${list
                 .slice(0, 200)
                 .map(
                   (x) => `
                 <li class="v-row">
                   <button class="play-btn soft" data-act="w-speak" data-id="${x.id}" aria-label="Escuchar">${ICON_SPEAK}</button>
                   <button class="v-row-text plain" data-act="w-edit" data-id="${x.id}">
                     <span class="name">${esc(x.term)}</span>
                     <span class="min">${esc(x.meaning || "")}</span>
                   </button>
                   <span class="dur">${x.due <= ymd() ? "hoy" : nextLabel(x.due)}</span>
                 </li>`
                 )
                 .join("")}
             </ul>`
          : `<p class="hint">Agrega las palabras nuevas que vayas aprendiendo. La app te las vuelve a preguntar justo antes de que se te olviden: al día siguiente, a los 3 días, a la semana…</p>`
      }`;
  }

  function nextLabel(d) {
    const days = Math.round((parseYmd(d) - parseYmd(ymd())) / 86400000);
    return days === 1 ? "mañana" : `en ${days} d`;
  }

  function renderSession() {
    const s = w.session;
    const card = w.words.find((x) => x.id === s.queue[0]);
    return `
      <section class="card flash">
        <div class="flash-top">
          <span class="muted small">${s.done} de ${s.total}</span>
          <button class="link-btn" data-act="w-exit">Salir</button>
        </div>
        <div class="flash-term">${esc(card.term)}</div>
        <button class="btn" data-act="w-speak" data-id="${card.id}">${ICON_SPEAK} Escuchar</button>
        ${
          s.shown
            ? `<div class="flash-back">
                 ${card.meaning ? `<div class="flash-meaning">${esc(card.meaning)}</div>` : ""}
                 ${card.example ? `<div class="flash-example">“${esc(card.example)}”</div>` : ""}
               </div>
               <div class="grades">
                 <button data-act="w-grade" data-g="again" class="g-again">Otra vez<small>hoy</small></button>
                 <button data-act="w-grade" data-g="hard" class="g-hard">Difícil<small>${nextLabel(schedule(card, "hard").due)}</small></button>
                 <button data-act="w-grade" data-g="good" class="g-good">Bien<small>${nextLabel(schedule(card, "good").due)}</small></button>
                 <button data-act="w-grade" data-g="easy" class="g-easy">Fácil<small>${nextLabel(schedule(card, "easy").due)}</small></button>
               </div>`
            : `<p class="muted">¿Te acuerdas qué significa?</p>
               <button class="btn primary block" data-act="w-show">Mostrar respuesta</button>`
        }
      </section>`;
  }

  function bind(root) {
    const s = root.querySelector("#w-search");
    s?.addEventListener("input", () => {
      w.query = s.value;
      const pos = s.selectionStart;
      ctx.rerender();
      const n = document.getElementById("w-search");
      n?.focus();
      n?.setSelectionRange(pos, pos);
    });
  }

  function handle(el, act) {
    switch (act) {
      case "w-add":
        return openForm();
      case "w-edit":
        return openForm(w.words.find((x) => x.id === el.dataset.id));
      case "w-speak":
        return speak(w.words.find((x) => x.id === el.dataset.id)?.term || "");
      case "w-start":
        return startSession();
      case "w-show":
        w.session.shown = true;
        return ctx.rerender();
      case "w-grade":
        return grade(el.dataset.g);
      case "w-exit":
        w.session = null;
        return ctx.rerender();
    }
  }

  return {
    load,
    reset,
    render,
    bind,
    handle,
    dueCount: () => due().length,
    get words() {
      return w.words;
    },
  };
}
