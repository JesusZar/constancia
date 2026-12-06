// Modo sin internet: guarda una copia de tus datos para abrir la app
// sin conexión y una cola de cambios que se envían al reconectar.

const QKEY = "constancia-queue";
const CKEY = "constancia-cache-";

export function isNetworkError(e) {
  return !navigator.onLine || /failed to fetch|load failed|networkerror|network request failed|fetch/i.test(e?.message || "");
}

export function createSync({ getStore, onFlush }) {
  let queue = [];
  try {
    queue = JSON.parse(localStorage.getItem(QKEY)) || [];
  } catch {
    queue = [];
  }
  const save = () => {
    try {
      localStorage.setItem(QKEY, JSON.stringify(queue));
    } catch {
      /* sin almacenamiento */
    }
  };

  let flushing = false;

  // Ejecuta una operación; si no hay internet, la deja en cola.
  async function run(op, args) {
    if (queue.length) {
      // respeta el orden: si ya hay cosas en cola, esta va detrás
      queue.push({ op, args });
      save();
      flush();
      return "queued";
    }
    try {
      return await getStore()[op](...args);
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      queue.push({ op, args });
      save();
      return "queued";
    }
  }

  async function flush() {
    if (flushing || !queue.length || !navigator.onLine) return;
    flushing = true;
    try {
      while (queue.length) {
        const it = queue[0];
        try {
          await getStore()[it.op](...it.args);
        } catch (e) {
          if (isNetworkError(e)) break;
          // error de datos: se descarta para no bloquear la cola
        }
        queue.shift();
        save();
      }
    } finally {
      flushing = false;
      onFlush?.(queue.length);
    }
  }

  window.addEventListener("online", flush);

  return {
    run,
    flush,
    pending: () => queue.length,
    saveCache(uid, data) {
      try {
        localStorage.setItem(CKEY + uid, JSON.stringify({ at: Date.now(), ...data }));
      } catch {
        /* sin espacio: no pasa nada */
      }
    },
    loadCache(uid) {
      try {
        return JSON.parse(localStorage.getItem(CKEY + uid));
      } catch {
        return null;
      }
    },
    clear() {
      queue = [];
      save();
    },
  };
}
