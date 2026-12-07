/* SVG diagram builders. Pure string output; every selectable part carries data-act="inspect" so the inspector can explain it. */
(function (root) {
  'use strict';
  var INK = '#2A1F18', INK2 = '#6B5B4E', INK3 = '#9A8B7D', RULE = '#E4D8C6', CARD = '#FFFFFF', RED = '#B91C1C', REDT = '#FDE2E0',
    AMBER = '#B45309', AMBERT = '#FDEBC8', EDGE = '#C9BBA5', TERRA = '#C8501F', BG = '#FBF7F0';
  var HALLS = ['#D9E7EA', '#FFE0CC', '#FFF0BF', '#DDEBD0'];

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function hallColor(h) { h = String(h); return HALLS[h.charCodeAt(h.length - 1) % 4]; }
  function clip(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function isSel(sel, kind, id) { return !!sel && sel.kind === kind && String(sel.id) === String(id); }

  function mk(id, c) { return '<marker id="' + id + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="' + c + '"/></marker>'; }
  var DEFS = '<defs>' + mk('aI', INK) + mk('aT', TERRA) + mk('aA', AMBER) + mk('aG', INK2) + '</defs>';
  function open(w, h, cls) { return '<svg xmlns="http://www.w3.org/2000/svg"' + (cls ? ' class="' + cls + '"' : '') + ' width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="group">' + DEFS; }

  /** Clickable group. */
  function nd(kind, id, sel, label, inner, extra) {
    return '<g class="nd' + (isSel(sel, kind, id) ? ' sel' : '') + (extra ? ' ' + extra : '') + '" data-act="inspect" data-kind="' + kind + '" data-id="' + esc(id) + '" tabindex="0" role="button" aria-label="' + esc(label) + '">' + inner + '</g>';
  }
  function tagLabel(x, y, w, text, fill) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="22" rx="11" fill="' + fill + '"/><text x="' + (x + w / 2) + '" y="' + (y + 15) + '" text-anchor="middle" font-size="11" font-weight="500" fill="#fff" style="fill:#fff">' + text + '</text>';
  }
  function chip(x, y, w, text, color) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="20" rx="6" fill="' + color + '"/><text x="' + (x + w / 2) + '" y="' + (y + 14) + '" text-anchor="middle" font-size="11">' + esc(text) + '</text>';
  }

  /** Singly linked list: head -> ... -> NULL. items: {l1, from, to, reason}. */
  function singly(items, sel) {
    var W = 224, H = 108, G = 72, X0 = 32, Y = 60, n = items.length;
    if (!n) {
      return open(380, 130) + nd('sll-head', '0', sel, 'head pointer', tagLabel(32, 20, 52, 'head', INK) + '<line x1="58" y1="42" x2="58" y2="70" stroke="' + INK + '" marker-end="url(#aI)"/>') +
        nd('sll-null', '0', sel, 'NULL', '<rect x="32" y="72" width="72" height="40" rx="8" fill="' + BG + '" stroke="' + INK3 + '" stroke-dasharray="4 3"/><text x="68" y="97" text-anchor="middle" font-size="13">NULL</text>') +
        '<text x="128" y="97" font-size="12" style="fill:' + INK2 + '">tail = NULL: the log is empty</text></svg>';
    }
    var w = X0 * 2 + n * (W + G) + 44, s = open(w, Y + H + 28), i;
    for (i = 0; i < n; i++) {
      var x = X0 + i * (W + G), it = items[i], c = hallColor(it.to);
      var inner = '<rect class="card" x="' + x + '" y="' + Y + '" width="' + W + '" height="' + H + '" rx="14" fill="' + CARD + '" stroke="' + RULE + '"/>' +
        '<path d="M' + x + ' ' + (Y + 32) + 'V' + (Y + 14) + 'a14 14 0 0 1 14 -14H' + (x + W - 14) + 'a14 14 0 0 1 14 14V' + (Y + 32) + 'Z" fill="' + c + '"/>' +
        '<text x="' + (x + 14) + '" y="' + (Y + 21) + '" font-size="13" font-weight="500">' + esc(it.l1) + '</text>' +
        chip(x + 14, Y + 46, 58, it.from, hallColor(it.from)) +
        '<line x1="' + (x + 76) + '" y1="' + (Y + 56) + '" x2="' + (x + 94) + '" y2="' + (Y + 56) + '" stroke="' + INK2 + '" marker-end="url(#aG)"/>' +
        chip(x + 98, Y + 46, 58, it.to, hallColor(it.to)) +
        '<text x="' + (x + 14) + '" y="' + (Y + 92) + '" font-size="11" style="fill:' + INK2 + '">' + esc(clip(it.reason, 22)) + '</text>' +
        '<line x1="' + (x + W - 46) + '" y1="' + (Y + 32) + '" x2="' + (x + W - 46) + '" y2="' + (Y + H) + '" stroke="' + RULE + '" stroke-dasharray="3 3"/>' +
        '<circle cx="' + (x + W - 23) + '" cy="' + (Y + 64) + '" r="4" fill="' + INK + '"/><text x="' + (x + W - 23) + '" y="' + (Y + 90) + '" text-anchor="middle" font-size="9.5" style="fill:' + INK2 + '">next</text>';
      s += nd('sll', i, sel, 'Node ' + (i + 1) + ': ' + it.l1, inner);
      var ax = x + W - 23, ay = Y + 64, bx = x + W + G - 4;
      s += '<line x1="' + ax + '" y1="' + ay + '" x2="' + bx + '" y2="' + ay + '" stroke="' + INK + '" stroke-width="1.5" marker-end="url(#aI)"/>';
      if (i === n - 1) s += nd('sll-null', i, sel, 'NULL terminator', '<rect x="' + (x + W + G) + '" y="' + (Y + 44) + '" width="72" height="40" rx="8" fill="' + BG + '" stroke="' + INK3 + '" stroke-dasharray="4 3"/><text x="' + (x + W + G + 36) + '" y="' + (Y + 69) + '" text-anchor="middle" font-size="13">NULL</text>');
    }
    s += nd('sll-head', '0', sel, 'head pointer', tagLabel(X0, 12, 52, 'head', INK) + '<line x1="' + (X0 + 26) + '" y1="34" x2="' + (X0 + 26) + '" y2="' + (Y - 2) + '" stroke="' + INK + '" stroke-width="1.5" marker-end="url(#aI)"/>');
    var tx = n === 1 ? X0 + W - 70 : X0 + (n - 1) * (W + G) + 14;
    s += nd('sll-tail', '0', sel, 'tail pointer', tagLabel(tx, 12, 52, 'tail', TERRA) + '<line x1="' + (tx + 26) + '" y1="34" x2="' + (tx + 26) + '" y2="' + (Y - 2) + '" stroke="' + TERRA + '" stroke-width="1.5" marker-end="url(#aT)"/>');
    return s + '</svg>';
  }

  /** Circular list: every hall points to the next; the tail points back to the head. */
  function circular(halls, curIdx, sel, laps) {
    var n = halls.length, S = 372, cx = S / 2, cy = S / 2 + 4, R = 118, r = 34, i;
    if (!n) return open(S, 120) + '<text x="24" y="60" font-size="12">empty ring</text></svg>';
    var s = open(S, S + 8), ang = [], pos = [];
    for (i = 0; i <= n; i++) ang[i] = -Math.PI / 2 + 2 * Math.PI * i / n;
    for (i = 0; i < n; i++) pos[i] = { x: cx + R * Math.cos(ang[i]), y: cy + R * Math.sin(ang[i]) };
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="' + RULE + '" stroke-dasharray="2 5"/>';
    if (n === 1) {
      s += nd('cll-wrap', '0', sel, 'tail points back to head', '<path d="M' + (pos[0].x - 14) + ' ' + (pos[0].y - r) + ' C ' + (pos[0].x - 60) + ' ' + (pos[0].y - r - 54) + ' ' + (pos[0].x + 60) + ' ' + (pos[0].y - r - 54) + ' ' + (pos[0].x + 14) + ' ' + (pos[0].y - r - 2) + '" fill="none" stroke="' + AMBER + '" stroke-width="1.5" stroke-dasharray="5 3" marker-end="url(#aA)"/>');
    } else {
      for (i = 0; i < n; i++) {
        var wrap = i === n - 1, d1 = (r + 6) / R, d2 = (r + 9) / R, a1 = ang[i] + d1, a2 = ang[i + 1] - d2;
        var p1 = { x: cx + R * Math.cos(a1), y: cy + R * Math.sin(a1) }, p2 = { x: cx + R * Math.cos(a2), y: cy + R * Math.sin(a2) };
        var d = 'M' + p1.x + ' ' + p1.y + ' A' + R + ' ' + R + ' 0 0 1 ' + p2.x + ' ' + p2.y;
        s += nd(wrap ? 'cll-wrap' : 'cll-arc', wrap ? '0' : i, sel, wrap ? 'tail points back to head' : 'next pointer',
          '<path d="' + d + '" fill="none" stroke="transparent" stroke-width="16"/><path class="arc" d="' + d + '" fill="none" stroke="' + (wrap ? AMBER : INK) + '" stroke-width="1.75"' + (wrap ? ' stroke-dasharray="5 3" marker-end="url(#aA)"' : ' marker-end="url(#aI)"') + '/>', 'arcg');
      }
    }
    for (i = 0; i < n; i++) {
      var cur = i === curIdx;
      s += nd('cll', i, sel, halls[i], (cur ? '<circle cx="' + pos[i].x + '" cy="' + pos[i].y + '" r="' + (r + 6) + '" fill="none" stroke="' + TERRA + '" stroke-width="1.5" stroke-dasharray="3 3"/>' : '') +
        '<circle class="card" cx="' + pos[i].x + '" cy="' + pos[i].y + '" r="' + r + '" fill="' + hallColor(halls[i]) + '" stroke="' + (cur ? INK : '#fff') + '" stroke-width="' + (cur ? 2.5 : 2) + '"/>' +
        '<text x="' + pos[i].x + '" y="' + (pos[i].y + 4) + '" text-anchor="middle" font-size="12.5" font-weight="500">' + esc(halls[i]) + '</text>');
      var lx = cx + (R + r + 22) * Math.cos(ang[i]), ly = cy + (R + r + 22) * Math.sin(ang[i]) + 4, tag = [];
      if (i === 0) tag.push('head'); if (i === n - 1) tag.push('tail'); if (cur) tag.push('now');
      if (tag.length) s += '<text x="' + Math.max(18, Math.min(S - 18, lx)) + '" y="' + ly + '" text-anchor="middle" font-size="10.5" font-weight="' + (cur ? 500 : 400) + '" style="fill:' + (cur ? TERRA : INK2) + '">' + tag.join(', ') + '</text>';
    }
    s += '<text class="disp" x="' + cx + '" y="' + (cy - 2) + '" text-anchor="middle" font-size="26" style="fill:' + INK + '">' + laps + '</text><text x="' + cx + '" y="' + (cy + 18) + '" text-anchor="middle" font-size="11" style="fill:' + INK2 + '">' + (laps === 1 ? 'lap' : 'laps') + ' completed</text>';
    return s + '</svg>';
  }

  /** Doubly linked list: next lane (dark) and prev lane (terracotta). items: {l1, hall, when, gap, clash}. */
  function doubly(items, curIdx, sel) {
    var W = 236, H = 104, G = 76, X0 = 72, Y = 52, n = items.length;
    if (!n) return open(320, 90) + '<text x="24" y="50" font-size="12">empty list: head = NULL, tail = NULL</text></svg>';
    var s = open(X0 * 2 + n * (W + G) - G + 24, Y + H + 52), i;
    for (i = 0; i < n; i++) {
      var x = X0 + i * (W + G), it = items[i], cur = i === curIdx, stroke = it.clash ? RED : cur ? INK : RULE, ny = Y + 58, py = Y + 82;
      var inner = '<rect class="card" x="' + x + '" y="' + Y + '" width="' + W + '" height="' + H + '" rx="14" fill="' + (it.clash ? '#FFF6F5' : CARD) + '" stroke="' + stroke + '" stroke-width="' + (cur || it.clash ? 2 : 1) + '"/>' +
        '<path d="M' + x + ' ' + (Y + 32) + 'V' + (Y + 14) + 'a14 14 0 0 1 14 -14H' + (x + W - 14) + 'a14 14 0 0 1 14 14V' + (Y + 32) + 'Z" fill="' + hallColor(it.hall) + '"/>' +
        '<text x="' + (x + 14) + '" y="' + (Y + 21) + '" font-size="13" font-weight="500">' + esc(it.l1) + '</text>' +
        chip(x + 48, Y + 42, 56, it.hall, hallColor(it.hall)) +
        '<text x="' + (x + 112) + '" y="' + (Y + 56) + '" font-size="11" style="fill:' + INK2 + '">' + esc(it.when) + '</text>' +
        '<text x="' + (x + 48) + '" y="' + (Y + 90) + '" font-size="11" style="fill:' + (it.clash ? RED : INK2) + '">' + esc(it.gap) + '</text>' +
        '<line x1="' + (x + 40) + '" y1="' + (Y + 32) + '" x2="' + (x + 40) + '" y2="' + (Y + H) + '" stroke="' + RULE + '" stroke-dasharray="3 3"/><line x1="' + (x + W - 40) + '" y1="' + (Y + 32) + '" x2="' + (x + W - 40) + '" y2="' + (Y + H) + '" stroke="' + RULE + '" stroke-dasharray="3 3"/>' +
        '<circle cx="' + (x + 20) + '" cy="' + py + '" r="4" fill="' + TERRA + '"/><text x="' + (x + 20) + '" y="' + (Y + 52) + '" text-anchor="middle" font-size="9.5" style="fill:' + INK2 + '">prev</text>' +
        '<circle cx="' + (x + W - 20) + '" cy="' + ny + '" r="4" fill="' + INK + '"/><text x="' + (x + W - 20) + '" y="' + (Y + 52) + '" text-anchor="middle" font-size="9.5" style="fill:' + INK2 + '">next</text>';
      s += nd('dll', i, sel, 'Exam ' + it.l1, inner);
      if (i < n - 1) {
        s += '<line x1="' + (x + W - 20) + '" y1="' + ny + '" x2="' + (x + W + G - 3) + '" y2="' + ny + '" stroke="' + INK + '" stroke-width="1.5" marker-end="url(#aI)"/>';
        s += '<line x1="' + (x + W + G + 20) + '" y1="' + py + '" x2="' + (x + W + 3) + '" y2="' + py + '" stroke="' + TERRA + '" stroke-width="1.5" marker-end="url(#aT)"/>';
      } else s += nd('dll-null', 'tail', sel, 'NULL after tail', '<line x1="' + (x + W - 20) + '" y1="' + ny + '" x2="' + (x + W + 24) + '" y2="' + ny + '" stroke="' + INK + '" stroke-width="1.5" marker-end="url(#aI)"/><text x="' + (x + W + 30) + '" y="' + (ny + 4) + '" font-size="12">NULL</text>');
      if (i === 0) s += nd('dll-null', 'head', sel, 'NULL before head', '<line x1="' + (x + 20) + '" y1="' + py + '" x2="' + (x - 24) + '" y2="' + py + '" stroke="' + TERRA + '" stroke-width="1.5" marker-end="url(#aT)"/><text x="' + (x - 58) + '" y="' + (py + 4) + '" font-size="12">NULL</text>');
      if (cur) s += '<text x="' + (x + W / 2) + '" y="' + (Y + H + 22) + '" text-anchor="middle" font-size="11" font-weight="500">current</text>';
      if (it.clash) s += '<text x="' + (x + W / 2) + '" y="' + (Y + H + (cur ? 38 : 22)) + '" text-anchor="middle" font-size="11" font-weight="500" style="fill:' + RED + '">CLASH: gap is zero</text>';
    }
    s += tagLabel(X0, 10, 52, 'head', INK) + tagLabel(X0 + (n - 1) * (W + G) + W - 52, 10, 52, 'tail', TERRA);
    return s + '</svg>';
  }

  /** Binary search tree. visited = keys on the shown part of the search path; found = key to fill. */
  function bst(tree, visited, found, sel) {
    if (!tree.root) return open(200, 60) + '<text x="16" y="34" font-size="12">empty tree</text></svg>';
    var XG = 56, YG = 72, M = 36, R = 23, nodes = [], counter = 0, maxD = 0, i;
    (function lay(n, d) {
      if (!n) return null;
      var l = lay(n.left, d + 1), me = { key: n.key, exam: n.exam, y: d, idx: counter++, left: l, right: null };
      if (d > maxD) maxD = d; nodes.push(me); me.right = lay(n.right, d + 1); return me;
    })(tree.root, 0);
    var w = Math.max(300, M * 2 + (nodes.length - 1) * XG), h = M * 2 + maxD * YG;
    function px(n) { return M + n.idx * XG; } function py(n) { return M + n.y * YG; }
    function inPath(k) { for (var t = 0; t < visited.length; t++) if (visited[t] === k) return true; return false; }
    var s = open(w, h);
    for (i = 0; i < nodes.length; i++) {
      var n = nodes[i], kids = [n.left, n.right];
      for (var c = 0; c < 2; c++) {
        if (!kids[c]) continue;
        var hot = inPath(n.key) && inPath(kids[c].key);
        s += '<line x1="' + px(n) + '" y1="' + py(n) + '" x2="' + px(kids[c]) + '" y2="' + py(kids[c]) + '" stroke="' + (hot ? AMBER : EDGE) + '" stroke-width="' + (hot ? 2.5 : 1.25) + '"/>';
      }
    }
    for (i = 0; i < nodes.length; i++) {
      var m = nodes[i], on = inPath(m.key), isFound = found === m.key;
      s += nd('bst', m.key, sel, 'Node ' + m.key,
        '<circle class="card" cx="' + px(m) + '" cy="' + py(m) + '" r="' + R + '" fill="' + (isFound ? AMBER : on ? AMBERT : (m.exam ? hallColor(m.exam.hall) : CARD)) + '" stroke="' + (on ? AMBER : '#fff') + '" stroke-width="' + (on ? 2.5 : 2) + '"/>' +
        '<text x="' + px(m) + '" y="' + (py(m) + 4) + '" text-anchor="middle" font-size="11.5" style="fill:' + (isFound ? '#fff' : INK) + '">' + m.key + '</text>');
    }
    return s + '</svg>';
  }

  var LEVEL_FILL = ['#2A1F18', '#C8501F', '#E58A5A', '#F2BE9A', '#F8DEC9'];
  var LEVEL_TEXT = ['#fff', '#fff', '#2A1F18', '#2A1F18', '#2A1F18'];
  var COMP_FILL = ['#B5651D', '#5E8A4A', '#3F7F86', '#8A6F5A', '#A9507A'];

  function graphPositions(n, cx, cy, R) {
    var out = [];
    for (var i = 0; i < n; i++) { var a = -Math.PI / 2 + 2 * Math.PI * i / n; out[i] = { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) }; }
    return out;
  }

  /** Conflict graph. opts.fill(i) -> {bg, fg, dashed, stroke}; opts.badge(i); opts.hotEdge(e); sel = inspector selection. */
  function graph(g, opts, sel) {
    var W = 560, H = 500, pos = graphPositions(g.nodes.length, W / 2, H / 2 + 4, 180), s = open(W, H, 'gsvg'), i;
    for (i = 0; i < g.edges.length; i++) {
      var e = g.edges[i], a = pos[e.u], b = pos[e.v], hot = opts.hotEdge ? opts.hotEdge(e) : false, sw = 1 + e.w / 18;
      s += '<line class="edge' + (isSel(sel, 'edge', e.u + '-' + e.v) ? ' esel' : '') + '" data-u="' + e.u + '" data-v="' + e.v + '" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" stroke="' + (e.clash ? RED : hot ? INK : EDGE) + '" stroke-width="' + (e.clash ? Math.max(sw, 2.5) : sw) + '"' + (opts.dim && !hot && !e.clash ? ' opacity=".45"' : '') + '/>';
      s += '<line class="ehit" data-act="inspect" data-kind="edge" data-id="' + e.u + '-' + e.v + '" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" stroke="transparent" stroke-width="14"/>';
    }
    for (i = 0; i < g.edges.length; i++) {
      var f = g.edges[i], p = pos[f.u], q = pos[f.v], mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
      s += '<g class="elab" data-u="' + f.u + '" data-v="' + f.v + '" pointer-events="none"><rect x="' + (mx - 12) + '" y="' + (my - 9) + '" width="24" height="18" rx="9" fill="' + (f.clash ? REDT : BG) + '"/><text x="' + mx + '" y="' + (my + 4) + '" text-anchor="middle" font-size="10.5" font-weight="' + (f.clash ? 600 : 400) + '" style="fill:' + (f.clash ? RED : INK2) + '">' + f.w + '</text></g>';
    }
    for (i = 0; i < g.nodes.length; i++) {
      var st = opts.fill(i), n = g.nodes[i], bd = opts.badge ? opts.badge(i) : '';
      s += nd('gnode', n.examId, sel, 'Exam ' + n.courseCode,
        '<circle class="card" cx="' + pos[i].x + '" cy="' + pos[i].y + '" r="28" fill="' + st.bg + '" stroke="' + (st.stroke || '#fff') + '" stroke-width="' + (st.stroke ? 1.5 : 2.5) + '"' + (st.dashed ? ' stroke-dasharray="3 3"' : '') + '/>' +
        '<text x="' + pos[i].x + '" y="' + (pos[i].y + 4) + '" text-anchor="middle" font-size="11" font-weight="500" style="fill:' + st.fg + '">' + esc(n.courseCode) + '</text>' +
        '<text x="' + pos[i].x + '" y="' + (pos[i].y + 46) + '" text-anchor="middle" font-size="10" style="fill:' + INK2 + '">' + n.examId + '</text>' +
        (bd ? '<text x="' + pos[i].x + '" y="' + (pos[i].y - 36) + '" text-anchor="middle" font-size="10.5" font-weight="600">' + esc(bd) + '</text>' : ''), 'gnode');
    }
    return s + '</svg>';
  }

  root.SVGX = { esc: esc, hallColor: hallColor, singly: singly, circular: circular, doubly: doubly, bst: bst, graph: graph, LEVEL_FILL: LEVEL_FILL, LEVEL_TEXT: LEVEL_TEXT, COMP_FILL: COMP_FILL };
})(window);
