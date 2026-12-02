import { api, defineHasSession, errorMessage, whenSessionExpires } from "./api.js";
import { langSwitch, t, type MessageKey } from "./i18n.js";
import { icon } from "./icons.js";
import { me, state } from "./state.js";
import type { Concept } from "./types.js";
import { closeModal, hideVeil, modalOpen, openModal, showVeil, toast } from "./ui.js";
import { $, courseLabel, esc, field, initials, wait } from "./utils.js";
import { admin } from "./views/admin.js";
import { login } from "./views/login.js";
import { student } from "./views/student.js";
import { teacher } from "./views/teacher.js";

defineHasSession(() => state.user !== null);
whenSessionExpires((message) => {
  state.user = null;
  void show();
  toast(message === "401" ? t("session.expired") : message, "error");
});

export const roleLabel = (role: string): string => t(`role.${role}` as MessageKey);

/** Shows the view for the signed-in user (or the login page). */
export async function show(): Promise<void> {
  $("header").classList.toggle("hidden", !state.user);
  if (modalOpen()) closeModal();
  stopIdleTimer();
  const user = state.user;
  if (!user) return login.render();
  $("accountName").textContent = user.full_name;
  $("accountRole").textContent = roleLabel(user.role) + (user.role === "student" && user.grade ? " · " + courseLabel(user) : "");
  $("accountAvatar").textContent = initials(user.full_name);
  $("headerLang").innerHTML = langSwitch();
  if (user.role !== "student") {
    try {
      state.concepts = await api<Concept[]>("/api/concepts");
    } catch {
      state.concepts = [];
    }
  }
  if (user.role === "student") {
    startIdleTimer();
    return student.render();
  }
  if (user.role === "teacher") return teacher.render();
  return admin.render();
}

/** Re-renders the current screen (used after switching language). */
export async function refresh(): Promise<void> {
  if (modalOpen()) closeModal();
  const user = state.user;
  if (!user) return login.render();
  $("accountRole").textContent = roleLabel(user.role) + (user.role === "student" && user.grade ? " · " + courseLabel(user) : "");
  $("headerLang").innerHTML = langSwitch();
  if (user.role === "student") return student.render();
  if (user.role === "teacher") return teacher.render();
  return admin.render();
}

export async function signOut(silent = false): Promise<void> {
  showVeil(t("session.signingOut"));
  try {
    await Promise.all([api("/api/logout", {}), wait(700)]);
  } catch {
    /* sign out on screen even if the request fails */
  }
  state.user = null;
  await show();
  hideVeil();
  if (!silent) toast(t("session.signedOut"), "info");
}

export function openPasswordDialog(): void {
  const user = me();
  openModal(`
    <div class="row"><div class="avatar lg">${esc(initials(user.full_name))}</div>
      <div><h2>${t("password.title")}</h2><p class="sub">${esc(user.full_name)} · ${t("common.username")} <b>${esc(user.username)}</b></p></div></div>
    <form onsubmit="changePassword(event)">
      <label>${t("password.current")}</label><input id="pwCurrent" class="field" type="password" required>
      <label>${t("password.new")}</label><input id="pwNew" class="field" type="password" minlength="4" required>
      <label>${t("password.repeat")}</label><input id="pwNew2" class="field" type="password" minlength="4" required>
      <div class="row" style="margin-top:22px"><button class="btn">${icon("lock")} ${t("password.title")}</button>
      <button type="button" class="btn grey" onclick="closeModal()">${t("common.close")}</button></div>
    </form>`);
}

export async function changePassword(e: Event): Promise<void> {
  e.preventDefault();
  if (field("pwNew").value !== field("pwNew2").value) return toast(t("password.mismatch"), "error");
  try {
    await api("/api/me/password", { current: field("pwCurrent").value, new: field("pwNew").value });
    closeModal();
    toast(t("password.updated"));
  } catch (err) {
    toast(errorMessage(err), "error");
  }
}

// ---- Automatic sign-out for students (shared classroom PC) ----
export const IDLE_SECONDS = 120;
const ACTIVITY_EVENTS = ["click", "keydown", "mousemove", "touchstart", "scroll"] as const;
let idleTimer: number | undefined;

function resetIdleTimer(): void {
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    void signOut(true).then(() => toast(t("session.idle"), "info"));
  }, IDLE_SECONDS * 1000);
}
function startIdleTimer(): void {
  ACTIVITY_EVENTS.forEach((ev) => document.addEventListener(ev, resetIdleTimer));
  resetIdleTimer();
}
function stopIdleTimer(): void {
  clearTimeout(idleTimer);
  ACTIVITY_EVENTS.forEach((ev) => document.removeEventListener(ev, resetIdleTimer));
}
