/*
 * Seed dataset: 9 exams over 5 days (14-18 Dec 2026), 139 students.
 * AI302 and DS305 share 45 students (S031-S075) and both sit on 15 Dec 12:00.
 * CH120 shares no students with any other exam (S136-S139 only).
 */
(function (root) {
  'use strict';

  // Ranges are inclusive student numbers.
  var EXAMS = [
    { examId: 1015, courseCode: 'MA201', hall: 'Hall A', date: '2026-12-14', slot: '09:00', ranges: [[76, 120]] },
    { examId: 1042, courseCode: 'CS101', hall: 'Hall B', date: '2026-12-14', slot: '12:00', ranges: [[41, 60], [121, 130]] },
    { examId: 1031, courseCode: 'PH110', hall: 'Hall C', date: '2026-12-15', slot: '09:00', ranges: [[1, 20], [101, 115]] },
    { examId: 1063, courseCode: 'AI302', hall: 'Hall A', date: '2026-12-15', slot: '12:00', ranges: [[1, 75]] },
    { examId: 1056, courseCode: 'DS305', hall: 'Hall B', date: '2026-12-15', slot: '12:00', ranges: [[31, 100]] },
    { examId: 1023, courseCode: 'EE210', hall: 'Hall C', date: '2026-12-16', slot: '09:00', ranges: [[46, 65], [116, 125]] },
    { examId: 1090, courseCode: 'EC220', hall: 'Hall B', date: '2026-12-17', slot: '09:00', ranges: [[90, 110], [131, 135]] },
    { examId: 1071, courseCode: 'CS204', hall: 'Hall A', date: '2026-12-17', slot: '12:00', ranges: [[10, 30], [56, 70], [126, 130]] },
    { examId: 1084, courseCode: 'CH120', hall: 'Hall D', date: '2026-12-18', slot: '09:00', ranges: [[136, 139]] }
  ];

  var ROOM_LOG = [
    { examId: 1031, courseCode: 'PH110', from: 'Hall B', to: 'Hall C', reason: 'projector fault' },
    { examId: 1023, courseCode: 'EE210', from: 'Hall A', to: 'Hall C', reason: 'power cut' }
  ];

  /** O(R) per exam, R = total range width. Expands ranges into a sorted int array. */
  function expand(ranges) {
    var out = [];
    for (var r = 0; r < ranges.length; r++) for (var n = ranges[r][0]; n <= ranges[r][1]; n++) out.push(n);
    return out;
  }

  /** O(n * s). Fresh copy of the seed: { exams: [...records], enrollment: {examId: [ints]} }. */
  function loadSample() {
    var exams = [], enrollment = {};
    for (var i = 0; i < EXAMS.length; i++) {
      var e = EXAMS[i], students = expand(e.ranges);
      enrollment[e.examId] = students;
      exams.push({ examId: e.examId, courseCode: e.courseCode, hall: e.hall, date: e.date, slot: e.slot, enrolledCount: students.length });
    }
    return { exams: exams, enrollment: enrollment, roomLog: ROOM_LOG.slice() };
  }

  var API = { loadSample: loadSample };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.DSA_SAMPLE = API;
})(typeof window !== 'undefined' ? window : globalThis);
