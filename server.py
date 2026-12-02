"""
Classroom Bank
==============
An NFC-card bank for economics and financial-education classes. It runs on a
single PC with no internet, using low-cost, easy-to-find hardware:
  - listens to a USB NFC card reader (any PC/SC reader, e.g. ACS ACR1552U / ACR122U),
  - stores everything in a SQLite file (classroombank.db),
  - serves the web app (public/ folder) at http://localhost:8000.

Students earn class money (integers, in the local currency) for meeting duties,
attendance and behavior, keep an available balance and save it in goal "boxes".

Roles:
  - student: signs up by tapping their card; sees their account, saves, sets goals, reads financial lessons.
  - teacher: created by an admin; manages a class and records credits, bonuses and debits.
  - admin:   full control: users, courses, concepts, reports, audited corrections and lessons.

Run:       python server.py   (or start.sh / start.bat)
Requires:  pip install pyscard
"""
import csv
import hashlib
import hmac
import io
import json
import os
import queue
import re
import secrets
import sqlite3
import sys
import threading
import time
import webbrowser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

# ============================ Settings ============================
PORT = int(os.environ.get("BANK_PORT", "8000"))
LOCAL_ONLY = True                # False = reachable from other computers on the network (http://IP:8000)
ADMIN_USERNAME = "admin"         # initial administrator (created only if there is no admin yet)
ADMIN_PASSWORD = "admin123"      # change it after the first login!
OPEN_BROWSER = os.environ.get("BANK_NO_BROWSER") != "1"
SAME_CARD_COOLDOWN = 2.0         # seconds to ignore repeated taps of the same card
SESSION_SECONDS = 12 * 3600
SIGNUP_WINDOW_MINUTES = 10       # time to finish signing up after tapping a new card
GRADES = [6, 7, 8, 9, 10, 11]
SECTIONS = ["A", "B", "C"]
IMPORT_DEFAULT_PASSWORD = "1234" # initial password for imported students without one
MAX_AMOUNT = 10_000_000
DEFAULT_LANG = os.environ.get("BANK_LANG", "es")            # "es" or "en": server messages and the sample data created on first run
INSTITUTION_NAME = ""            # optional: your school's name, shown on the splash and sign-in screens
# ==================================================================

try:
    sys.stdout.reconfigure(errors="replace")
except Exception:
    pass

if getattr(sys, "frozen", False):  # packaged as .exe with PyInstaller
    RESOURCES_DIR = getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    DATA_DIR = os.path.dirname(sys.executable)
else:
    RESOURCES_DIR = DATA_DIR = os.path.dirname(os.path.abspath(__file__))

PUBLIC_DIR = os.path.join(RESOURCES_DIR, "public")  # index.html, styles.css and js/ (compiled from src/ with TypeScript)
DB_PATH = os.environ.get("BANK_DB") or os.path.join(DATA_DIR, "classroombank.db")

ROLES = ("student", "teacher", "admin")
CONCEPT_CATEGORIES = ("credit", "bonus", "debit")
LESSON_CATEGORIES = ("saving", "budget", "consumption", "security", "tip", "challenge")
CORRECTABLE = ("credit", "bonus", "debit", "challenge")

# ========================= Messages (ES / EN) =========================
MESSAGES = {
    "es": {
        "not_found": "No encontrado",
        "invalid_json": "JSON inválido",
        "too_large": "Petición demasiado grande",
        "invalid_param": "Parámetro inválido",
        "session_expired": "Tu sesión terminó. Vuelve a iniciar sesión.",
        "no_session": "Sin sesión",
        "forbidden": "No tienes permiso para esto",
        "local_only": "Solo disponible en este PC",
        "invalid_uid": "Tarjeta inválida",
        "username_rule": "El usuario debe tener de 3 a 30 caracteres: letras, números, punto, guion o guion bajo",
        "password_rule": "La contraseña debe tener al menos 4 caracteres",
        "required": "Escribe {field}",
        "amount_required": "Escribe {field} (mayor que $0)",
        "amount_too_large": "El monto es demasiado grande",
        "invalid_grade": "Grado inválido",
        "course_rule": "El curso debe ser de {first}.º a {last}.º, grupo {sections}",
        "course_required": "Elige el grado y el grupo",
        "student_not_found": "Estudiante no encontrado",
        "account_blocked_student": "La cuenta de este estudiante está bloqueada",
        "concept_not_found": "Concepto no encontrado",
        "note_required_bonus": "Escribe una observación que justifique el bono",
        "note_required_debit": "Escribe una observación que justifique el débito",
        "insufficient_funds": "Saldo insuficiente: {name} tiene {amount} disponibles",
        "goal_not_found": "Meta de ahorro no encontrada",
        "only_available": "Solo tienes {amount} disponibles",
        "goal_only_has": "La caja solo tiene {amount}",
        "max_goals": "Puedes tener máximo 6 metas de ahorro abiertas",
        "lesson_not_found": "Contenido no encontrado",
        "lesson_already_done": "Ya completaste este contenido",
        "not_in_class": "Ese estudiante no está en tu clase",
        "invalid_role": "Rol inválido",
        "username_taken": "Ese nombre de usuario ya existe",
        "username_taken_choose": "Ese nombre de usuario ya existe. Elige otro.",
        "user_not_found": "Usuario no encontrado",
        "cannot_delete_self": "No puedes eliminar tu propia cuenta",
        "keep_one_admin": "Debe quedar al menos un administrador",
        "keep_one_active_admin": "Debe quedar al menos un administrador activo",
        "has_transactions": "Esta cuenta tiene movimientos: por auditoría no se puede eliminar. Bloquéala en su lugar.",
        "too_many_attempts": "Demasiados intentos. Espera 30 segundos.",
        "bad_credentials": "Usuario o contraseña incorrectos",
        "account_blocked": "Tu cuenta está bloqueada. Habla con el administrador.",
        "tap_again": "Pasa de nuevo tu tarjeta por el lector",
        "card_registered": "Esta tarjeta ya está registrada",
        "passwords_mismatch": "Las contraseñas no coinciden",
        "wrong_current_password": "La contraseña actual no es correcta",
        "only_students_cards": "Solo los estudiantes tienen tarjeta",
        "already_has_card": "Tu cuenta ya tiene una tarjeta. Pide al administrador que la cambie.",
        "card_taken": "Esa tarjeta ya pertenece a otro estudiante",
        "reason_required": "Escribe el motivo de la corrección (queda en la auditoría)",
        "transaction_not_found": "Movimiento no encontrado",
        "not_correctable": "Solo se corrigen créditos, bonos, débitos y retos",
        "already_reversed": "Este movimiento ya fue corregido",
        "reverse_insufficient": "El estudiante solo tiene {amount} disponibles; primero debe retirar de su ahorro",
        "invalid_category": "Categoría inválida",
        "body_required": "Escribe el contenido",
        "no_rows": "El archivo no tiene filas",
        "too_many_rows": "Máximo 2000 estudiantes por archivo",
        "row_error": "Fila {row}: {error}",
        "row_username_taken": "Fila {row}: el usuario «{username}» ya existe",
        "no_changes": "No hay cambios",
        "cannot_block_self": "No puedes bloquear tu propia cuenta",
        "cannot_change_own_role": "No puedes cambiar tu propio rol",
        "student_has_balance": "Este estudiante tiene saldo: no se puede cambiar su rol",
        "missing_index": "No se encontró public/index.html junto a server.py",
        "f_full_name": "el nombre completo", "f_concept": "el concepto", "f_goal_name": "el nombre de tu meta",
        "f_goal_amount": "el valor de tu meta", "f_amount": "el monto", "f_value": "el valor", "f_title": "el título",
        "csv_headers": ["N.º", "Fecha", "Estudiante", "Usuario", "Curso", "Tipo", "Concepto", "Observación", "Valor (COP)", "Registrado por", "Estado"],
        "csv_categories": {"credit": "Crédito", "bonus": "Bono", "debit": "Débito", "reversal": "Corrección", "deposit": "Aporte a ahorro",
                           "withdrawal": "Retiro de ahorro", "challenge": "Reto educativo"},
        "csv_reversed": "Corregido", "csv_reverses": "Corrige #{id}", "csv_file": "banco_del_aula_movimientos",
    },
    "en": {
        "not_found": "Not found",
        "invalid_json": "Invalid JSON",
        "too_large": "Request too large",
        "invalid_param": "Invalid parameter",
        "session_expired": "Your session ended. Please sign in again.",
        "no_session": "No session",
        "forbidden": "You don't have permission to do this",
        "local_only": "Only available on this PC",
        "invalid_uid": "Invalid card",
        "username_rule": "Usernames must be 3 to 30 characters: letters, numbers, dot, hyphen or underscore",
        "password_rule": "Passwords must be at least 4 characters",
        "required": "Enter {field}",
        "amount_required": "Enter {field} (greater than $0)",
        "amount_too_large": "The amount is too large",
        "invalid_grade": "Invalid grade",
        "course_rule": "The course must be grade {first} to {last}, section {sections}",
        "course_required": "Choose the grade and section",
        "student_not_found": "Student not found",
        "account_blocked_student": "This student's account is blocked",
        "concept_not_found": "Concept not found",
        "note_required_bonus": "Write a note that justifies the bonus",
        "note_required_debit": "Write a note that justifies the debit",
        "insufficient_funds": "Insufficient balance: {name} has {amount} available",
        "goal_not_found": "Savings goal not found",
        "only_available": "You only have {amount} available",
        "goal_only_has": "This goal only has {amount}",
        "max_goals": "You can have at most 6 open savings goals",
        "lesson_not_found": "Lesson not found",
        "lesson_already_done": "You already completed this lesson",
        "not_in_class": "That student is not in your class",
        "invalid_role": "Invalid role",
        "username_taken": "That username already exists",
        "username_taken_choose": "That username already exists. Choose another one.",
        "user_not_found": "User not found",
        "cannot_delete_self": "You can't delete your own account",
        "keep_one_admin": "There must be at least one administrator",
        "keep_one_active_admin": "There must be at least one active administrator",
        "has_transactions": "This account has transactions: for auditing it can't be deleted. Block it instead.",
        "too_many_attempts": "Too many attempts. Wait 30 seconds.",
        "bad_credentials": "Wrong username or password",
        "account_blocked": "Your account is blocked. Talk to the administrator.",
        "tap_again": "Tap your card on the reader again",
        "card_registered": "This card is already registered",
        "passwords_mismatch": "Passwords don't match",
        "wrong_current_password": "The current password is not correct",
        "only_students_cards": "Only students have cards",
        "already_has_card": "Your account already has a card. Ask the administrator to change it.",
        "card_taken": "That card already belongs to another student",
        "reason_required": "Write the reason for the correction (it goes to the audit log)",
        "transaction_not_found": "Transaction not found",
        "not_correctable": "Only credits, bonuses, debits and challenges can be corrected",
        "already_reversed": "This transaction was already corrected",
        "reverse_insufficient": "The student only has {amount} available; they must withdraw from savings first",
        "invalid_category": "Invalid category",
        "body_required": "Write the content",
        "no_rows": "The file has no rows",
        "too_many_rows": "At most 2000 students per file",
        "row_error": "Row {row}: {error}",
        "row_username_taken": "Row {row}: username “{username}” already exists",
        "no_changes": "No changes",
        "cannot_block_self": "You can't block your own account",
        "cannot_change_own_role": "You can't change your own role",
        "student_has_balance": "This student has a balance: their role can't be changed",
        "missing_index": "public/index.html was not found next to server.py",
        "f_full_name": "the full name", "f_concept": "the concept", "f_goal_name": "your goal's name",
        "f_goal_amount": "your goal's amount", "f_amount": "the amount", "f_value": "the value", "f_title": "the title",
        "csv_headers": ["No.", "Date", "Student", "Username", "Course", "Type", "Concept", "Note", "Amount (COP)", "Recorded by", "Status"],
        "csv_categories": {"credit": "Credit", "bonus": "Bonus", "debit": "Debit", "reversal": "Correction", "deposit": "Savings deposit",
                           "withdrawal": "Savings withdrawal", "challenge": "Financial challenge"},
        "csv_reversed": "Corrected", "csv_reverses": "Corrects #{id}", "csv_file": "classroom_bank_transactions",
    },
}


class ApiError(Exception):
    """Error returned to the client. The message is a key in MESSAGES, translated per request."""

    def __init__(self, key, status=400, **params):
        super().__init__(key)
        self.key, self.status, self.params = key, status, params

    def text(self, lang):
        table = MESSAGES.get(lang, MESSAGES[DEFAULT_LANG])
        params = {k: (table.get(v, v) if isinstance(v, str) and v.startswith("f_") else v) for k, v in self.params.items()}
        return str(table.get(self.key, self.key)).format(**params)


def money(n):
    return "$" + f"{abs(int(n)):,}".replace(",", ".")


# ============================ Database ============================
db_lock = threading.Lock()

SCHEMA = """
create table if not exists users (
    id                 integer primary key autoincrement,
    username           text not null unique collate nocase,
    full_name          text not null,
    role               text not null check (role in ('student', 'teacher', 'admin')),
    password_hash      text not null,
    card_uid           text unique,
    grade              integer,
    section            text,
    active             integer not null default 1,
    notifications_seen text not null default '',
    created_at         text not null default (datetime('now', 'localtime'))
);
create table if not exists class_members (
    teacher_id integer not null references users(id) on delete cascade,
    student_id integer not null references users(id) on delete cascade,
    added_at   text not null default (datetime('now', 'localtime')),
    primary key (teacher_id, student_id)
);
create table if not exists concepts (
    id          integer primary key autoincrement,
    name        text not null,
    category    text not null check (category in ('credit', 'bonus', 'debit')),
    amount      integer not null check (amount > 0),
    description text not null default '',
    active      integer not null default 1
);
create table if not exists goals (
    id          integer primary key autoincrement,
    student_id  integer not null references users(id) on delete cascade,
    name        text not null,
    target      integer not null check (target > 0),
    target_date text,
    closed      integer not null default 0,
    created_at  text not null default (datetime('now', 'localtime'))
);
-- Ledger. Nothing is ever deleted: mistakes are fixed with a reversal.
-- account 'available' = student's balance; account 'goal' = a savings goal (goal_id).
create table if not exists transactions (
    id          integer primary key autoincrement,
    student_id  integer not null references users(id) on delete cascade,
    account     text not null default 'available' check (account in ('available', 'goal')),
    goal_id     integer references goals(id),
    category    text not null check (category in ('credit','bonus','debit','deposit','withdrawal','reversal','challenge')),
    concept_id  integer references concepts(id) on delete set null,
    concept     text not null,
    note        text not null default '',
    amount      integer not null check (amount <> 0),
    author_id   integer references users(id) on delete set null,
    author_name text not null,
    reverses_id integer references transactions(id),
    reversed    integer not null default 0,
    created_at  text not null default (datetime('now', 'localtime'))
);
create table if not exists lessons (
    id         integer primary key autoincrement,
    title      text not null,
    category   text not null default 'tip',
    body       text not null,
    reward     integer not null default 0 check (reward >= 0),
    active     integer not null default 1,
    created_at text not null default (datetime('now', 'localtime'))
);
create table if not exists lesson_completions (
    lesson_id  integer not null references lessons(id) on delete cascade,
    student_id integer not null references users(id) on delete cascade,
    created_at text not null default (datetime('now', 'localtime')),
    primary key (lesson_id, student_id)
);
-- action is a code (e.g. 'user.create'); details is JSON. The web app translates both.
create table if not exists audit_log (
    id         integer primary key autoincrement,
    user_id    integer,
    user_name  text not null,
    action     text not null,
    details    text not null default '{}',
    created_at text not null default (datetime('now', 'localtime'))
);
create table if not exists sessions (
    token      text primary key,
    user_id    integer not null references users(id) on delete cascade,
    expires_at real not null
);
create index if not exists idx_tx_student on transactions(student_id, account);
create index if not exists idx_tx_author on transactions(author_id);
create index if not exists idx_tx_date on transactions(created_at);
"""

# Sample data created on the first run, in DEFAULT_LANG. Teachers and admins adapt it
# to their own class rules from the "Concepts" and "Education" tabs.
SEED_CONCEPTS = {
    "es": [
        ("Asistencia puntual", "credit", 1000, "Llegó a tiempo a la clase."),
        ("Tarea completa", "credit", 2000, "Entregó su trabajo completo y a tiempo."),
        ("Participación en clase", "credit", 1000, "Participó de forma activa y respetuosa."),
        ("Trabajo en equipo", "credit", 1000, "Colaboró con sus compañeros."),
        ("Cuidado de materiales", "credit", 1000, "Trajo y cuidó sus materiales."),
        ("Bono de progreso", "bonus", 5000, "Mejoró de forma notable y sostenida."),
        ("Bono de liderazgo", "bonus", 5000, "Lideró a su grupo de forma positiva."),
        ("Bono de proyecto destacado", "bonus", 5000, "Presentó un proyecto sobresaliente."),
        ("Llegada tarde", "debit", 1000, "Llegó tarde sin justificación."),
        ("Tarea sin entregar", "debit", 1000, "No entregó su trabajo."),
        ("Falta de materiales", "debit", 1000, "No trajo los materiales requeridos."),
        ("Reposición de tarjeta", "debit", 3000, "Costo por reponer una tarjeta perdida o dañada."),
    ],
    "en": [
        ("On-time attendance", "credit", 1000, "Arrived to class on time."),
        ("Homework complete", "credit", 2000, "Handed in complete work on time."),
        ("Class participation", "credit", 1000, "Took part actively and respectfully."),
        ("Teamwork", "credit", 1000, "Worked well with classmates."),
        ("Care of materials", "credit", 1000, "Brought and looked after their materials."),
        ("Progress bonus", "bonus", 5000, "Showed clear, sustained improvement."),
        ("Leadership bonus", "bonus", 5000, "Led their group in a positive way."),
        ("Outstanding project bonus", "bonus", 5000, "Presented an outstanding project."),
        ("Late arrival", "debit", 1000, "Arrived late without a reason."),
        ("Missing homework", "debit", 1000, "Did not hand in their work."),
        ("Missing materials", "debit", 1000, "Did not bring the required materials."),
        ("Card replacement", "debit", 3000, "Cost of replacing a lost or damaged card."),
    ],
}

SEED_LESSONS = {
    "es": [
        ("Necesidades y deseos", "consumption", 0,
         "Una necesidad es algo que requieres para vivir y estudiar: comida, transporte, útiles. "
         "Un deseo es algo que te gustaría tener, pero puedes esperar.\n\n"
         "Antes de gastar pregúntate: ¿lo necesito o lo quiero? ¿Puedo esperar una semana? "
         "Si después de esperar todavía lo quieres, planea cómo pagarlo sin quedarte sin lo necesario."),
        ("¿Qué es un presupuesto?", "budget", 0,
         "Un presupuesto es un plan para tu dinero.\n\n"
         "1. Anota cuánto recibes.\n2. Separa primero lo que vas a ahorrar.\n"
         "3. Reparte el resto entre lo necesario y lo que quieres.\n4. Al final de la semana, compara lo planeado con lo que pasó."),
        ("Reto: ahorra durante 4 semanas", "challenge", 2000,
         "Crea una meta en la pestaña Metas y aporta algo cada semana durante 4 semanas seguidas. "
         "Cuando lo logres, marca el reto como cumplido y gana la recompensa."),
    ],
    "en": [
        ("Needs and wants", "consumption", 0,
         "A need is something you require to live and study: food, transport, school supplies. "
         "A want is something you would like to have, but can wait for.\n\n"
         "Before spending, ask yourself: do I need it or want it? Can I wait a week? "
         "If you still want it after waiting, plan how to pay for it without giving up what you need."),
        ("What is a budget?", "budget", 0,
         "A budget is a plan for your money.\n\n"
         "1. Write down how much you get.\n2. Set aside what you will save first.\n"
         "3. Split the rest between needs and wants.\n4. At the end of the week, compare your plan with what happened."),
        ("Challenge: save for 4 weeks", "challenge", 2000,
         "Create a goal in the Goals tab and add something every week for 4 weeks in a row. "
         "When you make it, mark the challenge as done and earn the reward."),
    ],
}


def connect():
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("pragma foreign_keys = on")
    return con


def query(sql, params=(), one=False):
    with connect() as con:
        rows = [dict(r) for r in con.execute(sql, params).fetchall()]
    return (rows[0] if rows else None) if one else rows


def execute(sql, params=()):
    with db_lock, connect() as con:
        return con.execute(sql, params).lastrowid


def audit(actor, action, **details):
    execute("insert into audit_log (user_id, user_name, action, details) values (?, ?, ?, ?)",
            (actor["id"] if actor else None, actor["full_name"] if actor else "System", action,
             json.dumps(details, ensure_ascii=False)[:2000]))


# --------------------------- Passwords ---------------------------
def hash_password(password):
    salt = secrets.token_bytes(16)
    iterations = 200_000
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2${iterations}${salt.hex()}${digest.hex()}"


def check_password(password, stored):
    try:
        _, iterations, salt, digest = stored.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), int(iterations))
        return hmac.compare_digest(calc.hex(), digest)
    except Exception:
        return False


def init_db():
    with db_lock, connect() as con:
        con.executescript(SCHEMA)
        if con.execute("select count(*) from concepts").fetchone()[0] == 0:
            con.executemany("insert into concepts (name, category, amount, description) values (?, ?, ?, ?)",
                            SEED_CONCEPTS.get(DEFAULT_LANG, SEED_CONCEPTS["en"]))
            con.executemany("insert into lessons (title, category, reward, body) values (?, ?, ?, ?)",
                            SEED_LESSONS.get(DEFAULT_LANG, SEED_LESSONS["en"]))
        if con.execute("select count(*) from users where role = 'admin'").fetchone()[0] == 0:
            con.execute("insert into users (username, full_name, role, password_hash) values (?, ?, 'admin', ?)",
                        (ADMIN_USERNAME, "Administrador" if DEFAULT_LANG == "es" else "Administrator", hash_password(ADMIN_PASSWORD)))
            print(f"Initial administrator created -> username: {ADMIN_USERNAME}  password: {ADMIN_PASSWORD}")
            print("Change it after signing in!")
        con.execute("delete from sessions where expires_at < ?", (time.time(),))


# --------------------------- Balances ---------------------------
AVAILABLE = "coalesce((select sum(t.amount) from transactions t where t.student_id = u.id and t.account = 'available'), 0)"
SAVED = "coalesce((select sum(t.amount) from transactions t where t.student_id = u.id and t.account = 'goal'), 0)"
USER_FIELDS = "u.id, u.username, u.full_name, u.role, u.grade, u.section, u.card_uid, u.active, u.created_at"
USER_WITH_BALANCE = f"{USER_FIELDS}, {AVAILABLE} as available, {SAVED} as saved"


def user_by_id(user_id):
    return query(f"select {USER_WITH_BALANCE} from users u where u.id = ?", (user_id,), one=True)


def available_balance(con, student_id):
    return con.execute("select coalesce(sum(amount), 0) from transactions where student_id = ? and account = 'available'",
                       (student_id,)).fetchone()[0]


def goal_balance(con, goal_id):
    return con.execute("select coalesce(sum(amount), 0) from transactions where goal_id = ? and account = 'goal'",
                       (goal_id,)).fetchone()[0]


def in_class(teacher_id, student_id):
    return query("select 1 as x from class_members where teacher_id = ? and student_id = ?", (teacher_id, student_id), one=True) is not None


def goals_of(student_id, include_closed=False):
    closed = "" if include_closed else "and g.closed = 0"
    return query(
        "select g.id, g.name, g.target, g.target_date, g.closed, g.created_at, "
        "coalesce((select sum(t.amount) from transactions t where t.goal_id = g.id and t.account = 'goal'), 0) as balance "
        f"from goals g where g.student_id = ? {closed} order by g.closed, g.id", (student_id,))


# --------------------------- Validation ---------------------------
def normalize_uid(value):
    uid = re.sub(r"[^0-9A-F]", "", str(value or "").upper())
    return uid if 8 <= len(uid) <= 20 else None


def valid_username(username):
    username = str(username or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9._-]{3,30}", username):
        raise ApiError("username_rule")
    return username


def valid_password(password):
    password = str(password or "")
    if len(password) < 4:
        raise ApiError("password_rule")
    return password


def valid_text(value, field="f_full_name", max_len=80):
    value = str(value or "").strip()
    if len(value) < 2:
        raise ApiError("required", field=field)
    return value[:max_len]


def valid_amount(value, field="f_amount"):
    try:
        amount = int(re.sub(r"[^\d]", "", str(value)) or 0)
    except ValueError:
        amount = 0
    if amount <= 0:
        raise ApiError("amount_required", field=field)
    if amount > MAX_AMOUNT:
        raise ApiError("amount_too_large")
    return amount


def valid_course(grade, section, required=False):
    if grade in (None, "") and section in (None, ""):
        if required:
            raise ApiError("course_required")
        return None, None
    try:
        grade = int(grade)
    except (TypeError, ValueError):
        raise ApiError("invalid_grade")
    section = str(section or "").strip().upper()
    if grade not in GRADES or section not in SECTIONS:
        raise ApiError("course_rule", first=GRADES[0], last=GRADES[-1], sections=", ".join(SECTIONS))
    return grade, section


# ===================== Live events (Server-Sent Events) =====================
clients = set()
clients_lock = threading.Lock()


def broadcast(event):
    data = json.dumps(event, ensure_ascii=False)
    with clients_lock:
        for q in list(clients):
            try:
                q.put_nowait(data)
            except queue.Full:
                pass


# ============================ NFC reader ============================
reader_state = {"connected": False, "name": None, "error": None}
last_tap = {"uid": None, "at": 0.0}
recent_taps = {}  # uid -> time it was read (allows signing up with that card)


def handle_tap(uid):
    now = time.time()
    if uid == last_tap["uid"] and now - last_tap["at"] < SAME_CARD_COOLDOWN:
        return
    last_tap.update(uid=uid, at=now)
    recent_taps[uid] = now
    for old in [k for k, t in recent_taps.items() if now - t > SIGNUP_WINDOW_MINUTES * 60]:
        recent_taps.pop(old, None)

    u = query("select id, username, full_name, role, active from users where card_uid = ?", (uid,), one=True)
    if u:
        print(f"Card {uid} -> {u['full_name']} ({u['role']})")
        broadcast({"type": "card", "uid": uid, "registered": True, "active": bool(u["active"]),
                   "userId": u["id"], "username": u["username"] if u["active"] else None})
    else:
        print(f"Card {uid} -> not registered")
        broadcast({"type": "card", "uid": uid, "registered": False})


def set_reader_state(connected, name, error=None):
    new = {"connected": connected, "name": name, "error": error}
    if new != reader_state:
        reader_state.update(new)
        print("Reader:", name if connected else (error or "disconnected"))
        broadcast({"type": "reader", **reader_state})


def start_reader():
    try:
        from smartcard.CardConnection import CardConnection
        from smartcard.CardMonitoring import CardMonitor, CardObserver
        from smartcard.System import readers
        from smartcard.util import toHexString
    except ImportError:
        set_reader_state(False, None, "missing_pyscard")
        return

    get_uid_apdu = [0xFF, 0xCA, 0x00, 0x00, 0x00]

    def read_uid(card):
        for _ in range(3):
            for protocol in (CardConnection.T1_protocol, None):
                try:
                    conn = card.createConnection()
                    conn.connect(protocol) if protocol else conn.connect()
                    data, sw1, _sw2 = conn.transmit(get_uid_apdu)
                    conn.disconnect()
                    if sw1 == 0x90:
                        return toHexString(data).replace(" ", "")
                except Exception:
                    pass
            time.sleep(0.15)
        return None

    class Observer(CardObserver):
        def update(self, observable, actions):
            added, _removed = actions
            for card in added:
                if "SAM" in str(card.reader).upper():
                    continue  # internal secure-module slot, not used
                uid = read_uid(card)
                if uid:
                    handle_tap(uid)
                else:
                    broadcast({"type": "notice", "code": "card_read_failed"})

    def watch():
        while True:
            try:
                usable = [str(r) for r in readers() if "SAM" not in str(r).upper()]
                set_reader_state(bool(usable), usable[0] if usable else None, None if usable else "plug_reader")
            except Exception:
                set_reader_state(False, None, "plug_reader")
            time.sleep(2)

    threading.Thread(target=watch, daemon=True).start()
    try:
        CardMonitor().addObserver(Observer())
    except Exception:
        set_reader_state(False, None, "reader_error")


# ========================= Bank operations =========================
def record_transaction(author, student_id, concept_id=None, amount=None, custom_concept=None, sign=1, note=""):
    """Credit, bonus or debit on the available balance. Returns (new balance, category, signed amount)."""
    note = str(note or "").strip()[:300]
    with db_lock, connect() as con:
        student = con.execute("select id, full_name, role, active from users where id = ?", (student_id,)).fetchone()
        if not student or student["role"] != "student":
            raise ApiError("student_not_found", 404)
        if not student["active"]:
            raise ApiError("account_blocked_student")
        if concept_id:
            c = con.execute("select * from concepts where id = ? and active = 1", (concept_id,)).fetchone()
            if not c:
                raise ApiError("concept_not_found")
            category, name, value = c["category"], c["name"], c["amount"]
            if amount not in (None, ""):
                value = valid_amount(amount)
        else:
            name = valid_text(custom_concept, "f_concept", 120)
            value = valid_amount(amount)
            category = "credit" if sign > 0 else "debit"
        if category in ("bonus", "debit") and len(note) < 5:
            raise ApiError("note_required_bonus" if category == "bonus" else "note_required_debit")
        signed = -value if category == "debit" else value
        balance = available_balance(con, student_id)
        if balance + signed < 0:
            raise ApiError("insufficient_funds", name=student["full_name"], amount=money(balance))
        con.execute(
            "insert into transactions (student_id, account, category, concept_id, concept, note, amount, author_id, author_name) "
            "values (?, 'available', ?, ?, ?, ?, ?, ?, ?)",
            (student_id, category, concept_id or None, name, note, signed, author["id"], author["full_name"]))
        return balance + signed, category, signed


def move_goal_money(student, goal_id, amount, deposit):
    """Moves money between the available balance and a savings goal (two ledger rows)."""
    with db_lock, connect() as con:
        goal = con.execute("select * from goals where id = ? and student_id = ?", (goal_id, student["id"])).fetchone()
        if not goal or goal["closed"]:
            raise ApiError("goal_not_found", 404)
        if deposit:
            balance = available_balance(con, student["id"])
            if amount > balance:
                raise ApiError("only_available", amount=money(balance))
        else:
            balance = goal_balance(con, goal_id)
            if amount > balance:
                raise ApiError("goal_only_has", amount=money(balance))
        category = "deposit" if deposit else "withdrawal"
        sign = 1 if deposit else -1
        for account, value in (("available", -amount * sign), ("goal", amount * sign)):
            con.execute(
                "insert into transactions (student_id, account, goal_id, category, concept, amount, author_id, author_name) "
                "values (?, ?, ?, ?, ?, ?, ?, ?)",
                (student["id"], account, goal_id, category, goal["name"], value, student["id"], student["full_name"]))


def transaction_filters(q):
    """Builds the WHERE clause for transaction lists from URL filters."""
    cond, params = ["t.account = 'available'"], []
    text = q.get("q", [""])[0].strip()
    if text:
        like = f"%{text}%"
        cond.append("(u.full_name like ? or u.username like ? or t.concept like ? or t.author_name like ? or t.note like ?)")
        params += [like] * 5
    if q.get("grade", [""])[0]:
        cond.append("u.grade = ?"); params.append(int(q["grade"][0]))
    if q.get("section", [""])[0]:
        cond.append("u.section = ?"); params.append(q["section"][0].upper())
    if q.get("category", [""])[0]:
        cond.append("t.category = ?"); params.append(q["category"][0])
    if q.get("studentId", [""])[0]:
        cond.append("t.student_id = ?"); params.append(int(q["studentId"][0]))
    if q.get("from", [""])[0]:
        cond.append("date(t.created_at) >= date(?)"); params.append(q["from"][0])
    if q.get("to", [""])[0]:
        cond.append("date(t.created_at) <= date(?)"); params.append(q["to"][0])
    return " and ".join(cond), params


SELECT_TX = ("select t.id, t.student_id, t.account, t.category, t.concept, t.note, t.amount, t.author_name, "
             "t.reverses_id, t.reversed, t.created_at, u.full_name as student, u.username, u.grade, u.section "
             "from transactions t join users u on u.id = t.student_id ")


# ============================ Web server ============================
failed_logins = {}  # username -> (count, time)


class Handler(BaseHTTPRequestHandler):
    server_version = "ClassroomBank/1.0"

    def log_message(self, *args):
        pass

    # ---------- helpers ----------
    def lang(self):
        q = parse_qs(urlparse(self.path).query)
        lang = (q.get("lang", [""])[0] or self.headers.get("X-Lang", "") or DEFAULT_LANG)[:2].lower()
        return lang if lang in MESSAGES else DEFAULT_LANG

    def send_json(self, data, status=200, cookie=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, e):
        self.send_json({"ok": False, "error": e.text(self.lang()), "code": e.key}, e.status)

    def read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        if length > 2_000_000:
            raise ApiError("too_large", 413)
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            raise ApiError("invalid_json")

    def session_token(self):
        cookie = SimpleCookie(self.headers.get("Cookie", ""))
        return cookie["session"].value if "session" in cookie else None

    def current_user(self):
        token = self.session_token()
        if not token:
            return None
        return query(f"select {USER_FIELDS}, u.notifications_seen from sessions s join users u on u.id = s.user_id "
                     "where s.token = ? and s.expires_at > ? and u.active = 1", (token, time.time()), one=True)

    def require(self, *roles):
        me = self.current_user()
        if not me:
            raise ApiError("session_expired", 401)
        if roles and me["role"] not in roles:
            raise ApiError("forbidden", 403)
        return me

    def route(self):
        url = urlparse(self.path)
        return url, [p for p in url.path.split("/") if p], parse_qs(url.query)

    # ---------- GET ----------
    def do_GET(self):
        try:
            url, p, q = self.route()
            if not url.path.startswith("/api/"):
                return self.serve_static(url.path)
            if p == ["api", "events"]:
                return self.serve_events()
            if p == ["api", "config"]:
                return self.send_json({"grades": GRADES, "sections": SECTIONS, "lessonCategories": LESSON_CATEGORIES,
                                        "institution": INSTITUTION_NAME})
            if p == ["api", "session"]:
                me = self.current_user()
                if not me:
                    raise ApiError("no_session", 401)
                return self.send_json({"user": user_by_id(me["id"])})

            # ----- Student -----
            if p == ["api", "me", "summary"]:
                return self.send_json(self.student_summary(self.require("student")))

            if p == ["api", "me", "transactions"]:
                me = self.require("student")
                category = q.get("category", [""])[0]
                extra, params = ("and category = ?", [me["id"], category]) if category else ("", [me["id"]])
                return self.send_json(query(
                    "select id, category, concept, note, amount, author_name, reversed, reverses_id, created_at "
                    f"from transactions where student_id = ? and account = 'available' {extra} order by id desc limit 500", params))

            if p == ["api", "me", "lessons"]:
                me = self.require("student")
                return self.send_json(query(
                    "select l.id, l.title, l.category, l.body, l.reward, l.created_at, "
                    "exists(select 1 from lesson_completions c where c.lesson_id = l.id and c.student_id = ?) as completed "
                    "from lessons l where l.active = 1 order by l.id desc", (me["id"],)))

            # ----- Teacher and admin -----
            if p == ["api", "concepts"]:
                self.require("teacher", "admin")
                return self.send_json(query(
                    "select id, name, category, amount, description from concepts where active = 1 "
                    "order by case category when 'credit' then 0 when 'bonus' then 1 else 2 end, id"))

            if p == ["api", "students", "search"]:
                me = self.require("teacher", "admin")
                like = f"%{q.get('q', [''])[0].strip()}%"
                cond, params = "", [me["id"], like, like]
                if q.get("grade", [""])[0]:
                    cond += " and u.grade = ?"; params.append(int(q["grade"][0]))
                if q.get("section", [""])[0]:
                    cond += " and u.section = ?"; params.append(q["section"][0].upper())
                return self.send_json(query(
                    f"select {USER_WITH_BALANCE}, exists(select 1 from class_members c where c.teacher_id = ? and c.student_id = u.id) as in_my_class "
                    "from users u where u.role = 'student' and u.active = 1 and (u.full_name like ? or u.username like ?)"
                    f"{cond} order by u.grade, u.section, u.full_name collate nocase limit 200", params))

            if len(p) == 3 and p[:2] == ["api", "cards"]:
                me = self.require("teacher", "admin")
                uid = normalize_uid(p[2])
                student = query(f"select {USER_WITH_BALANCE} from users u where u.card_uid = ?", (uid,), one=True) if uid else None
                if student:
                    student["in_my_class"] = in_class(me["id"], student["id"])
                return self.send_json({"student": student})

            if p == ["api", "teacher", "class"]:
                me = self.require("teacher")
                return self.send_json(query(
                    f"select {USER_WITH_BALANCE} from class_members c join users u on u.id = c.student_id "
                    "where c.teacher_id = ? and u.active = 1 order by u.grade, u.section, u.full_name collate nocase", (me["id"],)))

            if p == ["api", "teacher", "history"]:
                me = self.require("teacher")
                extra, params = "", [me["id"]]
                if q.get("studentId"):
                    extra, params = " and t.student_id = ?", [me["id"], int(q["studentId"][0])]
                return self.send_json(query(SELECT_TX + f"where t.author_id = ? and t.account = 'available'{extra} order by t.id desc limit 400", params))

            # ----- Admin -----
            if p == ["api", "admin", "summary"]:
                self.require("admin")
                return self.send_json(self.admin_summary())
            if p == ["api", "admin", "transactions"]:
                self.require("admin")
                where, params = transaction_filters(q)
                return self.send_json(query(SELECT_TX + f"where {where} order by t.id desc limit 1000", params))
            if p == ["api", "admin", "report"]:
                self.require("admin")
                return self.send_json(self.report(q))
            if p == ["api", "admin", "export.csv"]:
                self.require("admin")
                return self.serve_csv(q)
            if p == ["api", "admin", "audit"]:
                self.require("admin")
                rows = query("select * from audit_log order by id desc limit 500")
                for r in rows:
                    try:
                        r["details"] = json.loads(r["details"] or "{}")
                    except ValueError:
                        r["details"] = {}
                return self.send_json(rows)
            if p == ["api", "admin", "users"]:
                self.require("admin")
                return self.send_json(query(
                    f"select {USER_WITH_BALANCE}, (select count(*) from class_members c where c.teacher_id = u.id) as class_size, "
                    "(select count(*) from transactions t where t.student_id = u.id) as tx_count "
                    "from users u order by u.active desc, case u.role when 'admin' then 0 when 'teacher' then 1 else 2 end, "
                    "u.grade, u.section, u.full_name collate nocase"))
            if len(p) == 5 and p[:3] == ["api", "admin", "users"] and p[4] == "account":
                self.require("admin")
                student_id = int(p[3])
                return self.send_json({
                    "user": user_by_id(student_id),
                    "goals": goals_of(student_id, include_closed=True),
                    "transactions": query(SELECT_TX + "where t.student_id = ? order by t.id desc limit 500", (student_id,)),
                })
            if p == ["api", "admin", "concepts"]:
                self.require("admin")
                return self.send_json(query(
                    "select * from concepts order by active desc, case category when 'credit' then 0 when 'bonus' then 1 else 2 end, id"))
            if p == ["api", "admin", "lessons"]:
                self.require("admin")
                return self.send_json(query(
                    "select l.*, (select count(*) from lesson_completions c where c.lesson_id = l.id) as completions "
                    "from lessons l order by l.id desc"))

            raise ApiError("not_found", 404)
        except ApiError as e:
            self.send_error_json(e)
        except ValueError:
            self.send_error_json(ApiError("invalid_param"))

    # ---------- POST ----------
    def do_POST(self):
        try:
            _url, p, _q = self.route()
            d = self.read_json()

            # ----- Public -----
            if p == ["api", "login"]:
                return self.login(d)
            if p == ["api", "logout"]:
                token = self.session_token()
                if token:
                    execute("delete from sessions where token = ?", (token,))
                return self.send_json({"ok": True}, cookie="session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict")
            if p == ["api", "register"]:
                return self.register(d)
            if p == ["api", "link-card"]:
                return self.link_card(d)
            if p == ["api", "simulate-tap"]:  # test without a reader, only from this PC
                if self.client_address[0] not in ("127.0.0.1", "::1"):
                    raise ApiError("local_only", 403)
                uid = normalize_uid(d.get("uid"))
                if not uid:
                    raise ApiError("invalid_uid")
                last_tap["uid"] = None
                handle_tap(uid)
                return self.send_json({"ok": True})

            # ----- Any signed-in user -----
            if p == ["api", "me", "password"]:
                me = self.require()
                row = query("select password_hash from users where id = ?", (me["id"],), one=True)
                if not check_password(str(d.get("current", "")), row["password_hash"]):
                    raise ApiError("wrong_current_password")
                execute("update users set password_hash = ? where id = ?", (hash_password(valid_password(d.get("new"))), me["id"]))
                execute("delete from sessions where user_id = ? and token <> ?", (me["id"], self.session_token()))
                return self.send_json({"ok": True})

            # ----- Student: notifications, goals and lessons -----
            if p == ["api", "me", "notifications", "seen"]:
                me = self.require("student")
                execute("update users set notifications_seen = datetime('now','localtime') where id = ?", (me["id"],))
                return self.send_json({"ok": True})

            if p == ["api", "me", "goals"]:
                me = self.require("student")
                if len(goals_of(me["id"])) >= 6:
                    raise ApiError("max_goals")
                execute("insert into goals (student_id, name, target, target_date) values (?, ?, ?, ?)",
                        (me["id"], valid_text(d.get("name"), "f_goal_name", 60), valid_amount(d.get("target"), "f_goal_amount"),
                         str(d.get("targetDate") or "")[:10] or None))
                return self.send_json({"ok": True})

            if len(p) == 5 and p[:3] == ["api", "me", "goals"]:
                me = self.require("student")
                goal_id, action = int(p[3]), p[4]
                if action in ("deposit", "withdraw"):
                    move_goal_money(me, goal_id, valid_amount(d.get("amount")), action == "deposit")
                    broadcast({"type": "change", "studentId": me["id"]})
                    return self.send_json({"ok": True})
                goal = query("select * from goals where id = ? and student_id = ? and closed = 0", (goal_id, me["id"]), one=True)
                if not goal:
                    raise ApiError("goal_not_found", 404)
                if action == "update":
                    execute("update goals set name = ?, target = ?, target_date = ? where id = ?",
                            (valid_text(d.get("name"), "f_goal_name", 60), valid_amount(d.get("target"), "f_goal_amount"),
                             str(d.get("targetDate") or "")[:10] or None, goal_id))
                    return self.send_json({"ok": True})
                if action == "close":
                    with connect() as con:
                        rest = goal_balance(con, goal_id)
                    if rest > 0:
                        move_goal_money(me, goal_id, rest, deposit=False)
                    execute("update goals set closed = 1 where id = ?", (goal_id,))
                    broadcast({"type": "change", "studentId": me["id"]})
                    return self.send_json({"ok": True, "returned": rest})
                raise ApiError("not_found", 404)

            if len(p) == 5 and p[:3] == ["api", "me", "lessons"] and p[4] == "complete":
                me = self.require("student")
                lesson = query("select * from lessons where id = ? and active = 1", (int(p[3]),), one=True)
                if not lesson:
                    raise ApiError("lesson_not_found", 404)
                with db_lock, connect() as con:
                    try:
                        con.execute("insert into lesson_completions (lesson_id, student_id) values (?, ?)", (lesson["id"], me["id"]))
                    except sqlite3.IntegrityError:
                        raise ApiError("lesson_already_done")
                    if lesson["reward"] > 0:
                        con.execute(
                            "insert into transactions (student_id, account, category, concept, amount, author_id, author_name) "
                            "values (?, 'available', 'challenge', ?, ?, null, 'Educación financiera')",
                            (me["id"], lesson["title"][:120], lesson["reward"]))
                broadcast({"type": "change", "studentId": me["id"]})
                return self.send_json({"ok": True, "reward": lesson["reward"]})

            # ----- Teacher and admin: record transactions -----
            if p == ["api", "transactions"]:
                me = self.require("teacher", "admin")
                student_id = int(d.get("studentId", 0))
                if me["role"] == "teacher" and not in_class(me["id"], student_id):
                    raise ApiError("not_in_class", 403)
                balance, category, amount = record_transaction(
                    me, student_id, concept_id=d.get("conceptId"), amount=d.get("amount"), custom_concept=d.get("concept"),
                    sign=1 if int(d.get("sign", 1)) >= 0 else -1, note=d.get("note"))
                broadcast({"type": "change", "studentId": student_id})
                return self.send_json({"ok": True, "available": balance, "category": category, "amount": amount})

            # ----- Teacher: class roster -----
            if p == ["api", "teacher", "class", "add"]:
                me = self.require("teacher")
                if d.get("grade"):
                    grade, section = valid_course(d.get("grade"), d.get("section"), required=True)
                    ids = [r["id"] for r in query("select id from users where role='student' and active=1 and grade=? and section=?",
                                                  (grade, section))]
                else:
                    student = user_by_id(int(d.get("studentId", 0)))
                    if not student or student["role"] != "student":
                        raise ApiError("student_not_found", 404)
                    ids = [student["id"]]
                for i in ids:
                    execute("insert or ignore into class_members (teacher_id, student_id) values (?, ?)", (me["id"], i))
                broadcast({"type": "change"})
                return self.send_json({"ok": True, "added": len(ids)})

            if p == ["api", "teacher", "class", "remove"]:
                me = self.require("teacher")
                execute("delete from class_members where teacher_id = ? and student_id = ?", (me["id"], int(d.get("studentId", 0))))
                broadcast({"type": "change"})
                return self.send_json({"ok": True})

            # ----- Admin -----
            if p == ["api", "admin", "users"]:
                me = self.require("admin")
                role = d.get("role")
                if role not in ROLES:
                    raise ApiError("invalid_role")
                grade, section = valid_course(d.get("grade"), d.get("section"), required=(role == "student"))
                username = valid_username(d.get("username"))
                full_name = valid_text(d.get("fullName"))
                try:
                    new_id = execute("insert into users (username, full_name, role, password_hash, grade, section) values (?, ?, ?, ?, ?, ?)",
                                     (username, full_name, role, hash_password(valid_password(d.get("password"))), grade, section))
                except sqlite3.IntegrityError:
                    raise ApiError("username_taken", 409)
                audit(me, "user.create", name=full_name, role=role, username=username)
                broadcast({"type": "change"})
                return self.send_json({"ok": True, "user": user_by_id(new_id)})

            if p == ["api", "admin", "users", "import"]:
                return self.import_students(self.require("admin"), d.get("rows") or [])
            if len(p) == 5 and p[:3] == ["api", "admin", "users"] and p[4] == "update":
                return self.update_user(self.require("admin"), int(p[3]), d)
            if len(p) == 5 and p[:3] == ["api", "admin", "users"] and p[4] == "delete":
                me = self.require("admin")
                target = user_by_id(int(p[3]))
                if not target:
                    raise ApiError("user_not_found", 404)
                if target["id"] == me["id"]:
                    raise ApiError("cannot_delete_self")
                if target["role"] == "admin" and self.active_admins() <= 1 and target["active"]:
                    raise ApiError("keep_one_admin")
                if query("select 1 as x from transactions where student_id = ? limit 1", (target["id"],), one=True):
                    raise ApiError("has_transactions")
                execute("delete from users where id = ?", (target["id"],))
                audit(me, "user.delete", name=target["full_name"], role=target["role"])
                broadcast({"type": "change"})
                return self.send_json({"ok": True})

            if len(p) == 5 and p[:3] == ["api", "admin", "transactions"] and p[4] == "reverse":
                return self.reverse(self.require("admin"), int(p[3]), str(d.get("reason", "")).strip())
            if p == ["api", "admin", "concepts"] or (len(p) == 5 and p[:3] == ["api", "admin", "concepts"] and p[4] == "update"):
                return self.save_concept(self.require("admin"), int(p[3]) if len(p) == 5 else None, d)
            if p == ["api", "admin", "lessons"] or (len(p) == 5 and p[:3] == ["api", "admin", "lessons"] and p[4] == "update"):
                return self.save_lesson(self.require("admin"), int(p[3]) if len(p) == 5 else None, d)

            raise ApiError("not_found", 404)
        except ApiError as e:
            self.send_error_json(e)
        except ValueError:
            self.send_error_json(ApiError("invalid_param"))

    # ---------- actions ----------
    def active_admins(self):
        return query("select count(*) as n from users where role = 'admin' and active = 1", one=True)["n"]

    def new_session(self, user_id):
        token = secrets.token_urlsafe(32)
        execute("delete from sessions where expires_at < ?", (time.time(),))
        execute("insert into sessions (token, user_id, expires_at) values (?, ?, ?)", (token, user_id, time.time() + SESSION_SECONDS))
        return f"session={token}; Path=/; Max-Age={SESSION_SECONDS}; HttpOnly; SameSite=Strict"

    def login(self, d):
        username = str(d.get("username", "")).strip()
        password = str(d.get("password", ""))
        key = username.lower()
        fails, when = failed_logins.get(key, (0, 0))
        if fails >= 5 and time.time() - when < 30:
            raise ApiError("too_many_attempts", 429)
        row = query("select id, password_hash, active from users where username = ?", (username,), one=True)
        if not row or not check_password(password, row["password_hash"]):
            failed_logins[key] = (fails + 1, time.time())
            raise ApiError("bad_credentials", 401)
        if not row["active"]:
            raise ApiError("account_blocked", 403)
        failed_logins.pop(key, None)
        return self.send_json({"ok": True, "user": user_by_id(row["id"])}, cookie=self.new_session(row["id"]))

    def check_recent_tap(self, uid):
        if not uid:
            raise ApiError("invalid_uid")
        if time.time() - recent_taps.get(uid, 0) > SIGNUP_WINDOW_MINUTES * 60:
            raise ApiError("tap_again")
        if query("select 1 as x from users where card_uid = ?", (uid,), one=True):
            raise ApiError("card_registered", 409)

    def register(self, d):
        uid = normalize_uid(d.get("uid"))
        self.check_recent_tap(uid)
        password = valid_password(d.get("password"))
        if password != str(d.get("confirm", "")):
            raise ApiError("passwords_mismatch")
        grade, section = valid_course(d.get("grade"), d.get("section"), required=True)
        full_name = valid_text(d.get("fullName"))
        try:
            new_id = execute("insert into users (username, full_name, role, password_hash, card_uid, grade, section) "
                             "values (?, ?, 'student', ?, ?, ?, ?)",
                             (valid_username(d.get("username")), full_name, hash_password(password), uid, grade, section))
        except sqlite3.IntegrityError:
            raise ApiError("username_taken_choose", 409)
        recent_taps.pop(uid, None)
        audit(None, "card.register", name=full_name, course=f"{grade}{section}", card=uid[-4:])
        broadcast({"type": "change"})
        return self.send_json({"ok": True, "user": user_by_id(new_id)}, cookie=self.new_session(new_id))

    def link_card(self, d):
        """A student created by an admin (without a card) links their card using username and password."""
        uid = normalize_uid(d.get("uid"))
        self.check_recent_tap(uid)
        row = query("select id, full_name, role, password_hash, active, card_uid from users where username = ?",
                    (str(d.get("username", "")).strip(),), one=True)
        if not row or not check_password(str(d.get("password", "")), row["password_hash"]):
            raise ApiError("bad_credentials", 401)
        if row["role"] != "student":
            raise ApiError("only_students_cards")
        if not row["active"]:
            raise ApiError("account_blocked", 403)
        if row["card_uid"]:
            raise ApiError("already_has_card")
        execute("update users set card_uid = ? where id = ?", (uid, row["id"]))
        recent_taps.pop(uid, None)
        audit(None, "card.link", name=row["full_name"], card=uid[-4:])
        return self.send_json({"ok": True, "user": user_by_id(row["id"])}, cookie=self.new_session(row["id"]))

    def student_summary(self, me):
        profile = user_by_id(me["id"])
        txs = query("select id, category, concept, note, amount, author_name, reversed, reverses_id, created_at "
                    "from transactions where student_id = ? and account = 'available' order by id desc limit 300", (me["id"],))
        total = lambda cats: sum(t["amount"] for t in txs if t["category"] in cats)
        seen = me.get("notifications_seen") or ""
        goals = goals_of(me["id"])
        notes = []
        for t in txs[:40]:
            if t["category"] in ("credit", "bonus", "debit", "reversal", "challenge"):
                notes.append({"kind": t["category"], "text": t["concept"], "amount": t["amount"], "date": t["created_at"],
                              "detail": t["note"] or t["author_name"], "isNew": t["created_at"] > seen})
        for g in goals:
            if g["balance"] >= g["target"]:
                notes.append({"kind": "goal", "text": g["name"], "amount": 0, "date": g["created_at"], "detail": "", "isNew": False})
        pending = query("select id, title, created_at from lessons l where active = 1 and not exists "
                        "(select 1 from lesson_completions c where c.lesson_id = l.id and c.student_id = ?) order by id desc limit 3",
                        (me["id"],))
        for lesson in pending:
            notes.append({"kind": "lesson", "text": lesson["title"], "amount": 0, "date": lesson["created_at"], "detail": "",
                          "isNew": lesson["created_at"] > seen})
        notes.sort(key=lambda n: n["date"], reverse=True)
        return {
            "profile": profile,
            "goals": goals,
            "transactions": txs[:100],
            "breakdown": {"credits": total(("credit", "challenge")), "bonuses": total(("bonus",)), "debits": -total(("debit",)),
                          "corrections": total(("reversal",)), "saved": profile["saved"]},
            "notifications": notes[:12],
            "teachers": query("select u.full_name from class_members c join users u on u.id = c.teacher_id "
                              "where c.student_id = ? and u.active = 1 order by u.full_name", (me["id"],)),
        }

    def admin_summary(self):
        n = lambda sql, params=(): query(sql, params, one=True)["n"]
        return {
            "students": n("select count(*) as n from users where role='student' and active=1"),
            "teachers": n("select count(*) as n from users where role='teacher' and active=1"),
            "available": n("select coalesce(sum(t.amount),0) as n from transactions t join users u on u.id=t.student_id "
                           "where t.account='available' and u.role='student'"),
            "saved": n("select coalesce(sum(amount),0) as n from transactions where account='goal'"),
            "today": n("select count(*) as n from transactions where account='available' and category in ('credit','bonus','debit') "
                       "and date(created_at)=date('now','localtime')"),
            "month": query("select category, coalesce(sum(amount),0) as total, count(*) as n from transactions "
                           "where account='available' and strftime('%Y-%m', created_at) = strftime('%Y-%m','now','localtime') "
                           "group by category"),
            "courses": query(f"select u.grade, u.section, count(*) as students, sum({AVAILABLE}) as available, "
                             f"sum({SAVED}) as saved from users u where u.role='student' and u.active=1 "
                             "and u.grade is not null group by u.grade, u.section order by u.grade, u.section"),
            "latest": query(SELECT_TX + "where t.account='available' order by t.id desc limit 10"),
        }

    def report(self, q):
        where, params = transaction_filters(q)
        group_by = q.get("groupBy", ["student"])[0]
        if group_by == "course":
            key, label = "u.grade || u.section", "u.grade || '.º ' || u.section"
        else:
            key, label = "u.id", "u.full_name"
        rows = query(
            f"select {key} as key, {label} as label, min(u.grade) as grade, min(u.section) as section, "
            "count(distinct u.id) as students, count(*) as transactions, "
            "coalesce(sum(case when t.category in ('credit','challenge') then t.amount end),0) as credits, "
            "coalesce(sum(case when t.category = 'bonus' then t.amount end),0) as bonuses, "
            "coalesce(-sum(case when t.category = 'debit' then t.amount end),0) as debits, "
            "coalesce(sum(case when t.category = 'reversal' then t.amount end),0) as corrections "
            "from transactions t join users u on u.id = t.student_id "
            f"where {where} and t.category in ('credit','bonus','debit','reversal','challenge') "
            f"group by {key} order by min(u.grade), min(u.section), label", params)
        for r in rows:
            r["net"] = r["credits"] + r["bonuses"] - r["debits"] + r["corrections"]
        return {"groupBy": group_by, "rows": rows}

    def reverse(self, me, tx_id, reason):
        if len(reason) < 5:
            raise ApiError("reason_required")
        with db_lock, connect() as con:
            t = con.execute("select * from transactions where id = ?", (tx_id,)).fetchone()
            if not t:
                raise ApiError("transaction_not_found", 404)
            if t["category"] not in CORRECTABLE or t["account"] != "available":
                raise ApiError("not_correctable")
            if t["reversed"]:
                raise ApiError("already_reversed")
            balance = available_balance(con, t["student_id"])
            if balance - t["amount"] < 0:
                raise ApiError("reverse_insufficient", amount=money(balance))
            con.execute(
                "insert into transactions (student_id, account, category, concept, note, amount, author_id, author_name, reverses_id) "
                "values (?, 'available', 'reversal', ?, ?, ?, ?, ?, ?)",
                (t["student_id"], t["concept"][:120], reason[:300], -t["amount"], me["id"], me["full_name"], t["id"]))
            con.execute("update transactions set reversed = 1 where id = ?", (t["id"],))
            student = con.execute("select full_name from users where id = ?", (t["student_id"],)).fetchone()
        audit(me, "transaction.reverse", id=t["id"], concept=t["concept"], amount=t["amount"], student=student["full_name"],
              author=t["author_name"], reason=reason)
        broadcast({"type": "change", "studentId": t["student_id"]})
        return self.send_json({"ok": True})

    def save_concept(self, me, concept_id, d):
        if concept_id is None:
            category = d.get("category")
            if category not in CONCEPT_CATEGORIES:
                raise ApiError("invalid_category")
            name = valid_text(d.get("name"), "f_concept")
            amount = valid_amount(d.get("amount"), "f_value")
            execute("insert into concepts (name, category, amount, description) values (?, ?, ?, ?)",
                    (name, category, amount, str(d.get("description", "")).strip()[:200]))
            audit(me, "concept.create", name=name, category=category, amount=amount)
        else:
            c = query("select * from concepts where id = ?", (concept_id,), one=True)
            if not c:
                raise ApiError("concept_not_found", 404)
            name = valid_text(d.get("name", c["name"]), "f_concept")
            amount = valid_amount(d.get("amount", c["amount"]), "f_value")
            active = 1 if d.get("active", c["active"]) else 0
            execute("update concepts set name = ?, amount = ?, description = ?, active = ? where id = ?",
                    (name, amount, str(d.get("description", c["description"])).strip()[:200], active, concept_id))
            audit(me, "concept.update", before=c["name"], beforeAmount=c["amount"], name=name, amount=amount, active=bool(active))
        broadcast({"type": "change"})
        return self.send_json({"ok": True})

    def save_lesson(self, me, lesson_id, d):
        category = d.get("category", "tip")
        if category not in LESSON_CATEGORIES:
            raise ApiError("invalid_category")
        title = valid_text(d.get("title"), "f_title", 120)
        body = str(d.get("body", "")).strip()
        if len(body) < 10:
            raise ApiError("body_required")
        try:
            reward = int(re.sub(r"[^\d]", "", str(d.get("reward", 0))) or 0)
        except ValueError:
            reward = 0
        if lesson_id is None:
            execute("insert into lessons (title, category, body, reward) values (?, ?, ?, ?)", (title, category, body[:5000], reward))
            audit(me, "lesson.create", title=title, category=category, reward=reward)
        else:
            execute("update lessons set title = ?, category = ?, body = ?, reward = ?, active = ? where id = ?",
                    (title, category, body[:5000], reward, 1 if d.get("active", True) else 0, lesson_id))
            audit(me, "lesson.update", title=title)
        broadcast({"type": "change"})
        return self.send_json({"ok": True})

    def import_students(self, me, rows):
        if not isinstance(rows, list) or not rows:
            raise ApiError("no_rows")
        if len(rows) > 2000:
            raise ApiError("too_many_rows")
        lang = self.lang()
        created, errors = 0, []
        for i, r in enumerate(rows, start=2):
            try:
                full_name = valid_text(r.get("full_name") or r.get("nombre") or r.get("name"))
                username = valid_username(r.get("username") or r.get("usuario"))
                grade, section = valid_course(r.get("grade") or r.get("grado"), r.get("section") or r.get("seccion") or r.get("grupo"), required=True)
                password = valid_password(r.get("password") or r.get("clave") or IMPORT_DEFAULT_PASSWORD)
                execute("insert into users (username, full_name, role, password_hash, grade, section) values (?, ?, 'student', ?, ?, ?)",
                        (username, full_name, hash_password(password), grade, section))
                created += 1
            except sqlite3.IntegrityError:
                errors.append(ApiError("row_username_taken", row=i, username=r.get("username") or r.get("usuario")).text(lang))
            except ApiError as e:
                errors.append(ApiError("row_error", row=i, error=e.text(lang)).text(lang))
        audit(me, "user.import", created=created, errors=len(errors))
        broadcast({"type": "change"})
        return self.send_json({"ok": True, "created": created, "errors": errors[:100]})

    def update_user(self, me, user_id, d):
        target = user_by_id(user_id)
        if not target:
            raise ApiError("user_not_found", 404)
        sets, values, extra, changes = [], [], [], {}

        if "fullName" in d:
            sets.append("full_name = ?"); values.append(valid_text(d["fullName"]))
        if "grade" in d or "section" in d:
            grade, section = valid_course(d.get("grade"), d.get("section"), required=(d.get("role", target["role"]) == "student"))
            sets += ["grade = ?", "section = ?"]; values += [grade, section]
            if (grade, section) != (target["grade"], target["section"]):
                changes["course"] = [f"{target['grade'] or ''}{target['section'] or ''}", f"{grade or ''}{section or ''}"]
        if d.get("password"):
            sets.append("password_hash = ?"); values.append(hash_password(valid_password(d["password"])))
            extra.append(("delete from sessions where user_id = ?", (user_id,))); changes["passwordReset"] = True
        if "active" in d:
            active = bool(d["active"])
            if not active and user_id == me["id"]:
                raise ApiError("cannot_block_self")
            if not active and target["role"] == "admin" and self.active_admins() <= 1:
                raise ApiError("keep_one_active_admin")
            sets.append("active = ?"); values.append(1 if active else 0)
            if not active:
                extra.append(("delete from sessions where user_id = ?", (user_id,)))
            changes["active"] = active
        if "role" in d and d["role"] != target["role"]:
            role = d["role"]
            if role not in ROLES:
                raise ApiError("invalid_role")
            if user_id == me["id"]:
                raise ApiError("cannot_change_own_role")
            if target["role"] == "admin" and self.active_admins() <= 1:
                raise ApiError("keep_one_admin")
            if target["role"] == "student" and (target["available"] or target["saved"]):
                raise ApiError("student_has_balance")
            sets.append("role = ?"); values.append(role)
            if role != "student":
                sets.append("card_uid = null")
                extra.append(("delete from class_members where student_id = ?", (user_id,)))
            if target["role"] == "teacher":
                extra.append(("delete from class_members where teacher_id = ?", (user_id,)))
            extra.append(("delete from sessions where user_id = ?", (user_id,)))
            changes["role"] = [target["role"], role]
        if "cardUid" in d:
            if d.get("role", target["role"]) != "student":
                raise ApiError("only_students_cards")
            if d["cardUid"] in (None, ""):
                sets.append("card_uid = null"); changes["card"] = None
            else:
                uid = normalize_uid(d["cardUid"])
                if not uid:
                    raise ApiError("invalid_uid")
                sets.append("card_uid = ?"); values.append(uid); changes["card"] = uid[-4:]
        if not sets:
            raise ApiError("no_changes")
        try:
            with db_lock, connect() as con:
                con.execute(f"update users set {', '.join(sets)} where id = ?", (*values, user_id))
                for sql, params in extra:
                    con.execute(sql, params)
        except sqlite3.IntegrityError:
            raise ApiError("card_taken", 409)
        audit(me, "user.update", name=target["full_name"], **changes)
        broadcast({"type": "change", "studentId": user_id})
        return self.send_json({"ok": True, "user": user_by_id(user_id)})

    # ---------- special responses ----------
    CONTENT_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                     ".map": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon"}

    def serve_static(self, path):
        """Serves files from public/ only (and only known file types)."""
        if path in ("", "/"):
            path = "/index.html"
        if path == "/favicon.ico":
            self.send_response(204); self.end_headers(); return
        base = os.path.realpath(PUBLIC_DIR)
        file = os.path.realpath(os.path.join(base, path.lstrip("/")))
        content_type = self.CONTENT_TYPES.get(os.path.splitext(file)[1].lower())
        if not file.startswith(base + os.sep) or not content_type or not os.path.isfile(file):
            raise ApiError("missing_index" if path == "/index.html" else "not_found", 500 if path == "/index.html" else 404)
        with open(file, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def serve_events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        q = queue.Queue(maxsize=200)
        with clients_lock:
            clients.add(q)
        try:
            first = json.dumps({"type": "reader", **reader_state}, ensure_ascii=False)
            self.wfile.write(f"data: {first}\n\n".encode("utf-8"))
            self.wfile.flush()
            while True:
                try:
                    self.wfile.write(f"data: {q.get(timeout=15)}\n\n".encode("utf-8"))
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            with clients_lock:
                clients.discard(q)

    def serve_csv(self, q):
        table = MESSAGES[self.lang()]
        where, params = transaction_filters(q)
        rows = query(SELECT_TX + f"where {where} order by t.id", params)
        out = io.StringIO()
        writer = csv.writer(out, delimiter=";")
        writer.writerow(table["csv_headers"])
        for r in rows:
            course = f"{r['grade']}{r['section']}" if r["grade"] else ""
            status = table["csv_reversed"] if r["reversed"] else (table["csv_reverses"].format(id=r["reverses_id"]) if r["reverses_id"] else "")
            writer.writerow([r["id"], r["created_at"], r["student"], r["username"], course, table["csv_categories"].get(r["category"], r["category"]),
                             r["concept"], r["note"], r["amount"], r["author_name"], status])
        body = ("﻿" + out.getvalue()).encode("utf-8")  # BOM so Excel reads accents correctly
        self.send_response(200)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{table["csv_file"]}_{time.strftime("%Y-%m-%d")}.csv"')
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


# ============================== Start ==============================
def main():
    init_db()
    host = "127.0.0.1" if LOCAL_ONLY else "0.0.0.0"
    url = f"http://localhost:{PORT}"
    try:
        server = ThreadingHTTPServer((host, PORT), Handler)
    except OSError:
        print(f"Port {PORT} is already in use: the Classroom Bank is probably already running.")
        if OPEN_BROWSER:
            webbrowser.open(url)
        return
    server.daemon_threads = True
    start_reader()
    print("=" * 56)
    print("  Classroom Bank")
    print(f"  App:       {url}")
    print(f"  Database:  {DB_PATH}")
    print("  To stop:   Ctrl + C or close this window")
    print("=" * 56)
    if OPEN_BROWSER:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping the Classroom Bank...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
