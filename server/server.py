"""
Web server and database for the exam checker.

On your own computer it uses SQLite and needs only the standard library.
Hosted (see api/index.py) it uses the Postgres database in DATABASE_URL.

    python server/server.py            then open http://127.0.0.1:8000

Roles
  student  view the timetable and own schedule, message a teacher
  teacher  add, change and delete exams, log room changes, answer messages
  admin    everything a teacher can do, plus confirm or reject records
"""
import argparse
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import sys
import threading
import time
from urllib.parse import parse_qs, urlsplit
from contextlib import closing
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "python"))

import structures as dsa  # noqa: E402
from sample import load_sample  # noqa: E402

HOSTED = bool(os.environ.get("VERCEL"))

# Only these files are ever served. The database and passwords are not in the list.
STATIC = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/src/style.css": ("src/style.css", "text/css"),
    "/src/dsa/structures.js": ("src/dsa/structures.js", "text/javascript"),
    "/src/dsa/sample.js": ("src/dsa/sample.js", "text/javascript"),
    "/src/ui/svg.js": ("src/ui/svg.js", "text/javascript"),
    "/src/ui/app.js": ("src/ui/app.js", "text/javascript"),
    "/src/ui/online.js": ("src/ui/online.js", "text/javascript"),
}
CSP = ("default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
       "font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'")
SESSION_SECONDS = 8 * 3600
HASH_ROUNDS = 200_000
MAX_BODY = 64 * 1024

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS login_failures (username TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
  salt BLOB NOT NULL, password_hash BLOB NOT NULL,
  email TEXT, office TEXT, phone TEXT, student_no INTEGER);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT, exam_id INTEGER UNIQUE NOT NULL,
  course_code TEXT NOT NULL, hall TEXT NOT NULL, date TEXT NOT NULL, slot TEXT NOT NULL,
  enrolled_count INTEGER NOT NULL, students TEXT NOT NULL, teacher_id INTEGER,
  status TEXT NOT NULL, review_note TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS room_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, exam_id INTEGER, course_code TEXT,
  from_hall TEXT, to_hall TEXT, reason TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, student_id INTEGER NOT NULL, teacher_id INTEGER NOT NULL,
  exam_id INTEGER, body TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, replied_at TEXT);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT, action TEXT, detail TEXT, at TEXT);
"""


class Refused(Exception):
    """A request that is not allowed or not valid."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def hash_password(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, HASH_ROUNDS)


def token_hash(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def seed_file():
    """Accounts to create. seed_users.json is private; the example is the fallback."""
    private = ROOT / "server" / "seed_users.json"
    chosen = os.environ.get("SEED_FILE") or (private if private.exists() else ROOT / "server" / "seed_users.example.json")
    return json.loads(Path(chosen).read_text(encoding="utf-8"))


def postgres_schema():
    return (SCHEMA.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "BIGSERIAL PRIMARY KEY")
            .replace("id INTEGER PRIMARY KEY, username", "id BIGSERIAL PRIMARY KEY, username")
            .replace("exam_id INTEGER", "exam_id BIGINT").replace("BLOB", "BYTEA")
            .replace(" REAL ", " DOUBLE PRECISION "))


class Row(dict):
    """A Postgres row readable by column name or position, like sqlite3.Row."""

    def __getitem__(self, key):
        return list(self.values())[key] if isinstance(key, int) else super().__getitem__(key)


def row_factory(cursor):
    names = [column.name for column in cursor.description or ()]
    return lambda values: Row(zip(names, values))


class Postgres:
    """Gives a psycopg connection the same small interface as sqlite3."""

    def __init__(self, url):
        import psycopg
        self.connection = psycopg.connect(url, row_factory=row_factory, prepare_threshold=None)

    def execute(self, sql, args=()):
        return self.connection.execute(sql.replace("%", "%%").replace("?", "%s"), args)

    def commit(self):
        self.connection.commit()

    def rollback(self):
        self.connection.rollback()

    def close(self):
        self.connection.close()


def text_field(body, key, limit, required=True):
    value = body.get(key, "")
    if not isinstance(value, str):
        raise Refused(400, f"{key} must be text.")
    value = value.strip()
    if required and not value:
        raise Refused(400, f"Please fill in {key}.")
    if len(value) > limit:
        raise Refused(400, f"{key} is too long (limit {limit} characters).")
    return value


def int_field(body, key):
    value = body.get(key)
    if isinstance(value, bool) or not isinstance(value, int):
        raise Refused(400, f"{key} must be a whole number.")
    return value


class Store:
    """All database work. One short connection per operation."""

    def __init__(self, target, setup=True):
        """target is an SQLite file path or a postgres:// address."""
        self.target = str(target)
        self.postgres = self.target.startswith(("postgres://", "postgresql://"))
        self.write_lock = threading.RLock()
        if setup:
            self.set_up()

    def set_up(self):
        """Creates tables, accounts and sample data. Safe to run again."""
        if not self.postgres:
            Path(self.target).parent.mkdir(parents=True, exist_ok=True)
        with self.db() as db:
            if self.postgres:
                db.execute(postgres_schema())
            else:
                db.executescript(SCHEMA)
            db.execute("INSERT INTO meta (key, value) VALUES ('version', 1) ON CONFLICT (key) DO NOTHING")
            self.add_missing_users(db)
            if db.execute("SELECT COUNT(*) FROM exams").fetchone()[0] == 0:
                self.load_sample_data(db)

    def db(self):
        """Use as `with store.db() as db:`. Commits on success, always closes."""
        if self.postgres:
            return _Session(Postgres(self.target))
        connection = sqlite3.connect(self.target, timeout=10)
        connection.row_factory = sqlite3.Row
        return _Session(connection)

    @staticmethod
    def version(db):
        """Goes up on every change; browsers poll it to stay current."""
        return db.execute("SELECT value FROM meta WHERE key = 'version'").fetchone()[0]

    def add_missing_users(self, db):
        seed = seed_file()
        for user in seed["users"]:
            if db.execute("SELECT 1 FROM users WHERE username = ?", (user["username"],)).fetchone():
                continue
            salt = secrets.token_bytes(16)
            db.execute(
                "INSERT INTO users (username, name, role, salt, password_hash, email, office, phone, student_no) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (user["username"], user["name"], user["role"], salt, hash_password(user["password"], salt),
                 user.get("email"), user.get("office"), user.get("phone"), user.get("student_no")))
        for user in seed["users"]:
            row = db.execute("SELECT id FROM users WHERE username = ?", (user["username"],)).fetchone()
            for course in user.get("courses", []):
                db.execute("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING",
                           ("course:" + course, row["id"]))

    def load_sample_data(self, db):
        exams, enrollment, room_log = load_sample()
        # who teaches what is kept in the database: the accounts file is not on the host
        owner = {row["key"][7:]: row["value"]
                 for row in db.execute("SELECT key, value FROM meta WHERE key LIKE 'course:%'")}
        for table in ("exams", "room_log", "messages"):
            db.execute(f"DELETE FROM {table}")
        for exam in exams:
            db.execute(
                "INSERT INTO exams (exam_id, course_code, hall, date, slot, enrolled_count, students, "
                "teacher_id, status, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)",
                (exam["exam_id"], exam["course_code"], exam["hall"], exam["date"], exam["slot"],
                 exam["enrolled_count"], json.dumps(enrollment[exam["exam_id"]]),
                 owner.get(exam["course_code"]), "sample data", now()))
        for change in room_log:
            db.execute("INSERT INTO room_log (exam_id, course_code, from_hall, to_hall, reason, created_at) "
                       "VALUES (?, ?, ?, ?, ?, ?)",
                       (change["exam_id"], change["course_code"], change["from"], change["to"],
                        change["reason"], now()))

    # ------------------------------------------------------------ sign in
    def login(self, username, password):
        with self.db() as db:
            user = db.execute("SELECT * FROM users WHERE username = ?", (username.lower(),)).fetchone()
            salt = user["salt"] if user else b"0" * 16
            attempt = hash_password(password, salt)  # same work even for unknown names
            if not user or not hmac.compare_digest(attempt, user["password_hash"]):
                raise Refused(401, "Wrong username or password.")
            token = secrets.token_urlsafe(32)
            db.execute("DELETE FROM sessions WHERE expires < ?", (time.time(),))
            db.execute("INSERT INTO sessions VALUES (?, ?, ?)",
                       (token_hash(token), user["id"], time.time() + SESSION_SECONDS))
            return token

    @staticmethod
    def _user(db, token):
        if not token:
            return None
        row = db.execute(
            "SELECT u.id, u.name, u.role, u.student_no FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE s.token_hash = ? AND s.expires > ?", (token_hash(token), time.time())).fetchone()
        return dict(row) if row else None

    def user_for(self, token):
        with self.db() as db:
            return self._user(db, token)

    def version_for(self, token):
        with self.db() as db:
            if not self._user(db, token):
                raise Refused(401, "Please sign in.")
            return self.version(db)

    # Wrong-password counts live in the database so every server instance sees them.
    def locked_out(self, username):
        with self.db() as db:
            db.execute("DELETE FROM login_failures WHERE at < ?", (time.time() - 300,))
            return db.execute("SELECT COUNT(*) FROM login_failures WHERE username = ?",
                              (username,)).fetchone()[0] >= 5

    def note_failure(self, username):
        with self.db() as db:
            db.execute("INSERT INTO login_failures (username, at) VALUES (?, ?)", (username, time.time()))

    def logout(self, token):
        with self.db() as db:
            db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(token),))

    # ------------------------------------------------------------ reading
    def state(self, me):
        with self.db() as db:
            version = self.version(db)
            exams, enrollment = [], {}
            for row in db.execute("SELECT * FROM exams ORDER BY id"):
                exams.append({"examId": row["exam_id"], "courseCode": row["course_code"], "hall": row["hall"],
                              "date": row["date"], "slot": row["slot"], "enrolledCount": row["enrolled_count"],
                              "teacherId": row["teacher_id"], "status": row["status"],
                              "reviewNote": row["review_note"], "rev": row["rev"],
                              "updatedBy": row["updated_by"], "updatedAt": row["updated_at"]})
                enrollment[row["exam_id"]] = json.loads(row["students"])
            room_log = [{"examId": r["exam_id"], "courseCode": r["course_code"], "from": r["from_hall"],
                         "to": r["to_hall"], "reason": r["reason"]}
                        for r in db.execute("SELECT * FROM room_log ORDER BY id")]
            teachers = [dict(r) for r in db.execute(
                "SELECT id, name, email, office, phone FROM users WHERE role = 'teacher' ORDER BY name")]

            where, args = "", ()
            if me["role"] == "student":
                where, args = "WHERE m.student_id = ?", (me["id"],)
            elif me["role"] == "teacher":
                where, args = "WHERE m.teacher_id = ?", (me["id"],)
            messages = [dict(r) for r in db.execute(
                "SELECT m.id, m.exam_id AS \"examId\", m.body, m.reply, m.status, m.created_at AS \"createdAt\", "
                "m.replied_at AS \"repliedAt\", s.name AS \"studentName\", t.name AS \"teacherName\", e.course_code AS \"courseCode\" "
                "FROM messages m JOIN users s ON s.id = m.student_id JOIN users t ON t.id = m.teacher_id "
                f"LEFT JOIN exams e ON e.exam_id = m.exam_id {where} ORDER BY m.id DESC", args)]
            audit = []
            if me["role"] == "admin":
                audit = [dict(r) for r in db.execute(
                    "SELECT who, action, detail, at FROM audit ORDER BY id DESC LIMIT 100")]
        return {"me": {"id": me["id"], "name": me["name"], "role": me["role"], "studentNo": me["student_no"]},
                "version": version, "exams": exams, "enrollment": enrollment, "roomLog": room_log,
                "teachers": teachers, "messages": messages, "audit": audit}

    # ------------------------------------------------------------ changing
    def change(self, me, action, body):
        """Checks the role, applies one change, records it, notifies browsers."""
        handlers = {
            "exams/add": (("teacher", "admin"), self.add_exam),
            "exams/update": (("teacher", "admin"), self.update_exam),
            "exams/delete": (("teacher", "admin"), self.delete_exam),
            "rooms/append": (("teacher", "admin"), self.append_room),
            "rooms/remove": (("teacher", "admin"), self.remove_room),
            "review": (("admin",), self.review),
            "messages/send": (("student",), self.send_message),
            "messages/reply": (("teacher", "admin"), self.reply_message),
            "reset": (("admin",), self.reset),
        }
        if action not in handlers:
            raise Refused(404, "Unknown action.")
        roles, handler = handlers[action]
        if me["role"] not in roles:
            raise Refused(403, "Your account is not allowed to do that.")
        with self.write_lock:
            with self.db() as db:
                detail = handler(db, me, body)
                db.execute("INSERT INTO audit (who, action, detail, at) VALUES (?, ?, ?, ?)",
                           (me["name"], action, detail, now()))
                db.execute("UPDATE meta SET value = value + 1 WHERE key = 'version'")
        return {"ok": True, "detail": detail}

    @staticmethod
    def _status_for(me):
        return "confirmed" if me["role"] == "admin" else "pending"

    def _current(self, db, body):
        """The exam being changed, refusing if someone else changed it first."""
        row = db.execute("SELECT * FROM exams WHERE exam_id = ?" + (" FOR UPDATE" if self.postgres else ""),
                         (int_field(body, "examId"),)).fetchone()
        if not row:
            raise Refused(404, "That exam no longer exists.")
        if int_field(body, "rev") != row["rev"]:
            raise Refused(409, "Someone else changed this exam. Click it again to load the new version.")
        return row

    @staticmethod
    def _students(body):
        students = body.get("students")
        if students is None:
            return None
        if (not isinstance(students, list) or len(students) > 2000
                or any(type(n) is not int or not 0 < n < 10000 for n in students)):
            raise Refused(400, "The student list is not valid.")
        return dsa.sorted_unique_ints(students)

    @staticmethod
    def _record(body):
        result = dsa.normalize_record({
            "exam_id": body.get("examId"), "course_code": text_field(body, "courseCode", 12),
            "hall": text_field(body, "hall", 30), "date": body.get("date"), "slot": body.get("slot"),
            "enrolled_count": body.get("enrolledCount")})
        if "error" in result:
            raise Refused(400, result["error"])
        return result["rec"]

    @staticmethod
    def _teacher(db, body, fallback):
        teacher_id = body.get("teacherId")
        if teacher_id is None:
            return fallback
        if not db.execute("SELECT 1 FROM users WHERE id = ? AND role = 'teacher'", (teacher_id,)).fetchone():
            raise Refused(400, "Pick a teacher from the list.")
        return teacher_id

    def add_exam(self, db, me, body):
        rec = self._record(body)
        students = self._students(body) or []
        if db.execute("SELECT 1 FROM exams WHERE exam_id = ?", (rec["exam_id"],)).fetchone():
            raise Refused(409, f"Exam ID {rec['exam_id']} already exists.")
        teacher = self._teacher(db, body, me["id"] if me["role"] == "teacher" else None)
        db.execute(
            "INSERT INTO exams (exam_id, course_code, hall, date, slot, enrolled_count, students, teacher_id, "
            "status, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (rec["exam_id"], rec["course_code"], rec["hall"], rec["date"], rec["slot"],
             len(students) if students else rec["enrolled_count"], json.dumps(students), teacher,
             self._status_for(me), me["name"], now()))
        return f"Added {rec['course_code']} ({rec['exam_id']})"

    def update_exam(self, db, me, body):
        old = self._current(db, body)
        rec = self._record(body)
        students = self._students(body)
        if students is None:
            students = json.loads(old["students"])
        db.execute(
            "UPDATE exams SET course_code = ?, hall = ?, date = ?, slot = ?, enrolled_count = ?, students = ?, "
            "teacher_id = ?, status = ?, review_note = '', rev = rev + 1, updated_by = ?, updated_at = ? "
            "WHERE exam_id = ?",
            (rec["course_code"], rec["hall"], rec["date"], rec["slot"],
             len(students) if students else rec["enrolled_count"], json.dumps(students),
             self._teacher(db, body, old["teacher_id"]), self._status_for(me), me["name"], now(), rec["exam_id"]))
        changed = [f"{name} {old[name]} to {rec[name]}" for name in ("course_code", "hall", "date", "slot")
                   if old[name] != rec[name]]
        return f"Updated {rec['course_code']} ({rec['exam_id']}): {', '.join(changed) or 'details'}"

    def delete_exam(self, db, me, body):
        old = self._current(db, body)
        db.execute("DELETE FROM exams WHERE exam_id = ?", (old["exam_id"],))
        return (f"Deleted {old['course_code']} ({old['exam_id']}), was {old['hall']} "
                f"{old['date']} {old['slot']}")

    def append_room(self, db, me, body):
        exam = db.execute("SELECT * FROM exams WHERE exam_id = ?", (int_field(body, "examId"),)).fetchone()
        if not exam:
            raise Refused(404, "Pick an exam.")
        to = text_field(body, "to", 30)
        reason = text_field(body, "reason", 120, required=False) or "no reason given"
        if to == exam["hall"]:
            raise Refused(400, f"{exam['course_code']} is already in {to}.")
        db.execute("INSERT INTO room_log (exam_id, course_code, from_hall, to_hall, reason, created_at) "
                   "VALUES (?, ?, ?, ?, ?, ?)",
                   (exam["exam_id"], exam["course_code"], exam["hall"], to, reason, now()))
        if body.get("apply") is True:
            db.execute("UPDATE exams SET hall = ?, status = ?, review_note = '', rev = rev + 1, updated_by = ?, "
                       "updated_at = ? WHERE exam_id = ?",
                       (to, self._status_for(me), me["name"], now(), exam["exam_id"]))
        return f"Room change {exam['course_code']}: {exam['hall']} to {to} ({reason})"

    def remove_room(self, db, me, body):
        oldest = db.execute("SELECT * FROM room_log ORDER BY id LIMIT 1").fetchone()
        if not oldest:
            raise Refused(404, "The log is empty.")
        db.execute("DELETE FROM room_log WHERE id = ?", (oldest["id"],))
        return f"Removed oldest notice: {oldest['course_code']}"

    def review(self, db, me, body):
        exam = self._current(db, body)
        verdict = body.get("verdict")
        if verdict not in ("confirmed", "rejected"):
            raise Refused(400, "Choose confirm or reject.")
        note = text_field(body, "note", 300, required=verdict == "rejected")
        db.execute("UPDATE exams SET status = ?, review_note = ?, rev = rev + 1 WHERE exam_id = ?",
                   (verdict, note, exam["exam_id"]))
        return f"{verdict.title()} {exam['course_code']} ({exam['exam_id']}){': ' + note if note else ''}"

    def send_message(self, db, me, body):
        exam = db.execute("SELECT * FROM exams WHERE exam_id = ?", (int_field(body, "examId"),)).fetchone()
        if not exam:
            raise Refused(404, "Pick an exam.")
        if me["student_no"] not in json.loads(exam["students"]):
            raise Refused(403, "You can only message about your own exams.")
        if not exam["teacher_id"]:
            raise Refused(400, "No teacher is assigned to that exam. Contact the exam cell.")
        waiting = db.execute("SELECT COUNT(*) FROM messages WHERE student_id = ? AND status = 'open'",
                             (me["id"],)).fetchone()[0]
        if waiting >= 10:
            raise Refused(429, "You have 10 unanswered messages. Wait for a reply first.")
        db.execute("INSERT INTO messages (student_id, teacher_id, exam_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
                   (me["id"], exam["teacher_id"], exam["exam_id"], text_field(body, "body", 500), now()))
        return f"Message about {exam['course_code']}"

    def reply_message(self, db, me, body):
        message = db.execute("SELECT * FROM messages WHERE id = ?", (int_field(body, "id"),)).fetchone()
        if not message or (me["role"] == "teacher" and message["teacher_id"] != me["id"]):
            raise Refused(404, "Message not found.")
        reply = text_field(body, "reply", 500)
        db.execute("UPDATE messages SET reply = ?, status = ?, replied_at = ? WHERE id = ?",
                   (reply, "resolved" if body.get("resolve") is True else "answered", now(), message["id"]))
        return f"Replied to message {message['id']}"

    def reset(self, db, me, body):
        self.load_sample_data(db)
        return "Restored the sample timetable"


class _Session:
    def __init__(self, connection):
        self.connection = connection

    def __enter__(self):
        return self.connection

    def __exit__(self, kind, value, trace):
        with closing(self.connection):
            if kind is None:
                self.connection.commit()
            else:
                self.connection.rollback()


class Handler(BaseHTTPRequestHandler):
    store = None  # set by make_server

    def log_message(self, *args):
        pass

    def send(self, status, content, content_type="application/json", headers=()):
        data = content if isinstance(content, bytes) else json.dumps(content).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", CSP)
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def token(self):
        cookie = SimpleCookie(self.headers.get("Cookie", ""))
        return cookie["session"].value if "session" in cookie else None

    def check_host(self):
        if HOSTED:
            return
        port = self.server.server_address[1]
        if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            raise Refused(403, "Open the site at http://127.0.0.1 or http://localhost.")

    def signed_in(self):
        user = self.store.user_for(self.token())
        if not user:
            raise Refused(401, "Please sign in.")
        return user

    def route(self):
        """The path asked for. Vercel passes the API part as ?route=."""
        parts = urlsplit(self.path)
        route = parse_qs(parts.query).get("route")
        return "/api/" + route[0] if route else parts.path

    def do_GET(self):
        try:
            self.check_host()
            path = self.route()
            if path in STATIC:
                name, content_type = STATIC[path]
                self.send(200, (ROOT / name).read_bytes(), content_type)
            elif path == "/api/state":
                self.send(200, self.store.state(self.signed_in()))
            elif path == "/api/version":
                self.send(200, {"version": self.store.version_for(self.token())})
            else:
                self.send(404, {"error": "Not found."})
        except Refused as refusal:
            self.send(refusal.status, {"error": refusal.message})

    def do_POST(self):
        try:
            self.check_host()
            # A form on another website cannot send JSON or fake the Origin header.
            origin = self.headers.get("Origin")
            if origin and origin != ("https://" if HOSTED else "http://") + self.headers.get("Host", ""):
                raise Refused(403, "Request came from another site.")
            if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                raise Refused(415, "Send JSON.")
            try:
                length = int(self.headers.get("Content-Length", 0))
                if not 0 <= length <= MAX_BODY:
                    raise Refused(413, "Request is too large.")
                body = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                raise Refused(400, "Bad request.")
            if not isinstance(body, dict):
                raise Refused(400, "Bad request.")

            path = self.route()
            if path == "/api/login":
                self.login(body)
            elif path == "/api/logout":
                self.signed_in()
                self.store.logout(self.token())
                self.send(200, {"ok": True},
                          headers=[("Set-Cookie", self.cookie("", 0))])
            elif path.startswith("/api/"):
                self.send(200, self.store.change(self.signed_in(), path[5:], body))
            else:
                raise Refused(404, "Not found.")
        except Refused as refusal:
            self.send(refusal.status, {"error": refusal.message})
        except Exception as error:  # database refused a value; details go to the log only
            print("request failed:", type(error).__name__, error, file=sys.stderr)
            self.send(400, {"error": "Could not save that. Check the values and try again."})

    def login(self, body):
        username = text_field(body, "username", 40).lower()
        password = body.get("password")
        if not isinstance(password, str) or len(password) > 200:
            raise Refused(400, "Please fill in password.")
        if self.store.locked_out(username):
            raise Refused(429, "Too many wrong tries. Wait 5 minutes.")
        try:
            token = self.store.login(username, password)
        except Refused:
            self.store.note_failure(username)
            raise
        self.send(200, {"ok": True}, headers=[("Set-Cookie", self.cookie(token, SESSION_SECONDS))])

    @staticmethod
    def cookie(value, seconds):
        secure = "; Secure" if HOSTED else ""
        return f"session={value}; Max-Age={seconds}; Path=/; HttpOnly; SameSite=Strict{secure}"


def make_server(db_path, port):
    handler = type("BoundHandler", (Handler,), {"store": Store(db_path)})
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    server.daemon_threads = True
    return server


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--db", default=str(ROOT / "data" / "exams.db"))
    args = parser.parse_args()
    server = make_server(args.db, args.port)
    print(f"Open http://127.0.0.1:{args.port}   (accounts: server/seed_users.json)", flush=True)
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
