import { t } from "./i18n.js";
import { CATEGORY_ICON, icon } from "./icons.js";
import { $, authorLabel, categoryLabel, CORRECTABLE, dayLabel, esc, money, signedMoney, time, transactionTitle } from "./utils.js";
// ---------------- Transition veil ----------------
export function showVeil(text, sub = "") {
    $("veilText").innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ""}`;
    $("veil").classList.add("visible");
}
export const hideVeil = () => $("veil").classList.remove("visible");
let toastTimer;
export function toast(text, kind = "ok") {
    const el = $("toast");
    el.textContent = text;
    el.className = kind;
    requestAnimationFrame(() => el.classList.add("visible"));
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove("visible"), 3600);
}
/** Amount that floats up from the clicked button. */
export function celebrate(amount, button) {
    const r = button ? button.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0 };
    const el = document.createElement("div");
    el.className = "celebrate";
    el.textContent = signedMoney(amount);
    el.style.color = amount > 0 ? "var(--green)" : "var(--accent)";
    el.style.left = r.left + r.width / 2 + "px";
    el.style.top = r.top - 10 + "px";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1300);
}
// ---------------- Animated counters ----------------
const previousValues = {};
/** Animates numbers marked with data-count and the goal progress bars. */
export function animateCounters(root = document) {
    root.querySelectorAll("[data-count]").forEach((el) => {
        const key = el.dataset.count ?? "";
        const end = Number(el.dataset.value) || 0;
        const isMoney = el.dataset.money === "1";
        const format = (v) => (isMoney ? money(v) : String(Math.round(v)));
        const start = key in previousValues ? previousValues[key] : 0;
        previousValues[key] = end;
        if (start === end) {
            el.textContent = format(end);
            return;
        }
        const t0 = performance.now();
        const step = (now) => {
            const k = Math.min(1, (now - t0) / 850);
            const eased = 1 - Math.pow(1 - k, 3);
            el.textContent = format(start + (end - start) * eased);
            if (k < 1)
                requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    });
    root.querySelectorAll(".goal-bar i[data-width]").forEach((el) => requestAnimationFrame(() => (el.style.width = el.dataset.width + "%")));
}
/** Animated number. The key identifies the counter so it animates from its previous value. */
export const counter = (key, value, isMoney = true) => `<span data-count="${esc(key)}" data-value="${Number(value) || 0}" data-money="${isMoney ? 1 : 0}">${isMoney ? money(value) : Number(value) || 0}</span>`;
/** Updates every counter with that key and animates it. */
export function updateCounter(key, value) {
    document.querySelectorAll(`[data-count="${key}"]`).forEach((el) => (el.dataset.value = String(value)));
    animateCounters();
}
// ---------------- Views ----------------
let currentView = "";
/** Renders a view. Fades in only when the screen changes (not on refreshes). */
export function render(key, html) {
    const app = $("app");
    const isNew = key !== currentView;
    currentView = key;
    const y = scrollY;
    if (isNew) {
        app.classList.remove("fade-in");
        void app.offsetWidth;
    }
    app.innerHTML = html;
    if (isNew)
        app.classList.add("fade-in");
    else
        scrollTo(0, y);
    animateCounters(app);
}
export const hero = (small, title, tabs = "") => `<section class="hero"><div class="hero-in"><small>${esc(small)}</small><h1>${esc(title)}</h1>${tabs}</div></section>`;
/** Tab bar. `owner` is the global name of the view object (student, teacher, admin). */
export function tabBar(owner, active, tabs) {
    return `<div class="tabs">${tabs.map(([id, label, ic]) => `<button class="${active === id ? "active" : ""}" onclick="${owner}.go('${id}')">${icon(ic)}${label}</button>`).join("")}</div>`;
}
// ---------------- Modal ----------------
const onModalClose = [];
export const whenModalCloses = (f) => void onModalClose.push(f);
let modalTimer;
export function openModal(html, wide = false) {
    clearTimeout(modalTimer);
    const content = $("modalContent");
    content.className = "box modal" + (wide ? " wide" : "");
    delete content.dataset.account;
    content.innerHTML = html;
    $("modal").classList.remove("hidden");
    requestAnimationFrame(() => $("modal").classList.add("visible"));
    animateCounters(content);
    const first = content.querySelector("input:not([type=hidden]), textarea");
    if (first)
        setTimeout(() => first.focus(), 80);
}
export function closeModal() {
    onModalClose.forEach((f) => f());
    $("modal").classList.remove("visible");
    clearTimeout(modalTimer);
    modalTimer = window.setTimeout(() => {
        $("modal").classList.add("hidden");
        $("modalContent").innerHTML = "";
    }, 220);
}
export const modalOpen = () => $("modal").classList.contains("visible");
/** Statement of transactions grouped by day. */
export function transactionList(items, { withStudent = false, withAuthor = true, correctable = false } = {}) {
    if (!items.length)
        return `<p class="empty">${t("common.noTransactions")}</p>`;
    let html = "";
    let previousDay = null;
    for (const tx of items) {
        const day = dayLabel(tx.created_at);
        if (day !== previousDay) {
            if (previousDay !== null)
                html += "</ul>";
            html += `<div class="day">${esc(day)}</div><ul class="txs">`;
            previousDay = day;
        }
        const cat = tx.category;
        const iconClass = ["bonus", "deposit", "withdrawal", "reversal"].includes(cat) ? cat : tx.amount > 0 ? "plus" : "minus";
        const title = transactionTitle(cat, tx.concept);
        const fullTitle = withStudent && "student" in tx ? `${tx.student} · ${title}` : title;
        const author = authorLabel(cat, tx.author_name);
        html += `<li>
      <div class="ic ${iconClass}">${icon(CATEGORY_ICON[cat])}</div>
      <div class="txt"><b class="${tx.reversed ? "struck" : ""}">${esc(fullTitle)}</b>
        <small><span class="cat ${cat}">${categoryLabel(cat)}</span> ${esc(time(tx.created_at))}${withAuthor && author ? " · " + esc(author) : ""}${tx.reversed ? ` · <b style="display:inline;color:var(--accent)">${t("common.corrected")}</b>` : ""}</small>
        ${tx.note ? `<span class="note">“${esc(tx.note)}”</span>` : ""}</div>
      <div style="text-align:right"><div class="amt money ${tx.amount > 0 ? "plus" : "minus"} ${tx.reversed ? "struck" : ""}">${signedMoney(tx.amount)}</div>
        ${correctable && !tx.reversed && CORRECTABLE.includes(cat) ? `<button class="btn grey sm" style="margin-top:6px" onclick="admin.reverse(${tx.id})">${icon("undo", 'style="width:14px;height:14px"')} ${t("admin.correct")}</button>` : ""}</div></li>`;
    }
    return html + "</ul>";
}
export function goalBar(balance, target) {
    const pct = Math.min(100, Math.round((balance / Math.max(1, target)) * 100));
    return `<div class="goal-bar ${pct >= 100 ? "reached" : ""}"><i data-width="${pct}"></i></div>`;
}
