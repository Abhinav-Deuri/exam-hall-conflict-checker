"""
Sample data: 9 exams over 5 days (14-18 Dec 2026), 139 students.
AI302 and DS305 share 45 students (S031-S075) and both sit on 15 Dec 12:00.
CH120 shares no students with any other exam (S136-S139 only).
"""

# (exam_id, course_code, hall, date, slot, inclusive student number ranges)
EXAMS = [
    (1015, "MA201", "Hall A", "2026-12-14", "09:00", [(76, 120)]),
    (1042, "CS101", "Hall B", "2026-12-14", "12:00", [(41, 60), (121, 130)]),
    (1031, "PH110", "Hall C", "2026-12-15", "09:00", [(1, 20), (101, 115)]),
    (1063, "AI302", "Hall A", "2026-12-15", "12:00", [(1, 75)]),
    (1056, "DS305", "Hall B", "2026-12-15", "12:00", [(31, 100)]),
    (1023, "EE210", "Hall C", "2026-12-16", "09:00", [(46, 65), (116, 125)]),
    (1090, "EC220", "Hall B", "2026-12-17", "09:00", [(90, 110), (131, 135)]),
    (1071, "CS204", "Hall A", "2026-12-17", "12:00", [(10, 30), (56, 70), (126, 130)]),
    (1084, "CH120", "Hall D", "2026-12-18", "09:00", [(136, 139)]),
]

# (exam_id, course_code, from_hall, to_hall, reason)
ROOM_LOG = [
    (1031, "PH110", "Hall B", "Hall C", "projector fault"),
    (1023, "EE210", "Hall A", "Hall C", "power cut"),
]


def load_sample():
    """Returns (exams, enrollment, room_log) as fresh copies."""
    exams, enrollment = [], {}
    for exam_id, course, hall, date, slot, ranges in EXAMS:
        students = [n for low, high in ranges for n in range(low, high + 1)]
        enrollment[exam_id] = students
        exams.append({"exam_id": exam_id, "course_code": course, "hall": hall,
                      "date": date, "slot": slot, "enrolled_count": len(students)})
    room_log = [{"exam_id": e, "course_code": c, "from": f, "to": t, "reason": r}
                for e, c, f, t, r in ROOM_LOG]
    return exams, enrollment, room_log
