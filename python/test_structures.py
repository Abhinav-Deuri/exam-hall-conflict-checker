"""Run:  python -m unittest -v"""
import unittest

import structures as dsa
from sample import load_sample


def seed():
    exams, enrollment, _ = load_sample()
    table = dsa.ExamTable()
    for exam in exams:
        assert table.add(exam)["ok"]
    return table, enrollment


def by_course(table, course):
    return next(e for e in table.to_list() if e["course_code"] == course)


class StructureTests(unittest.TestCase):
    def test_seed(self):
        table, enrollment = seed()
        self.assertEqual(table.size, 9)
        everyone = [n for students in enrollment.values() for n in students]
        self.assertEqual(len(dsa.sorted_unique_ints(everyone)), 139)

    def test_table_add_update_delete(self):
        table, _ = seed()
        self.assertFalse(table.add(table.get(0))["ok"])
        self.assertTrue(table.update(1015, {**table.get(0), "hall": "Hall D"})["ok"])
        self.assertEqual(table.get(0)["hall"], "Hall D")
        self.assertEqual(table.remove(1015)["counts"]["shifts"], 8)
        self.assertEqual(table.size, 8)
        self.assertFalse(table.remove(9999)["ok"])

    def test_bad_input(self):
        good = {"exam_id": 5, "course_code": "a", "hall": "H", "date": "2026-12-01",
                "slot": "9:00", "enrolled_count": 1}
        self.assertEqual(dsa.normalize_record(good)["rec"]["slot"], "09:00")
        for field, value in (("exam_id", -1), ("exam_id", "abc"), ("date", "2026-13-01"), ("slot", "25:00")):
            self.assertIn("error", dsa.normalize_record({**good, field: value}))

    def test_clashes_and_fix(self):
        table, enrollment = seed()
        result = dsa.detect_clashes(table.to_list(), enrollment)
        self.assertEqual(len(result["student_clashes"]), 1)
        self.assertEqual(result["student_clashes"][0]["shared"], 45)
        self.assertEqual(result["room_clashes"], [])
        ds = by_course(table, "DS305")
        table.update(ds["exam_id"], {**ds, "slot": "15:00"})
        self.assertEqual(dsa.detect_clashes(table.to_list(), enrollment)["student_clashes"], [])

    def test_room_clash(self):
        table, enrollment = seed()
        ds = by_course(table, "DS305")
        table.update(ds["exam_id"], {**ds, "hall": "Hall A"})
        self.assertEqual(len(dsa.detect_clashes(table.to_list(), enrollment)["room_clashes"]), 1)

    def test_singly_list(self):
        log = dsa.RoomChangeLog()
        self.assertEqual(log.append("a")["counts"]["pointer_steps"], 1)
        log.append("b")
        log.append("c")
        self.assertEqual(log.tail.data, "c")
        self.assertEqual(log.to_list()["items"], ["a", "b", "c"])
        self.assertEqual(log.remove_head()["removed"], "a")
        log.remove_head()
        log.remove_head()
        self.assertIsNone(log.head)
        self.assertIsNone(log.tail)
        self.assertIsNone(log.remove_head()["removed"])

    def test_circular_list(self):
        rounds = dsa.InvigilatorRounds()
        for hall in "ABC":
            rounds.add(hall)
        self.assertIs(rounds.tail.next, rounds.head)
        self.assertEqual([rounds.next()["hall"] for _ in range(7)], list("BCABCAB"))
        self.assertEqual(rounds.laps, 2)
        self.assertEqual(rounds.to_list(), ["A", "B", "C"])

    def test_doubly_list(self):
        table, enrollment = seed()
        schedule = dsa.build_student_schedule(60, table.to_list(), enrollment)["list"]
        nodes = schedule.nodes()
        self.assertEqual(len(nodes), 5)
        self.assertIsNone(schedule.gap_before(nodes[0]))
        self.assertIn(0, [schedule.gap_before(n) for n in nodes])
        schedule.step_next()
        schedule.step_next()
        self.assertIs(schedule.current, nodes[2])
        schedule.step_prev()
        self.assertIs(schedule.current, nodes[1])

    def test_searches(self):
        table, _ = seed()
        linear = dsa.linear_search(table.to_list(), "hall", "hall a")
        self.assertEqual(linear["counts"]["comparisons"], 9)
        self.assertEqual(len(linear["matches"]), 3)
        ordered = dsa.insertion_sort(table.to_list(), "exam_id")["sorted"]
        found = dsa.binary_search(ordered, 1071)
        self.assertEqual(len(found["steps"]), 2)
        self.assertEqual(ordered[found["index"]]["exam_id"], 1071)
        self.assertEqual(dsa.binary_search(ordered, 9999)["index"], -1)

    def test_sorts(self):
        table, _ = seed()
        for field in ("start", "hall", "course_code", "exam_id", "enrolled_count"):
            bubble = dsa.bubble_sort(table.to_list(), field)["sorted"]
            insertion = dsa.insertion_sort(table.to_list(), field)["sorted"]
            self.assertEqual(bubble, insertion)
            values = [dsa.field_value(e, field) for e in bubble]
            self.assertTrue(all(a <= b for a, b in zip(values, values[1:])))
        # same numbers as the web app and the slides
        bubble = dsa.bubble_sort(table.to_list(), "exam_id")["counts"]
        insertion = dsa.insertion_sort(table.to_list(), "exam_id")["counts"]
        self.assertEqual((bubble["comparisons"], bubble["swaps"]), (30, 8))
        self.assertEqual((insertion["comparisons"], insertion["shifts"]), (16, 8))

    def test_bst(self):
        table, _ = seed()
        tree = dsa.build_bst(table.to_list())["tree"]
        keys = tree.inorder()["keys"]
        self.assertEqual(len(keys), 9)
        self.assertTrue(all(a < b for a, b in zip(keys, keys[1:])))
        self.assertEqual([s["key"] for s in tree.search(1056)["path"]], [1015, 1042, 1063, 1056])
        self.assertFalse(tree.search(1)["found"])
        self.assertEqual(tree.height()["height"], 6)
        self.assertFalse(tree.insert(1056)["ok"])

    def test_graph(self):
        table, enrollment = seed()
        graph = dsa.ConflictGraph(table.to_list(), enrollment)
        ai, ds, ch = (graph.index_of_exam(i) for i in (1063, 1056, 1084))
        clashes = [e for e in graph.edges if e["clash"]]
        self.assertEqual(len(clashes), 1)
        self.assertEqual(clashes[0]["w"], 45)
        bfs = graph.bfs(ai)
        self.assertIn(ds, bfs["levels"][1])
        self.assertEqual(bfs["unreachable"], [ch])
        everything = graph.dfs("all")
        self.assertEqual(everything["isolated"], [ch])
        self.assertEqual(len(everything["components"]), 2)
        self.assertEqual([len(g) for g in graph.dfs("clash")["groups"]], [2])

    def test_queue_and_ledger(self):
        queue = dsa.LinkedQueue()
        queue.enqueue(1)
        queue.enqueue(2)
        self.assertEqual([queue.dequeue(), queue.dequeue(), queue.dequeue()], [1, 2, None])
        self.assertIsNone(queue.tail)
        ledger = dsa.Ledger()
        counts = dsa.new_counts()
        counts["comparisons"] = 5
        ledger.record("search.linear", counts)
        ledger.record("search.linear", counts)
        self.assertEqual(ledger.rows["search.linear"]["total"]["comparisons"], 10)


if __name__ == "__main__":
    unittest.main()
