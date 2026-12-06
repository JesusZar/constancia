// Web Push (RFC 8291 aes128gcm + VAPID RFC 8292) solo con Web Crypto.
const enc = new TextEncoder();

function b64u(buf) {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64u(str) {
  const pad = "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob((str + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, len * 8));
}

async function generateVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return { publicKey: b64u(pub), privateJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d } };
}

async function encryptPayload(sub, payloadBytes) {
  const uaPublic = unb64u(sub.p256dh);
  const authSecret = unb64u(sub.auth);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));

  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(payloadBytes, new Uint8Array([2])))
  );
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, ct);
}

async function vapidHeader(endpoint, subject, vapid) {
  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const h = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const p = b64u(enc.encode(JSON.stringify({ aud, exp, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", { ...vapid.privateJwk, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${h}.${p}`));
  return `vapid t=${h}.${p}.${b64u(sig)}, k=${vapid.publicKey}`;
}

async function sendPush(sub, payload, vapid, subject) {
  const body = await encryptPayload(sub, enc.encode(payload));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "normal",
      Authorization: await vapidHeader(sub.endpoint, subject, vapid),
    },
    body,
  });
  return res.status;
}

// =============================================================
// Constancia — función "recordatorios"
//  · GET  ?vapid=1           → clave pública para suscribirse
//  · POST {test:true} + sesión → notificación de prueba al usuario
//  · POST (cron cada 15 min) → avisa a quien tenga tareas pendientes
//    a su hora elegida (una vez al día)
// Las claves VAPID se generan aquí la primera vez y se guardan en la
// tabla privada app_secrets (nadie las teclea ni salen de Supabase).
// =============================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const SUBJECT = "https://jesuszar.github.io/constancia/";
function serverKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return keys.default || Object.values(keys)[0];
  } catch {
    return Deno.env.get("SUPABASE_SECRET_KEY");
  }
}
const sb = createClient(Deno.env.get("SUPABASE_URL"), serverKey(), {
  auth: { persistSession: false },
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function getVapid() {
  const first = await sb.from("app_secrets").select("value").eq("name", "vapid").maybeSingle();
  if (first.error) throw new Error("app_secrets: " + first.error.message + " · claves: " + envKeyNames());
  if (first.data?.value) return first.data.value;
  const keys = await generateVapidKeys();
  const { error } = await sb.from("app_secrets").insert({ name: "vapid", value: keys });
  if (error) {
    // otra ejecución pudo crearlas al mismo tiempo
    const again = await sb.from("app_secrets").select("value").eq("name", "vapid").single();
    if (again.error) throw new Error("app_secrets: " + error.message);
    return again.data.value;
  }
  return keys;
}
// Solo nombres (nunca valores) para diagnosticar la configuración.
function envKeyNames() {
  return Object.keys(Deno.env.toObject()).filter((k) => k.startsWith("SUPABASE")).join(",");
}

function localNow(tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

async function pendingTasks(userId, day) {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  const { data: tasks } = await sb
    .from("tasks")
    .select("id, name, days, start_date, archived_on")
    .eq("user_id", userId)
    .lte("start_date", day);
  const todays = (tasks ?? []).filter((t) => t.days.includes(dow) && (!t.archived_on || day < t.archived_on));
  const { data: checks } = await sb.from("checks").select("task_id").eq("user_id", userId).eq("day", day);
  const done = new Set((checks ?? []).map((c) => c.task_id));
  return todays.filter((t) => !done.has(t.id));
}

async function notifyUser(userId, payload, vapid) {
  const { data: subs } = await sb.from("push_subscriptions").select("*").eq("user_id", userId);
  const out = [];
  for (const s of subs ?? []) {
    try {
      const status = await sendPush(s, JSON.stringify(payload), vapid, SUBJECT);
      if (status === 404 || status === 410) await sb.from("push_subscriptions").delete().eq("id", s.id);
      out.push(status);
    } catch (e) {
      out.push(String(e?.message || e));
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = new URL(req.url);
    const vapid = await getVapid();
    if (req.method === "GET") {
      if (url.searchParams.has("vapid")) return json({ publicKey: vapid.publicKey });
      return json({ ok: true });
    }

    const body = await req.json().catch(() => ({}));

    // Prueba: solo para el usuario con sesión
    if (body.test) {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const { data } = await sb.auth.getUser(token);
      if (!data?.user) return json({ error: "Necesitas iniciar sesión." }, 401);
      const sent = await notifyUser(
        data.user.id,
        { title: "🔔 Recordatorios activados", body: "Así te avisaré cuando te falten tareas del día.", url: "./" },
        vapid
      );
      return json({ sent });
    }

    // Ejecución programada
    const { data: settings } = await sb
      .from("user_settings")
      .select("user_id, reminder_time, timezone, last_reminder_on")
      .not("reminder_time", "is", null);
    const report = [];
    for (const s of settings ?? []) {
      const { day, minutes } = localNow(s.timezone || "America/Hermosillo");
      const [h, m] = s.reminder_time.split(":").map(Number);
      if (minutes < h * 60 + m || s.last_reminder_on === day) continue;
      await sb.from("user_settings").update({ last_reminder_on: day }).eq("user_id", s.user_id);
      const pending = await pendingTasks(s.user_id, day);
      if (!pending.length) continue;
      const n = pending.length;
      const names = pending.slice(0, 3).map((t) => t.name).join(" · ") + (n > 3 ? "…" : "");
      const sent = await notifyUser(
        s.user_id,
        { title: `Te ${n === 1 ? "falta 1 tarea" : `faltan ${n} tareas`} hoy 🔥`, body: names, url: "./" },
        vapid
      );
      report.push({ pending: n, sent });
    }
    return json({ ok: true, report });
  } catch (e) {
    return json({ error: String(e?.message || e) }, 500);
  }
});
