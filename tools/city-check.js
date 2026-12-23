#!/usr/bin/env node
/* 도시 교통 시뮬레이터 회귀 검사 — 브라우저 없이 계산만 돌린다.
     node tools/city-check.js          (짧은 검사 + 설정 9 가지 × 시드 1, 수요 20 분)
     node tools/city-check.js --long   (시드 3, 수요 40 분)
   견본 도시(격자 · 유기형 · 고속도로) 와 편집기로만 만들 수 있는 것(일시정지 · 막다른 길 · 일방통행 · 여섯 갈래 ·
   사용자 지정 차로 방향 · 좌회전 둘)을 모은 지도를 돌린 뒤 수요를 끊고, 도로 위 차가 모두 빠지는지 본다.
     node tools/city-check.js --part 1/3   (설정을 셋으로 나눠 첫째 몫만 — 나란히 돌릴 때)
   2 초마다 차체끼리 겹친 쌍을 세어, 차 표본의 0.15 % 를 넘으면 실패다 (한때 뒤차가 앞차를 못 봐 7 % 가 겹쳤는데 검사가 몰랐다).
   그 앞에 짧은 검사 열 가지 — 녹색 통과 속도 · 포화 교통류 · 편집기 마구 누르기 · 일방통행 출입구 · 끌어서 겹친 도로 · 꺾인 길 ·
   입체 도로 끝 · 망가진 저장 지도 · 대도시 모양 · 보행자(끄면 없을 때와 똑같은가, 켜면 차에 안 닿고 다 건너는가).
   남은 차가 있거나 교착 해소(도로망에서 뺀 차)가 도착의 2 % 를 넘거나, 지도 경고가 있으면 종료 코드 1. */
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', 'js');
const SRC = ['util.js', 'traffic.js', 'city/cnet.js', 'city/cmap.js', 'city/csim.js', 'city/cped.js'].map((f) => [f, fs.readFileSync(path.join(R, f), 'utf8')]);
for (const [f, t] of SRC) vm.runInThisContext(t, { filename: f });
const long = process.argv.includes('--long');

/** 편집기로 만든 것 같은 지도 — 일시정지 · 막다른 길 · 일방통행 · 여섯 갈래 · 좌회전 둘 · 곡선 */
function customMap() {
  const m = newMap(), N = (x, y) => addNode(m, x, y).id;
  const a = N(0, 0), b = N(200, 0), c = N(400, 0), d = N(200, 180), e = N(0, 180), f = N(400, 180), g = N(320, 90);
  const gw = N(-200, 0), ge = N(600, 0), gn = N(200, 420), gs = N(200, -200);
  addRoad(m, gw, a, { cls: 'arterial', lanes: [2, 2] }); addRoad(m, a, b, { cls: 'arterial', lanes: [2, 2] }); addRoad(m, b, c, { cls: 'arterial', lanes: [2, 2] }); addRoad(m, c, ge, { cls: 'arterial', lanes: [2, 2] });
  addRoad(m, gs, b, { cls: 'street', lanes: [2, 2] }); addRoad(m, b, d, { cls: 'street', lanes: [2, 2], c1: [260, 60], c2: [160, 120] });
  addRoad(m, d, gn, { cls: 'street', lanes: [2, 2] });
  addRoad(m, e, d, { cls: 'local', lanes: [1, 1] }); addRoad(m, a, e, { cls: 'local', lanes: [1, 0] });
  addRoad(m, d, f, { cls: 'local', lanes: [1, 1] }); addRoad(m, f, c, { cls: 'local', lanes: [1, 1] });
  addRoad(m, d, g, { cls: 'local', lanes: [1, 1] });
  addRoad(m, e, N(-60, 260), { cls: 'street', lanes: [2, 2] });
  addRoad(m, d, N(120, 300), { cls: 'street', lanes: [2, 2] });
  m.nodes.find((n) => n.id === e).ctl = 'stop';
  m.roads.find((r) => r.a === a && r.b === b).ends.b = { bl: 2, mv: ['L', 'L', 'S', 'SR'] };
  autofill(m, 3, 1);
  m.name = '편집 기능 모음';
  return m;
}
const confs = [
  ['격자 4×4', () => makeTemplate('grid', { NX: 4, NY: 4, B: 150, lanes: 2, seed: 1 }), { demand: 2000 }],
  ['격자 방향별 신호', () => { const m = makeTemplate('grid', { NX: 4, NY: 4, B: 150, lanes: 2, seed: 1 }); m.sig.phase = 'approach'; return m; }, { demand: 1800 }],
  ['격자 연동', () => makeTemplate('grid', { NX: 5, NY: 3, B: 150, lanes: 2, seed: 1 }), { demand: 2000, coord: true }],
  ['격자 왕복 2차로', () => makeTemplate('grid', { NX: 4, NY: 4, B: 140, lanes: 1, seed: 1 }), { demand: 900 }],
  ['유기형', () => makeTemplate('organic', { seed: 1 }), { demand: 2000 }],
  ['유기형 혼잡', () => makeTemplate('organic', { seed: 1 }), { demand: 3200 }],
  ['고속도로 도시', () => makeTemplate('highway', { seed: 1 }), { demand: 2000 }],
  ['고속도로 혼잡', () => makeTemplate('highway', { seed: 1 }), { demand: 2800 }],
  ['편집 기능 모음', customMap, { demand: 600 }],
];
/** 차체가 겹친 쌍의 수 (바깥 20 cm 는 봐준다) */
function overlaps(sim) {
  const box = (v) => bldCorners({ x: v.x, y: v.y, w: v.len - 0.4, d: v.wid - 0.4, rot: v.h }), g = new Map();
  for (const v of sim.cars) { const k = Math.floor(v.x / 8) + ',' + Math.floor(v.y / 8); if (!g.has(k)) g.set(k, []); g.get(k).push(v); }
  let n = 0;
  for (const v of sim.cars) { const i = Math.floor(v.x / 8), j = Math.floor(v.y / 8);
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const o of g.get((i + a) + ',' + (j + b)) || []) if (o.id > v.id && Math.abs(o.z - v.z) < 2 && rectsHit(box(v), box(o), 0)) n++; }
  return n;
}
/* ---------- 짧은 검사 — 한 번씩 실제로 났던 흠. 잘못이면 까닭을, 아니면 '' 에 이어 잰 값을 돌려준다 ---------- */
const pct = (a, q) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * q)];
/** 네 갈래 하나 — 좌 15 · 우 15 % 의 넘치는 수요 */
function cross(ln, bay) {
  const m = newMap(), c = addNode(m, 0, 0).id, G = [[300, 0], [0, 300], [-300, 0], [0, -300]].map(([x, y]) => { const g = addNode(m, x, y).id, q = addRoad(m, g, c, { cls: ln === 3 ? 'arterial' : 'street', lanes: [ln, ln] }); q.ends.b = { bl: bay }; return g; });
  const net = compileNet(m), sim = new CitySim(net, { demand: ln * 3600, inner: 0, seed: 3 }), g = G.map((i) => net.gates.find((q) => q.N.id === i));
  sim.newTrip = function () { const i = this.rng.int(0, 3), u = this.rng.next(), k = u < 0.15 ? 3 : u < 0.3 ? 1 : 2; this.pendGate.push({ o: { gate: g[i] }, d: { gate: g[(i + k) % 4] }, t0: this.time }); };
  return sim;
}
const units = [
  ['녹색 통과', () => {              // 연결로 상한이 5 m/s 라 녹색에도 18 km/h 로 급제동했다
    const m = newMap(); let p = addNode(m, -200, 0).id;
    for (let i = 0; i < 4; i++) { const q = addNode(m, i * 200, 0).id; addRoad(m, p, q, { cls: 'street', lanes: [2, 2] }); if (i < 3) for (const s of [1, -1]) addRoad(m, addNode(m, i * 200, s * 150).id, q, { cls: 'street', lanes: [2, 2] }); p = q; }
    const net = compileNet(m), sim = new CitySim(net, { demand: 0, inner: 0, seed: 2 }); sim.sig = () => 'G';
    const g = (x) => net.gates.find((q) => q.N.x === x); sim.pendGate.push({ o: { gate: g(-200) }, d: { gate: g(600) }, t0: 0 });
    let lo = 99, dec = 0; for (let i = 0; i < 1200; i++) { sim.sub(0.1); const v = sim.cars[0]; if (!v) break; if (i > 80) { lo = Math.min(lo, v.v * 3.6); dec = Math.min(dec, v.acc); } }
    return [lo < 43 || dec < -1.5 ? '녹색인데 느려진다' : '', `가장 느릴 때 ${lo.toFixed(0)} km/h · 가장 센 감속 ${(-dec).toFixed(1)} m/s²`];
  }],
  ['포화 교통류', () => {
    const sim = cross(2, 1), last = new Map(), was = new Map(), hw = []; for (let t = 0; t < 300; t += 2) sim.step(2);
    for (let i = 0; i < 6000; i++) {
      sim.sub(0.1);
      for (const c of sim.net.conns) for (const v of c.cars) if (was.get(v) !== c) {
        was.set(v, c); const P = sim.phaseNow(c.node), key = Math.floor((sim.time - c.node.offset) / c.node.plan.cyc) + ':' + P.q, l = last.get(c.from);
        if (l && l.key === key) { if (++l.i >= 4 && l.i <= 10 && c.mv === 'S' && sim.time - l.t < 6) hw.push(sim.time - l.t); l.t = sim.time; } else last.set(c.from, { key, i: 1, t: sim.time });
      }
    }
    const f = 3600 / (hw.reduce((a, b) => a + b, 0) / hw.length), stuck = sim.cars.filter((v) => v.edge.kind === 'conn' && v.stopT > 30).length;
    return [f < 1500 || f > 2100 ? '차로당 녹색 용량이 벗어났다' : stuck ? '교차로 안에 선 차' : '', `녹색 한 시간 · 차로에 ${f.toFixed(0)} 대 (회전 섞임)`];
  }],
  ['편집기 마구', () => {
    const fuzz = require('./city-edit-fuzz.js'), bad = []; let n = 0;
    for (const sd of long ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 4, 5]) { const q = fuzz(long ? 400 : 160, sd); n += long ? 400 : 160; bad.push(...q.bad); }
    return [bad[0] || '', `${n} 걸음`];
  }],
  ['일방통행 출입구', () => {
    const m = newMap(), N = (x, y) => addNode(m, x, y).id, a = N(0, 0), b = N(200, 0);
    for (const [p, q, l] of [[N(-200, 80), a, [2, 0]], [a, N(-200, -80), [2, 0]], [a, b, [2, 2]], [N(400, 80), b, [2, 0]], [b, N(400, -80), [2, 0]]]) addRoad(m, p, q, { cls: 'street', lanes: l });
    const sim = new CitySim(compileNet(m), { demand: 1000, inner: 0, seed: 1 }); for (let t = 0; t < 600; t += 2) sim.step(2);
    return [sim.st.done < 90 ? '차가 드나들지 않는다' : '', `10 분에 ${sim.st.done} 대 도착`];
  }],
  ['끌어서 겹친 도로', () => {
    const m = newMap(), N = (x, y) => addNode(m, x, y).id, a = N(-200, 0), b = N(200, 0), c = N(-200, 100), d = N(200, 100); addRoad(m, a, b, {}); addRoad(m, c, d, {});
    const known = shapeKeys(m); moveNode(m, d, 200, -100); const k = settleRoads(m, known);
    const sim = new CitySim(compileNet(m), { demand: 2000, inner: 0, seed: 1 }); let ov = 0; for (let t = 0; t < 400; t += 1) { sim.step(1); ov += overlaps(sim); }
    return [k !== 1 || ov > 1 ? `교차로 ${k} 곳 · 겹침 ${ov}` : '', '교차로로 이어짐'];
  }],
  ['꺾인 길 · 입체 끝', () => {
    let turn = 0, step = 0;
    for (const deg of [5, 10, 15, 22, 40]) for (const n of [1, 2, 3]) {
      const m = newMap(), r = deg / 57.3, a = addNode(m, -200, 0).id, b = addNode(m, 0, 0).id, c = addNode(m, 200 * Math.cos(r), 200 * Math.sin(r)).id; addRoad(m, a, b, { lanes: [n, n] }); addRoad(m, b, c, { lanes: [n, n] });
      for (const q of compileNet(m).conns) for (let i = 0; i < q.n; i++) turn = Math.max(turn, Math.abs(wrapPi(q.h[i] - q.from.h[q.from.n - 1])) * 57.3 - deg);
    }
    for (const k of ['highway', 'metro']) for (const L of compileNet(k === 'metro' ? tplMetro({ seed: 1 }) : tplHighway({})).links) for (const [N, t] of [[L.from, 0], [L.to, L.len]]) if (N.ctl !== 'merge') step = Math.max(step, Math.abs(L.center(t, {}).z - N.z));
    return [turn > 12 ? '연결로가 거꾸로 이어진다' : step > 0.02 ? `길 끝이 교차로에서 ${step.toFixed(2)} m 뜬다` : '', `도로 끝 어긋남 ${step.toFixed(3)} m`];
  }],
  ['망가진 저장 지도', () => {
    const m = tplHighway({}), n0 = m.roads.length, id = m.nid++; m.nodes.push({ id, x: null, y: null, level: 'ground' }); m.roads.push({ id: m.nid++, a: m.nodes[2].id, b: id, cls: 'street', lanes: [2, 2] }); m.roads[1].c1 = [NaN, 3]; m.blds.push({ id: 1e5, x: NaN, y: 0, w: 5, d: 5, h: 5 });
    const f0 = mapFault(m), q = repairMap(JSON.parse(JSON.stringify(m))), f1 = q.map ? mapFault(q.map) : '지도가 없어짐';
    return [!f0 ? '흠을 못 알아본다' : f1 || (q.map.roads.length !== n0 ? '성한 도로까지 버린다' : repairMap({ nodes: [{ id: 1, x: null }], roads: [{ id: 2, a: 1, b: 9 }] }).map ? '빈 지도를 돌려준다' : ''), `고친 곳 ${q.fixed}`];
  }],
  ['대도시 모양', () => {
    const out = []; let sq = 0, all = 0;
    for (const sd of long ? [1, 2, 3, 4, 5, 6] : [1]) {
      const m = tplMetro({ seed: sd }), net = compileNet(m); let min = 9; const jct = net.nodes.filter((N) => N.legs.length > 2 && N.ctl !== 'merge');
      for (const N of jct) for (const l of N.legs) if (l.gap < min) min = l.gap;
      for (const R of net.roads) if (R.cl.sw) { all++; const a = Math.abs(Math.atan2(R.B.y - R.A.y, R.B.x - R.A.x)) % (Math.PI / 2); if (Math.min(a, Math.PI / 2 - a) < 0.035) sq++; }
      if (min < 0.75) out.push(`갈래 사이 ${(min * 57.3).toFixed(0)}°`); if (net.warn.length) out.push(net.warn[0].msg); if (jct.length < 400) out.push(`교차로 ${jct.length} 곳뿐`); if (settleRoads(JSON.parse(JSON.stringify(m)), new Map())) out.push('이어지지 않은 겹침');
      if (net.nodes.filter((N) => N.legs.some((l) => l.road.cls === 'ramp') && N.ctl === 'signal').length !== 12) out.push('나들목 여섯이 아니다');
    }
    if (sq / all > 0.3) out.push('격자에 가깝다');
    return [out[0] || '', `동서 · 남북에 나란한 길 ${(sq / all * 100).toFixed(0)} %`];
  }],
  ['보행자 끔', () => {               // 이 기능의 파일이 없을 때와 차가 한 비트도 다르지 않아야 한다
    const run = `(() => { const s = new CitySim(compileNet(makeTemplate('organic', { seed: 2 })), { demand: 2500, inner: 0.5, seed: 2, ped: 0 }); for (let t = 0; t < 400; t += 2) s.step(2); return JSON.stringify([s.st.done, s.rng.next(), s.cars.map((v) => [v.id, v.x, v.y, v.v])]); })()`;
    const ctx = vm.createContext({ console, performance }); for (const [f, t] of SRC) if (!f.includes('cped')) vm.runInContext(t, ctx, { filename: f });
    vm.runInThisContext('cityCarSeq = 0'); return [vm.runInThisContext(run) !== vm.runInContext(run, ctx) ? '끈 상태가 기능이 없을 때와 다르다' : '', '기능이 없을 때와 같음'];
  }],
  ...[['grid', 3000, 3], ['organic', 2500, 2]].map(([k, demand, ped]) => [`보행자 ${PED.names[ped]} (${k})`, () => {
    const m = makeTemplate(k, { NX: 4, NY: 4, B: 150, lanes: 2, seed: 1 }); m.sig.ped = true; if (k === 'organic') for (const n of m.nodes) if (m.roads.filter((r) => r.a === n.id || r.b === n.id).length === 3) n.ctl = 'stop';
    const sim = new CitySim(compileNet(m), { demand, inner: 0.5, seed: 1, ped }), P = sim.ped, o = {}; let hit = 0;
    for (let i = 0; i < (long ? 12000 : 4500); i++) {
      sim.sub(0.1); if (i % 4) continue;
      const g = new Map(); for (const v of sim.cars) { sim.pose(v); const q = Math.floor(v.x / 8) + ',' + Math.floor(v.y / 8); (g.get(q) || g.set(q, []).get(q)).push(v); }
      for (const p of P.list) { P.pose(p, o); const a = Math.floor(o.x / 8), b = Math.floor(o.y / 8); for (let u = -1; u < 2; u++) for (let w = -1; w < 2; w++) for (const v of g.get((a + u) + ',' + (b + w)) || []) { if (v.v < 0.05 || Math.abs(v.z - o.z) > 2) continue; const c = Math.cos(v.h), s = Math.sin(v.h), x = o.x - v.x, y = o.y - v.y; if (Math.abs(c * x + s * y) < v.len / 2 + PED.R && Math.abs(-s * x + c * y) < v.wid / 2 + PED.R) hit++; } }
    }
    const q = P.stats(), done = q.crossed; sim.tTrip = Infinity; P.target = 0; let t = 0; while ((sim.cars.length || P.list.length) && t < 1500) { sim.step(5); t += 5; }
    return [hit ? `달리는 차와 닿음 ${hit}` : P.redStart ? `빨간불에 뗀 사람 ${P.redStart}` : P.list.length ? `남은 사람 ${P.list.length}` : sim.cars.length ? `남은 차 ${sim.cars.length}` : sim.st.unjam > 2 ? `교착 해소 ${sim.st.unjam}` : done < 100 ? '건너는 사람이 없다' : '', `${done} 번 건넘 · 평균 ${q.wait.toFixed(0)} 초 대기 · 비우기 ${t} s`];
  }]),
];
const pm = process.argv.indexOf('--part'), [pi, pn] = pm > 0 ? process.argv[pm + 1].split('/').map(Number) : [1, 1];
let bad = 0, ci = 0;
const t0 = Date.now();
for (const [name, f] of units) {
  if (ci++ % pn !== pi - 1) continue;
  let q; try { q = f(); } catch (e) { q = [e.message, (e.stack || '').split('\n')[1]]; }
  if (q[0]) bad++;
  console.log(`${q[0] ? 'BAD' : 'OK '} ${name.padEnd(12)} ${q[0] ? q[0] + ' — ' : ''}${q[1] || ''}`);
}
for (const [name, mk, c] of confs) {
  if (ci++ % pn !== pi - 1) continue;
  for (const seed of long ? [1, 2, 3] : [1]) {
    const map = mk(), net = compileNet(map);
    const cfg = Object.assign({ inner: 0.5, coord: false }, c, { seed });
    const sim = new CitySim(net, cfg);
    const T = long ? 2400 : 1200;
    let ov = 0, smp = 0;
    for (let t = 0; t < T; t += 2) { sim.step(2); ov += overlaps(sim); smp += sim.cars.length; }
    const S = sim.summary(), ovp = ov / Math.max(1, smp) * 100;
    sim.tTrip = Infinity;
    let t = 0;
    while ((sim.cars.length || sim.pendGate.length || sim.pendBld.length) && t < 1500) { sim.step(5); t += 5; }
    const left = sim.cars.length, uj = sim.st.unjam, done = sim.st.done;
    const ok = left === 0 && uj <= Math.max(3, done * 0.02) && !net.warn.length && ovp <= 0.15;
    if (!ok) bad++;
    const los = {}; for (const N of net.nodes) if (N.ctl === 'signal' || N.ctl === 'stop') los[N.los] = (los[N.los] || 0) + 1;
    console.log(`${ok ? 'OK ' : 'BAD'} ${name.padEnd(9)} s${seed}  도착 ${String(done).padStart(5)} · 시간당 ${String(S.perH).padStart(5)} · 평균 ${(S.vAvg * 3.6).toFixed(1).padStart(5)} km/h · 지체 ${S.delay.toFixed(0).padStart(4)} s · 정지 ${S.stops.toFixed(1)} · 건물 ${S.bIn}/${S.bOut} · 서비스 ${Object.keys(los).sort().map((k) => k + los[k]).join(' ')} · 교착 해소 ${uj} · 겹침 ${ovp.toFixed(3)}% · 우회 ${sim.st.detour} · 비우기 ${t} s${left ? ' · 남은 차 ' + left : ''}${net.warn.length ? ' · 경고 ' + net.warn.map((w) => w.msg).join(', ') : ''}`);
  }
}
console.log(`${bad ? '실패 ' + bad : '모두 통과'} — ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(bad ? 1 : 0);
