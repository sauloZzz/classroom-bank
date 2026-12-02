import { lang } from "./i18n.js";
import { $ } from "./utils.js";
/** Called when the server answers 401 while a session is open (registered by session.ts). */
let onSessionExpired = () => { };
export const whenSessionExpires = (f) => void (onSessionExpired = f);
let hasSession = () => false;
export const defineHasSession = (f) => void (hasSession = f);
// ---- Top loading bar ----
let pending = 0;
let barTimer;
function loadingStart() {
    pending++;
    clearTimeout(barTimer);
    barTimer = window.setTimeout(() => pending && $("loadingBar").classList.add("on"), 180);
}
function loadingEnd() {
    pending = Math.max(0, pending - 1);
    if (!pending) {
        clearTimeout(barTimer);
        $("loadingBar").classList.remove("on");
    }
}
/** Calls the server. Without `data` it sends GET; with `data` it sends POST with JSON. */
export async function api(path, data) {
    loadingStart();
    try {
        const response = await fetch(path, {
            method: data === undefined ? "GET" : "POST",
            headers: { "Content-Type": "application/json", "X-Lang": lang() },
            body: data === undefined ? undefined : JSON.stringify(data),
            credentials: "same-origin",
        });
        const json = (await response.json().catch(() => ({})));
        if (response.status === 401 && hasSession() && path !== "/api/login")
            onSessionExpired(json.error || "401");
        if (!response.ok)
            throw new Error(json.error || "Error " + response.status);
        return json;
    }
    finally {
        loadingEnd();
    }
}
/** Message of a caught error. */
export const errorMessage = (e) => (e instanceof Error ? e.message : String(e));
