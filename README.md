# GATE Practice Portal

A local, browser-based practice portal for **GATE Computer Science (CS)** tests. It runs entirely on your own machine with Flask and vanilla JavaScript — no accounts, no cloud backend, and no external runtime dependencies.

---

## Features

- **337 tests across 5 series** (`GO Classes`, `Made Easy`, `PW`, `Zeal`, `GO 2027 Mock Tests`), with question and solution images stored locally under `data/`.
- **Clean, GATE-aligned filtering:**
  - **5 test types** (`All types`): `Mock Tests`, `Subject Wise`, `Topic Wise`, `Previous Year Papers`, `Demo`.
  - **13 subjects** (`All subjects`): `Algorithms`, `C Programming`, `Compiler Design`, `Computer Networks`, `Computer Organization and Architecture`, `Data Structures`, `Database Management System`, `Digital Logic`, `Discrete Mathematics`, `Engineering Mathematics`, `General Aptitude`, `Operating System`, `Theory of Computation`.
  - Non-subject tests (mocks, full-syllabus, PYQs, demo, multi-subject) stay under **All types** rather than cluttering **All subjects**.
- **Exam runner:**
  - Section tabs, question palette (Not visited / Not answered / Answered / Marked), image zoom (`A−` / `A+`), and light/dark theme.
  - Auto-saved progress and resumable timer (closing the browser pauses your attempt).
  - Built-in GATE-style **Scientific Calculator** (`Alt+C`) with a custom expression parser (no `eval()`).
- **Scoring & review:**
  - Auto-evaluates `MCQ`, `MSQ`, and `NAT` questions (with `0` negative marking strictly enforced for all `MSQ` and `NAT` questions).
  - Section-wise breakdown, post-test review filters, and custom answer key editor/importer (`.txt` / `.csv` or inline per question).
  - **My Progress** dashboard with score trend chart, subject-wise averages, and JSON export (`/api/history`).

---

## Test Library & Solutions

Questions (`q*.png`) and solutions (`s*.png`) are stored as cropped PNG images inside `data/<series>/<test_id>/`, with structured answer keys (`ans`, optional NAT `rng`) in `meta.json`.

| Series | Tests | Answer Keys | Solution Images (`s*.png`) |
|---|---:|---|---|
| **Made Easy (`me`)** | 49 | 49 / 49 full | 49 / 49 worked explanations (1,649 PNGs) |
| **PW (`pw`)** | 85 | 85 / 85 full | 85 / 85 worked explanations (2,560 PNGs) |
| **Zeal (`zeal`)** | 75 | 75 / 75 full | 75 / 75 worked explanations (2,820 PNGs) |
| **GO Classes (`go`)** | 112 | 111 full, 1 partial | 57 / 112 worked explanations (2,295 PNGs); 55 answer-key only |
| **GO 2027 Mock Tests (`bijzli`)** | 16 | 12 full, 4 partial | 16 / 16 answer-key + correct option only (1,040 PNGs) |

---

## Requirements

- **Python 3.9+**
- Internet access **once** during initial setup to install `flask` (from `requirements.txt`).

---

## Setup & Running

### 1. Clone the repository

```bash
git clone https://github.com/priyajitbiswal/Gate-Test-Portal-WebV.git
cd Gate-Test-Portal-WebV
```

### 2. Create a virtual environment and install dependencies

**Using `uv` (recommended):**

```powershell
uv venv .venv
uv pip install -r requirements.txt --python .venv\Scripts\python.exe
```

**Or using standard `venv` (Windows):**

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

*(On macOS/Linux, use `.venv/bin/python` instead of `.venv\Scripts\python.exe`.)*

### 3. Start the portal

```powershell
.venv\Scripts\python.exe run.py
```

The server starts on `http://127.0.0.1:47124/` (or another free port if `47124` is busy) and opens your browser automatically. Keep the terminal window open while practising; close it or press `Ctrl+C` to stop.

*(On Windows, you can also double-click `Start GATE Portal.bat`, which sets up `.venv` if needed and runs `run.py`.)*

---

## Keyboard Shortcuts (During a Test)

| Key | Action |
|---|---|
| `A` / `B` / `C` / `D` | Select option (`MCQ` / `MSQ`) |
| `M` | Toggle **Mark for review** on the current question |
| `←` / `P` | Previous question |
| `→` / `N` | Next question |
| `Alt + C` | Toggle scientific calculator |

Modifier shortcuts (`Ctrl+C`, `Ctrl+A`, `Alt+D`, etc.) are ignored by the exam handler so browser shortcuts work normally.

---

## Optional Tools

- **Attach solution PDFs (`import_solutions.py`):** Drop GO Classes solution PDFs (or `.solpack` folders) into `./solutions/`. New or changed files are detected on startup (requires `pdfplumber` and `Pillow` for PDFs).
- **Import result report PDFs (`import_report_pdf.py`):** Convert BIJZLI-style report PDFs into `data/<series>/<id>/` (requires `PyMuPDF`, `Pillow`, and `numpy`).

---

## Where Your Data Is Stored

| Data | Location |
|---|---|
| Attempts, saved answers, timers, scores | `portal.db` (SQLite database in the project root) |
| Custom answer keys added/edited in the UI | `data/keys/<series>__<test_id>.json` |
| UI preferences (theme, question zoom) | Browser `localStorage` (`theme`, `zoom`) |

To move your test history to another copy of the portal, copy `portal.db` (and `data/keys/` if you added custom keys). Both are git-ignored.

---

## Privacy & Security

- **Localhost only:** `run.py` binds strictly to `127.0.0.1` (`debug=False`), so other computers on your network or the internet cannot reach it.
- **Request protections:** Rejects unexpected `Host` headers (DNS rebinding protection), blocks cross-origin state-changing requests via `Origin` checks, and sends `X-Content-Type-Options: nosniff` and `X-Frame-Options: DENY`.
- **No runtime network calls:** Fonts (`JetBrains Mono`, `Caveat`) are bundled locally in `static/fonts/`. The only external URL in the UI is an optional footer donation link in `static/index.html` that only opens if clicked.
- **Safe coding practices:** Parameterized SQLite queries, strict path validation (`^[A-Za-z0-9_.-]+$`), HTML escaping for dynamic UI output, and a custom math parser in `static/calc.js` (no `eval()`).

---

## Changes in This Fork

- Normalized duplicate/inconsistent subject names into the 13 canonical GATE CS subjects and removed non-subject labels from **All subjects**.
- Consolidated test types into 5 canonical groups (`Mock Tests`, `Subject Wise`, `Topic Wise`, `Previous Year Papers`, `Demo`).
- Fixed 2 mislabeled multi-answer `MCQ` questions (`MSQ`) and enforced `0` negative marking on all `MSQ` and `NAT` questions.
- Fixed a SQLite aggregation bug that miscounted attempts when retaking a previously submitted test.
- Fixed partial custom key badge detection in `/api/tests`, hardened `/api/attempt/<id>/save` payload validation, and added explicit UTF-8 file handling.
- Ignored modifier key combos (`Ctrl`/`Alt`/`Meta`) in exam shortcuts (keeping `Alt+C` for the calculator) and added minor frontend safety guards.
