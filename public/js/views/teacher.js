import { api, errorMessage } from "../api.js";
import { t } from "../i18n.js";
import { icon } from "../icons.js";
import { me } from "../state.js";
import { counter, hero, openModal, render, tabBar, toast, transactionList } from "../ui.js";
import { $, courseLabel, courseOptions, esc, exists, field, greeting, initials, longDate, money } from "../utils.js";
import { transactionPanel } from "./transactions.js";
export const teacher = {
    tab: "class",
    roster: [],
    selected: null,
    selectedHistory: [],
    courseFilter: "",
    search: "",
    searchTimer: undefined,
    filterTimer: undefined,
    header() {
        return hero(`${greeting()} · ${longDate()}`, t("teacher.title", { name: me().full_name.split(" ")[0] }), tabBar("teacher", this.tab, [["class", t("teacher.tabClass"), "users"], ["history", t("teacher.tabHistory"), "list"], ["add", t("teacher.tabAdd"), "plus"]]));
    },
    go(tab) {
        this.tab = tab;
        void this.render();
    },
    async reload() {
        if (this.tab !== "add")
            await this.render();
    },
    async render() {
        if (this.tab === "class")
            return this.renderClass();
        if (this.tab === "history")
            return this.renderHistory();
        return this.renderAdd();
    },
    filterCourse(course) {
        this.courseFilter = course;
        void this.renderClass();
    },
    searchClass(text) {
        this.search = text;
        clearTimeout(this.filterTimer);
        this.filterTimer = window.setTimeout(() => void this.renderClass(), 250);
    },
    async renderClass() {
        try {
            this.roster = await api("/api/teacher/class");
        }
        catch {
            return;
        }
        if (this.selected && !this.roster.some((s) => s.id === this.selected))
            this.selected = null;
        const student = this.roster.find((s) => s.id === this.selected);
        if (student) {
            try {
                this.selectedHistory = await api("/api/teacher/history?studentId=" + student.id);
            }
            catch {
                this.selectedHistory = [];
            }
        }
        const courses = [...new Set(this.roster.filter((s) => s.grade).map((s) => `${s.grade}${s.section}`))];
        const text = this.search.toLowerCase();
        const list = this.roster.filter((s) => (!this.courseFilter || `${s.grade}${s.section}` === this.courseFilter) && (!text || s.full_name.toLowerCase().includes(text)));
        const keep = exists("customConcept") ? { c: field("customConcept").value, a: field("customAmount").value, n: field("customNote").value } : null;
        render("tc-class", this.header() + `
      <div class="content"><div class="teacher-grid">
        <div class="box pad">
          <div class="box-head"><h3>${t("teacher.tabClass")}</h3><span class="role-tag student">${t("teacher.studentsCount", { n: this.roster.length })}</span></div>
          ${courses.length > 1 ? `<div class="filters" style="margin-top:12px"><button class="${!this.courseFilter ? "active" : ""}" onclick="teacher.filterCourse('')">${t("common.all")}</button>
            ${courses.map((c) => `<button class="${this.courseFilter === c ? "active" : ""}" onclick="teacher.filterCourse('${c}')">${t("common.course", { grade: c.slice(0, -1), section: c.slice(-1) })}</button>`).join("")}</div>` : ""}
          ${this.roster.length > 6 ? `<input class="field" style="margin-top:12px;padding:9px 12px;font-size:14px" placeholder="${t("teacher.searchClass")}" value="${esc(this.search)}"
              oninput="teacher.searchClass(this.value)">` : ""}
          <ul class="student-list">${list.map((s) => `
            <li><button class="${s.id === this.selected ? "selected" : ""}" onclick="teacher.select(${s.id})">
              <div class="avatar">${esc(initials(s.full_name))}</div>
              <div class="n"><b>${esc(s.full_name)}</b><small>${esc(courseLabel(s))}</small></div>
              <span class="pts money">${money(s.available)}</span></button></li>`).join("")
            || `<p class="empty">${t("teacher.emptyClass")}</p>`}
          </ul>
          <div class="info-box" style="margin-top:14px">${icon("nfc")}<span>${t("teacher.tapHint")}</span></div>
        </div>
        <div class="box pad">
          ${student ? `
            <div class="box-head">
              <div class="row"><div class="avatar lg">${esc(initials(student.full_name))}</div>
                <div><h2 style="font-size:24px">${esc(student.full_name)}</h2><p class="sub">${esc(courseLabel(student))} · ${t("common.username")} ${esc(student.username)}</p></div></div>
              <div class="balance-mini"><small>${t("teacher.availableUpper")}</small><div class="money" style="font-size:28px">${counter("avail-" + student.id, student.available)}</div></div>
            </div>
            ${transactionPanel(student)}
            <hr class="divider">
            <div class="box-head"><h3>${t("teacher.yourRecords")}</h3>
              <button class="btn soft-red sm" onclick="teacher.remove(${student.id})">${t("teacher.removeFromClass")}</button></div>
            ${transactionList(this.selectedHistory, { withAuthor: false })}`
            : `<div class="empty" style="padding:70px 10px"><div class="ic" style="margin:0 auto 14px;width:64px;height:64px;border-radius:20px;background:var(--primary-soft);color:var(--primary)">${icon("nfc", 'style="width:30px;height:30px"')}</div>
              <b style="color:var(--ink)">${t("teacher.selectTitle")}</b><p class="sub">${t("teacher.selectSub")}</p></div>`}
        </div>
      </div></div>`);
        if (keep && exists("customConcept")) {
            field("customConcept").value = keep.c;
            field("customAmount").value = keep.a;
            field("customNote").value = keep.n;
        }
    },
    select(id) {
        this.selected = id;
        this.tab = "class";
        void this.renderClass();
    },
    async renderHistory() {
        let items = [];
        try {
            items = await api("/api/teacher/history");
        }
        catch {
            return;
        }
        const total = (category) => items.filter((x) => x.category === category && !x.reversed).reduce((a, x) => a + Math.abs(x.amount), 0);
        render("tc-history", this.header() + `
      <div class="content">
        <div class="stats">
          <div class="box stat"><div class="ic" style="background:var(--green-soft);color:var(--green)">${icon("up")}</div><div><small>${t("teacher.creditsGiven")}</small><b class="money">${counter("t-cred", total("credit"))}</b></div></div>
          <div class="box stat"><div class="ic" style="background:#fff3d6;color:#b07400">${icon("gift")}</div><div><small>${t("teacher.bonusesGiven")}</small><b class="money">${counter("t-bon", total("bonus"))}</b></div></div>
          <div class="box stat warn"><div class="ic">${icon("down")}</div><div><small>${t("teacher.debitsRecorded")}</small><b class="money">${counter("t-deb", total("debit"))}</b></div></div>
          <div class="box stat"><div class="ic">${icon("list")}</div><div><small>${t("teacher.transactions")}</small><b>${counter("t-n", items.length, false)}</b></div></div>
        </div>
        <div class="box pad">
          <div class="box-head"><div><h3>${t("teacher.historyTitle")}</h3><p class="sub">${t("teacher.historySub")}</p></div></div>
          ${transactionList(items, { withStudent: true, withAuthor: false })}
        </div>
      </div>`);
    },
    renderAdd() {
        const opts = courseOptions();
        render("tc-add", this.header() + `
      <div class="content"><div class="box pad">
        <div class="box-head"><div><h3>${t("teacher.addTitle")}</h3><p class="sub">${t("teacher.addSub")}</p></div></div>
        <div class="filter-bar">
          <input id="addSearch" class="field" placeholder="${t("teacher.searchPlaceholder")}" oninput="teacher.find()">
          <select id="addGrade" class="field" onchange="teacher.find()">${opts.grade}</select>
          <select id="addSection" class="field" onchange="teacher.find()">${opts.section}</select>
        </div>
        <div id="addCourse"></div>
        <div id="addResults"></div>
      </div></div>`);
        $("addSearch").focus();
        this.find();
    },
    find() {
        clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(async () => {
            if (!exists("addGrade"))
                return;
            const grade = field("addGrade").value;
            const section = field("addSection").value;
            let list = [];
            try {
                list = await api(`/api/students/search?q=${encodeURIComponent(field("addSearch").value)}&grade=${grade}&section=${section}`);
            }
            catch {
                return;
            }
            if (!exists("addResults"))
                return;
            const course = t("common.course", { grade, section });
            $("addCourse").innerHTML = grade && section ? `<div class="banner" style="margin-top:14px"><span>${icon("users")} ${t("teacher.wholeCourseQ", { course })}</span>
        <button class="btn sm" onclick="teacher.addCourse(${grade}, '${section}')">${t("teacher.addWholeCourse", { course })}</button></div>` : "";
            $("addResults").innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>${t("common.student")}</th><th>${t("common.courseField")}</th><th>${t("common.username")}</th><th></th></tr></thead>
        <tbody>${list.map((s) => `<tr>
          <td><div class="row" style="flex-wrap:nowrap"><div class="avatar">${esc(initials(s.full_name))}</div><b>${esc(s.full_name)}</b></div></td>
          <td>${esc(courseLabel(s))}</td><td>${esc(s.username)}</td>
          <td><div class="actions">${s.in_my_class ? `<span class="role-tag student">${t("teacher.inYourClass")}</span>`
                : `<button class="btn green sm" onclick="teacher.add(${s.id})">${icon("plus", 'style="width:15px;height:15px"')} ${t("common.add")}</button>`}</div></td></tr>`).join("")
                || `<tr><td colspan="4" class="empty">${t("teacher.noStudentsFound")}</td></tr>`}</tbody></table></div>`;
        }, 200);
    },
    async add(id, selectAfter = false) {
        try {
            await api("/api/teacher/class/add", { studentId: id });
            toast(t("teacher.added"));
            if (selectAfter)
                return this.select(id);
            if (exists("addSearch"))
                this.find();
        }
        catch (e) {
            toast(errorMessage(e), "error");
        }
    },
    async addCourse(grade, section) {
        try {
            const r = await api("/api/teacher/class/add", { grade, section });
            toast(t("teacher.courseAdded", { n: r.added, course: t("common.course", { grade, section }) }));
            this.find();
        }
        catch (e) {
            toast(errorMessage(e), "error");
        }
    },
    async remove(id) {
        if (!confirm(t("teacher.removeConfirm")))
            return;
        try {
            await api("/api/teacher/class/remove", { studentId: id });
            this.selected = null;
            toast(t("teacher.removed"), "info");
            await this.renderClass();
        }
        catch (e) {
            toast(errorMessage(e), "error");
        }
    },
    async onCard(ev) {
        if (!ev.registered)
            return toast(t("card.notRegistered"), "error");
        let student;
        try {
            student = (await api("/api/cards/" + ev.uid)).student;
        }
        catch (e) {
            return toast(errorMessage(e), "error");
        }
        if (!student || student.role !== "student")
            return toast(t("card.notStudent"), "error");
        if (!student.active)
            return toast(t("card.blocked", { name: student.full_name }), "error");
        if (student.in_my_class) {
            this.courseFilter = "";
            this.search = "";
            return this.select(student.id);
        }
        openModal(`
      <div class="row"><div class="avatar lg">${esc(initials(student.full_name))}</div>
        <div><h2>${esc(student.full_name)}</h2><p class="sub">${esc(courseLabel(student))} · ${t("teacher.notInClass")}</p></div></div>
      <div class="row" style="margin-top:22px">
        <button class="btn green" onclick="closeModal(); teacher.add(${student.id}, true)">${icon("plus")} ${t("teacher.addToClass")}</button>
        <button class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>`);
    },
};
