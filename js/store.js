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
  };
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
  };
}
