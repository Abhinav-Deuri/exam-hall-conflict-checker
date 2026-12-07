"""Text menu for the checker. Run:  python main.py"""
import structures as dsa
from sample import load_sample


def show_counts(counts):
    used = ", ".join(f"{k.replace('_', ' ')} {v}" for k, v in counts.items() if v)
    print("  cost:", used or "nothing")


def line(exam):
    return (f"{exam['exam_id']}  {exam['course_code']}  {exam['hall']}  "
            f"{dsa.format_date(exam['date'])} {exam['slot']}  {exam['enrolled_count']} students")


def ask(prompt, default):
    return input(f"{prompt} [{default}]: ").strip() or str(default)


def ask_number(prompt, default):
    text = ask(prompt, default).lstrip("Ss")
    return int(text) if text.isdecimal() else default


class App:
    def __init__(self):
        exams, self.enrollment, room_log = load_sample()
        self.table = dsa.ExamTable()
        for exam in exams:
            self.table.add(exam)
        self.log = dsa.RoomChangeLog()
        for change in room_log:
            self.log.append(change)
        self.rounds = dsa.InvigilatorRounds()
        for hall in ("Hall A", "Hall B", "Hall C", "Hall D"):
            self.rounds.add(hall)
        self.ledger = dsa.Ledger()

    def exams(self):
        return self.table.to_list()

    def show_exams(self):
        """Array: list the exams, show clashes, and optionally move one."""
        for exam in self.exams():
            print(" ", line(exam))
        result = dsa.detect_clashes(self.exams(), self.enrollment)
        self.ledger.record("array.clash", result["counts"])
        for clash in result["student_clashes"]:
            print(f"  STUDENT CLASH: {clash['a']['course_code']} and {clash['b']['course_code']}, "
                  f"{clash['shared']} students")
        for clash in result["room_clashes"]:
            print(f"  ROOM CLASH: {clash['a']['course_code']} and {clash['b']['course_code']} "
                  f"in {clash['a']['hall']}")
        if not result["student_clashes"] and not result["room_clashes"]:
            print("  No clashes.")
        show_counts(result["counts"])

        exam_id = ask_number("Exam ID to move to a new time (0 = none)", 0)
        if exam_id:
            index = self.table.index_of(exam_id, dsa.new_counts())
            if index == -1:
                print("  No exam with that ID.")
                return
            old = self.table.get(index)
            result = self.table.update(exam_id, {**old, "slot": ask("New time", "15:00")})
            self.ledger.record("array.update", result["counts"])
            print("  Updated." if result["ok"] else "  " + result["error"])

    def room_changes(self):
        """Singly and circular linked lists."""
        change = {"exam_id": 1015, "course_code": "MA201", "from": "Hall A",
                  "to": ask("MA201 moves to", "Hall D"), "reason": ask("Reason", "AC fault")}
        result = self.log.append(change)
        self.ledger.record("sll.append", result["counts"])
        for item in self.log.to_list()["items"]:
            print(f"  [{item['course_code']}: {item['from']} to {item['to']}, {item['reason']}]")
        show_counts(result["counts"])
        print("  Invigilator rounds:")
        for _ in range(self.rounds.length + 1):
            step = self.rounds.next()
            self.ledger.record("cll.next", step["counts"])
            print("   ", step["hall"], "(back to the start)" if step["wrapped"] else "")

    def student(self):
        """Doubly linked list."""
        number = ask_number("Student number", 60)
        result = dsa.build_student_schedule(number, self.exams(), self.enrollment)
        self.ledger.record("dll.build", result["counts"])
        schedule = result["list"]
        print(f"  {dsa.fmt_student(number)}: {schedule.length} exams")
        for node in schedule.nodes():
            gap = schedule.gap_before(node)
            note = "first" if gap is None else "CLASH" if gap == 0 else f"gap {gap // 60} hours"
            print(f"  {line(node.exam)}  ({note})")
        show_counts(result["counts"])

    def search_sort(self):
        """Linear and binary search, bubble and insertion sort."""
        hall = ask("Linear search for hall", "Hall A")
        linear = dsa.linear_search(self.exams(), "hall", hall)
        self.ledger.record("search.linear", linear["counts"])
        for i in linear["matches"]:
            print(" ", line(self.exams()[i]))
        show_counts(linear["counts"])

        bubble = dsa.bubble_sort(self.exams(), "exam_id")
        insertion = dsa.insertion_sort(self.exams(), "exam_id")
        self.ledger.record("sort.bubble", bubble["counts"])
        self.ledger.record("sort.insertion", insertion["counts"])
        print("\n  Bubble sort")
        show_counts(bubble["counts"])
        print("  Insertion sort")
        show_counts(insertion["counts"])

        wanted = ask_number("\nBinary search for exam ID", 1071)
        found = dsa.binary_search(insertion["sorted"], wanted)
        self.ledger.record("search.binary", found["counts"])
        for step in found["steps"]:
            print(f"  low {step['low']}  mid {step['mid']}  high {step['high']}  looks at {step['mid_id']}")
        print("  Found." if found["index"] != -1 else "  Not found.")

    def tree(self):
        """Binary search tree."""
        built = dsa.build_bst(self.exams())
        self.ledger.record("bst.build", built["counts"])
        tree = built["tree"]
        result = tree.search(ask_number("Search for exam ID", 1056))
        self.ledger.record("bst.search", result["counts"])
        print("  path:", " > ".join(str(step["key"]) for step in result["path"]))
        print("  found" if result["found"] else "  not found")
        print("  in order:", tree.inorder()["keys"])
        print("  height:", tree.height()["height"])

    def graph(self):
        """Conflict graph with BFS and DFS."""
        graph = dsa.ConflictGraph(self.exams(), self.enrollment)
        self.ledger.record("graph.build", graph.counts)
        names = [exam["course_code"] for exam in graph.nodes]
        for edge in graph.edges:
            print(f"  {names[edge['u']]} - {names[edge['v']]}: {edge['w']} shared"
                  f"{'  (CLASH)' if edge['clash'] else ''}")

        start = graph.index_of_exam(ask_number("BFS start exam ID", 1063))
        if start == -1:
            print("  No exam with that ID.")
            return
        bfs = graph.bfs(start)
        self.ledger.record("graph.bfs", bfs["counts"])
        for depth, members in enumerate(bfs["levels"]):
            print(f"  level {depth}:", ", ".join(names[i] for i in members))
        print("  never reached:", ", ".join(names[i] for i in bfs["unreachable"]) or "none")

        dfs = graph.dfs("all")
        self.ledger.record("graph.dfs", dfs["counts"])
        for group in dfs["components"]:
            print("  DFS group:", ", ".join(names[i] for i in group))

    def complexity(self):
        """Big-O table with the number of times each operation ran."""
        print(f"  {'Operation':<28}{'Time':<30}{'Runs'}")
        for key, operation, _, time, _ in dsa.COMPLEXITY:
            print(f"  {operation:<28}{time:<30}{self.ledger.rows[key]['calls']}")


def main():
    app = App()
    menu = [
        ("Exams and clashes", app.show_exams),
        ("Room changes", app.room_changes),
        ("Student schedule", app.student),
        ("Search and sort", app.search_sort),
        ("Binary search tree", app.tree),
        ("Conflict graph", app.graph),
        ("Complexity", app.complexity),
    ]
    while True:
        print("\nExam Hall & Timetable Conflict Checker")
        for number, (name, _) in enumerate(menu, 1):
            print(f" {number}. {name}")
        print(" 0. Quit")
        choice = input("Choose: ").strip()
        if choice == "0":
            break
        if choice.isdecimal() and 1 <= int(choice) <= len(menu):
            print()
            menu[int(choice) - 1][1]()
        else:
            print("Type a number from the list.")


if __name__ == "__main__":
    main()
