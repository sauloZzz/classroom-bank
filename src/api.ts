import { lang } from "./i18n.js";
import { $ } from "./utils.js";

/** Called when the server answers 401 while a session is open (registered by session.ts). */
let onSessionExpired: (message: string) => void = () => {};
export const whenSessionExpires = (f: (message: string) => void): void => void (onSessionExpired = f);
let hasSession = (): boolean => false;
export const defineHasSession = (f: () => boolean): void => void (hasSession = f);

// ---- Top loading bar ----
let pending = 0;
let barTimer: number | undefined;
function loadingStart(): void {
  pending++;
  clearTimeout(barTimer);
  barTimer = window.setTimeout(() => pending && $("loadingBar").classList.add("on"), 180);
}
function loadingEnd(): void {
  pending = Math.max(0, pending - 1);
  if (!pending) {
    clearTimeout(barTimer);
    $("loadingBar").classList.remove("on");
  }
}

/** Calls the server. Without `data` it sends GET; with `data` it sends POST with JSON. */
export async function api<T = { ok: true }>(path: string, data?: object): Promise<T> {
  loadingStart();
  try {
    const response = await fetch(path, {
      method: data === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", "X-Lang": lang() },
      body: data === undefined ? undefined : JSON.stringify(data),
      credentials: "same-origin",
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.status === 401 && hasSession() && path !== "/api/login") onSessionExpired(json.error || "401");
    if (!response.ok) throw new Error(json.error || "Error " + response.status);
    return json as T;
  } finally {
    loadingEnd();
  }
}

/** Message of a caught error. */
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
