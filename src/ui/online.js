/*
 * Online mode: sign in, role permissions, live updates, messages and record checks.
 * Does nothing when index.html is opened as a file. The server enforces every
 * permission; hiding buttons here is only to keep the screen clear.
 */
(function () {
  'use strict';
  if (location.protocol === 'file:') return;

  var A = window.__app, D = window.DSA, esc = window.SVGX.esc, actions = A.actions;
  var data = null;      // last state from the server
  var drafts = {};      // typed text that must survive a live update
  var picked = null;    // { id, rev } of the exam loaded into the form
  var fetchSeq = 0, started = false;

  function $(id) { return document.getElementById(id); }
  function isStudent() { return data.me.role === 'student'; }
  function exam(id) { for (var i = 0; i < data.exams.length; i++) if (data.exams[i].examId === +id) return data.exams[i]; return null; }
  function teacher(id) { for (var i = 0; i < data.teachers.length; i++) if (data.teachers[i].id === id) return data.teachers[i]; return null; }
  function takes(examId) { return (data.enrollment[examId] || []).indexOf(data.me.studentNo) >= 0; }
  function myExams() { return data.exams.filter(function (e) { return takes(e.examId); }); }
  function when(e) { return D.formatDate(e.date) + ', ' + e.slot; }

  // ------------------------------------------------------------- server calls
  function call(path, body) {
    return fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (res) {
        return res.json().then(function (json) {
          if (!res.ok) { var err = new Error(json.error || 'Request failed.'); err.status = res.status; throw err; }
          return json;
        });
      }, function () { throw new Error('Cannot reach the server. Is it still running?'); });
  }

  /** Fetch the latest records. keepTyping preserves half-filled boxes during a live update. */
  function refresh(keepTyping) {
    var mine = ++fetchSeq;
    return call('state').then(function (state) {
      if (mine !== fetchSeq) return;
      if (data && state.me.id !== data.me.id) { location.reload(); return; }
      var typed = keepTyping && started ? capture() : null;
      data = state;
      A.load(state);
      if (!started) start();
      A.render();
      if (typed) restore(typed);
    }).catch(function (err) {
      if (err.status !== 401) { setLive(false); return; }
      if (started) location.reload(); else showLogin();
    });
  }

  function capture() {
    var values = {}, boxes = document.querySelectorAll('#view input[id], #view select[id], #view textarea[id]');
    for (var i = 0; i < boxes.length; i++) values[boxes[i].id] = boxes[i].type === 'checkbox' ? boxes[i].checked : boxes[i].value;
    var f = document.activeElement;
    return { values: values, focus: f && f.id, at: f && typeof f.selectionStart === 'number' ? [f.selectionStart, f.selectionEnd] : null };
  }
  function restore(typed) {
    for (var id in typed.values) {
      var box = $(id);
      if (!box) continue;
      if (box.type === 'checkbox') box.checked = typed.values[id]; else box.value = typed.values[id];
    }
    var f = typed.focus && $(typed.focus);
    if (f) { f.focus({ preventScroll: true }); if (typed.at && f.setSelectionRange) try { f.setSelectionRange(typed.at[0], typed.at[1]); } catch (e) { /* number inputs */ } }
  }

  /** Send a change, reload, then show the result where `show` puts it. */
  function send(path, body, show, onDone) {
    return call(path, body).then(function (res) {
      if (onDone) onDone();
      return refresh(false).then(function () { show({ ok: true, text: res.detail + '.' }); A.render(); });
    }).catch(function (err) {
      if (err.status === 401) { location.reload(); return; }
      show({ ok: false, text: err.message }); A.render();
    });
  }

  // ------------------------------------------------------------------ sign in
  function showLogin() {
    if ($('login')) return;
    document.querySelector('.shell').style.display = 'none';
    var box = document.createElement('form');
    box.id = 'login'; box.className = 'login';
    box.innerHTML = '<h1>Exam hall</h1><p class="muted">Sign in with your college account.</p>' +
      '<div class="field"><label for="lg-user">Username</label><input id="lg-user" autocomplete="username" required></div>' +
      '<div class="field"><label for="lg-pass">Password</label><input id="lg-pass" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn primary" type="submit">Sign in</button><div class="msg err" id="lg-msg" role="alert"></div>';
    box.addEventListener('submit', function (ev) {
      ev.preventDefault();
      call('login', { username: $('lg-user').value, password: $('lg-pass').value }).then(function () {
        box.remove(); document.querySelector('.shell').style.display = ''; refresh(false);
      }).catch(function (err) { $('lg-msg').textContent = err.message; });
    });
    document.body.appendChild(box);
    $('lg-user').focus();
  }

  function setLive(on) { var el = $('live'); if (el) { el.textContent = on ? 'Live' : 'Reconnecting'; el.className = 'live' + (on ? ' on' : ''); } }

  /** Runs once, after the first successful load. */
  function start() {
    started = true;
    A.ICONS.messages = '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z"/>';
    A.ICONS.review = '<path d="M20 6 9 17l-5-5"/>';
    A.VIEWS.push(['messages', 'Messages']);
    A.ext.views.messages = viewMessages;
    if (!isStudent()) { A.VIEWS.push(['review', 'Record check']); A.ext.views.review = viewReview; }
    A.ext.after = after;
    if (isStudent()) A.loadStudent(D.fmtStudent(data.me.studentNo), true);

    var who = document.querySelector('.who');
    who.querySelector('.av').textContent = data.me.role.slice(0, 2).toUpperCase();
    who.querySelector('b').textContent = data.me.name;
    who.querySelector(':scope > div span').textContent = data.me.role.charAt(0).toUpperCase() + data.me.role.slice(1);
    var right = document.querySelector('.topright');
    right.insertAdjacentHTML('afterbegin', '<span id="live" class="live">Connecting</span>');
    right.insertAdjacentHTML('beforeend', '<button class="btn sm" data-act="logout">Sign out</button>');
    var reset = right.querySelector('[data-act="reset"]');
    if (data.me.role !== 'admin') reset.remove();

    setLive(true);
    setTimeout(poll, POLL_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
  }

  /** Live updates: ask for the change number, and reload only when it moves. */
  var POLL_MS = 3000;
  function check() {
    return call('version').then(function (res) {
      setLive(true);
      if (res.version !== data.version) return refresh(true);
    }).catch(function (err) { if (err.status === 401) location.reload(); else setLive(false); });
  }
  function poll() { (document.hidden ? Promise.resolve() : check()).then(function () { setTimeout(poll, POLL_MS); }); }

  // ------------------------------------------------------- permission-aware UI
  function contact(t) {
    if (!t) return '<p class="muted">No teacher assigned. Contact the exam cell.</p>';
    return '<div class="contact"><b>' + esc(t.name) + '</b><span><a href="mailto:' + esc(t.email || '') + '">' + esc(t.email || '') + '</a></span><span>' + esc(t.office || '') + '</span><span>' + esc(t.phone || '') + '</span></div>';
  }

  function studentPanel() {
    var clash = A.S.clash, mine = [], i;
    function both(c) { return takes(c.a.examId) && takes(c.b.examId); }
    for (i = 0; i < clash.studentClashes.length; i++) if (both(clash.studentClashes[i])) mine.push([clash.studentClashes[i], 'are both on']);
    for (i = 0; i < clash.roomClashes.length; i++) { var r = clash.roomClashes[i]; if ((takes(r.a.examId) || takes(r.b.examId)) && !(both(r))) mine.push([r, 'share one hall on']); }
    var h = '<h2>Your clashes</h2>';
    if (!mine.length) h += '<p class="green">None of your exams clash.</p>';
    for (i = 0; i < mine.length; i++) {
      var c = mine[i][0];
      h += '<div class="myclash"><p class="red"><b>' + esc(c.a.courseCode) + ' and ' + esc(c.b.courseCode) + '</b> ' + mine[i][1] + ' ' + when(c.a) + '.</p>';
      [c.a, c.b].forEach(function (x) {
        var t = teacher(exam(x.examId).teacherId);
        h += '<p class="muted">' + esc(x.courseCode) + ' teacher</p>' + contact(t) + (t && takes(x.examId) ? '<button class="btn sm" data-act="ask" data-id="' + x.examId + '" data-other="' + (x === c.a ? c.b.examId : c.a.examId) + '">Message about ' + esc(x.courseCode) + '</button>' : '');
      });
      h += '</div>';
    }
    return h + '<p class="muted" style="margin-top:16px">Spotted another mistake?</p><button class="btn" data-act="nav" data-view="messages">Message a teacher</button>';
  }

  function after() {
    var view = A.ui.view, root = $('view'), i;

    var counts = { messages: data.messages.filter(function (m) { return isStudent() ? m.status === 'answered' : m.status === 'open'; }).length, review: data.exams.filter(function (e) { return e.status !== 'confirmed'; }).length };
    for (var key in counts) {
      var label = document.querySelector('.nav button[data-view="' + key + '"] span');
      if (label) label.textContent = (key === 'messages' ? 'Messages' : 'Record check') + (counts[key] ? ' (' + counts[key] + ')' : '');
    }

    if (view === 'exams') {
      var rows = root.querySelectorAll('table.tbl tbody tr');
      for (i = 0; i < rows.length; i++) {
        var e = exam(rows[i].dataset.id);
        if (e && e.status !== 'confirmed') rows[i].lastElementChild.insertAdjacentHTML('beforeend', '<div class="rec ' + e.status + '">' + (e.status === 'pending' ? 'Awaiting admin check' : 'Marked wrong: ' + esc(e.reviewNote)) + '</div>');
      }
      var side = root.querySelector('.cols > .side');
      if (side && isStudent()) {
        side.innerHTML = studentPanel();
        root.querySelector('.lede').textContent = 'The live timetable. Exams that clash are tinted. Your own clashes and the teachers to contact are listed beside it.';
      } else if (side && !$('f-teacher')) {
        var current = drafts['f-teacher'] === undefined ? '' : String(drafts['f-teacher']);
        var options = '<option value="">' + (data.me.role === 'teacher' ? 'Keep current / me' : 'Keep current') + '</option>';
        data.teachers.forEach(function (t) { options += '<option value="' + t.id + '"' + (String(t.id) === current ? ' selected' : '') + '>' + esc(t.name) + '</option>'; });
        $('f-students').parentNode.insertAdjacentHTML('afterend', '<div class="field"><label for="f-teacher">Responsible teacher</label><select id="f-teacher" style="width:100%">' + options + '</select></div>');
      }
    }
    if (!isStudent()) return;
    if (view === 'rooms') {
      var sides = root.querySelectorAll('.side');
      if (sides[0]) { sides[0].parentNode.style.gridTemplateColumns = 'minmax(0, 1fr)'; sides[0].remove(); }
      var add = $('rr-hall'); if (add) add.closest('.row').remove();
      root.querySelector('.lede').textContent = 'Room changes announced by your teachers, newest at the end, and the order invigilators walk the halls.';
    }
    if (view === 'student') {
      var pickRow = $('stu-id'); if (pickRow) pickRow.closest('.row').remove();
    }
    var editors = $('inspector').querySelectorAll('[data-act="pick"], [data-act="rc-remove"]');
    for (i = 0; i < editors.length; i++) editors[i].remove();
  }

  // ----------------------------------------------------------------- messages
  function viewMessages() {
    var h = A.head('Messages', 'students and teachers', isStudent() ? 'Tell the teacher in charge about a clash or a mistake. Replies appear here on their own.' : 'Questions from students. Fix the record on the Exams page, then reply.');
    if (isStudent()) {
      var mine = myExams();
      var chosen = exam(drafts['m-exam']) && takes(+drafts['m-exam']) ? exam(drafts['m-exam']) : mine[0];
      if (chosen) {
        var options = '';
        mine.forEach(function (e) { options += '<option value="' + e.examId + '"' + (e === chosen ? ' selected' : '') + '>' + esc(e.courseCode) + ' · ' + when(e) + '</option>'; });
        h += '<section class="block"><div class="cols"><div><h2>New message</h2><div class="field"><label for="m-exam">About which exam</label><select id="m-exam">' + options + '</select></div>' +
          '<div class="field"><label for="m-body">What is wrong</label><textarea id="m-body" class="prose" maxlength="500">' + esc(drafts['m-body'] || '') + '</textarea></div>' +
          '<button class="btn primary" data-act="msg-send">Send to teacher</button>' + note('send') + '</div>' +
          '<div class="side"><h2>Goes to</h2>' + contact(teacher(chosen.teacherId)) + '</div></div></section>';
      } else h += '<p class="muted">You are not enrolled in any exam.</p>';
    }
    h += '<section class="block"><h2>' + (isStudent() ? 'Your messages' : 'Inbox') + '</h2>';
    if (!data.messages.length) h += '<p class="muted">No messages yet.</p>';
    data.messages.forEach(function (m) {
      h += '<article class="thread"><p class="muted">' + esc(m.courseCode || 'Deleted exam') + ' · ' + esc(isStudent() ? 'to ' + m.teacherName : 'from ' + m.studentName + (data.me.role === 'admin' ? ' to ' + m.teacherName : '')) + ' · ' + esc(m.createdAt) + ' · ' + esc(m.status) + '</p>' +
        '<p>' + esc(m.body) + '</p>' + (m.reply ? '<p class="reply"><b>' + esc(m.teacherName) + ':</b> ' + esc(m.reply) + '</p>' : '');
      if (!isStudent() && m.status !== 'resolved') {
        h += '<div class="row"><input id="m-reply-' + m.id + '" maxlength="500" placeholder="Write a reply" value="' + esc(drafts['m-reply-' + m.id] || '') + '" style="flex:1"><button class="btn" data-act="msg-reply" data-id="' + m.id + '">Reply</button><button class="btn primary" data-act="msg-reply" data-id="' + m.id + '" data-resolve="1">Reply and close</button></div>';
      }
      h += '</article>';
    });
    return h + note('reply') + '</section>';
  }

  // ------------------------------------------------------------- record check
  function viewReview() {
    var admin = data.me.role === 'admin';
    var waiting = data.exams.filter(function (e) { return e.status !== 'confirmed'; });
    var h = A.head('Record check', 'database', admin ? 'Changes made by teachers wait here. Check each one, then confirm it or mark it wrong with a reason.' : 'Your changes show here until an admin confirms them. Records marked wrong need a correction on the Exams page.');
    h += '<section class="block"><h2>Waiting or wrong (' + waiting.length + ')</h2>';
    if (!waiting.length) h += '<p class="green">Every record is confirmed.</p>';
    waiting.forEach(function (e) {
      var t = teacher(e.teacherId);
      h += '<article class="thread"><p><b class="crs">' + esc(e.courseCode) + '</b> <span class="mono">' + e.examId + '</span> · ' + esc(e.hall) + ' · ' + when(e) + ' · ' + e.enrolledCount + ' students · teacher ' + esc(t ? t.name : 'none') + '</p>' +
        '<p class="muted">Changed by ' + esc(e.updatedBy) + ' at ' + esc(e.updatedAt) + '</p>' + (e.status === 'rejected' ? '<p class="red">Marked wrong: ' + esc(e.reviewNote) + '</p>' : '');
      if (admin) h += '<div class="row"><input id="rv-' + e.examId + '" maxlength="300" placeholder="Reason, if it is wrong" value="' + esc(drafts['rv-' + e.examId] || '') + '" style="flex:1"><button class="btn danger" data-act="review" data-id="' + e.examId + '" data-rev="' + e.rev + '" data-verdict="rejected">Mark wrong</button><button class="btn primary" data-act="review" data-id="' + e.examId + '" data-rev="' + e.rev + '" data-verdict="confirmed">Confirm</button></div>';
      h += '</article>';
    });
    h += note('review') + '</section>';
    if (admin) {
      var rows = '';
      data.audit.forEach(function (a) { rows += '<tr><td class="mono">' + esc(a.at) + '</td><td>' + esc(a.who) + '</td><td>' + esc(a.detail) + '</td></tr>'; });
      h += '<section class="block"><h2>Activity log</h2>' + (rows ? '<div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="muted">Nothing yet.</p>') + '</section>';
    }
    return h;
  }

  var notes = {};
  function note(key) { var n = notes[key]; return '<div class="msg ' + (n ? (n.ok ? 'good' : 'err') : '') + '" role="status">' + (n ? esc(n.text) : '') + '</div>'; }
  function into(key) { return function (m) { notes[key] = m; }; }

  document.addEventListener('input', function (ev) { if (/^(m-|rv-|f-teacher)/.test(ev.target.id)) drafts[ev.target.id] = ev.target.value; });
  document.addEventListener('change', function (ev) {
    if (/^(m-|f-teacher)/.test(ev.target.id)) drafts[ev.target.id] = ev.target.value;
    if (ev.target.id === 'm-exam') A.render();
  });

  // ------------------------------------------------------- actions that change data
  function readForm() {
    var v = function (id) { return $(id).value; };
    return { examId: v('f-id'), courseCode: v('f-course'), hall: v('f-hall'), date: v('f-date'), slot: v('f-slot'), enrolledCount: v('f-count'), students: v('f-students') };
  }
  function formMsg(m) { A.ui.formMsg = m; }
  function revFor(id) { if (picked && picked.id === id) return picked.rev; var e = exam(id); return e ? e.rev : 0; }

  /** Run the array operation on a scratch copy so its cost still appears in the ledger. */
  function measure(op, record) {
    var scratch = new D.ExamTable();
    A.S.exams.forEach(function (e) { scratch.add(e); });
    var r = op === 'add' ? scratch.add(record) : op === 'update' ? scratch.update(record.examId, record) : scratch.remove(record.examId);
    A.log('array.' + op, r.counts);
  }

  function save(mode) {
    var f = readForm(); A.ui.form = f;
    var id = Number(f.examId), students = null;
    if (f.students.trim() !== '') {
      var parsed = A.parseStudents(f.students);
      if (parsed.error) { formMsg({ ok: false, text: parsed.error }); return; }
      students = parsed.list;
    }
    var count = students ? students.length : mode === 'update' && data.enrollment[id] ? data.enrollment[id].length : Number(f.enrolledCount || 0);
    var body = { examId: id, courseCode: f.courseCode, hall: f.hall, date: f.date, slot: f.slot, enrolledCount: count, students: students, teacherId: drafts['f-teacher'] ? Number(drafts['f-teacher']) : null };
    if (mode === 'update') body.rev = revFor(id);
    measure(mode, body);
    formMsg(null);
    send('exams/' + mode, body, formMsg, function () { picked = null; A.ui.form.students = ''; });
  }

  var pick = actions.pick;
  actions.pick = function (el) {
    pick(el);
    var e = exam(el.dataset.id);
    picked = { id: e.examId, rev: e.rev };
    drafts['f-teacher'] = e.teacherId || '';
    var box = $('f-teacher'); if (box) box.remove();
  };
  var clear = actions.clear;
  actions.clear = function () { clear(); picked = null; delete drafts['f-teacher']; };
  actions.add = function () { save('add'); };
  actions.update = function () { save('update'); };
  actions['delete'] = function () {
    A.ui.form = readForm();
    var id = Number(A.ui.form.examId);
    measure('delete', { examId: id });
    send('exams/delete', { examId: id, rev: revFor(id) }, formMsg, function () { picked = null; clear(); });
  };
  actions['rc-append'] = function () {
    var rc = A.ui.rc = { examId: $('rc-exam').value, to: $('rc-to').value.trim(), reason: $('rc-why').value.trim(), apply: $('rc-apply').checked };
    send('rooms/append', { examId: Number(rc.examId), to: rc.to, reason: rc.reason, apply: rc.apply }, function (m) { A.ui.rcMsg = m; }, function () { rc.to = ''; rc.reason = ''; });
  };
  actions['rc-remove'] = function () { send('rooms/remove', {}, function (m) { A.ui.rcMsg = m; }); };

  var load = actions['stu-load'];
  actions['stu-load'] = function (el) { load(isStudent() ? { dataset: { id: D.fmtStudent(data.me.studentNo) } } : el); };

  actions.ask = function (el) {
    var e = exam(el.dataset.id), other = exam(el.dataset.other);
    drafts['m-exam'] = String(e.examId);
    drafts['m-body'] = 'I have a clash: ' + e.courseCode + ' and ' + other.courseCode + ' (' + when(e) + '). Could you check it?';
    notes.send = null;
    actions.nav({ dataset: { view: 'messages' } });
  };
  actions['msg-send'] = function () {
    send('messages/send', { examId: Number($('m-exam').value), body: $('m-body').value }, into('send'), function () { delete drafts['m-body']; });
  };
  actions['msg-reply'] = function (el) {
    var id = Number(el.dataset.id), box = 'm-reply-' + id;
    send('messages/reply', { id: id, reply: $(box).value, resolve: !!el.dataset.resolve }, into('reply'), function () { delete drafts[box]; });
  };
  actions.review = function (el) {
    var id = Number(el.dataset.id);
    send('review', { examId: id, rev: Number(el.dataset.rev), verdict: el.dataset.verdict, note: $('rv-' + id).value }, into('review'), function () { delete drafts['rv-' + id]; });
  };
  var armed = null;
  actions.reset = function (el) {
    if (!armed) {
      el.textContent = 'Click again: erases changes and messages';
      armed = setTimeout(function () { armed = null; el.textContent = 'Reset sample data'; }, 4000);
      return;
    }
    clearTimeout(armed); armed = null; el.textContent = 'Reset sample data'; picked = null;
    send('reset', {}, formMsg);
  };
  actions.logout = function () { call('logout', {}).then(function () { location.reload(); }, function () { location.reload(); }); };

  document.querySelector('.shell').style.display = 'none';
  refresh(false).then(function () { if (started) document.querySelector('.shell').style.display = ''; });
})();
