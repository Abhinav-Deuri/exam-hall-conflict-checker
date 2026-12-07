/*
 * Exam Hall & Timetable Conflict Checker - data structures and algorithms.
 *
 * Everything here is written by hand. No Array.prototype.sort, no Set/Map for
 * traversal, no graph or data-structure library. Every comparison, shift,
 * swap, pointer step and traversal step is counted in a `counts` object:
 *   { comparisons, swaps, shifts, pointerSteps, traversalSteps, writes }
 * so the UI can show exactly what each operation cost.
 *
 * Big-O notation: n = records in the table, s = students in one exam,
 * V/E = graph vertices/edges, h = BST height.
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ counts
  /** O(1) time, O(1) space. Fresh zeroed counter object. */
  function newCounts() {
    return { comparisons: 0, swaps: 0, shifts: 0, pointerSteps: 0, traversalSteps: 0, writes: 0 };
  }

  /** O(1). Adds counter b into counter a. */
  function addCounts(a, b) {
    a.comparisons += b.comparisons; a.swaps += b.swaps; a.shifts += b.shifts;
    a.pointerSteps += b.pointerSteps; a.traversalSteps += b.traversalSteps; a.writes += b.writes;
    return a;
  }

  // -------------------------------------------------------------- date / time
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /** O(1) time/space. Days since 1970-01-01 for a civil date. */
  function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor(y / 400);
    var yoe = y - era * 400;
    var doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }

  /** O(1). Absolute start minute of an exam: used for gap arithmetic. */
  function startMinutes(date, slot) {
    var dp = date.split('-'), sp = slot.split(':');
    return daysFromCivil(+dp[0], +dp[1], +dp[2]) * 1440 + (+sp[0]) * 60 + (+sp[1]);
  }

  /** O(1). Sortable ISO-like key "2026-12-15T12:00". */
  function startKey(rec) { return rec.date + 'T' + rec.slot; }

  /** O(1). "2026-12-15" -> "15 Dec". */
  function formatDate(date) {
    var p = date.split('-');
    return (+p[2]) + ' ' + MONTHS[(+p[1]) - 1];
  }

  /** O(1). "S046" display for student number 46. */
  function fmtStudent(n) { return 'S' + (n < 10 ? '00' : n < 100 ? '0' : '') + n; }

  // ------------------------------------------------------------ record checks
  /**
   * O(1) time/space. Validates and normalises one exam record.
   * Returns { rec } or { error }.
   */
  function normalizeRecord(raw) {
    var examId = Number(raw.examId);
    if (!(examId > 0) || Math.floor(examId) !== examId) return { error: 'Exam ID must be a positive integer.' };
    var course = String(raw.courseCode == null ? '' : raw.courseCode).trim().toUpperCase();
    if (course === '') return { error: 'Course code is required.' };
    var hall = String(raw.hall == null ? '' : raw.hall).trim();
    if (hall === '') return { error: 'Hall is required.' };
    var date = String(raw.date == null ? '' : raw.date).trim();
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!dm || +dm[2] < 1 || +dm[2] > 12 || +dm[3] < 1 || +dm[3] > 31) return { error: 'Date must be YYYY-MM-DD.' };
    var slot = String(raw.slot == null ? '' : raw.slot).trim();
    var sm = /^(\d{1,2}):(\d{2})$/.exec(slot);
    if (!sm || +sm[1] > 23 || +sm[2] > 59) return { error: 'Slot must be HH:MM.' };
    slot = (sm[1].length === 1 ? '0' : '') + sm[1] + ':' + sm[2];
    var enrolled = Number(raw.enrolledCount);
    if (!(enrolled >= 0) || Math.floor(enrolled) !== enrolled) return { error: 'Enrolled count must be a whole number.' };
    return { rec: { examId: examId, courseCode: course, hall: hall, date: date, slot: slot, enrolledCount: enrolled } };
  }

  // -------------------------------------------------------------- student ids
  /**
   * O(s^2) time, O(s) space. Hand-written insertion sort that also drops
   * duplicates. Used to keep enrolment lists sorted for merge intersection.
   */
  function sortedUniqueInts(arr) {
    var out = [], n = 0;
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i], j = n - 1;
      while (j >= 0 && out[j] > v) { out[j + 1] = out[j]; j--; }
      if (j >= 0 && out[j] === v) { // duplicate: close the gap we opened
        for (var k = j + 1; k < n; k++) out[k] = out[k + 1];
        continue;
      }
      out[j + 1] = v; n++;
    }
    out.length = n;
    return out;
  }

  /**
   * O(|a| + |b|) time, O(min) space. Two-pointer merge intersection of two
   * sorted int arrays. Counts one comparison per loop step.
   */
  function intersect(a, b, c) {
    var i = 0, j = 0, out = [];
    while (i < a.length && j < b.length) {
      c.comparisons++;
      if (a[i] === b[j]) { out.push(a[i]); i++; j++; }
      else if (a[i] < b[j]) i++;
      else j++;
    }
    return out;
  }

  // ===================================================================
  // 1. ARRAY - ExamTable
  // ===================================================================
  class ExamTable {
    /** O(1) */
    constructor() { this.items = []; this.size = 0; }

    /** O(n) time, O(1) space. Linear scan for an exam ID; -1 when absent. */
    indexOf(examId, c) {
      for (var i = 0; i < this.size; i++) {
        c.comparisons++;
        if (this.items[i].examId === examId) return i;
      }
      return -1;
    }

    /** O(1) time, O(1) space. Random access by index. */
    get(i) { return this.items[i]; }

    /** O(n) time (duplicate-ID scan), O(1) space. Append at the end. */
    add(raw) {
      var c = newCounts();
      var r = normalizeRecord(raw);
      if (r.error) return { ok: false, error: r.error, counts: c };
      if (this.indexOf(r.rec.examId, c) !== -1) return { ok: false, error: 'Exam ID ' + r.rec.examId + ' already exists.', counts: c };
      this.items[this.size] = r.rec; this.size++; c.writes++;
      return { ok: true, index: this.size - 1, counts: c };
    }

    /** O(n) time (find), O(1) space. Replace the record that has this ID. */
    update(examId, raw) {
      var c = newCounts();
      var i = this.indexOf(examId, c);
      if (i === -1) return { ok: false, error: 'No exam with ID ' + examId + '.', counts: c };
      var r = normalizeRecord({
        examId: examId, courseCode: raw.courseCode, hall: raw.hall,
        date: raw.date, slot: raw.slot, enrolledCount: raw.enrolledCount
      });
      if (r.error) return { ok: false, error: r.error, counts: c };
      this.items[i] = r.rec; c.writes++;
      return { ok: true, index: i, counts: c };
    }

    /** O(n) time (find + left shift), O(1) space. */
    remove(examId) {
      var c = newCounts();
      var i = this.indexOf(examId, c);
      if (i === -1) return { ok: false, error: 'No exam with ID ' + examId + '.', counts: c };
      for (var k = i; k < this.size - 1; k++) { this.items[k] = this.items[k + 1]; c.shifts++; }
      this.size--; this.items.length = this.size;
      return { ok: true, index: i, counts: c };
    }

    /** O(n) time, O(n) space. Shallow copy of the live records. */
    toArray() {
      var out = [];
      for (var i = 0; i < this.size; i++) out[i] = this.items[i];
      return out;
    }
  }

  /**
   * O(n^2 + P*s) time where P = same-slot pairs, O(n) space.
   * Student clash: two exams in the same date+slot sharing >= 1 student.
   * Room clash: two exams in the same hall at the same date+slot.
   */
  function detectClashes(exams, enrollment) {
    var c = newCounts();
    var studentClashes = [], roomClashes = [], flagged = {};
    for (var i = 0; i < exams.length; i++) {
      for (var j = i + 1; j < exams.length; j++) {
        var a = exams[i], b = exams[j];
        c.comparisons++;
        if (a.date !== b.date) continue;
        c.comparisons++;
        if (a.slot !== b.slot) continue;
        // same time slot from here on
        var sa = enrollment[a.examId] || [], sb = enrollment[b.examId] || [];
        var shared = intersect(sa, sb, c);
        if (shared.length > 0) {
          studentClashes.push({ a: a, b: b, shared: shared.length, sample: shared.slice(0, 6) });
          if (!flagged[a.examId]) flagged[a.examId] = {}; if (!flagged[b.examId]) flagged[b.examId] = {};
          flagged[a.examId].student = true; flagged[b.examId].student = true;
        }
        c.comparisons++;
        if (a.hall === b.hall) {
          roomClashes.push({ a: a, b: b });
          if (!flagged[a.examId]) flagged[a.examId] = {}; if (!flagged[b.examId]) flagged[b.examId] = {};
          flagged[a.examId].room = true; flagged[b.examId].room = true;
        }
      }
    }
    return { studentClashes: studentClashes, roomClashes: roomClashes, flagged: flagged, counts: c };
  }

  // ===================================================================
  // 2. SINGLY LINKED LIST with head + tail - RoomChangeLog
  // ===================================================================
  class RoomChangeLog {
    /** O(1) */
    constructor() { this.head = null; this.tail = null; this.length = 0; }

    /** O(1) time, O(1) space. Append at the tail pointer; no traversal. */
    append(data) {
      var c = newCounts();
      var node = { data: data, next: null };
      if (this.tail === null) { this.head = node; this.tail = node; }
      else { this.tail.next = node; this.tail = node; c.pointerSteps++; }
      this.length++; c.writes++; c.pointerSteps++;
      return { counts: c };
    }

    /** O(1) time, O(1) space. Delete the oldest notice: advance head. */
    removeHead() {
      var c = newCounts();
      if (this.head === null) return { removed: null, counts: c };
      var old = this.head;
      this.head = old.next; c.pointerSteps++;
      if (this.head === null) this.tail = null;
      this.length--;
      return { removed: old.data, counts: c };
    }

    /** O(n) time, O(n) space. Walk head -> NULL collecting each node's data. */
    toArray() {
      var c = newCounts(), out = [], cur = this.head;
      while (cur !== null) { out.push(cur.data); cur = cur.next; c.pointerSteps++; }
      return { items: out, counts: c };
    }
  }

  // ===================================================================
  // 3. CIRCULAR LINKED LIST - InvigilatorRounds
  // ===================================================================
  class InvigilatorRounds {
    /** O(1) */
    constructor() { this.head = null; this.tail = null; this.current = null; this.length = 0; this.laps = 0; }

    /** O(1) time. Append a hall; tail.next always points back to head. */
    add(hall) {
      var c = newCounts();
      var node = { hall: hall, next: null };
      if (this.head === null) { this.head = node; this.tail = node; node.next = node; this.current = node; }
      else { node.next = this.head; this.tail.next = node; this.tail = node; c.pointerSteps++; }
      this.length++; c.pointerSteps++; c.writes++;
      return { counts: c };
    }

    /** O(1) time, O(1) space. Advance one hall; wraps tail -> head. */
    next() {
      var c = newCounts();
      if (this.current === null) return { hall: null, wrapped: false, counts: c };
      var wasTail = this.current === this.tail;
      this.current = this.current.next; c.pointerSteps++;
      if (wasTail) this.laps++;
      return { hall: this.current.hall, wrapped: wasTail, counts: c };
    }

    /** O(n) time, O(n) space. Halls in ring order starting at head (stops before looping). */
    toArray() {
      var out = [];
      if (this.head === null) return out;
      var cur = this.head;
      do { out.push(cur.hall); cur = cur.next; } while (cur !== this.head);
      return out;
    }
  }

  // ===================================================================
  // 4. DOUBLY LINKED LIST - StudentSchedule
  // ===================================================================
  class StudentSchedule {
    /** O(1) */
    constructor(studentId) { this.studentId = studentId; this.head = null; this.tail = null; this.current = null; this.length = 0; }

    /**
     * O(n) time, O(1) space. Insert an exam keeping the list ordered by start
     * time (insertion into a sorted list; links patched, nothing shifted).
     */
    insertOrdered(exam) {
      var c = newCounts();
      var node = { exam: exam, start: startMinutes(exam.date, exam.slot), prev: null, next: null };
      var cur = this.head;
      while (cur !== null) {
        c.comparisons++;
        if (cur.start > node.start) break;
        cur = cur.next; c.pointerSteps++;
      }
      if (cur === null) { // append at tail
        node.prev = this.tail;
        if (this.tail !== null) this.tail.next = node; else this.head = node;
        this.tail = node;
      } else { // insert before cur
        node.next = cur; node.prev = cur.prev;
        if (cur.prev !== null) cur.prev.next = node; else this.head = node;
        cur.prev = node;
      }
      c.pointerSteps += 2; this.length++; c.writes++;
      if (this.current === null) this.current = this.head;
      return { counts: c };
    }

    /** O(1) time, O(1) space. Step the cursor to the next exam. */
    stepNext() {
      var c = newCounts();
      if (this.current !== null && this.current.next !== null) { this.current = this.current.next; c.pointerSteps++; }
      return { counts: c };
    }

    /** O(1) time, O(1) space. Step the cursor to the previous exam. */
    stepPrev() {
      var c = newCounts();
      if (this.current !== null && this.current.prev !== null) { this.current = this.current.prev; c.pointerSteps++; }
      return { counts: c };
    }

    /** O(1). Minutes between the previous exam's start and this node's start; null for the first node. */
    gapBefore(node) { return node.prev === null ? null : node.start - node.prev.start; }

    /** O(n) time, O(n) space. Nodes head -> NULL. */
    nodes() { var out = [], cur = this.head; while (cur !== null) { out.push(cur); cur = cur.next; } return out; }
  }

  /**
   * O(n * s) time (linear lookup of the student in each enrolment list), O(k) space.
   * Builds the doubly linked schedule for one student number.
   */
  function buildStudentSchedule(studentNo, exams, enrollment) {
    var c = newCounts();
    var list = new StudentSchedule(studentNo);
    for (var i = 0; i < exams.length; i++) {
      var s = enrollment[exams[i].examId] || [];
      var found = false;
      for (var k = 0; k < s.length; k++) { c.comparisons++; if (s[k] === studentNo) { found = true; break; } if (s[k] > studentNo) break; }
      if (found) addCounts(c, list.insertOrdered(exams[i]).counts);
    }
    return { list: list, counts: c };
  }

  // ===================================================================
  // 5. SEARCH AND SORT
  // ===================================================================
  /** O(1). Field value used for sorting/searching. */
  function fieldValue(rec, field) {
    return field === 'start' ? startKey(rec) : rec[field];
  }

  /**
   * O(n) time, O(m) space (m matches). Linear search on any field of the
   * unsorted array. Scans every record and records each comparison.
   */
  function linearSearch(exams, field, target) {
    var c = newCounts(), steps = [], matches = [];
    var t = typeof target === 'string' ? target.trim().toLowerCase() : target;
    for (var i = 0; i < exams.length; i++) {
      var v = fieldValue(exams[i], field);
      var vv = typeof v === 'string' ? v.toLowerCase() : v;
      c.comparisons++;
      var hit = vv === t || (field === 'date' && typeof t === 'string' && formatDate(exams[i].date).toLowerCase() === t);
      steps.push({ index: i, examId: exams[i].examId, value: v, match: hit });
      if (hit) matches.push(i);
    }
    return { steps: steps, matches: matches, counts: c };
  }

  /**
   * O(n^2) worst / O(n) best time, O(n) space for the trace (O(1) extra for the sort).
   * Bubble sort with early exit. Reports comparisons and swaps.
   */
  function bubbleSort(exams, field) {
    var c = newCounts(), a = [], passes = [];
    for (var i = 0; i < exams.length; i++) a[i] = exams[i];
    for (var p = 0; p < a.length - 1; p++) {
      var swapped = false, pc = 0, ps = 0;
      for (var j = 0; j < a.length - 1 - p; j++) {
        c.comparisons++; pc++;
        if (fieldValue(a[j], field) > fieldValue(a[j + 1], field)) {
          var t = a[j]; a[j] = a[j + 1]; a[j + 1] = t;
          c.swaps++; ps++; swapped = true;
        }
      }
      passes.push({ pass: p + 1, order: ids(a), comparisons: pc, moves: ps });
      if (!swapped) break;
    }
    return { sorted: a, passes: passes, counts: c };
  }

  /**
   * O(n^2) worst / O(n) best time, O(n) space for the trace (O(1) extra for the sort).
   * Insertion sort. Reports comparisons and shifts.
   */
  function insertionSort(exams, field) {
    var c = newCounts(), a = [], passes = [];
    for (var i = 0; i < exams.length; i++) a[i] = exams[i];
    for (var k = 1; k < a.length; k++) {
      var key = a[k], kv = fieldValue(key, field), j = k - 1, pc = 0, ps = 0;
      while (j >= 0) {
        c.comparisons++; pc++;
        if (fieldValue(a[j], field) > kv) { a[j + 1] = a[j]; c.shifts++; ps++; j--; }
        else break;
      }
      a[j + 1] = key; c.writes++;
      passes.push({ pass: k, order: ids(a), comparisons: pc, moves: ps });
    }
    return { sorted: a, passes: passes, counts: c };
  }

  /** O(n) time, O(n) space. */
  function ids(a) { var o = []; for (var i = 0; i < a.length; i++) o[i] = a[i].examId; return o; }

  /**
   * O(log n) time, O(log n) space for the trace (O(1) for the search itself).
   * Binary search by examId on an already sorted copy. Records low/mid/high.
   */
  function binarySearch(sorted, examId) {
    var c = newCounts(), steps = [], low = 0, high = sorted.length - 1, found = -1;
    while (low <= high) {
      var mid = Math.floor((low + high) / 2);
      c.comparisons++;
      var mv = sorted[mid].examId, rel = mv === examId ? '=' : mv < examId ? '<' : '>';
      steps.push({ low: low, mid: mid, high: high, midId: mv, rel: rel });
      if (rel === '=') { found = mid; break; }
      if (rel === '<') low = mid + 1; else high = mid - 1;
    }
    return { steps: steps, index: found, counts: c };
  }

  // ===================================================================
  // 6. BINARY SEARCH TREE (not self-balancing) - ExamBST
  // ===================================================================
  class ExamBST {
    /** O(1) */
    constructor() { this.root = null; this.size = 0; }

    /** O(h) time (O(log n) average, O(n) worst), O(1) space. Rejects duplicates. */
    insert(key, exam) {
      var c = newCounts(), node = { key: key, exam: exam, left: null, right: null };
      if (this.root === null) { this.root = node; this.size++; c.writes++; return { ok: true, counts: c }; }
      var cur = this.root;
      while (true) {
        c.comparisons++;
        if (key === cur.key) return { ok: false, counts: c };
        c.pointerSteps++;
        if (key < cur.key) { if (cur.left === null) { cur.left = node; break; } cur = cur.left; }
        else { if (cur.right === null) { cur.right = node; break; } cur = cur.right; }
      }
      this.size++; c.writes++;
      return { ok: true, counts: c };
    }

    /** O(h) time, O(h) space for the returned path. Each visited key is recorded. */
    search(key) {
      var c = newCounts(), path = [], cur = this.root, found = false;
      while (cur !== null) {
        c.comparisons++;
        var dir = key === cur.key ? '=' : key < cur.key ? 'L' : 'R';
        path.push({ key: cur.key, dir: dir });
        if (dir === '=') { found = true; break; }
        cur = dir === 'L' ? cur.left : cur.right; c.pointerSteps++;
      }
      return { found: found, path: path, counts: c };
    }

    /** O(n) time, O(h) stack + O(n) output. Left, node, right: ascending keys. */
    inorder() {
      var out = [], c = newCounts();
      (function walk(n) { if (n === null) return; walk(n.left); out.push(n.key); c.traversalSteps++; walk(n.right); })(this.root);
      return { keys: out, counts: c };
    }

    /** O(n) time, O(h) space. Height counted in levels (empty = 0, single node = 1). */
    height() {
      var c = newCounts();
      var h = (function hh(n) { if (n === null) return 0; c.traversalSteps++; var l = hh(n.left), r = hh(n.right); c.comparisons++; return 1 + (l > r ? l : r); })(this.root);
      return { height: h, counts: c };
    }
  }

  /** O(n * h) time, O(n) space. Insert every exam ID in table order. */
  function buildBST(exams) {
    var tree = new ExamBST(), c = newCounts();
    for (var i = 0; i < exams.length; i++) addCounts(c, tree.insert(exams[i].examId, exams[i]).counts);
    return { tree: tree, counts: c };
  }

  // ===================================================================
  // 7. CONFLICT GRAPH + linked-list queue
  // ===================================================================
  class LinkedQueue {
    /** O(1) */
    constructor() { this.head = null; this.tail = null; this.length = 0; }
    /** O(1) time and space. */
    enqueue(v) { var n = { v: v, next: null }; if (this.tail === null) { this.head = n; this.tail = n; } else { this.tail.next = n; this.tail = n; } this.length++; }
    /** O(1) time and space. Returns undefined when empty. */
    dequeue() { if (this.head === null) return undefined; var n = this.head; this.head = n.next; if (this.head === null) this.tail = null; this.length--; return n.v; }
    /** O(n) time, O(n) space. Snapshot for the trace. */
    toArray() { var o = [], cur = this.head; while (cur !== null) { o.push(cur.v); cur = cur.next; } return o; }
  }

  class ConflictGraph {
    /**
     * O(V^2 * s) time, O(V + E) space. Vertices = exams. An undirected edge
     * joins two exams that share >= 1 student; weight = shared count; the edge
     * is a clash when both exams sit in the same date+slot.
     */
    constructor(exams, enrollment) {
      this.counts = newCounts();
      this.nodes = []; this.adj = []; this.edges = [];
      for (var i = 0; i < exams.length; i++) { this.nodes[i] = exams[i]; this.adj[i] = []; }
      for (var u = 0; u < exams.length; u++) {
        for (var v = u + 1; v < exams.length; v++) {
          var shared = intersect(enrollment[exams[u].examId] || [], enrollment[exams[v].examId] || [], this.counts);
          if (shared.length > 0) {
            this.counts.comparisons += 2;
            var clash = exams[u].date === exams[v].date && exams[u].slot === exams[v].slot;
            var e = { u: u, v: v, w: shared.length, clash: clash };
            this.edges.push(e);
            this.adj[u].push({ to: v, w: e.w, clash: clash });
            this.adj[v].push({ to: u, w: e.w, clash: clash });
            this.counts.writes += 2;
          }
        }
      }
    }

    /** O(V) time. Index of an exam ID, or -1. */
    indexOfExam(examId) { for (var i = 0; i < this.nodes.length; i++) if (this.nodes[i].examId === examId) return i; return -1; }

    /**
     * O(V + E) time, O(V) space. Breadth-first search from `start` using a
     * linked-list queue. Level k = k hops from the start exam.
     */
    bfs(start) {
      var c = newCounts(), n = this.nodes.length, level = [], steps = [], order = [];
      for (var i = 0; i < n; i++) level[i] = -1;
      var q = new LinkedQueue();
      level[start] = 0; q.enqueue(start); c.writes++;
      steps.push({ action: 'start', node: start, level: 0, found: [], queue: q.toArray() });
      while (q.length > 0) {
        var cur = q.dequeue(); order.push(cur); c.traversalSteps++;
        var found = [];
        for (var k = 0; k < this.adj[cur].length; k++) {
          var nb = this.adj[cur][k]; c.comparisons++;
          if (level[nb.to] === -1) { level[nb.to] = level[cur] + 1; q.enqueue(nb.to); found.push(nb.to); c.writes++; }
        }
        steps.push({ action: 'visit', node: cur, level: level[cur], found: found, queue: q.toArray() });
      }
      var levels = [], unreachable = [];
      for (var m = 0; m < n; m++) {
        if (level[m] === -1) { unreachable.push(m); continue; }
        while (levels.length <= level[m]) levels.push([]);
        levels[level[m]].push(m);
      }
      return { level: level, levels: levels, unreachable: unreachable, order: order, steps: steps, counts: c };
    }

    /**
     * O(V + E) time, O(V) space. Depth-first search over every vertex.
     * mode 'all': follow every shared-student edge -> connected components.
     * mode 'clash': follow only red clash edges -> clash chains. Components of
     * size 1 are isolated (no edge of that kind).
     */
    dfs(mode) {
      var c = newCounts(), n = this.nodes.length, seen = [], comps = [], steps = [], self = this;
      for (var i = 0; i < n; i++) seen[i] = false;
      function visit(v, parent, depth, comp) {
        seen[v] = true; c.traversalSteps++;
        comp.push(v); steps.push({ node: v, parent: parent, depth: depth, comp: comps.length });
        for (var k = 0; k < self.adj[v].length; k++) {
          var nb = self.adj[v][k]; c.comparisons++;
          if (mode === 'clash' && !nb.clash) continue;
          if (!seen[nb.to]) visit(nb.to, v, depth + 1, comp);
        }
      }
      for (var s = 0; s < n; s++) {
        if (!seen[s]) { var comp = []; visit(s, -1, 0, comp); comps.push(comp); }
      }
      var isolated = [], multi = [];
      for (var q = 0; q < comps.length; q++) { if (comps[q].length === 1) isolated.push(comps[q][0]); else multi.push(comps[q]); }
      return { components: comps, groups: multi, isolated: isolated, steps: steps, counts: c };
    }
  }

  // ===================================================================
  // COMPLEXITY LEDGER
  // ===================================================================
  var COMPLEXITY = [
    { key: 'array.get',        op: 'Get exam by index',         ds: 'Array',                  time: 'O(1)',            space: 'O(1)' },
    { key: 'array.add',        op: 'Add exam',                  ds: 'Array',                  time: 'O(n)',            space: 'O(1)' },
    { key: 'array.update',     op: 'Update exam',               ds: 'Array',                  time: 'O(n)',            space: 'O(1)' },
    { key: 'array.delete',     op: 'Delete exam',               ds: 'Array',                  time: 'O(n)',            space: 'O(1)' },
    { key: 'array.clash',      op: 'Detect clashes (all pairs)', ds: 'Array',                 time: 'O(n^2 + P*s)',    space: 'O(n)' },
    { key: 'sll.append',       op: 'Append room change',        ds: 'Singly list + tail',     time: 'O(1)',            space: 'O(1)' },
    { key: 'sll.removeHead',   op: 'Remove oldest notice',      ds: 'Singly list + tail',     time: 'O(1)',            space: 'O(1)' },
    { key: 'sll.render',       op: 'View change history',       ds: 'Singly list',            time: 'O(n)',            space: 'O(1)' },
    { key: 'cll.next',         op: 'Next invigilation room',    ds: 'Circular list',          time: 'O(1)',            space: 'O(1)' },
    { key: 'dll.build',        op: 'Build student schedule',    ds: 'Doubly list',            time: 'O(n*s + k^2)',    space: 'O(k)' },
    { key: 'dll.step',         op: 'Next / previous exam',      ds: 'Doubly list',            time: 'O(1)',            space: 'O(1)' },
    { key: 'search.linear',    op: 'Linear search',             ds: 'Array',                  time: 'O(n)',            space: 'O(1)' },
    { key: 'search.binary',    op: 'Binary search by ID',       ds: 'Sorted array',           time: 'O(log n)',        space: 'O(1)' },
    { key: 'sort.bubble',      op: 'Bubble sort',               ds: 'Array',                  time: 'O(n^2), best O(n)', space: 'O(1)' },
    { key: 'sort.insertion',   op: 'Insertion sort',            ds: 'Array',                  time: 'O(n^2), best O(n)', space: 'O(1)' },
    { key: 'bst.build',        op: 'BST insert (all IDs)',      ds: 'BST',                    time: 'O(n log n) avg, O(n^2) worst', space: 'O(n)' },
    { key: 'bst.search',       op: 'BST search',                ds: 'BST',                    time: 'O(log n) avg, O(n) worst', space: 'O(1)' },
    { key: 'bst.inorder',      op: 'BST in-order traversal',    ds: 'BST',                    time: 'O(n)',            space: 'O(h)' },
    { key: 'bst.height',       op: 'BST height',                ds: 'BST',                    time: 'O(n)',            space: 'O(h)' },
    { key: 'graph.build',      op: 'Build conflict graph',      ds: 'Graph (adj. list)',      time: 'O(V^2 * s)',      space: 'O(V + E)' },
    { key: 'graph.bfs',        op: 'BFS (linked-list queue)',   ds: 'Graph',                  time: 'O(V + E)',        space: 'O(V)' },
    { key: 'graph.dfs',        op: 'DFS',                       ds: 'Graph',                  time: 'O(V + E)',        space: 'O(V)' }
  ];

  class Ledger {
    /** O(k) where k = catalogue size. */
    constructor() { this.reset(); }
    /** O(k). Zero every row. */
    reset() {
      this.rows = {};
      for (var i = 0; i < COMPLEXITY.length; i++) this.rows[COMPLEXITY[i].key] = { calls: 0, total: newCounts(), last: null };
      this.lastKey = null;
    }
    /** O(1). Record one run of an operation. */
    record(key, counts) {
      var r = this.rows[key]; if (!r) return;
      r.calls++; addCounts(r.total, counts);
      r.last = { comparisons: counts.comparisons, swaps: counts.swaps, shifts: counts.shifts, pointerSteps: counts.pointerSteps, traversalSteps: counts.traversalSteps, writes: counts.writes };
      this.lastKey = key;
    }
  }

  var API = {
    newCounts: newCounts, addCounts: addCounts,
    daysFromCivil: daysFromCivil, startMinutes: startMinutes, startKey: startKey, formatDate: formatDate, fmtStudent: fmtStudent,
    normalizeRecord: normalizeRecord, sortedUniqueInts: sortedUniqueInts, intersect: intersect,
    ExamTable: ExamTable, detectClashes: detectClashes,
    RoomChangeLog: RoomChangeLog, InvigilatorRounds: InvigilatorRounds,
    StudentSchedule: StudentSchedule, buildStudentSchedule: buildStudentSchedule,
    linearSearch: linearSearch, binarySearch: binarySearch, bubbleSort: bubbleSort, insertionSort: insertionSort, fieldValue: fieldValue,
    ExamBST: ExamBST, buildBST: buildBST,
    LinkedQueue: LinkedQueue, ConflictGraph: ConflictGraph,
    COMPLEXITY: COMPLEXITY, Ledger: Ledger
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.DSA = API;
})(typeof window !== 'undefined' ? window : globalThis);
