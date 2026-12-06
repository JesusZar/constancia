// Fase 3 — Físico: fotos de progreso con silueta guía, comparador,
// timelapse y medidas.
import { ymd, parseYmd, addDays, weekday } from "./streaks.js";

const BUCKET = "fotos";
const POSES = { frente: "Frente", lado: "Perfil", espalda: "Espalda" };
const DAY_NAME = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const METRICS = [
  { key: "waist", label: "Cintura", unit: "cm" },
  { key: "chest", label: "Pecho", unit: "cm" },
  { key: "hips", label: "Cadera", unit: "cm" },
  { key: "arm", label: "Brazo", unit: "cm" },
  { key: "weight", label: "Peso", unit: "kg" },
];

const ICON_CAM =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3v10H4z"/><circle cx="12" cy="13.2" r="3.6"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_FLIP =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2M20 4v4h-4M4 20v-4h4"/></svg>';

const fmtDay = (d) => parseYmd(d).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
const fmtDayShort = (d) => parseYmd(d).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const mondayOf = (d) => addDays(d, -((weekday(d) + 6) % 7));

function drawCover(g, img, w, h) {
  const iw = img.width || img.videoWidth;
  const ih = img.height || img.videoHeight;
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s,
    dh = ih * s;
  g.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function toJpeg(src, w, h, mirror) {
  const s = Math.min(1, 1080 / Math.max(w, h));
  const cw = Math.round(w * s),
    ch = Math.round(h * s);
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const g = c.getContext("2d");
  if (mirror) {
    g.translate(cw, 0);
    g.scale(-1, 1);
  }
  g.drawImage(src, 0, 0, cw, ch);
  return new Promise((res) => c.toBlob((b) => res({ blob: b, width: cw, height: ch }), "image/jpeg", 0.82));
}

async function loadBitmap(blobOrUrl) {
  const blob = typeof blobOrUrl === "string" ? await (await fetch(blobOrUrl)).blob() : blobOrUrl;
  try {
    return await createImageBitmap(blob);
  } catch {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  }
}

export function createPhysical(ctx) {
  // ctx: { state, toast, esc, rerender, openSheet, closeSheet, onPhotoSaved(day) }
  const { state, toast, esc } = ctx;
  const p = {
    photos: [],
    measures: [],
    urls: {},
    pose: "frente",
    cmp: { pose: "frente", a: null, b: null, pos: 50 },
    show: false, // modo discreto: fotos ocultas hasta tocar "Mostrar"
    cam: null,
  };

  const settings = () => state.settings || {};
  const poses = () => (settings().photo_poses?.length ? settings().photo_poses : ["frente"]);
  const photoDay = () => settings().photo_day ?? 0;

  async function load() {
    const [ph, me] = await Promise.all([
      state.store.list("photos", "created_at", true),
      state.store.list("measurements", "day", true),
    ]);
    p.photos = ph;
    p.measures = me;
    refreshUrls();
  }

  async function refreshUrls() {
    try {
      const urls = await state.store.fileUrls(BUCKET, p.photos.map((x) => x.path));
      p.urls = { ...p.urls, ...urls };
      if (state.view === "fisico") ctx.rerender();
    } catch {
      /* se reintenta más tarde */
    }
  }

  function reset() {
    closeCamera();
    p.photos = [];
    p.measures = [];
    p.urls = {};
    p.show = false;
  }

  // ¿Ya hay foto esta semana?
  function weekStatus(day = ymd()) {
    const mon = mondayOf(day);
    const sun = addDays(mon, 6);
    const thisWeek = p.photos.filter((x) => x.day >= mon && x.day <= sun);
    return { done: thisWeek.length > 0, isPhotoDay: weekday(day) === photoDay(), photos: thisWeek };
  }

  // ---------------------------------------------------------------
  // Cámara
  // ---------------------------------------------------------------
  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast("Este navegador no permite usar la cámara. Usa “Subir de la galería”.", 4500);
      return;
    }
    p.cam = { facing: "user", timer: 5, ghost: true, stream: null, preview: null, countdown: 0 };
    p.pose = poses()[0];
    renderCamera();
    await startStream();
  }

  async function startStream() {
    const cam = p.cam;
    if (!cam) return;
    cam.stream?.getTracks().forEach((t) => t.stop());
    try {
      cam.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: cam.facing, width: { ideal: 1080 }, height: { ideal: 1920 } },
        audio: false,
      });
    } catch {
      closeCamera();
      toast("Necesito permiso para usar la cámara. Actívalo en los ajustes del navegador.", 5000);
      return;
    }
    const v = document.getElementById("cam-video");
    if (v) {
      v.srcObject = cam.stream;
      v.play().catch(() => {});
    }
  }

  function closeCamera() {
    if (!p.cam) return;
    p.cam.stream?.getTracks().forEach((t) => t.stop());
    clearInterval(p.cam.timerId);
    if (p.cam.preview?.url) URL.revokeObjectURL(p.cam.preview.url);
    p.cam = null;
    document.getElementById("cam")?.remove();
    document.body.classList.remove("no-scroll");
  }

  function ghostFor(pose) {
    const list = p.photos.filter((x) => x.pose === pose);
    const last = list[list.length - 1];
    return last ? p.urls[last.path] : null;
  }

  function renderCamera() {
    const cam = p.cam;
    if (!cam) return;
    let el = document.getElementById("cam");
    if (!el) {
      el = document.createElement("div");
      el.id = "cam";
      document.body.appendChild(el);
      document.body.classList.add("no-scroll");
      el.addEventListener("click", onCamClick);
    }
    const ghost = ghostFor(p.pose);
    const posesSeg = Object.entries(POSES)
      .map(
        ([k, label]) =>
          `<button class="${p.pose === k ? "on" : ""}" data-cam="pose" data-pose="${k}">${label}</button>`
      )
      .join("");

    if (cam.preview) {
      el.innerHTML = `
        <div class="cam-stage"><img src="${cam.preview.url}" alt="Foto tomada" class="cam-shot" /></div>
        <div class="cam-top">
          <button class="cam-icon" data-cam="close" aria-label="Cerrar">${ICON_X}</button>
          <div class="cam-seg">${posesSeg}</div>
          <span style="width:44px"></span>
        </div>
        <div class="cam-bottom">
          <div class="cam-actions">
            <button class="btn" data-cam="retake" ${cam.saving ? "disabled" : ""}>Repetir</button>
            <button class="btn primary" data-cam="save" ${cam.saving ? "disabled" : ""}>${cam.saving ? "Guardando…" : "Guardar foto"}</button>
          </div>
        </div>`;
      return;
    }

    el.innerHTML = `
      <div class="cam-stage">
        <video id="cam-video" playsinline autoplay muted class="${cam.facing === "user" ? "mirror" : ""}"></video>
        ${ghost && cam.ghost ? `<img src="${ghost}" class="cam-ghost" alt="" crossorigin="anonymous" />` : ""}
        ${cam.countdown ? `<div class="cam-count">${cam.countdown}</div>` : ""}
      </div>
      <div class="cam-top">
        <button class="cam-icon" data-cam="close" aria-label="Cerrar">${ICON_X}</button>
        <div class="cam-seg">${posesSeg}</div>
        <button class="cam-icon" data-cam="flip" aria-label="Cambiar cámara">${ICON_FLIP}</button>
      </div>
      <div class="cam-bottom">
        <div class="cam-opts">
          ${
            ghost
              ? `<button class="${cam.ghost ? "on" : ""}" data-cam="ghost">Silueta ${cam.ghost ? "ON" : "OFF"}</button>`
              : `<span class="cam-note">Primera foto de “${POSES[p.pose]}”: la próxima vez verás esta como guía.</span>`
          }
          <button data-cam="timer">⏱ ${cam.timer ? cam.timer + " s" : "Sin temporizador"}</button>
        </div>
        <button class="shutter" data-cam="shoot" aria-label="Tomar foto" ${cam.countdown ? "disabled" : ""}></button>
      </div>`;
    const v = document.getElementById("cam-video");
    if (v && cam.stream) {
      v.srcObject = cam.stream;
      v.play().catch(() => {});
    }
  }

  function onCamClick(e) {
    const b = e.target.closest("[data-cam]");
    if (!b || !p.cam) return;
    const cam = p.cam;
    switch (b.dataset.cam) {
      case "close":
        return closeCamera();
      case "pose":
        p.pose = b.dataset.pose;
        return renderCamera();
      case "flip":
        cam.facing = cam.facing === "user" ? "environment" : "user";
        renderCamera();
        return startStream();
      case "ghost":
        cam.ghost = !cam.ghost;
        return renderCamera();
      case "timer":
        cam.timer = cam.timer === 0 ? 5 : cam.timer === 5 ? 10 : 0;
        return renderCamera();
      case "shoot":
        return shoot();
      case "retake":
        URL.revokeObjectURL(cam.preview.url);
        cam.preview = null;
        renderCamera();
        if (!cam.stream || cam.stream.getTracks().every((t) => t.readyState === "ended")) startStream();
        return;
      case "save":
        return savePhoto();
    }
  }

  function shoot() {
    const cam = p.cam;
    if (!cam.timer) return capture();
    cam.countdown = cam.timer;
    renderCamera();
    cam.timerId = setInterval(() => {
      if (!p.cam) return;
      cam.countdown--;
      if (cam.countdown <= 0) {
        clearInterval(cam.timerId);
        cam.countdown = 0;
        capture();
      } else {
        const c = document.querySelector(".cam-count");
        if (c) c.textContent = cam.countdown;
      }
    }, 1000);
  }

  async function capture() {
    const cam = p.cam;
    const v = document.getElementById("cam-video");
    if (!v || !v.videoWidth) {
      toast("La cámara aún no está lista.");
      renderCamera();
      return;
    }
    const shot = await toJpeg(v, v.videoWidth, v.videoHeight, cam.facing === "user");
    cam.preview = { ...shot, url: URL.createObjectURL(shot.blob) };
    renderCamera();
  }

  async function fromFile(file) {
    if (!file) return;
    try {
      const bmp = await loadBitmap(file);
      const shot = await toJpeg(bmp, bmp.width, bmp.height, false);
      p.cam = { facing: "user", timer: 0, ghost: false, stream: null, countdown: 0, preview: { ...shot, url: URL.createObjectURL(shot.blob) } };
      p.pose = poses()[0];
      renderCamera();
    } catch {
      toast("No pude abrir esa imagen.");
    }
  }

  async function savePhoto() {
    const cam = p.cam;
    if (!cam?.preview) return;
    cam.saving = true;
    renderCamera();
    const day = ymd();
    try {
      const path = await state.store.uploadFile(BUCKET, cam.preview.blob, `${day}_${p.pose}_${Date.now()}.jpg`);
      let row;
      try {
        row = await state.store.insert("photos", {
          day,
          pose: p.pose,
          path,
          width: cam.preview.width,
          height: cam.preview.height,
        });
      } catch (e) {
        await state.store.removeFile(BUCKET, path).catch(() => {});
        throw e;
      }
      p.urls[path] = cam.preview.url;
      cam.preview.url = null; // la seguimos usando en la galería
      p.photos.push(row);
      // ¿Faltan otras poses de hoy?
      const pending = poses().filter((ps) => !p.photos.some((x) => x.day === day && x.pose === ps));
      if (pending.length) {
        toast(`Foto guardada ✔ Sigue: ${POSES[pending[0]]}`);
        p.pose = pending[0];
        cam.preview = null;
        cam.saving = false;
        renderCamera();
        if (!cam.stream) closeCamera();
      } else {
        closeCamera();
        toast("Foto guardada 📸");
      }
      await ctx.onPhotoSaved(day);
      ctx.rerender();
    } catch (e) {
      cam.saving = false;
      renderCamera();
      toast("No se guardó: " + e.message, 5000);
    }
  }

  async function removePhoto(id) {
    const ph = p.photos.find((x) => x.id === id);
    if (!ph) return;
    if (!confirm(`¿Borrar la foto (${POSES[ph.pose]}) del ${fmtDay(ph.day)}? No se puede deshacer.`)) return;
    try {
      await state.store.removeFile(BUCKET, ph.path);
      await state.store.remove("photos", id);
      p.photos = p.photos.filter((x) => x.id !== id);
      toast("Foto borrada");
    } catch (e) {
      toast("No se pudo borrar: " + e.message, 4000);
    }
    ctx.rerender();
  }

  // ---------------------------------------------------------------
  // Timelapse (video vertical 9:16)
  // ---------------------------------------------------------------
  async function makeTimelapse(pose) {
    const byDay = new Map();
    for (const ph of p.photos.filter((x) => x.pose === pose)) byDay.set(ph.day, ph);
    const list = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    if (list.length < 2) return toast("Necesitas al menos 2 fotos de esa pose.");
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      return toast("Este navegador no puede crear video. Prueba en Chrome o en tu iPhone.", 4500);
    }
    const mime =
      ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) =>
        MediaRecorder.isTypeSupported(t)
      ) || "";

    ctx.openSheet(`<h2>Creando timelapse…</h2><p class="muted" id="tl-msg">Preparando ${list.length} fotos</p><div class="bar"><div id="tl-bar" style="width:0%"></div></div>`);
    try {
      const imgs = [];
      for (const ph of list) {
        if (!p.urls[ph.path]) await refreshUrls();
        imgs.push(await loadBitmap(p.urls[ph.path]));
      }
      const W = 720,
        H = 1280;
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const g = c.getContext("2d");
      const stream = c.captureStream(30);
      const mr = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 4_000_000 });
      const chunks = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((res) => (mr.onstop = res));

      const HOLD = 700,
        FADE = 250,
        END = 1500;
      const total = imgs.length * HOLD + END;
      const first = list[0].day;

      const frame = (i, alpha) => {
        g.fillStyle = "#000";
        g.fillRect(0, 0, W, H);
        drawCover(g, imgs[i], W, H);
        if (alpha > 0 && imgs[i + 1]) {
          g.globalAlpha = alpha;
          drawCover(g, imgs[i + 1], W, H);
          g.globalAlpha = 1;
        }
        const idx = alpha > 0.5 && imgs[i + 1] ? i + 1 : i;
        const d = list[idx].day;
        const weeks = Math.round((parseYmd(d) - parseYmd(first)) / (7 * 86400000));
        g.fillStyle = "rgba(0,0,0,0.55)";
        g.beginPath();
        g.roundRect?.(W / 2 - 190, H - 170, 380, 110, 22);
        g.fill();
        g.fillStyle = "#fff";
        g.textAlign = "center";
        g.font = "700 40px -apple-system, system-ui, sans-serif";
        g.fillText(weeks === 0 ? "Inicio" : `Semana ${weeks}`, W / 2, H - 112);
        g.font = "500 28px -apple-system, system-ui, sans-serif";
        g.fillText(fmtDay(d), W / 2, H - 74);
      };

      frame(0, 0);
      mr.start(250);
      const t0 = performance.now();
      await new Promise((resolve) => {
        const step = () => {
          const t = performance.now() - t0;
          if (t >= total) return resolve();
          const i = Math.min(imgs.length - 1, Math.floor(t / HOLD));
          const inHold = t - i * HOLD;
          const alpha = i < imgs.length - 1 && inHold > HOLD - FADE ? (inHold - (HOLD - FADE)) / FADE : 0;
          frame(i, alpha);
          const bar = document.getElementById("tl-bar");
          if (bar) bar.style.width = Math.round((t / total) * 100) + "%";
          requestAnimationFrame(step);
        };
        step();
      });
      mr.stop();
      await done;
      const type = (mr.mimeType || mime || "video/webm").split(";")[0];
      const blob = new Blob(chunks, { type });
      const ext = type.includes("mp4") ? "mp4" : "webm";
      const file = new File([blob], `constancia-timelapse-${POSES[pose].toLowerCase()}.${ext}`, { type });
      const url = URL.createObjectURL(blob);
      ctx.openSheet(`
        <h2>Tu timelapse</h2>
        <video src="${url}" controls playsinline loop class="tl-video"></video>
        <div class="dlg-actions">
          <span class="spacer"></span>
          <button class="btn" data-sheet="close">Cerrar</button>
          <button class="btn primary" id="tl-share">Guardar / compartir</button>
        </div>`);
      document.getElementById("tl-share").onclick = async () => {
        if (navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title: "Mi progreso" });
          } catch {
            /* cancelado */
          }
        } else {
          const a = document.createElement("a");
          a.href = url;
          a.download = file.name;
          a.click();
        }
      };
    } catch (e) {
      ctx.closeSheet();
      toast("No se pudo crear el video: " + e.message, 5000);
    }
  }

  // ---------------------------------------------------------------
  // Medidas
  // ---------------------------------------------------------------
  async function saveMeasures(form) {
    const row = { day: ymd() };
    let any = false;
    for (const m of METRICS) {
      const raw = form[m.key].value.trim().replace(",", ".");
      const val = raw === "" ? null : Number(raw);
      if (val !== null && !Number.isFinite(val)) return toast(`Revisa el valor de ${m.label}.`);
      row[m.key] = val;
      if (val !== null) any = true;
    }
    if (!any) return toast("Escribe al menos una medida.");
    try {
      const saved = await state.store.upsertDay("measurements", row);
      p.measures = p.measures.filter((x) => x.day !== saved.day).concat(saved).sort((a, b) => (a.day < b.day ? -1 : 1));
      toast("Medidas guardadas");
      ctx.rerender();
    } catch (e) {
      toast("No se guardó: " + e.message, 4500);
    }
  }

  function sparkline(values) {
    if (values.length < 2) return "";
    const W = 110,
      H = 30;
    const min = Math.min(...values),
      max = Math.max(...values);
    const span = max - min || 1;
    const pts = values
      .map((v, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${(H - 3 - ((v - min) / span) * (H - 6)).toFixed(1)}`)
      .join(" ");
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }

  // ---------------------------------------------------------------
  // Ajustes de fotos
  // ---------------------------------------------------------------
  function openSettings() {
    const s = settings();
    ctx.openSheet(`
      <form id="photo-settings">
        <h2>Ajustes de fotos</h2>
        <label class="field"><span>Día de la foto semanal</span>
          <select name="photo_day">${DAY_NAME.map((n, i) => `<option value="${i}" ${i === photoDay() ? "selected" : ""}>${n}</option>`).join("")}</select>
        </label>
        <fieldset class="field"><legend>Poses que quieres tomar</legend>
          <div class="pose-checks">
            ${Object.entries(POSES)
              .map(
                ([k, l]) =>
                  `<label><input type="checkbox" name="poses" value="${k}" ${poses().includes(k) ? "checked" : ""}/><span>${l}</span></label>`
              )
              .join("")}
          </div>
        </fieldset>
        <label class="check-field">
          <input type="checkbox" name="discreet" ${s.discreet ? "checked" : ""}/>
          <span><b>Modo discreto:</b> las fotos se ocultan hasta que tocas “Mostrar”.</span>
        </label>
        <div class="dlg-actions">
          <span class="spacer"></span>
          <button type="button" class="btn" data-sheet="close">Cancelar</button>
          <button type="submit" class="btn primary">Guardar</button>
        </div>
      </form>`);
    document.getElementById("photo-settings").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const sel = [...f.querySelectorAll('input[name="poses"]:checked')].map((x) => x.value);
      if (!sel.length) return toast("Elige al menos una pose.");
      try {
        await ctx.saveSettings({ photo_day: Number(f.photo_day.value), photo_poses: sel, discreet: f.discreet.checked });
        ctx.closeSheet();
        toast("Ajustes guardados");
      } catch (err) {
        toast("No se guardó: " + err.message, 4000);
      }
    });
  }

  // ---------------------------------------------------------------
  // Vista
  // ---------------------------------------------------------------
  function render() {
    const today = ymd();
    const ws = weekStatus(today);
    const hidden = settings().discreet && !p.show;

    return `
      <header class="top">
        <h1>Físico</h1>
        <button class="btn" data-act="f-settings">⚙︎ Ajustes</button>
      </header>
      ${weekCard(ws, hidden)}
      ${hidden ? `<button class="btn block reveal-btn" data-act="f-show">👁 Mostrar fotos</button>` : compareCard() + galleryList()}
      ${measuresCard(today)}
    `;
  }

  function weekCard(ws, hidden) {
    const pd = DAY_NAME[photoDay()];
    let status;
    if (ws.done) {
      status = `<div class="label ok-text">✔ Foto de esta semana lista</div>
        ${hidden ? "" : `<div class="thumbs">${ws.photos.map((x) => thumb(x)).join("")}</div>`}`;
    } else if (ws.isPhotoDay) {
      status = `<div class="label">Hoy toca foto 📸</div><p class="muted">Misma luz, misma distancia, misma ropa: así la comparación es justa.</p>`;
    } else {
      status = `<div class="label">Foto semanal · los ${pd}</div><p class="muted">Puedes tomarla antes si quieres; cuenta para toda la semana.</p>`;
    }
    return `
      <section class="card f-week">
        ${status}
        <div class="f-actions">
          <button class="btn primary big-btn" data-act="f-camera">${ICON_CAM} Tomar foto</button>
          <label class="btn file-btn">Subir de la galería<input type="file" accept="image/*" id="f-file" hidden /></label>
        </div>
      </section>`;
  }

  function thumb(x, withDelete = false) {
    const url = p.urls[x.path];
    return `
      <figure class="thumb">
        ${url ? `<img src="${url}" alt="${POSES[x.pose]} ${fmtDay(x.day)}" loading="lazy" />` : `<div class="ph-loading"></div>`}
        <figcaption>${POSES[x.pose]}</figcaption>
        ${withDelete ? `<button class="thumb-del" data-act="f-delete" data-id="${x.id}" aria-label="Borrar foto">×</button>` : ""}
      </figure>`;
  }

  function compareCard() {
    const pose = p.cmp.pose;
    const byDay = new Map();
    for (const ph of p.photos.filter((x) => x.pose === pose)) byDay.set(ph.day, ph);
    const list = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    const posesWithPhotos = Object.keys(POSES).filter((k) => p.photos.some((x) => x.pose === k));
    const seg =
      posesWithPhotos.length > 1
        ? `<div class="seg v-seg small">${posesWithPhotos
            .map((k) => `<button class="${k === pose ? "on" : ""}" data-act="f-cmp-pose" data-pose="${k}">${POSES[k]}</button>`)
            .join("")}</div>`
        : "";

    if (list.length < 2) {
      return `
        <h2 class="section-title">Antes y después</h2>
        <section class="card">${seg}<p class="muted">Cuando tengas fotos de dos semanas distintas podrás compararlas deslizando una sobre otra.</p></section>`;
    }
    const a = list.find((x) => x.day === p.cmp.a) || list[0];
    const b = list.find((x) => x.day === p.cmp.b) || list[list.length - 1];
    const opts = (sel) => list.map((x) => `<option value="${x.day}" ${x.day === sel ? "selected" : ""}>${fmtDay(x.day)}</option>`).join("");
    const weeks = Math.round((parseYmd(b.day) - parseYmd(a.day)) / (7 * 86400000));
    return `
      <h2 class="section-title">Antes y después</h2>
      <section class="card">
        ${seg}
        <div class="cmp-selects">
          <select data-cmp="a" aria-label="Foto de antes">${opts(a.day)}</select>
          <span>→</span>
          <select data-cmp="b" aria-label="Foto de después">${opts(b.day)}</select>
        </div>
        <div class="cmp" style="aspect-ratio:${a.width && a.height ? `${a.width}/${a.height}` : "3/4"}">
          <img src="${p.urls[a.path] || ""}" alt="Antes" />
          <img src="${p.urls[b.path] || ""}" alt="Después" class="cmp-after" style="clip-path:inset(0 0 0 ${p.cmp.pos}%)" />
          <div class="cmp-line" style="left:${p.cmp.pos}%"></div>
          <span class="cmp-tag left">Antes</span><span class="cmp-tag right">Después</span>
          <input type="range" min="0" max="100" value="${p.cmp.pos}" class="cmp-range" aria-label="Deslizar comparación" />
        </div>
        <p class="muted small">${weeks} ${weeks === 1 ? "semana" : "semanas"} de diferencia</p>
        <button class="btn block" data-act="f-timelapse">🎬 Crear timelapse (${list.length} fotos)</button>
      </section>`;
  }

  function galleryList() {
    if (!p.photos.length) return "";
    const byDay = new Map();
    for (const ph of [...p.photos].reverse()) {
      if (!byDay.has(ph.day)) byDay.set(ph.day, []);
      byDay.get(ph.day).push(ph);
    }
    return `
      <h2 class="section-title">Tus fotos</h2>
      ${[...byDay.entries()]
        .map(
          ([day, list]) => `
        <div class="gal-day">
          <div class="label">${fmtDay(day)}</div>
          <div class="thumbs">${list.map((x) => thumb(x, true)).join("")}</div>
        </div>`
        )
        .join("")}`;
  }

  function measuresCard(today) {
    const cur = p.measures.find((x) => x.day === today) || {};
    const trends = METRICS.map((m) => {
      const pts = p.measures.filter((x) => x[m.key] != null).map((x) => ({ day: x.day, v: Number(x[m.key]) }));
      if (!pts.length) return "";
      const first = pts[0],
        last = pts[pts.length - 1];
      const delta = Math.round((last.v - first.v) * 10) / 10;
      return `
        <div class="m-row">
          <div class="m-name">${m.label}</div>
          <div class="m-val">${last.v} <small>${m.unit}</small></div>
          ${sparkline(pts.map((x) => x.v))}
          <div class="m-delta">${pts.length > 1 ? `${delta > 0 ? "+" : ""}${delta} ${m.unit}<br><small>desde ${fmtDayShort(first.day)}</small>` : "<small>primera</small>"}</div>
        </div>`;
    }).join("");
    return `
      <h2 class="section-title">Medidas</h2>
      <section class="card">
        <form id="m-form" class="m-form">
          ${METRICS.map(
            (m) => `
            <label><span>${m.label} <small>${m.unit}</small></span>
              <input name="${m.key}" inputmode="decimal" value="${cur[m.key] ?? ""}" placeholder="—" /></label>`
          ).join("")}
          <button class="btn primary" type="submit">Guardar medidas de hoy</button>
        </form>
        <p class="muted small">Todas son opcionales. La cinta métrica suele decir más que la báscula.</p>
        ${trends ? `<div class="m-trends">${trends}</div>` : ""}
      </section>`;
  }

  // Eventos que no pasan por data-act (selects, range, archivo, formulario)
  function bind(root) {
    root.querySelector("#f-file")?.addEventListener("change", (e) => fromFile(e.target.files[0]));
    root.querySelector("#m-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      saveMeasures(e.target);
    });
    root.querySelectorAll("[data-cmp]").forEach((s) =>
      s.addEventListener("change", () => {
        p.cmp[s.dataset.cmp] = s.value;
        ctx.rerender();
      })
    );
    const range = root.querySelector(".cmp-range");
    range?.addEventListener("input", () => {
      p.cmp.pos = Number(range.value);
      root.querySelector(".cmp-after").style.clipPath = `inset(0 0 0 ${p.cmp.pos}%)`;
      root.querySelector(".cmp-line").style.left = p.cmp.pos + "%";
    });
  }

  function handle(el, act) {
    switch (act) {
      case "f-camera":
        return openCamera();
      case "f-settings":
        return openSettings();
      case "f-show":
        p.show = true;
        return ctx.rerender();
      case "f-delete":
        return removePhoto(el.dataset.id);
      case "f-cmp-pose":
        p.cmp = { pose: el.dataset.pose, a: null, b: null, pos: 50 };
        return ctx.rerender();
      case "f-timelapse":
        return makeTimelapse(p.cmp.pose);
    }
  }

  return {
    load,
    reset,
    render,
    bind,
    handle,
    weekStatus,
    refreshUrls,
    get photos() {
      return p.photos;
    },
    get measures() {
      return p.measures;
    },
  };
}
