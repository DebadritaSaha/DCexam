"""Fill the database with sample candidates so you can demo the Excel export.

Run once:   python seed.py
It does nothing if the database already has candidates.
"""
from app import app, get_db, init_db, sync_excel

SAMPLE = [
    ("Debadrita Sen", "2004-03-21", ["English", "Computer Science"]),
    ("Rahul Banerjee", "2003-11-02", ["Mathematics"]),
    ("Ananya Mukherjee", "2004-07-15", ["English", "Mathematics", "Computer Science"]),
    ("Arjun Das", "2003-01-28", ["Computer Science"]),
    ("Sneha Ghosh", "2004-09-09", ["English", "Mathematics"]),
    ("Soumya Chatterjee", "2003-05-30", ["Mathematics", "Computer Science"]),
    ("Priya Sharma", "2004-12-12", ["English"]),
    ("Rohan Mehta", "2003-08-19", ["Computer Science", "Mathematics"]),
    ("Ishita Roy", "2004-02-06", ["English", "Computer Science"]),
    ("Aditya Nair", "2003-10-24", ["Mathematics"]),
]

init_db()
with app.app_context():
    db = get_db()
    if db.execute("SELECT COUNT(*) FROM people").fetchone()[0]:
        print("Database already has candidates, nothing added.")
    else:
        for name, dob, subjects in SAMPLE:
            cur = db.execute("INSERT INTO people (name, date_of_birth) VALUES (?, ?)", (name, dob))
            for s in subjects:
                db.execute(
                    "INSERT INTO person_subjects (person_id, subject_id) "
                    "SELECT ?, id FROM subjects WHERE name = ?", (cur.lastrowid, s))
        db.commit()
        print(f"Added {len(SAMPLE)} sample candidates.")
    sync_excel()
    print("Excel file updated: DC-Exam-Registrations.xlsx")
