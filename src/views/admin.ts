import { api, errorMessage } from "../api.js";
import { lang, t, type MessageKey } from "../i18n.js";
import { icon } from "../icons.js";
import { roleLabel } from "../session.js";
import { me, state } from "../state.js";
import type {
  AdminAccount, AdminSummary, AdminUser, AuditEntry, CardEvent, Concept, ConceptCategory, DetailedTransaction, Lesson, LessonCategory,
  Report, Role, TransactionCategory, User,
} from "../types.js";
import { animateCounters, closeModal, counter, hero, modalOpen, openModal, render, tabBar, toast, transactionList, whenModalCloses } from "../ui.js";
import {
  $, categoryLabel, CORRECTABLE, courseLabel, courseOptions, dateTime, esc, exists, field, greeting, initials, LESSON_CATEGORIES,
  lessonCategoryLabel, longDate, money, moneyInput, parseAmount, signedMoney,
} from "../utils.js";
import { transactionPanel } from "./transactions.js";

export type AdminTab = "summary" | "transactions" | "reports" | "users" | "concepts" | "learning" | "audit";

interface TransactionFilters { q: string; grade: string; section: string; category: TransactionCategory | ""; from: string; to: string; studentId?: string }
interface ReportFilters { groupBy: "course" | "student"; grade: string; section: string; from: string; to: string }
type ImportRow = Record<string, string>;

const ROLES: Role[] = ["student", "teacher", "admin"];

/** Turns a filter object into a query string, skipping empty values. */
const qs = (obj: object): string =>
  Object.entries(obj).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");

/** Human-readable text for an audit entry (stored as action code + JSON details). */
function auditText(a: AuditEntry): string {
  const d = a.details as Record<string, string | number | boolean | null | string[]>;
  const s = (k: string): string => String(d[k] ?? "");
  const courseOf = (code: string): string => (code ? t("common.course", { grade: code.slice(0, -1), section: code.slice(-1) }) : t("common.noCourse"));
  switch (a.action) {
    case "user.create": return t("audit.d.userCreate", { name: s("name"), role: roleLabel(s("role")), username: s("username") });
    case "user.delete": return t("audit.d.userDelete", { name: s("name"), role: roleLabel(s("role")) });
    case "user.import": return t("audit.d.userImport", { created: s("created"), errors: s("errors") });
    case "card.register": return t("audit.d.cardRegister", { name: s("name"), course: courseOf(s("course")), card: s("card") });
    case "card.link": return t("audit.d.cardLink", { name: s("name"), card: s("card") });
    case "transaction.reverse": return t("audit.d.reverse", { id: s("id"), concept: s("concept"), amount: signedMoney(Number(d.amount)), student: s("student"), author: s("author"), reason: s("reason") });
    case "concept.create": return t("audit.d.conceptCreate", { name: s("name"), category: categoryLabel(s("category") as TransactionCategory), amount: money(Number(d.amount)) });
    case "concept.update": return t("audit.d.conceptUpdate", { before: s("before"), beforeAmount: money(Number(d.beforeAmount)), name: s("name"), amount: money(Number(d.amount)) })
      + (d.active === false ? " · " + t("audit.d.inactive") : "");
    case "lesson.create": return t("audit.d.lessonCreate", { title: s("title"), category: lessonCategoryLabel(s("category") as LessonCategory), reward: money(Number(d.reward)) });
    case "lesson.update": return t("audit.d.lessonUpdate", { title: s("title") });
    case "user.update": {
      const parts: string[] = [];
      const course = d.course as string[] | undefined;
      if (course) parts.push(t("audit.d.course", { from: courseOf(course[0]), to: courseOf(course[1]) }));
      if (d.passwordReset) parts.push(t("audit.d.passwordReset"));
      if ("active" in d) parts.push(t(d.active ? "audit.d.activated" : "audit.d.blocked"));
      const role = d.role as string[] | undefined;
      if (role) parts.push(t("audit.d.role", { from: roleLabel(role[0]), to: roleLabel(role[1]) }));
      if ("card" in d) parts.push(d.card ? t("audit.d.cardAssigned", { card: s("card") }) : t("audit.d.cardRemoved"));
      return s("name") + (parts.length ? " · " + parts.join(" · ") : "");
    }
    default: return JSON.stringify(d);
  }
}

export const admin = {
  tab: "summary" as AdminTab,
  users: [] as AdminUser[],
  roleFilter: "all" as Role | "all",
  uf: { text: "", grade: "", section: "" },
  tf: { q: "", grade: "", section: "", category: "", from: "", to: "" } as TransactionFilters,
  rf: { groupBy: "course", grade: "", section: "", from: "", to: "" } as ReportFilters,
  assigningTo: null as { id: number; name: string } | null,
  openAccount: null as number | null,
  conceptList: [] as Concept[],
  lessonList: [] as Lesson[],
  filterTimer: undefined as number | undefined,

  header(): string {
    return hero(`${greeting()} · ${longDate()}`, t("admin.title"), tabBar("admin", this.tab, [
      ["summary", t("admin.tabSummary"), "chart"], ["transactions", t("admin.tabTransactions"), "list"], ["reports", t("admin.tabReports"), "download"],
      ["users", t("admin.tabUsers"), "users"], ["concepts", t("admin.tabConcepts"), "tag"], ["learning", t("admin.tabLearning"), "book"],
      ["audit", t("admin.tabAudit"), "shield"],
    ]));
  },

  go(tab: AdminTab): void {
    this.tab = tab;
    void this.render();
  },

  async reload(): Promise<void> {
    if (!modalOpen()) await this.render();
  },

  async reloadAccount(studentId: number): Promise<void> {
    if (this.openAccount === studentId) await this.viewAccount(studentId);
    else await this.reload();
  },

  async render(): Promise<void> {
    switch (this.tab) {
      case "summary": return this.renderSummary();
      case "transactions": return this.renderTransactions();
      case "reports": return this.renderReports();
      case "users": return this.renderUsers();
      case "concepts": return this.renderConcepts();
      case "learning": return this.renderLearning();
      case "audit": return this.renderAudit();
    }
  },

  // ======================== Summary ========================
  async renderSummary(): Promise<void> {
    let r: AdminSummary;
    try {
      r = await api<AdminSummary>("/api/admin/summary");
    } catch {
      return;
    }
    const month = Object.fromEntries(r.month.map((x) => [x.category, x]));
    const rows: [TransactionCategory, string, string][] = [
      ["credit", t("filter.credits"), "var(--green)"], ["bonus", t("filter.bonuses"), "#c48a12"],
      ["debit", t("filter.debits"), "var(--accent)"], ["deposit", t("filter.deposits"), "var(--primary)"],
    ];
    const max = Math.max(1, ...rows.map(([k]) => Math.abs(month[k]?.total ?? 0)));
    render("adm-summary", this.header() + `
      <div class="content">
        <div class="stats">
          <div class="box stat"><div class="ic">${icon("users")}</div><div><small>${t("admin.activeStudents")}</small><b>${counter("a-st", r.students, false)}</b></div></div>
          <div class="box stat"><div class="ic">${icon("user")}</div><div><small>${t("admin.activeTeachers")}</small><b>${counter("a-tc", r.teachers, false)}</b></div></div>
          <div class="box stat warn"><div class="ic">${icon("card")}</div><div><small>${t("admin.moneyAvailable")}</small><b class="money">${counter("a-av", r.available)}</b></div></div>
          <div class="box stat"><div class="ic">${icon("piggy")}</div><div><small>${t("admin.moneySaved")}</small><b class="money">${counter("a-sv", r.saved)}</b></div></div>
          <div class="box stat"><div class="ic">${icon("calendar")}</div><div><small>${t("admin.recordsToday")}</small><b>${counter("a-td", r.today, false)}</b></div></div>
        </div>
        <div class="grid2">
          <div class="box pad">
            <h3>${t("admin.thisMonth")}</h3><p class="sub">${t("admin.thisMonthSub")}</p>
            <div class="bars">${rows.map(([k, label, color]) => {
              const v = Math.abs(month[k]?.total ?? 0);
              return `<div class="bar-row"><span>${label} <small class="sub">(${month[k]?.n ?? 0})</small></span><div class="track"><i style="width:${(v / max) * 100}%;background:${color}"></i></div><b class="num money">${money(v)}</b></div>`;
            }).join("")}</div>
            <hr class="divider">
            <h3>${t("admin.byCourse")}</h3>
            <div class="table-wrap"><table><thead><tr><th>${t("common.courseField")}</th><th class="num">${t("admin.students")}</th><th class="num">${t("student.availableShort")}</th><th class="num">${t("student.saved")}</th></tr></thead>
              <tbody>${r.courses.map((c) => `<tr><td><b>${esc(courseLabel(c))}</b></td><td class="num">${c.students}</td><td class="num">${money(c.available)}</td><td class="num">${money(c.saved)}</td></tr>`).join("")
                || `<tr><td colspan="4" class="empty">${t("admin.noCourses")}</td></tr>`}</tbody></table></div>
          </div>
          <div class="box pad">
            <div class="box-head"><div><h3>${t("admin.latest")}</h3><p class="sub">${t("admin.latestSub")}</p></div>
              <button class="btn grey sm" onclick="admin.go('transactions')">${t("common.seeAll")}</button></div>
            ${transactionList(r.latest, { withStudent: true })}
          </div>
        </div>
      </div>`);
  },

  // ======================== Shared filters ========================
  /** Changes a filter (tf = transactions, rf = reports) and reloads after a short delay. */
  filter(group: "tf" | "rf", key: string, value: string, now = false): void {
    (this[group] as unknown as Record<string, string>)[key] = value;
    const reload = (): void => void (group === "tf" ? this.loadTransactions() : this.loadReport());
    clearTimeout(this.filterTimer);
    if (now) reload();
    else this.filterTimer = window.setTimeout(reload, 250);
  },

  filtersHTML(group: "tf" | "rf", withText: boolean, withCategory: boolean): string {
    const obj = this[group] as unknown as Record<string, string>;
    const opts = courseOptions(obj.grade, obj.section);
    const on = (k: string): string => `oninput="admin.filter('${group}','${k}',this.value)" onchange="admin.filter('${group}','${k}',this.value,true)"`;
    const types: TransactionCategory[] = ["credit", "bonus", "debit", "reversal", "challenge", "deposit", "withdrawal"];
    return `<div class="filter-bar">
      ${withText ? `<input class="field" placeholder="${t("admin.searchTx")}" value="${esc(obj.q)}" ${on("q")}>` : ""}
      <select class="field" ${on("grade")}>${opts.grade}</select>
      <select class="field" ${on("section")}>${opts.section}</select>
      ${withCategory ? `<select class="field" ${on("category")}><option value="">${t("admin.allTypes")}</option>${types.map((k) => `<option value="${k}" ${obj.category === k ? "selected" : ""}>${categoryLabel(k)}</option>`).join("")}</select>` : ""}
      <input class="field" type="date" title="${t("admin.from")}" value="${obj.from}" ${on("from")}>
      <input class="field" type="date" title="${t("admin.to")}" value="${obj.to}" ${on("to")}>
    </div>`;
  },

  exportCsv(filters: Partial<TransactionFilters>): void {
    location.href = "/api/admin/export.csv?" + qs({
      q: filters.q ?? "", grade: filters.grade ?? "", section: filters.section ?? "", category: filters.category ?? "",
      from: filters.from ?? "", to: filters.to ?? "", studentId: filters.studentId ?? "", lang: lang(),
    });
  },

  // ======================== Transactions ========================
  renderTransactions(): void {
    render("adm-tx", this.header() + `
      <div class="content"><div class="box pad">
        <div class="box-head"><div><h3>${t("admin.allTransactions")}</h3><p class="sub">${t("admin.allTransactionsSub")}</p></div>
          <button class="btn grey sm" onclick="admin.exportCsv(admin.tf)">${icon("download", 'style="width:15px;height:15px"')} ${t("admin.exportExcel")}</button></div>
        ${this.filtersHTML("tf", true, true)}
        <div id="txTable"></div>
      </div></div>`);
    void this.loadTransactions();
  },

  async loadTransactions(): Promise<void> {
    let items: DetailedTransaction[] = [];
    try {
      items = await api<DetailedTransaction[]>("/api/admin/transactions?" + qs(this.tf));
    } catch {
      return;
    }
    if (!exists("txTable")) return;
    $("txTable").innerHTML = `<p class="sub" style="margin-top:14px">${t("admin.txCount", { n: items.length })}${items.length >= 1000 ? " " + t("admin.txLimit") : ""}</p>
      <div class="table-wrap"><table>
      <thead><tr><th>${t("admin.date")}</th><th>${t("common.student")}</th><th>${t("common.courseField")}</th><th>${t("admin.type")}</th><th>${t("admin.conceptNote")}</th><th>${t("admin.recordedBy")}</th><th class="num">${t("common.amount")}</th><th></th></tr></thead>
      <tbody>${items.map((m) => `<tr class="${m.reversed ? "inactive" : ""}">
        <td style="white-space:nowrap">${esc(dateTime(m.created_at))}</td><td><b>${esc(m.student)}</b></td><td>${esc(courseLabel(m))}</td>
        <td><span class="cat ${m.category}">${categoryLabel(m.category)}</span></td>
        <td>${esc(m.concept)}${m.note ? `<span class="note">“${esc(m.note)}”</span>` : ""}${m.reversed ? `<span class="note" style="color:var(--accent)">${t("common.corrected")}</span>` : ""}</td>
        <td>${esc(m.author_name)}</td>
        <td class="num amt ${m.amount > 0 ? "plus" : "minus"}">${signedMoney(m.amount)}</td>
        <td>${!m.reversed && CORRECTABLE.includes(m.category) ? `<button class="btn grey sm" onclick="admin.reverse(${m.id})">${t("admin.correct")}</button>` : ""}</td></tr>`).join("")
        || `<tr><td colspan="8" class="empty">${t("admin.noTxFilters")}</td></tr>`}</tbody></table></div>`;
  },

  reverse(id: number): void {
    const back = this.openAccount;
    openModal(`
      <div class="row"><div class="ic reversal" style="width:52px;height:52px">${icon("undo")}</div>
        <div><div class="eyebrow">${t("admin.reverseEyebrow")}</div><h2>${t("admin.reverseTitle", { id })}</h2></div></div>
      <p class="sub">${t("admin.reverseSub")}</p>
      <label>${t("admin.reverseReason")}</label>
      <textarea id="reverseReason" class="field" style="min-height:90px" placeholder="${t("admin.reverseExample")}"></textarea>
      <div class="row" style="margin-top:20px"><button class="btn red" id="btnReverse">${t("admin.reverseButton")}</button>
        <button class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>`);
    this.openAccount = back;
    ($("btnReverse") as HTMLButtonElement).onclick = async () => {
      const reason = field("reverseReason").value.trim();
      if (reason.length < 5) return toast(t("admin.reverseNeedsReason"), "error");
      try {
        await api(`/api/admin/transactions/${id}/reverse`, { reason });
        closeModal();
        toast(t("admin.reversed"), "info");
        if (back) setTimeout(() => void this.viewAccount(back), 260);
        else await this.render();
      } catch (e) {
        toast(errorMessage(e), "error");
      }
    };
  },

  // ======================== Reports ========================
  period(from: string, to: string): void {
    this.rf.from = from;
    this.rf.to = to;
    this.renderReports();
  },

  groupBy(g: ReportFilters["groupBy"]): void {
    this.rf.groupBy = g;
    this.renderReports();
  },

  renderReports(): void {
    const f = this.rf;
    const iso = (x: Date): string => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    const d = new Date();
    const preset = (label: string, from: string, to: string): string => `<button onclick="admin.period('${from}','${to}')">${label}</button>`;
    render("adm-reports", this.header() + `
      <div class="content"><div class="box pad">
        <div class="box-head"><div><h3>${t("admin.tabReports")}</h3><p class="sub">${t("admin.reportsSub")}</p></div>
          <button class="btn grey sm" onclick="admin.exportCsv(admin.rf)">${icon("download", 'style="width:15px;height:15px"')} ${t("admin.exportDetail")}</button></div>
        <div class="box-head" style="margin-top:14px">
          <div class="filters"><button class="${f.groupBy === "course" ? "active" : ""}" onclick="admin.groupBy('course')">${t("admin.byCourseBtn")}</button>
            <button class="${f.groupBy === "student" ? "active" : ""}" onclick="admin.groupBy('student')">${t("admin.byStudentBtn")}</button></div>
          <div class="filters">${preset(t("common.today"), iso(d), iso(d))}${preset(t("admin.thisMonth"), iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(d))}${preset(t("admin.thisYear"), `${d.getFullYear()}-01-01`, iso(d))}${preset(t("common.all"), "", "")}</div>
        </div>
        ${this.filtersHTML("rf", false, false)}
        <div id="reportTable"></div>
      </div></div>`);
    void this.loadReport();
  },

  async loadReport(): Promise<void> {
    let r: Report;
    try {
      r = await api<Report>("/api/admin/report?" + qs(this.rf));
    } catch {
      return;
    }
    if (!exists("reportTable")) return;
    const tot = r.rows.reduce((a, x) => ({
      credits: a.credits + x.credits, bonuses: a.bonuses + x.bonuses, debits: a.debits + x.debits,
      corrections: a.corrections + x.corrections, net: a.net + x.net, transactions: a.transactions + x.transactions,
    }), { credits: 0, bonuses: 0, debits: 0, corrections: 0, net: 0, transactions: 0 });
    const byStudent = r.groupBy === "student";
    $("reportTable").innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>${t(byStudent ? "common.student" : "common.courseField")}</th>${byStudent ? `<th>${t("common.courseField")}</th>` : `<th class="num">${t("admin.studentsWithRecords")}</th>`}<th class="num">${t("admin.records")}</th>
        <th class="num">${t("filter.credits")}</th><th class="num">${t("filter.bonuses")}</th><th class="num">${t("filter.debits")}</th><th class="num">${t("filter.corrections")}</th><th class="num">${t("admin.net")}</th></tr></thead>
      <tbody>${r.rows.map((x) => `<tr><td><b>${esc(byStudent ? x.label : courseLabel(x))}</b></td>${byStudent ? `<td>${esc(courseLabel(x))}</td>` : `<td class="num">${x.students}</td>`}
        <td class="num">${x.transactions}</td><td class="num amt plus">${money(x.credits)}</td><td class="num" style="color:#9a6200;font-weight:700">${money(x.bonuses)}</td>
        <td class="num amt minus">${money(x.debits)}</td><td class="num">${signedMoney(x.corrections)}</td><td class="num"><b>${signedMoney(x.net)}</b></td></tr>`).join("")
        || `<tr><td colspan="8" class="empty">${t("admin.noReportData")}</td></tr>`}</tbody>
      ${r.rows.length ? `<tfoot><tr><td>${t("admin.total")}</td><td></td><td class="num">${tot.transactions}</td><td class="num">${money(tot.credits)}</td><td class="num">${money(tot.bonuses)}</td>
        <td class="num">${money(tot.debits)}</td><td class="num">${signedMoney(tot.corrections)}</td><td class="num">${signedMoney(tot.net)}</td></tr></tfoot>` : ""}</table></div>`;
  },

  // ======================== Users ========================
  filterRole(role: Role | "all"): void {
    this.roleFilter = role;
    this.paintUsers();
  },

  filterUsers(key: "text" | "grade" | "section", value: string): void {
    this.uf[key] = value;
    this.paintUsers();
  },

  async renderUsers(): Promise<void> {
    try {
      this.users = await api<AdminUser[]>("/api/admin/users");
    } catch {
      return;
    }
    const f = (id: Role | "all", label: string): string => `<button class="${this.roleFilter === id ? "active" : ""}" data-f="${id}" onclick="admin.filterRole('${id}')">${label}</button>`;
    const opts = courseOptions(this.uf.grade, this.uf.section);
    render("adm-users", this.header() + `
      <div class="content">
        ${this.assigningTo ? `<div class="banner"><span>${icon("nfc")} ${t("admin.tapCardOf", { name: `<b>${esc(this.assigningTo.name)}</b>` })}</span>
          <button class="btn sm" onclick="admin.cancelAssign()">${t("common.cancel")}</button></div>` : ""}
        <div class="box pad">
          <div class="box-head">
            <div><h3>${t("admin.tabUsers")}</h3><p class="sub">${t("admin.usersSub")}</p></div>
            <div class="row"><button class="btn grey" onclick="admin.importDialog()">${icon("upload")} ${t("admin.importStudents")}</button>
              <button class="btn" onclick="admin.newUser()">${icon("plus")} ${t("admin.registerUser")}</button></div>
          </div>
          <div class="box-head" style="margin-top:18px">
            <div class="filters">${f("all", t("common.all"))}${f("student", t("admin.roleStudents"))}${f("teacher", t("admin.roleTeachers"))}${f("admin", t("admin.roleAdmins"))}</div>
          </div>
          <div class="filter-bar">
            <input class="field" placeholder="${t("common.search")}" value="${esc(this.uf.text)}" oninput="admin.filterUsers('text', this.value)">
            <select class="field" onchange="admin.filterUsers('grade', this.value)">${opts.grade}</select>
            <select class="field" onchange="admin.filterUsers('section', this.value)">${opts.section}</select>
          </div>
          <div id="usersTable"></div>
        </div>
      </div>`);
    this.paintUsers();
  },

  paintUsers(): void {
    document.querySelectorAll<HTMLElement>(".filters button[data-f]").forEach((b) => b.classList.toggle("active", b.dataset.f === this.roleFilter));
    const text = this.uf.text.trim().toLowerCase();
    const list = this.users.filter((u) =>
      (this.roleFilter === "all" || u.role === this.roleFilter) &&
      (!this.uf.grade || String(u.grade) === this.uf.grade) && (!this.uf.section || u.section === this.uf.section) &&
      (!text || [u.full_name, u.username].some((x) => x.toLowerCase().includes(text))));
    if (!exists("usersTable")) return;
    const myId = me().id;
    $("usersTable").innerHTML = `<p class="sub" style="margin-top:14px">${t("admin.usersCount", { n: list.length })}</p><div class="table-wrap"><table>
      <thead><tr><th>${t("common.name")}</th><th>${t("common.username")}</th><th>${t("admin.role")}</th><th>${t("common.courseField")}</th><th>${t("student.card")}</th><th class="num">${t("student.availableShort")}</th><th class="num">${t("student.saved")}</th><th></th></tr></thead>
      <tbody>${list.map((u) => {
        const isMe = u.id === myId;
        const isStudent = u.role === "student";
        return `<tr class="${u.active ? "" : "inactive"}">
          <td><div class="row" style="flex-wrap:nowrap"><div class="avatar">${esc(initials(u.full_name))}</div><b>${esc(u.full_name)}</b>${isMe ? ` <span class="sub">(${t("admin.you")})</span>` : ""}</div></td>
          <td>${esc(u.username)}</td>
          <td>${isMe ? `<span class="role-tag ${u.role}">${roleLabel(u.role)}</span>` : `
            <select class="field" style="padding:6px 8px;width:auto;font-size:13px" onchange="admin.changeRole(${u.id}, this.value, this)">
              ${ROLES.map((r) => `<option value="${r}" ${r === u.role ? "selected" : ""}>${roleLabel(r)}</option>`).join("")}</select>`}</td>
          <td>${isStudent ? esc(courseLabel(u)) : '<span class="sub">—</span>'}</td>
          <td>${isStudent ? (u.card_uid ? `<code>…${esc(u.card_uid.slice(-4))}</code>` : `<span class="sub">${t("common.noCard")}</span>`) : '<span class="sub">—</span>'}</td>
          <td class="num">${isStudent ? `<b class="pts">${money(u.available)}</b>` : u.role === "teacher" ? `<span class="sub">${t("admin.inClass", { n: u.class_size })}</span>` : ""}</td>
          <td class="num">${isStudent ? money(u.saved) : ""}</td>
          <td><div class="actions">
            ${isStudent ? `<button class="btn green sm" onclick="admin.viewAccount(${u.id})">${t("admin.account")}</button>
              <button class="btn grey sm" onclick="admin.startAssign(${u.id})">${t("student.card")}</button>` : ""}
            <button class="btn grey sm" onclick="admin.edit(${u.id})">${t("common.edit")}</button>
            ${isMe ? "" : `<button class="btn grey sm" onclick="admin.setActive(${u.id}, ${!u.active})">${t(u.active ? "admin.block" : "admin.activate")}</button>
              ${u.tx_count ? "" : `<button class="btn soft-red sm" onclick="admin.remove(${u.id})">${t("common.delete")}</button>`}`}
          </div></td></tr>`;
      }).join("") || `<tr><td colspan="8" class="empty">${t("admin.noUsers")}</td></tr>`}</tbody></table></div>`;
  },

  user(id: number): AdminUser {
    const u = this.users.find((x) => x.id === id);
    if (!u) throw new Error("User not found");
    return u;
  },

  async viewAccount(id: number): Promise<void> {
    let r: AdminAccount;
    try {
      r = await api<AdminAccount>(`/api/admin/users/${id}/account`);
    } catch (e) {
      return toast(errorMessage(e), "error");
    }
    const u: User = r.user;
    const html = `
      <div class="box-head">
        <div class="row"><div class="avatar lg">${esc(initials(u.full_name))}</div>
          <div><div class="eyebrow">${t("admin.individualAccount")}</div><h2>${esc(u.full_name)}</h2><p class="sub">${esc(courseLabel(u))} · ${t("common.username")} ${esc(u.username)} · ${t(u.active ? "admin.accountActive" : "admin.accountBlocked")}</p></div></div>
        <div class="row"><div class="balance-mini"><small>${t("teacher.availableUpper")}</small><div class="money" style="font-size:24px">${counter("avail-" + u.id, u.available)}</div></div>
          <div class="balance-mini" style="background:var(--primary-soft);color:var(--primary)"><small>${t("admin.savedUpper")}</small><div class="money" style="font-size:24px">${money(u.saved)}</div></div></div>
      </div>
      ${r.goals.length ? `<div class="filters" style="margin-top:14px">${r.goals.map((g) => `<span class="cat deposit">${esc(g.name)}: ${money(g.balance)} / ${money(g.target)}${g.closed ? ` (${t("admin.closed")})` : ""}</span>`).join("")}</div>` : ""}
      <hr class="divider">
      ${u.active ? transactionPanel(u) : `<p class="sub">${t("admin.blockedNoTx")}</p>`}
      <hr class="divider">
      <div class="box-head"><h3>${t("student.tabTransactions")}</h3><button class="btn grey sm" onclick="admin.exportCsv({studentId:'${u.id}'})">${icon("download", 'style="width:15px;height:15px"')} ${t("admin.export")}</button></div>
      ${transactionList(r.transactions.filter((m) => m.account === "available"), { correctable: true })}
      <div class="row" style="margin-top:22px"><button class="btn grey" onclick="admin.closeAccount()">${t("common.close")}</button></div>`;
    const content = $("modalContent");
    if (modalOpen() && content.dataset.account === String(id)) {
      content.innerHTML = html;
      animateCounters(content);
    } else {
      openModal(html, true);
      content.dataset.account = String(id);
    }
    this.openAccount = id;
  },

  closeAccount(): void {
    closeModal();
    void this.render();
  },

  newUser(): void {
    const opts = courseOptions("", "", false);
    openModal(`
      <div class="eyebrow">${t("admin.registration")}</div><h2>${t("admin.registerUser")}</h2>
      <form onsubmit="admin.createUser(event)">
        <label>${t("admin.role")}</label>
        <select id="nuRole" class="field" onchange="document.getElementById('nuCourseBox').style.display = this.value === 'student' ? '' : 'none'">
          ${ROLES.map((r) => `<option value="${r}">${roleLabel(r)}</option>`).join("")}</select>
        <label>${t("common.fullName")}</label><input id="nuName" class="field" required>
        <div id="nuCourseBox"><label>${t("common.courseField")}</label><div class="row"><select id="nuGrade" class="field">${opts.grade}</select><select id="nuSection" class="field">${opts.section}</select></div></div>
        <label>${t("common.username")}</label><input id="nuUser" class="field" required pattern="[A-Za-z0-9._\\-]{3,30}" autocomplete="off">
        <label>${t("admin.initialPassword")}</label><input id="nuPassword" class="field" type="text" minlength="4" required autocomplete="off">
        <p class="help">${t("admin.linkLater")}</p>
        <div class="row" style="margin-top:20px"><button class="btn">${t("admin.register")}</button><button type="button" class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>
      </form>`);
  },

  async createUser(e: Event): Promise<void> {
    e.preventDefault();
    const role = field("nuRole").value as Role;
    try {
      await api("/api/admin/users", {
        role, fullName: field("nuName").value, username: field("nuUser").value, password: field("nuPassword").value,
        grade: role === "student" ? field("nuGrade").value : "", section: role === "student" ? field("nuSection").value : "",
      });
      closeModal();
      toast(t("admin.userRegistered"));
      await this.renderUsers();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  },

  importDialog(): void {
    openModal(`
      <div class="eyebrow">${t("admin.bulkLoad")}</div><h2>${t("admin.importStudents")}</h2>
      <p class="sub">${t("admin.importSub")}</p>
      <pre style="background:var(--bg);padding:12px;border-radius:10px;overflow:auto;font-size:13px">full_name;username;grade;section;password
Ana Gómez;ana.gomez;7;B;
Luis Pérez;luis.perez;7;B;luis2026</pre>
      <p class="help">${t("admin.importHelp")}</p>
      <input id="csvFile" type="file" accept=".csv,text/csv" class="field" style="margin-top:12px">
      <div id="csvPreview"></div>
      <div class="row" style="margin-top:20px"><button class="btn" id="btnImport" disabled>${t("admin.import")}</button><button class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>`, true);
    let rows: ImportRow[] = [];
    const button = $("btnImport") as HTMLButtonElement;
    // Spanish column names are accepted too.
    const ALIASES: Record<string, string> = { nombre: "full_name", name: "full_name", usuario: "username", grado: "grade", seccion: "section", grupo: "section", clave: "password" };
    field("csvFile").onchange = async () => {
      const file = field("csvFile").files?.[0];
      if (!file) return;
      const text = (await file.text()).replace(/^﻿/, "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (!lines.length) return;
      const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ";" : ",";
      const head = lines[0].split(sep).map((h) => {
        const k = h.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, "_");
        return ALIASES[k] ?? k;
      });
      rows = lines.slice(1).map((l) => {
        const c = l.split(sep);
        return Object.fromEntries(head.map((h, i) => [h, (c[i] || "").trim()]));
      });
      const missing = ["full_name", "username", "grade"].filter((k) => !head.includes(k));
      $("csvPreview").innerHTML = missing.length ? `<p class="note" style="color:var(--accent)">${t("admin.missingColumns", { cols: missing.join(", ") })}</p>` :
        `<p class="sub" style="margin-top:12px">${t("admin.foundRows", { n: rows.length })}</p><div class="table-wrap"><table><thead><tr><th>${t("common.name")}</th><th>${t("common.username")}</th><th>${t("common.courseField")}</th></tr></thead>
         <tbody>${rows.slice(0, 5).map((x) => `<tr><td>${esc(x.full_name)}</td><td>${esc(x.username)}</td><td>${esc(x.grade)} ${esc(x.section)}</td></tr>`).join("")}</tbody></table></div>`;
      button.disabled = missing.length > 0 || !rows.length;
    };
    button.onclick = async () => {
      button.disabled = true;
      try {
        const r = await api<{ ok: true; created: number; errors: string[] }>("/api/admin/users/import", { rows });
        $("csvPreview").innerHTML = `<div class="banner" style="margin-top:14px">${t("admin.importResult", { n: r.created })}${r.errors.length ? " " + t("admin.importErrors", { n: r.errors.length }) : ""}</div>
          ${r.errors.length ? `<ul class="sub">${r.errors.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
        toast(t("admin.imported", { n: r.created }));
      } catch (e) {
        toast(errorMessage(e), "error");
        button.disabled = false;
      }
    };
  },

  edit(id: number): void {
    const u = this.user(id);
    const opts = courseOptions(u.grade ?? "", u.section ?? "", false);
    openModal(`
      <div class="row"><div class="avatar lg">${esc(initials(u.full_name))}</div>
        <div><h2>${t("admin.editTitle", { name: esc(u.full_name) })}</h2><p class="sub">${t("common.username")} <b>${esc(u.username)}</b> · ${roleLabel(u.role)}</p></div></div>
      <form onsubmit="admin.saveEdit(event, ${id})">
        <label>${t("common.fullName")}</label><input id="edName" class="field" value="${esc(u.full_name)}" required>
        ${u.role === "student" ? `<label>${t("common.courseField")}</label><div class="row"><select id="edGrade" class="field">${opts.grade}</select><select id="edSection" class="field">${opts.section}</select></div>` : ""}
        <label>${t("admin.newPasswordOptional")}</label><input id="edPassword" class="field" type="text" minlength="4" autocomplete="off">
        ${u.role === "student" && u.card_uid ? `<label>${t("student.card")}</label>
          <div class="row"><code>${esc(u.card_uid)}</code><button type="button" class="btn soft-red sm" onclick="admin.removeCard(${id})">${t("admin.removeCard")}</button></div>` : ""}
        <div class="row" style="margin-top:22px"><button class="btn">${t("common.save")}</button><button type="button" class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>
      </form>`);
  },

  async saveEdit(e: Event, id: number): Promise<void> {
    e.preventDefault();
    const data: Record<string, string> = { fullName: field("edName").value };
    if (exists("edGrade")) {
      data.grade = field("edGrade").value;
      data.section = field("edSection").value;
    }
    if (field("edPassword").value) data.password = field("edPassword").value;
    try {
      await api(`/api/admin/users/${id}/update`, data);
      closeModal();
      toast(t("admin.changesSaved"));
      await this.renderUsers();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  },

  async changeRole(id: number, role: Role, select: HTMLSelectElement): Promise<void> {
    const u = this.user(id);
    if (!confirm(t("admin.changeRoleConfirm", { name: u.full_name, from: roleLabel(u.role), to: roleLabel(role) }))) {
      select.value = u.role;
      return;
    }
    try {
      await api(`/api/admin/users/${id}/update`, { role });
      toast(t("admin.roleUpdated"));
      await this.renderUsers();
    } catch (e) {
      toast(errorMessage(e), "error");
      select.value = u.role;
    }
  },

  async setActive(id: number, active: boolean): Promise<void> {
    const u = this.user(id);
    if (!active && !confirm(t("admin.blockConfirm", { name: u.full_name }))) return;
    try {
      await api(`/api/admin/users/${id}/update`, { active });
      toast(t(active ? "admin.activated" : "admin.blocked"), "info");
      await this.renderUsers();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },

  async remove(id: number): Promise<void> {
    const u = this.user(id);
    if (!confirm(t("admin.deleteConfirm", { name: u.full_name }))) return;
    try {
      await api(`/api/admin/users/${id}/delete`, {});
      toast(t("admin.deleted"), "info");
      await this.renderUsers();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },

  async removeCard(id: number): Promise<void> {
    if (!confirm(t("admin.removeCardConfirm"))) return;
    try {
      await api(`/api/admin/users/${id}/update`, { cardUid: "" });
      closeModal();
      toast(t("admin.cardRemoved"), "info");
      await this.renderUsers();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },

  startAssign(id: number): void {
    this.assigningTo = { id, name: this.user(id).full_name };
    void this.renderUsers();
    scrollTo({ top: 0, behavior: "smooth" });
  },

  cancelAssign(): void {
    this.assigningTo = null;
    void this.renderUsers();
  },

  // ======================== Concepts ========================
  async renderConcepts(): Promise<void> {
    try {
      this.conceptList = await api<Concept[]>("/api/admin/concepts");
    } catch {
      return;
    }
    const list = this.conceptList;
    const block = (category: ConceptCategory, title: string, sub: string): string => `<div class="box pad">
      <div class="box-head"><div><h3>${title}</h3><p class="sub">${sub}</p></div>
        <button class="btn sm" onclick="admin.conceptForm(0, '${category}')">${icon("plus", 'style="width:15px;height:15px"')} ${t("common.add")}</button></div>
      <div class="table-wrap"><table><thead><tr><th>${t("tx.concept")}</th><th>${t("admin.description")}</th><th class="num">${t("common.amount")}</th><th></th></tr></thead>
        <tbody>${list.filter((c) => c.category === category).map((c) => `<tr class="${c.active ? "" : "inactive"}">
          <td><b>${esc(c.name)}</b></td><td class="sub">${esc(c.description)}</td>
          <td class="num amt ${category === "debit" ? "minus" : "plus"}">${category === "debit" ? "−" : "+"}${money(c.amount)}</td>
          <td><div class="actions"><button class="btn grey sm" onclick="admin.conceptForm(${c.id}, '${category}')">${t("common.edit")}</button>
            <button class="btn ${c.active ? "soft-red" : "grey"} sm" onclick="admin.toggleConcept(${c.id}, ${!c.active})">${t(c.active ? "admin.deactivate" : "admin.activate")}</button></div></td></tr>`).join("")
          || `<tr><td colspan="4" class="empty">${t("admin.noConcepts")}</td></tr>`}</tbody></table></div></div>`;
    render("adm-concepts", this.header() + `
      <div class="content"><div class="col">
        ${block("credit", t("tx.credits"), t("admin.creditsSub"))}
        ${block("bonus", t("admin.specialBonuses"), t("admin.bonusesSub"))}
        ${block("debit", t("tx.debits"), t("admin.debitsSub"))}
      </div></div>`);
  },

  conceptForm(id: number, category: ConceptCategory): void {
    const c = this.conceptList.find((x) => x.id === id) ?? { name: "", description: "", amount: 0, category };
    openModal(`
      <div class="eyebrow">${categoryLabel(c.category)}</div><h2>${t(id ? "admin.editConcept" : "admin.newConcept")}</h2>
      <form onsubmit="admin.saveConcept(event, ${id}, '${c.category}')">
        <label>${t("common.name")}</label><input id="coName" class="field" value="${esc(c.name)}" required>
        <label>${t("common.amount")}</label>${moneyInput("coAmount", t("student.example", { amount: money(1000) }), c.amount || "")}
        <label>${t("admin.descriptionHint")}</label><input id="coDesc" class="field" value="${esc(c.description)}">
        <p class="help">${t("admin.amountChangeNote")}</p>
        <div class="row" style="margin-top:20px"><button class="btn">${t("common.save")}</button><button type="button" class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>
      </form>`);
  },

  async refreshConcepts(): Promise<void> {
    state.concepts = await api<Concept[]>("/api/concepts");
  },

  async saveConcept(e: Event, id: number, category: ConceptCategory): Promise<void> {
    e.preventDefault();
    const data = { name: field("coName").value, amount: parseAmount(field("coAmount").value), description: field("coDesc").value, category };
    try {
      await api(id ? `/api/admin/concepts/${id}/update` : "/api/admin/concepts", data);
      await this.refreshConcepts();
      closeModal();
      toast(t("admin.conceptSaved"));
      await this.renderConcepts();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  },

  async toggleConcept(id: number, active: boolean): Promise<void> {
    try {
      await api(`/api/admin/concepts/${id}/update`, { active });
      await this.refreshConcepts();
      await this.renderConcepts();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },

  // ======================== Financial education ========================
  async renderLearning(): Promise<void> {
    try {
      this.lessonList = await api<Lesson[]>("/api/admin/lessons");
    } catch {
      return;
    }
    render("adm-learning", this.header() + `
      <div class="content"><div class="box pad">
        <div class="box-head"><div><h3>${t("student.tabLearn")}</h3><p class="sub">${t("admin.learningSub")}</p></div>
          <button class="btn" onclick="admin.lessonForm(0)">${icon("plus")} ${t("admin.publishContent")}</button></div>
        <div class="table-wrap"><table><thead><tr><th>${t("admin.lessonTitle")}</th><th>${t("admin.category")}</th><th class="num">${t("admin.rewardCol")}</th><th class="num">${t("admin.completedBy")}</th><th></th></tr></thead>
          <tbody>${this.lessonList.map((l) => `<tr class="${l.active ? "" : "inactive"}"><td><b>${esc(l.title)}</b><span class="note">${esc(l.body.slice(0, 90))}${l.body.length > 90 ? "…" : ""}</span></td>
            <td><span class="cat deposit">${esc(lessonCategoryLabel(l.category))}</span></td><td class="num">${l.reward ? money(l.reward) : "—"}</td>
            <td class="num">${t("admin.nStudents", { n: l.completions ?? 0 })}</td>
            <td><div class="actions"><button class="btn grey sm" onclick="admin.lessonForm(${l.id})">${t("common.edit")}</button>
              <button class="btn ${l.active ? "soft-red" : "grey"} sm" onclick="admin.toggleLesson(${l.id}, ${!l.active})">${t(l.active ? "admin.hide" : "admin.publish")}</button></div></td></tr>`).join("")
            || `<tr><td colspan="5" class="empty">${t("admin.noLessons")}</td></tr>`}</tbody></table></div>
      </div></div>`);
  },

  lessonForm(id: number): void {
    const l = this.lessonList.find((x) => x.id === id) ?? { title: "", category: "tip" as LessonCategory, body: "", reward: 0 };
    openModal(`
      <div class="eyebrow">${t("student.tabLearn")}</div><h2>${t(id ? "admin.editContent" : "admin.publishContent")}</h2>
      <form onsubmit="admin.saveLesson(event, ${id})">
        <label>${t("admin.lessonTitle")}</label><input id="lsTitle" class="field" value="${esc(l.title)}" required>
        <label>${t("admin.category")}</label><select id="lsCategory" class="field">${LESSON_CATEGORIES.map((k) => `<option value="${k}" ${l.category === k ? "selected" : ""}>${lessonCategoryLabel(k)}</option>`).join("")}</select>
        <label>${t("admin.content")}</label><textarea id="lsBody" class="field" required>${esc(l.body)}</textarea>
        <label>${t("admin.rewardOptional")}</label>${moneyInput("lsReward", money(0), l.reward || "")}
        <div class="row" style="margin-top:20px"><button class="btn">${t("common.save")}</button><button type="button" class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>
      </form>`, true);
  },

  async saveLesson(e: Event, id: number): Promise<void> {
    e.preventDefault();
    const l = this.lessonList.find((x) => x.id === id);
    const data = {
      title: field("lsTitle").value, category: field("lsCategory").value, body: field("lsBody").value,
      reward: parseAmount(field("lsReward").value), active: l ? !!l.active : true,
    };
    try {
      await api(id ? `/api/admin/lessons/${id}/update` : "/api/admin/lessons", data);
      closeModal();
      toast(t("admin.contentSaved"));
      await this.renderLearning();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  },

  async toggleLesson(id: number, active: boolean): Promise<void> {
    const l = this.lessonList.find((x) => x.id === id);
    if (!l) return;
    try {
      await api(`/api/admin/lessons/${id}/update`, { title: l.title, category: l.category, body: l.body, reward: l.reward, active });
      await this.renderLearning();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },

  // ======================== Audit ========================
  async renderAudit(): Promise<void> {
    let list: AuditEntry[] = [];
    try {
      list = await api<AuditEntry[]>("/api/admin/audit");
    } catch {
      return;
    }
    render("adm-audit", this.header() + `
      <div class="content"><div class="box pad">
        <div class="box-head"><div><h3>${t("admin.auditTitle")}</h3><p class="sub">${t("admin.auditSub")}</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>${t("admin.date")}</th><th>${t("admin.who")}</th><th>${t("admin.action")}</th><th>${t("admin.detail")}</th></tr></thead>
          <tbody>${list.map((a) => `<tr><td style="white-space:nowrap">${esc(dateTime(a.created_at))}</td><td><b>${esc(a.user_name || t("admin.system"))}</b></td>
            <td><span class="cat ${a.action === "transaction.reverse" ? "debit" : "deposit"}">${esc(t(`audit.${a.action}` as MessageKey))}</span></td><td>${esc(auditText(a))}</td></tr>`).join("")
            || `<tr><td colspan="4" class="empty">${t("admin.noAudit")}</td></tr>`}</tbody></table></div>
      </div></div>`);
  },

  // ======================== Reader ========================
  async onCard(ev: CardEvent): Promise<void> {
    if (this.assigningTo) {
      const target = this.assigningTo;
      if (ev.registered && ev.userId !== target.id) return toast(t("admin.cardTaken"), "error");
      try {
        await api(`/api/admin/users/${target.id}/update`, { cardUid: ev.uid });
        this.assigningTo = null;
        toast(t("admin.cardAssigned", { name: target.name }));
        await this.renderUsers();
      } catch (e) {
        toast(errorMessage(e), "error");
      }
      return;
    }
    if (!ev.registered) return toast(t("admin.cardUnregistered"), "info");
    try {
      const r = await api<{ student: User | null }>("/api/cards/" + ev.uid);
      if (r.student && r.student.role === "student") await this.viewAccount(r.student.id);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },
};

// Closing any dialog forgets which account was open.
whenModalCloses(() => (admin.openAccount = null));
