"""End-to-end test of the whole app in a real browser (Playwright + Chromium).

It starts server.py on a temporary database, simulates NFC card taps through
/api/simulate-tap and walks through the student, teacher and admin flows.
Run it once per interface language:

    pip install playwright && playwright install chromium
    npm run build
    python tests/e2e_test.py --lang es
    python tests/e2e_test.py --lang en --shots screenshots/

Exit code 0 means every check passed.
"""
import argparse
import asyncio
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765
BASE = f"http://127.0.0.1:{PORT}"
CARD = "047636AB822681"
# A translation key shown as text means a missing translation.
KEY_LEAK = re.compile(r"\b(common|admin|student|teacher|tx|login|signup|audit|cat|role|reader|session|password|filter|notif|lessonCat)\.[a-z]\w+")

CSV = "full_name;username;grade;section;password\nLuis Pérez;luis;7;B;\nSofía Martínez;sofia;7;B;sofi1\nMateo López;mateo;9;A;\n"

TEXT = {
    "es": {"admin": "Administración del Banco", "goal": "Salida pedagógica", "lesson": "Mi primer ahorro",
           "body": "Ahorrar es guardar una parte de lo que ganas para después.\n\nEmpieza con poco y ahorra cada semana.",
           "bonus": "Lideró la campaña de reciclaje del curso", "debit": "Llegó 15 minutos tarde",
           "reason": "Se registró por error, era otro estudiante", "home": "Hola, Ana"},
    "en": {"admin": "Bank administration", "goal": "School field trip", "lesson": "My first savings",
           "body": "Saving means keeping part of what you earn for later.\n\nStart small and save every week.",
           "bonus": "Led the class recycling campaign", "debit": "Arrived 15 minutes late",
           "reason": "Recorded by mistake, it was another student", "home": "Hi, Ana"},
}

errors: list[str] = []
checks = 0


def check(condition: bool, message: str) -> None:
    global checks
    checks += 1
    if not condition:
        errors.append("CHECK FAILED: " + message)


def tap(uid: str) -> None:
    req = urllib.request.Request(BASE + "/api/simulate-tap", data=json.dumps({"uid": uid}).encode(),
                                 headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req).read()


def start_server(db_path: str, LANG: str) -> subprocess.Popen:
    env = dict(os.environ, BANK_PORT=str(PORT), BANK_DB=db_path, BANK_NO_BROWSER="1", BANK_LANG=LANG)
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "server.py")], env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            urllib.request.urlopen(BASE + "/api/config").read()
            return proc
        except OSError:
            time.sleep(0.2)
    proc.kill()
    raise RuntimeError("server.py did not start")


async def run(lang: str, shots: str | None) -> None:
    txt = TEXT[lang]
    csv_path = os.path.join(tempfile.mkdtemp(), "students.csv")
    with open(csv_path, "w", encoding="utf-8") as f:
        f.write(CSV)

    async with async_playwright() as p:
        chrome = "/usr/bin/google-chrome"
        browser = await p.chromium.launch(executable_path=chrome if os.path.exists(chrome) else None)

        async def page(name: str):
            ctx = await browser.new_context(viewport={"width": 1366, "height": 900})
            await ctx.add_init_script(f"localStorage.setItem('classroom-bank-lang', '{lang}')")
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
            pg.on("console", lambda m: m.type == "error" and "401" not in m.text and errors.append(f"{name} console: {m.text}"))
            pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            await pg.goto(BASE)
            await pg.wait_for_timeout(2800)
            return pg

        async def shot(pg, name: str, full: bool = False):
            body = await pg.inner_text("body")
            leak = KEY_LEAK.search(body)
            check(leak is None, f"untranslated key on {name}: {leak.group(0) if leak else ''}")
            check(re.search(r"\{\w+\}", body) is None, f"unfilled placeholder on {name}")
            if shots:
                await pg.screenshot(path=os.path.join(shots, f"{lang}_{name}.png"), full_page=full)

        async def sign_in(pg, user: str, password: str):
            await pg.fill("#loginUser", user)
            await pg.fill("#loginPassword", password)
            await pg.click("#btnSignIn")
            await pg.wait_for_timeout(2300)

        async def tab(pg, owner: str, tab_id: str):
            await pg.click(f".tabs button[onclick=\"{owner}.go('{tab_id}')\"]")
            await pg.wait_for_timeout(700)

        submit = "#modalContent form button:not([type=button])"

        # ---- Student signs up by tapping a new card ----
        kiosk = await page("student")
        await shot(kiosk, "00_login")
        tap(CARD)
        await kiosk.wait_for_timeout(800)
        await kiosk.fill("#suName", "Ana Gómez")
        await kiosk.select_option("#suGrade", "7")
        await kiosk.select_option("#suSection", "B")
        await kiosk.fill("#suUser", "ana")
        await kiosk.fill("#suPassword", "1234")
        await kiosk.fill("#suPassword2", "1234")
        await kiosk.click("#btnSignUp")
        await kiosk.wait_for_timeout(2500)
        check(txt["home"] in await kiosk.inner_text("body"), "student home greeting")
        await tab(kiosk, "student", "learn")
        check(await kiosk.locator(".lesson").count() == 3, "3 sample lessons seeded in the interface language")
        await tab(kiosk, "student", "home")
        await shot(kiosk, "01_student_home_empty")

        # ---- Admin: import students, register a teacher, publish a lesson ----
        adm = await page("admin")
        await sign_in(adm, "admin", "admin123")
        check(txt["admin"] in await adm.inner_text("body"), "admin title")
        await tab(adm, "admin", "users")
        await adm.click("button[onclick=\"admin.importDialog()\"]")
        await adm.set_input_files("#csvFile", csv_path)
        await adm.wait_for_timeout(500)
        await adm.click("#btnImport")
        await adm.wait_for_timeout(900)
        await shot(adm, "02_admin_import")
        await adm.keyboard.press("Escape")
        await adm.wait_for_timeout(300)
        await adm.click("button[onclick=\"admin.newUser()\"]")
        await adm.select_option("#nuRole", "teacher")
        await adm.fill("#nuName", "Marta Ruiz")
        await adm.fill("#nuUser", "marta")
        await adm.fill("#nuPassword", "prof1")
        await adm.click(submit)
        await adm.wait_for_timeout(900)
        check(await adm.locator("#usersTable tbody tr").count() == 6, "6 users after import + teacher")
        await tab(adm, "admin", "learning")
        await adm.click("button[onclick=\"admin.lessonForm(0)\"]")
        await adm.fill("#lsTitle", txt["lesson"])
        await adm.select_option("#lsCategory", "saving")
        await adm.fill("#lsBody", txt["body"])
        await adm.fill("#lsReward", "500")
        await adm.click(submit)
        await adm.wait_for_timeout(800)

        # ---- Teacher: add a whole class, record a credit, a bonus and a debit ----
        tch = await page("teacher")
        await sign_in(tch, "marta", "prof1")
        await tab(tch, "teacher", "add")
        await tch.select_option("#addGrade", "7")
        await tch.select_option("#addSection", "B")
        await tch.wait_for_timeout(800)
        await tch.click("button[onclick^=\"teacher.addCourse\"]")
        await tch.wait_for_timeout(800)
        await shot(tch, "03_teacher_add")
        await tab(tch, "teacher", "class")
        check(await tch.locator(".student-list li").count() == 3, "3 students in class 7B")
        tap(CARD)
        await tch.wait_for_timeout(1300)
        await tch.click(".concept.credit >> nth=0")
        await tch.wait_for_timeout(1000)
        await tch.click(".concept.bonus >> nth=1")
        await tch.wait_for_timeout(500)
        await shot(tch, "04_teacher_bonus_dialog")
        await tch.fill("#txNote", txt["bonus"])
        await tch.click("#btnApply")
        await tch.wait_for_timeout(1200)
        await tch.click(".concept.debit >> nth=0")
        await tch.wait_for_timeout(400)
        await tch.fill("#txNote", txt["debit"])
        await tch.click("#btnApply")
        await tch.wait_for_timeout(1200)
        await shot(tch, "05_teacher_class", True)
        await tab(tch, "teacher", "history")
        await shot(tch, "05b_teacher_history")

        # ---- Student: goal, deposit, lesson ----
        await kiosk.wait_for_timeout(800)
        await shot(kiosk, "06_student_home")
        await tab(kiosk, "student", "goals")
        await kiosk.click("button[onclick=\"student.goalForm()\"] >> nth=0")
        await kiosk.fill("#goalName", txt["goal"])
        await kiosk.fill("#goalTarget", "10000")
        await kiosk.fill("#goalDate", "2027-03-15")
        await kiosk.click(submit)
        await kiosk.wait_for_timeout(900)
        await kiosk.click("button[onclick$=\", true)\"][onclick^=\"student.move\"] >> nth=0")
        await kiosk.fill("#moveAmount", "3000")
        await kiosk.click("#btnMove")
        await kiosk.wait_for_timeout(1000)
        check(txt["goal"] in await kiosk.inner_text("body"), "goal visible")
        await shot(kiosk, "07_student_goals", True)
        for t_id, name in [("savings", "08_student_savings"), ("account", "09_student_account")]:
            await tab(kiosk, "student", t_id)
            await shot(kiosk, name, True)
        await tab(kiosk, "student", "learn")
        await kiosk.click(f".lesson:has-text(\"{txt['lesson']}\")")
        await kiosk.wait_for_timeout(400)
        await kiosk.click("#btnComplete")
        await kiosk.wait_for_timeout(1000)
        await tab(kiosk, "student", "transactions")
        check(await kiosk.locator(".txs li").count() == 5, "5 student transactions (credit, bonus, debit, deposit, lesson)")
        await shot(kiosk, "10_student_transactions", True)

        # ---- Admin: correct a transaction, reports, audit, account ----
        # The admin screen also reacted to the card tap and opened Ana's account.
        check(await adm.locator("#modalContent[data-account]").count() == 1, "card tap opens the account on the admin screen")
        await adm.keyboard.press("Escape")
        await adm.wait_for_timeout(400)
        await tab(adm, "admin", "transactions")
        await adm.click("#txTable button[onclick^=\"admin.reverse\"] >> nth=0")
        await adm.fill("#reverseReason", txt["reason"])
        await adm.click("#btnReverse")
        await adm.wait_for_timeout(1100)
        check(await adm.locator("#txTable tr.inactive").count() == 1, "one reversed transaction")
        await shot(adm, "11_admin_transactions", True)
        for t_id, name in [("reports", "12_admin_reports"), ("summary", "13_admin_summary"), ("audit", "14_admin_audit"), ("concepts", "15_admin_concepts")]:
            await tab(adm, "admin", t_id)
            await adm.wait_for_timeout(300)
            await shot(adm, name, t_id == "summary")
        check(await adm.locator("table tbody tr").count() >= 6, "audit entries")
        await tab(adm, "admin", "users")
        await adm.click("#usersTable button[onclick^=\"admin.viewAccount\"] >> nth=0")
        await adm.wait_for_timeout(900)
        await shot(adm, "16_admin_account")
        await adm.keyboard.press("Escape")
        await adm.wait_for_timeout(400)

        # ---- Switching language on the fly ----
        other = "en" if lang == "es" else "es"
        await adm.click(f"#headerLang button[onclick=\"setLanguage('{other}')\"]")
        await adm.wait_for_timeout(900)
        check(TEXT[other]["admin"] in await adm.inner_text("body"), "language switch re-renders the view")
        await shot(adm, "17_admin_switched_language")

        await browser.close()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--lang", choices=["es", "en"], default="es")
    parser.add_argument("--shots", help="folder for screenshots")
    args = parser.parse_args()
    if args.shots:
        os.makedirs(args.shots, exist_ok=True)
    db = os.path.join(tempfile.mkdtemp(), "test.db")
    server = start_server(db, args.lang)
    try:
        asyncio.run(run(args.lang, args.shots))
    finally:
        server.terminate()
    print(f"[{args.lang}] {checks} checks, {len(errors)} problems")
    for e in errors:
        print("  -", e)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
