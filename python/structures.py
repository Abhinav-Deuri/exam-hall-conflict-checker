"""
Exam Hall & Timetable Conflict Checker - data structures and algorithms.

Everything here is written by hand. No sort() / sorted(), no set for traversal,
no graph or data-structure library. Every comparison, shift, swap, pointer step
and traversal step is counted in a `counts` dictionary, so each operation can
show exactly what it cost.

Big-O notation: n = records in the table, s = students in one exam,
V/E = graph vertices/edges, h = BST height.
"""
import re

COUNT_KEYS = ("comparisons", "swaps", "shifts", "pointer_steps", "traversal_steps", "writes")


# ------------------------------------------------------------------ counts
def new_counts():
    """O(1). Fresh zeroed counter."""
    return {key: 0 for key in COUNT_KEYS}


def add_counts(a, b):
    """O(1). Adds counter b into counter a."""
    for key in COUNT_KEYS:
        a[key] += b[key]
    return a


# -------------------------------------------------------------- date / time
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def days_from_civil(y, m, d):
    """O(1). Days since 1970-01-01 for a calendar date."""
    if m <= 2:
        y -= 1
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def start_minutes(date, slot):
    """O(1). Start time of an exam as one number of minutes, used for gaps."""
    y, m, d = (int(part) for part in date.split("-"))
    hours, minutes = (int(part) for part in slot.split(":"))
    return days_from_civil(y, m, d) * 1440 + hours * 60 + minutes


def start_key(rec):
    """O(1). Sortable key such as "2026-12-15T12:00"."""
    return rec["date"] + "T" + rec["slot"]


def format_date(date):
    """O(1). "2026-12-15" becomes "15 Dec"."""
    _, m, d = date.split("-")
    return f"{int(d)} {MONTHS[int(m) - 1]}"


def fmt_student(n):
    """O(1). Student number 46 becomes "S046"."""
    return f"S{n:03d}"


# ------------------------------------------------------------ record checks
def _whole_number(value):
    """O(1). The value as an int, or None when it is not a whole number."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return int(number) if number.is_integer() else None


def _clean(value):
    return "" if value is None else str(value).strip()


def normalize_record(raw):
    """O(1). Checks and tidies one exam record. Returns {"rec"} or {"error"}."""
    exam_id = _whole_number(raw.get("exam_id"))
    if exam_id is None or exam_id <= 0:
        return {"error": "Exam ID must be a positive integer."}
    course = _clean(raw.get("course_code")).upper()
    if not course:
        return {"error": "Course code is required."}
    hall = _clean(raw.get("hall"))
    if not hall:
        return {"error": "Hall is required."}
    date = _clean(raw.get("date"))
    dm = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", date)
    if not dm or not 1 <= int(dm[2]) <= 12 or not 1 <= int(dm[3]) <= 31:
        return {"error": "Date must be YYYY-MM-DD."}
    sm = re.fullmatch(r"(\d{1,2}):(\d{2})", _clean(raw.get("slot")))
    if not sm or int(sm[1]) > 23 or int(sm[2]) > 59:
        return {"error": "Slot must be HH:MM."}
    slot = f"{int(sm[1]):02d}:{sm[2]}"
    enrolled = _whole_number(raw.get("enrolled_count"))
    if enrolled is None or enrolled < 0:
        return {"error": "Enrolled count must be a whole number."}
    return {"rec": {"exam_id": exam_id, "course_code": course, "hall": hall,
                    "date": date, "slot": slot, "enrolled_count": enrolled}}


# -------------------------------------------------------------- student ids
def sorted_unique_ints(values):
    """O(s^2) time, O(s) space. Insertion sort that also drops duplicates."""
    out = []
    for v in values:
        j = len(out) - 1
        while j >= 0 and out[j] > v:
            j -= 1
        if j >= 0 and out[j] == v:
            continue
        out.insert(j + 1, v)
    return out


def intersect(a, b, counts):
    """O(len(a) + len(b)). Two-pointer intersection of two sorted lists."""
    i = j = 0
    out = []
    while i < len(a) and j < len(b):
        counts["comparisons"] += 1
        if a[i] == b[j]:
            out.append(a[i])
            i += 1
            j += 1
        elif a[i] < b[j]:
            i += 1
        else:
            j += 1
    return out


# =====================================================================
# 1. ARRAY - ExamTable
# =====================================================================
class ExamTable:
    def __init__(self):
        self.items = []
        self.size = 0

    def index_of(self, exam_id, counts):
        """O(n). Linear scan for an exam ID; -1 when absent."""
        for i in range(self.size):
            counts["comparisons"] += 1
            if self.items[i]["exam_id"] == exam_id:
                return i
        return -1

    def get(self, i):
        """O(1). Random access by index."""
        return self.items[i]

    def add(self, raw):
        """O(n) because of the duplicate check. Appends at the end."""
        c = new_counts()
        result = normalize_record(raw)
        if "error" in result:
            return {"ok": False, "error": result["error"], "counts": c}
        rec = result["rec"]
        if self.index_of(rec["exam_id"], c) != -1:
            return {"ok": False, "error": f"Exam ID {rec['exam_id']} already exists.", "counts": c}
        self.items.append(rec)
        self.size += 1
        c["writes"] += 1
        return {"ok": True, "index": self.size - 1, "counts": c}

    def update(self, exam_id, raw):
        """O(n). Replaces the record that has this ID."""
        c = new_counts()
        i = self.index_of(exam_id, c)
        if i == -1:
            return {"ok": False, "error": f"No exam with ID {exam_id}.", "counts": c}
        result = normalize_record({**raw, "exam_id": exam_id})
        if "error" in result:
            return {"ok": False, "error": result["error"], "counts": c}
        self.items[i] = result["rec"]
        c["writes"] += 1
        return {"ok": True, "index": i, "counts": c}

    def remove(self, exam_id):
        """O(n). Finds the record, then shifts later records left."""
        c = new_counts()
        i = self.index_of(exam_id, c)
        if i == -1:
            return {"ok": False, "error": f"No exam with ID {exam_id}.", "counts": c}
        for k in range(i, self.size - 1):
            self.items[k] = self.items[k + 1]
            c["shifts"] += 1
        self.size -= 1
        self.items.pop()
        return {"ok": True, "index": i, "counts": c}

    def to_list(self):
        """O(n). Copy of the live records."""
        return self.items[:self.size]


def detect_clashes(exams, enrollment):
    """
    O(n^2 + P*s) where P = pairs in the same slot.
    Student clash: same date and slot, at least one shared student.
    Room clash: same date, slot and hall.
    """
    c = new_counts()
    student_clashes, room_clashes, flagged = [], [], {}

    def flag(a, b, kind):
        flagged.setdefault(a["exam_id"], {})[kind] = True
        flagged.setdefault(b["exam_id"], {})[kind] = True

    for i in range(len(exams)):
        for j in range(i + 1, len(exams)):
            a, b = exams[i], exams[j]
            c["comparisons"] += 1
            if a["date"] != b["date"]:
                continue
            c["comparisons"] += 1
            if a["slot"] != b["slot"]:
                continue
            shared = intersect(enrollment.get(a["exam_id"], []), enrollment.get(b["exam_id"], []), c)
            if shared:
                student_clashes.append({"a": a, "b": b, "shared": len(shared), "sample": shared[:6]})
                flag(a, b, "student")
            c["comparisons"] += 1
            if a["hall"] == b["hall"]:
                room_clashes.append({"a": a, "b": b})
                flag(a, b, "room")
    return {"student_clashes": student_clashes, "room_clashes": room_clashes,
            "flagged": flagged, "counts": c}


# =====================================================================
# 2. SINGLY LINKED LIST with head and tail - RoomChangeLog
# =====================================================================
class ListNode:
    def __init__(self, data):
        self.data = data
        self.next = None


class RoomChangeLog:
    def __init__(self):
        self.head = None
        self.tail = None
        self.length = 0

    def append(self, data):
        """O(1). Adds at the tail pointer; no walking."""
        c = new_counts()
        node = ListNode(data)
        if self.tail is None:
            self.head = self.tail = node
        else:
            self.tail.next = node
            self.tail = node
            c["pointer_steps"] += 1
        self.length += 1
        c["writes"] += 1
        c["pointer_steps"] += 1
        return {"counts": c}

    def remove_head(self):
        """O(1). Deletes the oldest notice by moving head forward."""
        c = new_counts()
        if self.head is None:
            return {"removed": None, "counts": c}
        old = self.head
        self.head = old.next
        c["pointer_steps"] += 1
        if self.head is None:
            self.tail = None
        self.length -= 1
        return {"removed": old.data, "counts": c}

    def to_list(self):
        """O(n). Walks from head to the end."""
        c = new_counts()
        items, cur = [], self.head
        while cur is not None:
            items.append(cur.data)
            cur = cur.next
            c["pointer_steps"] += 1
        return {"items": items, "counts": c}


# =====================================================================
# 3. CIRCULAR LINKED LIST - InvigilatorRounds
# =====================================================================
class RingNode:
    def __init__(self, hall):
        self.hall = hall
        self.next = None


class InvigilatorRounds:
    def __init__(self):
        self.head = None
        self.tail = None
        self.current = None
        self.length = 0
        self.laps = 0

    def add(self, hall):
        """O(1). The tail always points back to the head."""
        c = new_counts()
        node = RingNode(hall)
        if self.head is None:
            self.head = self.tail = self.current = node
            node.next = node
        else:
            node.next = self.head
            self.tail.next = node
            self.tail = node
            c["pointer_steps"] += 1
        self.length += 1
        c["pointer_steps"] += 1
        c["writes"] += 1
        return {"counts": c}

    def next(self):
        """O(1). Moves one hall on; wraps from tail to head."""
        c = new_counts()
        if self.current is None:
            return {"hall": None, "wrapped": False, "counts": c}
        was_tail = self.current is self.tail
        self.current = self.current.next
        c["pointer_steps"] += 1
        if was_tail:
            self.laps += 1
        return {"hall": self.current.hall, "wrapped": was_tail, "counts": c}

    def to_list(self):
        """O(n). Halls in ring order, starting at head."""
        halls = []
        cur = self.head
        while cur is not None:
            halls.append(cur.hall)
            cur = cur.next
            if cur is self.head:
                break
        return halls


# =====================================================================
# 4. DOUBLY LINKED LIST - StudentSchedule
# =====================================================================
class ScheduleNode:
    def __init__(self, exam):
        self.exam = exam
        self.start = start_minutes(exam["date"], exam["slot"])
        self.prev = None
        self.next = None


class StudentSchedule:
    def __init__(self, student_id):
        self.student_id = student_id
        self.head = None
        self.tail = None
        self.current = None
        self.length = 0

    def insert_ordered(self, exam):
        """O(n). Inserts in start-time order by re-linking; nothing shifts."""
        c = new_counts()
        node = ScheduleNode(exam)
        cur = self.head
        while cur is not None:
            c["comparisons"] += 1
            if cur.start > node.start:
                break
            cur = cur.next
            c["pointer_steps"] += 1
        if cur is None:  # add at the tail
            node.prev = self.tail
            if self.tail is not None:
                self.tail.next = node
            else:
                self.head = node
            self.tail = node
        else:  # insert before cur
            node.next = cur
            node.prev = cur.prev
            if cur.prev is not None:
                cur.prev.next = node
            else:
                self.head = node
            cur.prev = node
        c["pointer_steps"] += 2
        self.length += 1
        c["writes"] += 1
        if self.current is None:
            self.current = self.head
        return {"counts": c}

    def step_next(self):
        """O(1)."""
        c = new_counts()
        if self.current is not None and self.current.next is not None:
            self.current = self.current.next
            c["pointer_steps"] += 1
        return {"counts": c}

    def step_prev(self):
        """O(1)."""
        c = new_counts()
        if self.current is not None and self.current.prev is not None:
            self.current = self.current.prev
            c["pointer_steps"] += 1
        return {"counts": c}

    def gap_before(self, node):
        """O(1). Minutes since the previous exam started; None for the first."""
        return None if node.prev is None else node.start - node.prev.start

    def nodes(self):
        """O(n). Nodes from head to tail."""
        out, cur = [], self.head
        while cur is not None:
            out.append(cur)
            cur = cur.next
        return out


def build_student_schedule(student_no, exams, enrollment):
    """O(n*s). Builds the doubly linked schedule for one student."""
    c = new_counts()
    schedule = StudentSchedule(student_no)
    for exam in exams:
        found = False
        for student in enrollment.get(exam["exam_id"], []):
            c["comparisons"] += 1
            if student == student_no:
                found = True
                break
            if student > student_no:
                break
        if found:
            add_counts(c, schedule.insert_ordered(exam)["counts"])
    return {"list": schedule, "counts": c}


# =====================================================================
# 5. SEARCH AND SORT
# =====================================================================
def field_value(rec, field):
    """O(1). Value used for sorting and searching."""
    return start_key(rec) if field == "start" else rec[field]


def linear_search(exams, field, target):
    """O(n). Checks every record, on any field, sorted or not."""
    c = new_counts()
    steps, matches = [], []
    wanted = target.strip().lower() if isinstance(target, str) else target
    for i, exam in enumerate(exams):
        value = field_value(exam, field)
        compare = value.lower() if isinstance(value, str) else value
        c["comparisons"] += 1
        hit = compare == wanted or (field == "date" and format_date(exam["date"]).lower() == wanted)
        steps.append({"index": i, "exam_id": exam["exam_id"], "value": value, "match": hit})
        if hit:
            matches.append(i)
    return {"steps": steps, "matches": matches, "counts": c}


def _ids(exams):
    return [exam["exam_id"] for exam in exams]


def bubble_sort(exams, field):
    """O(n^2) worst, O(n) best. Swaps neighbours; stops early when sorted."""
    c = new_counts()
    a, passes = list(exams), []
    for p in range(len(a) - 1):
        swapped = False
        compared = moved = 0
        for j in range(len(a) - 1 - p):
            c["comparisons"] += 1
            compared += 1
            if field_value(a[j], field) > field_value(a[j + 1], field):
                a[j], a[j + 1] = a[j + 1], a[j]
                c["swaps"] += 1
                moved += 1
                swapped = True
        passes.append({"pass": p + 1, "order": _ids(a), "comparisons": compared, "moves": moved})
        if not swapped:
            break
    return {"sorted": a, "passes": passes, "counts": c}


def insertion_sort(exams, field):
    """O(n^2) worst, O(n) best. Slides each item left into its place."""
    c = new_counts()
    a, passes = list(exams), []
    for k in range(1, len(a)):
        key = a[k]
        key_value = field_value(key, field)
        j = k - 1
        compared = moved = 0
        while j >= 0:
            c["comparisons"] += 1
            compared += 1
            if field_value(a[j], field) <= key_value:
                break
            a[j + 1] = a[j]
            c["shifts"] += 1
            moved += 1
            j -= 1
        a[j + 1] = key
        c["writes"] += 1
        passes.append({"pass": k, "order": _ids(a), "comparisons": compared, "moves": moved})
    return {"sorted": a, "passes": passes, "counts": c}


def binary_search(sorted_exams, exam_id):
    """O(log n). Needs a list already sorted by exam ID."""
    c = new_counts()
    steps = []
    low, high, found = 0, len(sorted_exams) - 1, -1
    while low <= high:
        mid = (low + high) // 2
        c["comparisons"] += 1
        mid_id = sorted_exams[mid]["exam_id"]
        rel = "=" if mid_id == exam_id else "<" if mid_id < exam_id else ">"
        steps.append({"low": low, "mid": mid, "high": high, "mid_id": mid_id, "rel": rel})
        if rel == "=":
            found = mid
            break
        if rel == "<":
            low = mid + 1
        else:
            high = mid - 1
    return {"steps": steps, "index": found, "counts": c}


# =====================================================================
# 6. BINARY SEARCH TREE (not self-balancing) - ExamBST
# =====================================================================
class TreeNode:
    def __init__(self, key, exam):
        self.key = key
        self.exam = exam
        self.left = None
        self.right = None


class ExamBST:
    def __init__(self):
        self.root = None
        self.size = 0

    def insert(self, key, exam=None):
        """O(h): O(log n) on average, O(n) worst. Rejects duplicates."""
        c = new_counts()
        node = TreeNode(key, exam)
        if self.root is None:
            self.root = node
        else:
            cur = self.root
            while True:
                c["comparisons"] += 1
                if key == cur.key:
                    return {"ok": False, "counts": c}
                c["pointer_steps"] += 1
                if key < cur.key:
                    if cur.left is None:
                        cur.left = node
                        break
                    cur = cur.left
                else:
                    if cur.right is None:
                        cur.right = node
                        break
                    cur = cur.right
        self.size += 1
        c["writes"] += 1
        return {"ok": True, "counts": c}

    def search(self, key):
        """O(h). Records every key visited."""
        c = new_counts()
        path, cur, found = [], self.root, False
        while cur is not None:
            c["comparisons"] += 1
            direction = "=" if key == cur.key else "L" if key < cur.key else "R"
            path.append({"key": cur.key, "dir": direction})
            if direction == "=":
                found = True
                break
            cur = cur.left if direction == "L" else cur.right
            c["pointer_steps"] += 1
        return {"found": found, "path": path, "counts": c}

    def inorder(self):
        """O(n). Left, node, right gives the keys in ascending order."""
        c = new_counts()
        keys = []

        def walk(node):
            if node is None:
                return
            walk(node.left)
            keys.append(node.key)
            c["traversal_steps"] += 1
            walk(node.right)

        walk(self.root)
        return {"keys": keys, "counts": c}

    def height(self):
        """O(n). Number of levels: empty tree 0, single node 1."""
        c = new_counts()

        def measure(node):
            if node is None:
                return 0
            c["traversal_steps"] += 1
            left, right = measure(node.left), measure(node.right)
            c["comparisons"] += 1
            return 1 + (left if left > right else right)

        return {"height": measure(self.root), "counts": c}


def build_bst(exams):
    """O(n*h). Inserts every exam ID in table order."""
    tree, c = ExamBST(), new_counts()
    for exam in exams:
        add_counts(c, tree.insert(exam["exam_id"], exam)["counts"])
    return {"tree": tree, "counts": c}


# =====================================================================
# 7. CONFLICT GRAPH and linked-list queue
# =====================================================================
class LinkedQueue:
    def __init__(self):
        self.head = None
        self.tail = None
        self.length = 0

    def enqueue(self, value):
        """O(1)."""
        node = ListNode(value)
        if self.tail is None:
            self.head = self.tail = node
        else:
            self.tail.next = node
            self.tail = node
        self.length += 1

    def dequeue(self):
        """O(1). Returns None when empty."""
        if self.head is None:
            return None
        node = self.head
        self.head = node.next
        if self.head is None:
            self.tail = None
        self.length -= 1
        return node.data

    def to_list(self):
        """O(n)."""
        out, cur = [], self.head
        while cur is not None:
            out.append(cur.data)
            cur = cur.next
        return out


class ConflictGraph:
    def __init__(self, exams, enrollment):
        """
        O(V^2 * s). A vertex is an exam. An edge joins two exams that share a
        student; weight = number shared; clash = same date and slot.
        """
        self.counts = new_counts()
        self.nodes = list(exams)
        self.adj = [[] for _ in exams]
        self.edges = []
        for u in range(len(exams)):
            for v in range(u + 1, len(exams)):
                shared = intersect(enrollment.get(exams[u]["exam_id"], []),
                                   enrollment.get(exams[v]["exam_id"], []), self.counts)
                if not shared:
                    continue
                self.counts["comparisons"] += 2
                clash = exams[u]["date"] == exams[v]["date"] and exams[u]["slot"] == exams[v]["slot"]
                self.edges.append({"u": u, "v": v, "w": len(shared), "clash": clash})
                self.adj[u].append({"to": v, "w": len(shared), "clash": clash})
                self.adj[v].append({"to": u, "w": len(shared), "clash": clash})
                self.counts["writes"] += 2

    def index_of_exam(self, exam_id):
        """O(V). Vertex number of an exam ID, or -1."""
        for i, exam in enumerate(self.nodes):
            if exam["exam_id"] == exam_id:
                return i
        return -1

    def bfs(self, start):
        """O(V + E). Level k means k steps away from the start exam."""
        c = new_counts()
        n = len(self.nodes)
        level = [-1] * n
        steps, order = [], []
        queue = LinkedQueue()
        level[start] = 0
        queue.enqueue(start)
        c["writes"] += 1
        steps.append({"action": "start", "node": start, "level": 0, "found": [], "queue": queue.to_list()})
        while queue.length > 0:
            cur = queue.dequeue()
            order.append(cur)
            c["traversal_steps"] += 1
            found = []
            for neighbour in self.adj[cur]:
                c["comparisons"] += 1
                to = neighbour["to"]
                if level[to] == -1:
                    level[to] = level[cur] + 1
                    queue.enqueue(to)
                    found.append(to)
                    c["writes"] += 1
            steps.append({"action": "visit", "node": cur, "level": level[cur],
                          "found": found, "queue": queue.to_list()})
        levels, unreachable = [], []
        for m in range(n):
            if level[m] == -1:
                unreachable.append(m)
                continue
            while len(levels) <= level[m]:
                levels.append([])
            levels[level[m]].append(m)
        return {"level": level, "levels": levels, "unreachable": unreachable,
                "order": order, "steps": steps, "counts": c}

    def dfs(self, mode="all"):
        """
        O(V + E). mode "all" follows every edge; mode "clash" follows only
        clash edges. A component of size 1 is an isolated exam.
        """
        c = new_counts()
        n = len(self.nodes)
        seen = [False] * n
        components, steps = [], []

        def visit(v, parent, depth, component):
            seen[v] = True
            c["traversal_steps"] += 1
            component.append(v)
            steps.append({"node": v, "parent": parent, "depth": depth, "comp": len(components)})
            for neighbour in self.adj[v]:
                c["comparisons"] += 1
                if mode == "clash" and not neighbour["clash"]:
                    continue
                if not seen[neighbour["to"]]:
                    visit(neighbour["to"], v, depth + 1, component)

        for s in range(n):
            if not seen[s]:
                component = []
                visit(s, -1, 0, component)
                components.append(component)
        return {"components": components,
                "groups": [g for g in components if len(g) > 1],
                "isolated": [g[0] for g in components if len(g) == 1],
                "steps": steps, "counts": c}


# =====================================================================
# COMPLEXITY LEDGER
# =====================================================================
COMPLEXITY = [
    # key, operation, structure, time, space
    ("array.get", "Get exam by index", "Array", "O(1)", "O(1)"),
    ("array.add", "Add exam", "Array", "O(n)", "O(1)"),
    ("array.update", "Update exam", "Array", "O(n)", "O(1)"),
    ("array.delete", "Delete exam", "Array", "O(n)", "O(1)"),
    ("array.clash", "Detect clashes (all pairs)", "Array", "O(n^2 + P*s)", "O(n)"),
    ("sll.append", "Append room change", "Singly list + tail", "O(1)", "O(1)"),
    ("sll.remove_head", "Remove oldest notice", "Singly list + tail", "O(1)", "O(1)"),
    ("sll.render", "View change history", "Singly list", "O(n)", "O(1)"),
    ("cll.next", "Next invigilation room", "Circular list", "O(1)", "O(1)"),
    ("dll.build", "Build student schedule", "Doubly list", "O(n*s + k^2)", "O(k)"),
    ("dll.step", "Next / previous exam", "Doubly list", "O(1)", "O(1)"),
    ("search.linear", "Linear search", "Array", "O(n)", "O(1)"),
    ("search.binary", "Binary search by ID", "Sorted array", "O(log n)", "O(1)"),
    ("sort.bubble", "Bubble sort", "Array", "O(n^2), best O(n)", "O(1)"),
    ("sort.insertion", "Insertion sort", "Array", "O(n^2), best O(n)", "O(1)"),
    ("bst.build", "BST insert (all IDs)", "BST", "O(n log n) avg, O(n^2) worst", "O(n)"),
    ("bst.search", "BST search", "BST", "O(log n) avg, O(n) worst", "O(1)"),
    ("bst.inorder", "BST in-order traversal", "BST", "O(n)", "O(h)"),
    ("bst.height", "BST height", "BST", "O(n)", "O(h)"),
    ("graph.build", "Build conflict graph", "Graph (adj. list)", "O(V^2 * s)", "O(V + E)"),
    ("graph.bfs", "BFS (linked-list queue)", "Graph", "O(V + E)", "O(V)"),
    ("graph.dfs", "DFS", "Graph", "O(V + E)", "O(V)"),
]


class Ledger:
    def __init__(self):
        self.reset()

    def reset(self):
        """Zeroes every row."""
        self.rows = {row[0]: {"calls": 0, "total": new_counts(), "last": None} for row in COMPLEXITY}
        self.last_key = None

    def record(self, key, counts):
        """O(1). Records one run of an operation."""
        row = self.rows.get(key)
        if row is None:
            return
        row["calls"] += 1
        add_counts(row["total"], counts)
        row["last"] = dict(counts)
        self.last_key = key
