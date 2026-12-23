#!/usr/bin/env node
/* 주차장 시뮬레이터 회귀 검사 — 브라우저 없이 계산만 돌린다.
     node tools/parking-check.js                    (빠르게: 설정 17 가지 × 시드 1, 1 분 남짓)
     node tools/parking-check.js --long             (4 시간씩: 지하주차장 시드 12 · 나머지 시드 4)
     node tools/parking-check.js --long --part 1/3  (셋으로 나눠 따로 돌릴 때의 첫째 몫)
     node tools/parking-check.js --only 기본,꼬불이   (그 설정만)
   설정마다 보는 것
     겹침   움직이는 차끼리 0.25 m 넘게 겹친 적이 있는 차의 비율 (2 % 넘으면 실패)
     조작   넣고 빼는 차가 세워 둔 차 · 기둥을 5 cm 넘게 파고든 횟수 (하나라도 있으면 실패)
     입차   만차 정책이 '막는다'일 때, 쓸 수 있는 빈 면이 하나도 없는데 들어온 차 (하나라도 있으면 실패)
     간판   빈자리 수와 층별 빈 면의 합이 다른 순간 (있으면 실패)
     교착   교착 풀기 횟수 (처리 한계를 넘긴 설정 말고는 0 이어야 한다)
     출구   정산 출차 몰림에서 시간당 출차가 정산기 처리량에 가까운가
     배수   수요를 끊은 뒤 안의 차가 모두 빠지는가 (--long 에서는 돌린 뒤에)
   그리고 배치: 세로를 늘려도 면이 줄지 않는지, 경사로가 17 %(꼬불이 14 %) 이하인지. 하나라도 어긋나면 종료 코드 1. */
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', 'js');
global.PScene = {};
for (const f of ['util.js', 'traffic.js', 'parking/maneuver.js', 'parking/garage.js', 'parking/park.js', 'parking/mech.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(R, f), 'utf8'), { filename: f });
}
const arg = (k) => { const i = process.argv.indexOf(k); return i < 0 ? null : process.argv[i + 1] || ''; };
const long = process.argv.includes('--long'), part = (arg('--part') || '1/1').split('/').map(Number);
const base = { W: 56, D: 52, U: 3, B: 1, inRate: 220, outRate: 200, thruRate: 240, initOcc: 0.55, revShare: 0.7, gate: 'lpr', guide: false, balk: 7, lanes: 1, fullGate: 'stop' };
/* over: 일부러 처리 한계를 넘긴 설정 — 줄이 길어 교착 풀기가 몇 번 있을 수 있다 */
const confs = {
  '기본': {},
  '주차빌딩': { W: 56, D: 46, U: 5, B: 0, inRate: 200, outRate: 160, initOcc: 0.5 },
  '지하 3층': { U: 0, B: 3, W: 72, D: 56, inRate: 240, outRate: 220, initOcc: 0.6 },
  '꼬불이': { ramp: 'helix', W: 72, D: 60, U: 4, B: 1 },
  '기계식 4기': { kind: 'mech', W: 40, U: 12, B: 0, inRate: 120, outRate: 100, initOcc: 0.6 },
  '출근 몰림': { inRate: 520, outRate: 60, initOcc: 0.7, over: 1 },
  '퇴근 몰림': { inRate: 40, outRate: 600, initOcc: 0.95, over: 1 },
  '업무시설 하루': { inRate: 300, outRate: 300, initOcc: 0.05, pattern: 'office', T: 7200, s: 3 },      // 7~9 시 — 위층이 다 찬 뒤 두 층을 이은 고리가 막히던 시드
  // 정산기 하나로 모두 나가려 한다 — 줄이 층마다 이어져도 출구가 비는 일은 없어야 한다(찜한 자리에 막혀 전체가 멈췄던 설정)
  '정산 출차 몰림': { gate: 'ticket', inRate: 40, outRate: 1200, initOcc: 0.95, T: 1200, over: 1, minOut: 110, drain: 0 },
  '만차 직전': { initOcc: 0.8, inRate: 320, outRate: 10, T: 1800 },      // 찾는 차가 가장 많은 때 — 고리 교착이 나던 자리
  '만차': { initOcc: 0.98, inRate: 300, outRate: 60 },
  '만차 · 유도': { initOcc: 0.98, inRate: 300, outRate: 60, guide: true },
  '만차 들여보냄': { fullGate: 'open', inRate: 400, outRate: 100, initOcc: 0.95, over: 1 },
  '정산 · 2차로': { gate: 'ticket', lanes: 2, outRate: 150 },
  '꼬불이 지하': { ramp: 'helix', W: 72, D: 60, U: 0, B: 2, inRate: 180, outRate: 160 },
  '좁고 깊은 지하': { W: 40, D: 36, U: 0, B: 5, inRate: 100, outRate: 90 },
  '기계식 만차 6차로': { kind: 'mech', W: 40, U: 12, B: 1, inRate: 200, outRate: 60, initOcc: 1, road: 3, thruRate: 900 },
};
const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
let bad = 0;
const t0 = Date.now(), fail = (m) => { bad++; return ' ✗' + m; };

/* ---------- 배치 ---------- */
if (part[0] === 1) {
  let msg = '';
  for (const W of [40, 56, 104]) {
    let p = 0;
    for (let D = 36; D <= 120; D += 2) {
      const G = buildGarage(Object.assign({}, base, { W, D, U: 2, B: 0, seed: 1 }));
      if (G.stalls.length < p) msg += fail(` 가로 ${W} 세로 ${D}: 면이 ${p} → ${G.stalls.length} 로 줄었다`);
      if (G.grade > 0.17) msg += fail(` 세로 ${D}: 경사 ${(G.grade * 100).toFixed(1)} %`);
      p = G.stalls.length;
    }
  }
  if (buildGarage(Object.assign({}, base, { ramp: 'helix', W: 72, D: 60, seed: 1 })).grade > 0.14) msg += fail(' 꼬불이 경사');
  const G = buildGarage(Object.assign({}, base, { seed: 1 })), a = G.W * G.D * G.NL / G.stalls.length;
  if (a > 45) msg += fail(` 기본 배치가 한 대당 ${a.toFixed(0)} m²`);
  console.log(`배치  기본 한 대당 ${a.toFixed(1)} m²  세로 36~120 m 면 수 · 경사${msg || ' ✓'}`);
}

/* ---------- 모의 ---------- */
const pen = (v, w) => boxPen(v.x, v.y, Math.cos(v.h), Math.sin(v.h), v.len / 2, v.wid / 2, w.x, w.y, Math.cos(w.h), Math.sin(w.h), w.len / 2, w.wid / 2);
function run(name, conf, seed, T) {
  const cfg = Object.assign({}, base, conf, { seed }), mech = cfg.kind === 'mech';
  const G = mech ? buildMech(cfg) : buildGarage(cfg), sim = mech ? new MechSim(G, cfg) : new ParkSim(G, cfg);
  if (cfg.initOcc > 0.2 && sim.cars.length < G.stalls.length * cfg.initOcc * 0.8) bad++, console.log(`${name}: 시작 점유가 비었다 (${sim.cars.length}대)`);
  const cars = new Set(), hit = new Set(), cols = G.levels.map((L) => G.columns.filter((c) => c.level === L.i));
  let man = 0, zero = 0, sign = 0;
  const pass = sim.passGate.bind(sim);
  sim.passGate = (v, g) => {
    if (g.kind === 'in' && cfg.fullGate === 'stop') {
      const rude = v.rude; v.rude = false;             // 차단기는 규칙대로 센다 (전용 구획을 무시하는 운전자를 알 수 없다)
      if (!G.stalls.some((s) => s.state === 'free' && stallOk(v, s) && sim.kinds(v, s, true).length)) zero++;
      v.rude = rude;
    }
    pass(v, g);
  };
  for (let t = 0; t < T; t += 0.5) {
    sim.step(0.5);
    const act = sim.act.filter((v) => v.mode === 'drive' || v.mode === 'man');
    for (const v of act) cars.add(v.id);
    for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
      const v = act[i], w = act[j];
      if (Math.abs(v.x - w.x) < 5.5 && Math.abs(v.y - w.y) < 5.5 && Math.abs(v.z - w.z) < 1.2 && pen(v, w) > 0.25) { hit.add(v.id); hit.add(w.id); }
    }
    for (const v of act) if (v.mode === 'man') {
      let m = 0; const s = v.stall;
      for (const n of [s.nb[0], s.nb[1], s.nb[0] && s.nb[0].nb[0], s.nb[1] && s.nb[1].nb[1]]) if (n && n.car && n.car !== v && n.car.mode === 'parked') m = Math.max(m, pen(v, n.car));
      if (s.level < G.NL - 1 || G.levels[s.level].under) for (const c of cols[s.level]) if (Math.abs(c.x - v.x) < 4 && Math.abs(c.y - v.y) < 4) m = Math.max(m, boxPen(v.x, v.y, Math.cos(v.h), Math.sin(v.h), v.len / 2, v.wid / 2, c.x, c.y, 1, 0, 0.3, 0.3));
      if (m > 0.05) man++;
    }
    if (t % 10 === 0) { const S = sim.summary(); if (S.per.reduce((a, p) => a + p.free, 0) !== S.free) sign++; }
  }
  const S = sim.summary(), jam = S.unjam;
  // 배수 — 수요를 끊는다. 진입로에서 만차를 기다리는 차는 정상이므로 세지 않는다
  sim.tIn = sim.tOut = sim.tThru = sim.tThruE = Infinity; sim.pending = 0; sim.batch = 0;
  for (let t = 0; t < (conf.drain ?? 1500); t++) sim.step(1);
  const left = sim.cars.filter((v) => (v.mode === 'drive' || v.mode === 'man' || v.mode === 'mech') && v.inside && v.stopT > 90).length;
  const ov = 100 * hit.size / Math.max(1, cars.size);
  let e = '';
  if (ov > 2) e += fail(' 겹침'); if (man) e += fail(' 조작 침범'); if (zero) e += fail(' 자리 없는 입차'); if (sign) e += fail(' 간판 수'); if (left && conf.drain !== 0) e += fail(' 안 빠진 차 ' + left);
  if (conf.minOut && !long && S.outN * 3600 / T < conf.minOut) e += fail(' 출구가 놀았다');
  if (jam > (conf.over ? 12 * T / 3600 : 0)) e += fail(' 교착');
  console.log(`${name.padEnd(11)} 시드${String(seed).padEnd(2)} ${(T / 3600).toFixed(2)}시간  면 ${String(S.total).padStart(4)}  입차 ${String(S.inN).padStart(4)}  출차 ${String(S.outN).padStart(4)}  겹침 ${ov.toFixed(1)}%  침범 ${man}  0면 입차 ${zero}  ` +
    `주차 중앙 ${String(Math.round(med(sim.st.search))).padStart(3)} s  출차 중앙 ${String(Math.round(med(sim.st.exitT))).padStart(3)} s  포기 ${S.gaveUp}  교착 풀기 ${jam}${e || ' ✓'}`);
}
const jobs = [];
const only = arg('--only') && arg('--only').split(',');
for (const [name, c] of Object.entries(confs)) {
  if (only && !only.includes(name)) continue;
  if (long && c.drain === 0) continue;              // 짧게만 보는 설정 (다 빠지는 데 두 시간)
  if (!long) jobs.push([name, c, c.s || 1, c.T || 900]);
  else for (let s = 1; s <= (name === '지하 3층' ? 12 : 4); s++) jobs.push([name, c, s, 14400]);
}
jobs.filter((_, i) => i % part[1] === part[0] - 1).forEach((j) => run(...j));
console.log(`\n${bad ? '실패 ' + bad + '건' : '모두 통과'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(bad ? 1 : 0);
