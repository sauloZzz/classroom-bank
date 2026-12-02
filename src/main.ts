// Entry point: exposes the actions used by inline HTML handlers and starts the app.
import { api } from "./api.js";
import { setLang, translateStatic, type Lang } from "./i18n.js";
import { connectEvents, paintReader } from "./reader.js";
import { changePassword, openPasswordDialog, refresh, show, signOut } from "./session.js";
import { state } from "./state.js";
import type { Config, User } from "./types.js";
import { closeModal, modalOpen } from "./ui.js";
import { $, formatAmountInput, paintInstitution, wait } from "./utils.js";
import { admin } from "./views/admin.js";
import { login } from "./views/login.js";
import { student } from "./views/student.js";
import { teacher } from "./views/teacher.js";
import { applyConcept, applyCustom } from "./views/transactions.js";

/** Switches the interface language and re-renders the current screen. */
function setLanguage(value: Lang): void {
  setLang(value);
  paintInstitution();
  paintReader();
  void refresh();
}

/** Functions and views called from onclick/onsubmit attributes in the generated HTML. */
const globals = {
  login, student, teacher, admin,
  applyConcept, applyCustom,
  openPasswordDialog, changePassword, signOut, closeModal,
  formatAmountInput, setLanguage,
};
Object.assign(window, globals);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && modalOpen()) closeModal();
});

async function start(): Promise<void> {
  const started = performance.now();
  translateStatic();
  connectEvents();
  try {
    state.config = await api<Config>("/api/config");
  } catch {
    /* keep the defaults */
  }
  paintInstitution();
  try {
    state.user = (await api<{ user: User | null }>("/api/session")).user;
  } catch {
    state.user = null;
  }
  await show();
  await wait(Math.max(0, 2300 - (performance.now() - started)));
  $("splash").classList.add("out");
  setTimeout(() => $("splash").remove(), 700);
}

void start();
