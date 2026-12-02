import { t, type MessageKey } from "./i18n.js";
import { state } from "./state.js";
import type { ReaderState, ServerEvent } from "./types.js";
import { modalOpen, toast } from "./ui.js";
import { admin } from "./views/admin.js";
import { login } from "./views/login.js";
import { student } from "./views/student.js";
import { teacher } from "./views/teacher.js";

/** Paints the reader status on every visible indicator. */
export function paintReader(reader: ReaderState = state.reader): void {
  state.reader = reader;
  const text = reader.connected ? t("reader.connected") : t(`reader.${reader.error ?? "disconnected"}` as MessageKey);
  document.querySelectorAll(".reader-dot").forEach((el) => (el.className = "dot reader-dot " + (reader.connected ? "ok" : "bad")));
  document.querySelectorAll(".reader-text").forEach((el) => (el.textContent = text));
}

/** Listens to the server's live events (reader, card taps and data changes). */
export function connectEvents(): void {
  const source = new EventSource("/api/events");
  source.onmessage = (e: MessageEvent<string>) => handleEvent(JSON.parse(e.data) as ServerEvent);
  source.onerror = () => paintReader({ connected: false, error: "no_connection" });
}

let changeTimer: number | undefined;

function handleEvent(ev: ServerEvent): void {
  const user = state.user;
  switch (ev.type) {
    case "reader":
      return paintReader(ev);
    case "notice":
      return toast(t("reader.readFailed"), "info");
    case "card":
      if (!user) return login.onCard(ev);
      if (user.role === "teacher") return void teacher.onCard(ev);
      if (user.role === "admin") return void admin.onCard(ev);
      return; // students don't use the reader while signed in
    case "change":
      if (!user) return;
      clearTimeout(changeTimer);
      changeTimer = window.setTimeout(() => {
        if (state.busy || modalOpen() || !state.user) return;
        if (user.role === "student" && (!ev.studentId || ev.studentId === user.id) && student.tab !== "savings") void student.render();
        if (user.role === "teacher" && teacher.tab !== "add") void teacher.render();
        if (user.role === "admin" && !admin.assigningTo && (admin.tab === "summary" || admin.tab === "users")) void admin.render();
      }, 400);
  }
}
