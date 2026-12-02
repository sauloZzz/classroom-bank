import { api, errorMessage } from "../api.js";
import { locale, t } from "../i18n.js";
import { CATEGORY_ICON, icon } from "../icons.js";
import type { Goal, Lesson, LessonCategory, Notification, StudentSummary, Transaction, TransactionCategory, User } from "../types.js";
import { celebrate, closeModal, counter, goalBar, hero, openModal, render, tabBar, toast, transactionList } from "../ui.js";
import {
  $, courseLabel, esc, field, greeting, initials, LESSON_CATEGORIES, lessonCategoryLabel, longDate, maskedCard, money, moneyInput,
  parseAmount, shortDate, signedMoney, todayISO, dayLabel,
} from "../utils.js";

export type StudentTab = "home" | "account" | "savings" | "goals" | "transactions" | "learn";

function notificationIconClass(n: Notification): string {
  if (n.kind === "bonus" || n.kind === "reversal") return n.kind;
  if (n.kind === "debit") return "minus";
  if (n.kind === "goal" || n.kind === "lesson") return "deposit";
  return "plus";
}

function notificationText(n: Notification): string {
  if (n.kind === "goal") return t("notif.goalReached", { name: n.text });
  if (n.kind === "lesson") return t("notif.newLesson", { name: n.text });
  if (n.kind === "reversal") return t("tx.correction", { name: n.text });
  if (n.kind === "challenge") return t("tx.challengeDone", { name: n.text });
  return n.text;
}

function notificationDetail(n: Notification): string {
  if (n.kind === "goal") return t("notif.goalReachedDetail");
  if (n.kind === "lesson" || n.kind === "challenge") return t("student.tabLearn");
  return n.detail;
}

export const student = {
  tab: "home" as StudentTab,
  data: null as StudentSummary | null,
  lessons: [] as Lesson[],
  txFilter: "" as TransactionCategory | "",
  lessonFilter: "" as LessonCategory | "",

  go(tab: StudentTab): void {
    this.tab = tab;
    void this.render();
  },

  /** Loaded data (only called after render()). */
  d(): StudentSummary {
    if (!this.data) throw new Error("Student data not loaded");
    return this.data;
  },

  header(profile: User): string {
    const unread = this.d().notifications.filter((n) => n.isNew).length;
    return hero(`${greeting()} · ${longDate()}`, t("student.hello", { name: profile.full_name.split(" ")[0] }), tabBar("student", this.tab, [
      ["home", t("student.tabHome") + (unread ? ` <span class="notif-count">${unread}</span>` : ""), "home"],
      ["account", t("student.tabAccount"), "card"], ["savings", t("student.tabSavings"), "piggy"], ["goals", t("student.tabGoals"), "flag"],
      ["transactions", t("student.tabTransactions"), "list"], ["learn", t("student.tabLearn"), "book"],
    ]));
  },

  async render(): Promise<void> {
    try {
      this.data = await api<StudentSummary>("/api/me/summary");
    } catch {
      return;
    }
    switch (this.tab) {
      case "home": return this.home();
      case "account": return this.account();
      case "savings": return this.savings();
      case "goals": return this.goals();
      case "transactions": return this.transactions();
      case "learn": return this.learn();
    }
  },

  bankCard(profile: User): string {
    return `<div class="bank-card">
      <div class="t-row"><div class="t-brand"><div class="mini img-emblem"></div>${t("app.cardBrand")}</div>${icon("nfc", 'style="width:26px;height:26px;opacity:.85"')}</div>
      <div class="t-row" style="align-items:flex-end">
        <div class="t-balance"><small>${t("student.available")}</small><b class="money">${counter("avail-" + profile.id, profile.available)}</b></div>
        <div class="card-chip"></div>
      </div>
      <div class="t-row" style="align-items:flex-end">
        <div class="t-holder"><small>${t("student.holder")}</small><b>${esc(profile.full_name)}</b></div>
        <div class="t-num">${esc(maskedCard(profile.card_uid))}</div>
      </div></div>`;
  },

  home(): void {
    const { profile, goals, transactions, notifications, breakdown } = this.d();
    const unread = notifications.filter((n) => n.isNew).length;
    render("st-home", this.header(profile) + `
      <div class="content"><div class="grid2">
        <div class="col">
          ${this.bankCard(profile)}
          <div class="kpis" style="margin-top:0">
            <div class="box kpi"><small>${t("student.saved")}</small><b style="color:var(--primary)">${counter("saved", profile.saved)}</b></div>
            <div class="box kpi"><small>${t("student.netWorth")}</small><b>${counter("total", profile.available + profile.saved)}</b></div>
            <div class="box kpi"><small>${t("student.bonusesEarned")}</small><b style="color:#b07400">${counter("bon", breakdown.bonuses)}</b></div>
          </div>
          <div class="box pad">
            <div class="box-head"><h3>${t("student.myGoals")}</h3><button class="btn grey sm" onclick="student.go('goals')">${t("student.seeGoals")}</button></div>
            ${goals.length ? goals.slice(0, 3).map((g) => `<div class="goal-mini">
                <div class="between"><b>${esc(g.name)}</b><span class="money">${money(g.balance)} <span class="sub">${t("student.ofTarget", { target: money(g.target) })}</span></span></div>
                ${goalBar(g.balance, g.target)}<small class="sub">${g.balance >= g.target ? t("student.goalReached") : t("student.missing", { amount: money(g.target - g.balance) })}</small></div>`).join("")
              : `<p class="empty">${t("student.noGoals")} <a href="#" onclick="student.go('goals');return false">${t("student.createFirst")}</a>.</p>`}
          </div>
        </div>
        <div class="col">
          <div class="box pad">
            <div class="box-head"><h3>${icon("bell")} ${t("student.notifications")} ${unread ? `<span class="notif-count">${t("student.unread", { n: unread })}</span>` : ""}</h3>
              ${unread ? `<button class="btn grey sm" onclick="student.markSeen()">${t("student.markRead")}</button>` : ""}</div>
            ${notifications.length ? `<ul class="notifs">${notifications.slice(0, 6).map((n) => `<li>
                ${n.isNew ? '<i class="new-dot"></i>' : '<i style="width:8px;flex:none"></i>'}
                <div class="ic ${notificationIconClass(n)}">${icon(CATEGORY_ICON[n.kind])}</div>
                <div style="flex:1;min-width:0"><b>${esc(notificationText(n))}</b><small>${esc(dayLabel(n.date))}${notificationDetail(n) ? " · " + esc(notificationDetail(n)) : ""}</small></div>
                ${n.amount ? `<b class="amt money ${n.amount > 0 ? "plus" : "minus"}">${signedMoney(n.amount)}</b>` : ""}</li>`).join("")}</ul>`
              : `<p class="empty">${t("student.noNotifications")}</p>`}
          </div>
          <div class="box pad">
            <div class="box-head"><h3>${t("student.latest")}</h3><button class="btn grey sm" onclick="student.go('transactions')">${t("common.seeAll")}</button></div>
            ${transactionList(transactions.slice(0, 5))}
          </div>
        </div>
      </div></div>`);
  },

  async markSeen(): Promise<void> {
    try {
      await api("/api/me/notifications/seen", {});
      await this.render();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },

  account(): void {
    const { profile, breakdown, teachers } = this.d();
    render("st-account", this.header(profile) + `
      <div class="content">
        <div class="stats">
          <div class="box stat"><div class="ic">${icon("card")}</div><div><small>${t("student.availableShort")}</small><b class="money">${counter("a-avail", profile.available)}</b></div></div>
          <div class="box stat"><div class="ic">${icon("piggy")}</div><div><small>${t("student.saved")}</small><b class="money">${counter("a-saved", profile.saved)}</b></div></div>
          <div class="box stat"><div class="ic" style="background:var(--green-soft);color:var(--green)">${icon("up")}</div><div><small>${t("student.income")}</small><b class="money">${counter("a-cred", breakdown.credits)}</b></div></div>
          <div class="box stat"><div class="ic" style="background:#fff3d6;color:#b07400">${icon("gift")}</div><div><small>${t("student.bonuses")}</small><b class="money">${counter("a-bon", breakdown.bonuses)}</b></div></div>
          <div class="box stat warn"><div class="ic">${icon("down")}</div><div><small>${t("student.deductions")}</small><b class="money">${counter("a-deb", breakdown.debits)}</b></div></div>
        </div>
        <div class="grid2">
          <div class="box pad">
            <div class="box-head"><div class="row"><div class="avatar lg">${esc(initials(profile.full_name))}</div>
              <div><h2 style="font-size:22px">${esc(profile.full_name)}</h2><p class="sub">${t("student.accountType")}</p></div></div>
              <span class="account-status ${profile.active ? "on" : "blocked"}">${icon("shield", 'style="width:16px;height:16px"')} ${t(profile.active ? "student.active" : "student.blocked")}</span></div>
            <dl class="info-list">
              <dt>${t("common.username")}</dt><dd>${esc(profile.username)}</dd>
              <dt>${t("common.courseField")}</dt><dd>${esc(courseLabel(profile))}</dd>
              <dt>${t("student.card")}</dt><dd>${esc(maskedCard(profile.card_uid))}</dd>
              <dt>${t("student.myTeachers")}</dt><dd>${teachers.length ? teachers.map((x) => esc(x.full_name)).join(", ") : t("student.noClass")}</dd>
              <dt>${t("student.clientSince")}</dt><dd>${esc(shortDate(profile.created_at))}</dd>
            </dl>
            <div class="row" style="margin-top:24px"><button class="btn" onclick="openPasswordDialog()">${icon("lock")} ${t("password.title")}</button>
              <button class="btn soft-red" onclick="signOut()">${t("header.signOut")}</button></div>
          </div>
          <div class="box pad">
            <h3>${t("student.statement")}</h3><p class="sub">${t("student.statementSub")}</p>
            <table style="margin-top:14px"><tbody>
              <tr><td>${t("student.rowCredits")}</td><td class="num amt plus">+${money(breakdown.credits)}</td></tr>
              <tr><td>${t("student.rowBonuses")}</td><td class="num amt plus">+${money(breakdown.bonuses)}</td></tr>
              <tr><td>${t("student.rowDebits")}</td><td class="num amt minus">−${money(breakdown.debits)}</td></tr>
              ${breakdown.corrections ? `<tr><td>${t("student.rowCorrections")}</td><td class="num">${signedMoney(breakdown.corrections)}</td></tr>` : ""}
              <tr><td>${t("student.rowSaved")}</td><td class="num" style="color:var(--primary)">−${money(profile.saved)}</td></tr>
            </tbody><tfoot><tr><td>${t("student.available")}</td><td class="num">${money(profile.available)}</td></tr></tfoot></table>
            <p class="help">${t("student.statementNote")}</p>
          </div>
        </div>
      </div>`);
  },

  savings(): void {
    const { profile, goals } = this.d();
    render("st-savings", this.header(profile) + `
      <div class="content">
        <div class="stats">
          <div class="box stat"><div class="ic">${icon("piggy")}</div><div><small>${t("student.totalSaved")}</small><b class="money">${counter("s-saved", profile.saved)}</b></div></div>
          <div class="box stat"><div class="ic" style="background:var(--green-soft);color:var(--green)">${icon("card")}</div><div><small>${t("student.availableToSave")}</small><b class="money">${counter("s-avail", profile.available)}</b></div></div>
          <div class="box stat"><div class="ic">${icon("flag")}</div><div><small>${t("student.openGoals")}</small><b>${counter("s-n", goals.length, false)}</b></div></div>
        </div>
        <div class="box-head" style="margin-bottom:14px"><h3>${t("student.mySavings")}</h3><span class="sub">${t("student.savingsSub")}</span></div>
        <div class="goal-grid">
          ${goals.map((g) => `<div class="box goal-card ${g.balance >= g.target ? "reached" : ""}">
              <div class="box-head"><h4>${esc(g.name)}</h4>${g.balance >= g.target ? `<span class="cat credit">${t("student.goalReachedTag")}</span>` : ""}</div>
              <div class="goal-balance money">${counter("goal-" + g.id, g.balance)}</div>
              ${goalBar(g.balance, g.target)}
              <div class="goal-foot"><span>${t("student.target", { amount: money(g.target) })}</span><span>${g.target_date ? t("student.forDate", { date: shortDate(g.target_date) }) : t("common.noDate")}</span></div>
              <div class="row" style="margin-top:14px">
                <button class="btn sm" onclick="student.move(${g.id}, true)">${icon("up", 'style="width:15px;height:15px"')} ${t("student.deposit")}</button>
                <button class="btn grey sm" onclick="student.move(${g.id}, false)" ${g.balance ? "" : "disabled"}>${icon("down", 'style="width:15px;height:15px"')} ${t("student.withdraw")}</button>
              </div></div>`).join("")}
          ${goals.length < 6 ? `<button class="new-goal" onclick="student.goalForm()"><div>${icon("plus", 'style="width:30px;height:30px"')}<div>${t("student.newSavingsBox")}</div></div></button>` : ""}
        </div>
        <div class="box pad" style="margin-top:22px">
          <div class="box-head"><div><h3>${icon("calculator")} ${t("student.simulator")}</h3><p class="sub">${t("student.simulatorSub")}</p></div></div>
          <div class="grid2" style="margin-top:6px">
            <div>
              <label>${t("student.simWeekly")}</label>${moneyInput("simAmount", t("student.example", { amount: money(2000) }), 2000)}
              <label>${t("student.simWeeks")}</label><input id="simWeeks" class="field" type="number" min="1" max="52" value="10">
              <div class="amount-chips">${[4, 8, 12, 20, 36].map((w) => `<button onclick="student.setWeeks(${w})">${t("student.weeksShort", { n: w })}</button>`).join("")}</div>
            </div>
            <div><div class="sim-result" id="simResult"></div><p class="help">${t("student.simNote")}</p></div>
          </div>
        </div>
      </div>`);
    ["simAmount", "simWeeks"].forEach((id) => $(id).addEventListener("input", () => this.simulate()));
    this.simulate();
  },

  setWeeks(weeks: number): void {
    field("simWeeks").value = String(weeks);
    this.simulate();
  },

  simulate(): void {
    const weekly = parseAmount(field("simAmount").value);
    const weeks = Math.max(1, parseInt(field("simWeeks").value, 10) || 1);
    const total = weekly * weeks;
    const goal = this.d().goals.find((g) => g.balance < g.target);
    $("simResult").innerHTML = `<small>${t("student.simIn", { n: weeks })}</small><b>${money(total)}</b>
      ${goal ? `<small>${t("student.simGoal", { name: esc(goal.name), pct: Math.min(100, Math.round(((goal.balance + total) / goal.target) * 100)) })}</small>` : ""}`;
  },

  goal(id: number): Goal {
    const g = this.d().goals.find((x) => x.id === id);
    if (!g) throw new Error("Goal not found");
    return g;
  },

  move(goalId: number, deposit: boolean): void {
    const g = this.goal(goalId);
    const max = deposit ? this.d().profile.available : g.balance;
    const chip = (v: number, label: string): string =>
      `<button onclick="document.getElementById('moveAmount').value='${v.toLocaleString(locale())}'">${label}</button>`;
    openModal(`
      <div class="eyebrow">${t(deposit ? "student.depositTitle" : "student.withdrawTitle")}</div>
      <h2>${esc(g.name)}</h2>
      <p class="sub">${t(deposit ? "student.availableIs" : "student.inGoalIs", { amount: money(max) })} · ${t("student.target", { amount: money(g.target) })}</p>
      <label>${t("common.amount")}</label>${moneyInput("moveAmount", t("student.example", { amount: money(2000) }))}
      <div class="amount-chips">${[1000, 2000, 5000].filter((v) => v <= max).map((v) => chip(v, money(v))).join("")}
        ${max > 0 ? chip(max, t("student.all", { amount: money(max) })) : ""}</div>
      <div class="row" style="margin-top:22px"><button class="btn" id="btnMove" onclick="student.confirmMove(${goalId}, ${deposit})">${t(deposit ? "student.deposit" : "student.withdraw")}</button>
        <button class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>`);
  },

  async confirmMove(goalId: number, deposit: boolean): Promise<void> {
    const amount = parseAmount(field("moveAmount").value);
    if (!amount) return toast(t("common.enterAmount"), "error");
    const button = $("btnMove") as HTMLButtonElement;
    button.disabled = true;
    try {
      await api(`/api/me/goals/${goalId}/${deposit ? "deposit" : "withdraw"}`, { amount });
      closeModal();
      toast(t(deposit ? "student.savedToast" : "student.withdrewToast", { amount: money(amount) }), deposit ? "ok" : "info");
      await this.render();
    } catch (e) {
      toast(errorMessage(e), "error");
      button.disabled = false;
    }
  },

  goals(): void {
    const { profile, goals } = this.d();
    const weeksUntil = (date: string | null): number | null =>
      date ? Math.max(1, Math.ceil((new Date(date + "T12:00").getTime() - Date.now()) / (7 * 864e5))) : null;
    render("st-goals", this.header(profile) + `
      <div class="content">
        <div class="box-head" style="margin-bottom:14px"><div></div>
          <button class="btn" style="background:#fff;color:var(--primary)" onclick="student.goalForm()" ${goals.length >= 6 ? "disabled" : ""}>${icon("plus")} ${t("student.newGoal")}</button></div>
        <div class="col">
        ${goals.length ? goals.map((g) => {
          const missing = Math.max(0, g.target - g.balance);
          const weeks = weeksUntil(g.target_date);
          const overdue = !!g.target_date && g.target_date < todayISO() && missing > 0;
          const tip = !missing ? t("student.tipReached")
            : overdue ? t("student.tipOverdue", { amount: money(missing) })
            : weeks ? t("student.tipWeekly", { amount: money(missing), weekly: money(Math.ceil(missing / weeks)), n: weeks })
            : t("student.missing", { amount: money(missing) });
          return `<div class="box pad">
            <div class="box-head">
              <div class="row"><div class="ic ${missing ? "deposit" : "plus"}" style="width:48px;height:48px">${icon(missing ? "flag" : "star")}</div>
                <div><h3 style="font-size:19px">${esc(g.name)}</h3><p class="sub">${g.target_date ? t("student.estimatedDate", { date: shortDate(g.target_date) }) : t("student.noEstimatedDate")}</p></div></div>
              <div style="text-align:right"><div class="money" style="font-size:26px;font-weight:900;color:var(--primary)">${money(g.balance)}</div><small class="sub">${t("student.ofTarget", { target: money(g.target) })}</small></div>
            </div>
            ${goalBar(g.balance, g.target)}
            <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <small class="sub">${t("student.percentDone", { pct: Math.min(100, Math.round((g.balance / g.target) * 100)) })}</small>
              <small class="sub">${tip}</small>
            </div>
            <div class="row" style="margin-top:14px">
              <button class="btn sm" onclick="student.move(${g.id}, true)">${t("student.deposit")}</button>
              <button class="btn grey sm" onclick="student.goalForm(${g.id})">${t("student.editGoal")}</button>
              <button class="btn soft-red sm" onclick="student.closeGoal(${g.id})">${t("student.closeGoal")}</button>
            </div></div>`;
        }).join("")
          : `<div class="box pad empty" style="padding:50px 20px"><div class="ic deposit" style="margin:0 auto 12px;width:64px;height:64px;border-radius:20px">${icon("flag", 'style="width:30px;height:30px"')}</div>
              <b style="color:var(--ink)">${t("student.firstGoalTitle")}</b><p class="sub">${t("student.firstGoalSub")}</p>
              <button class="btn" style="margin-top:12px" onclick="student.goalForm()">${icon("plus")} ${t("student.createGoal")}</button></div>`}
        </div>
      </div>`);
  },

  goalForm(id?: number): void {
    const g = id ? this.goal(id) : null;
    openModal(`
      <div class="eyebrow">${t(g ? "student.editGoal" : "student.newGoalEyebrow")}</div>
      <h2>${g ? esc(g.name) : t("student.goalQuestion")}</h2>
      <p class="sub">${t(g ? "student.adjustGoal" : "student.goalOpensBox")}</p>
      <form onsubmit="student.saveGoal(event, ${id || 0})">
        <label>${t("student.goalName")}</label><input id="goalName" class="field" maxlength="60" required placeholder="${t("student.goalNamePlaceholder")}" value="${g ? esc(g.name) : ""}">
        <label>${t("student.goalAmount")}</label>${moneyInput("goalTarget", t("student.example", { amount: money(20000) }), g ? g.target : "")}
        <label>${t("student.goalDate")}</label><input id="goalDate" class="field" type="date" min="${todayISO()}" value="${g && g.target_date ? g.target_date : ""}">
        <div class="row" style="margin-top:22px"><button class="btn">${t(g ? "common.save" : "student.createGoal")}</button>
          <button type="button" class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>
      </form>`);
  },

  async saveGoal(e: Event, id: number): Promise<void> {
    e.preventDefault();
    const data = { name: field("goalName").value, target: parseAmount(field("goalTarget").value), targetDate: field("goalDate").value };
    try {
      await api(id ? `/api/me/goals/${id}/update` : "/api/me/goals", data);
      closeModal();
      toast(t(id ? "student.goalUpdated" : "student.goalCreated"));
      await this.render();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  },

  async closeGoal(id: number): Promise<void> {
    const g = this.goal(id);
    const extra = g.balance ? " " + t("student.closeGoalReturn", { amount: money(g.balance) }) : "";
    if (!confirm(t("student.closeGoalConfirm", { name: g.name }) + extra)) return;
    try {
      await api(`/api/me/goals/${id}/close`, {});
      toast(t("student.goalClosed"), "info");
      await this.render();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },

  filterTransactions(category: TransactionCategory | ""): void {
    this.txFilter = category;
    void this.transactions();
  },

  async transactions(): Promise<void> {
    const { profile } = this.d();
    let items: Transaction[] = [];
    try {
      items = await api<Transaction[]>("/api/me/transactions" + (this.txFilter ? "?category=" + this.txFilter : ""));
    } catch {
      return;
    }
    const f = (id: TransactionCategory | "", label: string): string =>
      `<button class="${this.txFilter === id ? "active" : ""}" onclick="student.filterTransactions('${id}')">${label}</button>`;
    render("st-tx", this.header(profile) + `
      <div class="content"><div class="box pad">
        <div class="box-head"><div><h3>${t("student.history")}</h3><p class="sub">${t("student.historySub")}</p></div></div>
        <div class="filters" style="margin-top:14px">${f("", t("common.all"))}${f("credit", t("filter.credits"))}${f("bonus", t("filter.bonuses"))}${f("debit", t("filter.debits"))}${f("deposit", t("filter.deposits"))}${f("withdrawal", t("filter.withdrawals"))}${f("reversal", t("filter.corrections"))}${f("challenge", t("filter.challenges"))}</div>
        ${transactionList(items)}
      </div></div>`);
  },

  filterLessons(category: LessonCategory | ""): void {
    this.lessonFilter = category;
    void this.learn();
  },

  async learn(): Promise<void> {
    const { profile } = this.d();
    try {
      this.lessons = await api<Lesson[]>("/api/me/lessons");
    } catch {
      return;
    }
    const all = this.lessons;
    const visible = all.filter((l) => !this.lessonFilter || l.category === this.lessonFilter);
    const done = all.filter((l) => l.completed).length;
    const f = (id: LessonCategory | "", label: string): string =>
      `<button class="${this.lessonFilter === id ? "active" : ""}" onclick="student.filterLessons('${id}')">${label}</button>`;
    render("st-learn", this.header(profile) + `
      <div class="content">
        <div class="box pad" style="margin-bottom:20px">
          <div class="box-head"><div><h3>${icon("book")} ${t("student.tabLearn")}</h3><p class="sub">${t("student.learnSub")}</p></div>
            <span class="role-tag student">${t("student.completedOf", { done, total: all.length })}</span></div>
          ${all.length ? goalBar(done, all.length) : ""}
          <div class="filters" style="margin-top:12px">${f("", t("common.all"))}${LESSON_CATEGORIES.map((c) => f(c, lessonCategoryLabel(c))).join("")}</div>
        </div>
        ${visible.length ? `<div class="lessons">${visible.map((l) => `
          <button class="box lesson" onclick="student.read(${l.id})">
            <span class="cat ${l.category === "challenge" ? "bonus" : "deposit"}" style="width:fit-content">${esc(lessonCategoryLabel(l.category))}</span>
            <h4>${esc(l.title)}</h4><p>${esc(l.body)}</p>
            <div class="lesson-foot">${l.completed ? `<span class="cat credit">✓ ${t("student.completed")}</span>` : `<span class="sub">${t("student.readNow")}</span>`}
              ${l.reward ? `<span class="cat bonus">${icon("gift", 'style="width:13px;height:13px;vertical-align:-2px"')} ${money(l.reward)}</span>` : ""}</div>
          </button>`).join("")}</div>`
        : `<div class="box pad empty" style="padding:50px 20px">${t("student.noLessons")}</div>`}
      </div>`);
  },

  read(id: number): void {
    const l = this.lessons.find((x) => x.id === id);
    if (!l) return;
    openModal(`
      <div class="box-head"><span class="cat ${l.category === "challenge" ? "bonus" : "deposit"}">${esc(lessonCategoryLabel(l.category))}</span>
        ${l.reward ? `<span class="cat bonus">${t("student.reward", { amount: money(l.reward) })}</span>` : ""}</div>
      <h2 style="margin-top:12px">${esc(l.title)}</h2>
      <div class="reading">${esc(l.body)}</div>
      <div class="row" style="margin-top:24px">
        ${l.completed ? `<span class="cat credit">✓ ${t("student.alreadyDone")}</span>`
          : `<button class="btn green" id="btnComplete" onclick="student.complete(${l.id})">${icon("shield")} ${t(l.category === "challenge" ? "student.challengeDone" : "student.understood")}</button>`}
        <button class="btn grey" onclick="closeModal()">${t("common.close")}</button></div>`, true);
  },

  async complete(id: number): Promise<void> {
    const button = $("btnComplete") as HTMLButtonElement;
    button.disabled = true;
    try {
      const r = await api<{ ok: true; reward: number }>(`/api/me/lessons/${id}/complete`, {});
      if (r.reward) celebrate(r.reward, button);
      closeModal();
      toast(r.reward ? t("student.earned", { amount: money(r.reward) }) : t("student.lessonDone"));
      await this.render();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  },
};
