// Recordatorios: notificaciones push (en iPhone requiere iOS 16.4+
// y la app agregada a la pantalla de inicio).
import { SUPABASE_URL } from "./config.js";

const FN = `${SUPABASE_URL}/functions/v1/recordatorios`;

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;

function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function pushSupport() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    if (isIOS() && !isStandalone()) {
      return { ok: false, reason: "En iPhone primero agrega la app a tu pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde el ícono." };
    }
    return { ok: false, reason: "Este navegador no permite notificaciones." };
  }
  return { ok: true };
}

export async function currentSubscription() {
  if (!pushSupport().ok) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function enablePush(store) {
  const sup = pushSupport();
  if (!sup.ok) throw new Error(sup.reason);
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("No diste permiso de notificaciones. Puedes activarlo en Ajustes del iPhone → Notificaciones → Constancia.");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const res = await fetch(`${FN}?vapid=1`);
    if (!res.ok) throw new Error("El servidor de recordatorios no respondió.");
    const { publicKey } = await res.json();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  }
  const j = sub.toJSON();
  const { error } = await store.supabase
    .from("push_subscriptions")
    .upsert(
      { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device: navigator.userAgent.slice(0, 120) },
      { onConflict: "endpoint" }
    );
  if (error) throw new Error(error.message);
  return true;
}

export async function disablePush(store) {
  const sub = await currentSubscription();
  if (!sub) return;
  await store.supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe();
}

export async function sendTest(store) {
  const { data, error } = await store.supabase.functions.invoke("recordatorios", { body: { test: true } });
  if (error) throw new Error(error.message);
  if (!data?.sent?.length) throw new Error("No encontré este dispositivo. Activa los recordatorios primero.");
  return data;
}
