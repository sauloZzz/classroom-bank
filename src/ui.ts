import { t } from "./i18n.js";
import { CATEGORY_ICON, icon, type IconName } from "./icons.js";
import type { DetailedTransaction, Transaction } from "./types.js";
import { $, authorLabel, categoryLabel, CORRECTABLE, dayLabel, esc, money, signedMoney, time, transactionTitle } from "./utils.js";

// ---------------- Transition veil ----------------
export function showVeil(text: string, sub = ""): void {
  $("veilText").innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ""}`;
  $("veil").classList.add("visible");
}
export const hideVeil = (): void => $("veil").classList.remove("visible");

// ---------------- Toasts ----------------
export type ToastKind = "ok" | "error" | "info";
let toastTimer: number | undefined;
export function toast(text: string, kind: ToastKind = "ok"): void {
  const el = $("toast");
  el.textContent = text;
  el.className = kind;
  requestAnimationFrame(() => el.classList.add("visible"));
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove("visible"), 3600);
}

/** Amount that floats up from the clicked button. */
export function celebrate(amount: number, button?: Element | null): void {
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
const previousValues: Record<string, number> = {};
/** Animates numbers marked with data-count and the goal progress bars. */
export function animateCounters(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
    const key = el.dataset.count ?? "";
    const end = Number(el.dataset.value) || 0;
    const isMoney = el.dataset.money === "1";
    const format = (v: number): string => (isMoney ? money(v) : String(Math.round(v)));
    const start = key in previousValues ? previousValues[key] : 0;
    previousValues[key] = end;
    if (start === end) {
      el.textContent = format(end);
      return;
    }
    const t0 = performance.now();
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / 850);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = format(start + (end - start) * eased);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  root.querySelectorAll<HTMLElement>(".goal-bar i[data-width]").forEach((el) =>
    requestAnimationFrame(() => (el.style.width = el.dataset.width + "%")));
}

/** Animated number. The key identifies the counter so it animates from its previous value. */
export const counter = (key: string, value: number, isMoney = true): string =>
  `<span data-count="${esc(key)}" data-value="${Number(value) || 0}" data-money="${isMoney ? 1 : 0}">${isMoney ? money(value) : Number(value) || 0}</span>`;

/** Updates every counter with that key and animates it. */
export function updateCounter(key: string, value: number): void {
  document.querySelectorAll<HTMLElement>(`[data-count="${key}"]`).forEach((el) => (el.dataset.value = String(value)));
  animateCounters();
}

// ---------------- Views ----------------
let currentView = "";
/** Renders a view. Fades in only when the screen changes (not on refreshes). */
export function render(key: string, html: string): void {
  const app = $("app");
  const isNew = key !== currentView;
  currentView = key;
  const y = scrollY;
  if (isNew) {
    app.classList.remove("fade-in");
    void app.offsetWidth;
  }
  app.innerHTML = html;
  if (isNew) app.classList.add("fade-in");
  else scrollTo(0, y);
  animateCounters(app);
}

export const hero = (small: string, title: string, tabs = ""): string =>
  `<section class="hero"><div class="hero-in"><small>${esc(small)}</small><h1>${esc(title)}</h1>${tabs}</div></section>`;

/** Tab bar. `owner` is the global name of the view object (student, teacher, admin). */
export function tabBar(owner: string, active: string, tabs: [id: string, label: string, icon: IconName][]): string {
  return `<div class="tabs">${tabs.map(([id, label, ic]) =>
    `<button class="${active === id ? "active" : ""}" onclick="${owner}.go('${id}')">${icon(ic)}${label}</button>`).join("")}</div>`;
}

// ---------------- Modal ----------------
const onModalClose: (() => void)[] = [];
export const whenModalCloses = (f: () => void): void => void onModalClose.push(f);
let modalTimer: number | undefined;

export function openModal(html: string, wide = false): void {
  clearTimeout(modalTimer);
  const content = $("modalContent");
  content.className = "box modal" + (wide ? " wide" : "");
  delete content.dataset.account;
  content.innerHTML = html;
  $("modal").classList.remove("hidden");
  requestAnimationFrame(() => $("modal").classList.add("visible"));
  animateCounters(content);
  const first = content.querySelector<HTMLElement>("input:not([type=hidden]), textarea");
  if (first) setTimeout(() => first.focus(), 80);
}

export function closeModal(): void {
  onModalClose.forEach((f) => f());
  $("modal").classList.remove("visible");
  clearTimeout(modalTimer);
  modalTimer = window.setTimeout(() => {
    $("modal").classList.add("hidden");
    $("modalContent").innerHTML = "";
  }, 220);
}
export const modalOpen = (): boolean => $("modal").classList.contains("visible");

// ---------------- Lists and bars ----------------
interface ListOptions { withStudent?: boolean; withAuthor?: boolean; correctable?: boolean }

/** Statement of transactions grouped by day. */
export function transactionList(items: (Transaction | DetailedTransaction)[], { withStudent = false, withAuthor = true, correctable = false }: ListOptions = {}): string {
  if (!items.length) return `<p class="empty">${t("common.noTransactions")}</p>`;
  let html = "";
  let previousDay: string | null = null;
  for (const tx of items) {
    const day = dayLabel(tx.created_at);
    if (day !== previousDay) {
      if (previousDay !== null) html += "</ul>";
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

export function goalBar(balance: number, target: number): string {
  const pct = Math.min(100, Math.round((balance / Math.max(1, target)) * 100));
  return `<div class="goal-bar ${pct >= 100 ? "reached" : ""}"><i data-width="${pct}"></i></div>`;
}
