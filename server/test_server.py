"""Permission and data tests against a real server on a temporary database.

    python -m unittest discover -s server -v
"""
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

import server

ACCOUNTS = {u["username"]: u["password"] for u in server.seed_file()["users"]}


class Client:
    def __init__(self, port):
        self.port = port
        self.cookie = ""

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        sent = {"Cookie": self.cookie, "Content-Type": "application/json", **(headers or {})}
        connection.request(method, path, None if body is None else json.dumps(body), sent)
        response = connection.getresponse()
        raw = response.read()
        if response.getheader("Set-Cookie"):
            self.cookie = response.getheader("Set-Cookie").split(";")[0]
        connection.close()
        try:
            return response.status, json.loads(raw)
        except ValueError:
            return response.status, raw

    def post(self, action, body=None, headers=None):
        return self.request("POST", "/api/" + action, body or {}, headers)

    def state(self):
        return self.request("GET", "/api/state")[1]


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.server = server.make_server(Path(self.folder.name) / "test.db", 0)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.folder.cleanup()

    def sign_in(self, name):
        client = Client(self.port)
        status, _ = client.post("login", {"username": name, "password": ACCOUNTS[name]})
        self.assertEqual(status, 200)
        return client

    def exam(self, client, code):
        return next(e for e in client.state()["exams"] if e["courseCode"] == code)

    def test_sign_in_required_and_wrong_password(self):
        guest = Client(self.port)
        self.assertEqual(guest.request("GET", "/api/state")[0], 401)
        self.assertEqual(guest.post("login", {"username": "admin", "password": "nope"})[0], 401)
        for _ in range(4):
            guest.post("login", {"username": "admin", "password": "nope"})
        self.assertEqual(guest.post("login", {"username": "admin", "password": ACCOUNTS["admin"]})[0], 429)

    def test_private_files_are_not_served(self):
        guest = Client(self.port)
        for path in ("/server/seed_users.json", "/data/exams.db", "/server/server.py", "/../server/seed_users.json"):
            self.assertEqual(guest.request("GET", path)[0], 404)
        self.assertEqual(guest.request("GET", "/")[0], 200)

    def test_other_sites_are_refused(self):
        admin = self.sign_in("admin")
        self.assertEqual(admin.post("reset", headers={"Origin": "http://evil.example"})[0], 403)
        self.assertEqual(admin.post("reset", headers={"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(admin.request("GET", "/api/state", headers={"Host": "evil.example"})[0], 403)

    def test_students_can_only_view(self):
        student = self.sign_in("s060")
        ds = self.exam(student, "DS305")
        body = {**ds, "slot": "15:00"}
        for action in ("exams/add", "exams/update", "exams/delete", "rooms/append", "rooms/remove",
                       "review", "messages/reply", "reset"):
            self.assertEqual(student.post(action, body)[0], 403, action)
        self.assertEqual(self.exam(student, "DS305")["slot"], "12:00")
        self.assertEqual(student.state()["audit"], [])

    def test_teacher_change_waits_for_admin(self):
        teacher, admin, student = self.sign_in("teacher2"), self.sign_in("admin"), self.sign_in("s060")
        before = student.state()["version"]
        ds = self.exam(teacher, "DS305")
        self.assertEqual(teacher.post("exams/update", {**ds, "slot": "15:00", "students": None})[0], 200)
        seen = student.state()
        self.assertGreater(seen["version"], before)
        changed = self.exam(student, "DS305")
        self.assertEqual((changed["slot"], changed["status"]), ("15:00", "pending"))
        self.assertEqual(len(seen["enrollment"][str(changed["examId"])]), 70)
        review = {"examId": changed["examId"], "rev": changed["rev"], "verdict": "confirmed", "note": ""}
        self.assertEqual(teacher.post("review", review)[0], 403)
        self.assertEqual(admin.post("review", {**review, "verdict": "rejected"})[0], 400)  # reason needed
        self.assertEqual(admin.post("review", review)[0], 200)
        self.assertEqual(self.exam(admin, "DS305")["status"], "confirmed")
        self.assertTrue(admin.state()["audit"])

    def test_stale_edit_is_refused(self):
        teacher, admin = self.sign_in("teacher2"), self.sign_in("admin")
        old = self.exam(teacher, "DS305")
        self.assertEqual(admin.post("exams/update", {**old, "hall": "Hall D"})[0], 200)
        self.assertEqual(teacher.post("exams/update", {**old, "slot": "15:00"})[0], 409)

    def test_add_delete_and_bad_values(self):
        teacher = self.sign_in("teacher1")
        new = {"examId": 2000, "courseCode": "NEW1", "hall": "Hall A", "date": "2026-12-18",
               "slot": "15:00", "enrolledCount": 2, "students": [2, 1]}
        self.assertEqual(teacher.post("exams/add", new)[0], 200)
        self.assertEqual(teacher.post("exams/add", new)[0], 409)
        for bad in ({"date": "tomorrow"}, {"students": ["x"]}, {"courseCode": ""}, {"examId": 10 ** 30}):
            self.assertEqual(teacher.post("exams/add", {**new, "examId": 2001, **bad})[0], 400, bad)
        self.assertEqual(teacher.post("exams/delete", self.exam(teacher, "NEW1"))[0], 200)
        self.assertEqual(len(teacher.state()["exams"]), 9)

    def test_messages(self):
        student, other = self.sign_in("s060"), self.sign_in("s046")
        rao, khan = self.sign_in("teacher1"), self.sign_in("teacher2")
        self.assertEqual(student.post("messages/send", {"examId": 1063, "body": "Clash with DS305"})[0], 200)
        self.assertEqual(student.post("messages/send", {"examId": 1084, "body": "not mine"})[0], 403)
        message = rao.state()["messages"][0]
        self.assertEqual(khan.state()["messages"], [])
        self.assertEqual(other.state()["messages"], [])
        reply = {"id": message["id"], "reply": "Fixing it", "resolve": True}
        self.assertEqual(khan.post("messages/reply", reply)[0], 404)
        self.assertEqual(rao.post("messages/reply", reply)[0], 200)
        self.assertEqual(student.state()["messages"][0]["reply"], "Fixing it")

    def test_data_survives_restart(self):
        teacher = self.sign_in("teacher2")
        teacher.post("rooms/append", {"examId": 1015, "to": "Hall D", "reason": "AC fault", "apply": True})
        again = server.Store(Path(self.folder.name) / "test.db")
        exams = again.state({"id": 1, "name": "x", "role": "admin", "student_no": None})["exams"]
        self.assertEqual(next(e for e in exams if e["examId"] == 1015)["hall"], "Hall D")

    def test_reset_works_without_the_accounts_file(self):
        admin = self.sign_in("admin")
        original = server.seed_file
        server.seed_file = lambda: (_ for _ in ()).throw(FileNotFoundError("not on the host"))
        try:
            self.assertEqual(admin.post("reset")[0], 200)
        finally:
            server.seed_file = original
        self.assertTrue(self.exam(admin, "AI302")["teacherId"])

    def test_sign_out(self):
        admin = self.sign_in("admin")
        kept = admin.cookie
        admin.post("logout")
        admin.cookie = kept
        self.assertEqual(admin.request("GET", "/api/state")[0], 401)


if __name__ == "__main__":
    unittest.main()
