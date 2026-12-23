/* =============================================================================
   cmap.js — 도시 지도: 만들기 · 고치기 · 견본(격자 · 유기형 · 고속도로 도시) · 건물 채우기

   지도는 사람이 고치는 원본이다 (모양은 cnet.js 머리말). 고칠 때마다 compileNet 으로 도로망을 새로 짓는다.
   ★ 지상끼리 겹치는 두 도로는 반드시 교차로(노드)로 잇는다 — 안 그러면 차가 서로를 뚫고 지나간다.
     addRoad 가 새 도로와 기존 도로의 교차점을 찾아, 높이 차가 4.5 m 안이면 둘 다 그 점에서 자른다.
   ========================================================================== */
'use strict';

const CMAP_VER = 2;          // 2 — 겹친 도로를 모두 이은 지도 (1 은 불러올 때 한 번 잇는다)
const BLD_KIND = { office: '업무', apart: '주거', shop: '상가', parking: '주차빌딩', school: '학교' };

function newMap() { return { v: CMAP_VER, nodes: [], roads: [], blds: [], nid: 1, sig: { phase: 'lead', cycle: 100, coord: false } }; }
/** 번호로 노드 — 자리를 기억해 두고, 맞지 않으면 다시 센다 (대도시에서 하나씩 뒤지면 겹침 검사가 몇 초였다) */
const _nodeAt = new WeakMap();
function mapNode(map, id) {
  let ix = _nodeAt.get(map.nodes), n = ix && map.nodes[ix.get(id)];
  if (n && n.id === id) return n;
  ix = new Map(); map.nodes.forEach((q, i) => ix.set(q.id, i)); _nodeAt.set(map.nodes, ix);
  return map.nodes[ix.get(id)];
}
function mapRoad(map, id) { return map.roads.find((r) => r.id === id); }
function addNode(map, x, y, level) { const n = { id: map.nid++, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, level: level || 'ground' }; map.nodes.push(n); return n; }
/** 도로 하나 — opts { cls, lanes, level, c1, c2, ends } */
function addRoadRaw(map, a, b, opts) {
  opts = opts || {};
  const cl = RCLS[opts.cls || 'street'];
  const r = { id: map.nid++, a, b, cls: opts.cls || 'street', lanes: (opts.lanes || cl.lanes).slice(), level: opts.level || 'ground', ends: opts.ends ? JSON.parse(JSON.stringify(opts.ends)) : {} };
  if (opts.c1) r.c1 = opts.c1.slice();
  if (opts.c2) r.c2 = opts.c2.slice();
  map.roads.push(r);
  return r;
}
/** 도로를 놓고, 같은 높이로 겹친 기존 도로와는 교차로를 만든다 */
function addRoad(map, a, b, opts) {
  const r = addRoadRaw(map, a, b, opts);
  autoSplit(map, r.id);
  return r;
}
const CROSS_Z = 4.5;        // 두 도로의 높이가 이보다 덜 벌어지면 같은 높이로 보고 교차로로 잇는다
const _shapes = new WeakMap();
function shapeKey(map, r) { const A = mapNode(map, r.a), B = mapNode(map, r.b); return `${A.x},${A.y},${A.level},${B.x},${B.y},${B.level},${r.level},${r.c1},${r.c2}`; }
function shapeOf(map, r) {
  const key = shapeKey(map, r), q = _shapes.get(r); if (q && q.key === key) return q.g;
  const g = roadShape(map, r, (id) => mapNode(map, id)); _shapes.set(r, { key, g });
  return g;
}

/** 호 길이 sc 에서 베지어 매개변수 */
function tAtSc(g, sc) { const f = clamp(sc / g.step, 0, g.n - 1), i = Math.min(g.n - 2, f | 0); return g.t[i] + (g.t[i + 1] - g.t[i]) * (f - i); }
/** 3 차 베지어를 t 에서 둘로 (드 카스텔조) */
function splitBez(P, t) {
  const L = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const a = L(P[0], P[1]), b = L(P[1], P[2]), c = L(P[2], P[3]), d = L(a, b), e = L(b, c), f = L(d, e);
  return [[P[0], a, d, f], [f, e, c, P[3]]];
}
/** 도로를 호 길이 sc 에서 자른다 — 자른 점의 노드 (useNode 가 있으면 그 노드로 잇는다) */
function splitRoad(map, rid, sc, useNode) {
  const r = mapRoad(map, rid); if (!r) return null;
  const g = shapeOf(map, r);
  const t = tAtSc(g, sc), [P1, P2] = splitBez(g.P, t);
  const z = shapeAt(g, sc).z;
  const lv = Math.abs(z - LEVEL_Z.bridge) < 2.5 ? 'bridge' : Math.abs(z - LEVEL_Z.tunnel) < 2.5 ? 'tunnel' : 'ground';
  const N = useNode || addNode(map, P1[3][0], P1[3][1], lv);
  const straight = !r.c1 && !r.c2;
  const base = { cls: r.cls, lanes: r.lanes, level: r.level };
  const r1 = addRoadRaw(map, r.a, N.id, Object.assign({}, base, straight ? {} : { c1: P1[1], c2: P1[2] }));
  const r2 = addRoadRaw(map, N.id, r.b, Object.assign({}, base, straight ? {} : { c1: P2[1], c2: P2[2] }));
  if (r.ends && r.ends.a) r1.ends.a = JSON.parse(JSON.stringify(r.ends.a));
  if (r.ends && r.ends.b) r2.ends.b = JSON.parse(JSON.stringify(r.ends.b));
  map.roads.splice(map.roads.indexOf(r), 1);
  for (const b of map.blds) if (b.acc && b.acc.road === r.id) delete b.acc;
  return N;
}
/** 두 도로 모양이 만나는 점들 — [{ sa, sb, x, y, za, zb }] (끝 노드 6 m 안은 뺀다) */
function shapeCrossings(ga, gb) {
  const out = [], k = 2;
  for (let i = 0; i + k < ga.n; i += k) {
    const ax = ga.x[i], ay = ga.y[i], bx = ga.x[i + k], by = ga.y[i + k];
    for (let j = 0; j + k < gb.n; j += k) {
      const r = segX(ax, ay, bx, by, gb.x[j], gb.y[j], gb.x[j + k], gb.y[j + k]);
      if (!r) continue;
      const sa = (i + r[0] * k) * ga.step, sb = (j + r[1] * k) * gb.step;
      if (sa < 6 || sa > ga.L - 6 || sb < 6 || sb > gb.L - 6) continue;
      out.push({ sa, sb, x: ax + (bx - ax) * r[0], y: ay + (by - ay) * r[0], za: shapeAt(ga, sa).z, zb: shapeAt(gb, sb).z });
    }
  }
  return out;
}
const NEAR_END = 14;        // 노드에서 이보다 가까이 만나면 새 노드를 만들지 않고 그 노드로 잇는다 (짧은 토막이 교차로와 겹친다)
/** 도로를 싸는 상자 — 조절점 넷의 상자는 곡선을 늘 품는다 */
function roadBox(map, r) {
  const P = roadCtl(mapNode(map, r.a), mapNode(map, r.b), r), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
/** 새 도로가 같은 높이로 지나는 기존 도로와 만나는 곳마다 교차로를 만든다 — 만든 수 */
function autoSplit(map, rid) {
  let made = 0;
  for (let guard = 0; guard < 60; guard++) {
    const r = mapRoad(map, rid); if (!r) return made;
    const g = shapeOf(map, r), b = roadBox(map, r);
    let hit = null;
    for (const o of map.roads) {
      if (o === r) continue;
      const q = roadBox(map, o); if (q[2] < b[0] || b[2] < q[0] || q[3] < b[1] || b[3] < q[1]) continue;
      const go = shapeOf(map, o);
      for (const x of shapeCrossings(g, go)) if (Math.abs(x.za - x.zb) < CROSS_Z && (!hit || x.sa < hit.sa)) hit = Object.assign(x, { o, go });
    }
    if (!hit) return made;
    made++;
    const o = hit.o, end = hit.sb < NEAR_END ? o.a : hit.sb > hit.go.L - NEAR_END ? o.b : 0, my = hit.sa < NEAR_END ? r.a : hit.sa > g.L - NEAR_END ? r.b : 0;
    if (end && my) {                                     // 두 끝이 거의 닿았다 — 새 도로의 끝을 그 노드로 옮겨 붙인다
      if (end === my) { made--; return made; }
      const near = my === r.a ? 'a' : 'b'; r[near] = end;
      if (r.a === r.b || sameRoad(map, r)) { map.roads.splice(map.roads.indexOf(r), 1); dropLone(map, [my]); return made; }
      dropLone(map, [my]);
      if (near === 'b') return made;
      continue;
    }
    if (my) { splitRoad(map, o.id, hit.sb, mapNode(map, my)); if (my === r.b) return made; continue; }
    const N = end ? mapNode(map, end) : splitRoad(map, o.id, hit.sb);
    if (!end) { N.x = Math.round(hit.x * 10) / 10; N.y = Math.round(hit.y * 10) / 10; }
    // 새 도로도 같은 노드에서 자른다 — 앞 조각은 끝났고, 뒤 조각을 계속 본다
    splitRoad(map, rid, hit.sa, N);
    const two = map.roads.slice(-2);       // splitRoad 가 앞 · 뒤 순서로 붙인다
    for (const q of two) if (q.a === q.b || sameRoad(map, q)) { map.roads.splice(map.roads.indexOf(q), 1); if (q === two[1]) return made; } else flattenLow(map, q);
    rid = two[1].id;
  }
  return made;
}
/** 같은 두 점을 거의 같은 모양으로 잇는 도로가 이미 있나 (가운데가 8 m 안) */
function sameRoad(map, r) {
  const M = (q) => { const P = roadCtl(mapNode(map, q.a), mapNode(map, q.b), q); return bezPt(P, 0.5); }, m = M(r);
  return map.roads.find((o) => o !== r && ((o.a === r.a && o.b === r.b) || (o.a === r.b && o.b === r.a)) && Math.hypot(M(o)[0] - m[0], M(o)[1] - m[1]) < 8) || null;
}
/** 짧게 잘려 높이 뜨지도 내려가지도 못하는 고가 · 지하 조각은 지상으로 (교차로 앞에 혹만 남았다) */
function flattenLow(map, r) {
  if (r.level === 'ground' || !r.level) return;
  const z = shapeOf(map, r).z; let m = 0; for (const v of z) m = Math.max(m, Math.abs(v));
  if (m < 4) r.level = 'ground';
}
/** 붙은 도로가 없는 노드를 지운다 */
function dropLone(map, ids) {
  for (const id of ids) if (!map.roads.some((o) => o.a === id || o.b === id)) { const i = map.nodes.findIndex((n) => n.id === id); if (i >= 0) map.nodes.splice(i, 1); }
}
/** 노드가 다른 도로 위에 놓였으면 그 자리에서 잘라 잇는다 — 이었으면 true */
function joinNode(map, nid) {
  const n = mapNode(map, nid); if (!n) return false;
  for (const o of map.roads.slice()) {
    if (o.a === nid || o.b === nid) continue;
    const q = roadBox(map, o); if (n.x < q[0] - 5 || n.x > q[2] + 5 || n.y < q[1] - 5 || n.y > q[3] + 5) continue;
    const g = shapeOf(map, o); let bd = 5, bs = 0;
    for (let i = 0; i < g.n; i++) { const d = Math.hypot(g.x[i] - n.x, g.y[i] - n.y); if (d < bd) { bd = d; bs = i * g.step; } }
    if (bd >= 5 || Math.abs(shapeAt(g, bs).z - (LEVEL_Z[n.level] || 0)) > 2.5) continue;
    if (bs < NEAR_END || bs > g.L - NEAR_END) { mergeNodes(map, nid, bs < NEAR_END ? o.a : o.b); return true; }
    splitRoad(map, o.id, bs, n);
    return true;
  }
  return false;
}
/** 노드 from 을 to 로 합친다 */
function mergeNodes(map, from, to) {
  for (const r of map.roads) { if (r.a === from) r.a = to; if (r.b === from) r.b = to; }
  map.roads = map.roads.filter((r) => r.a !== r.b);
  for (const r of map.roads.filter((q) => q.a === to || q.b === to)) if (map.roads.includes(r) && sameRoad(map, r)) map.roads.splice(map.roads.indexOf(r), 1);
  dropLone(map, [from]);
}
/** 모양 열쇠 모음 — 겹침을 다 본 지도의 것 */
function shapeKeys(map) { const m = new Map(); for (const r of map.roads) m.set(r.id, shapeKey(map, r)); return m; }
/** known 뒤로 모양이 바뀐 도로만 다시 봐서 겹친 자리를 잇는다 — 이은 수.
    ★ 그릴 때만 겹침을 보면, 끌거나 휘거나 높이를 바꿔 겹친 도로는 차가 서로 뚫고 지나갔다 */
function settleRoads(map, known) {
  let k = 0;
  for (let guard = 0; guard < 400; guard++) {
    const r = map.roads.find((q) => known.get(q.id) !== shapeKey(map, q)); if (!r) break;
    const key = shapeKey(map, r), made = autoSplit(map, r.id);
    k += made; if (!made || mapRoad(map, r.id)) known.set(r.id, mapRoad(map, r.id) === r ? shapeKey(map, r) : key);
  }
  return k;
}
/** 만나지 않고 나란히 포개진 도로 — 노면끼리 30 m 넘게 겹치면 그 도로 (교차로로 이을 수도, 따로 달릴 수도 없다) */
function overlapOf(map, r) {
  const w = (q) => (q.lanes[0] + q.lanes[1]) * RCLS[q.cls].LW / 2, g = shapeOf(map, r), b = roadBox(map, r);
  for (const o of map.roads) {
    if (o === r) continue;
    const q = roadBox(map, o), m = (w(r) + w(o)) * 0.8; if (q[2] + m < b[0] || b[2] + m < q[0] || q[3] + m < b[1] || b[3] + m < q[1]) continue;
    const h = shapeOf(map, o); let run = 0;
    for (let i = 0; i < g.n; i += 5) {
      let hit = false; for (let j = 0; j < h.n && !hit; j += 4) hit = Math.hypot(g.x[i] - h.x[j], g.y[i] - h.y[j]) < m && Math.abs(g.z[i] - h.z[j]) < 2;
      if (hit && i * g.step > 25 && (g.n - i) * g.step > 25) { if ((run += 5 * g.step) > 30) return o; } else run = 0;
    }
  }
  return null;
}
/* ---------- 성한 지도인가 ---------- */
const okNum = (v) => typeof v === 'number' && isFinite(v) && Math.abs(v) < 1e6;
const okPt = (p) => Array.isArray(p) && okNum(p[0]) && okNum(p[1]);
/** 지도의 흠 — 없으면 '' */
function mapFault(map) {
  const ids = new Set();
  for (const n of map.nodes) { if (!okNum(n.x) || !okNum(n.y)) return '좌표가 숫자가 아닌 점이 있습니다'; if (ids.has(n.id)) return '번호가 겹친 점이 있습니다'; ids.add(n.id); }
  for (const r of map.roads) {
    if (!ids.has(r.a) || !ids.has(r.b) || r.a === r.b) return '끝점이 없는 도로가 있습니다';
    if ((r.c1 && !okPt(r.c1)) || (r.c2 && !okPt(r.c2)) || !r.lanes || !r.lanes.every(okNum)) return '모양이 잘못된 도로가 있습니다';
  }
  for (const b of map.blds) if (![b.x, b.y, b.w, b.d, b.h].every(okNum)) return '크기가 잘못된 건물이 있습니다';
  return '';
}
/** 저장된 · 불러온 지도를 고친다 — 잘못된 것만 버리고 { map, fixed: 고친 수 } (남는 도로가 없으면 map 은 null) */
function repairMap(m) {
  if (!m || !Array.isArray(m.nodes) || !Array.isArray(m.roads)) return { map: null, fixed: 1 };
  let fixed = 0;
  const seen = new Set(), keep = (a, f) => { const o = a.filter((x) => x && f(x)); fixed += a.length - o.length; return o; };
  m.nodes = keep(m.nodes, (n) => okNum(n.x) && okNum(n.y) && okNum(n.id) && !seen.has(n.id) && seen.add(n.id));
  for (const n of m.nodes) if (!(n.level in LEVEL_Z)) n.level = 'ground';
  const rid = new Set();
  m.roads = keep(m.roads, (r) => seen.has(r.a) && seen.has(r.b) && r.a !== r.b && okNum(r.id) && !rid.has(r.id) && rid.add(r.id));
  for (const r of m.roads) {
    if (!(r.cls in RCLS)) { r.cls = 'street'; fixed++; }
    if (!Array.isArray(r.lanes) || r.lanes.length !== 2 || !r.lanes.every(okNum) || r.lanes[0] + r.lanes[1] <= 0) { r.lanes = RCLS[r.cls].lanes.slice(); fixed++; }
    if ((r.c1 || r.c2) && !(okPt(r.c1) && okPt(r.c2))) { delete r.c1; delete r.c2; fixed++; }
    if (!(r.level in LEVEL_Z)) r.level = 'ground';
    if (!r.ends || typeof r.ends !== 'object') r.ends = {};
  }
  m.nodes = keep(m.nodes, (n) => m.roads.some((r) => r.a === n.id || r.b === n.id));
  m.blds = keep(Array.isArray(m.blds) ? m.blds : [], (b) => [b.x, b.y, b.w, b.d, b.h].every(okNum) && b.w > 0 && b.d > 0);
  for (const b of m.blds) if (b.acc && !rid.has(b.acc.road)) delete b.acc;
  if (!m.sig || typeof m.sig !== 'object') m.sig = { phase: 'lead', cycle: 100 };
  let id = 0; for (const a of [m.nodes, m.roads, m.blds]) for (const q of a) id = Math.max(id, q.id || 0);
  m.nid = Math.max(okNum(m.nid) ? m.nid : 1, id + 1);
  return { map: m.roads.length ? m : null, fixed };
}
function deleteRoad(map, rid) {
  const r = mapRoad(map, rid); if (!r) return;
  map.roads.splice(map.roads.indexOf(r), 1);
  dropLone(map, [r.a, r.b]);
  for (const b of map.blds) if (b.acc && b.acc.road === rid) delete b.acc;
}
function deleteNode(map, nid) {
  for (const r of map.roads.filter((o) => o.a === nid || o.b === nid)) deleteRoad(map, r.id);
  const i = map.nodes.findIndex((n) => n.id === nid); if (i >= 0) map.nodes.splice(i, 1);
}
/** 노드를 옮기면 붙은 도로의 조절점도 같은 만큼 (끝 가까운 쪽만) 옮겨 모양을 지킨다 */
function moveNode(map, nid, x, y) {
  const n = mapNode(map, nid); if (!n) return;
  const dx = x - n.x, dy = y - n.y;
  n.x = Math.round(x * 10) / 10; n.y = Math.round(y * 10) / 10;
  for (const r of map.roads) {
    if (r.a === nid && r.c1) { r.c1[0] += dx; r.c1[1] += dy; }
    if (r.b === nid && r.c2) { r.c2[0] += dx; r.c2[1] += dy; }
  }
  for (const b of map.blds) if (b.acc) { const r = mapRoad(map, b.acc.road); if (r && (r.a === nid || r.b === nid)) delete b.acc; }
}
function straighten(r) { delete r.c1; delete r.c2; }
/** 곡선으로 — 가운데를 (bx, by) 쪽으로 미는 조절점 둘 */
function bendRoad(map, r, bx, by) {
  const A = mapNode(map, r.a), B = mapNode(map, r.b);
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, k = 4 / 3;
  const ox = (bx - mx) * k, oy = (by - my) * k;
  r.c1 = [A.x + (B.x - A.x) / 3 + ox, A.y + (B.y - A.y) / 3 + oy];
  r.c2 = [A.x + (B.x - A.x) * 2 / 3 + ox, A.y + (B.y - A.y) * 2 / 3 + oy];
}

/* ---------- 견본 ---------- */
/** 신호 교차로 앞마다 좌회전 전용 차로 하나 — 자리가 모자란 짧은 도로는 도로망이 알아서 뺀다.
    ★ 견본에 없으면 좌회전 차가 1 차로의 직진을 막아 교차로 용량이 절반이 된다 */
function leftBays(map) {
  for (const r of map.roads) if (r.cls === 'arterial' || r.cls === 'street') for (const e of ['a', 'b']) if (!r.ends[e]) r.ends[e] = { bl: 1 };
}
/** 격자 — 교차로 NX × NY, 블록 B, 바깥으로 170 m 출입로 */
function tplGrid(o) {
  const map = newMap(), NX = clamp(o.NX | 0 || 4, 2, 8), NY = clamp(o.NY | 0 || 4, 2, 8), B = clamp(+o.B || 140, 70, 300), n = clamp(o.lanes | 0 || 2, 1, 3);
  const id = [];
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) id.push(addNode(map, i * B, j * B).id);
  const at = (i, j) => id[j * NX + i];
  const cls = n === 3 ? 'arterial' : 'street';
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    if (i + 1 < NX) addRoadRaw(map, at(i, j), at(i + 1, j), { cls, lanes: [n, n] });
    if (j + 1 < NY) addRoadRaw(map, at(i, j), at(i, j + 1), { cls, lanes: [n, n] });
  }
  const st = 170;
  for (let i = 0; i < NX; i++) { addRoadRaw(map, addNode(map, i * B, -st).id, at(i, 0), { cls, lanes: [n, n] }); addRoadRaw(map, at(i, NY - 1), addNode(map, i * B, (NY - 1) * B + st).id, { cls, lanes: [n, n] }); }
  for (let j = 0; j < NY; j++) { addRoadRaw(map, addNode(map, -st, j * B).id, at(0, j), { cls, lanes: [n, n] }); addRoadRaw(map, at(NX - 1, j), addNode(map, (NX - 1) * B + st, j * B).id, { cls, lanes: [n, n] }); }
  leftBays(map);
  map.name = `격자 ${NX}×${NY}`;
  return map;
}
/** 유기형 — 고리 두 겹 · 휘어진 방사로 · 갈래가 셋 · 다섯인 교차로 */
function tplOrganic(o) {
  const map = newMap(), rng = new RNG('org:' + (o.seed | 0));
  const ring = (r, k, a0, jit) => Array.from({ length: k }, (_, i) => { const a = a0 + i * TAU / k + rng.range(-jit, jit); return { a, n: addNode(map, Math.cos(a) * r * rng.range(0.94, 1.06), Math.sin(a) * r * rng.range(0.94, 1.06)) }; });
  const arcRoad = (p, q, r, opts) => {       // 고리 위 두 점을 원호처럼 잇는다
    let da = q.a - p.a; if (da < 0) da += TAU;
    const k = 4 / 3 * Math.tan(da / 4) * r;
    const c1 = [p.n.x - Math.sin(p.a) * k, p.n.y + Math.cos(p.a) * k], c2 = [q.n.x + Math.sin(q.a) * k, q.n.y - Math.cos(q.a) * k];
    return addRoadRaw(map, p.n.id, q.n.id, Object.assign({ c1, c2 }, opts));
  };
  const wig = (a, b, amt, opts) => {        // 살짝 S 자로 휜 길
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L, w1 = rng.range(-amt, amt), w2 = rng.range(-amt, amt);
    return addRoadRaw(map, a.id, b.id, Object.assign({ c1: [a.x + dx / 3 + nx * w1, a.y + dy / 3 + ny * w1], c2: [a.x + dx * 2 / 3 + nx * w2, a.y + dy * 2 / 3 + ny * w2] }, opts));
  };
  const C = addNode(map, rng.range(-10, 10), rng.range(-10, 10));
  const R1 = 190, R2 = 460;
  const r1 = ring(R1, 6, rng.range(0, 1), 0.12), r2 = ring(R2, 9, rng.range(0, 1), 0.08);
  for (let i = 0; i < r1.length; i++) arcRoad(r1[i], r1[(i + 1) % r1.length], R1, { cls: 'street', lanes: [2, 2] });
  for (let i = 0; i < r2.length; i++) arcRoad(r2[i], r2[(i + 1) % r2.length], R2, { cls: 'arterial', lanes: [2, 2] });
  for (let i = 0; i < r1.length; i += 2) wig(C, r1[i].n, 14, { cls: 'street', lanes: [2, 2] });
  // 안 고리 → 바깥 고리: 각이 가장 가까운 점으로 (겹치지 않게 한 번씩)
  const usedOut = new Set();
  for (const p of r1) {
    let best = null, bd = Infinity;
    for (const q of r2) { if (usedOut.has(q)) continue; const d = Math.abs(wrapPi(q.a - p.a)); if (d < bd) { bd = d; best = q; } }
    usedOut.add(best);
    wig(p.n, best.n, 28, { cls: 'arterial', lanes: [2, 2] });
  }
  // 바깥 고리 → 도시 밖 (여섯 곳)
  const outs = r2.slice().sort((p, q) => p.a - q.a).filter((_, i) => i % 3 !== 2);
  for (const q of outs) {
    const a = q.a + rng.range(-0.15, 0.15), g = addNode(map, Math.cos(a) * 820, Math.sin(a) * 820);
    wig(q.n, g, 30, { cls: 'arterial', lanes: [2, 2] });
  }
  // 고리 사이 이면도로 — 바깥 고리 남은 점에서 안쪽으로
  for (const q of r2) {
    if (usedOut.has(q)) continue;
    const a = q.a, m = addNode(map, Math.cos(a) * (R1 + R2) / 2, Math.sin(a) * (R1 + R2) / 2);
    wig(q.n, m, 10, { cls: 'local', lanes: [1, 1] });
    // 가까운 방사로 쪽으로 이어 막다른 길을 없앤다
    let best = null, bd = Infinity;
    for (const p of r1) { const d = Math.abs(wrapPi(p.a - a)); if (d < bd) { bd = d; best = p; } }
    wig(m, best.n, 10, { cls: 'local', lanes: [1, 1] });
  }
  map.name = '유기형 도시';
  // 겹친 곳 정리 — 견본이 만든 도로끼리도 같은 높이로 만나면 교차로로
  for (const r of map.roads.slice()) if (mapRoad(map, r.id)) autoSplit(map, r.id);
  leftBays(map);
  return map;
}
/** 고속도로 도시 — 격자 위를 지나는 고가 고속도로 · 다이아몬드 나들목 · 지하차도 · 고가차도 */
function tplHighway(o) {
  const map = newMap();
  const xs = [0, 170, 340, 510, 680], ys = [0, 170, 520], yH = 345;
  const id = {};
  for (const x of xs) for (const y of ys) id[x + ',' + y] = addNode(map, x, y).id;
  const N = (x, y) => id[x + ',' + y];
  // 동서 — 가운데 줄 왼쪽은 지하차도(170 의 남북 도로 밑으로), 위 줄 오른쪽은 고가차도(510 위로)
  const E = (x0, x1, y, opts) => addRoadRaw(map, N(x0, y), N(x1, y), Object.assign({ cls: 'street', lanes: [2, 2] }, opts));
  for (let i = 0; i < xs.length - 1; i++) E(xs[i], xs[i + 1], 0);
  E(0, 340, 170, { level: 'tunnel' }); E(340, 510, 170); E(510, 680, 170);
  E(0, 170, 520); E(170, 340, 520); E(340, 680, 520, { level: 'bridge' });
  // 남북 — 340 은 간선(왕복 6차로), 나들목 연결로 끝 교차로를 지난다
  const tS = addNode(map, 340, yH - 80), tN = addNode(map, 340, yH + 80);
  for (const x of xs) {
    const cls = x === 340 ? 'arterial' : 'street', ln = x === 340 ? [3, 3] : [2, 2];
    if (x === 170) { addRoadRaw(map, N(x, 0), N(x, 520), { cls, lanes: ln }); continue; }   // 지하차도 위를 지난다
    if (x === 510) { addRoadRaw(map, N(x, 0), N(x, 170), { cls, lanes: ln }); addRoadRaw(map, N(x, 170), N(x, 520), { cls, lanes: ln }); continue; }
    if (x === 340) {
      addRoadRaw(map, N(x, 0), N(x, 170), { cls, lanes: ln }); addRoadRaw(map, N(x, 170), tS.id, { cls, lanes: ln });
      addRoadRaw(map, tS.id, tN.id, { cls, lanes: ln }); addRoadRaw(map, tN.id, N(x, 520), { cls, lanes: ln });
      continue;
    }
    addRoadRaw(map, N(x, 0), N(x, 170), { cls, lanes: ln }); addRoadRaw(map, N(x, 170), N(x, 520), { cls, lanes: ln });
  }
  // 도시 밖 출입로
  const st = 170;
  for (const x of xs) { addRoadRaw(map, addNode(map, x, -st).id, N(x, 0), { cls: x === 340 ? 'arterial' : 'street', lanes: x === 340 ? [3, 3] : [2, 2] }); addRoadRaw(map, N(x, 520), addNode(map, x, 520 + st).id, { cls: x === 340 ? 'arterial' : 'street', lanes: x === 340 ? [3, 3] : [2, 2] }); }
  for (const y of ys) { addRoadRaw(map, addNode(map, -st, y).id, N(0, y), { cls: 'street', lanes: [2, 2] }); addRoadRaw(map, N(680, y), addNode(map, 680 + st, y).id, { cls: 'street', lanes: [2, 2] }); }
  // 고속도로 — 양 끝은 지상에서 올라와 도시 위를 고가로 지난다
  const gW = addNode(map, -950, yH), gE = addNode(map, 1630, yH);
  const n1 = addNode(map, 40, yH, 'bridge'), n2 = addNode(map, 640, yH, 'bridge');
  const hw = { cls: 'highway', lanes: [3, 3] };
  addRoadRaw(map, gW.id, n1.id, hw); addRoadRaw(map, n1.id, n2.id, Object.assign({ level: 'bridge' }, hw)); addRoadRaw(map, n2.id, gE.id, hw);
  // 나들목 — 동쪽 방향(남쪽 램프), 서쪽 방향(북쪽 램프)
  const rp = { cls: 'ramp', lanes: [1, 0], level: 'bridge' };      // 고가 높이를 지키다 끝에서 내려온다 (남북 도로 위를 지난다)
  addRoadRaw(map, n1.id, tS.id, Object.assign({ c1: [n1.x + 150, yH - 14], c2: [tS.x - 110, tS.y + 8] }, rp));     // 동 → 나가는 길
  addRoadRaw(map, tS.id, n2.id, Object.assign({ c1: [tS.x + 110, tS.y + 8], c2: [n2.x - 150, yH - 14] }, rp));     // 동 ← 들어가는 길
  addRoadRaw(map, n2.id, tN.id, Object.assign({ c1: [n2.x - 150, yH + 14], c2: [tN.x + 110, tN.y - 8] }, rp));     // 서 → 나가는 길
  addRoadRaw(map, tN.id, n1.id, Object.assign({ c1: [tN.x - 110, tN.y - 8], c2: [n1.x + 150, yH + 14] }, rp));     // 서 ← 들어가는 길
  leftBays(map);
  // 지하차도 · 고가차도가 건너뛴 노드는 지운다
  map.nodes = map.nodes.filter((n) => map.roads.some((r) => r.a === n.id || r.b === n.id));
  map.name = '고속도로가 지나는 도시';
  return map;
}

/* ---------- 대도시 ---------- */
/** 물 · 공원 안인가 — areas: [{ kind: 'river', pts: [[x, y] …], w }, { kind: 'park', pts: 다각형 }] */
function inArea(areas, x, y, m, kind) {
  for (const a of areas || []) {
    if (kind && a.kind !== kind) continue;
    if (a.kind === 'river') {
      for (let i = 0; i + 1 < a.pts.length; i++) {
        const p = a.pts[i], q = a.pts[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], t = clamp(((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy), 0, 1);
        if (Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t) < a.w / 2 + m) return true;
      }
    } else {
      let c = false; const P = a.pts;
      for (let i = 0, k = P.length - 1; i < P.length; k = i++) {
        if ((P[i][1] > y) !== (P[k][1] > y) && x < (P[k][0] - P[i][0]) * (y - P[i][1]) / (P[k][1] - P[i][1]) + P[i][0]) c = !c;
        if (m > 0) { const dx = P[i][0] - P[k][0], dy = P[i][1] - P[k][1], t = clamp(((x - P[k][0]) * dx + (y - P[k][1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); if (Math.hypot(x - P[k][0] - dx * t, y - P[k][1] - dy * t) < m) return true; }
      }
      if (c) return true;
    }
  }
  return false;
}
/** 긴 곡선들을 겹쳐 그린 그림 → 노드와 도로. 곡선은 { cls, f(t) → [x, y], t0, t1, keep(x, y), gate } — 만나는 점마다 노드를 두고
    사이를 그 자리의 접선으로 휜 베지어로 잇는다. 막다른 토막 · 너무 짧은 토막 · 비스듬히 스치는 이면도로는 뺀다 */
function weave(map, curves, lnOf) {
  const RANK = { local: 0, street: 1, arterial: 2 }, cell = 60, grid = new Map(), segs = [];
  curves.forEach((c, ci) => {
    c.P = []; c.cuts = [];
    let run = null;
    const n = Math.ceil(Math.abs(c.t1 - c.t0) / c.dt);
    for (let i = 0; i <= n; i++) {
      const p = c.f(c.t0 + (c.t1 - c.t0) * i / n);
      if (c.keep && !c.keep(p[0], p[1])) { run = null; continue; }
      if (!run) c.P.push(run = []);
      run.push(p);
    }
    c.P.forEach((q, i) => { q.full = i === c.P.length - 1 && run === q; });      // 끝까지 간 토막만 도시 밖으로 이어진다
    c.P = c.P.filter((q) => q.length > 3);
    c.P.forEach((q, ri) => { let s = 0; q.S = [0]; for (let i = 1; i < q.length; i++) q.S.push(s += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])); q.cuts = []; });
    c.P.forEach((q, ri) => { for (let i = 0; i + 1 < q.length; i++) { const g = { ci, q, i, a: q[i], b: q[i + 1] }; segs.push(g); const k = Math.floor((g.a[0] + g.b[0]) / 2 / cell) + ',' + Math.floor((g.a[1] + g.b[1]) / 2 / cell); (grid.get(k) || grid.set(k, []).get(k)).push(g); } });
  });
  // 만나는 점
  const pts = [];
  for (const g of segs) {
    const kx = Math.floor((g.a[0] + g.b[0]) / 2 / cell), ky = Math.floor((g.a[1] + g.b[1]) / 2 / cell);
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const h of grid.get((kx + a) + ',' + (ky + b)) || []) {
      if (h.ci <= g.ci) continue;
      const r = segX(g.a[0], g.a[1], g.b[0], g.b[1], h.a[0], h.a[1], h.b[0], h.b[1]); if (!r) continue;
      pts.push({ x: g.a[0] + (g.b[0] - g.a[0]) * r[0], y: g.a[1] + (g.b[1] - g.a[1]) * r[0], at: [[g.q, g.q.S[g.i] + (g.q.S[g.i + 1] - g.q.S[g.i]) * r[0]], [h.q, h.q.S[h.i] + (h.q.S[h.i + 1] - h.q.S[h.i]) * r[1]]], rk: RANK[curves[g.ci].cls] + RANK[curves[h.ci].cls] });
    }
  }
  // 가까운 점은 하나로 (38 m) — 큰 길의 점을 남긴다
  pts.sort((a, b) => b.rk - a.rk);
  const nodes = [];
  for (const p of pts) {
    let n = nodes.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 38);
    if (!n) nodes.push(n = { x: p.x, y: p.y, rk: p.rk });
    for (const [q, s] of p.at) q.cuts.push({ s, n });
  }
  const E = [];
  for (const c of curves) for (const q of c.P) {
    if (c.gate && q.full) for (const s of c.gate === 2 ? [0, q.S[q.length - 1]] : [q.S[q.length - 1]]) { const p = s ? q[q.length - 1] : q[0], n = { x: p[0], y: p[1], gate: true }; nodes.push(n); q.cuts.push({ s, n }); }
    q.cuts.sort((a, b) => a.s - b.s);
    const dir = (s) => { let i = 0; while (i < q.length - 2 && q.S[i + 1] < s) i++; const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
    const add = (A, B) => {
      if (A.n === B.n) return null;
      const k = E.findIndex((e) => (e.a === A.n && e.b === B.n) || (e.a === B.n && e.b === A.n)), pr = (z) => z.pr || RANK[z.cls];
      if (k >= 0) { if (pr(E[k].c) >= pr(c)) return null; E.splice(k, 1); }        // 같은 두 점을 잇는 길이 둘이면 큰 길을 남긴다
      const e = { a: A.n, b: B.n, da: dir(A.s), db: dir(B.s), L: B.s - A.s, cls: c.cls, c }; E.push(e); return e;
    };
    for (let i = 0; i + 1 < q.cuts.length; i++) add(q.cuts[i], q.cuts[i + 1]);
    if (c.ring && q.cuts.length > 2 && c.P.length === 1) { const A = q.cuts[q.cuts.length - 1], B = q.cuts[0], T = q.S[q.length - 1]; const e = add(A, { s: B.s + T, n: B.n }); if (e) e.db = dir(B.s); }
  }
  // 다듬기 — 스치는 각 · 짧은 토막 · 막다른 끝
  const ctl = (e) => { const d = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), k = Math.min(e.L, d * 1.3) / 3; return [[e.a.x + e.da[0] * k, e.a.y + e.da[1] * k], [e.b.x - e.db[0] * k, e.b.y - e.db[1] * k]]; };
  const out = (e, n) => { const c = ctl(e), p = e.a === n ? c[0] : c[1]; return Math.atan2(p[1] - n.y, p[0] - n.x); };
  const rk = (e) => e.c.pr || RANK[e.cls], neg = (v) => [-v[0], -v[1]];
  const around = () => { const at = new Map(); for (const e of E) for (const n of [e.a, e.b]) (at.get(n) || at.set(n, []).get(n)).push(e); return at; };
  const heal = () => {                 // 두 갈래만 남은 점은 지우고 곧게 이어지는 두 토막을 하나로
    for (let again = true; again;) {
      again = false;
      for (const [n, es] of around()) {
        if (es.length !== 2 || n.gate || es[0].cls !== es[1].cls || es[0].L + es[1].L > 700) continue;
        const [e, h] = es, far = (q) => (q.a === n ? q.b : q.a); if (far(e) === far(h) || Math.abs(Math.abs(wrapPi(out(e, n) - out(h, n))) - Math.PI) > 0.5) continue;
        const f = {}; if (e['fix' + (e.a !== n)]) f.fixtrue = true; if (h['fix' + (h.a !== n)]) f.fixfalse = true;
        E.splice(E.indexOf(e), 1); E.splice(E.indexOf(h), 1);
        E.push(Object.assign({ a: far(e), b: far(h), da: e.a === n ? neg(e.db) : e.da, db: h.a === n ? h.db : neg(h.da), L: e.L + h.L, cls: e.cls, c: e.c }, f)); again = true; break;
      }
    }
  };
  for (let pass = 0; pass < 30; pass++) {
    heal();
    let again = false;
    const at = around(), kill = new Set(), far = (e, n) => (e.a === n ? e.b : e.a);
    const weakest = (n, not) => at.get(n).filter((q) => q !== not && !kill.has(q)).sort((p, q) => rk(p) - rk(q) || p.L - q.L)[0];
    for (const [n, es] of at) {
      if (es.length === 1 && !n.gate) { kill.add(es[0]); continue; }
      for (let i = 0; i < es.length; i++) for (let k = i + 1; k < es.length; k++) {
        if (kill.has(es[i]) || kill.has(es[k])) continue;
        const ang = wrapPi(out(es[i], n) - out(es[k], n));
        if (Math.abs(ang) >= 0.82) continue;
        const i2 = rk(es[i]) !== rk(es[k]) ? rk(es[i]) < rk(es[k]) : es[i].L < es[k].L, e = i2 ? es[i] : es[k], o = i2 ? es[k] : es[i];
        if (e['fix' + (e.a === n)] || es.some((q) => q !== e && q.c === e.c)) { kill.add(e); continue; }
        // 여기서 끝나는 길이면 끝을 휘어 직각으로 붙인다 — 비스듬히 스치는 고리와 강변도로가 만나는 자리
        if (e.L <= 150) { const w = weakest(far(e, n), e); if (w && rk(w) < rk(e) && at.get(far(e, n)).length > 2) { kill.add(w); continue; } kill.add(e); continue; }
        const w = out(o, n) + (i2 ? Math.sign(ang) : -Math.sign(ang)) * 1.45, v = [Math.cos(w), Math.sin(w)];
        if (e.a === n) e.da = v; else e.db = neg(v);
        e['fix' + (e.a === n)] = true; again = true;
      }
      if (es.length > 5) { const w = weakest(n); if (w && es.filter((e) => !kill.has(e)).length > 5) kill.add(w); }
    }
    for (const e of E) {
      if (kill.has(e) || e.a.gate || e.b.gate) continue;
      const d = Math.hypot(e.a.x - e.b.x, e.a.y - e.b.y);
      if (rk(e) < 2 && d < 75) kill.add(e);
      else if (rk(e) >= 2 && d < 100) {          // 간선이 너무 짧게 끊기면 그 끝의 작은 길을 뺀다 (두 교차로의 정지선이 겹친다)
        const w = [e.a, e.b].map((n) => weakest(n, e)).filter((q) => q && rk(q) < 2)[0]; if (w) kill.add(w);
      }
    }
    if (!kill.size && !again) break;
    for (let i = E.length - 1; i >= 0; i--) if (kill.has(E[i])) E.splice(i, 1);
  }
  heal();
  const id = new Map(), nid = (n) => { if (!id.has(n)) { const m = addNode(map, n.x, n.y); if (n.gate) m.gate = true; id.set(n, m.id); } return id.get(n); };
  for (const e of E) { const [c1, c2] = ctl(e); addRoadRaw(map, nid(e.a), nid(e.b), { cls: e.cls, lanes: lnOf(e.cls), c1: c1.map(Math.round), c2: c2.map(Math.round) }); }
}
/** 대도시 — 강을 사이에 둔 두 도심. 북쪽은 고리와 방사로가 겹겹인 옛 도심, 남쪽은 강을 따라 휜 새 시가지. 강 남쪽 기슭을 따라
    고가 고속도로가, 남북으로는 지하 고속도로가 지나고 나들목이 셋씩 있다. 다리 다섯, 공원 넷.
    ★ 고속도로가 땅으로 내려오는 곳은 도시 밖(경계 넘어)에 둔다 — 안에서 내려오면 길과 같은 높이로 엇갈린다. */
function tplMetro(o) {
  const map = newMap(), rng = new RNG('metro:' + (o.seed | 0));
  const lnOf = (c) => (c === 'arterial' ? [3, 3] : c === 'street' ? [2, 2] : [1, 1]);
  const ph = rng.range(-0.25, 0.25), RY = (x) => 150 * Math.sin(x / 1050 + ph) + 90 * Math.sin(x / 560 + 1.1 + ph);
  const C = [-150, RY(-150) + 1290];                          // 북쪽 도심
  const WX = (x, d) => x + 115 * Math.sin(d / 640 + x / 1000 + ph) + x * d * 0.00002;     // 남북으로 뻗는 길이 굽는 모양
  const W2 = 2500, river = { kind: 'river', w: 230, pts: [] };
  for (let x = -5200; x <= 5200; x += 100) river.pts.push([x, Math.round(RY(x))]);
  const parkAt = (cx, cy, r, k) => ({ kind: 'park', pts: Array.from({ length: 14 }, (_, i) => { const a = i / 14 * TAU, q = r * (1 + 0.22 * Math.sin(a * 2 + k) + 0.1 * Math.sin(a * 3 + k * 2)); return [Math.round(cx + Math.cos(a) * q), Math.round(cy + Math.sin(a) * q * 0.8)]; }) });
  const parks = [parkAt(C[0] - 1120, C[1] + 620, 330, rng.range(0, 6)), parkAt(C[0] + 640, C[1] + 1330, 270, rng.range(0, 6)), parkAt(-1500, RY(-1500) - 1500, 300, rng.range(0, 6)), parkAt(1900, RY(1900) - 1900, 280, rng.range(0, 6)), parkAt(C[0], C[1], 105, 1)];
  map.areas = [river].concat(parks);
  map.cores = [{ x: C[0], y: C[1], r: 1250, h: 80 }, { x: 300, y: RY(300) - 1200, r: 1300, h: 95 }];
  const park = (x, y) => inArea(parks, x, y, 12);
  const north = (x, y) => y > RY(x) + 185, curves = [];
  const add = (c) => curves.push(Object.assign({ dt: 12 }, c));
  // 북쪽 — 고리 (반지름이 방향마다 조금씩 달라 동그라미가 아니다) · 방사로
  const rr = (r, a) => r * (1 + (0.055 * Math.sin(2 * a + 0.8 + ph) + 0.04 * Math.sin(3 * a + 2)) * clamp(r / 900, 0.3, 1)), pol = (r, a) => [C[0] + Math.cos(a) * rr(r, a), C[1] + Math.sin(a) * rr(r, a)];
  const RING = [[190, 'street'], [420, 'local'], [640, 'arterial'], [850, 'local'], [1060, 'street'], [1270, 'local'], [1480, 'arterial'], [1690, 'local'], [1900, 'street'], [2110, 'local'], [2330, 'arterial']];
  for (const [r, cls] of RING) add({ cls, ring: true, pr: cls === 'arterial' ? 2.5 : 0, t0: 0, t1: TAU, dt: 12 / r, f: (a) => pol(r, a), keep: (x, y) => north(x, y) && (cls === 'arterial' || !park(x, y)) });
  const NR = 12;
  for (let k = 0; k < NR * 4; k++) {
    const a0 = (k / (NR * 4)) * TAU + 0.06, bend = 0.1 * Math.sin(k * 1.7 + ph), main = k % 8 === 0, mid = k % 4 === 0, half = k % 2 === 0;
    const r0 = mid ? 190 : half ? 640 : 1480, cls = main ? 'arterial' : mid ? 'street' : 'local';
    add({ cls, t0: r0 - 6, t1: main ? 2590 : 2336, f: (r) => pol(r, a0 + bend * (r - 190) / 2000), gate: main ? 1 : 0, keep: (x, y) => north(x, y) && (cls === 'arterial' || !park(x, y)) });
  }
  // 강가 — 북쪽 강변도로는 간선, 남쪽은 일반
  add({ cls: 'arterial', pr: 4, t0: -W2 - 200, t1: W2 + 200, f: (x) => [x, RY(x) + 215], gate: 2 });
  // 남쪽 — 강을 따라 휜 가로 · 굽은 세로
  const DROW = [[640, 'arterial'], [860, 'local'], [1080, 'street'], [1300, 'local'], [1530, 'arterial'], [1760, 'local'], [1990, 'street'], [2220, 'local'], [2460, 'arterial'], [2680, 'local']];
  const SY = (x, d) => RY(x) * Math.exp(-(d - 420) / 1500) - d + 105 * Math.sin(x / 820 + d / 760 + ph);
  for (const [d, cls] of DROW) add({ cls, pr: cls === 'arterial' ? 3 : 0, t0: -W2 - (cls === 'arterial' ? 260 : 0), t1: W2 + (cls === 'arterial' ? 260 : 0), f: (x) => [WX(x, d), SY(x, d)], gate: cls === 'arterial' ? 2 : 0, keep: (x, y) => cls === 'arterial' || !park(x, y) });
  const xT = 1010;                                             // 지하 고속도로 줄 — 세로 길과 같은 모양으로 굽는다
  const COL = [[-2480, 'street'], [-2260, 'local'], [-2030, 'arterial'], [-1800, 'local'], [-1570, 'street'], [-1340, 'local'], [-1110, 'arterial'], [-880, 'local'], [-650, 'street'], [-420, 'local'], [-190, 'arterial'], [50, 'local'], [290, 'street'], [530, 'local'], [770, 'arterial'], [1260, 'street'], [1480, 'local'], [1700, 'arterial'], [1930, 'local'], [2170, 'street'], [2440, 'local']];
  for (const [x, cls] of COL) {
    const br = cls === 'arterial';
    add({ cls, pr: br ? 3 : 0, t0: br ? -222 : 632, t1: br ? 2920 : 2686, f: (d) => (d < 420 ? [WX(x, 420) + (WX(x, 430) - WX(x, 420)) * (d - 420) / 10, RY(WX(x, 420)) - d] : [WX(x, d), SY(x, d)]), gate: br ? 1 : 0, keep: (px, py) => br || !park(px, py) });
  }
  weave(map, curves, lnOf);
  // 이면도로를 군데군데 빼 블록 크기를 흩는다 (끊기지 않게 — 두 끝이 세 갈래 넘는 것만)
  const deg = new Map(); for (const r of map.roads) for (const n of [r.a, r.b]) deg.set(n, (deg.get(n) || 0) + 1);
  for (const r of map.roads.slice()) if (r.cls === 'local' && deg.get(r.a) > 3 && deg.get(r.b) > 3 && rng.chance(0.1)) { map.roads.splice(map.roads.indexOf(r), 1); deg.set(r.a, deg.get(r.a) - 1); deg.set(r.b, deg.get(r.b) - 1); }

  // 고속도로 — 곡선 위에 나들목 자리를 정해 마디를 두고, 간선과 만나는 곳에 다이아몬드 나들목
  const along = (f, t) => { const p = f(t), q = f(t + 1), L = Math.hypot(q[0] - p[0], q[1] - p[1]); return { p, d: [(q[0] - p[0]) / L, (q[1] - p[1]) / L] }; };
  const express = (f, t0, tIn0, icT, tIn1, t1, level, prefer) => {
    const nodes = [{ t: t0, lv: 'ground' }, { t: tIn0, lv: level }], ics = [];
    for (const [a, b] of icT) {                                // [a, b] 사이에서 간선과 직각에 가깝게 만나는 자리
      let best = null;
      for (const r of map.roads) {
        if (r.cls !== 'arterial') continue;
        const g = shapeOf(map, r); if (g.L < 200) continue;
        for (let t = a; t < b; t += 8) {
          const { p, d } = along(f, t);
          for (let i = 0; i < g.n; i += 3) if (Math.hypot(g.x[i] - p[0], g.y[i] - p[1]) < 6) {
            const x = Math.abs(Math.sin(g.h[i]) * d[0] - Math.cos(g.h[i]) * d[1]), room = Math.min(i, g.n - i) * g.step, sc = x * 2 + Math.min(1, room / 240);
            if (x > 0.93 && (!best || sc > best.sc)) best = { sc, t, r, x: g.x[i], y: g.y[i], s: i * g.step };
          }
        }
      }
      if (best) ics.push(best);
    }
    for (const c of ics) {
      const { d } = along(f, c.t), rt = [d[1], -d[0]];
      // 연결로가 쓰는 땅의 길을 치운다 — 만나는 간선만 남긴다
      const inZ = (x, y) => { const u = (x - c.x) * d[0] + (y - c.y) * d[1], v = Math.abs((x - c.x) * rt[0] + (y - c.y) * rt[1]); return Math.abs(u) < 205 && v < 135; };
      for (const r of map.roads.slice()) { if (r === c.r || r.cls === 'highway' || r.cls === 'ramp') continue; const g = shapeOf(map, r); let cross = r.cls === 'arterial', in_ = false; for (let i = 0; i < g.n; i += 5) if (inZ(g.x[i], g.y[i])) { in_ = true; if (Math.abs((g.x[i] - c.x) * d[0] + (g.y[i] - c.y) * d[1]) > 60) cross = false; } if (in_ && !cross) deleteRoad(map, r.id); }
      healTwo(map, (n) => inZ(n.x, n.y));
      const ar = map.roads.filter((r) => r.cls === 'arterial'); let hit = null, bd = 9;
      for (const r of ar) { const g = shapeOf(map, r); for (let i = 0; i < g.n; i++) { const q = Math.hypot(g.x[i] - c.x, g.y[i] - c.y); if (q < bd) { bd = q; hit = { r, s: i * g.step, L: g.L }; } } }
      if (!hit || hit.s < 130 || hit.s > hit.L - 130) continue;
      const M1 = splitRoad(map, hit.r.id, hit.s - 100), r2 = map.roads[map.roads.length - 1], M2 = splitRoad(map, r2.id, 200);
      const side = (n) => (n.x - c.x) * rt[0] + (n.y - c.y) * rt[1], tR = side(M1) > 0 ? M1 : M2, tL = tR === M1 ? M2 : M1;
      nodes.push({ t: c.t - 180, lv: level, ic: c, tR, tL }, { t: c.t + 180, lv: level });
    }
    nodes.push({ t: tIn1, lv: level }, { t: t1, lv: 'ground' }); nodes.sort((a, b) => a.t - b.t);
    for (const n of nodes) { const { p, d } = along(f, n.t); n.d = d; n.n = addNode(map, p[0], p[1], n.lv); }
    const hw = { cls: 'highway', lanes: [3, 3] };
    for (let i = 0; i + 1 < nodes.length; i++) {
      const a = nodes[i], b = nodes[i + 1], k = Math.hypot(b.n.x - a.n.x, b.n.y - a.n.y) / 3;
      addRoadRaw(map, a.n.id, b.n.id, Object.assign({ level: a.lv === 'ground' || b.lv === 'ground' ? 'ground' : level, c1: [a.n.x + a.d[0] * k, a.n.y + a.d[1] * k], c2: [b.n.x - b.d[0] * k, b.n.y - b.d[1] * k] }, hw));
      if (!a.ic) continue;
      // 연결로 넷 — 진행 방향 오른쪽으로 나가고 오른쪽에서 붙는다
      const rp = { cls: 'ramp', lanes: [1, 0], level }, off = (n, u, v, w) => [n.x + w[0] * u + w[1] * v, n.y + w[1] * u - w[0] * v], dm = along(f, a.ic.t).d;
      const n1 = a.n, n2 = b.n, d1 = a.d, d2 = b.d, tR = a.tR, tL = a.tL;
      addRoadRaw(map, n1.id, tR.id, Object.assign({ c1: off(n1, 90, 8, d1), c2: off(tR, -40, -6, dm) }, rp));
      addRoadRaw(map, tR.id, n2.id, Object.assign({ c1: off(tR, 40, -6, dm), c2: off(n2, -90, 8, d2) }, rp));
      addRoadRaw(map, n2.id, tL.id, Object.assign({ c1: off(n2, -90, -8, d2), c2: off(tL, 40, 6, dm) }, rp));
      addRoadRaw(map, tL.id, n1.id, Object.assign({ c1: off(tL, -40, 6, dm), c2: off(n1, 90, -8, d1) }, rp));
    }
    return nodes.filter((n) => n.ic).length;
  };
  // 강 남쪽 기슭의 고가 (서 → 동) · 남북 지하 (남 → 북)
  express((x) => [x, RY(x) - 420], -4300, -2800, [[-1900, -700], [-600, 500], [1300, 2100]], 2800, 4300, 'bridge');
  const TX = (y) => { const d = clamp(-y, -400, 3400); return WX(xT, d) + 40 * Math.sin(y / 900); };
  express((y) => [TX(y), y], -4600, -3150, [[-2750, -2150], [-1850, -1300], [700, 2600]], C[1] + 2600, C[1] + 4000, 'tunnel');
  // 강을 건너는 간선은 다리로
  for (const r of map.roads) if (r.cls === 'arterial' && r.level === 'ground') { const g = shapeOf(map, r); let w = 0; for (let i = 0; i < g.n; i += 4) if (inArea([river], g.x[i], g.y[i], 0)) w++; if (w > 12) r.level = 'bridge'; }
  leftBays(map);
  dropLone(map, map.nodes.map((n) => n.id));
  map.name = '대도시';
  return map;
}
/** 두 갈래만 남은 노드를 지우고 두 도로를 하나로 (같은 종류 · 곧게 이어질 때) */
function healTwo(map, at) {
  for (const n of map.nodes.slice()) {
    if (!at(n)) continue;
    const rs = map.roads.filter((r) => r.a === n.id || r.b === n.id); if (rs.length !== 2 || rs[0].cls !== rs[1].cls) continue;
    const [e, h] = rs, far = (r) => (r.a === n.id ? r.b : r.a), cE = roadCtl(mapNode(map, e.a), mapNode(map, e.b), e), cH = roadCtl(mapNode(map, h.a), mapNode(map, h.b), h);
    if (far(e) === far(h)) continue;
    const A = mapNode(map, far(e)), B = mapNode(map, far(h)), pa = e.a === n.id ? cE[2] : cE[1], pb = h.a === n.id ? cH[2] : cH[1], L = shapeOf(map, e).L + shapeOf(map, h).L;
    const out = (P, p) => { const d = Math.hypot(p[0] - P.x, p[1] - P.y) || 1; return [P.x + (p[0] - P.x) / d * L / 3, P.y + (p[1] - P.y) / d * L / 3]; };
    map.roads.splice(map.roads.indexOf(e), 1); map.roads.splice(map.roads.indexOf(h), 1);
    addRoadRaw(map, A.id, B.id, { cls: e.cls, lanes: e.lanes, c1: out(A, pa), c2: out(B, pb) });
    dropLone(map, [n.id]);
  }
}

/* ---------- 건물 채우기 ---------- */
/** 길가를 따라 빈 땅에 건물을 놓는다 (도로 · 다른 건물과 겹치지 않게) — 놓은 수 */
function autofill(map, seed, density) {
  const rng = new RNG('fill:' + (seed | 0)), dens = density == null ? 1 : density;
  const net = compileNet(map);
  // 도로 표본 — 반폭 + 보도로 막는 땅
  const cell = 40, grid = new Map(), key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  const add = (o, x, y) => { const k = key(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); };
  for (const R of net.roads) {
    const hw = roadHalf(R) + R.cl.sw + (R.cl.fast ? 6 : 0.8);
    for (let i = 0; i < R.g.n; i += 3) if (R.g.z[i] > -5 || i % 9 === 0) add({ x: R.g.x[i], y: R.g.y[i], r: R.g.z[i] < -5 ? 4 : hw }, R.g.x[i], R.g.y[i]);
  }
  for (const N of net.nodes) add({ x: N.x, y: N.y, r: Math.max(0, ...N.legs.map((l) => l.sb)) + 4 }, N.x, N.y);
  // 건물도 칸으로 — 하나씩 견주면 대도시(건물 8 천)에서 n² 였다
  const bgrid = new Map(), bput = (q) => { const k = key(q.b.x, q.b.y); if (!bgrid.has(k)) bgrid.set(k, []); bgrid.get(k).push(q); };
  const blds = map.blds.map((b) => ({ b, P: bldCorners(b) }));
  for (const q of blds) bput(q);
  const near = (x, y, rad) => {
    const out = [];
    for (let i = Math.floor((x - rad) / cell); i <= Math.floor((x + rad) / cell); i++) for (let j = Math.floor((y - rad) / cell); j <= Math.floor((y + rad) / cell); j++) { const a = grid.get(i + ',' + j); if (a) out.push(...a); }
    return out;
  };
  const fits = (b) => {
    const P = bldCorners(b), rad = Math.hypot(b.w, b.d) / 2;
    if (map.areas && inArea(map.areas, b.x, b.y, rad * 0.8 + 4)) return false;       // 강 · 공원에는 짓지 않는다
    for (const o of near(b.x, b.y, rad + 40)) if (distRect(o.x, o.y, b) < o.r) return false;
    for (let i = Math.floor((b.x - 80) / cell); i <= Math.floor((b.x + 80) / cell); i++) for (let j = Math.floor((b.y - 80) / cell); j <= Math.floor((b.y + 80) / cell); j++) {
      const a = bgrid.get(i + ',' + j); if (!a) continue;
      for (const q of a) if (Math.hypot(q.b.x - b.x, q.b.y - b.y) < rad + Math.hypot(q.b.w, q.b.d) / 2 + 2 && rectsHit(P, q.P, 2)) return false;
    }
    return true;
  };
  // 도시 가운데 · 크기 (건물 높이)
  let cx = 0, cy = 0, k = 0;
  for (const N of net.nodes) if (!N.gate) { cx += N.x; cy += N.y; k++; }
  cx /= k || 1; cy /= k || 1;
  let rmax = 1; for (const N of net.nodes) if (!N.gate) rmax = Math.max(rmax, Math.hypot(N.x - cx, N.y - cy));
  let placed = 0;
  for (const R of net.roads) {
    if (R.cl.fast || !R.cl.sw || R.A.gate || R.B.gate || !R.links.some((L) => L && net.main.has(L))) continue;
    for (const side of [1, -1]) {
      const hw = roadHalf(R) + R.cl.sw;
      let sc = R.sa + rng.range(8, 16);
      while (sc < R.L - R.sb - 12) {
        const q = shapeAt(R.g, sc);
        if (Math.abs(q.z) > 0.3) { sc += 8; continue; }
        const front = rng.range(20, 36), dep = rng.range(16, 32);
        const qq = shapeAt(R.g, Math.min(R.L, sc + front / 2));
        if (Math.abs(qq.z) > 0.3) { sc += 8; continue; }
        const off = hw + rng.range(2, 5) + dep / 2;
        const nx = Math.sin(qq.h) * side, ny = -Math.cos(qq.h) * side;
        const b = { x: qq.x + nx * off, y: qq.y + ny * off, w: front - rng.range(2, 5), d: dep, rot: qq.h };
        if (rng.next() < dens && fits(b)) {
          const cen = map.cores ? Math.max(0, ...map.cores.map((k) => 1 - Math.hypot(b.x - k.x, b.y - k.y) / k.r)) : clamp(1 - Math.hypot(b.x - cx, b.y - cy) / (rmax * 1.25), 0, 1);
          const u = rng.next();
          b.kind = u < 0.05 ? 'parking' : u < 0.12 ? 'shop' : cen > 0.55 ? (u < 0.75 ? 'office' : 'apart') : (u < 0.35 ? 'office' : u < 0.8 ? 'apart' : 'shop');
          b.h = b.kind === 'shop' ? rng.range(4, 11) : b.kind === 'parking' ? rng.range(10, 18) : map.cores ? rng.range(14, 34) + cen * rng.range(8, 95) : rng.range(10, 22) + cen * cen * rng.range(10, 80);
          b.id = map.nid++;
          b.acc = { road: R.id, sc: Math.round((sc + front / 2) * 10) / 10, side };
          b.x = Math.round(b.x * 10) / 10; b.y = Math.round(b.y * 10) / 10; b.w = Math.round(b.w * 10) / 10; b.d = Math.round(b.d * 10) / 10; b.h = Math.round(b.h);
          map.blds.push(b); { const q = { b, P: bldCorners(b) }; blds.push(q); bput(q); } placed++;
          sc += front + rng.range(1, 6);
        } else sc += 6;
      }
    }
  }
  return placed;
}
/** 도로 반폭 (넓은 쪽, 가장자리 여유까지) */
function roadHalf(R) { return R.twoWay ? R.cl.med + R.cl.LW * Math.max(R.n[0], R.n[1]) + R.cl.sh : (R.n[0] + R.n[1]) * R.cl.LW / 2 + R.cl.sh; }
/** 점에서 회전한 직사각형까지 거리 (안이면 0) */
function distRect(px, py, b) {
  const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0), dx = px - b.x, dy = py - b.y;
  const u = Math.abs(c * dx + s * dy) - b.w / 2, v = Math.abs(-s * dx + c * dy) - b.d / 2;
  return Math.hypot(Math.max(0, u), Math.max(0, v));
}
/** 두 볼록 사각형이 (여유 m 포함) 겹치나 — 분리축 */
function rectsHit(P, Q, m) {
  for (const poly of [P, Q]) for (let i = 0; i < 4; i++) {
    const a = poly[i], b = poly[(i + 1) % 4], nx = -(b[1] - a[1]), ny = b[0] - a[0], L = Math.hypot(nx, ny) || 1;
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
    for (const v of P) { const d = (v[0] * nx + v[1] * ny) / L; p0 = Math.min(p0, d); p1 = Math.max(p1, d); }
    for (const v of Q) { const d = (v[0] * nx + v[1] * ny) / L; q0 = Math.min(q0, d); q1 = Math.max(q1, d); }
    if (p1 + m < q0 || q1 + m < p0) return false;
  }
  return true;
}
/** 건물 하나를 지운다 */
function deleteBld(map, id) { const i = map.blds.findIndex((b) => b.id === id); if (i >= 0) map.blds.splice(i, 1); }
/** 견본 이름 → 지도 (건물까지) */
function makeTemplate(kind, o) {
  o = o || {};
  const map = kind === 'organic' ? tplOrganic(o) : kind === 'highway' ? tplHighway(o) : kind === 'metro' ? tplMetro(o) : tplGrid(o);
  autofill(map, o.seed | 0, kind === 'metro' ? 0.9 : 1);
  return map;
}
