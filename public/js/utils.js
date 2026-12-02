import { locale, t } from "./i18n.js";
import { state } from "./state.js";
// ---------------- DOM ----------------
/** Element by id. It may not exist if the view changed: use exists() first when needed. */
export const $ = (id) => document.getElementById(id);
/** Form field (input, select or textarea) by id. */
export const field = (id) => document.getElementById(id);
export const exists = (id) => document.getElementById(id) !== null;
// ---------------- Text and formatting ----------------
const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Escapes text before inserting it into HTML. */
export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);
export const dateTime = (s) => String(s || "").slice(0, 16);
export const time = (s) => String(s || "").slice(11, 16);
export const initials = (name) => String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
/** $5.000 in Spanish, $5,000 in English (Colombian pesos, no sign). */
export const money = (n) => "$" + Math.abs(Math.round(Number(n) || 0)).toLocaleString(locale());
/** +$5.000 / −$1.000 */
export const signedMoney = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + money(n);
/** Reads a value typed as "5.000", "5,000" or "5000". */
export const parseAmount = (v) => parseInt(String(v || "").replace(/[^\d]/g, ""), 10) || 0;
export const courseLabel = (c) => c && c.grade ? t("common.course", { grade: c.grade, section: c.section ?? "" }) : t("common.noCourse");
export const maskedCard = (uid) => (uid ? "•••• •••• •••• " + uid.slice(-4) : t("common.noCard"));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const todayISO = () => new Date().toISOString().slice(0, 10);
const localISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** "Today", "Yesterday" or a short date. */
export function dayLabel(s) {
    const d = String(s).slice(0, 10);
    if (d === localISO(new Date()))
        return t("common.today");
    if (d === localISO(new Date(Date.now() - 864e5)))
        return t("common.yesterday");
    return shortDate(d);
}
export function shortDate(s) {
    if (!s)
        return t("common.noDate");
    const [y, m, d] = String(s).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}
export function greeting() {
    const h = new Date().getHours();
    return t(h < 12 ? "common.goodMorning" : h < 19 ? "common.goodAfternoon" : "common.goodEvening");
}
export const longDate = () => new Date().toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
// ---------------- Catalog labels ----------------
export const categoryLabel = (c) => t(`cat.${c}`);
export const lessonCategoryLabel = (c) => t(`lessonCat.${c}`);
export const LESSON_CATEGORIES = ["saving", "budget", "consumption", "security", "tip", "challenge"];
export const CORRECTABLE = ["credit", "bonus", "debit", "challenge"];
/** Title of a transaction: the server stores the raw concept (goal name, lesson title…), the label depends on its type. */
export function transactionTitle(category, concept) {
    switch (category) {
        case "deposit": return t("tx.depositTo", { name: concept });
        case "withdrawal": return t("tx.withdrawFrom", { name: concept });
        case "reversal": return t("tx.correction", { name: concept });
        case "challenge": return t("tx.challengeDone", { name: concept });
        default: return concept;
    }
}
/** Author shown for a transaction (lesson rewards have no human author). */
export const authorLabel = (category, author) => category === "challenge" ? t("student.tabLearn") : author;
// ---------------- Form fragments ----------------
/** <option> lists for grade and section selects. */
export function courseOptions(grade = "", section = "", allOption = true) {
    const { grades, sections } = state.config;
    return {
        grade: `<option value="">${t(allOption ? "common.allGrades" : "common.gradePlaceholder")}</option>` +
            grades.map((g) => `<option value="${g}" ${String(grade ?? "") === String(g) ? "selected" : ""}>${t("common.gradeN", { grade: g })}</option>`).join(""),
        section: `<option value="">${t(allOption ? "common.allSections" : "common.sectionPlaceholder")}</option>` +
            sections.map((s) => `<option value="${s}" ${section === s ? "selected" : ""}>${t("common.sectionN", { section: s })}</option>`).join(""),
    };
}
/** Money input that formats itself while typing (5.000 / 5,000). */
export function moneyInput(id, placeholder = "", value = "", style = "") {
    return `<input id="${id}" class="field" inputmode="numeric" placeholder="${esc(placeholder || t("common.amount"))}" ${style ? `style="${style}"` : ""}
    value="${value ? money(value).slice(1) : ""}" oninput="formatAmountInput(this)">`;
}
export function formatAmountInput(input) {
    const value = parseAmount(input.value);
    input.value = value ? value.toLocaleString(locale()) : "";
}
/** Line under the app name: the school's name if configured, otherwise the tagline. */
export const brandSubtitle = () => state.config.institution || t("app.tagline");
/** Fills every .institution element (splash, header) with brandSubtitle(). */
export function paintInstitution() {
    document.querySelectorAll(".institution").forEach((el) => (el.textContent = brandSubtitle()));
}
