/* UI: state, router, and the seven views. Every action calls a real DSA operation. */
(function () {
  'use strict';
  var D = window.DSA, X = window.SVGX, esc = X.esc;
  var ledger = new D.Ledger();

  var VIEWS = [
    ['exams', 'Exams'], ['rooms', 'Room changes'], ['student', 'Student schedule'], ['search', 'Search & sort'],
    ['bst', 'BST'], ['graph', 'Conflict graph'], ['complexity', 'Complexity']
  ];

  var ext = { views: {}, after: null }; // filled in by online.js when served by the server
  var S = null;      // data-structure state
  var ui = null;     // view state

  // ------------------------------------------------------------ state setup
  function emptyUi() {
    return {
      view: 'exams',
      form: { examId: '', courseCode: '', hall: '', date: '', slot: '', enrolledCount: '', students: '' },
      formMsg: null, formNote: '',
      rc: { examId: '', to: '', reason: '', apply: true }, rcMsg: null, rrHall: '', rrMsg: null,
      stuId: 'S060', stuMsg: null,
      lin: { field: 'hall', value: 'Hall A', res: null },
      bin: { id: '1071', res: null },
      sort: { field: 'start', res: null },
      bstKey: '1056', bst: null,
      gStart: '', gMode: 'all', g: null
    };
  }

  function log(key, counts) { ledger.record(key, counts); }

  function init() {
    var seed = DSA_SAMPLE.loadSample();
    ledger.reset();
    S = { table: new D.ExamTable(), enrollment: seed.enrollment, log: new D.RoomChangeLog(), rounds: new D.InvigilatorRounds(), student: null };
    for (var i = 0; i < seed.exams.length; i++) S.table.add(seed.exams[i]);
    for (var k = 0; k < seed.roomLog.length; k++) S.log.append(seed.roomLog[k]);
    var halls = [];
    for (var h = 0; h < S.table.size; h++) {
      var hall = S.table.get(h).hall, seen = false;
      for (var q = 0; q < halls.length; q++) if (halls[q] === hall) { seen = true; break; }
      if (!seen) halls.push(hall);
    }
    for (var r = 0; r < halls.length; r++) S.rounds.add(halls[r]);
    ui = emptyUi();
    recompute();
    loadStudent('S060', true);
    ledger.lastKey = null;
    var hp = (typeof location !== 'undefined' ? location.hash : '').replace('#', '').split('/'), hv = hp[0];
    for (var vi = 0; vi < VIEWS.length; vi++) if (VIEWS[vi][0] === hv) ui.view = hv;
    if (hp.length === 3) ui.inspect = { kind: hp[1], id: hp[2] };
  }

  /** Replace the data with records from the server, keeping what the user is looking at. */
  function load(data) {
    var old = S, i;
    S = { table: new D.ExamTable(), enrollment: data.enrollment, log: new D.RoomChangeLog(), rounds: new D.InvigilatorRounds(), student: old.student };
    for (i = 0; i < data.exams.length; i++) S.table.add(data.exams[i]);
    for (i = 0; i < data.roomLog.length; i++) S.log.append(data.roomLog[i]);
    var halls = old.rounds.toArray(), at = old.rounds.current ? old.rounds.current.hall : '';
    for (i = 0; i < data.exams.length; i++) if (halls.indexOf(data.exams[i].hall) < 0) halls.push(data.exams[i].hall);
    for (i = 0; i < halls.length; i++) { S.rounds.add(halls[i]); if (halls[i] === at) S.rounds.current = S.rounds.tail; }
    S.rounds.laps = old.rounds.laps;
    stopPlay();
    recompute();
  }

  /** Rebuild everything derived from the exam array. Called after every table mutation. */
  function recompute() {
    var exams = S.table.toArray();
    S.exams = exams;
    S.clash = D.detectClashes(exams, S.enrollment); log('array.clash', S.clash.counts);
    var b = D.buildBST(exams); S.bst = b.tree; log('bst.build', b.counts);
    S.graph = new D.ConflictGraph(exams, S.enrollment); log('graph.build', S.graph.counts);
    ui.lin.res = null; ui.bin.res = null; ui.sort.res = null; ui.bst = null; ui.g = null;
    if (S.student) loadStudent(S.student.list.studentId, true);
    var found = false;
    for (var i = 0; i < exams.length; i++) if (String(exams[i].examId) === ui.gStart) found = true;
    if (!found) ui.gStart = exams.length ? String(exams[0].examId) : '';
  }

  // ---------------------------------------------------------------- helpers
  function $(id) { return document.getElementById(id); }
  function val(id) { var e = $(id); return e ? e.value : ''; }
  function examById(id) { for (var i = 0; i < S.exams.length; i++) if (S.exams[i].examId === id) return S.exams[i]; return null; }
  function fmtDay(e) { return D.formatDate(e.date) + ', ' + e.slot; }
  function fmtGap(m) {
    if (m === null) return 'first exam';
    if (m === 0) return '0 min';
    var d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60, out = [];
    if (d) out.push(d + ' d'); if (h) out.push(h + ' h'); if (mm) out.push(mm + ' min');
    return out.join(' ');
  }
  function countsText(c) {
    var o = ['comparisons ' + c.comparisons];
    if (c.swaps) o.push('swaps ' + c.swaps);
    if (c.shifts) o.push('shifts ' + c.shifts);
    if (c.pointerSteps) o.push('pointer steps ' + c.pointerSteps);
    if (c.traversalSteps) o.push('traversal steps ' + c.traversalSteps);
    if (c.writes) o.push('writes ' + c.writes);
    return o.join(' · ');
  }
  function opBar() {
    var k = ledger.lastKey, row = k ? ledger.rows[k] : null, meta = null;
    for (var i = 0; i < D.COMPLEXITY.length; i++) if (D.COMPLEXITY[i].key === k) meta = D.COMPLEXITY[i];
    if (!row) return '<div class="opbar"><span class="k">Last operation</span><span>none yet</span></div>';
    return '<div class="opbar"><span class="k">Last operation</span><b>' + esc(meta.op) + '</b><span>' + esc(countsText(row.last)) + '</span><span class="k">' + esc(meta.time) + ' time · ' + esc(meta.space) + ' space</span></div>';
  }
  function head(title, tag, lede) {
    return '<div class="head"><h1>' + esc(title) + '</h1><span class="tag">' + esc(tag) + '</span></div><p class="lede">' + lede + '</p>' + opBar();
  }
  function msgHtml(m) { return '<div class="msg ' + (m ? (m.ok ? 'good' : 'err') : '') + '" role="status">' + (m ? esc(m.text) : '') + '</div>'; }
  function opt(v, label, sel) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  function examLabel(e) { return e.examId + ' ' + e.courseCode; }
  function nameOf(idx) { return S.graph.nodes[idx].courseCode; }

  /** Parse "S001-S010, S050" into a sorted unique int array. */
  function parseStudents(text) {
    var toks = text.split(/[,\s]+/), nums = [];
    for (var i = 0; i < toks.length; i++) {
      if (toks[i] === '') continue;
      var m = /^S?(\d{1,4})(?:-S?(\d{1,4}))?$/i.exec(toks[i]);
      if (!m) return { error: 'Cannot read "' + toks[i] + '". Use S001-S010, S050.' };
      var a = +m[1], b = m[2] ? +m[2] : a;
      if (b < a) return { error: 'Range ' + toks[i] + ' runs backwards.' };
      for (var n = a; n <= b; n++) nums.push(n);
    }
    return { list: D.sortedUniqueInts(nums) };
  }

  var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function hallIdx(h) { return h.charCodeAt(h.length - 1) % 4; }

  /** Day x slot week view. Pure view over the array; blocks are coloured by hall, clashes by status. */
  function gridHtml() {
    var sorted = D.insertionSort(S.exams, 'start').sorted, dates = [], slots = [], i, j, k;
    for (i = 0; i < sorted.length; i++) {
      var d = sorted[i].date, has = false;
      for (j = 0; j < dates.length; j++) if (dates[j] === d) has = true;
      if (!has) dates.push(d);
      var sl = sorted[i].slot, hs = false;
      for (j = 0; j < slots.length; j++) if (slots[j] === sl) hs = true;
      if (!hs) { slots.push(sl); k = slots.length - 1; while (k > 0 && slots[k - 1] > slots[k]) { var t = slots[k]; slots[k] = slots[k - 1]; slots[k - 1] = t; k--; } }
    }
    var h = '<div class="wk" style="--cols:' + dates.length + '"><div></div>';
    for (j = 0; j < dates.length; j++) {
      var p = dates[j].split('-'), cnt = 0, bad = false;
      for (k = 0; k < S.exams.length; k++) if (S.exams[k].date === dates[j]) { cnt++; if (S.clash.flagged[S.exams[k].examId]) bad = true; }
      var wd = WEEKDAYS[(D.daysFromCivil(+p[0], +p[1], +p[2]) % 7 + 11) % 7];
      h += '<div class="daycard' + (bad ? ' bad' : '') + '"><span>' + wd + '</span><b>' + (+p[2]) + '</b><i class="cnt">' + cnt + '</i></div>';
    }
    for (i = 0; i < slots.length; i++) {
      h += '<div class="slotlab mono">' + slots[i] + '</div>';
      for (j = 0; j < dates.length; j++) {
        var cell = '';
        for (k = 0; k < S.exams.length; k++) {
          var e = S.exams[k];
          if (e.date === dates[j] && e.slot === slots[i]) {
            var f = S.clash.flagged[e.examId];
            cell += '<button class="blk h' + hallIdx(e.hall) + (f ? ' bad' : '') + (String(e.examId) === String(ui.form.examId) ? ' sel' : '') + '" data-act="pick" data-id="' + e.examId + '"><b>' + esc(e.courseCode) + '</b><span>' + esc(e.hall) + ' · ' + e.enrolledCount + ' students</span>' + (f ? '<em>' + (f.student ? 'Student clash' : 'Room clash') + '</em>' : '') + '</button>';
          }
        }
        h += '<div class="cell">' + cell + '</div>';
      }
    }
    var halls = S.rounds.toArray(), lg = '';
    for (i = 0; i < halls.length; i++) lg += '<span><i class="h' + hallIdx(halls[i]) + '"></i>' + esc(halls[i]) + '</span>';
    return h + '</div><div class="legend">' + lg + '<span><i class="badsw"></i>in clash</span></div>';
  }

  // ------------------------------------------------------------------ views
  function viewExams() {
    var f = ui.form, rows = '', total = 0, i;
    var maxEnr = 1;
    for (i = 0; i < S.exams.length; i++) if (S.exams[i].enrolledCount > maxEnr) maxEnr = S.exams[i].enrolledCount;
    for (i = 0; i < S.exams.length; i++) {
      var e = S.exams[i], fl = S.clash.flagged[e.examId], st = '';
      if (fl && fl.student) st += 'Student clash'; if (fl && fl.room) st += (st ? ', ' : '') + 'Room clash';
      total += e.enrolledCount;
      rows += '<tr class="pick' + (fl ? ' bad' : '') + (String(e.examId) === String(f.examId) ? ' sel' : '') + '" data-act="pick" data-id="' + e.examId + '">' +
        '<td class="mono faint">' + i + '</td><td class="mono">' + e.examId + '</td><td><b class="crs">' + esc(e.courseCode) + '</b></td><td><span class="hl h' + hallIdx(e.hall) + '">' + esc(e.hall) + '</span></td>' +
        '<td>' + D.formatDate(e.date) + '</td><td class="mono">' + e.slot + '</td><td class="num"><div class="enr"><span>' + e.enrolledCount + '</span><i><b style="width:' + Math.round(100 * e.enrolledCount / maxEnr) + '%"></b></i></div></td>' +
        '<td>' + (fl ? '<span class="st bad"><i></i>' + st + '</span>' : '<span class="st ok"><i></i>Clear</span>') + '</td></tr>';
    }
    var table = '<div class="scroll"><table class="tbl"><thead><tr><th>Index</th><th>Exam ID</th><th>Course</th><th>Hall</th><th>Date</th><th>Slot</th><th class="num">Enrolled</th><th>Status</th></tr></thead><tbody>' + rows +
      '</tbody><tfoot><tr><td colspan="6">' + S.exams.length + ' exams</td><td class="num">' + total + '</td><td class="faint">seats, not distinct students</td></tr></tfoot></table></div>';

    var cb = '', sc = S.clash.studentClashes, rc = S.clash.roomClashes;
    if (!sc.length && !rc.length) cb = '<div class="clashbox"><p class="green"><b>No clashes.</b> No two exams in one slot share a student, and no hall is double-booked.</p></div>';
    else {
      cb = '<div class="clashbox bad">';
      for (i = 0; i < sc.length; i++) {
        var s = sc[i], names = [];
        for (var k = 0; k < s.sample.length; k++) names.push(D.fmtStudent(s.sample[k]));
        cb += '<p class="red"><b>Student clash.</b> ' + esc(s.a.courseCode) + ' (' + s.a.examId + ') and ' + esc(s.b.courseCode) + ' (' + s.b.examId + ') share <span class="mono">' + s.shared + '</span> students at ' + fmtDay(s.a) +
          '. <span class="muted">e.g. ' + names.join(', ') + (s.shared > names.length ? ', ...' : '') + '</span></p>';
      }
      for (i = 0; i < rc.length; i++) cb += '<p class="red"><b>Room clash.</b> ' + esc(rc[i].a.courseCode) + ' and ' + esc(rc[i].b.courseCode) + ' are both in ' + esc(rc[i].a.hall) + ' at ' + fmtDay(rc[i].a) + '.</p>';
      cb += '</div>';
    }

    var form = '<h2>Record</h2>' +
      '<div class="field"><label for="f-id">Exam ID</label><input id="f-id" class="mono" inputmode="numeric" value="' + esc(f.examId) + '" style="width:100%"></div>' +
      '<div class="row" style="margin-bottom:12px"><div class="field" style="flex:1"><label for="f-course">Course code</label><input id="f-course" class="mono" value="' + esc(f.courseCode) + '" style="width:100%"></div>' +
      '<div class="field" style="flex:1"><label for="f-hall">Hall</label><input id="f-hall" value="' + esc(f.hall) + '" style="width:100%"></div></div>' +
      '<div class="row" style="margin-bottom:12px"><div class="field" style="flex:1"><label for="f-date">Date</label><input id="f-date" type="date" value="' + esc(f.date) + '" style="width:100%"></div>' +
      '<div class="field" style="flex:1"><label for="f-slot">Slot</label><input id="f-slot" class="mono" placeholder="12:00" value="' + esc(f.slot) + '" style="width:100%"></div></div>' +
      '<div class="field"><label for="f-count">Enrolled count</label><input id="f-count" class="mono" inputmode="numeric" value="' + esc(f.enrolledCount) + '" style="width:100%"></div>' +
      '<div class="field"><label for="f-students">Students (optional)</label><textarea id="f-students" placeholder="S001-S030, S045" style="width:100%">' + esc(f.students) + '</textarea></div>' +
      '<p class="faint" style="font-size:12px;margin:0 0 12px">' + esc(ui.formNote || 'Student IDs drive both clash types and the graph. If given, they set the enrolled count. Leave blank on update to keep the stored list.') + '</p>' +
      '<div class="row"><button class="btn primary" data-act="add">Add</button><button class="btn" data-act="update">Update</button><button class="btn danger" data-act="delete">Delete</button><button class="btn" data-act="clear">Clear</button></div>' +
      msgHtml(ui.formMsg);

    return head('Exams', 'array · ExamTable', 'Records sit in one array. Adding appends in O(1) after a duplicate scan; deleting shifts every later record left. Click a row to edit it. Clash rows are tinted.') +
      '<div class="cols"><div><section class="block"><h2>Week grid</h2>' + gridHtml() + '</section><section class="block"><h2>Timetable</h2>' + table + '</section><section class="block"><h2>Clash report</h2>' + cb + '</section></div><div class="side">' + form + '</div></div>';
  }

  function viewRooms() {
    var arr = S.log.toArray();
    var items = [], lines = '', i;
    for (i = 0; i < arr.items.length; i++) {
      var d = arr.items[i];
      items.push({ l1: d.examId + ' ' + d.courseCode, from: d.from, to: d.to, reason: d.reason });
      lines += '<li class="mono" style="margin-bottom:4px">' + esc(d.examId + ' ' + d.courseCode + ': ' + d.from + ' -> ' + d.to + ', ' + d.reason) + '</li>';
    }
    var ptr = 'head -&gt; ' + (arr.items.length ? arr.items.map(function (d) { return '[' + d.examId + ']'; }).join(' -&gt; ') + ' -&gt; ' : '') + 'NULL';
    var rc = ui.rc, opts = '';
    for (i = 0; i < S.exams.length; i++) opts += opt(S.exams[i].examId, examLabel(S.exams[i]) + ' (' + S.exams[i].hall + ')', String(S.exams[i].examId) === String(rc.examId));
    var halls = S.rounds.toArray(), cur = -1, node = S.rounds.head;
    for (i = 0; i < halls.length; i++) { if (node === S.rounds.current) cur = i; node = node.next; }
    var tailTxt = S.log.tail ? S.log.tail.data.examId + ' ' + S.log.tail.data.courseCode : 'NULL';

    return head('Room changes', 'singly linked list · circular linked list', 'Each change is appended at the tail in O(1), with no walk from the head. The oldest notice is removed by moving head forward. Invigilator rounds are a ring: the last hall points back to the first.') +
      '<section class="block"><div class="cols"><div><h2>Room change log</h2><div class="diagram">' + X.singly(items, ui.inspect) + '</div><p class="pointers">' + ptr + '</p>' +
      '<p class="pointers" style="margin-top:4px">length ' + S.log.length + ' · tail ' + esc(tailTxt) + '</p>' +
      (lines ? '<ul style="list-style:none;padding:0;margin:16px 0 0">' + lines + '</ul>' : '') + '</div>' +
      '<div class="side"><h2>Log a change</h2>' +
      '<div class="field"><label for="rc-exam">Exam</label><select id="rc-exam" style="width:100%">' + opts + '</select></div>' +
      '<div class="field"><label for="rc-to">New hall</label><input id="rc-to" value="' + esc(rc.to) + '" placeholder="Hall D" style="width:100%"></div>' +
      '<div class="field"><label for="rc-why">Reason</label><input id="rc-why" value="' + esc(rc.reason) + '" placeholder="AC fault" style="width:100%"></div>' +
      '<div class="field"><label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" id="rc-apply" style="height:auto"' + (rc.apply ? ' checked' : '') + '> Apply to timetable</label></div>' +
      '<div class="row"><button class="btn primary" data-act="rc-append">Append at tail</button><button class="btn" data-act="rc-remove">Remove oldest</button></div>' + msgHtml(ui.rcMsg) + '</div></div></section>' +
      '<section class="block"><div class="cols"><div><h2>Invigilator rounds</h2><div class="diagram">' + X.circular(halls, cur, ui.inspect, S.rounds.laps) + '</div></div>' +
      '<div class="side"><h2>Round</h2><dl class="facts"><dt>Now at</dt><dd>' + esc(S.rounds.current ? S.rounds.current.hall : 'none') + '</dd><dt>Halls</dt><dd>' + halls.length + '</dd><dt>Laps</dt><dd>' + S.rounds.laps + '</dd></dl>' +
      '<div class="row" style="margin:16px 0"><button class="btn primary" data-act="rr-next">Next room</button></div>' +
      '<div class="row"><div class="field"><label for="rr-hall">Add hall</label><input id="rr-hall" value="' + esc(ui.rrHall) + '" placeholder="Hall E"></div><button class="btn" data-act="rr-add">Add</button></div>' + msgHtml(ui.rrMsg) + '</div></div></section>';
  }

  function loadStudent(id, quiet) {
    var m = /^S?(\d{1,4})$/i.exec(String(id).trim());
    if (!m) { ui.stuMsg = { ok: false, text: 'Student IDs look like S046.' }; S.student = null; return; }
    var no = +m[1], r = D.buildStudentSchedule(no, S.exams, S.enrollment);
    if (!quiet) log('dll.build', r.counts);
    if (r.list.length === 0) { S.student = null; ui.stuMsg = { ok: false, text: D.fmtStudent(no) + ' is not enrolled in any exam.' }; return; }
    S.student = { list: r.list }; ui.stuMsg = null; ui.stuId = D.fmtStudent(no);
  }

  function viewStudent() {
    var st = S.student, body = '';
    if (st) {
      var nodes = st.list.nodes(), items = [], cur = -1, i;
      for (i = 0; i < nodes.length; i++) {
        var n = nodes[i], gap = st.list.gapBefore(n);
        if (n === st.list.current) cur = i;
        items.push({ l1: n.exam.courseCode + ' · ' + n.exam.examId, hall: n.exam.hall, when: D.formatDate(n.exam.date) + ' ' + n.exam.slot, gap: gap === null ? 'first exam' : 'gap ' + fmtGap(gap), clash: gap === 0 });
      }
      var c = st.list.current, gp = st.list.gapBefore(c), rows = '';
      for (i = 0; i < nodes.length; i++) {
        var g2 = st.list.gapBefore(nodes[i]);
        rows += '<tr class="' + (nodes[i] === c ? 'cur' : '') + (g2 === 0 ? ' bad' : '') + '"><td class="mono">' + (i + 1) + '</td><td class="mono">' + esc(nodes[i].exam.courseCode) + '</td><td>' + esc(nodes[i].exam.hall) + '</td><td>' + fmtDay(nodes[i].exam) + '</td><td>' + fmtGap(g2) + '</td><td class="' + (g2 === 0 ? 'red' : 'faint') + '">' + (g2 === 0 ? 'CLASH' : '') + '</td></tr>';
      }
      body = '<section class="block"><h2>' + esc(D.fmtStudent(st.list.studentId)) + ' · ' + nodes.length + ' exams, ordered by start time</h2><div class="diagram">' + X.doubly(items, cur, ui.inspect) + '</div></section>' +
        '<section class="block"><div class="cols even"><div class="hero" style="background:' + X.hallColor(c.exam.hall) + '"><h2>Current exam</h2><dl class="facts">' +
        '<dt>Course</dt><dd>' + esc(c.exam.courseCode) + ' (' + c.exam.examId + ')</dd><dt>Room</dt><dd>' + esc(c.exam.hall) + '</dd><dt>Slot</dt><dd>' + fmtDay(c.exam) + '</dd>' +
        '<dt>Gap since previous</dt><dd class="' + (gp === 0 ? 'red' : '') + '">' + fmtGap(gp) + (gp === 0 ? ' — CLASH' : '') + '</dd></dl>' +
        '<div class="row" style="margin-top:16px"><button class="btn" data-act="stu-prev"' + (c.prev ? '' : ' disabled') + '>Prev</button><button class="btn primary" data-act="stu-next"' + (c.next ? '' : ' disabled') + '>Next</button></div></div>' +
        '<div><h2>Full schedule</h2><table><thead><tr><th>#</th><th>Course</th><th>Room</th><th>Slot</th><th>Gap</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div></section>';
    } else body = '<p class="muted">Load a student to build their schedule.</p>';

    return head('Student schedule', 'doubly linked list · StudentSchedule', 'The student’s exams are linked in time order. Prev and Next follow one pointer each, so a step costs O(1). A gap of zero means two exams share a slot. Try S046 or S060.') +
      '<div class="row" style="margin-bottom:24px"><div class="field"><label for="stu-id">Student ID</label><input id="stu-id" class="mono" value="' + esc(ui.stuId) + '" list="stu-list" style="width:120px"></div>' +
      '<datalist id="stu-list"><option value="S046"><option value="S060"><option value="S010"><option value="S090"></datalist>' +
      '<button class="btn primary" data-act="stu-load">Load</button><button class="btn" data-act="stu-load" data-id="S046">S046</button><button class="btn" data-act="stu-load" data-id="S060">S060</button></div>' + msgHtml(ui.stuMsg) + body;
  }

  var FIELDS = [['hall', 'Hall'], ['courseCode', 'Course code'], ['date', 'Date'], ['slot', 'Slot']];
  var SORTS = [['start', 'Start time'], ['hall', 'Room'], ['courseCode', 'Course code'], ['examId', 'Exam ID'], ['enrolledCount', 'Enrolled count']];

  function sortTable(res, algo) {
    var r = res[algo], rows = '';
    for (var i = 0; i < r.passes.length && i < 12; i++) rows += '<tr><td class="mono">' + r.passes[i].pass + '</td><td class="mono" style="font-size:11.5px">' + r.passes[i].order.join(' ') + '</td><td class="num">' + r.passes[i].comparisons + '</td><td class="num">' + r.passes[i].moves + '</td></tr>';
    return rows;
  }

  function viewSearch() {
    var L = ui.lin, B = ui.bin, T = ui.sort, i;
    var fopts = ''; for (i = 0; i < FIELDS.length; i++) fopts += opt(FIELDS[i][0], FIELDS[i][1], L.field === FIELDS[i][0]);
    var lres = '';
    if (L.res) {
      var rows = '';
      for (i = 0; i < L.res.steps.length; i++) { var s = L.res.steps[i]; rows += '<tr class="' + (s.match ? 'hit' : '') + '"><td class="mono">' + (i + 1) + '</td><td class="mono">a[' + s.index + ']</td><td class="mono">' + s.examId + '</td><td>' + esc(s.value) + '</td><td class="' + (s.match ? 'green' : 'faint') + '">' + (s.match ? 'match' : 'no') + '</td></tr>'; }
      lres = '<p class="muted" style="margin:16px 0 8px"><span class="mono">' + L.res.counts.comparisons + '</span> comparisons, <span class="mono">' + L.res.matches.length + '</span> matches. The whole array is scanned, so every hit is found.</p><div class="scroll"><table><thead><tr><th>Step</th><th>Index</th><th>Exam ID</th><th>' + esc(L.field) + '</th><th>Result</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    var bres = '';
    if (B.res) {
      var strip = '', rr = '';
      for (i = 0; i < B.res.sorted.length; i++) {
        var on = false; for (var t = 0; t < B.res.r.steps.length; t++) if (B.res.r.steps[t].mid === i) on = true;
        strip += '<span data-act="inspect" data-kind="array" data-id="' + B.res.sorted[i].examId + '" class="' + (on ? 'on' : '') + '">' + B.res.sorted[i].examId + '</span>';
      }
      for (i = 0; i < B.res.r.steps.length; i++) { var q = B.res.r.steps[i]; rr += '<tr class="' + (q.rel === '=' ? 'hit' : '') + '"><td class="mono">' + (i + 1) + '</td><td class="mono">' + q.low + '</td><td class="mono">' + q.mid + '</td><td class="mono">' + q.high + '</td><td class="mono">' + q.midId + '</td><td>' + (q.rel === '=' ? '<span class="green">found</span>' : q.rel === '<' ? 'a[mid] &lt; key, low = mid + 1' : 'a[mid] &gt; key, high = mid - 1') + '</td></tr>'; }
      bres = '<p class="muted" style="margin:16px 0 8px">' + (B.res.r.index >= 0 ? 'Found at sorted index <span class="mono">' + B.res.r.index + '</span>' : 'Not found') + ' in <span class="mono">' + B.res.r.steps.length + '</span> steps out of <span class="mono">' + B.res.sorted.length + '</span> records. Preparing the sorted copy cost ' + esc(countsText(B.res.prep)) + '.</p>' +
        '<div class="strip" style="margin-bottom:16px">' + strip + '</div><table><thead><tr><th>Step</th><th>low</th><th>mid</th><th>high</th><th>a[mid]</th><th>Decision</th></tr></thead><tbody>' + rr + '</tbody></table>';
    }
    var sopts = ''; for (i = 0; i < SORTS.length; i++) sopts += opt(SORTS[i][0], SORTS[i][1], T.field === SORTS[i][0]);
    var sres = '';
    if (T.res) {
      var b = T.res.bubble.counts, n = T.res.insertion.counts, fin = '';
      for (i = 0; i < T.res.bubble.sorted.length; i++) { var e = T.res.bubble.sorted[i]; fin += '<span>' + e.examId + '</span>'; }
      var mx = Math.max(b.comparisons, n.comparisons, b.swaps, n.shifts, 1);
      function bar(l, v, c) { return '<div class="bar"><span class="bl">' + l + '</span><span class="track"><i class="' + c + '" style="width:' + (v / mx * 100) + '%"></i></span><span class="bv mono">' + v + '</span></div>'; }
      sres = '<div class="bars">' + bar('Bubble comparisons', b.comparisons, 'a') + bar('Insertion comparisons', n.comparisons, 'b') + bar('Bubble swaps', b.swaps, 'a') + bar('Insertion shifts', n.shifts, 'b') + '</div>' +
        '<div class="compare" style="margin-top:24px">' +
        '<div><h2>Bubble sort</h2><div class="big">' + b.comparisons + ' <span class="faint" style="font-size:13px;font-weight:400;font-family:var(--sans)">comparisons</span></div><div class="big">' + b.swaps + ' <span class="faint" style="font-size:13px;font-weight:400;font-family:var(--sans)">swaps</span></div>' +
        '<table style="margin-top:16px"><thead><tr><th>Pass</th><th>Order after pass</th><th class="num">Cmp</th><th class="num">Swaps</th></tr></thead><tbody>' + sortTable(T.res, 'bubble') + '</tbody></table></div>' +
        '<div><h2>Insertion sort</h2><div class="big">' + n.comparisons + ' <span class="faint" style="font-size:13px;font-weight:400;font-family:var(--sans)">comparisons</span></div><div class="big">' + n.shifts + ' <span class="faint" style="font-size:13px;font-weight:400;font-family:var(--sans)">shifts</span></div>' +
        '<table style="margin-top:16px"><thead><tr><th>Key</th><th>Order after insert</th><th class="num">Cmp</th><th class="num">Shifts</th></tr></thead><tbody>' + sortTable(T.res, 'insertion') + '</tbody></table></div></div>' +
        '<p class="muted" style="margin-top:16px">Both produce this order by ' + esc(T.res.label.toLowerCase()) + ':</p><div class="strip">' + fin + '</div>';
    }
    return head('Search & sort', 'linear · binary · bubble · insertion', 'Linear search scans the unsorted array. Binary search needs a sorted copy, which is built by insertion sort, then halves the range each step. The two sorts run on identical data so their costs compare directly.') +
      '<section class="block"><h2>Linear search · O(n)</h2><div class="row"><div class="field"><label for="lin-f">Field</label><select id="lin-f">' + fopts + '</select></div><div class="field"><label for="lin-v">Value</label><input id="lin-v" value="' + esc(L.value) + '" placeholder="Hall A, AI302, 15 Dec, 12:00"></div><button class="btn primary" data-act="lin-run">Search</button></div>' + lres + '</section>' +
      '<section class="block"><h2>Binary search by exam ID · O(log n)</h2><div class="row"><div class="field"><label for="bin-v">Exam ID</label><input id="bin-v" class="mono" value="' + esc(B.id) + '" inputmode="numeric"></div><button class="btn primary" data-act="bin-run">Search</button></div>' + bres + '</section>' +
      '<section class="block"><h2>Bubble sort vs insertion sort · O(n²)</h2><div class="row"><div class="field"><label for="sort-f">Sort by</label><select id="sort-f">' + sopts + '</select></div><button class="btn primary" data-act="sort-run">Run both</button></div>' + sres + '</section>';
  }

  function viewBst() {
    var tree = S.bst, st = ui.bst, shown = [], found = null, steps = '', i;
    if (st) {
      var cnt = st.step;
      for (i = 0; i < cnt; i++) shown.push(st.res.path[i].key);
      if (st.res.found && cnt === st.res.path.length) found = st.res.path[cnt - 1].key;
      for (i = 0; i < cnt; i++) {
        var p = st.res.path[i];
        steps += '<tr class="' + (p.dir === '=' ? 'cur' : '') + '"><td class="mono">' + (i + 1) + '</td><td class="mono">' + p.key + '</td><td>' + (p.dir === '=' ? 'equal: found' : st.key < p.key ? st.key + ' &lt; ' + p.key + ', go left' : st.key + ' &gt; ' + p.key + ', go right') + '</td></tr>';
      }
    }
    var io = tree.inorder();
    var h = tree.height();
    var strip = '';
    for (i = 0; i < io.keys.length; i++) { var on = false; for (var t = 0; t < shown.length; t++) if (shown[t] === io.keys[i]) on = true; strip += '<span data-act="inspect" data-kind="bst" data-id="' + io.keys[i] + '" class="' + (on ? 'on' : '') + '">' + io.keys[i] + '</span>'; }
    var ideal = 0, nn = tree.size; while (nn > 0) { ideal++; nn = Math.floor(nn / 2); }
    var status = '';
    if (st) status = st.step < st.res.path.length ? '<p class="amber">Comparing at step ' + st.step + ' of ' + st.res.path.length + '.</p>' : st.res.found ? '<p class="amber"><b>Found ' + st.key + '</b> after ' + st.res.path.length + ' comparisons.</p>' : '<p class="amber"><b>' + st.key + ' is not in the tree.</b> The search fell off after ' + st.res.path.length + ' comparisons.</p>';
    var dl = ''; for (i = 0; i < S.exams.length; i++) dl += '<option value="' + S.exams[i].examId + '">';
    return head('BST', 'binary search tree · ExamBST', 'Every exam ID is inserted in table order into a plain binary search tree with no balancing. The search path is highlighted in amber. In-order traversal returns the IDs sorted.') +
      '<div class="cols"><div><h2>Tree</h2><div class="diagram">' + X.bst(tree, shown, found, ui.inspect) + '</div><h2 style="margin-top:24px">In-order traversal</h2><div class="strip">' + strip + '</div></div>' +
      '<div class="side"><h2>Search</h2><div class="row"><div class="field"><label for="bst-k">Exam ID</label><input id="bst-k" class="mono" list="bst-l" value="' + esc(ui.bstKey) + '" inputmode="numeric" style="width:120px"></div><button class="btn primary" data-act="bst-search">Search</button></div><datalist id="bst-l">' + dl + '</datalist>' +
      '<div class="row" style="margin-top:8px"><button class="btn" data-act="bst-step"' + (st && st.step < st.res.path.length ? '' : ' disabled') + '>Step</button><button class="btn" data-act="bst-full"' + (st ? '' : ' disabled') + '>Show full path</button><button class="btn" data-act="bst-clear"' + (st ? '' : ' disabled') + '>Clear</button></div>' +
      '<div style="margin:16px 0">' + status + '</div>' + (steps ? '<table><thead><tr><th>Step</th><th>Node</th><th>Decision</th></tr></thead><tbody>' + steps + '</tbody></table>' : '') +
      '<h2 style="margin-top:24px">Shape</h2><dl class="facts"><dt>Nodes</dt><dd>' + tree.size + '</dd><dt>Height</dt><dd>' + h.height + ' levels</dd><dt>Best possible</dt><dd>' + ideal + ' levels</dd><dt>Root</dt><dd>' + (tree.root ? tree.root.key : 'none') + '</dd></dl>' +
      '<p class="muted" style="margin-top:8px">Height decides search cost. Inserting IDs in sorted order makes a straight line of n levels.</p></div></div>';
  }

  function viewGraph() {
    var g = S.graph, G = ui.g, i, nodeFill, hotEdge, badge, side = '';
    var startIdx = g.indexOfExam(+ui.gStart);
    function U(n) { return { bg: X.hallColor(g.nodes[n].hall), fg: '#2A1F18' }; }
    if (G && G.algo === 'bfs') {
      var seen = [], lv = [];
      for (i = 0; i < g.nodes.length; i++) { seen[i] = false; lv[i] = -1; }
      seen[G.start] = true; lv[G.start] = 0;
      for (i = 0; i < G.step; i++) {
        var stp = G.res.steps[i];
        for (var f = 0; f < stp.found.length; f++) { seen[stp.found[f]] = true; lv[stp.found[f]] = stp.level + 1; }
      }
      var complete = G.step === G.res.steps.length;
      nodeFill = function (n) {
        if (!seen[n]) return complete ? { bg: '#FBF7F0', fg: '#6B5B4E', dashed: true, stroke: '#9A8B7D' } : U(n);
        var k = lv[n] > 4 ? 4 : lv[n]; return { bg: X.LEVEL_FILL[k], fg: X.LEVEL_TEXT[k] };
      };
      badge = function (n) { return seen[n] ? 'L' + lv[n] : ''; };
      hotEdge = function (e) { return seen[e.u] && seen[e.v]; };
      var rows = '';
      for (i = 0; i < G.step; i++) {
        var s2 = G.res.steps[i], fnames = [];
        for (var q = 0; q < s2.found.length; q++) fnames.push(nameOf(s2.found[q]));
        var qn = []; for (var z = 0; z < s2.queue.length; z++) qn.push(nameOf(s2.queue[z]));
        rows += '<tr><td class="mono">' + (i + 1) + '</td><td class="mono">' + (s2.action === 'start' ? 'enqueue ' : 'dequeue ') + esc(nameOf(s2.node)) + '</td><td class="mono">' + esc(fnames.join(', ') || '-') + '</td><td class="mono">[' + esc(qn.join(', ')) + ']</td></tr>';
      }
      var lvl = '';
      if (complete) {
        for (i = 0; i < G.res.levels.length; i++) {
          var items = [];
          for (var m = 0; m < G.res.levels[i].length; m++) {
            var ix = G.res.levels[i][m], extra = '';
            if (i === 1) for (var ae = 0; ae < g.adj[G.start].length; ae++) if (g.adj[G.start][ae].to === ix) extra = ' <span class="' + (g.adj[G.start][ae].clash ? 'red' : 'faint') + '">(' + g.adj[G.start][ae].w + (g.adj[G.start][ae].clash ? ', same slot' : '') + ')</span>';
            items.push('<span class="mono">' + esc(nameOf(ix)) + '</span>' + extra);
          }
          lvl += '<tr><td class="mono">' + i + '</td><td class="muted">' + (i === 0 ? 'start' : i === 1 ? 'direct clash risk' : i + ' hops') + '</td><td>' + items.join(', ') + '</td></tr>';
        }
        if (G.res.unreachable.length) { var un = []; for (i = 0; i < G.res.unreachable.length; i++) un.push('<span class="mono">' + esc(nameOf(G.res.unreachable[i])) + '</span>'); lvl += '<tr><td class="mono">-</td><td class="muted">unreachable</td><td>' + un.join(', ') + '</td></tr>'; }
      }
      side = '<h2>BFS from ' + esc(nameOf(G.start)) + '</h2><p class="muted">Queue is a linked list: enqueue at the tail, dequeue at the head, both O(1). ' + esc(countsText(G.res.counts)) + '.</p>' +
        (lvl ? '<table style="margin-bottom:24px"><thead><tr><th>Level</th><th>Meaning</th><th>Exams</th></tr></thead><tbody>' + lvl + '</tbody></table>' : '') +
        '<table><thead><tr><th>Step</th><th>Action</th><th>Discovered</th><th>Queue</th></tr></thead><tbody>' + rows + '</tbody></table>';
    } else if (G && G.algo === 'dfs') {
      var comp = [], ord = [];
      for (i = 0; i < g.nodes.length; i++) { comp[i] = -1; ord[i] = 0; }
      for (i = 0; i < G.step; i++) { comp[G.res.steps[i].node] = G.res.steps[i].comp; ord[G.res.steps[i].node] = i + 1; }
      var done = G.step === G.res.steps.length;
      nodeFill = function (n) { if (comp[n] < 0) return U(n); if (done && G.res.isolated.length && G.res.components[comp[n]].length === 1) return { bg: '#FFFFFF', fg: '#2A1F18', stroke: '#2A1F18', dashed: true }; var k = comp[n] % X.COMP_FILL.length; return { bg: X.COMP_FILL[k], fg: '#fff' }; };
      badge = function (n) { return ord[n] ? '#' + ord[n] : ''; };
      hotEdge = function (e) { return comp[e.u] >= 0 && comp[e.u] === comp[e.v]; };
      var dr = '';
      for (i = 0; i < G.step; i++) { var d2 = G.res.steps[i]; dr += '<tr><td class="mono">' + (i + 1) + '</td><td class="mono">' + esc(nameOf(d2.node)) + '</td><td class="mono">' + (d2.parent < 0 ? 'root' : esc(nameOf(d2.parent))) + '</td><td class="mono">' + d2.depth + '</td><td class="mono">' + (d2.comp + 1) + '</td></tr>'; }
      var sm = '';
      if (done) {
        for (i = 0; i < G.res.groups.length; i++) { var nm = []; for (var gg = 0; gg < G.res.groups[i].length; gg++) nm.push(nameOf(G.res.groups[i][gg])); sm += '<p style="margin:0 0 8px"><b>' + (G.mode === 'clash' ? 'Clash group ' : 'Component ') + (i + 1) + '</b> <span class="mono ' + (G.mode === 'clash' ? 'red' : '') + '">' + esc(nm.join(' - ')) + '</span></p>'; }
        if (G.res.isolated.length) { var iso = []; for (i = 0; i < G.res.isolated.length; i++) iso.push(nameOf(G.res.isolated[i])); sm += '<p style="margin:0 0 8px"><b>' + (G.mode === 'clash' ? 'No clash edge' : 'Isolated') + '</b> <span class="mono">' + esc(iso.join(', ')) + '</span> <span class="muted">' + (G.mode === 'clash' ? 'safe in their current slot' : 'shares no students, can sit in any slot') + '</span></p>'; }
      }
      side = '<h2>DFS · ' + (G.mode === 'clash' ? 'red clash edges only' : 'all shared-student edges') + '</h2><p class="muted">Depth first, one connected chain at a time. ' + esc(countsText(G.res.counts)) + '.</p>' + sm +
        '<table style="margin-top:16px"><thead><tr><th>Step</th><th>Visit</th><th>From</th><th>Depth</th><th>Comp.</th></tr></thead><tbody>' + dr + '</tbody></table>';
    } else {
      nodeFill = function (n) { return U(n); };
      var er = '';
      for (i = 0; i < g.edges.length; i++) { var ed = g.edges[i]; er += '<tr class="' + (ed.clash ? 'bad' : '') + '"><td class="mono">' + esc(g.nodes[ed.u].courseCode) + ' - ' + esc(g.nodes[ed.v].courseCode) + '</td><td class="num">' + ed.w + '</td><td class="' + (ed.clash ? 'red' : 'faint') + '">' + (ed.clash ? 'same slot: clash' : 'different slots') + '</td></tr>'; }
      side = '<h2>Edges</h2><p class="muted">' + g.nodes.length + ' vertices, ' + g.edges.length + ' edges. Edge weight = students shared. Run BFS or DFS to trace the graph.</p><div class="scroll" style="max-height:360px;overflow-y:auto"><table><thead><tr><th>Exams</th><th class="num">Shared</th><th>Slots</th></tr></thead><tbody>' + er + '</tbody></table></div>';
    }
    var sopts = ''; for (i = 0; i < S.exams.length; i++) sopts += opt(S.exams[i].examId, examLabel(S.exams[i]), String(S.exams[i].examId) === ui.gStart);
    var canStep = G && G.step < G.res.steps.length;
    var lg = G && G.algo === 'bfs' ? '<span><i style="background:#2A1F18"></i>start</span><span><i style="background:#C8501F"></i>level 1</span><span><i style="background:#E58A5A"></i>level 2</span><span><i style="background:#F2BE9A"></i>level 3</span><span><i style="background:#F8DEC9"></i>level 4+</span>' : '';
    return head('Conflict graph', 'adjacency list · BFS · DFS', 'Vertices are exams. An edge means the two exams share students and its number says how many. A red edge means both exams sit in the same slot. BFS colors exams by hops from a start exam; DFS follows whole chains.') +
      '<div class="row" style="margin-bottom:24px"><div class="field"><label for="g-start">Start exam</label><select id="g-start">' + sopts + '</select></div>' +
      '<button class="btn primary" data-act="g-bfs">Run BFS</button>' +
      '<div class="field" style="margin-left:16px"><label for="g-mode">DFS follows</label><select id="g-mode">' + opt('all', 'All shared-student edges', ui.gMode === 'all') + opt('clash', 'Red clash edges only', ui.gMode === 'clash') + '</select></div>' +
      '<button class="btn primary" data-act="g-dfs">Run DFS</button>' +
      '<span style="width:16px"></span><button class="btn" data-act="g-step"' + (canStep ? '' : ' disabled') + '>Step</button><button class="btn" data-act="g-full"' + (canStep ? '' : ' disabled') + '>Run to end</button><button class="btn" data-act="g-clear"' + (G ? '' : ' disabled') + '>Clear</button></div>' +
      '<div class="cols wide"><div><div class="diagram">' + X.graph(g, { fill: nodeFill, badge: badge, hotEdge: hotEdge, dim: !!G }, ui.inspect) + '</div><div class="legend"><span><i style="background:#B91C1C;border-color:#B91C1C"></i>clash edge (same slot)</span><span><i style="background:#C9BBA5"></i>shared students, different slots</span>' + lg + '</div></div><div>' + side + '</div></div>';
  }

  function viewComplexity() {
    var rows = '', tot = D.newCounts(), calls = 0;
    for (var i = 0; i < D.COMPLEXITY.length; i++) {
      var m = D.COMPLEXITY[i], r = ledger.rows[m.key], t = r.total, last = r.last;
      D.addCounts(tot, t); calls += r.calls;
      rows += '<tr class="' + (ledger.lastKey === m.key ? 'sel' : '') + (r.calls ? '' : ' dim') + '"><td>' + esc(m.op) + '</td><td class="muted">' + esc(m.ds) + '</td><td class="mono">' + esc(m.time) + '</td><td class="mono">' + esc(m.space) + '</td>' +
        '<td class="num mono">' + r.calls + '</td><td class="num mono">' + t.comparisons + '</td><td class="num mono">' + (t.swaps + t.shifts) + '</td><td class="num mono">' + (t.pointerSteps + t.traversalSteps) + '</td><td class="num mono">' + (last ? last.comparisons : '-') + '</td></tr>';
    }
    return head('Complexity', 'ledger', 'Asymptotic cost of every operation, next to live counters from this session. Counts add up each time an operation runs, including the automatic rebuilds after you edit the timetable. Rows you have not touched are greyed.') +
      '<div class="row" style="margin-bottom:16px"><button class="btn" data-act="ledger-reset">Reset counters</button></div>' +
      '<div class="scroll"><table><thead><tr><th>Operation</th><th>Structure</th><th>Time</th><th>Extra space</th><th class="num">Runs</th><th class="num">Comparisons</th><th class="num">Swaps + shifts</th><th class="num">Pointer + traversal steps</th><th class="num">Last run cmp</th></tr></thead><tbody>' + rows +
      '</tbody><tfoot><tr><td colspan="4">Total</td><td class="num mono">' + calls + '</td><td class="num mono">' + tot.comparisons + '</td><td class="num mono">' + (tot.swaps + tot.shifts) + '</td><td class="num mono">' + (tot.pointerSteps + tot.traversalSteps) + '</td><td></td></tr></tfoot></table></div>' +
      '<p class="muted" style="margin-top:16px;max-width:72ch">n = exams, s = students per exam, k = exams for one student, P = pairs of exams in one slot, V and E = graph vertices and edges, h = BST height.</p>';
  }

  // ----------------------------------------------------------------- render
  // -------------------------------------------------------------- inspector
  function sllAt(i) { var c = S.log.head, k = 0; while (c && k < i) { c = c.next; k++; } return c; }
  function sllLabel(n) { return n ? n.data.examId + ' ' + n.data.courseCode : 'NULL'; }
  function btn(label, act, data, primary) {
    var a = ''; for (var k in (data || {})) a += ' data-' + k + '="' + esc(data[k]) + '"';
    return '<button class="btn sm' + (primary ? ' primary' : '') + '" data-act="' + act + '"' + a + '>' + esc(label) + '</button>';
  }
  function bstFind(key) {
    var cur = S.bst.root, depth = 0;
    while (cur) { if (key === cur.key) return { node: cur, depth: depth }; cur = key < cur.key ? cur.left : cur.right; depth++; }
    return null;
  }
  function bstH(n) { if (!n) return 0; var l = bstH(n.left), r = bstH(n.right); return 1 + (l > r ? l : r); }

  /** Builds the explanation for the selected part of a structure from live data. */
  function inspectData(q) {
    var i, n;
    if (q.kind === 'array') {
      var e = examById(+q.id); if (!e) return null;
      var idx = S.table.indexOf(e.examId, D.newCounts()), fl = S.clash.flagged[e.examId];
      return { kicker: 'Array \u00b7 ExamTable', title: e.courseCode + ' (' + e.examId + ')',
        rows: [['Index', idx + ' of ' + S.table.size], ['Hall', e.hall], ['Slot', fmtDay(e)], ['Enrolled', e.enrolledCount], ['Status', fl ? (fl.student ? 'Student clash' : '') + (fl.room ? ' Room clash' : '') : 'No clash'],
          ['Lookup cost', (idx + 1) + ' comparisons by linear scan'], ['Delete cost', (S.table.size - 1 - idx) + ' records shift left']],
        what: 'One slot in the array. Records are stored side by side, so reading a[' + idx + '] by index is a single step. Finding an exam by ID has to scan from slot 0. Deleting this record closes the gap by shifting every later record one slot left.',
        cx: 'index O(1) \u00b7 find O(n) \u00b7 delete O(n)', actions: [btn('Edit in form', 'pick', { id: e.examId, scroll: 1 }, true)] };
    }
    if (q.kind === 'sll') {
      n = sllAt(+q.id); if (!n) return null; var d = n.data;
      return { kicker: 'Singly linked list \u00b7 node ' + (+q.id + 1) + ' of ' + S.log.length, title: d.examId + ' ' + d.courseCode,
        rows: [['Change', d.from + ' -> ' + d.to], ['Reason', d.reason], ['next', n.next ? sllLabel(n.next) : 'NULL'], ['Is head', n === S.log.head ? 'yes, oldest notice' : 'no'], ['Is tail', n === S.log.tail ? 'yes, newest notice' : 'no'], ['Steps from head', (+q.id) + ' pointer steps']],
        what: 'A node holds the data plus one pointer, next, to the following node. There is no index: reaching this node means following next ' + q.id + ' time(s) from head. When this change was logged, the old tail\'s next was set to this node and tail moved here, which is why appending never needs a walk.',
        cx: 'append O(1) \u00b7 reach node O(n)', actions: [] };
    }
    if (q.kind === 'sll-head') return { kicker: 'Singly linked list \u00b7 pointer', title: 'head', rows: [['head ->', sllLabel(S.log.head)], ['Length', S.log.length]],
      what: 'head points at the oldest notice. "Remove oldest" copies head.next into head, which is one pointer move. If that empties the list, tail is cleared too so neither pointer dangles. Rendering starts here and follows next until NULL.',
      cx: 'remove oldest O(1) \u00b7 render O(n)', actions: [btn('Remove oldest', 'rc-remove', {}, true)] };
    if (q.kind === 'sll-tail') return { kicker: 'Singly linked list \u00b7 pointer', title: 'tail', rows: [['tail ->', S.log.tail ? sllLabel(S.log.tail) : 'NULL'], ['Length', S.log.length]],
      what: 'tail points at the newest notice. To append, the code sets tail.next to the new node, then moves tail to it. Without this pointer, every append would walk the whole list to find the end.',
      cx: 'append O(1) with tail \u00b7 O(n) without', actions: [] };
    if (q.kind === 'sll-null') return { kicker: 'Singly linked list \u00b7 terminator', title: 'NULL', rows: [['Meaning', 'end of list']], what: 'The last node\'s next is NULL. Traversal stops when it reaches this value; a singly linked list cannot walk backwards from here.', cx: 'O(1)', actions: [] };
    var halls = S.rounds.toArray();
    if (q.kind === 'cll' || q.kind === 'cll-arc' || q.kind === 'cll-wrap') {
      var h = halls.length, k = q.kind === 'cll-wrap' ? h - 1 : +q.id;
      if (!h || k >= h) return null;
      var nx = halls[(k + 1) % h], cur = S.rounds.current ? S.rounds.current.hall : '';
      if (q.kind === 'cll') return { kicker: 'Circular linked list \u00b7 node ' + (k + 1) + ' of ' + h, title: halls[k],
        rows: [['next', nx], ['Is head', k === 0 ? 'yes' : 'no'], ['Is tail', k === h - 1 ? 'yes, its next wraps to head' : 'no'], ['Current round', halls[k] === cur ? 'invigilators are here' : 'no']],
        what: 'One hall in the invigilator ring. Every node has a next pointer and none is NULL, so the walk never ends: after ' + halls[h - 1] + ' it returns to ' + halls[0] + '. "Next room" moves the current pointer to this node\'s next in one step.',
        cx: 'next room O(1)', actions: [btn('Next room', 'rr-next', {}, true)] };
      return { kicker: 'Circular linked list \u00b7 pointer', title: halls[k] + '.next = ' + nx, rows: [['From', halls[k]], ['To', nx], ['Wraps around', k === h - 1 ? 'yes: tail points back to head' : 'no']],
        what: k === h - 1 ? 'This is what makes the list circular. The tail\'s next points back to the head instead of NULL, so rounds continue forever and the lap counter goes up each time it is crossed.' : 'A next pointer from one hall to the following hall in the round.', cx: 'follow pointer O(1)', actions: [btn('Next room', 'rr-next', {}, true)] };
    }
    if (q.kind === 'dll' || q.kind === 'dll-null') {
      if (!S.student) return null; var L = S.student.list;
      if (q.kind === 'dll-null') return { kicker: 'Doubly linked list \u00b7 terminator', title: q.id === 'head' ? 'head.prev = NULL' : 'tail.next = NULL', rows: [['Meaning', q.id === 'head' ? 'nothing before the first exam' : 'nothing after the last exam']], what: 'Prev and Next stop here. The buttons disable at each end instead of wrapping around.', cx: 'O(1)', actions: [] };
      var nodes = L.nodes(), nd0 = nodes[+q.id]; if (!nd0) return null;
      var gp = L.gapBefore(nd0), ex = nd0.exam;
      return { kicker: 'Doubly linked list \u00b7 node ' + (+q.id + 1) + ' of ' + nodes.length, title: ex.courseCode + ' (' + ex.examId + ')',
        rows: [['Student', D.fmtStudent(L.studentId)], ['Room', ex.hall], ['Slot', fmtDay(ex)], ['Gap since previous', fmtGap(gp) + (gp === 0 ? ' : CLASH' : '')], ['prev', nd0.prev ? nd0.prev.exam.courseCode : 'NULL'], ['next', nd0.next ? nd0.next.exam.courseCode : 'NULL'], ['Is current', nd0 === L.current ? 'yes' : 'no']],
        what: 'Each node links both ways. Next and Prev each follow one pointer, so stepping costs the same in either direction. The gap is this exam\'s start minus the previous exam\'s start; zero means the two exams share a slot and the student cannot sit both.',
        cx: 'prev / next O(1) \u00b7 reach by index O(n)', actions: [btn('Make current', 'stu-goto', { id: q.id }, true)] };
    }
    if (q.kind === 'bst') {
      var f = bstFind(+q.id); if (!f) return null; var bn = f.node;
      var io = S.bst.inorder().keys, rank = 0; for (i = 0; i < io.length; i++) if (io[i] === bn.key) rank = i + 1;
      return { kicker: 'Binary search tree \u00b7 depth ' + f.depth, title: bn.key + (bn.exam ? ' ' + bn.exam.courseCode : ''),
        rows: [['Role', f.depth === 0 ? 'root' : (!bn.left && !bn.right ? 'leaf' : 'internal node')], ['left', bn.left ? bn.left.key : 'NULL'], ['right', bn.right ? bn.right.key : 'NULL'], ['Subtree height', bstH(bn) + ' level(s)'], ['Comparisons to find', f.depth + 1], ['In-order position', rank + ' of ' + io.length]],
        what: 'Every key in the left subtree is smaller than ' + bn.key + ' and every key in the right is larger. A search compares against this node, then goes left or right and never looks at the other side. The tree is not rebalanced, so its shape depends on the insertion order.',
        cx: 'search O(h) \u00b7 h = ' + S.bst.height().height + ' here', actions: [btn('Search this key', 'bst-search', { key: bn.key }, true)] };
    }
    if (q.kind === 'gnode') {
      var vi = S.graph.indexOfExam(+q.id); if (vi < 0) return null; var v = S.graph.nodes[vi], nb = [];
      for (i = 0; i < S.graph.adj[vi].length; i++) { var a = S.graph.adj[vi][i]; nb.push(S.graph.nodes[a.to].courseCode + ' (' + a.w + (a.clash ? ', clash' : '') + ')'); }
      var lvl = ui.g && ui.g.algo === 'bfs' && ui.g.res.level[vi] >= 0 ? ui.g.res.level[vi] : null;
      return { kicker: 'Conflict graph \u00b7 vertex', title: v.courseCode + ' (' + v.examId + ')',
        rows: [['Slot', fmtDay(v) + ', ' + v.hall], ['Degree', S.graph.adj[vi].length + ' neighbour(s)'], ['Neighbours', nb.length ? nb.join(', ') : 'none: this exam can sit in any slot'], ['BFS level', lvl === null ? 'run BFS to see' : lvl]],
        what: 'A vertex is one exam. Its adjacency list has one entry for every other exam that shares students with it, with the shared count as the weight. BFS and DFS walk these lists, so every edge is looked at a constant number of times.',
        cx: 'traversal O(V + E)', actions: [btn('Run BFS from here', 'g-pick', { id: v.examId }, true)] };
    }
    if (q.kind === 'edge') {
      var pr = q.id.split('-'), eu = S.graph.nodes[+pr[0]], ev = S.graph.nodes[+pr[1]]; if (!eu || !ev) return null;
      var sh = D.intersect(S.enrollment[eu.examId] || [], S.enrollment[ev.examId] || [], D.newCounts()), nm = [];
      for (i = 0; i < sh.length && i < 8; i++) nm.push(D.fmtStudent(sh[i]));
      var cl = eu.date === ev.date && eu.slot === ev.slot;
      return { kicker: 'Conflict graph \u00b7 edge', title: eu.courseCode + ' \u2013 ' + ev.courseCode,
        rows: [['Shared students', sh.length], ['Slots', cl ? 'same slot: ' + fmtDay(eu) : fmtDay(eu) + ' and ' + fmtDay(ev)], ['Examples', nm.join(', ') + (sh.length > nm.length ? ', ...' : '')]],
        what: cl ? 'These ' + sh.length + ' students are booked into two halls at the same time. This is a student clash, drawn in red. Moving either exam to a different slot removes it.' : 'The two exams share students but sit in different slots, so there is no clash. If either exam moved into the other\'s slot, this edge would turn red.',
        cx: 'weight = |students(A) \u2229 students(B)|', actions: [] };
    }
    return null;
  }

  function inspectHtml() {
    if (!ui.inspect) return '';
    var d = inspectData(ui.inspect); if (!d) { ui.inspect = null; return ''; }
    var rows = '';
    for (var i = 0; i < d.rows.length; i++) rows += '<dt>' + esc(d.rows[i][0]) + '</dt><dd>' + esc(d.rows[i][1]) + '</dd>';
    return '<div class="ins-h"><div><span class="k">' + esc(d.kicker) + '</span><h3>' + esc(d.title) + '</h3></div><button class="btn sm" data-act="inspect-close">Close</button></div>' +
      '<dl class="facts">' + rows + '</dl><h4>What it is doing</h4><p>' + esc(d.what) + '</p><p class="cx mono">' + esc(d.cx) + '</p>' + (d.actions.length ? '<div class="ins-a">' + d.actions.join('') + '</div>' : '');
  }

  var navBuilt = false;
  var ICONS = {
    exams: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    rooms: '<path d="M4 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M2 21h20M12 12h.01"/>',
    student: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    bst: '<circle cx="12" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M12 7v3m0 0-6 7m6-7 6 7"/>',
    graph: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    complexity: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'
  };
  function buildNav() {
    var h = '';
    for (var i = 0; i < VIEWS.length; i++) h += '<button data-act="nav" data-view="' + VIEWS[i][0] + '"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + ICONS[VIEWS[i][0]] + '</svg><span>' + VIEWS[i][1] + '</span><kbd>' + (i + 1) + '</kbd></button>';
    $('nav').innerHTML = h; navBuilt = true;
  }
  function sidePanels(bad) {
    var n = S.exams.length, flagged = 0, i;
    for (i = 0; i < n; i++) if (S.clash.flagged[S.exams[i].examId]) flagged++;
    var pct = n ? Math.round(100 * (n - flagged) / n) : 100, list = '';
    for (i = 0; i < S.clash.studentClashes.length; i++) { var c = S.clash.studentClashes[i]; list += '<button class="ev bad" data-act="nav" data-view="graph"><b>' + esc(c.a.courseCode) + ' + ' + esc(c.b.courseCode) + '</b><span>' + c.shared + ' shared \u00b7 ' + D.formatDate(c.a.date) + ' ' + c.a.slot + '</span></button>'; }
    for (i = 0; i < S.clash.roomClashes.length; i++) { var r = S.clash.roomClashes[i]; list += '<button class="ev bad" data-act="nav" data-view="exams"><b>' + esc(r.a.courseCode) + ' + ' + esc(r.b.courseCode) + '</b><span>' + esc(r.a.hall) + ' double-booked</span></button>'; }
    if (!list) list = '<p class="none">No clashes in this timetable.</p>';
    return '<div class="panel"><h3>Clash-free exams</h3><div class="pct">' + pct + '<small>%</small><span>' + (n - flagged) + '/' + n + ' exams</span></div><div class="meter"><i style="width:' + pct + '%"></i></div></div>' +
      '<div class="panel"><h3>Clashes</h3>' + list + '</div>';
  }
  function render() {
    if (!navBuilt) buildNav();
    var btns = $('nav').querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].dataset.view === ui.view) btns[i].setAttribute('aria-current', 'page'); else btns[i].removeAttribute('aria-current');
    }
    var bad = S.clash.studentClashes.length + S.clash.roomClashes.length > 0;
    var sn = S.clash.studentClashes.length, rn = S.clash.roomClashes.length;
    var detail = sn + (sn === 1 ? ' student clash' : ' student clashes') + ' · ' + rn + (rn === 1 ? ' room clash' : ' room clashes');
    var al = $('alert'); al.className = 'alert ' + (bad ? 'bad' : 'ok');
    $('sidepanels').innerHTML = sidePanels(bad);
    var first = S.exams.length ? D.insertionSort(S.exams, 'start').sorted : [];
    $('range').textContent = first.length ? D.formatDate(first[0].date) + ' \u2013 ' + D.formatDate(first[first.length - 1].date) + ' \u00b7 ' + S.exams.length + ' exams' : 'No exams';
    al.innerHTML = '<span class="dot"></span>' + (bad ? 'Clash detected' : 'No clashes') + '<small>' + detail + '</small>';
    var map = { exams: viewExams, rooms: viewRooms, student: viewStudent, search: viewSearch, bst: viewBst, graph: viewGraph, complexity: viewComplexity };
    for (var xv in ext.views) map[xv] = ext.views[xv];
    var y = window.scrollY;
    var ih = inspectHtml(), ie = $('inspector'); ie.innerHTML = ih; ie.className = 'inspector' + (ih ? ' open' : '');
    var vw = $('view'), changed = vw.dataset.shown !== ui.view; vw.dataset.shown = ui.view;
    vw.innerHTML = map[ui.view]();
    if (ui.scrollForm) { ui.scrollForm = false; var fi = $('f-id'); if (fi) { fi.scrollIntoView({ block: 'center', behavior: 'smooth' }); fi.focus({ preventScroll: true }); } }
    vw.classList.remove('enter'); if (changed) { void vw.offsetWidth; vw.classList.add('enter'); }
    window.scrollTo(0, y);
    if (ext.after) ext.after();
  }

  // ---------------------------------------------------------------- actions
  function readForm() {
    return { examId: val('f-id'), courseCode: val('f-course'), hall: val('f-hall'), date: val('f-date'), slot: val('f-slot'), enrolledCount: val('f-count'), students: val('f-students') };
  }
  function fail(text) { return { ok: false, text: text }; }

  function saveExam(mode) {
    var f = readForm(); ui.form = f;
    var idNum = Number(f.examId), op = mode === 'add' ? 'array.add' : 'array.update';
    var stu = f.students.trim() !== '' ? parseStudents(f.students) : null;
    if (stu && stu.error) { ui.formMsg = fail(stu.error); return; }
    var count = f.enrolledCount;
    if (stu) count = stu.list.length;
    else if (mode === 'update' && S.enrollment[idNum]) count = S.enrollment[idNum].length;
    var rec = { examId: idNum, courseCode: f.courseCode, hall: f.hall, date: f.date, slot: f.slot, enrolledCount: count === '' ? 0 : count };
    var r = mode === 'add' ? S.table.add(rec) : S.table.update(idNum, rec);
    log(op, r.counts);
    if (!r.ok) { ui.formMsg = fail(r.error); return; }
    if (stu) S.enrollment[idNum] = stu.list; else if (mode === 'add') S.enrollment[idNum] = [];
    ui.form = { examId: String(idNum), courseCode: S.table.get(r.index).courseCode, hall: S.table.get(r.index).hall, date: S.table.get(r.index).date, slot: S.table.get(r.index).slot, enrolledCount: String(S.table.get(r.index).enrolledCount), students: '' };
    ui.formNote = '';
    recompute();
    var bad = S.clash.studentClashes.length + S.clash.roomClashes.length;
    ui.formMsg = { ok: true, text: (mode === 'add' ? 'Added' : 'Updated') + ' ' + idNum + '. ' + (bad ? 'Clashes remain.' : 'No clashes.') + ' (' + countsText(r.counts) + ')' };
  }

  var actions = {
    nav: function (el) {
      ui.view = el.dataset.view; ui.inspect = null; window.scrollTo(0, 0);
      if (ui.view === 'rooms') log('sll.render', S.log.toArray().counts);
      if (ui.view === 'bst') { log('bst.inorder', S.bst.inorder().counts); log('bst.height', S.bst.height().counts); }
    },
    reset: function () { var v = ui.view; init(); ui.view = v; },
    pick: function (el) {
      var e = examById(+el.dataset.id), n = S.enrollment[e.examId] ? S.enrollment[e.examId].length : 0;
      ui.form = { examId: String(e.examId), courseCode: e.courseCode, hall: e.hall, date: e.date, slot: e.slot, enrolledCount: String(e.enrolledCount), students: '' };
      ui.formNote = n ? n + ' student IDs on file for ' + e.courseCode + '. Paste a new list to replace them.' : 'No student IDs on file for this exam.';
      ui.formMsg = null; ui.inspect = { kind: 'array', id: String(e.examId) };
      if (el.dataset.scroll) { ui.view = 'exams'; ui.inspect = null; ui.scrollForm = true; }
    },
    add: function () { saveExam('add'); },
    update: function () { saveExam('update'); },
    clear: function () { ui.form = { examId: '', courseCode: '', hall: '', date: '', slot: '', enrolledCount: '', students: '' }; ui.formMsg = null; ui.formNote = ''; },
    'delete': function () {
      var id = Number(val('f-id')); ui.form = readForm();
      var r = S.table.remove(id); log('array.delete', r.counts);
      if (!r.ok) { ui.formMsg = fail(r.error); return; }
      delete S.enrollment[id];
      ui.form = { examId: '', courseCode: '', hall: '', date: '', slot: '', enrolledCount: '', students: '' };
      recompute(); ui.formMsg = { ok: true, text: 'Deleted ' + id + '. ' + r.counts.shifts + ' later records shifted left (' + countsText(r.counts) + ').' };
    },
    'rc-append': function () {
      ui.rc = { examId: val('rc-exam'), to: val('rc-to').trim(), reason: val('rc-why').trim(), apply: $('rc-apply').checked };
      var e = examById(+ui.rc.examId);
      if (!e) { ui.rcMsg = fail('Pick an exam.'); return; }
      if (!ui.rc.to) { ui.rcMsg = fail('Enter the new hall.'); return; }
      if (ui.rc.to === e.hall) { ui.rcMsg = fail(e.courseCode + ' is already in ' + e.hall + '.'); return; }
      var entry = { examId: e.examId, courseCode: e.courseCode, from: e.hall, to: ui.rc.to, reason: ui.rc.reason || 'no reason given' };
      var r = S.log.append(entry); log('sll.append', r.counts);
      var extra = '';
      if (ui.rc.apply) {
        var u = S.table.update(e.examId, { courseCode: e.courseCode, hall: ui.rc.to, date: e.date, slot: e.slot, enrolledCount: e.enrolledCount }); log('array.update', u.counts);
        var known = S.rounds.toArray(), have = false;
        for (var i = 0; i < known.length; i++) if (known[i] === ui.rc.to) have = true;
        if (!have) S.rounds.add(ui.rc.to);
        recompute();
        extra = S.clash.roomClashes.length ? ' Room clash created: see Exams.' : ' Timetable updated.';
      }
      ui.rc.to = ''; ui.rc.reason = '';
      ui.rcMsg = { ok: !(extra.indexOf('clash') >= 0), text: 'Appended at tail in ' + r.counts.pointerSteps + ' pointer steps.' + extra };
    },
    'rc-remove': function () {
      var r = S.log.removeHead(); log('sll.removeHead', r.counts);
      ui.rcMsg = r.removed ? { ok: true, text: 'Removed ' + r.removed.examId + ' ' + r.removed.courseCode + ' from head.' } : fail('The log is empty.');
    },
    'rr-next': function () { var r = S.rounds.next(); log('cll.next', r.counts); ui.rrMsg = r.hall ? { ok: true, text: 'Now at ' + r.hall + (r.wrapped ? ' (wrapped from tail to head)' : '') + '.' } : fail('No halls.'); },
    'rr-add': function () {
      var h = val('rr-hall').trim(); ui.rrHall = h;
      if (!h) { ui.rrMsg = fail('Enter a hall name.'); return; }
      var known = S.rounds.toArray();
      for (var i = 0; i < known.length; i++) if (known[i] === h) { ui.rrMsg = fail(h + ' is already in the ring.'); return; }
      S.rounds.add(h); ui.rrHall = ''; ui.rrMsg = { ok: true, text: h + ' added after the tail.' };
    },
    'stu-load': function (el) { var id = el.dataset.id || val('stu-id'); ui.stuId = id; loadStudent(id, false); },
    'stu-next': function () { var r = S.student.list.stepNext(); log('dll.step', r.counts); },
    'stu-prev': function () { var r = S.student.list.stepPrev(); log('dll.step', r.counts); },
    'lin-run': function () {
      ui.lin.field = val('lin-f'); ui.lin.value = val('lin-v');
      var r = D.linearSearch(S.exams, ui.lin.field, ui.lin.value); log('search.linear', r.counts); ui.lin.res = r;
    },
    'bin-run': function () {
      ui.bin.id = val('bin-v'); var id = Number(ui.bin.id);
      var prep = D.insertionSort(S.exams, 'examId'); var r = D.binarySearch(prep.sorted, id);
      log('sort.insertion', prep.counts); log('search.binary', r.counts);
      ui.bin.res = { sorted: prep.sorted, prep: prep.counts, r: r };
    },
    'sort-run': function () {
      ui.sort.field = val('sort-f');
      var b = D.bubbleSort(S.exams, ui.sort.field), n = D.insertionSort(S.exams, ui.sort.field);
      log('sort.bubble', b.counts); log('sort.insertion', n.counts);
      var label = ''; for (var i = 0; i < SORTS.length; i++) if (SORTS[i][0] === ui.sort.field) label = SORTS[i][1];
      ui.sort.res = { bubble: b, insertion: n, label: label };
    },
    'bst-search': function (el) {
      ui.bstKey = (el && el.dataset && el.dataset.key) ? el.dataset.key : val('bst-k'); var k = Number(ui.bstKey), r = S.bst.search(k); log('bst.search', r.counts);
      ui.bst = { key: k, res: r, step: r.path.length ? 1 : 0 }; actions['bst-play']();
    },
    'bst-step': function () { if (ui.bst && ui.bst.step < ui.bst.res.path.length) ui.bst.step++; },
    'bst-full': function () { if (ui.bst) ui.bst.step = ui.bst.res.path.length; },
    'bst-clear': function () { ui.bst = null; },
    'g-bfs': function () {
      if (!arguments[1]) ui.gStart = val('g-start');
      ui.gMode = val('g-mode') || ui.gMode;
      var s = S.graph.indexOfExam(+ui.gStart), r = S.graph.bfs(s); log('graph.bfs', r.counts);
      ui.g = { algo: 'bfs', start: s, res: r, step: 1 }; actions['g-play']();
    },
    'g-dfs': function () {
      ui.gStart = val('g-start'); ui.gMode = val('g-mode');
      var r = S.graph.dfs(ui.gMode); log('graph.dfs', r.counts);
      ui.g = { algo: 'dfs', mode: ui.gMode, res: r, step: 1 }; actions['g-play']();
    },
    'g-step': function () { if (ui.g && ui.g.step < ui.g.res.steps.length) ui.g.step++; },
    'g-full': function () { if (ui.g) ui.g.step = ui.g.res.steps.length; },
    inspect: function (el) { ui.inspect = { kind: el.dataset.kind, id: el.dataset.id }; },
    'inspect-close': function () { ui.inspect = null; },
    'stu-goto': function (el) {
      var l = S.student.list, c = l.head, k = 0, cn = D.newCounts();
      while (c && k < +el.dataset.id) { c = c.next; cn.pointerSteps++; k++; }
      if (c) l.current = c; log('dll.step', cn); ui.inspect = { kind: 'dll', id: el.dataset.id };
    },
    'g-clear': function () { ui.g = null; },
    'g-pick': function (el) { ui.gStart = el.dataset.id; actions['g-bfs'](el, true); },
    'g-play': function () { startPlay(function () { if (ui.g && ui.g.step < ui.g.res.steps.length) { ui.g.step++; return true; } return false; }); },
    'bst-play': function () { startPlay(function () { if (ui.bst && ui.bst.step < ui.bst.res.path.length) { ui.bst.step++; return true; } return false; }); },
    'ledger-reset': function () { ledger.reset(); }
  };

  var timer = null;
  function stopPlay() { if (timer) { clearInterval(timer); timer = null; } }
  function startPlay(advance) {
    stopPlay();
    timer = setInterval(function () { if (!advance()) { stopPlay(); } render(); }, 600);
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    var fn = actions[el.dataset.act];
    if (fn) { if (el.dataset.act.indexOf('play') < 0) stopPlay(); fn(el); render(); }
  });
  document.addEventListener('mouseover', function (ev) {
    var svg = document.querySelector('.gsvg'); if (!svg) return;
    var n = ev.target.closest ? ev.target.closest('.gnode') : null, els = svg.querySelectorAll('.edge,.elab');
    var gi = n ? String(S.graph.indexOfExam(+n.dataset.id)) : ''; svg.classList.toggle('hov', !!n);
    for (var i = 0; i < els.length; i++) els[i].classList.toggle('on', !!n && (els[i].dataset.u === gi || els[i].dataset.v === gi));
  });
  document.addEventListener('keydown', function (ev) {
    var tg = ev.target.tagName;
    if (tg !== 'INPUT' && tg !== 'TEXTAREA' && tg !== 'SELECT' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key >= '1' && ev.key <= String(VIEWS.length)) {
      stopPlay(); actions.nav({ dataset: { view: VIEWS[+ev.key - 1][0] } }); render(); return;
    }
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList && ev.target.classList.contains('nd')) { ev.preventDefault(); stopPlay(); actions.inspect(ev.target); render(); return; }
    if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
    var map = { 'lin-v': 'lin-run', 'bin-v': 'bin-run', 'bst-k': 'bst-search', 'stu-id': 'stu-load', 'rr-hall': 'rr-add' };
    var a = map[ev.target.id];
    if (a) { actions[a]({ dataset: {} }); render(); }
  });

  window.__app = { get S() { return S; }, get ui() { return ui; }, actions: actions, render: render, load: load, ext: ext, VIEWS: VIEWS, ICONS: ICONS, head: head, loadStudent: loadStudent, parseStudents: parseStudents, log: log };
  init();
  // Opened as a file: offline demo. Served by server/server.py: online.js signs in first.
  if (location.protocol === 'file:') render();
})();
