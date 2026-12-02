import { locale, t, type MessageKey } from "./i18n.js";
import { state } from "./state.js";
import type { Course, LessonCategory, TransactionCategory } from "./types.js";

// ---------------- DOM ----------------
/** Element by id. It may not exist if the view changed: use exists() first when needed. */
export const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
/** Form field (input, select or textarea) by id. */
export const field = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;
export const exists = (id: string): boolean => document.getElementById(id) !== null;

// ---------------- Text and formatting ----------------
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Escapes text before inserting it into HTML. */
export const esc = (value: unknown): string => String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

export const dateTime = (s: string | null | undefined): string => String(s || "").slice(0, 16);
export const time = (s: string | null | undefined): string => String(s || "").slice(11, 16);
export const initials = (name: string): string =>
  String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

/** $5.000 in Spanish, $5,000 in English (Colombian pesos, no sign). */
export const money = (n: number): string => "$" + Math.abs(Math.round(Number(n) || 0)).toLocaleString(locale());
/** +$5.000 / −$1.000 */
export const signedMoney = (n: number): string => (n > 0 ? "+" : n < 0 ? "−" : "") + money(n);
/** Reads a value typed as "5.000", "5,000" or "5000". */
export const parseAmount = (v: string | null | undefined): number => parseInt(String(v || "").replace(/[^\d]/g, ""), 10) || 0;

export const courseLabel = (c: Course | null | undefined): string =>
  c && c.grade ? t("common.course", { grade: c.grade, section: c.section ?? "" }) : t("common.noCourse");
export const maskedCard = (uid: string | null): string => (uid ? "•••• •••• •••• " + uid.slice(-4) : t("common.noCard"));
export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const todayISO = (): string => new Date().toISOString().slice(0, 10);

const localISO = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "Today", "Yesterday" or a short date. */
export function dayLabel(s: string): string {
  const d = String(s).slice(0, 10);
  if (d === localISO(new Date())) return t("common.today");
  if (d === localISO(new Date(Date.now() - 864e5))) return t("common.yesterday");
  return shortDate(d);
}

export function shortDate(s: string | null): string {
  if (!s) return t("common.noDate");
  const [y, m, d] = String(s).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}

export function greeting(): string {
  const h = new Date().getHours();
  return t(h < 12 ? "common.goodMorning" : h < 19 ? "common.goodAfternoon" : "common.goodEvening");
}
export const longDate = (): string => new Date().toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });

// ---------------- Catalog labels ----------------
export const categoryLabel = (c: TransactionCategory): string => t(`cat.${c}` as MessageKey);
export const lessonCategoryLabel = (c: LessonCategory): string => t(`lessonCat.${c}` as MessageKey);
export const LESSON_CATEGORIES: LessonCategory[] = ["saving", "budget", "consumption", "security", "tip", "challenge"];
export const CORRECTABLE: TransactionCategory[] = ["credit", "bonus", "debit", "challenge"];

/** Title of a transaction: the server stores the raw concept (goal name, lesson title…), the label depends on its type. */
export function transactionTitle(category: TransactionCategory, concept: string): string {
  switch (category) {
    case "deposit": return t("tx.depositTo", { name: concept });
    case "withdrawal": return t("tx.withdrawFrom", { name: concept });
    case "reversal": return t("tx.correction", { name: concept });
    case "challenge": return t("tx.challengeDone", { name: concept });
    default: return concept;
  }
}

/** Author shown for a transaction (lesson rewards have no human author). */
export const authorLabel = (category: TransactionCategory, author: string): string =>
  category === "challenge" ? t("student.tabLearn") : author;

// ---------------- Form fragments ----------------
/** <option> lists for grade and section selects. */
export function courseOptions(grade: string | number | null = "", section: string | null = "", allOption = true): { grade: string; section: string } {
  const { grades, sections } = state.config;
  return {
    grade: `<option value="">${t(allOption ? "common.allGrades" : "common.gradePlaceholder")}</option>` +
      grades.map((g) => `<option value="${g}" ${String(grade ?? "") === String(g) ? "selected" : ""}>${t("common.gradeN", { grade: g })}</option>`).join(""),
    section: `<option value="">${t(allOption ? "common.allSections" : "common.sectionPlaceholder")}</option>` +
      sections.map((s) => `<option value="${s}" ${section === s ? "selected" : ""}>${t("common.sectionN", { section: s })}</option>`).join(""),
  };
}

/** Money input that formats itself while typing (5.000 / 5,000). */
export function moneyInput(id: string, placeholder = "", value: number | "" = "", style = ""): string {
  return `<input id="${id}" class="field" inputmode="numeric" placeholder="${esc(placeholder || t("common.amount"))}" ${style ? `style="${style}"` : ""}
    value="${value ? money(value).slice(1) : ""}" oninput="formatAmountInput(this)">`;
}

export function formatAmountInput(input: HTMLInputElement): void {
  const value = parseAmount(input.value);
  input.value = value ? value.toLocaleString(locale()) : "";
}

/** Line under the app name: the school's name if configured, otherwise the tagline. */
export const brandSubtitle = (): string => state.config.institution || t("app.tagline");

/** Fills every .institution element (splash, header) with brandSubtitle(). */
export function paintInstitution(): void {
  document.querySelectorAll<HTMLElement>(".institution").forEach((el) => (el.textContent = brandSubtitle()));
}
