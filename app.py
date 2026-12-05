"""DC Exam: registration app (Flask + SQLite).

Run:  python app.py   ->   http://127.0.0.1:5000
"""
import csv
import io
import os
import sqlite3
import subprocess
import sys
from datetime import date, datetime

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from flask import Flask, Response, g, jsonify, render_template, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "registry.db")
EXCEL_PATH = os.path.join(BASE_DIR, "DC-Exam-Registrations.xlsx")
SUBJECTS = ["English", "Mathematics", "Computer Science"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS people (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    date_of_birth TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS subjects (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS person_subjects (
    person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    subject_id INTEGER NOT NULL REFERENCES subjects(id),
    PRIMARY KEY (person_id, subject_id)
);
"""

app = Flask(__name__)


# ---------- database ----------
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    with sqlite3.connect(DB_PATH) as db:
        db.executescript(SCHEMA)
        db.executemany(
            "INSERT OR IGNORE INTO subjects (name) VALUES (?)",
            [(s,) for s in SUBJECTS],
        )


def fetch_people(person_id=None):
    sql = """
        SELECT p.id, p.name, p.date_of_birth, p.created_at,
               GROUP_CONCAT(s.name, '|') AS subjects
        FROM people p
        LEFT JOIN person_subjects ps ON ps.person_id = p.id
        LEFT JOIN subjects s ON s.id = ps.subject_id
        {where}
        GROUP BY p.id
        ORDER BY p.id DESC
    """
    where, args = ("WHERE p.id = ?", (person_id,)) if person_id else ("", ())
    rows = get_db().execute(sql.format(where=where), args).fetchall()
    people = []
    for r in rows:
        chosen = set((r["subjects"] or "").split("|")) - {""}
        people.append({
            "id": r["id"],
            "name": r["name"],
            "date_of_birth": r["date_of_birth"],
            "created_at": r["created_at"],
            "subjects": [s for s in SUBJECTS if s in chosen],
        })
    return people


# ---------- validation ----------
def validate(payload):
    errors, clean = {}, {}

    name = " ".join(str(payload.get("name", "")).split())
    if len(name) < 2:
        errors["name"] = "Enter the candidate's full name (at least 2 characters)."
    elif len(name) > 100:
        errors["name"] = "Name must be 100 characters or fewer."
    clean["name"] = name

    dob_raw = str(payload.get("date_of_birth", "")).strip()
    try:
        dob = datetime.strptime(dob_raw, "%Y-%m-%d").date()
        if dob > date.today():
            errors["date_of_birth"] = "Date of birth can't be in the future."
        elif dob.year < 1900:
            errors["date_of_birth"] = "Enter a date after 1900."
    except ValueError:
        errors["date_of_birth"] = "Choose a valid date of birth."
    clean["date_of_birth"] = dob_raw

    subjects = payload.get("subjects", [])
    if not isinstance(subjects, list) or any(s not in SUBJECTS for s in subjects):
        errors["subjects"] = "One or more subjects are not recognised."
        subjects = []
    clean["subjects"] = list(dict.fromkeys(subjects))

    return clean, errors


# ---------- routes ----------
@app.get("/")
def index():
    return render_template("index.html", subjects=SUBJECTS)


@app.get("/api/people")
def list_people():
    return jsonify(fetch_people())


@app.post("/api/people")
def create_person():
    clean, errors = validate(request.get_json(silent=True) or {})
    if errors:
        return jsonify({"errors": errors}), 400

    db = get_db()
    cur = db.execute(
        "INSERT INTO people (name, date_of_birth) VALUES (?, ?)",
        (clean["name"], clean["date_of_birth"]),
    )
    person_id = cur.lastrowid
    for subject in clean["subjects"]:
        db.execute(
            "INSERT INTO person_subjects (person_id, subject_id) "
            "SELECT ?, id FROM subjects WHERE name = ?",
            (person_id, subject),
        )
    db.commit()
    response = jsonify(fetch_people(person_id)[0])
    response.status_code = 201
    response.headers["X-Excel-Synced"] = "true" if sync_excel() else "false"
    return response


@app.delete("/api/people/<int:person_id>")
def delete_person(person_id):
    db = get_db()
    cur = db.execute("DELETE FROM people WHERE id = ?", (person_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Record not found."}), 404
    return "", 204, {"X-Excel-Synced": "true" if sync_excel() else "false"}


def csv_safe(value):
    """Stop spreadsheet apps from running a name like =SUM(...) as a formula."""
    value = str(value)
    return "'" + value if value[:1] in ("=", "+", "-", "@") else value


@app.get("/export.csv")
def export_csv():
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Name", "Date of birth", "Subjects", "Saved at (UTC)"])
    for p in reversed(fetch_people()):
        writer.writerow([p["id"], csv_safe(p["name"]), p["date_of_birth"],
                         "; ".join(p["subjects"]), p["created_at"]])
    return Response(
        buf.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=dc-exam-registrations.csv"},
    )


def build_workbook(people):
    """Build the Excel workbook (Candidates sheet + Summary sheet) from a list of people."""
    people = list(reversed(people))          # oldest first, like a register
    wb = Workbook()

    ws = wb.active
    ws.title = "Candidates"
    ws.append(["ID", "Name", "Date of birth", "Age", "Subjects", "Saved at (UTC)"])
    today = date.today()
    for p in people:
        dob = datetime.strptime(p["date_of_birth"], "%Y-%m-%d").date()
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        ws.append([p["id"], p["name"], dob, age, ", ".join(p["subjects"]), p["created_at"]])
        ws.cell(ws.max_row, 2).data_type = "s"      # always text, never a formula
        ws.cell(ws.max_row, 3).number_format = "DD MMM YYYY"

    head_fill = PatternFill("solid", fgColor="17115E")
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head_fill
        cell.alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 26
    for i, width in enumerate([6, 30, 16, 8, 42, 22], start=1):
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions

    summary = wb.create_sheet("Summary")
    summary.append(["Subject", "Candidates"])
    for subject in SUBJECTS:
        summary.append([subject, sum(subject in p["subjects"] for p in people)])
    summary.append(["Total candidates", len(people)])
    for cell in summary[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head_fill
    summary.cell(summary.max_row, 1).font = Font(bold=True)
    summary.cell(summary.max_row, 2).font = Font(bold=True)
    summary.column_dimensions["A"].width = 26
    summary.column_dimensions["B"].width = 14
    return wb


def sync_excel():
    """Rewrite DC-Exam-Registrations.xlsx (in the project folder) from the database.

    Returns False if the file couldn't be written (usually because it is
    open in Excel). The data is still safe in the database, and the next
    save writes the whole file again.
    """
    try:
        build_workbook(fetch_people()).save(EXCEL_PATH)
        return True
    except OSError:
        return False


@app.get("/export.xlsx")
def export_xlsx():
    buf = io.BytesIO()
    build_workbook(fetch_people()).save(buf)
    return Response(
        buf.getvalue(),
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=dc-exam-registrations.xlsx"},
    )

@app.get("/api/excel")
def excel_status():
    exists = os.path.exists(EXCEL_PATH)
    return jsonify({
        "name": os.path.basename(EXCEL_PATH),
        "exists": exists,
        "updated_at": os.path.getmtime(EXCEL_PATH) if exists else None,
    })


@app.post("/api/excel/sync")
def excel_sync():
    ok = sync_excel()
    return jsonify({"ok": ok, "updated_at": os.path.getmtime(EXCEL_PATH) if ok else None})


@app.post("/api/excel/open")
def excel_open():
    """Open the Excel file on this computer (the app only runs locally)."""
    if request.remote_addr not in ("127.0.0.1", "::1"):
        return jsonify({"error": "Only available on the computer running the server."}), 403
    if not os.path.exists(EXCEL_PATH) and not sync_excel():
        return jsonify({"error": "The Excel file doesn't exist yet and couldn't be created."}), 500
    try:
        if os.name == "nt":
            os.startfile(EXCEL_PATH)                      # opens in Excel
        elif sys.platform == "darwin":
            subprocess.Popen(["open", EXCEL_PATH])
        else:
            subprocess.Popen(["xdg-open", EXCEL_PATH])
    except Exception:
        return jsonify({"error": "Couldn't open Excel. Open the file from the project folder instead."}), 500
    return jsonify({"ok": True})


init_db()
with app.app_context():
    sync_excel()

if __name__ == "__main__":
    app.run(debug=True)
