/* =============================================================================
   cedit.js — 도시 편집기: 도로 그리기 · 곡선 · 고가 · 지하 · 고속도로 · 차로 · 회전 차로 · 건물

   도구
     선택  노드 끌기(옮기기) · 도로 고르면 조절점 둘이 나오고 끌면 곡선 · 건물 끌기. 고른 것의 속성은 오른쪽 창.
     도로  누를 때마다 점을 이어 도로를 놓는다(Esc · 우클릭으로 끝). 기존 노드에 붙고, 도로 위를 누르면 그 자리를 잘라
           교차로를 만든다. 같은 높이로 겹치는 도로와는 저절로 교차로가 생기고, 높이가 다르면(고가 · 지하) 입체 교차.
     건물  끌어서 사각형. 출입구는 가장 가까운 길에 저절로 붙는다.
     지우개 누른 것을 지운다.
   고칠 때마다 지도를 저장(브라우저)하고 도로망을 새로 짓는다. 편집을 마치면 시뮬레이션을 새로 시작한다.
   ========================================================================== */
'use strict';

const CEdit = {
  tool: 'select',
  road: { cls: 'street', n: 2, level: 'ground', oneway: false },
  bld: { kind: 'office', h: 24 },
  sel: null,                 // { t: 'node'|'road'|'bld', id }
  chain: null,               // 도로 그리는 중 — 마지막 점 { node? , x, y }
  undo: [], redo: [],
  hover: null, cursor: null,

  init(app) {
    this.app = app;
    for (const b of $$('[data-tool]')) b.onclick = () => this.setTool(b.dataset.tool);
    $('#eCls').onchange = (e) => { this.road.cls = e.target.value; const cl = RCLS[this.road.cls]; this.road.n = cl.lanes[0]; this.road.oneway = !cl.lanes[1]; $('#eLanes').value = this.road.n; $('#eOne').checked = this.road.oneway; if (cl.fast && this.road.level === 'ground' && this.road.cls === 'highway') { /* 고속도로는 보통 고가 */ } this.setTool('road'); };
    $('#eLanes').onchange = (e) => { this.road.n = clamp(+e.target.value | 0, 1, 6); };
    $('#eLevel').onchange = (e) => { this.road.level = e.target.value; this.setTool('road'); };
    $('#eOne').onchange = (e) => { this.road.oneway = e.target.checked; };
    $('#eKind').onchange = (e) => { this.bld.kind = e.target.value; this.setTool('bld'); };
    $('#eUndo').onclick = () => this.doUndo();
    $('#eRedo').onclick = () => this.doRedo();
    $('#eFill').onclick = () => this.edit(() => { const n = autofill(this.app.map, (this.app.cfg.seed | 0) + this.app.map.blds.length, 1); this.app.toast(`건물 ${n}채를 길가 빈 땅에 놓았습니다`); });
    $('#eClearB').onclick = () => this.edit(() => { this.app.map.blds = []; });
    $('#eClearAll').onclick = () => { if (confirm('지도를 모두 지울까요? (되돌리기로 살릴 수 있습니다)')) this.edit(() => { const m = newMap(); m.sig = this.app.map.sig; this.app.map = m; }); };
    $('#eExport').onclick = () => this.exportMap();
    $('#eImport').onclick = () => $('#eFile').click();
    $('#eFile').onchange = (e) => this.importMap(e.target.files[0]);
    $('#eDone').onclick = () => this.app.busy(this.app.map.roads.length > 400 ? '도로망을 새로 짓는 중' : '', () => this.app.setEdit(false));
    $('#eStop').onclick = () => { this.chain = null; this.tip(); };
    $('#eMore').onclick = () => { $('#eMore').classList.toggle('on', $('#editBar').classList.toggle('more')); };
    for (const b of $$('[data-tpl]')) b.onclick = () => this.app.busy(b.dataset.tpl === 'metro' ? '대도시를 짓는 중 — 몇 초 걸립니다' : '', () => this.edit(() => { this.app.map = makeTemplate(b.dataset.tpl, { seed: this.app.cfg.seed | 0, NX: 4, NY: 4, B: 150, lanes: 2 }); this.sel = null; }, true));
    this.syncBar();
  },
  setTool(t) {
    this.tool = t; this.chain = null;
    for (const b of $$('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
    $('#eRoadOpt').style.display = t === 'road' ? 'flex' : 'none';
    $('#eBldOpt').style.display = t === 'bld' ? 'flex' : 'none';
    this.app.cv.style.cursor = t === 'select' ? 'default' : 'crosshair';
    this.tip();
  },
  /** 안내 한 줄 — 손가락으로 쓰는 기기에는 그 말로. 그리는 중이면 끝내는 단추를 같이 */
  tip() {
    const t = this.tool, touch = this.touch, on = t === 'road' && !!this.chain;
    const tip = { select: '누르면 고치고, 끌면 옮깁니다. 도로는 파란 점을 끌면 휩니다', road: on ? (touch ? '다음 점을 누르세요' : '다음 점을 누르세요 — Esc · 우클릭으로 끝') : '시작할 점을 누르세요 — 도로 위를 누르면 교차로가 됩니다', bld: '끌어서 건물을 놓습니다 — 출입구는 가까운 길에 붙습니다', erase: '누른 도로 · 교차로 · 건물을 지웁니다' }[t];
    $('#eTipT').textContent = tip; $('#eStop').hidden = !on;
  },
  syncBar() {
    $('#eCls').value = this.road.cls; $('#eLanes').value = this.road.n; $('#eLevel').value = this.road.level; $('#eOne').checked = this.road.oneway; $('#eKind').value = this.bld.kind;
    this.setTool(this.tool);
  },

  /* ---------- 고치기 · 되돌리기 ---------- */
  /** f 가 지도를 고친다 — 고치기 전 모습을 되돌리기에 쌓고, 저장하고, 도로망을 새로 짓는다.
      f 가 글을 돌려주면 그 까닭으로 그만두고 지도를 그대로 되돌린다. ★ 흠 있는 지도(숫자가 아닌 좌표)는 저장하지도 짓지도
      않는다 — 한 번 저장된 NaN 좌표가 탭을 죽이고, 다시 열면 엉뚱한 도로가 생겼다 */
  edit(f, reframe) {
    const before = JSON.stringify(this.app.map);
    let no = null;
    this.made = 0;
    const known = this.known || shapeKeys(this.app.map);
    try { no = f(); if (typeof no !== 'string') { no = mapFault(this.app.map); if (!no && !reframe) { this.made = settleRoads(this.app.map, new Map(known)); no = mapFault(this.app.map); } } } catch (e) { console.error(e); no = '고치지 못했습니다: ' + e.message; }
    if (no) { this.app.map = JSON.parse(before); this.app.toast(no, 4); this.panel(); return false; }
    if (JSON.stringify(this.app.map) === before) return false;
    this.pushUndo(before);
    this.redo = [];
    let lap = null; if (!reframe) for (const r of this.app.map.roads) if (known.get(r.id) !== shapeKey(this.app.map, r) && (lap = overlapOf(this.app.map, r))) break;
    this.known = shapeKeys(this.app.map);
    if (this.made) this.app.toast(`겹친 자리 ${this.made}곳을 교차로로 이었습니다`, 3);
    if (lap) this.app.toast(`도로 #${lap.id} 와 나란히 포개졌습니다 — 떨어뜨리거나 한쪽을 지우세요`, 5);
    if (!this.selOK()) this.sel = null;
    this.app.mapChanged(reframe);
    return true;
  },
  /** 되돌리기 쌓기 — 60 번, 큰 지도는 글자 3 천만 자까지만 (대도시 60 번이면 100 MB 가 넘었다) */
  pushUndo(q) { const u = this.undo; u.push(q); let n = 0; for (const t of u) n += t.length; while (u.length > 60 || (u.length > 3 && n > 3e7)) n -= u.shift().length; },
  doUndo() { this.abort(); if (!this.undo.length) return; this.redo.push(JSON.stringify(this.app.map)); this.app.map = JSON.parse(this.undo.pop()); this.known = null; this.sel = null; this.chain = null; this.app.mapChanged(); this.tip(); },
  doRedo() { this.abort(); if (!this.redo.length) return; this.undo.push(JSON.stringify(this.app.map)); this.app.map = JSON.parse(this.redo.pop()); this.known = null; this.sel = null; this.chain = null; this.app.mapChanged(); this.tip(); },
  /** 끌던 것을 없던 일로 — ★ 둘째 손가락이 닿을 때 끌기만 잊으면 지도는 옮겨진 채 도로망 · 되돌리기와 어긋났다 */
  abort() { const d = this.drag; this.drag = null; if (d && d.before && d.moved) { this.app.map = JSON.parse(d.before); this.panel(); } },
  exportMap() {
    const blob = new Blob([JSON.stringify(this.app.map)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (this.app.map.name || 'city') + '.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  importMap(file) {
    if (!file) return;
    file.text().then((s) => {
      const m = JSON.parse(s);
      if (!m || !Array.isArray(m.nodes) || !Array.isArray(m.roads)) throw new Error('도시 지도 파일이 아닙니다');
      const q = repairMap(m); if (!q.map) throw new Error('쓸 수 있는 도로가 없습니다');
      const k = q.map.v >= CMAP_VER ? 0 : settleRoads(q.map, new Map()); q.map.v = CMAP_VER;
      this.edit(() => { this.app.map = q.map; this.sel = null; }, true);
      this.app.toast(`불러왔습니다 — 도로 ${q.map.roads.length}개 · 건물 ${q.map.blds.length}채` + (q.fixed ? ` · 잘못된 것 ${q.fixed}개는 뺐습니다` : '') + (k ? ` · 겹친 자리 ${k}곳을 교차로로 이었습니다` : ''), 5);
    }).catch((e) => this.app.toast('불러오지 못했습니다: ' + e.message, 4));
    $('#eFile').value = '';
  },

  /* ---------- 고르기 (화면 좌표) ---------- */
  /** 화면 점 → 땅(높이 z) 위 점 */
  ground(px, py, z) {
    const P = this.app.camPose, sx = (px - this.app.W / 2) / Render.focal, sy = -(py - this.app.H / 2) / Render.focal;
    const dx = Render.fx + Render.rx * sx + Render.ux * sy, dy = Render.fy + Render.ry * sx + Render.uy * sy, dz = Render.fz + Render.rz * sx + Render.uz * sy;
    if (Math.abs(dz) < 1e-4) return null;
    const t = ((z || 0) - P.z) / dz; if (t < 0) return null;
    return { x: P.x + dx * t, y: P.y + dy * t };
  },
  hitNode(px, py, r) {
    let best = null, bd = (r || 14) * this.app.dpr;
    for (const n of this.app.map.nodes) { const q = Render.point(n.x, n.y, LEVEL_Z[n.level] || 0); if (!q) continue; const d = Math.hypot(q.x - px, q.y - py); if (d < bd) { bd = d; best = n; } }
    return best;
  },
  hitRoad(px, py) {
    let best = null, bd = 12 * this.app.dpr, bsc = 0;
    for (const R of this.app.net.roads) {
      const g = R.g;
      for (let i = 0; i < g.n; i += 3) { const q = Render.point(g.x[i], g.y[i], g.z[i]); if (!q) continue; const d = Math.hypot(q.x - px, q.y - py); if (d < bd) { bd = d; best = R; bsc = i * g.step; } }
    }
    return best ? { R: best, sc: bsc } : null;
  },
  hitBld(px, py) {
    const g = this.ground(px, py, 0); if (!g) return null;
    for (const b of this.app.map.blds) if (distRect(g.x, g.y, b) < 0.5) return b;
    return null;
  },
  handles() {
    const s = this.sel; if (!s || s.t !== 'road') return [];
    const r = mapRoad(this.app.map, s.id); if (!r) return [];
    const A = mapNode(this.app.map, r.a), B = mapNode(this.app.map, r.b), P = roadCtl(A, B, r);
    return [{ k: 'c1', x: P[1][0], y: P[1][1] }, { k: 'c2', x: P[2][0], y: P[2][1] }];
  },
  hitHandle(px, py) {
    for (const h of this.handles()) { const q = Render.point(h.x, h.y, 0); if (q && Math.hypot(q.x - px, q.y - py) < 12 * this.app.dpr) return h; }
    return null;
  },
  snap(v) { return Math.round(v / 2) * 2; },

  /* ---------- 마우스 ---------- */
  /** 왼쪽 누름 — 편집기가 맡으면 true (아니면 시점 돌리기) */
  down(px, py) {
    const map = this.app.map;
    if (this.tool === 'select') {
      const h = this.hitHandle(px, py);
      if (h) { this.drag = { t: 'handle', k: h.k, id: this.sel.id, before: JSON.stringify(map) }; return true; }
      const n = this.hitNode(px, py);
      if (n) { this.sel = { t: 'node', id: n.id }; this.drag = { t: 'node', id: n.id, before: JSON.stringify(map), moved: false }; this.panel(); return true; }
      const r = this.hitRoad(px, py);
      if (r) { this.sel = { t: 'road', id: r.R.id }; this.panel(); return true; }
      const b = this.hitBld(px, py);
      if (b) { const g = this.ground(px, py, 0); this.sel = { t: 'bld', id: b.id }; this.drag = { t: 'bld', id: b.id, dx: b.x - g.x, dy: b.y - g.y, before: JSON.stringify(map), moved: false }; this.panel(); return true; }
      if (this.sel) { this.sel = null; this.panel(); }
      return false;
    }
    if (this.tool === 'bld') {
      const g = this.ground(px, py, 0); if (!g) return false;
      this.drag = { t: 'rect', x0: g.x, y0: g.y, x1: g.x, y1: g.y };
      return true;
    }
    return true;      // 도로 · 지우개는 뗄 때 (클릭)
  },
  move(px, py) {
    this.cursor = [px, py];
    const d = this.drag;
    if (!d) return;
    const map = this.app.map;
    if (d.t === 'node') {
      const n = mapNode(map, d.id), g = this.ground(px, py, LEVEL_Z[n.level] || 0); if (!g) return;
      moveNode(map, d.id, this.snap(g.x), this.snap(g.y)); d.moved = true;
    } else if (d.t === 'handle') {
      const r = mapRoad(map, d.id), g = this.ground(px, py, 0); if (!g || !r) return;
      if (!r.c1 || !r.c2) { const A = mapNode(map, r.a), B = mapNode(map, r.b), P = roadCtl(A, B, r); r.c1 = P[1]; r.c2 = P[2]; }
      r[d.k] = [this.snap(g.x), this.snap(g.y)]; d.moved = true;
    } else if (d.t === 'bld') {
      const b = map.blds.find((q) => q.id === d.id), g = this.ground(px, py, 0); if (!g || !b) return;
      b.x = this.snap(g.x + d.dx); b.y = this.snap(g.y + d.dy); delete b.acc; d.moved = true;
    } else if (d.t === 'rect') {
      const g = this.ground(px, py, 0); if (g) { d.x1 = g.x; d.y1 = g.y; }
    }
  },
  up(px, py, click) {
    const d = this.drag; this.drag = null;
    const map = this.app.map;
    if (d && (d.t === 'node' || d.t === 'handle' || d.t === 'bld')) {
      if (d.moved) {
        // 끄는 동안 바뀐 지도를 '고치기' 하나로 — 고치기 전 모습은 끌기 시작할 때 것
        const now = JSON.stringify(map);
        this.app.map = JSON.parse(d.before);
        this.edit(() => {
          const m = this.app.map = JSON.parse(now);
          if (d.t === 'node') {
            const o = m.nodes.find((q) => q.id !== d.id && q.level === mapNode(m, d.id).level && Math.hypot(q.x - mapNode(m, d.id).x, q.y - mapNode(m, d.id).y) < 6);
            if (o) mergeNodes(m, d.id, o.id); else joinNode(m, d.id);
          }
        });
      }
      return;
    }
    if (d && d.t === 'rect') {
      const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
      if (w < 6 || h < 6) return;
      // 가까운 길과 나란하게 돌린다
      const cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2;
      this.edit(() => {
        const b = { id: map.nid++, x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10, w: Math.round(w), d: Math.round(h), rot: 0, h: this.bld.kind === 'shop' ? 8 : this.bld.kind === 'parking' ? 15 : this.bld.h, kind: this.bld.kind };
        map.blds.push(b);
        this.sel = { t: 'bld', id: b.id };
      });
      this.panel();
      return;
    }
    if (!click) return;
    if (this.tool === 'road') this.roadClick(px, py);
    else if (this.tool === 'erase') this.eraseClick(px, py);
  },
  /** 고른 것이 아직 있나 */
  selOK() { const s = this.sel, m = this.app.map; return !s || !!(s.t === 'road' ? mapRoad(m, s.id) : s.t === 'node' ? mapNode(m, s.id) : m.blds.find((b) => b.id === s.id)); },
  /** 도로 도구 — 점 하나 (노드 · 도로 위 · 빈 땅) */
  roadClick(px, py) {
    const map = this.app.map, lv = this.road.level === 'tunnel' ? 'ground' : this.road.level === 'bridge' && this.road.cls === 'highway' ? 'bridge' : 'ground';
    const z = LEVEL_Z[lv];
    let pt = null;
    const n = this.hitNode(px, py);
    if (n) pt = { node: n.id };
    else {
      const hr = this.hitRoad(px, py);
      if (hr) {              // 도로 끝 가까이는 그 노드로 — 잘라 낸 짧은 토막은 교차로와 겹친다
        const o = shapeAt(hr.R.g, hr.sc);
        pt = hr.sc < NEAR_END ? { node: hr.R.A.id } : hr.sc > hr.R.L - NEAR_END ? { node: hr.R.B.id } : { road: hr.R.id, sc: hr.sc, x: o.x, y: o.y };
      }
      else { const g = this.ground(px, py, z); if (!g) return; pt = { x: this.snap(g.x), y: this.snap(g.y) }; }
    }
    if (!this.chain) {
      // 첫 점 — 도로 위면 지금 자르지 않고 둘째 점에서 함께
      this.chain = pt;
      this.tip();
      return;
    }
    const a = this.chain, opts = { cls: this.road.cls, level: this.road.level, lanes: this.road.oneway ? [this.road.n, 0] : [this.road.n, this.road.n] };
    let endId = null, made = 0, low = false;
    this.edit(() => {
      /* ★ 도로 위의 점은 (번호, 거리)가 아니라 자리로 다시 찾는다 — 같은 도로를 두 번 누르면 첫 점에서 자를 때 번호가 사라져,
         둘째 점이 좌표 없는 노드가 되고 탭이 죽었다 */
      const idOf = (p) => {
        if (p.node) return mapNode(map, p.node) ? p.node : 0;
        if (!p.road) return addNode(map, p.x, p.y, lv).id;
        let best = null, bd = 4, bs = 0;
        for (const q of map.roads) {
          if (q.id !== p.road && mapRoad(map, p.road)) continue;
          const g = shapeOf(map, q); for (let i = 0; i < g.n; i++) { const d = Math.hypot(g.x[i] - p.x, g.y[i] - p.y); if (d < bd) { bd = d; best = q; bs = i * g.step; } }
        }
        if (!best) return 0;
        const L = shapeOf(map, best).L; if (bs < NEAR_END) return best.a; if (bs > L - NEAR_END) return best.b;
        return splitRoad(map, best.id, bs).id;
      };
      const ia = idOf(a), ib = ia && idOf(pt);
      if (!ia || !ib) return '누른 자리를 찾지 못했습니다 — 다시 눌러 주세요';
      const A = mapNode(map, ia), B = mapNode(map, ib);
      if (ia === ib || Math.hypot(A.x - B.x, A.y - B.y) < NEAR_END) return `두 점이 너무 가깝습니다 (${NEAR_END} m 넘게)`;
      const r = addRoadRaw(map, ia, ib, opts);
      if (sameRoad(map, r)) return '그 두 점은 이미 도로로 이어져 있습니다';
      const rid0 = r.id; made = autoSplit(map, rid0);
      low = made > 0 && opts.level !== 'ground';
      endId = mapNode(map, ib) ? ib : null;
      // 교차로로 잘렸으면 마지막 조각을 고른다
      const last = map.roads.filter((q) => q.a === ib || q.b === ib).pop();
      this.sel = last ? { t: 'road', id: last.id } : null;
    });
    if (low) this.app.toast(`${LEVEL_KO[opts.level]}로 엇갈리려면 만나는 곳에서 양쪽으로 100 m 넘게 필요합니다 — 짧아서 교차로로 이었습니다`, 5);
    this.chain = endId ? { node: endId } : null;
    this.tip();
    this.panel(true);
  },
  eraseClick(px, py) {
    const map = this.app.map;
    const n = this.hitNode(px, py, 10);
    if (n) { this.edit(() => deleteNode(map, n.id)); return; }
    const r = this.hitRoad(px, py);
    if (r) { this.edit(() => deleteRoad(map, r.R.id)); return; }
    const b = this.hitBld(px, py);
    if (b) this.edit(() => deleteBld(map, b.id));
  },
  cancel() { if (this.drag && this.drag.moved) { this.abort(); return true; } if (this.chain) { this.chain = null; this.tip(); return true; } if (this.sel) { this.sel = null; this.panel(); return true; } return false; },

  /* ---------- 그리기 (2D 덧그림) ---------- */
  /** 끄는 동안의 모습 — 도로망은 놓을 때 짓고, 그때까지는 움직이는 도로 · 건물만 띠로 미리 보인다 */
  preview(g, d) {
    const map = this.app.map;
    if (d.t === 'bld') {
      const b = map.blds.find((q) => q.id === d.id), P = b && bldCorners(b).map((p) => Render.point(p[0], p[1], 0.3));
      if (P && P.every(Boolean)) { g.fillStyle = '#5fd0ff55'; g.strokeStyle = '#5fd0ff'; g.lineWidth = 2 * this.app.dpr; g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fill(); g.stroke(); }
      return;
    }
    for (const r of map.roads) {
      if (d.t === 'node' ? r.a !== d.id && r.b !== d.id : r.id !== d.id) continue;
      const q = shapeOf(map, r), cl = RCLS[r.cls], w = (r.lanes[0] + r.lanes[1]) * cl.LW, L = [], R = [];
      for (let i = 0; i < q.n; i += 4) {
        const j = Math.min(q.n - 1, i), nx = Math.sin(q.h[j]) * w / 2, ny = -Math.cos(q.h[j]) * w / 2;
        const a = Render.point(q.x[j] + nx, q.y[j] + ny, q.z[j] + 0.3), b = Render.point(q.x[j] - nx, q.y[j] - ny, q.z[j] + 0.3); if (!a || !b) continue;
        L.push(a); R.unshift(b);
      }
      if (L.length < 2) continue;
      g.fillStyle = r.level === 'bridge' ? '#f0b44a88' : r.level === 'tunnel' ? '#b48cf088' : '#5fd0ff77'; g.beginPath(); L.concat(R).forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fill();
    }
  },
  overlay(g) {
    const app = this.app, map = app.map, k = app.dpr;
    g.lineCap = 'round';
    // 노드 — 게이트는 네모, 신호는 동그라미, 나머지는 작은 점
    const dg = this.drag && this.drag.moved ? this.drag : null, mv = dg && dg.t === 'node' ? mapNode(map, dg.id) : null;
    if (dg) this.preview(g, dg);
    for (const N of app.net.nodes) {
      const live = mv && N.id === mv.id;
      const q = Render.point(live ? mv.x : N.x, live ? mv.y : N.y, N.z + 0.3); if (!q || q.z > 3000) continue;
      const sel = this.sel && this.sel.t === 'node' && this.sel.id === N.id;
      g.fillStyle = sel ? '#5fd0ff' : N.gate ? '#f0b44a' : N.ctl === 'signal' ? '#5fc48f' : N.ctl === 'stop' ? '#e2574c' : N.ctl === 'merge' ? '#b48cf0' : '#c9ced8';
      g.strokeStyle = '#0b0d12'; g.lineWidth = 2 * k;
      const r = (N.gate ? 6 : N.legs.length > 2 ? 6 : 4) * k;
      g.beginPath(); if (N.gate) g.rect(q.x - r, q.y - r, r * 2, r * 2); else g.arc(q.x, q.y, r, 0, TAU); g.fill(); g.stroke();
    }
    // 고른 도로의 조절점
    const hs = this.handles();
    if (hs.length) {
      const r = mapRoad(map, this.sel.id), A = mapNode(map, r.a), B = mapNode(map, r.b);
      const pa = Render.point(A.x, A.y, 0), pb = Render.point(B.x, B.y, 0), p1 = Render.point(hs[0].x, hs[0].y, 0), p2 = Render.point(hs[1].x, hs[1].y, 0);
      if (pa && pb && p1 && p2) {
        g.strokeStyle = '#5fd0ffaa'; g.lineWidth = 1.5 * k; g.setLineDash([5 * k, 4 * k]);
        g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(p1.x, p1.y); g.moveTo(pb.x, pb.y); g.lineTo(p2.x, p2.y); g.stroke(); g.setLineDash([]);
        for (const p of [p1, p2]) { g.fillStyle = '#5fd0ff'; g.strokeStyle = '#0b0d12'; g.lineWidth = 2 * k; g.beginPath(); g.rect(p.x - 6 * k, p.y - 6 * k, 12 * k, 12 * k); g.fill(); g.stroke(); }
      }
    }
    // 고른 도로 양 끝의 번호 — 속성 창의 '#1 → #4' 가 어느 쪽인지 지도에서 보인다
    if (this.sel && this.sel.t === 'road') {
      const r = mapRoad(map, this.sel.id);
      g.font = `600 ${15 * k}px 'SignLatin',sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (r) for (const N of [mapNode(map, r.a), mapNode(map, r.b)]) {
        const q = N && Render.point(N.x, N.y, 0); if (!q) continue;
        const t = this.nodeName(N), w = g.measureText(t).width + 12 * k, y = q.y - 21 * k;
        g.fillStyle = '#14171af2'; g.fillRect(q.x - w / 2, y - 11 * k, w, 22 * k); g.fillStyle = '#fff'; g.fillText(t, q.x, y + k);
      }
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    }
    // 그리는 중인 도로
    if (this.tool === 'road' && this.chain && this.cursor && !this.touch) {
      const a = this.chain, n = a.node ? mapNode(map, a.node) : null;
      let ax, ay, az = 0;
      if (n) { ax = n.x; ay = n.y; az = LEVEL_Z[n.level] || 0; }
            else { ax = a.x; ay = a.y; }
      const p = Render.point(ax, ay, az), gq = this.ground(this.cursor[0], this.cursor[1], 0);
      if (p && gq) {
        const q = Render.point(gq.x, gq.y, 0);
        if (q) {
          const cl = RCLS[this.road.cls], w = Math.max(3, (this.road.oneway ? this.road.n : this.road.n * 2) * cl.LW / 2) * 2;
          const sc = q.s || 1;
          g.strokeStyle = this.road.level === 'bridge' ? '#f0b44acc' : this.road.level === 'tunnel' ? '#b48cf0cc' : '#5fd0ffaa';
          g.lineWidth = Math.max(3 * k, w * sc); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
          const L = Math.hypot(gq.x - ax, gq.y - ay);
          g.fillStyle = '#e6e9ef'; g.font = `600 ${12 * k}px 'UI',sans-serif`; g.textAlign = 'left';
          g.fillText(`${Math.round(L)} m` + (this.road.level !== 'ground' && L < 200 ? ` · 200 m 부터 다른 길을 ${this.road.level === 'bridge' ? '넘는다' : '지나간다'}` : ''), q.x + 10 * k, q.y - 8 * k);
        }
      }
    }
    // 손가락으로 쓸 때는 커서가 없다 — 시작한 점만 표시
    if (this.tool === 'road' && this.chain && this.touch) {
      const a = this.chain, n = a.node ? mapNode(map, a.node) : a, q = n && Render.point(n.x, n.y, n.level ? LEVEL_Z[n.level] : 0);
      if (q) { g.strokeStyle = '#5fd0ff'; g.lineWidth = 3 * k; g.beginPath(); g.arc(q.x, q.y, 13 * k, 0, TAU); g.stroke(); }
    }
    // 건물 끌기
    const d = this.drag;
    if (d && d.t === 'rect') {
      const P = [[d.x0, d.y0], [d.x1, d.y0], [d.x1, d.y1], [d.x0, d.y1]].map(([x, y]) => Render.point(x, y, 0));
      if (P.every(Boolean)) { g.fillStyle = '#5fd0ff33'; g.strokeStyle = '#5fd0ff'; g.lineWidth = 2 * k; g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fill(); g.stroke(); }
    }
    // 문제 표시 — 합류 못 하는 램프 · 겹친 교차로
    for (const w of app.net.warn) {
      const R = app.net.roadById.get(w.road); if (!R) continue;
      const o = shapeAt(R.g, R.L / 2), q = Render.point(o.x, o.y, o.z + 2); if (!q) continue;
      g.fillStyle = '#e2574c'; g.beginPath(); g.arc(q.x, q.y, 9 * k, 0, TAU); g.fill();
      g.fillStyle = '#fff'; g.font = `700 ${12 * k}px 'UI',sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', q.x, q.y + 0.5);
      g.textBaseline = 'alphabetic';
    }
  },

  /* ---------- 속성 창 ---------- */
  /** quiet — 그리는 중에 저절로 고른 것: 작은 화면에서는 창을 접어 둔다 (도로를 하나 놓을 때마다 지도의 반을 덮었다) */
  panel(quiet) {
    const box = $('#propBox'), s = this.sel, map = this.app.map, net = this.app.net;
    if (!s || !this.app.editing) { box.style.display = 'none'; return; }
    const key = s.t + s.id; if (quiet || this.pKey !== key) this.pMin = !!quiet && this.small(); this.pKey = key;
    let h = '';
    if (s.t === 'road') {
      const r = mapRoad(map, s.id); if (!r) { this.sel = null; return this.panel(); }
      const R = net.roadById.get(r.id), A = mapNode(map, r.a), B = mapNode(map, r.b);
      h += `<h3>도로 #${r.id} · ${R ? Math.round(R.L) + ' m' : ''}</h3>`;
      h += this.sel1('종류', 'pCls', Object.entries(RCLS).map(([k, c]) => [k, c.name]), r.cls);
      h += `<div class="pr two"><span><i>${this.nodeName(A)} → ${this.nodeName(B)} 차로</i><input type="number" id="pNa" min="0" max="6" value="${r.lanes[0]}"></span><span><i>${this.nodeName(B)} → ${this.nodeName(A)} 차로</i><input type="number" id="pNb" min="0" max="6" value="${r.lanes[1]}"></span></div>`;
      h += this.sel1('높이', 'pLevel', [['ground', '지상 — 두 끝을 잇는다'], ['bridge', '고가 — 가운데를 7.5 m 로 (고가차도)'], ['tunnel', '지하 — 가운데를 -8 m 로 (지하차도)']], r.level || 'ground');
      h += `<div class="pbtns">${r.c1 ? '<button id="pStraight">직선으로 펴기</button>' : ''}<button id="pFlip">방향 바꾸기</button><button id="pDel" class="bad">지우기</button></div>`;
      // 끝마다 회전 차로 · 차로별 방향
      for (const end of ['b', 'a']) {
        const N = end === 'b' ? B : A, L = R && R.links[end === 'b' ? 0 : 1];
        if (!L || !net.nodeById.get(N.id) || net.nodeById.get(N.id).legs.length < 3) continue;
        const E = (r.ends && r.ends[end]) || {};
        h += `<div class="pend"><b>${this.nodeName(end === 'b' ? A : B)} → ${this.nodeName(N)} 교차로 앞</b>`;
        h += `<div class="pr tri"><span><i>좌회전 전용</i><select data-end="${end}" data-k="bl">${[0, 1, 2].map((v) => `<option ${(E.bl | 0) === v ? 'selected' : ''}>${v}</option>`).join('')}</select></span><span><i>우회전 전용</i><select data-end="${end}" data-k="br">${[0, 1].map((v) => `<option ${(E.br | 0) === v ? 'selected' : ''}>${v}</option>`).join('')}</select></span><span><i>길이 (m)</i><input type="number" data-end="${end}" data-k="len" min="15" max="150" step="5" value="${E.len || CN.bayLen}"></span></div>`;
        h += `<div class="lanes">${L.endLanes.map((ln, i) => `<span class="ln"><em>${ln.type === 'bayL' ? '좌' : ln.type === 'bayR' ? '우' : i + 1}</em>${['L', 'S', 'R'].map((m) => `<button data-end="${end}" data-ln="${i}" data-mv="${m}" class="${ln.mv.includes(m) ? 'on' : ''}">${{ L: '↰', S: '↑', R: '↱' }[m]}</button>`).join('')}</span>`).join('')}${Array.isArray(E.mv) ? `<button data-end="${end}" data-auto="1" class="auto">자동</button>` : ''}</div></div>`;
      }
    } else if (s.t === 'node') {
      const n = mapNode(map, s.id); if (!n) { this.sel = null; return this.panel(); }
      const N = net.nodeById.get(n.id);
      h += `<h3>${N && N.legs.length > 1 ? '교차로' : '도로 끝'} ${this.nodeName(n)}${N && N.legs.length > 1 ? ' · ' + N.legs.length + '갈래' : ''}</h3>`;
      if (N && N.legs.length === 1) h += this.sel1('끝', 'pGate', [['auto', '자동 (' + (N.gate ? '도시 밖 출입구' : '막다른 길') + ')'], ['1', '도시 밖 출입구 — 차가 들어오고 나간다'], ['0', '막다른 길 — 돌림 원에서 돌아 나온다']], n.gate === true ? '1' : n.gate === false ? '0' : 'auto');
      if (N && N.gate) h += `<div class="pr"><label>드나드는 양 (배)</label><input type="number" id="pW" min="0.2" max="10" step="0.2" value="${n.w || 1}"></div>`;
      else if (N && N.ctl === 'end') h += '';
      else if (N && N.ctl === 'merge') h += `<div class="pnote">고속도로 합류 · 분류 — 신호 없이 가속 · 감속 차로로 드나든다.</div>`;
      else {
        h += this.sel1('제어', 'pCtl', [['auto', '자동 (' + ({ signal: '신호', stop: '일시정지', none: '없음' }[N ? N.ctl : 'none'] || '') + ')'], ['signal', '신호'], ['stop', '일시정지 — 작은 길이 선다'], ['none', '없음 — 엇갈리면 먼저 온 차']], n.ctl || 'auto');
        if (N && N.ctl === 'signal') {
          h += this.sel1('신호 방식', 'pPhase', [['', '지도 기본'], ['lead', '직진 후 좌회전'], ['approach', '방향별 동시']], n.phase || '');
          h += `<div class="pr"><label>주기 (초, 빈칸이면 기본)</label><input type="number" id="pCycle" min="40" max="200" step="5" value="${n.cycle || ''}" placeholder="${Math.round(N.plan ? N.plan.cyc : 100)}"></div>`;
        }
      }
      h += this.sel1('높이', 'pNLevel', [['ground', '지상 0 m'], ['bridge', '고가 7.5 m'], ['tunnel', '지하 -8 m']], n.level || 'ground');
      h += `<div class="pbtns"><button id="pDel" class="bad">붙은 도로까지 지우기</button></div>`;
    } else if (s.t === 'bld') {
      const b = map.blds.find((q) => q.id === s.id); if (!b) { this.sel = null; return this.panel(); }
      const B = net.blds.find((q) => q.id === b.id);
      h += `<h3>건물 #${b.id} · ${BLD_KIND[b.kind] || ''}</h3>`;
      h += this.sel1('용도', 'pKind', Object.entries(BLD_KIND), b.kind);
      h += `<div class="pr two"><span><i>높이 (m)</i><input type="number" id="pH" min="4" max="200" step="1" value="${Math.round(b.h)}"></span><span><i>주차 (대)</i><input type="number" id="pCap" min="0" max="2000" step="5" value="${b.cap || ''}" placeholder="${B ? B.cap : bldCap(b)}"></span></div>`;
      h += `<div class="pr tri"><span><i>가로 (m)</i><input type="number" id="pBw" min="6" max="200" value="${Math.round(b.w)}"></span><span><i>세로 (m)</i><input type="number" id="pBd" min="6" max="200" value="${Math.round(b.d)}"></span><span><i>돌림 (°)</i><input type="number" id="pRot" step="5" value="${Math.round((b.rot || 0) * 180 / Math.PI)}"></span></div>`;
      h += `<div class="pnote">${B && B.lane ? `출입구 — 도로 #${B.acc.road} ${B.acc.side > 0 ? '오른쪽' : '왼쪽'} 길가 차로에서 드나든다.` : '<b style="color:var(--stop)">붙을 길이 없다</b> — 지상 일반도로 가까이(길가에서 ${BLD_REACH} m 안) 옮기세요. 도시 밖 출입로 · 고속도로에는 붙지 않는다.'}</div>`;
      h += `<div class="pbtns"><button id="pFace">가까운 길과 나란히</button><button id="pDel" class="bad">지우기</button></div>`;
    }
    // 머리 — 접기 · 닫기
    h = h.replace(/<h3>(.*?)<\/h3>/, (_, t) => `<h3 class="hd"><button class="fold" aria-expanded="${!this.pMin}">${t}${Shell.svg(this.pMin ? 'up' : 'down')}</button><button class="xs" aria-label="닫기">${Shell.svg('x')}</button></h3>`);
    box.innerHTML = h;
    box.classList.toggle('min', !!this.pMin);
    $('#propBox .xs').onclick = () => { this.sel = null; this.panel(); };
    $('#propBox .fold').onclick = () => { this.pMin = !this.pMin; this.panel(); };
    box.style.display = 'block';
    this.bindPanel();
  },
  small() { return innerWidth <= 760 || innerHeight <= 480; },
  sel1(label, id, opts, val) { return `<div class="pr"><label>${label}</label><select id="${id}">${opts.map(([k, t]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`; },
  nodeName(n) { return n ? '#' + n.id : '?'; },
  bindPanel() {
    const map = this.app.map, s = this.sel;
    const on = (id, ev, f) => { const el = $('#' + id); if (el) el.addEventListener(ev, f); };
    if (s.t === 'road') {
      const r = () => mapRoad(map, s.id);
      on('pCls', 'change', (e) => this.edit(() => { const q = r(), cl = RCLS[e.target.value]; q.cls = e.target.value; if (cl.fast && !q.lanes[1] && e.target.value === 'highway') q.lanes = cl.lanes.slice(); }));
      on('pNa', 'change', (e) => this.edit(() => { const q = r(); q.lanes[0] = clamp(+e.target.value | 0, 0, 6); if (!q.lanes[0] && !q.lanes[1]) q.lanes[0] = 1; }));
      on('pNb', 'change', (e) => this.edit(() => { const q = r(); q.lanes[1] = clamp(+e.target.value | 0, 0, 6); if (!q.lanes[0] && !q.lanes[1]) q.lanes[1] = 1; }));
      on('pLevel', 'change', (e) => this.edit(() => { r().level = e.target.value; }));
      on('pStraight', 'click', () => this.edit(() => straighten(r())));
      on('pFlip', 'click', () => this.edit(() => { const q = r(); [q.a, q.b] = [q.b, q.a]; q.lanes = [q.lanes[1], q.lanes[0]]; [q.c1, q.c2] = [q.c2, q.c1]; if (!q.c1) { delete q.c1; delete q.c2; } q.ends = { a: q.ends.b, b: q.ends.a }; }));
      on('pDel', 'click', () => { this.edit(() => deleteRoad(map, s.id)); this.sel = null; this.panel(); });
      for (const el of $$('#propBox [data-k]')) el.addEventListener('change', () => this.edit(() => { const q = r(), E = (q.ends[el.dataset.end] = q.ends[el.dataset.end] || {}); E[el.dataset.k] = +el.value; delete E.mv; }));
      for (const el of $$('#propBox [data-mv]')) el.addEventListener('click', () => this.edit(() => {
        const q = r(), end = el.dataset.end, R = this.app.net.roadById.get(q.id), L = R.links[end === 'b' ? 0 : 1];
        const E = (q.ends[end] = q.ends[end] || {});
        const cur = Array.isArray(E.mv) && E.mv.length === L.endLanes.length ? E.mv.slice() : L.endLanes.map((ln) => ln.mv);
        const i = +el.dataset.ln, m = el.dataset.mv;
        cur[i] = cur[i].includes(m) ? cur[i].replace(m, '') : 'LSR'.split('').filter((c) => cur[i].includes(c) || c === m).join('');
        if (!cur[i]) return;
        E.mv = cur;
      }));
      for (const el of $$('#propBox [data-auto]')) el.addEventListener('click', () => this.edit(() => { delete r().ends[el.dataset.end].mv; }));
    } else if (s.t === 'node') {
      const n = () => mapNode(map, s.id);
      on('pCtl', 'change', (e) => this.edit(() => { n().ctl = e.target.value; }));
      on('pPhase', 'change', (e) => this.edit(() => { if (e.target.value) n().phase = e.target.value; else delete n().phase; }));
      on('pCycle', 'change', (e) => this.edit(() => { const v = +e.target.value; if (v) n().cycle = clamp(v, 40, 200); else delete n().cycle; }));
      on('pW', 'change', (e) => this.edit(() => { n().w = clamp(+e.target.value || 1, 0.2, 10); }));
      on('pGate', 'change', (e) => this.edit(() => { if (e.target.value === 'auto') delete n().gate; else n().gate = e.target.value === '1'; }));
      on('pNLevel', 'change', (e) => this.edit(() => { n().level = e.target.value; }));
      on('pDel', 'click', () => { this.edit(() => deleteNode(map, s.id)); this.sel = null; this.panel(); });
    } else if (s.t === 'bld') {
      const b = () => map.blds.find((q) => q.id === s.id);
      on('pKind', 'change', (e) => this.edit(() => { b().kind = e.target.value; }));
      on('pH', 'change', (e) => this.edit(() => { b().h = clamp(+e.target.value, 4, 200); }));
      on('pCap', 'change', (e) => this.edit(() => { const v = +e.target.value; if (v) b().cap = clamp(v, 1, 2000); else delete b().cap; }));
      on('pBw', 'change', (e) => this.edit(() => { b().w = clamp(+e.target.value, 6, 200); }));
      on('pBd', 'change', (e) => this.edit(() => { b().d = clamp(+e.target.value, 6, 200); }));
      on('pRot', 'change', (e) => this.edit(() => { b().rot = (+e.target.value || 0) * Math.PI / 180; delete b().acc; }));
      on('pFace', 'click', () => this.edit(() => { const q = b(), a = nearestAccess(this.app.net, q); if (!a) return; const R = this.app.net.roadById.get(a.road), o = shapeAt(R.g, a.sc); q.rot = o.h; delete q.acc; }));
      on('pDel', 'click', () => { this.edit(() => deleteBld(map, s.id)); this.sel = null; this.panel(); });
    }
  },
};
