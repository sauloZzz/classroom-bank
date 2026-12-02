import { api, errorMessage } from "../api.js";
import { langSwitch, t } from "../i18n.js";
import { icon } from "../icons.js";
import { paintReader } from "../reader.js";
import { show } from "../session.js";
import { state } from "../state.js";
import { closeModal, hideVeil, modalOpen, openModal, render, showVeil, toast } from "../ui.js";
import { $, brandSubtitle, courseOptions, esc, exists, field, wait } from "../utils.js";
function setDisabled(id, value) {
    if (exists(id))
        $(id).disabled = value;
}
export const login = {
    render() {
        render("login", `
      <div class="login">
        <section class="login-left">
          <div class="login-top anim"><div class="plate"><div class="brand"><div class="img-emblem" aria-hidden="true"></div><div><b>${t("app.name")}</b><small>${esc(brandSubtitle())}</small></div></div></div>${langSwitch("on-dark")}</div>
          <div class="anim" style="animation-delay:.1s">
            <h1>${t("login.headline1")} <em>${t("login.headline2")}</em></h1>
            <ul class="perks">
              <li>${icon("star")} ${t("login.perk1")}</li>
              <li>${icon("piggy")} ${t("login.perk2")}</li>
              <li>${icon("book")} ${t("login.perk3")}</li>
            </ul>
          </div>
          <div class="scene anim" style="animation-delay:.2s" aria-hidden="true">
            <div class="reader-art"><div class="waves"><i></i><i></i><i></i></div><b>${t("login.readerArt")}</b></div>
            <div class="card-art"><div class="img-emblem"></div><small>${t("login.cardArt")}</small></div>
          </div>
        </section>
        <section class="login-right">
          <div class="login-form anim" style="animation-delay:.15s">
            <div class="eyebrow">${t("login.eyebrow")}</div>
            <h2>${t("login.title")}</h2>
            <p class="sub">${t("login.subtitle")}</p>
            <form onsubmit="login.signIn(event)">
              <label for="loginUser">${t("common.username")}</label>
              <input id="loginUser" class="field" autocomplete="username" required>
              <label for="loginPassword">${t("common.password")}</label>
              <input id="loginPassword" class="field" type="password" autocomplete="current-password" required>
              <button id="btnSignIn" class="btn wide">${icon("lock")} ${t("login.signIn")}</button>
            </form>
            <div class="info-box">${icon("nfc")}<div><b style="color:var(--ink)">${t("login.studentQ")}</b> ${t("login.studentHint")}</div></div>
            <div class="login-foot"><span>${esc(state.config.institution || t("app.name"))}</span><span class="reader" style="padding:4px 10px"><i class="dot reader-dot"></i><span class="reader-text"></span></span></div>
          </div>
        </section>
      </div>`);
        paintReader();
        setTimeout(() => exists("loginUser") && $("loginUser").focus(), 60);
    },
    async signIn(e) {
        e.preventDefault();
        setDisabled("btnSignIn", true);
        showVeil(t("login.verifying"), t("login.secure"));
        try {
            const [r] = await Promise.all([
                api("/api/login", { username: field("loginUser").value, password: field("loginPassword").value }),
                wait(900),
            ]);
            state.user = r.user;
            showVeil(t("login.hello", { name: r.user.full_name.split(" ")[0] }), t("login.preparing"));
            await wait(500);
            await show();
            hideVeil();
        }
        catch (err) {
            hideVeil();
            toast(errorMessage(err), "error");
            setDisabled("btnSignIn", false);
        }
    },
    onCard(ev) {
        if (ev.registered) {
            if (!ev.active)
                return toast(t("login.cardBlocked"), "error");
            if (!ev.username || !exists("loginUser"))
                return;
            if (modalOpen())
                closeModal();
            field("loginUser").value = ev.username;
            field("loginPassword").value = "";
            $("loginPassword").focus();
            return toast(t("login.typePassword", { name: ev.username }), "info");
        }
        this.openSignUp(ev.uid);
    },
    openSignUp(uid, mode = "new") {
        const opts = courseOptions("", "", false);
        const u = esc(uid);
        const tabs = `<div class="filters" style="margin:16px 0 4px">
      <button class="${mode === "new" ? "active" : ""}" onclick="login.openSignUp('${u}','new')">${t("signup.tabNew")}</button>
      <button class="${mode === "link" ? "active" : ""}" onclick="login.openSignUp('${u}','link')">${t("signup.tabLink")}</button></div>`;
        openModal(`
      <div class="row"><div class="ic" style="background:var(--primary-soft);color:var(--primary);width:52px;height:52px">${icon("card")}</div>
        <div><div class="eyebrow">${t("signup.newCard")}</div><h2>${t(mode === "new" ? "signup.titleNew" : "signup.titleLink")}</h2></div></div>
      <p class="sub">${t("signup.cardInfo", { uid: u })}</p>
      ${tabs}
      ${mode === "new" ? `
      <form onsubmit="login.signUp(event, '${u}')">
        <label>${t("common.fullName")}</label><input id="suName" class="field" required>
        <label>${t("common.courseField")}</label><div class="row"><select id="suGrade" class="field" required>${opts.grade}</select><select id="suSection" class="field" required>${opts.section}</select></div>
        <label>${t("signup.usernameLabel")}</label><input id="suUser" class="field" required pattern="[A-Za-z0-9._\\-]{3,30}"
          title="${t("signup.usernameRule")}" autocomplete="off">
        <label>${t("common.password")}</label><input id="suPassword" class="field" type="password" minlength="4" required>
        <label>${t("signup.repeatPassword")}</label><input id="suPassword2" class="field" type="password" minlength="4" required>
        <div class="row" style="margin-top:22px"><button id="btnSignUp" class="btn">${t("signup.create")}</button>
          <button type="button" class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>
      </form>` : `
      <p class="sub">${t("signup.linkHint")}</p>
      <form onsubmit="login.linkCard(event, '${u}')">
        <label>${t("common.username")}</label><input id="lkUser" class="field" required autocomplete="off">
        <label>${t("common.password")}</label><input id="lkPassword" class="field" type="password" required>
        <div class="row" style="margin-top:22px"><button id="btnLink" class="btn">${t("signup.link")}</button>
          <button type="button" class="btn grey" onclick="closeModal()">${t("common.cancel")}</button></div>
      </form>`}`);
    },
    async signUp(e, uid) {
        e.preventDefault();
        if (field("suPassword").value !== field("suPassword2").value)
            return toast(t("password.mismatch"), "error");
        setDisabled("btnSignUp", true);
        showVeil(t("signup.opening"), t("signup.linkingCard"));
        try {
            const [r] = await Promise.all([
                api("/api/register", {
                    uid, fullName: field("suName").value, grade: field("suGrade").value, section: field("suSection").value,
                    username: field("suUser").value, password: field("suPassword").value, confirm: field("suPassword2").value,
                }),
                wait(1000),
            ]);
            state.user = r.user;
            await show();
            hideVeil();
            toast(t("signup.welcome"));
        }
        catch (err) {
            hideVeil();
            toast(errorMessage(err), "error");
            setDisabled("btnSignUp", false);
        }
    },
    async linkCard(e, uid) {
        e.preventDefault();
        setDisabled("btnLink", true);
        showVeil(t("signup.linkingCard"));
        try {
            const [r] = await Promise.all([
                api("/api/link-card", { uid, username: field("lkUser").value, password: field("lkPassword").value }),
                wait(900),
            ]);
            state.user = r.user;
            await show();
            hideVeil();
            toast(t("signup.linked"));
        }
        catch (err) {
            hideVeil();
            toast(errorMessage(err), "error");
            setDisabled("btnLink", false);
        }
    },
};
