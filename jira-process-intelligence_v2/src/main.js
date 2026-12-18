import Chart from 'chart.js/auto';
import Papa from 'papaparse';
import JSZip from 'jszip';
import './style.css';
import {
  SOURCE_DASHBOARD_REF,
  createAggregator,
  comparePeriods,
  compareSnapshots,
  toProjectCsv,
  generateSyntheticDemo,
} from './lib/analytics.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmt = (n) => new Intl.NumberFormat('th-TH').format(n || 0);
const pct = (n) => `${((n || 0) * 100).toFixed(1)}%`;

const charts = {};
const destroyChart = (id) => {
  if (charts[id]) {
    charts[id].destroy();
    delete charts[id];
  }
};

const state = {
  data: null,
  afterSnapshot: null,
  dashInfo: null,
  tab: 'compare',
  trendMonths: 24,
  splitMonth: '',
  search: '',
  riskFilter: 'all',
  typeFilter: 'all',
  sortBy: 'openRisk',
  selectedProject: null,
  sim: {
    reportHrsBefore: 10,
    reportCutPct: 30,
    adoptionPct: 80,
    falseAlertPct: 12,
    backlogCutPct: 15,
    cycleCutPct: 12,
  },
};

const PILOT_STEPS_KEY = 'jpi_v2_pilot_checks';
const loadPilotChecks = () => {
  try { return JSON.parse(localStorage.getItem(PILOT_STEPS_KEY) || '{}'); } catch { return {}; }
};
const savePilotChecks = (obj) => {
  try { localStorage.setItem(PILOT_STEPS_KEY, JSON.stringify(obj)); } catch { /* ignore */ }
};

$('#app').innerHTML = `
<main class="wrap">
  <header class="top">
    <div>
      <div class="eyebrow">AI-POWERED SOFTWARE PROCESS INTELLIGENCE · V2.0</div>
      <h1>Jira Process Intelligence</h1>
      <div class="sub">วิเคราะห์งานค้าง ระยะเวลาปิดงาน คัดกรองความเสี่ยงเชิงอธิบาย (XAI) และเปรียบเทียบก่อน–หลังใช้งาน</div>
    </div>
    <div class="actions">
      <button id="btnDash">เชื่อมต่อ Dashboard เดิม</button>
      <label class="upload">อัปโหลด CSV / ZIP (หลัก)<input id="fileMain" type="file" accept=".csv,.zip" multiple></label>
      <button id="btnDemo">โหลดข้อมูลสาธิต UI</button>
      <button class="primary" id="btnZenodo">ดึงข้อมูล Zenodo</button>
    </div>
  </header>

  <div class="govbar">
    <b>ธรรมาภิบาลข้อมูล:</b> ไม่มีรายได้ ต้นทุน หรือข้อมูลส่วนบุคคล · คะแนนความเสี่ยงเป็น Heuristic Screening Rule ไม่ใช่ ML เต็มรูปแบบ · <b>ห้ามใช้ประเมินพนักงานรายบุคคล</b> ·
    <a href="${SOURCE_DASHBOARD_REF.zenodoUrl}" target="_blank" rel="noreferrer">Zenodo 14558684</a> ·
    <a href="${SOURCE_DASHBOARD_REF.url}" target="_blank" rel="noreferrer">Dashboard ต้นทาง</a>
  </div>

  <div id="statusBox" class="statusbox" hidden></div>
  <div id="sourceBanner" class="banner" hidden></div>

  <nav class="tabs" id="tabs">
    <button data-tab="compare" class="active">1. เทียบของเก่า vs ของใหม่</button>
    <button data-tab="issues">2. ปัญหา Dashboard &amp; คุณภาพข้อมูล</button>
    <button data-tab="risk">3. คัดกรองความเสี่ยง (XAI)</button>
    <button data-tab="predict">4. คาดการณ์แนวโน้ม (ต่อยอด)</button>
    <button data-tab="impact">5. ผลกระทบ &amp; แผนทดลอง 4 สัปดาห์</button>
  </nav>

  <section id="tab-compare"></section>
  <section id="tab-issues" hidden></section>
  <section id="tab-risk" hidden></section>
  <section id="tab-predict" hidden></section>
  <section id="tab-impact" hidden></section>

  <footer class="foot">
    สอดคล้องตาม <b>รายงานฉบับปรับปรุง AI-Powered Software Process Intelligence</b> (หัวข้อ 1.1 [8 องค์ประกอบ], 2 [2.1–2.6], 2.2, 3 [6 ด้าน], 4 [แผน 4 สัปดาห์] และ 5 [ข้อจำกัด])
  </footer>
</main>`;

function setStatus(msg, kind = 'info') {
  const box = $('#statusBox');
  if (!msg) {
    box.hidden = true;
    return;
  }
  box.className = `statusbox ${kind}`;
  box.textContent = msg;
  box.hidden = false;
}

function renderBanner() {
  const b = $('#sourceBanner');
  if (!state.data) {
    b.hidden = true;
    return;
  }
  b.hidden = false;
  if (state.data.isSynthetic) {
    b.className = 'banner warn';
    b.innerHTML = '<b>โหมดสาธิตโครงสร้างระบบ (Synthetic Data):</b> ตัวเลขที่แสดงเป็นข้อมูลจำลองเพื่อทดสอบกราฟและตาราง ไม่ใช่ข้อมูลจริงของ Red Hat กรุณากด "ดึงข้อมูล Zenodo" หรือ "อัปโหลด CSV / ZIP" เพื่อวิเคราะห์จริง';
  } else {
    b.className = 'banner ok';
    b.innerHTML = `<b>แหล่งข้อมูลที่โหลดอยู่:</b> ${esc(state.data.source)} · ใช้ได้ <b>${fmt(state.data.total)}</b> แถว จาก <b>${fmt(state.data.projects)}</b> โครงการ · ตัดแถวซ้ำ <b>${fmt(state.data.audit?.duplicatesRemoved)}</b> แถว · Snapshot: <b>${esc(state.data.snapshot)}</b>`;
  }
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  ['compare', 'issues', 'risk', 'predict', 'impact'].forEach((t) => {
    $(`#tab-${t}`).hidden = t !== tab;
  });
  renderActiveTab();
}

function renderActiveTab() {
  renderBanner();
  if (state.tab === 'compare') renderCompare();
  if (state.tab === 'issues') renderIssues();
  if (state.tab === 'risk') renderRisk();
  if (state.tab === 'predict') renderPredict();
  if (state.tab === 'impact') renderImpact();
}

function deltaBadge(val, suffix = '%', goodWhenUp = true) {
  if (val === null || Number.isNaN(val) || !Number.isFinite(val)) return '<span class="delta neu">—</span>';
  const good = goodWhenUp ? val >= 0 : val <= 0;
  const arrow = val > 0 ? '▲' : val < 0 ? '▼' : '•';
  return `<span class="delta ${good ? 'good' : 'bad'}">${arrow} ${Math.abs(val).toFixed(1)}${suffix}</span>`;
}

function getSimMetrics() {
  const s = state.sim;
  const d = state.data;
  const hrsAfter = +(s.reportHrsBefore * (1 - s.reportCutPct / 100)).toFixed(1);
  const hrsSavedYear = Math.round((s.reportHrsBefore - hrsAfter) * 52);
  const baseOpen = d?.open || 1000;
  const simOpenAfter = Math.round(baseOpen * (1 - s.backlogCutPct / 100));
  const baseCycle = d?.medianCycleDays ?? 30;
  const simCycleAfter = +(baseCycle * (1 - s.cycleCutPct / 100)).toFixed(1);
  return { hrsAfter, hrsSavedYear, baseOpen, simOpenAfter, baseCycle, simCycleAfter };
}

function updateSimDOM() {
  const s = state.sim;
  const m = getSimMetrics();
  const map = {
    '#lblHrs': `${s.reportHrsBefore}`,
    '#lblCut': `${s.reportCutPct}%`,
    '#lblAdopt': `${s.adoptionPct}%`,
    '#lblFalse': `${s.falseAlertPct}%`,
    '#lblBacklog': `${s.backlogCutPct}%`,
    '#lblCycle': `${s.cycleCutPct}%`,
    '#kpiSimHrs': `${s.reportHrsBefore} → ${m.hrsAfter} ชม.`,
    '#kpiSimHrsNote': `ประหยัด ~${fmt(m.hrsSavedYear)} ชม./ปี`,
    '#kpiSimAdopt': `${s.adoptionPct}%`,
    '#kpiSimOpen': `${fmt(m.baseOpen)} → ${fmt(m.simOpenAfter)}`,
    '#kpiSimOpenNote': `▼ ${s.backlogCutPct}% (เทียบฐาน)`,
    '#kpiSimCycle': `${m.baseCycle} → ${m.simCycleAfter} วัน`,
    '#kpiSimCycleNote': `▼ ${s.cycleCutPct}% (เทียบฐาน)`,
  };
  for (const [sel, val] of Object.entries(map)) {
    const node = $(sel);
    if (node) node.textContent = val;
  }
  const adoptBadge = $('#kpiSimAdoptNote');
  if (adoptBadge) {
    adoptBadge.textContent = s.adoptionPct >= 80 ? 'ผ่านเป้าหมาย (≥80%)' : 'ต่ำกว่าเป้าหมาย (≥80%)';
    adoptBadge.className = `delta ${s.adoptionPct >= 80 ? 'good' : 'bad'}`;
  }
  const falseBadge = $('#kpiSimFalseNote');
  if (falseBadge) {
    falseBadge.textContent = `False Alert ${s.falseAlertPct}% ${s.falseAlertPct <= 15 ? '(อยู่ในเกณฑ์เฝ้าระวัง)' : '(ควรปรับเกณฑ์)'}`;
    falseBadge.className = `delta ${s.falseAlertPct <= 15 ? 'good' : 'bad'}`;
  }
  if (charts.chartSim) {
    charts.chartSim.data.datasets[0].data = [s.reportHrsBefore, 100, 100];
    charts.chartSim.data.datasets[1].data = [m.hrsAfter, 100 - s.backlogCutPct, 100 - s.cycleCutPct];
    charts.chartSim.update('none');
  }
}

function renderCompare() {
  const el = $('#tab-compare');
  const d = state.data;
  const audit = d?.audit;
  const scraped = state.dashInfo?.scraped;

  const featureRows = [
    ['การนำเข้า & ตรวจสอบข้อมูล', 'อ่าน HTML หน้าเว็บสรุปอย่างเดียว', 'ดึง Zenodo / อัปโหลด CSV–ZIP + Audit Log แถวซ้ำ/วันที่เสีย/Resolved<Created'],
    ['ตัวชี้วัด Cycle Time', 'แสดงเฉพาะค่าเฉลี่ย (Avg)', 'แสดงทั้ง Mean, Median, P75, P90 แยก Project และ Issue Type'],
    ['การคัดกรองความเสี่ยง', 'ไม่มีเหตุผลประกอบ / สูตร server–client ต่างกัน', 'สูตรเดียวทั้งระบบ (0–100) + Explainable AI บอกเหตุผลทุกคะแนน'],
    ['การคาดการณ์แนวโน้ม', 'ดูข้อมูลย้อนหลังเท่านั้น', 'พยากรณ์แนวโน้ม 6 เดือนพร้อม R² + Checklist ความพร้อม ML'],
    ['การประเมินผลธุรกิจ', 'ไม่มีตัวชี้วัดก่อน–หลัง', 'เทียบช่วงเวลาจริง + Snapshot จริง + Pilot Simulator + แผน 4 สัปดาห์'],
  ];

  let realCompareHtml = `
    <div class="empty-inline">
      ยังไม่ได้โหลดข้อมูล — กด <b>"โหลดข้อมูลสาธิต UI"</b>, <b>"ดึงข้อมูล Zenodo"</b> หรือ <b>"อัปโหลด CSV / ZIP"</b> เพื่อเปรียบเทียบช่วงเวลาก่อน–หลังจริง
    </div>`;

  if (d && d.monthly.length >= 2) {
    if (!state.splitMonth) {
      const midIdx = Math.floor(d.monthly.length / 2);
      state.splitMonth = d.monthly[Math.max(1, midIdx)].month;
    }
    const opts = d.monthly.slice(1).map((m) => `<option value="${m.month}" ${m.month === state.splitMonth ? 'selected' : ''}>${m.month}</option>`).join('');
    const pCmp = comparePeriods(d.monthly, state.splitMonth);
    const snapCmp = state.afterSnapshot ? compareSnapshots(d, state.afterSnapshot) : null;

    if (snapCmp) {
      const b = snapCmp.before;
      const a = snapCmp.after;
      const pctDiff = (x, y) => (x ? ((y - x) / x) * 100 : null);
      realCompareHtml = `
        <div class="callout-ok">
          <span>กำลังเทียบ <b>2 Snapshot ที่อัปโหลดแยกไฟล์</b>: Baseline (${esc(b.label)}) vs After (${esc(a.label)})</span>
          <button id="btnClearAfter" class="mini">ล้างไฟล์ After</button>
        </div>
        <div class="kpis kpi4">
          <div class="kpi"><span>งานค้าง (Open)</span><strong>${fmt(b.open)} → ${fmt(a.open)}</strong>${deltaBadge(pctDiff(b.open, a.open), '%', false)}</div>
          <div class="kpi"><span>อัตราปิดงาน</span><strong>${pct(b.closeRate)} → ${pct(a.closeRate)}</strong>${deltaBadge((a.closeRate - b.closeRate) * 100, ' pp', true)}</div>
          <div class="kpi"><span>Median Cycle Time</span><strong>${b.medianCycleDays} → ${a.medianCycleDays} วัน</strong>${deltaBadge(pctDiff(b.medianCycleDays, a.medianCycleDays), '%', false)}</div>
          <div class="kpi"><span>โครงการเสี่ยงสูง</span><strong>${b.highRiskProjects} → ${a.highRiskProjects}</strong>${deltaBadge(a.highRiskProjects - b.highRiskProjects, ' โครงการ', false)}</div>
        </div>
        <div class="chart"><canvas id="chartPeriodCmp"></canvas></div>`;
    } else if (pCmp) {
      const b = pCmp.before;
      const a = pCmp.after;
      const pctDiff = (x, y) => (x ? ((y - x) / x) * 100 : null);
      realCompareHtml = `
        <div class="toolbar">
          <label>เดือนตัดแบ่ง ก่อน (Baseline) / หลัง (Evaluation): <select id="splitMonth">${opts}</select></label>
          <label class="upload mini">อัปโหลดไฟล์ "หลังใช้งาน" แยกอีกไฟล์<input id="fileAfter" type="file" accept=".csv,.zip"></label>
        </div>
        <div class="kpis kpi4">
          <div class="kpi"><span>งานเข้าเฉลี่ย/เดือน</span><strong>${fmt(Math.round(b.avgCreatedPerMonth))} → ${fmt(Math.round(a.avgCreatedPerMonth))}</strong>${deltaBadge(pctDiff(b.avgCreatedPerMonth, a.avgCreatedPerMonth), '%', false)}</div>
          <div class="kpi"><span>งานปิดเฉลี่ย/เดือน</span><strong>${fmt(Math.round(b.avgResolvedPerMonth))} → ${fmt(Math.round(a.avgResolvedPerMonth))}</strong>${deltaBadge(pctDiff(b.avgResolvedPerMonth, a.avgResolvedPerMonth), '%', true)}</div>
          <div class="kpi"><span>อัตราปิดงาน (Closure Rate)</span><strong>${pct(b.closureRate)} → ${pct(a.closureRate)}</strong>${deltaBadge((a.closureRate - b.closureRate) * 100, ' pp', true)}</div>
          <div class="kpi"><span>ส่วนต่างงานค้างสุทธิ (Created − Resolved)</span><strong>${fmt(b.netBacklog)} → ${fmt(a.netBacklog)}</strong>${deltaBadge(a.netBacklog - b.netBacklog, ' งาน', false)}</div>
        </div>
        <div class="chart"><canvas id="chartPeriodCmp"></canvas></div>`;
    }
  }

  const s = state.sim;
  const m = getSimMetrics();

  el.innerHTML = `
    <div class="panel">
      <h2>เทียบข้อมูลต้นทาง (Dashboard เดิม) vs ไฟล์ที่ประมวลผลจริง (Data Reconciliation)</h2>
      <div class="tablewrap">
        <table>
          <thead><tr><th>รายการ</th><th>Dashboard เดิม (รายงาน)</th><th>ดึง HTML สด</th><th>ผลจากระบบใหม่ (CSV/ZIP)</th><th>หมายเหตุ</th></tr></thead>
          <tbody>
            <tr><td>จำนวน Issue</td><td>${fmt(SOURCE_DASHBOARD_REF.issues)}</td><td>${scraped?.issueCount ? fmt(scraped.issueCount) : '—'}</td><td>${audit ? fmt(audit.validRows) : '—'}</td><td>Zenodo ระบุราว ~490,000 PBIs ต่างจากขั้นตอนทำความสะอาด</td></tr>
            <tr><td>จำนวน Projects</td><td>${fmt(SOURCE_DASHBOARD_REF.projects)}</td><td>${scraped?.projectCount ? fmt(scraped.projectCount) : '—'}</td><td>${d ? fmt(d.projects) : '—'}</td><td>ควรตรวจสอบนิยามการนับระบบก่อนสรุปผล</td></tr>
            <tr><td>แถวซ้ำที่ตัดออก</td><td>${fmt(SOURCE_DASHBOARD_REF.duplicatesRemoved)}</td><td>${scraped?.duplicatesRemoved ? fmt(scraped.duplicatesRemoved) : '—'}</td><td>${audit ? fmt(audit.duplicatesRemoved) : '—'}</td><td>ตรวจจาก Issue key ซ้ำ</td></tr>
            <tr><td>วันที่ข้อมูล (Snapshot)</td><td>${SOURCE_DASHBOARD_REF.snapshotDate}</td><td>—</td><td>${d ? esc(d.snapshot) : '—'}</td><td>ใช้วัดอายุงานที่ยังไม่ Resolved</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <h2>โหมด A: เปรียบเทียบของเก่า vs ของใหม่จากข้อมูลที่นำเข้า (Baseline vs Evaluation)</h2>
      ${realCompareHtml}
    </div>

    <div class="panel sim-panel">
      <div class="sim-badge">โหมด B: แบบจำลองเป้าหมายทดลอง 4 สัปดาห์ (Simulation — ไม่ใช่ผลจริงที่เกิดขึ้นแล้ว)</div>
      <h2>จำลองผลกระทบหลังนำเทคโนโลยีมาใช้งาน (เทียบก่อน–หลังตามข้อ 3 และ 4)</h2>
      <div class="grid">
        <div class="sliders">
          <label>เวลาทำรายงานเดิม (ชม./สัปดาห์): <b id="lblHrs">${s.reportHrsBefore}</b><input id="sHrs" type="range" min="2" max="40" value="${s.reportHrsBefore}"></label>
          <label>เป้าหมายลดเวลาทำรายงาน (%): <b id="lblCut">${s.reportCutPct}%</b> (เป้ารายงาน ≥30%)<input id="sCut" type="range" min="0" max="80" value="${s.reportCutPct}"></label>
          <label>อัตราทีมทดลองใช้งานจริง (%): <b id="lblAdopt">${s.adoptionPct}%</b> (เป้ารายงาน ≥80%)<input id="sAdopt" type="range" min="0" max="100" value="${s.adoptionPct}"></label>
          <label>อัตราการแจ้งเตือนผิดพลาด False Alert (%): <b id="lblFalse">${s.falseAlertPct}%</b><input id="sFalse" type="range" min="0" max="50" value="${s.falseAlertPct}"></label>
          <label>สมมติฐานลดงานค้างสะสม (%): <b id="lblBacklog">${s.backlogCutPct}%</b><input id="sBacklog" type="range" min="0" max="50" value="${s.backlogCutPct}"></label>
          <label>สมมติฐานลด Median Cycle Time (%): <b id="lblCycle">${s.cycleCutPct}%</b><input id="sCycle" type="range" min="0" max="50" value="${s.cycleCutPct}"></label>
        </div>
        <div>
          <div class="kpis kpi2">
            <div class="kpi"><span>เวลาทำรายงาน/สัปดาห์</span><strong id="kpiSimHrs">${s.reportHrsBefore} → ${m.hrsAfter} ชม.</strong><span id="kpiSimHrsNote" class="delta good">ประหยัด ~${fmt(m.hrsSavedYear)} ชม./ปี</span></div>
            <div class="kpi"><span>เกณฑ์ยอมรับผู้ใช้</span><strong id="kpiSimAdopt">${s.adoptionPct}%</strong><span id="kpiSimAdoptNote" class="delta ${s.adoptionPct >= 80 ? 'good' : 'bad'}">${s.adoptionPct >= 80 ? 'ผ่านเป้าหมาย (≥80%)' : 'ต่ำกว่าเป้าหมาย (≥80%)'}</span><div id="kpiSimFalseNote" class="delta ${s.falseAlertPct <= 15 ? 'good' : 'bad'}" style="margin-top:3px">False Alert ${s.falseAlertPct}% ${s.falseAlertPct <= 15 ? '(อยู่ในเกณฑ์เฝ้าระวัง)' : '(ควรปรับเกณฑ์)'}</div></div>
            <div class="kpi"><span>งานค้าง (จำลอง)</span><strong id="kpiSimOpen">${fmt(m.baseOpen)} → ${fmt(m.simOpenAfter)}</strong><span id="kpiSimOpenNote" class="delta good">▼ ${s.backlogCutPct}% (เทียบฐาน)</span></div>
            <div class="kpi"><span>Median Cycle Time (จำลอง)</span><strong id="kpiSimCycle">${m.baseCycle} → ${m.simCycleAfter} วัน</strong><span id="kpiSimCycleNote" class="delta good">▼ ${s.cycleCutPct}% (เทียบฐาน)</span></div>
          </div>
          <div class="chart small"><canvas id="chartSim"></canvas></div>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2>เทียบความสามารถ: ระบบเดิม (Static Dashboard) vs ระบบใหม่ (AI-Powered Process Intelligence v2)</h2>
      <div class="tablewrap">
        <table>
          <thead><tr><th>ด้าน</th><th>ระบบเดิม</th><th>ระบบใหม่ (v2)</th></tr></thead>
          <tbody>${featureRows.map(([a, b, c]) => `<tr><td><b>${a}</b></td><td>${b}</td><td class="hi">${c}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </div>
  `;

  if (d && d.monthly.length >= 2) {
    if (state.afterSnapshot) {
      const snapCmp = compareSnapshots(d, state.afterSnapshot);
      destroyChart('chartPeriodCmp');
      charts.chartPeriodCmp = new Chart($('#chartPeriodCmp'), {
        type: 'bar',
        data: {
          labels: ['Open Backlog', 'Median Cycle (วัน)', 'P90 Cycle (วัน)', 'High-Risk Projects'],
          datasets: [
            { label: 'ก่อน (Baseline)', data: [snapCmp.before.open, snapCmp.before.medianCycleDays, snapCmp.before.p90CycleDays, snapCmp.before.highRiskProjects], backgroundColor: '#64748b' },
            { label: 'หลัง (After)', data: [snapCmp.after.open, snapCmp.after.medianCycleDays, snapCmp.after.p90CycleDays, snapCmp.after.highRiskProjects], backgroundColor: '#10b981' },
          ],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#dbeafe' } } }, scales: { x: { ticks: { color: '#9fb0c9' } }, y: { ticks: { color: '#9fb0c9' } } } },
      });
      $('#btnClearAfter')?.addEventListener('click', () => {
        state.afterSnapshot = null;
        renderCompare();
      });
    } else {
      const pCmp = comparePeriods(d.monthly, state.splitMonth);
      destroyChart('chartPeriodCmp');
      charts.chartPeriodCmp = new Chart($('#chartPeriodCmp'), {
        type: 'bar',
        data: {
          labels: ['งานเข้าเฉลี่ย/เดือน', 'งานปิดเฉลี่ย/เดือน', 'อัตราปิดงาน (%)'],
          datasets: [
            { label: `ก่อน ${state.splitMonth} (${pCmp.before.months} เดือน)`, data: [Math.round(pCmp.before.avgCreatedPerMonth), Math.round(pCmp.before.avgResolvedPerMonth), +(pCmp.before.closureRate * 100).toFixed(1)], backgroundColor: '#64748b' },
            { label: `ตั้งแต่ ${state.splitMonth} (${pCmp.after.months} เดือน)`, data: [Math.round(pCmp.after.avgCreatedPerMonth), Math.round(pCmp.after.avgResolvedPerMonth), +(pCmp.after.closureRate * 100).toFixed(1)], backgroundColor: '#3b82f6' },
          ],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#dbeafe' } } }, scales: { x: { ticks: { color: '#9fb0c9' } }, y: { ticks: { color: '#9fb0c9' } } } },
      });
      $('#splitMonth')?.addEventListener('change', (e) => {
        state.splitMonth = e.target.value;
        renderCompare();
      });
      $('#fileAfter')?.addEventListener('change', async (e) => {
        if (!e.target.files.length) return;
        const parsed = await parseUploadedFiles([...e.target.files], 'ไฟล์หลังใช้งาน (After Snapshot)');
        if (parsed) {
          state.afterSnapshot = parsed;
          renderCompare();
        }
      });
    }
  }

  destroyChart('chartSim');
  charts.chartSim = new Chart($('#chartSim'), {
    type: 'bar',
    data: {
      labels: ['ชม.ทำรายงาน/สัปดาห์', 'งานค้าง (% เทียบฐาน)', 'Median Cycle (% เทียบฐาน)'],
      datasets: [
        { label: 'ก่อนใช้งาน (Before)', data: [s.reportHrsBefore, 100, 100], backgroundColor: '#64748b' },
        { label: 'หลังใช้งาน (เป้าหมายจำลอง)', data: [m.hrsAfter, 100 - s.backlogCutPct, 100 - s.cycleCutPct], backgroundColor: '#22c55e' },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#dbeafe' } } }, scales: { x: { ticks: { color: '#9fb0c9' } }, y: { ticks: { color: '#9fb0c9' } } } },
  });

  [
    ['#sHrs', 'reportHrsBefore'],
    ['#sCut', 'reportCutPct'],
    ['#sAdopt', 'adoptionPct'],
    ['#sFalse', 'falseAlertPct'],
    ['#sBacklog', 'backlogCutPct'],
    ['#sCycle', 'cycleCutPct'],
  ].forEach(([id, key]) => {
    $(id)?.addEventListener('input', (e) => {
      state.sim[key] = Number(e.target.value);
      updateSimDOM();
    });
  });
}

function renderIssues() {
  const el = $('#tab-issues');
  const d = state.data;
  if (!d) {
    el.innerHTML = '<div class="panel empty-inline">กรุณาโหลดข้อมูล Zenodo, อัปโหลด CSV/ZIP หรือกด "โหลดข้อมูลสาธิต UI" เพื่อดูผลวิเคราะห์ปัญหา 2.1–2.6</div>';
    return;
  }
  const a = d.audit || {};
  el.innerHTML = `
    <div class="kpis kpi6">
      <div class="kpi"><span>Valid Issues</span><strong>${fmt(d.total)}</strong></div>
      <div class="kpi"><span>โครงการ</span><strong>${fmt(d.projects)}</strong></div>
      <div class="kpi"><span>อัตราปิดงาน</span><strong>${pct(d.closeRate)}</strong></div>
      <div class="kpi"><span>งานค้าง (Open)</span><strong>${fmt(d.open)}</strong></div>
      <div class="kpi"><span>Median Cycle</span><strong>${d.medianCycleDays ?? '—'} วัน</strong></div>
      <div class="kpi"><span>P90 Cycle</span><strong>${d.p90CycleDays ?? '—'} วัน</strong></div>
    </div>

    <div class="panel">
      <div class="toolbar">
        <h2>แนวโน้มงานเข้า vs งานปิด (2.1 Backlog Flow)</h2>
        <select id="trendRange">
          <option value="12" ${state.trendMonths === 12 ? 'selected' : ''}>12 เดือนล่าสุด</option>
          <option value="24" ${state.trendMonths === 24 ? 'selected' : ''}>24 เดือนล่าสุด</option>
          <option value="60" ${state.trendMonths === 60 ? 'selected' : ''}>60 เดือนล่าสุด</option>
          <option value="999" ${state.trendMonths === 999 ? 'selected' : ''}>ทั้งหมด</option>
        </select>
      </div>
      <div class="chart"><canvas id="chartTrend"></canvas></div>
    </div>

    <div class="grid">
      <div class="panel">
        <h2>Issue Type &amp; Median Cycle Time (2.2)</h2>
        <div class="tablewrap">
          <table>
            <thead><tr><th>Issue Type</th><th>จำนวน</th><th>ปิดแล้ว</th><th>Median</th><th>P90</th></tr></thead>
            <tbody>${d.types.slice(0, 10).map((t) => `<tr><td>${esc(t.type)}</td><td>${fmt(t.count)}</td><td>${pct(t.closeRate)}</td><td>${t.medianCycleDays ?? '—'} วัน</td><td>${t.p90CycleDays ?? '—'} วัน</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </div>
      <div class="panel">
        <h2>สัดส่วนสถานะงาน (Status Breakdown)</h2>
        <div class="chart small"><canvas id="chartStatus"></canvas></div>
      </div>
    </div>

    <div class="panel">
      <h2>บันทึกการทำความสะอาดข้อมูล (1.1 #2 Data Cleaning Audit Log &amp; 2.5)</h2>
      <div class="kpis kpi5">
        <div class="kpi"><span>แถวดิบทั้งหมด</span><strong>${fmt(a.rawRows)}</strong></div>
        <div class="kpi"><span>ผ่านเกณฑ์ (Valid)</span><strong>${fmt(a.validRows)}</strong></div>
        <div class="kpi"><span>ตัด Issue Key ซ้ำ</span><strong>${fmt(a.duplicatesRemoved)}</strong></div>
        <div class="kpi"><span>Created หาย/ผิดรูปแบบ</span><strong>${fmt(a.missingOrInvalidCreated)}</strong></div>
        <div class="kpi"><span>Resolved &lt; Created</span><strong>${fmt(a.negativeCycleFlagged)}</strong></div>
      </div>
    </div>

    <div class="panel">
      <h2>ตารางจับคู่ปัญหา 2.1–2.6 กับเทคโนโลยีที่แก้ปัญหา (หัวข้อ 2.2 ในรายงาน)</h2>
      <div class="tablewrap">
        <table>
          <thead><tr><th>ประเด็นปัญหา</th><th>วิธีที่เทคโนโลยีแก้ไข</th></tr></thead>
          <tbody>
            <tr><td>2.1 งานค้างสะสม (Backlog)</td><td>คำนวณ Created, Resolved, Open และอัตราปิดงานรายเดือนเพื่อแจ้งเตือนเมื่อเกินกำลังปิดงาน</td></tr>
            <tr><td>2.2 ระยะเวลาปิดงานนาน</td><td>ใช้ Median / P75 / P90 แยก Project และ Issue Type แทนค่าเฉลี่ยรวมค่าเดียว</td></tr>
            <tr><td>2.3 ความแตกต่างระหว่างโครงการ</td><td>เปรียบเทียบ KPI เกณฑ์เดียวกัน พร้อมตัวกรองค้นหาและคะแนนความเสี่ยงรายโครงการ</td></tr>
            <tr><td>2.4 มองไม่เห็นจุดคอขวดภายใน</td><td>ชี้จุดเสี่ยงจากข้อมูลที่มีได้ แต่ต้องเพิ่ม Status Transition Event Log เพื่อทำ Process Mining จริง</td></tr>
            <tr><td>2.5 ข้อจำกัดคุณภาพข้อมูล</td><td>บันทึกจำนวนแถวซ้ำ วันที่เสีย และค่าผิดปกติใน Audit Log ก่อนนำไปคำนวณ KPI</td></tr>
            <tr><td>2.6 ตีความผลกระทบธุรกิจ</td><td>แยกจำนวน Issue ออกจากรายได้/ต้นทุนจริง พร้อมระบุขอบเขตข้อจำกัดอย่างโปร่งใส</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  `;

  const slice = d.monthly.slice(-state.trendMonths);
  destroyChart('chartTrend');
  charts.chartTrend = new Chart($('#chartTrend'), {
    type: 'line',
    data: {
      labels: slice.map((x) => x.month),
      datasets: [
        { label: 'งานที่สร้าง', data: slice.map((x) => x.created), borderColor: '#60a5fa', backgroundColor: '#60a5fa22', tension: 0.25 },
        { label: 'งานที่ปิด', data: slice.map((x) => x.resolved), borderColor: '#34d399', backgroundColor: '#34d39922', tension: 0.25 },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#dbeafe' } } }, scales: { x: { ticks: { color: '#9fb0c9' } }, y: { ticks: { color: '#9fb0c9' } } } },
  });

  const topSt = d.statuses.slice(0, 7);
  destroyChart('chartStatus');
  charts.chartStatus = new Chart($('#chartStatus'), {
    type: 'doughnut',
    data: {
      labels: topSt.map((s) => s.status),
      datasets: [{ data: topSt.map((s) => s.count), backgroundColor: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#64748b'] }],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: '#dbeafe', font: { size: 11 } } } } },
  });

  $('#trendRange')?.addEventListener('change', (e) => {
    state.trendMonths = Number(e.target.value);
    renderIssues();
  });
}

function getFilteredProjects() {
  const d = state.data;
  if (!d) return [];
  let list = [...(d.projectsAll || [])];
  if (state.search) {
    const q = state.search.toLowerCase();
    list = list.filter((p) => p.project.toLowerCase().includes(q) || (p.name || '').toLowerCase().includes(q));
  }
  if (state.riskFilter !== 'all') list = list.filter((p) => p.riskLevel === state.riskFilter);
  if (state.typeFilter !== 'all') list = list.filter((p) => (p.typesList || []).includes(state.typeFilter));
  list.sort((a, b) => (b[state.sortBy] ?? -1) - (a[state.sortBy] ?? -1));
  return list;
}

function updateRiskListDOM() {
  const d = state.data;
  const tbody = $('#riskTbody');
  const xai = $('#xaiContainer');
  const cnt = $('#riskCount');
  if (!d || !tbody) return;
  const list = getFilteredProjects();
  if (cnt) cnt.textContent = `แสดง ${Math.min(list.length, 60)} จาก ${list.length} โครงการที่ตรงเงื่อนไข`;

  const sel = state.selectedProject
    ? list.find((p) => p.project === state.selectedProject) || d.projectsAll.find((p) => p.project === state.selectedProject)
    : null;

  if (xai) {
    if (sel) {
      xai.innerHTML = `
        <div class="xai-box">
          <h3>คำอธิบายคะแนน (Explainable AI): ${esc(sel.project)} — ${esc(sel.name)} <span class="risk ${sel.riskLevel}">${sel.openRisk}/100</span></h3>
          <div class="subbars">
            <div>สัดส่วนงานค้าง (0–35): <b>${sel.riskBreakdown.backlog}</b><div class="mini-bar"><i style="width:${(sel.riskBreakdown.backlog / 35) * 100}%;background:#3b82f6"></i></div></div>
            <div>Cycle Time เทียบค่ากลาง (0–30): <b>${sel.riskBreakdown.cycle}</b><div class="mini-bar"><i style="width:${(sel.riskBreakdown.cycle / 30) * 100}%;background:#f59e0b"></i></div></div>
            <div>ช่องว่างอัตราปิดงาน (0–20): <b>${sel.riskBreakdown.closure}</b><div class="mini-bar"><i style="width:${(sel.riskBreakdown.closure / 20) * 100}%;background:#ef4444"></i></div></div>
            <div>แรงกดดัน Open/Resolved (0–15): <b>${sel.riskBreakdown.pressure}</b><div class="mini-bar"><i style="width:${(sel.riskBreakdown.pressure / 15) * 100}%;background:#8b5cf6"></i></div></div>
          </div>
          <ul>${sel.riskReasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        </div>`;
    } else {
      xai.innerHTML = '';
    }
  }

  tbody.innerHTML = list.slice(0, 60).map((p) => `
    <tr class="clickable ${state.selectedProject === p.project ? 'selected' : ''}" data-proj="${esc(p.project)}">
      <td><b>${esc(p.project)}</b></td>
      <td>${fmt(p.created)}</td>
      <td>${fmt(p.open)}</td>
      <td>${pct(p.closeRate)}</td>
      <td>${p.medianCycleDays ?? '—'} วัน</td>
      <td>${p.p90CycleDays ?? '—'} วัน</td>
      <td><span class="risk ${p.riskLevel}">${p.openRisk}/100</span></td>
      <td class="reasons">${esc((p.riskReasons || [])[0] || '')}</td>
    </tr>`).join('') || '<tr><td colspan="8" style="text-align:center;color:#9fb6d4;padding:22px">ไม่พบโครงการที่ตรงกับตัวกรอง</td></tr>';

  tbody.querySelectorAll('tr[data-proj]').forEach((tr) => {
    tr.addEventListener('click', () => {
      state.selectedProject = tr.dataset.proj;
      updateRiskListDOM();
    });
  });
}

function renderRisk() {
  const el = $('#tab-risk');
  const d = state.data;
  if (!d) {
    el.innerHTML = '<div class="panel empty-inline">กรุณาโหลดข้อมูลเพื่อใช้โมดูลคัดกรองความเสี่ยงและ Explainable AI</div>';
    return;
  }

  const typeOpts = d.types.slice(0, 15).map((t) => `<option value="${esc(t.type)}" ${state.typeFilter === t.type ? 'selected' : ''}>${esc(t.type)}</option>`).join('');

  el.innerHTML = `
    <div class="panel">
      <div class="toolbar wrap-controls">
        <h2>คัดกรองความเสี่ยงโครงการ (Explainable AI — 1.1 #4, #6)</h2>
        <button id="btnExportCsv" class="mini">ส่งออก CSV รายงานประชุม</button>
      </div>
      <div class="filters">
        <input id="fSearch" type="search" placeholder="ค้นหา Project..." value="${esc(state.search)}">
        <select id="fRisk">
          <option value="all" ${state.riskFilter === 'all' ? 'selected' : ''}>ทุกระดับความเสี่ยง</option>
          <option value="high" ${state.riskFilter === 'high' ? 'selected' : ''}>สูง (≥65)</option>
          <option value="mid" ${state.riskFilter === 'mid' ? 'selected' : ''}>กลาง (35–64)</option>
          <option value="low" ${state.riskFilter === 'low' ? 'selected' : ''}>ต่ำ (&lt;35)</option>
        </select>
        <select id="fType"><option value="all">ทุก Issue Type</option>${typeOpts}</select>
        <select id="fSort">
          <option value="openRisk" ${state.sortBy === 'openRisk' ? 'selected' : ''}>เรียงตาม: คะแนนความเสี่ยง</option>
          <option value="open" ${state.sortBy === 'open' ? 'selected' : ''}>เรียงตาม: งานค้าง</option>
          <option value="medianCycleDays" ${state.sortBy === 'medianCycleDays' ? 'selected' : ''}>เรียงตาม: Median Cycle</option>
          <option value="p90CycleDays" ${state.sortBy === 'p90CycleDays' ? 'selected' : ''}>เรียงตาม: P90 Cycle</option>
        </select>
        <span id="riskCount" class="foot" style="margin:0;align-self:center"></span>
      </div>
      <div id="xaiContainer"></div>
      <div class="tablewrap">
        <table>
          <thead><tr><th>Project</th><th>ทั้งหมด</th><th>ค้าง</th><th>ปิดงาน %</th><th>Median</th><th>P90</th><th>คะแนน</th><th>เหตุผลหลัก (XAI)</th></tr></thead>
          <tbody id="riskTbody"></tbody>
        </table>
      </div>
      <p class="foot">คลิกแถวใดก็ได้เพื่อดูองค์ประกอบคะแนนทั้ง 4 ส่วน · ใช้เพื่อจัดลำดับตรวจสอบกระบวนการ ห้ามใช้ตัดสินบุคลากรรายบุคคล</p>
    </div>
  `;

  updateRiskListDOM();

  $('#fSearch')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    updateRiskListDOM();
  });
  $('#fRisk')?.addEventListener('change', (e) => {
    state.riskFilter = e.target.value;
    updateRiskListDOM();
  });
  $('#fType')?.addEventListener('change', (e) => {
    state.typeFilter = e.target.value;
    updateRiskListDOM();
  });
  $('#fSort')?.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    updateRiskListDOM();
  });
  $('#btnExportCsv')?.addEventListener('click', () => {
    const list = getFilteredProjects();
    const blob = new Blob([toProjectCsv(list)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jira-process-intelligence-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  });
}

function renderPredict() {
  const el = $('#tab-predict');
  const d = state.data;
  if (!d) {
    el.innerHTML = '<div class="panel empty-inline">กรุณาโหลดข้อมูลเพื่อดูแนวโน้มคาดการณ์และ Checklist ความพร้อมสำหรับ Machine Learning</div>';
    return;
  }
  const f = d.forecast;
  const found = new Set(d.fieldsFound || []);
  const reqFields = [
    ['created', 'Created (วันที่สร้าง)'],
    ['resolved', 'Resolved (วันที่ปิด)'],
    ['project', 'Project Key'],
    ['issueType', 'Issue Type'],
    ['status', 'Status'],
    ['statusHistory', 'Status Transition / Event Log (สำคัญสำหรับ Process Mining)'],
    ['priority', 'Priority'],
    ['assignee', 'Assignee / Team (แบบปกปิดตัวตน)'],
    ['sprint', 'Sprint'],
    ['dueDate', 'Due Date (วัด SLA)'],
    ['storyPoints', 'Story Points / Effort'],
  ];

  el.innerHTML = `
    <div class="panel">
      <div class="sim-badge">ระยะต่อยอด (1.1 #5) — Linear Trend Baseline เท่านั้น ยังไม่ใช่โมเดล ML เต็มรูปแบบ</div>
      <h2>แนวโน้มคาดการณ์ปริมาณงานเข้า–งานปิด 6 เดือนข้างหน้า</h2>
      ${f ? `
        <div class="kpis kpi3">
          <div class="kpi"><span>ความฟิตเส้นแนวโน้มงานเข้า (R²)</span><strong>${f.createdR2.toFixed(2)}</strong><span class="delta ${f.createdR2 >= 0.5 ? 'good' : 'bad'}">${f.createdR2 >= 0.5 ? 'แนวโน้มชัดเจน' : 'ความผันผวนสูง — ใช้อย่างระวัง'}</span></div>
          <div class="kpi"><span>ความฟิตเส้นแนวโน้มงานปิด (R²)</span><strong>${f.resolvedR2.toFixed(2)}</strong><span class="delta ${f.resolvedR2 >= 0.5 ? 'good' : 'bad'}">${f.resolvedR2 >= 0.5 ? 'แนวโน้มชัดเจน' : 'ความผันผวนสูง — ใช้อย่างระวัง'}</span></div>
          <div class="kpi"><span>คาดการณ์ส่วนต่างงานค้างรวม 6 เดือน</span><strong>${fmt(f.points.reduce((s, p) => s + p.netBacklogPred, 0))}</strong></div>
        </div>
        <div class="chart"><canvas id="chartForecast"></canvas></div>
      ` : '<p class="foot">ข้อมูลรายเดือนน้อยกว่า 4 เดือน จึงยังไม่สามารถสร้างเส้นคาดการณ์ได้</p>'}
    </div>

    <div class="panel">
      <h2>Checklist ความพร้อมของข้อมูลสำหรับฝึก ML &amp; Process Mining (หัวข้อ 5 ในรายงาน)</h2>
      <div class="check-grid">
        ${reqFields.map(([k, label]) => `<div class="chk ${found.has(k) ? 'have' : 'miss'}">${found.has(k) ? '✅ มีในชุดข้อมูล' : '⬜ ขาดอยู่ (ควรเพิ่ม)'} — ${label}</div>`).join('')}
      </div>
    </div>
  `;

  if (f) {
    const hist = d.monthly.slice(-12);
    const labels = [...hist.map((h) => h.month), ...f.points.map((p) => `${p.month}*`)];
    destroyChart('chartForecast');
    charts.chartForecast = new Chart($('#chartForecast'), {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'งานเข้าจริง', data: [...hist.map((h) => h.created), ...f.points.map(() => null)], borderColor: '#60a5fa' },
          { label: 'งานปิดจริง', data: [...hist.map((h) => h.resolved), ...f.points.map(() => null)], borderColor: '#34d399' },
          { label: 'คาดการณ์งานเข้า*', data: [...hist.map(() => null), ...f.points.map((p) => p.createdPred)], borderColor: '#60a5fa', borderDash: [6, 5] },
          { label: 'คาดการณ์งานปิด*', data: [...hist.map(() => null), ...f.points.map((p) => p.resolvedPred)], borderColor: '#34d399', borderDash: [6, 5] },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#dbeafe' } } }, scales: { x: { ticks: { color: '#9fb0c9' } }, y: { ticks: { color: '#9fb0c9' } } } },
    });
  }
}

function renderImpact() {
  const el = $('#tab-impact');
  const checks = loadPilotChecks();
  const weeks = [
    ['w1', 'สัปดาห์ที่ 1: ตรวจสอบไฟล์ต้นทาง ทำความสะอาดข้อมูล และกำหนดนิยาม KPI ให้ตรงกัน'],
    ['w2', 'สัปดาห์ที่ 2: เปิดใช้ Dashboard วิเคราะห์งานค้าง Cycle Time และเปรียบเทียบ Project / Issue Type'],
    ['w3', 'สัปดาห์ที่ 3: ให้ทีมตัวอย่างทดลองใช้การแจ้งเตือน XAI พร้อมตรวจสอบ false alert กับข้อมูลดิบ'],
    ['w4', 'สัปดาห์ที่ 4: เปรียบเทียบผลกับ Baseline เก็บความเห็นผู้ใช้ และสรุปแผนขยายผล'],
  ];

  el.innerHTML = `
    <div class="panel">
      <div class="toolbar">
        <h2>การประเมินผลกระทบทางธุรกิจ 6 ด้าน (หัวข้อ 3 ในรายงาน)</h2>
        <button id="btnPrint" class="mini">พิมพ์ / บันทึก PDF ประชุม</button>
      </div>
      <div class="tablewrap">
        <table>
          <thead><tr><th>ด้าน</th><th>ผู้เกี่ยวข้อง / ผลกระทบ</th><th>ตัวชี้วัดประเมินผล</th></tr></thead>
          <tbody>
            <tr><td><b>ลูกค้า</b></td><td>ผู้ใช้โดยตรงคือ Product Owner, PM, ทีมพัฒนา (ไม่มีตัวตนลูกค้าภายนอกใน Dataset)</td><td>เวลารอส่งมอบ, งานเกินกำหนด (หากมี Due Date), แบบสอบถามความพึงพอใจ</td></tr>
            <tr><td><b>กระบวนการ</b></td><td>ทีมพัฒนาและผู้จัดการโครงการ</td><td>Backlog, Throughput, Closure Rate, Median/P90 Cycle Time</td></tr>
            <tr><td><b>ต้นทุน</b></td><td>องค์กร/ทีมบริหารโครงการ (ยังคำนวณเงินประหยัดจริงไม่ได้)</td><td>ชั่วโมงทำรายงานก่อน–หลัง, ค่าโฮสต์/ดูแล, ต้นทุนต่อ Issue (หากมีข้อมูลค่าแรง)</td></tr>
            <tr><td><b>บุคลากร</b></td><td>PM, Data Analyst, Dev, QA (ห้ามใช้ประเมินรายบุคคล)</td><td>เวลาประชุมติดตามงาน, ชั่วโมงอบรม, อัตราใช้งาน, ความถูกต้องแจ้งเตือน</td></tr>
            <tr><td><b>บริหารและกลยุทธ์</b></td><td>ผู้บริหารและเจ้าของผลิตภัณฑ์</td><td>จำนวนโครงการที่มีแผนปรับปรุง, เวลาตัดสินใจ, KPI ก่อน–หลัง</td></tr>
            <tr><td><b>ข้อมูลและความปลอดภัย</b></td><td>เจ้าของข้อมูลและผู้ดูแลระบบ</td><td>อัตราข้อมูลผิดรูปแบบ/ซ้ำ, ความครบถ้วน, เหตุการณ์เข้าถึงผิดสิทธิ์</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <h2>แผนทดลองใช้งาน 4 สัปดาห์ (หัวข้อ 4 ในรายงาน — เป้าหมายลดเวลาทำรายงาน ≥30%, ผู้ใช้ยอมรับ ≥80%)</h2>
      <div class="checklist">
        ${weeks.map(([k, txt]) => `<label class="checkrow"><input type="checkbox" data-wk="${k}" ${checks[k] ? 'checked' : ''}><span>${txt}</span></label>`).join('')}
      </div>
    </div>

    <div class="panel">
      <h2>ข้อจำกัดและความโปร่งใสของข้อมูล (หัวข้อ 5 &amp; 1.1 #8)</h2>
      <ul class="insights">
        ${(state.data?.notes || [
          'ข้อมูลไม่มีรายได้ ต้นทุนจริง หรือข้อมูลส่วนบุคคล',
          'ต้องเพิ่ม Status Transition Event Log, Priority, Sprint, Due Date และ Story Points เพื่อวิเคราะห์คอขวดเชิงลึก',
          'ควรตรวจสอบความต่างระหว่างตัวเลข Dashboard (499,373 Issues / 249 Projects) กับคำอธิบาย Zenodo (~490,000 PBIs / 238 systems) ก่อนสรุปผลสุดท้าย',
        ]).map((n) => `<li>${esc(n)}</li>`).join('')}
      </ul>
    </div>
  `;

  el.querySelectorAll('input[data-wk]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const next = { ...loadPilotChecks(), [cb.dataset.wk]: cb.checked };
      savePilotChecks(next);
    });
  });
  $('#btnPrint')?.addEventListener('click', () => window.print());
}

async function parseUploadedFiles(files, labelPrefix) {
  setStatus('กำลังอ่านและทำความสะอาดไฟล์ CSV/ZIP บนเบราว์เซอร์…', 'info');
  try {
    const agg = createAggregator(labelPrefix || `ไฟล์ที่อัปโหลด (${files.map((f) => f.name).join(', ')})`);
    let foundCsv = 0;
    for (const f of files) {
      if (f.name.toLowerCase().endsWith('.zip')) {
        const z = await JSZip.loadAsync(f);
        for (const ent of Object.values(z.files)) {
          if (!ent.dir && ent.name.toLowerCase().endsWith('.csv')) {
            foundCsv++;
            const csv = await ent.async('text');
            Papa.parse(csv, {
              header: true,
              skipEmptyLines: true,
              step: (res) => { if (res && res.data) agg.addRow(res.data); },
            });
          }
        }
      } else if (f.name.toLowerCase().endsWith('.csv')) {
        foundCsv++;
        const csv = await f.text();
        Papa.parse(csv, {
          header: true,
          skipEmptyLines: true,
          step: (res) => { if (res && res.data) agg.addRow(res.data); },
        });
      }
    }
    if (!foundCsv) throw new Error('ไม่พบไฟล์ CSV ภายในไฟล์ที่อัปโหลด');
    const result = agg.finalize();
    if (!result.total) throw new Error('ไม่พบแถวข้อมูลที่มีคอลัมน์ Created ที่ถูกต้อง');
    setStatus(`นำเข้าสำเร็จ: ใช้ได้ ${fmt(result.total)} แถว (ตัดซ้ำ ${fmt(result.audit.duplicatesRemoved)} แถว)`, 'ok');
    return result;
  } catch (e) {
    setStatus(`นำเข้าไม่สำเร็จ: ${e.message}`, 'err');
    return null;
  }
}

document.querySelectorAll('#tabs button').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

$('#btnDemo').addEventListener('click', () => {
  state.data = generateSyntheticDemo();
  state.afterSnapshot = null;
  state.splitMonth = '';
  state.selectedProject = state.data.projectsAll[0]?.project || null;
  setStatus('โหลดข้อมูลจำลองเพื่อสาธิต UI เรียบร้อย (ไม่ใช่ข้อมูลจริงของ Red Hat)', 'warn');
  renderActiveTab();
});

$('#btnZenodo').addEventListener('click', async () => {
  setStatus('กำลังดึงข้อมูลจาก Zenodo ผ่าน Netlify Function…', 'info');
  try {
    const r = await fetch('/api/data');
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error + (j.help ? ` — ${j.help}` : ''));
    state.data = j;
    state.afterSnapshot = null;
    state.splitMonth = '';
    state.selectedProject = j.projectsAll?.[0]?.project || null;
    setStatus(`ดึงข้อมูล Zenodo สำเร็จ: ${fmt(j.total)} แถว`, 'ok');
    renderActiveTab();
  } catch (e) {
    setStatus(`โหลดอัตโนมัติไม่สำเร็จ: ${e.message}`, 'err');
  }
});

$('#btnDash').addEventListener('click', async () => {
  setStatus('กำลังตรวจสอบหน้า Dashboard ต้นทาง…', 'info');
  try {
    const r = await fetch('/api/dashboard');
    const j = await r.json();
    state.dashInfo = j;
    setStatus(j.reachable ? 'เชื่อมต่อ Dashboard ต้นทางสำเร็จ (อ่านข้อความสรุป HTML)' : `เชื่อมต่อไม่สำเร็จ: ${j.error}`, j.reachable ? 'ok' : 'err');
    renderActiveTab();
  } catch (e) {
    setStatus(`เกิดข้อผิดพลาด: ${e.message}`, 'err');
  }
});

$('#fileMain').addEventListener('change', async (e) => {
  if (!e.target.files.length) return;
  const parsed = await parseUploadedFiles([...e.target.files]);
  if (parsed) {
    state.data = parsed;
    state.afterSnapshot = null;
    state.splitMonth = '';
    state.selectedProject = parsed.projectsAll?.[0]?.project || null;
    renderActiveTab();
  }
});

renderActiveTab();
