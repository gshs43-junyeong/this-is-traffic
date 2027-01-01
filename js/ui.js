/* =============================================================================
   ui.js — HUD / 설정 패널 / 분석 도표

   분석 도표는 교통공학에서 쓰는 세 가지를 그대로 낸다.
   1) 기본도표(fundamental diagram)  : 밀도-교통량 산점. 자유류 가지와 혼잡류 가지,
                                       그리고 용량저하(capacity drop)가 보인다.
   2) 시공간 속도장 (x-t diagram)     : 정체파가 상류로 번지는 모습. 실측에서
                                       -15 ~ -20 km/h 로 알려진 전파속도를 눈으로 확인한다.
   3) 구간별 속도/밀도 띠             : 지금 어디가 막혀 있는지.
   ========================================================================== */
'use strict';

const GAUGE = 220;      // 계기 끝 (km/h) — 내 차가 210 까지 나간다

const UI = {
  el: {},
  init(app) {
    this.app = app;
    const ids = ['hud', 'spd', 'speedo', 'gaugeArc', 'ticks', 'spdUnit', 'limitSign', 'lanes', 'stn', 'stnL', 'nextIC', 'nextKm', 'nextCap', 'nextSign', 'camBox', 'camLim', 'camBar', 'camD', 'losW', 'gradeV', 'curveV',
      'structV', 'laneV', 'losV', 'kV', 'qV', 'vV', 'delayV', 'ttiV', 'nvehV', 'clockV',
      'panel', 'stats', 'fdCv', 'stCv', 'stLane', 'mapCv', 'btnMenu', 'btnClose', 'toast', 'incList', 'mapTip', 'incbox', 'trafTitle'];
    for (const id of ids) this.el[id] = document.getElementById(id);
    this.bindControls();
    this.toastT = 0;
  },

  /* ---------- 설정 ---------- */
  bindControls() {
    const app = this.app;
    // 슬라이더/셀렉트를 cfg 에 연결한다. data-cfg 속성으로 대상 키를 지정.
    for (const inp of $$('[data-cfg]')) {
      const key = inp.dataset.cfg;
      const live = inp.dataset.live === '1';        // 재생성 없이 즉시 반영되는 항목
      const set = () => {
        const v = inp.type === 'checkbox' ? inp.checked
          : (inp.dataset.num === '1' ? parseFloat(inp.value) : inp.value);
        app.cfg[key] = v;
        const out = inp.parentElement.querySelector('.val');
        if (out) out.textContent = this.fmtCfg(key, v);
        if (live) app.applyLive(key);
        else app.markDirty();
      };
      inp.addEventListener('input', set);
      // 초기 표시
      const cur = app.cfg[key];
      if (inp.type === 'checkbox') inp.checked = !!cur; else inp.value = cur;
      const out = inp.parentElement.querySelector('.val');
      if (out) out.textContent = this.fmtCfg(key, cur);
    }
    this.el.btnMenu.addEventListener('click', () => this.togglePanel(true));
    this.el.btnClose.addEventListener('click', () => this.togglePanel(false));
    this.el.stLane.addEventListener('change', () => {
      this.drawST(this.el.stCv);
    });
    $('#btnRegen').addEventListener('click', () => { app.rebuild(); if (Shell.phone()) this.togglePanel(false); });
    // 목록은 자주 다시 짜이므로 누름은 목록에 한 번만 건다
    this.el.incList.addEventListener('pointerdown', (e) => { const li = e.target.closest('li[data-s]'); if (li) app.spectate(+li.dataset.s - 60, false); });
    // 노선 띠 위에 올리면 그 자리의 거리 · 이름 · 속도
    this.el.mapCv.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') this.ribbonTip(e.offsetX); });
    this.el.mapCv.addEventListener('pointerleave', () => { this.el.mapTip.hidden = true; });
    { const c = $('#cbSnd'); c.addEventListener('change', () => { Sound.arm(); if (Sound.on !== c.checked) Sound.toggle(); }); }
    Shell.redraw(['fdCv', 'stCv'], () => this.drawCharts());
    Shell.onTab = (k) => { if (k === 'ana') this.drawCharts(); };
    for (const b of $$('[data-preset]')) b.addEventListener('click', () => app.preset(b.dataset.preset));
    for (const b of $$('[data-act]')) b.addEventListener('click', () => app.action(b.dataset.act));
  },
  fmtCfg(key, v) {
    switch (key) {
      case 'demand': return fmt0(v) + ' 대/시/차로';
      case 'lanes': return v + '차로';
      case 'truckPct': case 'busPct': case 'rampPct': case 'exitPct': return fmt1(v) + '%';
      case 'limit': return v + ' km/h';
      case 'incidentRate': return fmt1(v) + ' 건/시';
      case 'reactionTime': return fmt2(v) + ' s';
      case 'noise': return fmt2(v) + '배';
      case 'jamMemory': return '+' + fmt0(v * 100) + '% 차두';
      case 'initJam': return v > 0 ? fmt1(v / 1000) + ' km' : '없음';
      case 'length': return fmt1(v / 1000) + ' km';
      case 'seed': return '#' + v;
      case 'relief': case 'density': case 'ruggedness': return fmt0(v);
      case 'tunnelSep': return fmt0(v) + ' m';
      case 'bridgeShare': return v < 0 ? '지형대로' : `교량 ${v} : 터널 ${100 - v}`;
      case 'cityShare': return v < 0 ? '자동' : v ? fmt0(v) + '%' : '없음';
      case 'icSpacing': return fmt1(v / 1000) + ' km 간격';
      default: return '' + v;
    }
  },
  /** 설정 서랍. 모의는 멈추지 않는다 — 값을 바꾸며 바로 본다.
      손으로 몰던 중이면 여는 동안 자율주행이 차를 맡고, 닫으면 돌려준다 (놓아두면 차로 한가운데 선다). */
  togglePanel(on, tab) {
    const app = this.app;
    if (tab) Shell.tab(tab);
    if (on === !!this.open) { if (on) this.drawCharts(); return; }
    this.open = on; Shell.drawer(on);
    if (on && !app.auto && !app.spec) { app.setAuto(true); this.lent = true; }
    else if (!on && this.lent) { this.lent = false; if (!app.spec) app.setAuto(false); }
    app.key = {}; app.syncButtons();
    if (on) this.drawCharts();
  },
  toast(text, sec) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('on');
    this.toastT = sec || 3;
  },

  /** 나들목 · 휴게소에 닿았을 때의 작은 알림판 (null 이면 닫는다) */
  arrive(a) {
    const el = document.getElementById('arrive'); if (!el) return;
    el.hidden = !a; document.body.classList.toggle('arrived', !!a); if (!a) return;
    el.querySelector('b').textContent = a.name + ' 도착'; el.classList.toggle('blue', a.rest);
    el.querySelector('span').textContent = `${fmt1(a.km)} km · ${mmss(a.sec)}`;
    el.querySelector('button').focus({ preventScroll: true });
  },

  /* ---------- 매 프레임 HUD ---------- */
  update(dt) {
    const app = this.app, p = app.player, c = app.corrA;
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.el.toast.classList.remove('on'); }
    // 관전 중이면 도로·교통 정보는 관전 지점 기준, 속도계는 그 지점 평균속도
    const sp = app.spec, fs = sp ? sp.s : p.s;
    const st = c.localState(fs, sp ? 300 : 600);

    const v = sp ? (isFinite(st.v) ? st.v : 0) : p.v * MS2K;
    const unit = sp ? '지점 평균' : 'km/h';
    if (this.el.spdUnit.textContent !== unit) this.el.spdUnit.textContent = unit;
    this.el.spd.textContent = Math.round(v);
    const cls = v > app.cfg.limit + 22 ? 'way' : v > app.cfg.limit + 2 ? 'over' : '';
    const box = this.el.speedo; if (box.className !== cls) box.className = cls;
    this.el.gaugeArc.style.strokeDashoffset = 100 - clamp(v / GAUGE, 0, 1) * 100;
    if (this._lim !== app.cfg.limit) {      // 눈금 20 km/h 마다 · 제한속도는 빨간 눈금
      this._lim = app.cfg.limit; let h = '';
      const tk = (k, r0, r1, at) => { const a = (135 + k / GAUGE * 270) * Math.PI / 180, c = Math.cos(a), n = Math.sin(a); return `<line ${at} x1="${60 + c * r0}" y1="${60 + n * r0}" x2="${60 + c * r1}" y2="${60 + n * r1}"/>`; };
      for (let k = 0; k <= GAUGE; k += 20) h += tk(k, 46, 50.5, 'class="tk"');
      this.el.ticks.innerHTML = h + tk(this._lim, 45, 59, 'id="limTick"');
    }
    this.el.limitSign.textContent = app.cfg.limit;

    const g = c.geo(fs);
    const grade = c.gradeAt(fs) * 100;
    const R = Math.abs(g.kap) > 1e-6 ? 1 / Math.abs(g.kap) : Infinity;
    this.el.stn.textContent = fmt1(fs / 1000); this.el.stnL.textContent = '/ ' + fmt1(c.L / 1000) + ' km';
    this.el.gradeV.textContent = (grade >= 0 ? '+' : '') + fmt1(grade) + '%';
    this.el.gradeV.style.color = Math.abs(grade) > 2.5 ? 'var(--slow)' : '';
    this.el.curveV.textContent = R < 10000 ? 'R' + fmt0(R) + 'm' : '직선';
    const si = app.road.structInfo(c.roadS(fs));
    const br = si && si.type === 'bridge' && typeof HwyBridge !== 'undefined' ? HwyBridge.structAt(this.app.road, c.roadS(fs)) : null;
    this.el.structV.textContent = si ? si.name + (br && br.main ? ' · ' + HwyBridge.NAME[br.kind] : '') : (c.auxAt(fs) ? '부가차로 구간' : '');
    this.el.structV.className = 'v ' + (si ? (si.type === 'tunnel' ? 'tun' : 'brg') : '');
    const ic = c.nextIC(fs);
    if (this._ic !== ic) {
      this._ic = ic; const n = ic ? ic.name : '구간 끝', jct = /JC|분기점/.test(n);
      this.el.nextIC.textContent = n; this.el.nextCap.textContent = !ic ? '남은 거리' : ic.rest ? '다음 휴게소' : (jct ? '다음 분기점' : '다음 나들목') + (typeof HwyFx !== 'undefined' && HwyFx.formName(n) ? ' · ' + HwyFx.formName(n) : '');
      this.el.nextSign.classList.toggle('blue', !!(ic && ic.rest));
    }
    this.el.nextKm.textContent = distStr((ic ? ic.s : c.L) - fs);
    // 과속 단속 — 1 km 앞부터. 본선을 벗어나면 끈다
    const cam = typeof HwyCam === 'undefined' || (!sp && (p.offRamp || p.onRamp || app.stop)) ? -1 : HwyCam.next(c, fs), fast = !sp && v > app.cfg.limit + 2;
    if (this._cam !== cam >= 0) { this._cam = cam >= 0; this.el.camBox.hidden = cam < 0; document.body.classList.toggle('spcam-on', cam >= 0); }
    if (cam >= 0) {
      this.el.camD.textContent = cam > 995 ? '1km' : Math.round(cam / 10) * 10 + 'm'; this.el.camLim.textContent = app.cfg.limit; this.el.camBar.style.transform = `scaleX(${clamp(1 - cam / HwyCam.AHEAD, 0, 1)})`;
      if (this._camF !== fast) this.el.camBox.classList.toggle('fast', this._camF = fast);
    }
    this.el.laneV.textContent = sp ? '내 차는 ' + fmt1(p.s / 1000) + ' km' :
      p.offRamp || app.stop ? '나가는 길' : p.onRamp ? '들어오는 길' : p.offRoad ? '갓길' : p.lane === c.nLane ? '부가차로' : (p.lane + 1) + '차로';
    this.el.laneV.style.color = !sp && p.offRoad ? 'var(--stop)' : '';
    const nl = c.nLaneAt(p.s), lk = nl + ':' + p.lane;
    if (this._lk !== lk) { this._lk = lk; this.el.lanes.innerHTML = Array.from({ length: nl }, (_, i) => `<i${i === p.lane ? ' class="me"' : ''}></i>`).join(''); }
    const tt = sp ? '관전 지점 앞뒤 300m' : '앞뒤 600m';
    if (this.el.trafTitle && this.el.trafTitle.textContent !== tt) this.el.trafTitle.textContent = tt;

    // 주변 교통 상태
    this.el.kV.textContent = isFinite(st.k) ? fmt1(st.k) : '—';
    this.el.vV.textContent = isFinite(st.v) ? fmt0(st.v) : '—';
    const los = losOf(st.v, app.cfg.limit);
    this.el.losV.textContent = los;
    this.el.losV.className = 'los los' + los;
    this.el.losW.textContent = { A: '원활', B: '원활', C: '보통', D: '서행', E: '지체', F: '정체' }[los] || '차 없음';
    // 가장 가까운 검지기 유량
    let near = null, bd = 1e9;
    for (const d of c.dets) { const dd = Math.abs(d.s - fs); if (dd < bd) { bd = dd; near = d; } }
    const h = near && near.hist.length ? near.hist[near.hist.length - 1] : null;
    this.el.qV.textContent = h ? fmt0(h.q / c.nLane) : '—';

    // 지체
    const s = c.stat;
    const mean = s.exited ? s.delaySec / s.exited : 0;
    this.el.delayV.textContent = mmss(mean);
    const tti = s.exited && s.vehSec ? s.vehSec / Math.max(s.vehSec - s.delaySec, 1) : 1;
    this.el.ttiV.textContent = fmt2(tti);
    this.el.nvehV.textContent = fmt0(app.corrA.count() + (app.corrB ? app.corrB.count() : 0));
    this.el.clockV.textContent = mmss(app.simTime);

    // 사고 목록
    this._incT = (this._incT || 0) + dt;      // 장 수가 아니라 시간으로 — 느린 기기에서 목록이 2 초 넘게 늦었다
    if (this._incT > 0.3) {
      this._incT = 0;
      const rows = [];
      for (const inc of c.incidents) {
        const d = inc.s - fs;
        rows.push(`<li data-s="${inc.s}" title="그 자리를 관전합니다"><b class="num">${distStr(Math.abs(d))}</b><span>${d > 0 ? '앞' : '뒤'} · ${inc.lane < 0 ? '갓길 고장차' : (inc.lane === c.nLane ? '부가차로' : (inc.lane + 1) + '차로') + ' 사고'}</span><em class="num" title="치우기까지 남은 시간">${mmss(inc.t)}</em></li>`);
      }
      this.el.incList.innerHTML = rows.length ? rows.join('') : '';
      this.el.incbox.style.display = rows.length ? '' : 'none'; document.body.classList.toggle('incd', rows.length > 0);
    }
  },

  ribbonTip(x) {
    const app = this.app, c = app.corrA, W = this.el.mapCv.clientWidth, s = clamp((x - 4) / (W - 8), 0, 1) * c.L, t = this.el.mapTip;
    const si = app.road.structInfo(c.roadS(s)), ic = c.icLocal.reduce((a, b) => (!a || Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a), null), st = c.localState(s, 300);
    const name = si ? si.name : ic && Math.abs(ic.s - s) < 700 ? ic.name : '';
    t.innerHTML = `<b class="num">${fmt1(s / 1000)} km</b>${name ? ` ${name}` : ''} · ${isFinite(st.v) ? fmt0(st.v) + ' km/h' : '차 없음'}`;
    t.hidden = false; const w = t.offsetWidth; t.style.left = clamp(x - w / 2, 0, W - w) + 'px';
  },

  /* ---------- 노선 띠 (전 구간 정체 상황) ----------
     위: 나들목 이름 · 가운데: 차로마다 차 한 대 한 대 · 아래: 터널과 다리 */
  drawMap(cv, app) {
    const { ctx, W, H } = Shell.fit(cv);
    const c = app.corrA, L = c.L, nl = c.nLane + 1, ink = Shell.col('ink'), mute = Shell.col('mute');
    ctx.clearRect(0, 0, W, H);
    const x = (s) => s / L * (W - 8) + 4;
    const top = 20, bot = H - 9, laneH = (bot - top - 4) / nl;
    ctx.fillStyle = '#2a2e30'; ctx.fillRect(4, top, W - 8, bot - top);
    for (const st of app.road.structs) {
      const a = c.dir > 0 ? st.s0 : L - st.s1, b = c.dir > 0 ? st.s1 : L - st.s0;
      ctx.fillStyle = st.type === 'tunnel' ? '#7a6a9c' : '#3f8fc4';
      ctx.fillRect(x(a), bot + 2, Math.max(1.5, x(b) - x(a)), 5);
    }
    // 나들목 — 이름이 겹치면 건너뛴다
    ctx.font = "12px 'UI', sans-serif"; ctx.textBaseline = 'alphabetic';
    let last = -1e9;
    for (const ic of c.icLocal) {
      const xi = x(ic.s), w = ctx.measureText(ic.name).width, tx = clamp(xi - w / 2, 2, W - w - 2);
      ctx.fillStyle = ic.rest ? '#3f8fc4' : '#1f9a5f'; ctx.fillRect(xi - 1, top - 3, 2, bot - top + 3);
      if (tx > last + 8) { ctx.fillStyle = mute; ctx.fillText(ic.name, tx, 10); last = tx + w; }
    }
    const vfree = app.cfg.limit * KMH;
    for (let li = 0; li < c.lanes.length; li++) {
      const y = top + 2 + li * laneH, h = Math.max(1.5, laneH - 1.5);
      for (const v of c.lanes[li]) {
        if (v.isPlayer) continue;
        if (v.obstacle) { ctx.fillStyle = '#ff5a3c'; ctx.fillRect(x(v.s) - 1.5, y - 1, 4, h + 2); continue; }
        ctx.fillStyle = speedColor(v.v, vfree); ctx.fillRect(x(v.s), y, 1.8, h);
      }
    }
    // 내 차 · 관전 지점
    const mark = (s, col) => { const xs = x(s); ctx.fillStyle = col; ctx.fillRect(xs - 1, top - 2, 2, bot - top + 4); ctx.beginPath(); ctx.moveTo(xs - 6, top - 8); ctx.lineTo(xs + 6, top - 8); ctx.lineTo(xs, top + 1); ctx.closePath(); ctx.fill(); };
    ctx.strokeStyle = ink; mark(app.player.s, app.spec ? '#9aa3a4' : '#ffffff');
    { const xs = x(app.player.s); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(xs - 6, top - 8); ctx.lineTo(xs + 6, top - 8); ctx.lineTo(xs, top + 1); ctx.closePath(); ctx.stroke(); }
    if (app.spec) mark(app.spec.s, '#ff9f1a');
  },

  /* ---------- 분석 도표 ---------- */
  drawCharts() {
    const w = this.el.panel.classList;
    if (!w.contains('on') || !w.contains('wide')) return;
    this.drawFD(this.el.fdCv);
    this.drawST(this.el.stCv);
    this.fillStats();
  },

  /** 기본도표 — 밀도 대 교통량 */
  drawFD(cv) {
    const { ctx, W, H } = Shell.fit(cv, 300), c = this.app.corrA;
    const ink = Shell.col('ink'), mute = Shell.col('mute'), hair = Shell.col('hair');
    ctx.clearRect(0, 0, W, H);
    const kMax = 150, qMax = 2600, pad = 40;
    const px = (k) => pad + k / kMax * (W - pad - 10);
    const py = (q) => H - pad - q / qMax * (H - pad - 12);
    // 격자
    ctx.strokeStyle = hair; ctx.lineWidth = 1; ctx.fillStyle = mute; ctx.font = "12px 'UI', sans-serif";
    for (let k = 0; k <= kMax; k += 25) {
      ctx.beginPath(); ctx.moveTo(px(k), py(0)); ctx.lineTo(px(k), py(qMax)); ctx.stroke();
      ctx.fillText(k, px(k) - 6, H - pad + 16);
    }
    for (let q = 0; q <= qMax; q += 500) {
      ctx.beginPath(); ctx.moveTo(px(0), py(q)); ctx.lineTo(px(kMax), py(q)); ctx.stroke();
      ctx.fillText(q, 3, py(q) + 3);
    }
    // 소통 등급 경계 — 속도가 같은 점은 원점에서 뻗는 한 직선 위에 있다
    const LOSV = losCuts(this.app.cfg.limit);
    ctx.setLineDash([3, 3]); ctx.strokeStyle = mute;
    const at = (v, q) => [px(q / v), py(q)];
    for (let i = 0; i < LOSV.length; i++) {
      ctx.beginPath(); ctx.moveTo(px(0), py(0)); ctx.lineTo(...at(LOSV[i], qMax)); ctx.stroke();
      ctx.fillStyle = ink; const a = at((LOSV[i] + (i ? LOSV[i - 1] : LOSV[0] * 1.25)) / 2, qMax * 0.93);
      ctx.fillText('ABCDE'[i], a[0] - 4, a[1]);
    }
    ctx.fillText('F', ...at(23, qMax * 0.93));
    ctx.setLineDash([]);
    // 산점
    const pts = c.fd;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.k > kMax || p.q > qMax) continue;
      const age = 1 - i / pts.length;
      ctx.fillStyle = speedColor(p.v * KMH, this.app.cfg.limit * KMH);
      ctx.globalAlpha = 0.28 + 0.62 * (1 - age);
      ctx.fillRect(px(p.k) - 1.8, py(p.q) - 1.8, 3.6, 3.6);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink;
    ctx.fillText('밀도 (승용차/km/차로)', W - 132, H - 6);
    ctx.fillText('교통량 (승용차/시/차로)', pad + 4, 11);
  },

  /** 시공간 속도장 */
  drawST(cv) {
    const { ctx, W, H } = Shell.fit(cv, 420), c = this.app.corrA;
    const mute = Shell.col('mute'), hair = Shell.col('hair'), bg = parseInt((/^#(.{6})/.exec(Shell.col('cell')) || [0, 'eef0ee'])[1], 16);
    ctx.clearRect(0, 0, W, H);
    const rows = c.stRows;
    if (!rows.length) return;
    if (this.el.stLane.dataset.lanes !== String(c.nLane)) {
      this.el.stLane.innerHTML = '<option value="-1">모든 차로</option>' +
        Array.from({ length: c.nLane }, (_, i) => `<option value="${i}">${i + 1}차로</option>`).join('');
      this.el.stLane.dataset.lanes = String(c.nLane);
      this.el.stLane.value = '-1';
    }
    const laneFilter = Number(this.el.stLane.value);
    const laneIds = laneFilter < 0 ? Array.from({ length: c.nLane }, (_, i) => i) : [laneFilter];
    const queueRows = c.stQueueRows || [];
    let queueMax = 0;
    for (const row of queueRows) for (const lane of laneIds) queueMax = Math.max(queueMax, row[lane] || 0);
    const pad = 46, gw = Math.floor(W - pad - 4), gh = H - 32;
    const xSpan = c.L + queueMax;
    const bandH = gh / laneIds.length;
    const img = ctx.createImageData(gw, gh);
    const vfree = this.app.cfg.limit * KMH;
    for (let y = 0; y < gh; y++) {
      const band = Math.min(laneIds.length - 1, Math.floor(y / bandH));
      const localY = y - band * bandH;
      // 각 차로 띠마다 위가 과거, 아래가 현재다.
      const rowAt = Math.min(rows.length - 1,
        Math.floor(localY / Math.max(1, bandH - 1) * (rows.length - 1)));
      const r = rows[rowAt];
      if (!r) continue;
      const lane = laneIds[band];
      const qLen = queueRows[rowAt] ? queueRows[rowAt][lane] : 0;
      for (let x = 0; x < gw; x++) {
        const s = x / gw * xSpan - queueMax;
        let v;
        if (s < 0) v = -s <= qLen ? 0 : -1;
        else {
          const ci = Math.min(c.nCell - 1, Math.floor(s / c.cellLen));
          v = r[lane * c.nCell + ci];
        }
        const o = (y * gw + x) * 4;
        if (v < 0) { img.data[o] = bg >> 16; img.data[o + 1] = (bg >> 8) & 255; img.data[o + 2] = bg & 255; img.data[o + 3] = 255; continue; }
        const col = speedColor(v, vfree);
        const n = parseInt(col.slice(1), 16);
        img.data[o] = (n >> 16) & 255; img.data[o + 1] = (n >> 8) & 255; img.data[o + 2] = n & 255; img.data[o + 3] = 255;
      }
    }
    const off = this._off || (this._off = document.createElement('canvas')); off.width = gw; off.height = gh;   // 화소 밀도 2 에서도 1배로 만들어 늘린다
    off.getContext('2d').putImageData(img, 0, 0); ctx.drawImage(off, pad, 8, gw, gh);
    ctx.strokeStyle = hair; ctx.strokeRect(pad, 8, gw, gh);
    ctx.fillStyle = mute; ctx.font = "12px 'UI', sans-serif";
    for (let i = 0; i < laneIds.length; i++) {
      const y = 8 + i * bandH;
      ctx.fillText(`${laneIds[i] + 1}차로`, 3, y + bandH / 2 + 4);
      if (i > 0) {
        ctx.strokeStyle = '#ffffff88';
        ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(pad + gw, y); ctx.stroke();
      }
    }
    const xAt = s => pad + (s + queueMax) / xSpan * gw;
    if (queueMax > xSpan * 0.06) {
      const qLabel = queueMax < 1000 ? '−' + fmt0(queueMax) + 'm' : '−' + fmt1(queueMax / 1000) + 'km';
      ctx.fillText(qLabel, pad - 5, H - 6);
    }
    for (let s = 0; s <= c.L; s += 5000) { const t = (s / 1000) + 'km'; ctx.fillText(t, Math.min(xAt(s) - 8, W - ctx.measureText(t).width - 1), H - 6); };
    if (queueMax > 0) {
      ctx.strokeStyle = '#ffffff88';
      ctx.beginPath(); ctx.moveTo(xAt(0), 8); ctx.lineTo(xAt(0), 8 + gh); ctx.stroke();
    }
    const span = rows.length * c.stPeriod;
    ctx.fillText('지금', 3, 6 + gh);
    ctx.fillText('-' + Math.round(span / 60) + '분', 3, 17);
    // 인터체인지 위치
    ctx.strokeStyle = '#ffffff88';
    for (const ic of c.icLocal) {
      const x = xAt(ic.s);
      ctx.beginPath(); ctx.moveTo(x, 8); ctx.lineTo(x, 8 + gh); ctx.stroke();
    }
  },

  /** 통계 표 */
  fillStats() {
    const app = this.app, c = app.corrA, s = c.stat;
    const rows = [];
    const add = (k, v) => rows.push('<tr><th>' + k + '</th><td>' + v + '</td></tr>');
    add('모의 경과시간', mmss(app.simTime));
    add('구간 연장', fmt1(c.L / 1000) + ' km · ' + c.nLane + '차로');
    add('상류 유입 수요', fmt0(c.demandNow()) + ' 대/시 (' + fmt0(c.demandNow() / c.nLane) + ' 대/시/차로)');
    add('구간 내 차량', fmt0(c.count()) + ' 대  (상류 대기 ' + fmt0(c.upstreamQueue()) + ' 대)');
    const queued = c.upstreamQueueByLane(), queueM = c.upstreamQueueLengthByLane();
    add('상류 대기열 (차로별)', queued.map((n, i) =>
      `${i + 1}차로 ${fmt0(n)}대 · 약 ${fmt0(queueM[i])}m`).join(' · '));
    add('통과 완료', fmt0(s.exited) + ' 대');
    const meanTT = s.exited ? s.vehSec / s.exited : 0;
    const meanFF = s.exited ? (s.vehSec - s.delaySec) / s.exited : 0;
    add('평균 통행시간', mmss(meanTT) + '  (자유주행 기준 ' + mmss(meanFF) + ')');
    add('평균 지체', mmss(s.exited ? s.delaySec / s.exited : 0));
    add('통행시간지수 TTI', fmt2(meanFF > 0 ? meanTT / meanFF : 1));
    add('총 지체', fmt1(s.delaySec / 3600) + ' 대·시');
    const cls = s.byCls;
    for (const k in cls) {
      if (!cls[k].n) continue;
      add(VCLASS[k].name + ' 평균 통행시간', mmss(cls[k].tt / cls[k].n) +
        '  (지체 ' + mmss((cls[k].tt - cls[k].ff) / cls[k].n) + ')');
    }
    // 지금 있는 정체 — 머리가 병목에 붙은 것과 상류로 물러나는 것을 가른다
    const jams = c.jamList(), KIND = { fixed: '고정 정체', moving: '이동 정체', new: '방금 생긴 정체' };
    add('지금 정체', jams.length ? jams.length + ' 곳' : '없음');
    for (const z of jams.slice(-6)) {
      add(KIND[z.kind], `${fmt1(z.tail / 1000)}~${fmt1(z.head / 1000)} km` + (z.at && z.kind !== 'moving' ? ' · ' + z.at : '') +
        (z.kind === 'moving' ? ` · ${fmt0(-z.w)} km/h 로 물러남` : '') +
        ' · 1차로부터 ' + z.v.map((x) => isFinite(x) ? fmt0(x) : '-').join('/') + ' km/h');
    }
    // 검지기 요약
    let q = 0, v = 0, n = 0;
    for (const d of c.dets) {
      const h = d.hist.slice(-10);
      for (const r of h) { if (!r.q) continue; q += r.q; v += r.v * 3.6; n++; }
    }
    if (n) {
      add('최근 10분 평균 교통량', fmt0(q / n / c.nLane) + ' 대/시/차로');
      add('최근 10분 평균 속도', fmt1(v / n) + ' km/h');
    }
    let ramp = 0, took = 0;
    for (const r of c.onRamps) ramp += r.served;
    for (const r of c.offRamps) took += r.taken;
    add('램프 진입 / 유출', fmt0(ramp) + ' 대 / ' + fmt0(took) + ' 대');
    add('돌발상황', fmt0(c.incidents.length) + ' 건 진행 중');
    this.el.stats.innerHTML = '<table>' + rows.join('') + '</table>';
  },
};
