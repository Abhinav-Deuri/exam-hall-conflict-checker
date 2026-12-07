const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/dsa/structures.js');
const S = require('../src/dsa/sample.js');

function seed() {
  const s = S.loadSample();
  const t = new D.ExamTable();
  for (const e of s.exams) assert.ok(t.add(e).ok);
  return { t, enrollment: s.enrollment, s };
}

test('seed: 9 exams, 139 distinct students', () => {
  const { t, enrollment } = seed();
  assert.equal(t.size, 9);
  let all = [];
  for (const k of Object.keys(enrollment)) all = all.concat(enrollment[k]);
  assert.equal(D.sortedUniqueInts(all).length, 139);
});

test('ExamTable add / duplicate / update / delete with shift count', () => {
  const { t } = seed();
  assert.equal(t.add({ examId: 1015, courseCode: 'X', hall: 'A', date: '2026-12-14', slot: '09:00', enrolledCount: 1 }).ok, false);
  assert.equal(t.update(1015, { courseCode: 'MA201', hall: 'Hall D', date: '2026-12-14', slot: '09:00', enrolledCount: 45 }).ok, true);
  assert.equal(t.get(0).hall, 'Hall D');
  const r = t.remove(1015); // first element: 8 shifts
  assert.equal(r.counts.shifts, 8);
  assert.equal(t.size, 8);
  assert.equal(t.remove(9999).ok, false);
});

test('normalizeRecord rejects bad input', () => {
  assert.ok(D.normalizeRecord({ examId: -1 }).error);
  assert.ok(D.normalizeRecord({ examId: 5, courseCode: 'A', hall: 'H', date: '2026-13-01', slot: '09:00', enrolledCount: 1 }).error);
  assert.equal(D.normalizeRecord({ examId: 5, courseCode: 'a', hall: 'H', date: '2026-12-01', slot: '9:00', enrolledCount: 1 }).rec.slot, '09:00');
});

test('clash detection: AI302 / DS305 share 45 students; fixing slot clears it', () => {
  const { t, enrollment } = seed();
  let r = D.detectClashes(t.toArray(), enrollment);
  assert.equal(r.studentClashes.length, 1);
  assert.equal(r.studentClashes[0].shared, 45);
  assert.equal(r.roomClashes.length, 0);
  const ds = t.toArray().find((e) => e.courseCode === 'DS305');
  t.update(ds.examId, { ...ds, slot: '15:00' });
  r = D.detectClashes(t.toArray(), enrollment);
  assert.equal(r.studentClashes.length, 0);
});

test('room clash: same hall, same slot', () => {
  const { t, enrollment } = seed();
  const ds = t.toArray().find((e) => e.courseCode === 'DS305');
  t.update(ds.examId, { ...ds, hall: 'Hall A' });
  const r = D.detectClashes(t.toArray(), enrollment);
  assert.equal(r.roomClashes.length, 1);
});

test('RoomChangeLog: O(1) append via tail, removeHead, head -> NULL', () => {
  const l = new D.RoomChangeLog();
  assert.equal(l.append('a').counts.pointerSteps, 1);
  l.append('b'); l.append('c');
  assert.equal(l.tail.data, 'c');
  assert.deepEqual(l.toArray().items, ['a', 'b', 'c']);
  assert.equal(l.removeHead().removed, 'a');
  l.removeHead(); l.removeHead();
  assert.equal(l.head, null); assert.equal(l.tail, null);
  assert.equal(l.removeHead().removed, null);
  l.append('z'); assert.equal(l.head.data, 'z');
});

test('InvigilatorRounds wraps tail -> head', () => {
  const r = new D.InvigilatorRounds();
  ['A', 'B', 'C'].forEach((h) => r.add(h));
  assert.equal(r.tail.next, r.head);
  const seen = [];
  for (let i = 0; i < 7; i++) seen.push(r.next().hall);
  assert.deepEqual(seen, ['B', 'C', 'A', 'B', 'C', 'A', 'B']);
  assert.equal(r.laps, 2);
});

test('StudentSchedule: ordered, prev/next, gap, clash gap 0', () => {
  const { t, enrollment } = seed();
  const { list } = D.buildStudentSchedule(60, t.toArray(), enrollment);
  const nodes = list.nodes();
  assert.equal(nodes.length, 5); // CS101, AI302, DS305, EE210, CS204
  for (let i = 1; i < nodes.length; i++) assert.ok(nodes[i].start >= nodes[i - 1].start);
  assert.equal(nodes[0].prev, null); assert.equal(nodes[nodes.length - 1].next, null);
  const gaps = nodes.map((n) => list.gapBefore(n));
  assert.equal(gaps[0], null);
  assert.ok(gaps.includes(0));
  list.stepNext(); list.stepNext();
  assert.equal(list.current, nodes[2]);
  list.stepPrev(); assert.equal(list.current, nodes[1]);
});

test('linear search records every comparison', () => {
  const { t } = seed();
  const r = D.linearSearch(t.toArray(), 'hall', 'hall a');
  assert.equal(r.counts.comparisons, 9);
  assert.equal(r.matches.length, 3);
});

test('binary search on sorted copy: 1071 found in 2 steps of 9', () => {
  const { t } = seed();
  const sorted = D.insertionSort(t.toArray(), 'examId').sorted;
  const r = D.binarySearch(sorted, 1071);
  assert.equal(r.steps.length, 2);
  assert.equal(sorted[r.index].examId, 1071);
  assert.equal(D.binarySearch(sorted, 9999).index, -1);
});

test('bubble vs insertion: same result, counted work', () => {
  const { t } = seed();
  for (const f of ['start', 'hall', 'courseCode', 'examId', 'enrolledCount']) {
    const b = D.bubbleSort(t.toArray(), f), i = D.insertionSort(t.toArray(), f);
    assert.deepEqual(b.sorted.map((e) => e.examId), i.sorted.map((e) => e.examId));
    for (let k = 1; k < b.sorted.length; k++) assert.ok(D.fieldValue(b.sorted[k - 1], f) <= D.fieldValue(b.sorted[k], f));
    assert.ok(b.counts.comparisons > 0 && i.counts.comparisons > 0);
  }
  // already sorted: both linear
  const sorted = D.insertionSort(t.toArray(), 'examId').sorted;
  assert.equal(D.bubbleSort(sorted, 'examId').counts.comparisons, 8);
  assert.equal(D.insertionSort(sorted, 'examId').counts.shifts, 0);
});

test('BST: inorder sorted, search path, height', () => {
  const { t } = seed();
  const { tree } = D.buildBST(t.toArray());
  const keys = tree.inorder().keys;
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1] < keys[i]);
  assert.equal(keys.length, 9);
  const s = tree.search(1056);
  assert.equal(s.found, true);
  assert.equal(s.path[0].key, tree.root.key);
  assert.equal(tree.search(1).found, false);
  assert.equal(tree.height().height, 6);
  assert.equal(tree.insert(1056, null).ok, false);
});

test('BST degenerates to a line on sorted input', () => {
  const tree = new D.ExamBST();
  for (let i = 1; i <= 6; i++) tree.insert(i, null);
  assert.equal(tree.height().height, 6);
});

test('ConflictGraph: weights, clash edge, BFS levels, DFS isolates CH120', () => {
  const { t, enrollment } = seed();
  const ex = t.toArray();
  const g = new D.ConflictGraph(ex, enrollment);
  const ai = g.indexOfExam(1063), ds = g.indexOfExam(1056), ch = g.indexOfExam(1084);
  const e = g.edges.find((x) => (x.u === ai && x.v === ds) || (x.u === ds && x.v === ai));
  assert.equal(e.w, 45); assert.equal(e.clash, true);
  assert.equal(g.adj[ch].length, 0);
  assert.equal(g.edges.filter((x) => x.clash).length, 1);
  const b = g.bfs(ai);
  assert.equal(b.level[ai], 0);
  assert.ok(b.levels[1].includes(ds));
  assert.deepEqual(b.unreachable, [ch]);
  const d = g.dfs('all');
  assert.deepEqual(d.isolated, [ch]);
  assert.equal(d.components.length, 2);
  const dc = g.dfs('clash');
  assert.equal(dc.groups.length, 1);
  assert.equal(dc.groups[0].length, 2);
});

test('LinkedQueue FIFO', () => {
  const q = new D.LinkedQueue();
  q.enqueue(1); q.enqueue(2);
  assert.equal(q.dequeue(), 1); assert.equal(q.dequeue(), 2); assert.equal(q.dequeue(), undefined);
  assert.equal(q.tail, null);
});

test('Ledger accumulates', () => {
  const l = new D.Ledger();
  const c = D.newCounts(); c.comparisons = 5;
  l.record('search.linear', c); l.record('search.linear', c);
  assert.equal(l.rows['search.linear'].calls, 2);
  assert.equal(l.rows['search.linear'].total.comparisons, 10);
  l.reset(); assert.equal(l.rows['search.linear'].calls, 0);
});
