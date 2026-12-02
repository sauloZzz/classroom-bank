// Internationalization: Spanish (default) and English.
// `en` is typed as Record<MessageKey, string>, so a missing translation is a compile error.
import { en } from "./locales/en.js";
import { es } from "./locales/es.js";
const DICTIONARIES = { es, en };
const STORAGE_KEY = "classroom-bank-lang";
function savedLang() {
    try {
        const value = localStorage.getItem(STORAGE_KEY);
        return value === "en" ? "en" : "es";
    }
    catch {
        return "es";
    }
}
let current = savedLang();
const listeners = [];
export const lang = () => current;
/** Locale for numbers and dates. */
export const locale = () => (current === "es" ? "es-CO" : "en-US");
/** Translates a key, replacing {placeholders} with the given values. */
export function t(key, params = {}) {
    const text = DICTIONARIES[current][key] ?? key;
    return text.replace(/\{(\w+)\}/g, (_, name) => (name in params ? String(params[name]) : `{${name}}`));
}
/** Translates the static texts of index.html marked with data-i18n / data-i18n-title. */
export function translateStatic(root = document) {
    document.documentElement.lang = current;
    document.title = t("app.title");
    root.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
    root.querySelectorAll("[data-i18n-title]").forEach((el) => (el.title = t(el.dataset.i18nTitle)));
}
export function setLang(value) {
    if (value === current)
        return;
    current = value;
    try {
        localStorage.setItem(STORAGE_KEY, value);
    }
    catch {
        /* storage may be unavailable */
    }
    translateStatic();
    listeners.forEach((f) => f());
}
export const onLangChange = (f) => void listeners.push(f);
/** ES | EN switch. */
export function langSwitch(extraClass = "") {
    const button = (l) => `<button class="${current === l ? "active" : ""}" onclick="setLanguage('${l}')" aria-pressed="${current === l}">${l.toUpperCase()}</button>`;
    return `<div class="lang-switch ${extraClass}" role="group" aria-label="${t("common.language")}">${button("es")}${button("en")}</div>`;
}
