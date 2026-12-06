// Capa de datos: Supabase (nube, sincroniza entre dispositivos)
// o modo demo (localStorage, solo este dispositivo).
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export async function createStore() {
  if (SUPABASE_URL && SUPABASE_KEY) {
    const { createClient } = await import(
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"
    );
    const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    return supabaseStore(sb);
  }
  return localStore();
}

// ---------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------
function supabaseStore(sb) {
  const check = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };

  return {
    mode: "cloud",

    async getUser() {
      const { data } = await sb.auth.getSession();
      return data.session?.user ?? null;
    },
    onAuthChange(cb) {
      sb.auth.onAuthStateChange((_event, session) => cb(session?.user ?? null));
    },
    async signIn(email, password) {
      return check(await sb.auth.signInWithPassword({ email, password })).user;
    },
    async signUp(email, password) {
      const data = check(
        await sb.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: location.origin + location.pathname },
        })
      );
      // Si Supabase pide confirmar el correo, no hay sesión todavía.
      return { user: data.user, needsConfirmation: !data.session };
    },
    async signOut() {
      await sb.auth.signOut();
    },

    async listTasks() {
      return check(
        await sb.from("tasks").select("*").order("sort").order("created_at")
      );
    },
    async createTask(task) {
      return check(await sb.from("tasks").insert(task).select().single());
    },
    async updateTask(id, patch) {
      return check(await sb.from("tasks").update(patch).eq("id", id).select().single());
    },

    // Trae todos los checks (paginado: Supabase devuelve máx. 1000 por consulta)
    async listChecks() {
      const page = 1000;
      let from = 0;
      const all = [];
      for (;;) {
        const rows = check(
          await sb
            .from("checks")
            .select("task_id, day, kind")
            .order("day")
            .range(from, from + page - 1)
        );
        all.push(...rows);
        if (rows.length < page) break;
        from += page;
      }
      return all;
    },
    async setCheck(taskId, day, kind) {
      if (!kind) {
        check(await sb.from("checks").delete().eq("task_id", taskId).eq("day", day));
      } else {
        check(
          await sb
            .from("checks")
            .upsert({ task_id: taskId, day, kind }, { onConflict: "task_id,day" })
        );
      }
    },

    // ---------- Fase 2: audios ----------
    async listRecordings() {
      return check(
        await sb.from("recordings").select("*").order("created_at", { ascending: false }).limit(1000)
      );
    },
    async saveRecording({ day, kind, topic, duration_sec, blob, mime }) {
      const { data } = await sb.auth.getSession();
      const uid = data.session?.user?.id;
      if (!uid) throw new Error("Sesión expirada. Vuelve a entrar.");
      const path = `${uid}/${day}_${Date.now()}.${extFor(mime)}`;
      const up = await sb.storage.from(AUDIO_BUCKET).upload(path, blob, { contentType: mime, upsert: false });
      if (up.error) throw new Error(up.error.message);
      const res = await sb
        .from("recordings")
        .insert({ day, kind, topic, duration_sec, path, mime })
        .select()
        .single();
      if (res.error) {
        await sb.storage.from(AUDIO_BUCKET).remove([path]);
        throw new Error(res.error.message);
      }
      return res.data;
    },
    // Enlaces temporales (6 h) para reproducir: el almacenamiento es privado.
    async audioUrls(recs) {
      const out = {};
      const now = Date.now();
      const missing = recs.filter((r) => !(urlCache.get(r.id)?.exp > now + 60_000));
      for (let i = 0; i < missing.length; i += 100) {
        const batch = missing.slice(i, i + 100);
        const { data, error } = await sb.storage
          .from(AUDIO_BUCKET)
          .createSignedUrls(batch.map((r) => r.path), 6 * 3600);
        if (error) throw new Error(error.message);
        data.forEach((d, j) => {
          if (d.signedUrl) urlCache.set(batch[j].id, { url: d.signedUrl, exp: now + 6 * 3600_000 });
        });
      }
      for (const r of recs) if (urlCache.has(r.id)) out[r.id] = urlCache.get(r.id).url;
      return out;
    },
    async deleteRecording(rec) {
      const rm = await sb.storage.from(AUDIO_BUCKET).remove([rec.path]);
      if (rm.error) throw new Error(rm.error.message);
      check(await sb.from("recordings").delete().eq("id", rec.id));
      urlCache.delete(rec.id);
    },
    async getSettings() {
      return check(await sb.from("user_settings").select("*").maybeSingle()) || {};
    },
    async saveSettings(s) {
      const { data } = await sb.auth.getSession();
      return check(
        await sb
          .from("user_settings")
          .upsert(
            { user_id: data.session?.user?.id, ...s, updated_at: new Date().toISOString() },
            { onConflict: "user_id" }
          )
          .select()
          .single()
      );
    },
  };
}

const AUDIO_BUCKET = "audios";
const urlCache = new Map();

function extFor(mime) {
  if (mime.includes("mp4") || mime.includes("aac")) return "m4a";
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mpeg")) return "mp3";
  return "audio";
}

// IndexedDB para guardar los audios en modo demo
function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("constancia-demo", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("blobs");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("blobs", mode);
    const req = fn(tx.objectStore("blobs"));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------
// Modo demo (solo este dispositivo)
// ---------------------------------------------------------------
function localStore() {
  const KEY = "habitos-demo-v1";
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || { tasks: [], checks: [] };
    } catch {
      return { tasks: [], checks: [] };
    }
  };
  const save = (db) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch {
      /* sin almacenamiento disponible: los datos viven solo en memoria */
    }
  };
  let db = load();
  const localUrls = new Map();
  const uid = () =>
    crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();

  return {
    mode: "demo",
    async getUser() {
      return { email: "modo demo" };
    },
    onAuthChange() {},
    async signIn() {},
    async signUp() {
      return { needsConfirmation: false };
    },
    async signOut() {},

    async listTasks() {
      return [...db.tasks].sort((a, b) => a.sort - b.sort);
    },
    async createTask(task) {
      const row = {
        id: uid(),
        sort: 0,
        archived_on: null,
        created_at: new Date().toISOString(),
        ...task,
      };
      db.tasks.push(row);
      save(db);
      return row;
    },
    async updateTask(id, patch) {
      const t = db.tasks.find((x) => x.id === id);
      Object.assign(t, patch);
      save(db);
      return t;
    },
    async listChecks() {
      return db.checks.map(({ task_id, day, kind }) => ({ task_id, day, kind }));
    },
    async setCheck(taskId, day, kind) {
      db.checks = db.checks.filter((c) => !(c.task_id === taskId && c.day === day));
      if (kind) db.checks.push({ task_id: taskId, day, kind });
      save(db);
    },

    async listRecordings() {
      return [...(db.recordings || [])].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    },
    async saveRecording({ day, kind, topic, duration_sec, blob, mime }) {
      const row = {
        id: uid(),
        day,
        kind,
        topic,
        duration_sec,
        mime,
        path: "local",
        created_at: new Date().toISOString(),
      };
      await idbDo("readwrite", (s) => s.put(blob, row.id));
      db.recordings = [...(db.recordings || []), row];
      save(db);
      return row;
    },
    async audioUrls(recs) {
      const out = {};
      for (const r of recs) {
        if (!localUrls.has(r.id)) {
          const blob = await idbDo("readonly", (s) => s.get(r.id));
          if (blob) localUrls.set(r.id, URL.createObjectURL(blob));
        }
        if (localUrls.has(r.id)) out[r.id] = localUrls.get(r.id);
      }
      return out;
    },
    async deleteRecording(rec) {
      await idbDo("readwrite", (s) => s.delete(rec.id));
      db.recordings = (db.recordings || []).filter((r) => r.id !== rec.id);
      save(db);
    },
    async getSettings() {
      return db.settings || {};
    },
    async saveSettings(s) {
      db.settings = { ...(db.settings || {}), ...s };
      save(db);
      return db.settings;
    },
  };
}
