# Classroom Bank

**English** · [Español](README.es.md)

**A hands-on way to teach economics and financial education in schools, using low-cost technology that is easy to find.**

Every student gets an NFC card that works as their bank card. During class, the teacher taps the card on a USB reader to pay "class money" for attendance, homework, participation and teamwork, or to apply fines agreed with the group. Students then manage that money in their own online bank account. They save it in goal boxes, follow a budget, read short lessons and see a statement of everything that happened.

The whole system runs on **one ordinary computer with no internet connection**. It uses a small Python server, a SQLite file and a web interface in Spanish and English.

![Student home](docs/screenshots/06_student_home.png)

## Why

Concepts like income, saving, budgeting or opportunity cost are hard to teach on a whiteboard. Students understand them better when they handle money of their own and have decisions to make. Classroom economies are a well-known strategy, but paper tokens get lost, are easy to fake and take a lot of time to count. This project keeps the idea and removes the bookkeeping:

- **A real bank experience.** Students get a card, an account, a balance, a statement and a savings plan.
- **Fast for the teacher.** Paying a student takes one card tap and one click. Bonuses and fines always need a short written reason.
- **Transparent and fair.** No transaction is ever deleted. A mistake is fixed with a visible correction, and every change is logged.
- **Accessible.** It runs on hardware schools already have or can buy cheaply. There are no subscriptions, no cloud services and no student data leaving the computer.

## What students learn

| Concept | How it shows up in the app |
|---|---|
| Income and work | Credits for punctuality, homework, participation and teamwork; bonuses for sustained effort |
| Costs and consequences | Debits agreed with the class (late arrival, missing homework, card replacement) |
| Saving and goals | Savings boxes with a target and a date; the app works out how much to save per week |
| Planning over time | A savings simulator ("how much will I have in N weeks?") |
| Needs vs. wants, budgeting | Built-in lessons and challenges that can give a reward when completed (the teacher can edit them) |
| Record keeping | A statement and a full transaction history with dates, authors and notes |
| Accountability | Corrections are audited; nothing disappears |

### Suggested classroom routine

1. **First week.** The class agrees on the rules and amounts in the *Concepts* tab. Students tap a new card to open their own account.
2. **Every class.** The teacher records credits as they happen, either by tapping cards on the reader or by picking students from the list.
3. **Weekly, about 10 minutes.** Students review their statements, move money into their goals and complete a lesson or challenge.
4. **End of term.** The class looks at the reports together (savings rate, goals reached) and talks about the decisions they made. Optionally, savings can be exchanged for class privileges agreed with the group.

## Hardware

| Item | Notes |
|---|---|
| A computer | Windows or Linux; any old laptop works. A second screen or a projector helps for the student kiosk. |
| A USB NFC reader | Any PC/SC 13.56 MHz reader. Tested with the ACS ACR1552U; the common ACR122U also works. |
| NFC cards | Blank 13.56 MHz cards, key fobs or stickers (MIFARE Classic, NTAG…). The app only reads the card's ID, so nothing has to be written to the cards. |

No reader yet? The app still works: cards can be simulated from the same computer (see below).

## Features

- **Students.** Open an account by tapping a new card, then sign in with a username and password. They see their balance, savings boxes, simulator, statement, history, notifications and lessons. The session closes automatically after 2 minutes of inactivity on shared computers.
- **Teachers.** Build their class student by student or one course at a time. They select a student by tapping the card and record credits, bonuses or debits.
- **Administrators.**
  - Dashboard with totals.
  - Transaction filters and reports by course or student, with CSV export for Excel.
  - User management: CSV import, roles, blocking, card assignment.
  - Editing concepts and amounts.
  - Publishing lessons.
  - An audit log of every change.
- **Bilingual.** The interface switches between Spanish and English at any time.

## Engineering highlights

- **Ledger accounting.** Transactions are immutable and balances are derived from them. A correction is an opposite transaction linked to the original, with a required reason. Balances can never go negative.
- **Hardware integration.** PC/SC through `pyscard`. The card ID is read in a background thread, repeated taps are debounced, and every open screen gets the event through Server-Sent Events.
- **Security.**
  - Passwords hashed with salted PBKDF2-SHA256.
  - HttpOnly, SameSite=Strict session cookies.
  - Login rate limiting.
  - Role checks on every endpoint.
  - A path-traversal guard on static files.
  - The server listens on localhost only by default.
- **A typed frontend with no framework.** Strict TypeScript compiled with `tsc`, plain ES modules.
- **i18n checked at compile time.** The English dictionary is typed against the Spanish keys, so a missing translation breaks the build. The server sends codes, and the interface translates them.
- **End-to-end tests.** A Playwright script drives student, teacher and admin sessions through the whole flow in both languages.

## Getting started

```bash
# Linux (Debian/Ubuntu: apt install pcscd libccid · Arch: pacman -S pcsclite ccid)
sudo systemctl enable --now pcscd.socket

python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
./start.sh                                             # Windows: double-click start.bat
```

The app opens at http://localhost:8000.

**Before the first run, edit the settings at the top of `server.py`.**
- `ADMIN_USERNAME` and `ADMIN_PASSWORD` set the first administrator. The default password is a placeholder, so change it.
- `DEFAULT_LANG` sets the language of server messages and of the sample data created on the first run.
- `INSTITUTION_NAME` is optional. If you set it, your school's name appears on the screens.
- `GRADES` and `SECTIONS` set the courses.

Simulate a card tap without a reader:

```bash
curl -X POST localhost:8000/api/simulate-tap -H "Content-Type: application/json" -d '{"uid":"047636AB822681"}'
```

Only Python is needed to run it: the compiled interface (`public/js`) is included. Node is only needed to change the TypeScript sources (`npm install`, then `npm run dev`).

## Customizing

| What | Where |
|---|---|
| Colors and emblem | `--primary*`, `--accent*` and `--emblem` at the top of `public/styles.css` |
| Texts | `src/locales/es.ts` and `src/locales/en.ts` |
| Courses, currency limits, timeouts | Settings block in `server.py` |
| Amounts, rules, lessons | Inside the app, in the admin's *Concepts* and *Education* tabs |

## Project structure

```
classroom-bank/
├── server.py            Python stdlib server: NFC reader, SQLite, REST API, SSE
├── src/                 TypeScript sources
│   ├── main.ts · session.ts · reader.ts · api.ts · ui.ts · utils.ts · types.ts
│   ├── i18n.ts · locales/es.ts · locales/en.ts
│   └── views/           login · student · teacher · admin · transactions
├── public/              index.html · styles.css · js/ (generated)
├── tests/e2e_test.py    Playwright end-to-end test
└── start.sh · start.bat
```

## Tests

```bash
pip install -r tests/requirements.txt && playwright install chromium
python tests/e2e_test.py --lang es
python tests/e2e_test.py --lang en --shots screenshots/
```

Each run uses its own temporary database.

## Screenshots

| Teacher | Administrator |
|---|---|
| ![Teacher](docs/screenshots/05_teacher_class.png) | ![Admin](docs/screenshots/13_admin_summary.png) |
| ![Goals](docs/screenshots/07_student_goals.png) | ![Audit](docs/screenshots/14_admin_audit.png) |

## Privacy

The database stores information about minors. It stays on the school's computer, and `*.db` and `*.csv` files are ignored by git, so never commit a real database or class list. All names in the screenshots are fictitious.

## License

[MIT](LICENSE) © Saul Antonio Perez Alean
