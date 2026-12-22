// 고속도로 교통류 검사 — 화면 없이 모형만 돌려 관측 사실과 견준다.  node tools/traffic-check.js   (약 1 분, 서버 불필요)
// 용량 · 합류 병목(전 차로 정체, 머리 고정, 방출량) · 유령정체(머리 이동) · 실제 노선 · 차 겹침
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const FLAT = (ics) => (road) => { road.structs = []; road.struct.fill(0); road.grade.fill(0); road.vCurve.fill(99); road.ics = ics; };   // 평탄한 직선 시험로
const IC = [{ s: 4000, name: '시험IC', rest: false }], MERGE_END = 4000 + 900 + 450;
const CASES = {
  용량: { cfg: { length: 7500, demand: 2300 }, road: FLAT([]), warm: 6, min: 10 },
  합류1: { cfg: { seed: 1, length: 7500, demand: 1800, rampPct: 16.67, exitPct: 0 }, road: FLAT(IC), warm: 7, min: 14 },
  합류2: { cfg: { seed: 2, length: 7500, demand: 1800, rampPct: 16.67, exitPct: 0 }, road: FLAT(IC), warm: 7, min: 14 },
  합류3: { cfg: { seed: 3, length: 7500, demand: 1800, rampPct: 16.67, exitPct: 0 }, road: FLAT(IC), warm: 7, min: 14 },
  사차로: { cfg: { seed: 1, length: 7500, lanes: 4, demand: 1950, rampPct: 15, exitPct: 0 }, road: FLAT(IC), warm: 7, min: 12 },
  오차로: { cfg: { seed: 1, length: 7500, lanes: 5, demand: 1950, rampPct: 15, exitPct: 0 }, road: FLAT(IC), warm: 7, min: 12 },
  오차로2: { cfg: { seed: 2, length: 7500, lanes: 5, demand: 1950, rampPct: 15, exitPct: 0 }, road: FLAT(IC), warm: 7, min: 12 },
  유령: { cfg: { length: 12000, demand: 1500 }, road: FLAT([]), warm: 2, min: 10, init: (c) => c.seedWideJam(9500, 1200) },
  사고: { cfg: { length: 7500, demand: 1500 }, road: FLAT([]), warm: 4, min: 8, init: (c) => { c.addIncident({ laneBlock: true, s: 5000, lane: 1 }); c.incidents[0].t = 1e9; } },
  한산: { cfg: { length: 14000, demand: 900, rampPct: 8, exitPct: 8 }, warm: 3, min: 8 },
  노선1: { cfg: { seed: 1, length: 14000, demand: 2100, rampPct: 20 }, warm: 5, min: 20 },
  노선4: { cfg: { seed: 4, length: 14000, demand: 2100, rampPct: 20 }, warm: 5, min: 20 },
};
if (process.argv[2] === '--case') {
  const src = ['util', 'road', 'traffic'].map((f) => fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8')).join('\n');
  const { Road, Corridor, DT } = new Function(src + '\nreturn { Road, Corridor, DT };')();
  const K = CASES[process.argv[3]], main = fs.readFileSync(path.join(__dirname, '../js/main.js'), 'utf8');
  const cfg = Object.assign(eval('(' + main.match(/const CFG_DEFAULT = (\{[\s\S]*?\n\});/)[1] + ')'), { seed: 1, incidentRate: 0 }, K.cfg);
  const road = new Road({ seed: cfg.seed, length: cfg.length, terrain: { relief: cfg.relief, density: cfg.density, ruggedness: cfg.ruggedness }, tunnelSep: cfg.tunnelSep, icSpacing: cfg.icSpacing, bridgeShare: null });
  if (K.road) K.road(road);
  const c = new Corridor(road, 1, cfg, cfg.seed * 7 + 1), P = { auto: true }; c.prefill(); if (K.init) K.init(c);
  for (let k = 0; k < K.warm * 60 / DT; k++) c.step(DT, P);
  const at = 6500, n = new Array(c.nLane).fill(0), jams = []; let overlap = 0, cells = 0, slow = 0;
  for (let k = 1; k <= K.min * 60 / DT; k++) {
    c.step(DT, P);
    for (let l = 0; l < c.nLane; l++) for (const v of c.lanes[l]) if (v.s > at && v.pastS(1) <= at) n[l]++;
    if (k % 25 === 0) for (const a of [...c.lanes, ...c.onRamps.map((r) => r.queue.slice().reverse())]) for (let j = 0; j + 1 < a.length; j++) if (a[j + 1].s - a[j + 1].len < a[j].s) overlap++;
    if (k % 1500 === 0) { jams.push(c.jamList()); const r = c.stRows[c.stRows.length - 1]; for (const v of r) if (v >= 0) { cells++; if (v < 40 / 3.6) slow++; } }
  }
  console.log(JSON.stringify({ q: n.map((x) => x * 60 / K.min), jams, overlap, slow: slow / cells })); process.exit();
}
const R = {}, jobs = Object.keys(CASES).sort((a, b) => CASES[b].cfg.length * CASES[b].min - CASES[a].cfg.length * CASES[a].min); let run = 0, bad = 0;
const ok = (c, t) => { console.log((c ? '통과 ' : '실패 ') + t); if (!c) bad++; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
function report() {
  for (const k in R) if (!R[k]) { ok(false, k + ' 실행'); process.exit(1); }
  const cap = mean(R.용량.q), M = ['합류1', '합류2', '합류3'].map((k) => R[k]);
  ok(cap > 1850 && cap < 2200, `용량 ${Math.round(cap)} 대/시/차로 (1,850~2,200)`);
  const drop = 1 - mean(M.map((r) => mean(r.q))) / cap;
  ok(drop > 0.06 && drop < 0.20, `합류 병목 용량 저하 ${(drop * 100).toFixed(0)} % (관측 8~15 %, 허용 6~20 %)`);
  // 병목에 붙은 정체만 — 마지막 7 분
  const Z = M.flatMap((r) => r.jams.slice(-7).flatMap((j) => j.filter((z) => Math.abs(z.head - MERGE_END) < 700))), v = [0, 1, 2].map((l) => mean(Z.map((z) => z.v[l])));
  ok(Z.length >= 15, `합류 끝에 정체가 붙어 있는 분 ${Z.length}/21`);
  ok(Z.filter((z) => z.kind === 'fixed').length / Z.length > 0.75, `그중 머리 고정 ${Math.round(Z.filter((z) => z.kind === 'fixed').length / Z.length * 100)} %`);
  ok(v[0] < 50 && v[0] < v[2] * 2.2, `정체 안 차로별 속도 ${v.map(Math.round).join(' / ')} km/h — 1차로도 막힌다`);
  for (const [n, ks] of [['4차로', ['사차로']], ['5차로', ['오차로', '오차로2']]]) {
    const Y = ks.flatMap((k) => R[k].jams.slice(-6).flat().filter((z) => Math.abs(z.head - MERGE_END) < 700)), u = (Y[0] ? Y[0].v : [NaN]).map((_, l) => mean(Y.map((z) => z.v[l])));
    ok(Y.length >= ks.length * 5 && u[0] < 55 && u[0] < u[u.length - 1] * 1.7, `${n} 정체 안 차로별 속도 ${u.map(Math.round).join(' / ')} km/h — 1차로까지 막힌다`);
  }
  const len = M.map((r) => Math.max(0, ...r.jams.slice(-3).flat().map((z) => z.head - z.tail)));
  ok(Math.min(...len) > 1500, `정체 길이 ${len.map((x) => (x / 1000).toFixed(1)).join(' · ')} km — 병목이 있는 동안 자란다`);
  const w = R.유령.jams.flat().filter((z) => z.kind === 'moving').map((z) => z.w);
  ok(w.length >= 3 && mean(w) < -8 && mean(w) > -22, `유령정체 머리 ${mean(w).toFixed(0)} km/h (관측 −15~−20)`);
  ok(R.사고.q[0] > 500 && R.사고.q[2] > 500, `가운데 차로가 막혀도 양옆이 빠진다 ${R.사고.q.map(Math.round).join(' / ')} 대/시`);
  ok(R.한산.slow < 0.01, `한산할 때 막힌 곳 ${(R.한산.slow * 100).toFixed(1)} %`);
  const N = ['노선1', '노선4'].map((k) => R[k].jams.slice(-8).flat().filter((z) => z.kind === 'fixed' && z.at));
  ok(N.every((a) => a.length >= 5), `실제 노선의 고정 정체 — ${[...new Set(N.flat().map((z) => z.at))].join(', ')}`);
  const o = Object.keys(R).filter((k) => R[k].overlap); ok(!o.length, '차 겹침 없음 ' + o.map((k) => k + ' ' + R[k].overlap).join(' '));
  process.exit(bad ? 1 : 0);
}
(function next() {
  while (run < 4 && jobs.length) {
    const k = jobs.shift(); run++; let t = ''; const p = spawn(process.execPath, [__filename, '--case', k]);
    p.stdout.on('data', (d) => t += d); p.stderr.on('data', (d) => process.stderr.write(d));
    p.on('close', () => { run--; try { R[k] = JSON.parse(t); } catch (e) { R[k] = null; } if (!jobs.length && !run) report(); else next(); });
  }
})();
