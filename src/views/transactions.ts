// Recording credits, bonuses and debits (used by teachers and administrators).
import { api, errorMessage } from "../api.js";
import { t } from "../i18n.js";
import { icon, type IconName } from "../icons.js";
import { me, state } from "../state.js";
import type { ConceptCategory, TransactionResponse, User } from "../types.js";
import { celebrate, closeModal, openModal, toast, updateCounter } from "../ui.js";
import { $, categoryLabel, esc, exists, field, money, moneyInput, parseAmount } from "../utils.js";
import { admin } from "./admin.js";
import { teacher } from "./teacher.js";

/** Concept buttons grouped by category + a form for a custom concept. */
export function transactionPanel(student: User): string {
  const group = (category: ConceptCategory, title: string, ic: IconName): string => {
    const items = state.concepts.filter((c) => c.category === category);
    if (!items.length) return "";
    return `<div class="cat-block"><h4>${icon(ic, 'style="width:16px;height:16px"')} ${title}</h4><div class="concept-grid">
      ${items.map((c) => `<button class="concept ${category}" title="${esc(c.description)}" onclick="applyConcept(${student.id}, ${c.id}, this)">
        <span>${esc(c.name)}</span><span class="value">${category === "debit" ? "−" : "+"}${money(c.amount)}</span></button>`).join("")}</div></div>`;
  };
  return `${group("credit", t("tx.credits"), "up")}${group("bonus", t("tx.bonuses"), "gift")}${group("debit", t("tx.debits"), "down")}
    <div class="cat-block"><h4>${icon("tag", 'style="width:16px;height:16px"')} ${t("tx.other")}</h4>
      <div class="row"><input id="customConcept" class="field" placeholder="${t("tx.concept")}">${moneyInput("customAmount", t("common.amount"), "", "max-width:150px")}</div>
      <input id="customNote" class="field" style="margin-top:10px" placeholder="${t("tx.notePlaceholder")}">
      <div class="row" style="margin-top:10px">
        <button class="btn green" onclick="applyCustom(${student.id}, 1, this)">${icon("up")} ${t("tx.add")}</button>
        <button class="btn red" onclick="applyCustom(${student.id}, -1, this)">${icon("down")} ${t("tx.deduct")}</button></div></div>`;
}

interface TransactionRequest {
  studentId: number;
  conceptId?: number;
  concept?: string;
  amount?: number;
  sign?: 1 | -1;
  note?: string;
}

async function send(request: TransactionRequest, button?: Element | null): Promise<boolean> {
  if (state.busy) return false;
  state.busy = true;
  try {
    const r = await api<TransactionResponse>("/api/transactions", request);
    celebrate(r.amount, button);
    toast(t("tx.recorded", { type: categoryLabel(r.category), amount: money(r.amount) }), r.amount > 0 ? "ok" : "info");
    updateCounter("avail-" + request.studentId, r.available);
    state.busy = false;
    if (me().role === "teacher") await teacher.reload();
    else await admin.reloadAccount(request.studentId);
    return true;
  } catch (e) {
    toast(errorMessage(e), "error");
    state.busy = false;
    return false;
  }
}

/** Click on a concept: credits are recorded at once; bonuses and debits ask for a note. */
export function applyConcept(studentId: number, conceptId: number, button: HTMLElement): void {
  const c = state.concepts.find((x) => x.id === conceptId);
  if (!c) return;
  if (c.category === "credit") {
    void send({ studentId, conceptId: c.id }, button);
    return;
  }
  const isBonus = c.category === "bonus";
  openModal(`
    <div class="row"><div class="ic ${isBonus ? "bonus" : "minus"}" style="width:52px;height:52px">${icon(isBonus ? "gift" : "down")}</div>
      <div><div class="eyebrow">${t(isBonus ? "tx.grantBonus" : "tx.authorizedDebit")}</div><h2>${esc(c.name)}</h2></div></div>
    <p class="sub">${esc(c.description)}</p>
    <div class="sim-result" style="background:${isBonus ? "linear-gradient(135deg,#c48a12,#9a6200)" : "var(--accent)"}"><small>${t(isBonus ? "tx.bonusValue" : "tx.debitValue")}</small><b>${isBonus ? "+" : "−"}${money(c.amount)}</b></div>
    <label>${t("tx.noteLabel")}</label>
    <textarea id="txNote" class="field" style="min-height:90px" placeholder="${t(isBonus ? "tx.bonusExample" : "tx.debitExample")}"></textarea>
    <div class="row" style="margin-top:20px"><button class="btn ${isBonus ? "" : "red"}" id="btnApply">${t(isBonus ? "tx.grantBonus" : "tx.recordDebit")}</button>
      <button class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>`);
  const confirmButton = $("btnApply") as HTMLButtonElement;
  confirmButton.onclick = async () => {
    const note = field("txNote").value.trim();
    if (note.length < 5) return toast(t("tx.noteRequired"), "error");
    confirmButton.disabled = true;
    const ok = await send({ studentId, conceptId: c.id, note }, confirmButton);
    // In the admin's account dialog, the window was already replaced with the refreshed account.
    if (ok) {
      if (!(me().role === "admin" && admin.openAccount)) closeModal();
    } else if (exists("btnApply")) confirmButton.disabled = false;
  };
}

export async function applyCustom(studentId: number, sign: 1 | -1, button: HTMLElement): Promise<void> {
  const concept = field("customConcept").value.trim();
  const amount = parseAmount(field("customAmount").value);
  const note = field("customNote").value.trim();
  if (!concept) return toast(t("tx.enterConcept"), "error");
  if (!amount) return toast(t("common.enterAmount"), "error");
  if (sign < 0 && note.length < 5) return toast(t("tx.debitNeedsNote"), "error");
  if ((await send({ studentId, concept, amount, sign, note }, button)) && exists("customConcept")) {
    field("customConcept").value = "";
    field("customAmount").value = "";
    field("customNote").value = "";
  }
}
