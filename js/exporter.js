// Exporta todos tus datos (tareas, checks, notas, medidas, vocabulario,
// audios y fotos) en un archivo .zip.
import { ymd } from "./streaks.js";

export async function exportAll({ state, recordings, photos, measures, vocab }, onProgress) {
  const { default: JSZip } = await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm");
  const zip = new JSZip();
  const store = state.store;

  const checks = [...state.checks.entries()].map(([k, kind]) => {
    const [task_id, day] = k.split("|");
    return { task_id, day, kind };
  });
  const data = {
    app: "Constancia",
    exportado: new Date().toISOString(),
    ajustes: state.settings,
    tareas: state.tasks,
    checks,
    notas: state.notes,
    medidas: measures,
    vocabulario: vocab,
    audios: recordings.map(({ path, ...r }) => r),
    fotos: photos.map(({ path, ...p }) => p),
  };
  zip.file("datos.json", JSON.stringify(data, null, 2));

  // CSV sencillo de checks para abrir en Excel
  const names = Object.fromEntries(state.tasks.map((t) => [t.id, t.name]));
  zip.file(
    "checks.csv",
    "dia,tarea,tipo\n" +
      checks
        .sort((a, b) => (a.day < b.day ? -1 : 1))
        .map((c) => `${c.day},"${(names[c.task_id] || "").replace(/"/g, '""')}",${c.kind === "full" ? "completa" : "minima"}`)
        .join("\n")
  );

  const total = recordings.length + photos.length;
  let n = 0;
  const step = () => onProgress?.(Math.round((++n / Math.max(1, total)) * 80));

  if (recordings.length) {
    const urls = await store.audioUrls(recordings);
    for (const r of recordings) {
      try {
        const blob = await (await fetch(urls[r.id])).blob();
        const ext = r.mime?.includes("webm") ? "webm" : r.mime?.includes("ogg") ? "ogg" : "m4a";
        zip.file(`audios/${r.day}_${r.kind}_${r.id.slice(0, 6)}.${ext}`, blob);
      } catch {
        /* se omite si falla */
      }
      step();
    }
  }
  if (photos.length) {
    const urls = await store.fileUrls("fotos", photos.map((p) => p.path));
    for (const p of photos) {
      try {
        const blob = await (await fetch(urls[p.path])).blob();
        zip.file(`fotos/${p.day}_${p.pose}_${p.id.slice(0, 6)}.jpg`, blob);
      } catch {
        /* se omite si falla */
      }
      step();
    }
  }

  const blob = await zip.generateAsync({ type: "blob" }, (m) => onProgress?.(80 + Math.round(m.percent / 5)));
  return new File([blob], `constancia-respaldo-${ymd()}.zip`, { type: "application/zip" });
}

export async function deliverFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return;
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
