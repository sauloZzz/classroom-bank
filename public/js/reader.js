import { t } from "./i18n.js";
import { state } from "./state.js";
import { modalOpen, toast } from "./ui.js";
import { admin } from "./views/admin.js";
import { login } from "./views/login.js";
import { student } from "./views/student.js";
import { teacher } from "./views/teacher.js";
/** Paints the reader status on every visible indicator. */
export function paintReader(reader = state.reader) {
    state.reader = reader;
    const text = reader.connected ? t("reader.connected") : t(`reader.${reader.error ?? "disconnected"}`);
    document.querySelectorAll(".reader-dot").forEach((el) => (el.className = "dot reader-dot " + (reader.connected ? "ok" : "bad")));
    document.querySelectorAll(".reader-text").forEach((el) => (el.textContent = text));
}
/** Listens to the server's live events (reader, card taps and data changes). */
export function connectEvents() {
    const source = new EventSource("/api/events");
    source.onmessage = (e) => handleEvent(JSON.parse(e.data));
    source.onerror = () => paintReader({ connected: false, error: "no_connection" });
}
let changeTimer;
function handleEvent(ev) {
    const user = state.user;
    switch (ev.type) {
        case "reader":
            return paintReader(ev);
        case "notice":
            return toast(t("reader.readFailed"), "info");
        case "card":
            if (!user)
                return login.onCard(ev);
            if (user.role === "teacher")
                return void teacher.onCard(ev);
            if (user.role === "admin")
                return void admin.onCard(ev);
            return; // students don't use the reader while signed in
        case "change":
            if (!user)
                return;
            clearTimeout(changeTimer);
            changeTimer = window.setTimeout(() => {
                if (state.busy || modalOpen() || !state.user)
                    return;
                if (user.role === "student" && (!ev.studentId || ev.studentId === user.id) && student.tab !== "savings")
                    void student.render();
                if (user.role === "teacher" && teacher.tab !== "add")
                    void teacher.render();
                if (user.role === "admin" && !admin.assigningTo && (admin.tab === "summary" || admin.tab === "users"))
                    void admin.render();
            }, 400);
    }
}
