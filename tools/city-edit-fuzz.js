/* 도시 편집기를 아무렇게나 누르는 검사 — city-check.js 가 부른다 (브라우저 없이, 화면 대신 1 px = 1 m 평면).
   같은 도로 두 번 누르기 · 노드 위로 끌기 · 두 손가락 끼어들기 같은 것이 지도를 망가뜨려 탭이 죽은 적이 있다. */
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
module.exports = function fuzz(steps, seed) {
  const el = () => new Proxy({ style: {}, classList: { toggle() {}, add() {}, remove() {} } }, { get: (t, k) => (k in t ? t[k] : k === 'addEventListener' ? () => {} : ''), set: (t, k, v) => { t[k] = v; return true; } });
  const E = {}; global.document = { querySelector: (q) => E[q] || (E[q] = el()), querySelectorAll: () => [] }; global.innerWidth = 1400; global.innerHeight = 900;
  global.Shell = { svg: () => '', phone: () => false };
  global.Render = { point: (x, y) => ({ x: x + 5000, y: 5000 - y, s: 1, z: 1 }) };
  if (!global._cedit) { vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js/city/cedit.js'), 'utf8') + ';globalThis._cedit = CEdit;', { filename: 'cedit.js' }); }
  const C = global._cedit, rng = new RNG('fuzz:' + seed), R = (a, b) => rng.range(a, b), bad = [];
  const app = { map: null, net: null, dpr: 1, editing: true, cfg: { seed: 1 }, cv: { style: {} }, W: 1e4, H: 1e4, toast() {}, mapChanged() { this.net = compileNet(this.map); C.panel(); } };
  C.app = app; C.undo = []; C.known = null; C.redo = []; C.sel = null; C.chain = null; C.drag = null; C.ground = (px, py) => ({ x: px - 5000, y: 5000 - py });
  app.map = seed % 3 === 0 ? makeTemplate('highway', { seed }) : seed % 3 === 1 ? newMap() : makeTemplate('grid', { NX: 3, NY: 3, B: 150, lanes: 2, seed });
  app.net = compileNet(app.map);
  const first = JSON.stringify(app.map);
  const spot = () => {             // 절반은 빈 땅, 나머지는 노드 · 도로 위나 그 바로 곁
    const m = app.map, u = rng.next();
    if (u < 0.3 && m.nodes.length) { const n = rng.pick(m.nodes); return [n.x + R(-16, 16), n.y + R(-16, 16)]; }
    if (u < 0.65 && app.net.roads.length) { const q = rng.pick(app.net.roads), o = shapeAt(q.g, R(0, q.L)); return [o.x + R(-9, 9), o.y + R(-9, 9)]; }
    return [R(-300, 700), R(-300, 700)];
  };
  const S = (p) => [p[0] + 5000, 5000 - p[1]];
  const tap = (p) => { const [x, y] = S(p); const took = C.down(x, y); C.move(x, y); if (took !== false) C.up(x, y, true); else C.drag = null; };
  let op = '', pushed = 0;
  for (let i = 0; i < steps; i++) {
    const m = app.map, u = m.roads.length > 55 && rng.chance(0.5) ? 0.7 : rng.next();      // 도로가 많아지면 더 자주 지운다
    try {
      if (u < 0.42) {
        op = '도로'; if (C.tool !== 'road') C.setTool('road');
        if (rng.chance(0.3)) { C.road.cls = rng.pick(['local', 'street', 'arterial', 'highway', 'ramp']); C.road.level = rng.pick(['ground', 'ground', 'bridge', 'tunnel']); C.road.n = rng.int(1, 4); C.road.oneway = rng.chance(0.3); }
        const p = spot(); tap(p); if (rng.chance(0.25)) tap(rng.chance(0.5) ? p : [p[0] + R(-12, 12), p[1] + R(-12, 12)]); if (rng.chance(0.2)) C.cancel();
      } else if (u < 0.66) {
        op = '끌기'; C.setTool('select'); const a = S(spot()), b = S(spot()); if (rng.chance(0.4) && m.roads.length) C.sel = { t: 'road', id: rng.pick(m.roads).id };
        const h = C.handles(); const s = h.length && rng.chance(0.5) ? S([h[0].x, h[0].y]) : a;
        if (C.down(...s)) { C.move((s[0] + b[0]) / 2, (s[1] + b[1]) / 2); C.move(...b); if (rng.chance(0.15)) { const was = C.drag && C.drag.before; C.abort(); if (was && JSON.stringify(app.map) !== was) bad.push('끌기 그만두기가 지도를 되돌리지 않음'); } else C.up(...b, false); } else C.drag = null;
      } else if (u < 0.76) { op = '지우개'; C.setTool('erase'); if (m.roads.length > 4) tap(spot()); }
      else if (u < 0.81) { op = '건물'; C.setTool('bld'); const a = S(spot()); C.down(...a); C.move(a[0] + R(-40, 40), a[1] + R(-40, 40)); C.up(a[0], a[1], false); }
      else if (u < 0.9 && m.roads.length) {
        op = '속성'; const r = rng.pick(m.roads);
        C.edit(() => { const k = rng.int(0, 4); if (k === 0) { r.level = rng.pick(['ground', 'bridge', 'tunnel']); } else if (k === 1) r.lanes = [rng.int(0, 4), rng.int(1, 4)]; else if (k === 2) { const n = mapNode(m, r.a); n.level = rng.pick(['ground', 'bridge', 'tunnel']); } else if (k === 3) { r.cls = rng.pick(['local', 'street', 'arterial', 'highway']); } else deleteNode(m, r.b); });
      } else if (u < 0.96) { op = '되돌리기'; const n = JSON.stringify(app.map); if (C.undo.length) { C.doUndo(); C.doRedo(); if (JSON.stringify(app.map) !== n) bad.push('되돌리기 → 다시 하기가 다른 지도'); if (rng.chance(0.4)) C.doUndo(); } }
      else { op = '잘못된 고침'; const n = JSON.stringify(app.map); C.edit(() => { addNode(m, NaN, undefined); }); if (JSON.stringify(app.map) !== n) bad.push('숫자가 아닌 좌표가 지도에 남음'); }
      const f = mapFault(app.map); if (f) bad.push(op + ': ' + f);
      for (const L of app.net.links) if (!isFinite(L.len) || L.len <= 0) { bad.push(`${op}: 구간 길이 ${L.len}`); break; }
    } catch (e) { bad.push(`${op}: ${e.message} ${(e.stack || '').split('\n')[1] || ''}`); C.drag = null; }
    pushed = Math.max(pushed, C.undo.length);
    if (bad.length > 5) break;
  }
  const last = JSON.stringify(app.map), left = settleRoads(JSON.parse(last), new Map());
  if (left) { bad.push(`이어지지 않은 겹침 ${left}곳`); if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, last); }
  // 끝난 지도로 차가 다니는지 — 좌표가 숫자인지만
  const sim = new CitySim(compileNet(app.map), { demand: 1500, inner: 0.4, seed: 1 }); for (let t = 0; t < 120; t += 2) sim.step(2);
  if (sim.cars.some((v) => !isFinite(v.x + v.y + v.z + v.h + v.v))) bad.push('차 자리가 숫자가 아님');
  // 끝까지 되돌리면 (60 번까지) 처음 것 — 넘쳤으면 가장 오래된 것
  const oldest = C.undo[0] || last; while (C.undo.length) C.doUndo();
  if (JSON.stringify(app.map) !== oldest || (pushed < 60 && oldest !== first)) bad.push('끝까지 되돌려도 처음 지도가 아님');
  return { bad, roads: JSON.parse(last).roads.length, nodes: JSON.parse(last).nodes.length };
};
