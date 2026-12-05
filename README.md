# DC Exam

Candidate registration web app. A form (name, date of birth, subjects) saves to a **SQLite database** through a **Flask** backend, and every saved candidate shows up in a live list.

## Run it

```bash
python -m venv venv
venv\Scripts\activate           # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000. The database file `registry.db` is created on first run.

## Structure

| Path | Purpose |
|---|---|
| `app.py` | Flask server, database schema, validation, REST API, CSV export |
| `templates/index.html` | Page markup |
| `static/style.css` | Styling |
| `static/app.js` | Form saving, list, search, delete, live stats |

## API

| Method | Route | Does |
|---|---|---|
| GET | `/api/people` | List all saved candidates |
| POST | `/api/people` | Save one (`name`, `date_of_birth` as YYYY-MM-DD, `subjects` list) |
| DELETE | `/api/people/<id>` | Delete one |
| GET | `/export.xlsx` | Download an Excel workbook (Candidates sheet + Summary sheet) |
| GET | `/export.csv` | Download everything as CSV |

## Excel file

Every Save or Delete also rewrites `DC-Exam-Registrations.xlsx` (in the project folder), so you can open it in Excel at any time and see the current data. Close the file in Excel before saving again, otherwise Windows blocks the update (the data is still saved in the database, and the next save fixes the file).

## Sample data and viewing the database

```bash
python seed.py      # adds 10 sample candidates (only if the database is empty)
```

The data lives in `registry.db`. Open it with the **SQLite Viewer** extension in VS Code, or with DB Browser for SQLite.

## Put it on GitHub

```bash
git init
git add .
git commit -m "Initial commit: DC Exam registration app"
git branch -M main
git remote add origin https://github.com/<your-username>/<repo-name>.git
git push -u origin main
```
