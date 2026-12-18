export const SNAPSHOT_DATE = '2024-11-27';

export const SOURCE_DASHBOARD_REF = {
  url: 'https://spontaneous-mooncake-684285.netlify.app',
  zenodoUrl: 'https://zenodo.org/records/14558684',
  issues: 499373,
  projects: 249,
  duplicatesRemoved: 5202,
  snapshotDate: SNAPSHOT_DATE,
};

export const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

export function pick(row, names) {
  const keys = Object.keys(row || {});
  for (const n of names) {
    const target = norm(n);
    const k = keys.find((x) => norm(x) === target);
    if (k !== undefined && row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
      return String(row[k]).trim();
    }
  }
  return '';
}

const MONTH_MAP = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

export function parseDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;

  // Handle Jira format like "15/Jan/24 2:30 PM" or "15/Jan/2024 14:30"
  const jiraMatch = s.match(/^(\d{1,2})\/([A-Za-z]{3})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (jiraMatch) {
    const day = Number(jiraMatch[1]);
    const mon = MONTH_MAP[jiraMatch[2].toLowerCase()];
    let year = Number(jiraMatch[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    let hour = Number(jiraMatch[4] || 0);
    const min = Number(jiraMatch[5] || 0);
    const sec = Number(jiraMatch[6] || 0);
    const ampm = jiraMatch[7]?.toUpperCase();
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
    if (mon !== undefined) {
      const d = new Date(Date.UTC(year, mon, day, hour, min, sec));
      if (!Number.isNaN(d.getTime())) return d;
    }
  }

  // Handle "YYYY-MM-DD HH:MM:SS" safely as UTC
  const sqlMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (sqlMatch) {
    const d = new Date(Date.UTC(
      Number(sqlMatch[1]),
      Number(sqlMatch[2]) - 1,
      Number(sqlMatch[3]),
      Number(sqlMatch[4] || 0),
      Number(sqlMatch[5] || 0),
      Number(sqlMatch[6] || 0)
    ));
    if (!Number.isNaN(d.getTime())) return d;
  }

  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const monthKey = (d) => d.toISOString().slice(0, 7);
const diffDays = (a, b) => (b.getTime() - a.getTime()) / 86400000;

function addHist(hist, days) {
  const bucket = Math.min(3650, Math.max(0, Math.round(days)));
  hist.set(bucket, (hist.get(bucket) || 0) + 1);
}

function percentileFromHist(hist, total, p) {
  if (!total || !hist || hist.size === 0) return null;
  const target = Math.max(1, Math.ceil(total * p));
  const keys = [...hist.keys()].sort((a, b) => a - b);
  let acc = 0;
  for (const k of keys) {
    acc += hist.get(k);
    if (acc >= target) return k;
  }
  return keys[keys.length - 1];
}

export function computeExplainableRisk(p, globalMedian) {
  if (p.open <= 0) {
    return {
      score: 0,
      level: 'low',
      breakdown: { backlog: 0, cycle: 0, closure: 0, pressure: 0 },
      reasons: ['ไม่มีงานค้างที่ยังไม่ Resolved'],
    };
  }

  const backlogRatio = p.created ? p.open / p.created : 0;
  const sBacklog = Math.round(Math.min(35, backlogRatio * 35));

  const reasons = [];
  if (backlogRatio >= 0.35) {
    reasons.push(`สัดส่วนงานค้างสูง (${(backlogRatio * 100).toFixed(1)}% ของ Issue ทั้งหมด)`);
  } else if (backlogRatio >= 0.15) {
    reasons.push(`มีงานค้างสะสม (${(backlogRatio * 100).toFixed(1)}% ของ Issue ทั้งหมด)`);
  }

  let sCycle = 0;
  if (p.medianCycleDays === null) {
    sCycle = 15;
    reasons.push('ยังไม่มีงานปิดในโครงการนี้ให้เปรียบเทียบ Cycle Time (กำหนดคะแนนกลาง 15/30)');
  } else if (globalMedian && globalMedian > 0) {
    const ratio = p.medianCycleDays / globalMedian;
    sCycle = Math.round(Math.min(30, ratio * 15));
    if (ratio >= 1.5) {
      reasons.push(`Median Cycle Time ช้ากว่าค่ากลางรวม ${ratio.toFixed(1)}x (${p.medianCycleDays} vs ${globalMedian} วัน)`);
    } else if (ratio >= 1.1) {
      reasons.push(`Median Cycle Time สูงกว่าค่ากลางรวม (${p.medianCycleDays} vs ${globalMedian} วัน)`);
    }
  } else if (p.medianCycleDays > 0) {
    sCycle = Math.round(Math.min(30, p.medianCycleDays));
    if (p.medianCycleDays > 30) {
      reasons.push(`Median Cycle Time ยาวนาน (${p.medianCycleDays} วัน)`);
    }
  }

  const closureDeficit = Math.max(0, 1 - p.closeRate);
  const sClosure = Math.round(Math.min(20, closureDeficit * 20));
  if (p.closeRate < 0.6) {
    reasons.push(`อัตราปิดงานต่ำกว่าเกณฑ์เฝ้าระวัง (${(p.closeRate * 100).toFixed(1)}%)`);
  }

  const pressure = p.open / Math.max(1, p.resolved);
  const sPressure = Math.round(Math.min(15, pressure * 5));
  if (pressure >= 1) {
    reasons.push(`งานค้างมากกว่าหรือเท่ากับงานที่ปิดแล้ว (${pressure.toFixed(2)}x)`);
  }

  const score = Math.min(100, sBacklog + sCycle + sClosure + sPressure);
  const level = score >= 65 ? 'high' : score >= 35 ? 'mid' : 'low';
  if (!reasons.length) {
    reasons.push('ตัวชี้วัดหลักอยู่ในเกณฑ์ปกติเมื่อเทียบกับค่ากลางของชุดข้อมูล');
  }

  return {
    score,
    level,
    breakdown: { backlog: sBacklog, cycle: sCycle, closure: sClosure, pressure: sPressure },
    reasons,
  };
}

const ML_FIELD_CANDIDATES = {
  issueKey: ['Issue key', 'Issue Key', 'Key'],
  issueType: ['Issue Type', 'Issue type', 'Type'],
  status: ['Status'],
  project: ['Project key', 'Project Key', 'Project'],
  projectName: ['Project name', 'Project Name'],
  resolution: ['Resolution'],
  created: ['Created', 'Created Date'],
  resolved: ['Resolved', 'Resolved Date', 'Resolution Date'],
  priority: ['Priority'],
  assignee: ['Assignee'],
  sprint: ['Sprint'],
  dueDate: ['Due Date', 'Due date'],
  storyPoints: ['Story Points', 'Story points', 'Custom field (Story Points)'],
  statusHistory: ['Status History', 'Transition', 'Event', 'Activity'],
};

export function createAggregator(source = 'ชุดข้อมูลที่นำเข้า', options = {}) {
  const snapshotDate = options.snapshotDate || SNAPSHOT_DATE;
  const snapshotMs = Date.parse(`${snapshotDate}T00:00:00Z`);
  const seenKeys = new Set();
  const seenHeaderSigs = new Set();
  const globalHist = new Map();
  const byMonth = new Map();
  const byProject = new Map();
  const byType = new Map();
  const byStatus = new Map();
  const fieldsFound = new Set();

  const audit = {
    rawRows: 0,
    validRows: 0,
    duplicatesRemoved: 0,
    missingOrInvalidCreated: 0,
    invalidResolvedIgnored: 0,
    negativeCycleFlagged: 0,
    openAgedCount: 0,
  };

  let resolvedCount = 0;
  let openCount = 0;
  let cycleTotal = 0;
  let cycleN = 0;
  let openAgeTotal = 0;

  function checkSchema(row) {
    if (!row || typeof row !== 'object') return;
    const rawKeys = Object.keys(row);
    const sig = rawKeys.join('|');
    if (seenHeaderSigs.has(sig)) return;
    seenHeaderSigs.add(sig);
    const normalized = rawKeys.map(norm);
    for (const [label, candidates] of Object.entries(ML_FIELD_CANDIDATES)) {
      if (candidates.some((c) => normalized.includes(norm(c)))) {
        fieldsFound.add(label);
      }
    }
  }

  function addRow(row) {
    if (!row || typeof row !== 'object') return;
    const keys = Object.keys(row);
    if (!keys.length) return;
    checkSchema(row);
    audit.rawRows++;

    const issueKey = pick(row, ['Issue key', 'Issue Key', 'Key']);
    if (issueKey) {
      if (seenKeys.has(issueKey)) {
        audit.duplicatesRemoved++;
        return;
      }
      seenKeys.add(issueKey);
    }

    const created = parseDate(pick(row, ['Created', 'Created Date']));
    if (!created) {
      audit.missingOrInvalidCreated++;
      return;
    }

    const rawResolved = pick(row, ['Resolved', 'Resolved Date', 'Resolution Date']);
    let resolved = null;
    if (rawResolved) {
      const parsed = parseDate(rawResolved);
      if (!parsed) {
        audit.invalidResolvedIgnored++;
      } else {
        resolved = parsed;
      }
    }

    const project = pick(row, ['Project key', 'Project Key', 'Project']) || 'Unknown';
    const projectName = pick(row, ['Project name', 'Project Name']) || project;
    const type = pick(row, ['Issue Type', 'Issue type', 'Type']) || 'Unknown';
    const status = pick(row, ['Status']) || 'Unknown';

    let cycleDays = null;
    let cycleValid = false;
    if (resolved) {
      const rawDiff = diffDays(created, resolved);
      if (rawDiff < 0) {
        audit.negativeCycleFlagged++;
        cycleDays = null;
        cycleValid = false;
      } else {
        cycleDays = rawDiff;
        cycleValid = true;
      }
    }

    audit.validRows++;
    const cm = monthKey(created);
    if (!byMonth.has(cm)) byMonth.set(cm, { month: cm, created: 0, resolved: 0 });
    byMonth.get(cm).created++;

    if (!byProject.has(project)) {
      byProject.set(project, {
        project,
        name: projectName,
        created: 0,
        resolved: 0,
        open: 0,
        cycleTotal: 0,
        cycleN: 0,
        hist: new Map(),
        types: new Map(),
      });
    }
    const p = byProject.get(project);
    p.created++;
    p.types.set(type, (p.types.get(type) || 0) + 1);

    if (!byType.has(type)) {
      byType.set(type, {
        type,
        count: 0,
        resolved: 0,
        open: 0,
        cycleTotal: 0,
        cycleN: 0,
        hist: new Map(),
      });
    }
    const t = byType.get(type);
    t.count++;

    byStatus.set(status, (byStatus.get(status) || 0) + 1);

    if (resolved) {
      resolvedCount++;
      p.resolved++;
      t.resolved++;

      const rm = monthKey(resolved);
      if (!byMonth.has(rm)) byMonth.set(rm, { month: rm, created: 0, resolved: 0 });
      byMonth.get(rm).resolved++;

      if (cycleValid) {
        cycleTotal += cycleDays;
        cycleN++;
        addHist(globalHist, cycleDays);

        p.cycleTotal += cycleDays;
        p.cycleN++;
        addHist(p.hist, cycleDays);

        t.cycleTotal += cycleDays;
        t.cycleN++;
        addHist(t.hist, cycleDays);
      }
    } else {
      openCount++;
      p.open++;
      t.open++;
      const ageDays = Math.max(0, (snapshotMs - created.getTime()) / 86400000);
      openAgeTotal += ageDays;
      audit.openAgedCount++;
    }
  }

  function finalize() {
    const globalMedian = percentileFromHist(globalHist, cycleN, 0.5);
    const globalP75 = percentileFromHist(globalHist, cycleN, 0.75);
    const globalP90 = percentileFromHist(globalHist, cycleN, 0.9);

    const projects = [...byProject.values()].map((p) => {
      const med = percentileFromHist(p.hist, p.cycleN, 0.5);
      const p75 = percentileFromHist(p.hist, p.cycleN, 0.75);
      const p90 = percentileFromHist(p.hist, p.cycleN, 0.9);
      const closeRate = p.created ? p.resolved / p.created : 0;
      const topType = [...p.types.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Unknown';
      const base = {
        project: p.project,
        name: p.name,
        created: p.created,
        resolved: p.resolved,
        open: p.open,
        closeRate,
        avgCycleDays: p.cycleN ? p.cycleTotal / p.cycleN : null,
        medianCycleDays: med,
        p75CycleDays: p75,
        p90CycleDays: p90,
        topType,
        typesList: [...p.types.keys()],
      };
      const risk = computeExplainableRisk(base, globalMedian);
      return {
        ...base,
        openRisk: risk.score,
        riskLevel: risk.level,
        riskBreakdown: risk.breakdown,
        riskReasons: risk.reasons,
      };
    });

    const types = [...byType.values()]
      .map((t) => ({
        type: t.type,
        count: t.count,
        resolved: t.resolved,
        open: t.open,
        closeRate: t.count ? t.resolved / t.count : 0,
        avgCycleDays: t.cycleN ? t.cycleTotal / t.cycleN : null,
        medianCycleDays: percentileFromHist(t.hist, t.cycleN, 0.5),
        p90CycleDays: percentileFromHist(t.hist, t.cycleN, 0.9),
      }))
      .sort((a, b) => b.count - a.count);

    const statuses = [...byStatus.entries()]
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count);

    const monthly = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
    const forecast = fitLinearForecast(monthly.slice(-24), 6);

    return {
      source,
      isSynthetic: Boolean(options.isSynthetic),
      fetchedAt: new Date().toISOString(),
      snapshot: snapshotDate,
      total: audit.validRows,
      projects: projects.length,
      resolved: resolvedCount,
      open: openCount,
      closeRate: audit.validRows ? resolvedCount / audit.validRows : 0,
      avgCycleDays: cycleN ? cycleTotal / cycleN : null,
      medianCycleDays: globalMedian,
      p75CycleDays: globalP75,
      p90CycleDays: globalP90,
      avgOpenAgeDays: audit.openAgedCount ? openAgeTotal / audit.openAgedCount : null,
      audit,
      fieldsFound: [...fieldsFound],
      monthly,
      projectsAll: projects.sort((a, b) => b.openRisk - a.openRisk || b.open - a.open),
      types,
      statuses,
      forecast,
      notes: [
        'ข้อมูลไม่มีรายได้ ต้นทุนจริง คะแนนความพึงพอใจลูกค้า หรือตัวระบุตัวตนรายบุคคล',
        'ไม่มีประวัติการเปลี่ยนสถานะ (Status Transition Log) จึงระบุขั้นตอนคอขวดภายในไม่ได้',
        `งานที่ยังไม่ Resolved คำนวณอายุอ้างอิงวัน snapshot ${snapshotDate}`,
        'แถวที่พบ Resolved < Created จะถูกนับเป็น resolved แต่ถูกตัดออกจากสถิติ Cycle Time และบันทึกไว้ใน Audit Log',
        'ปีล่าสุด (2023–2024) ค่าเวลาปิดงานเฉลี่ยอาจต่ำกว่าจริง เพราะนับเฉพาะงานที่ปิดแล้ว',
        'คะแนนความเสี่ยงเป็น Heuristic Rule ที่อธิบายเหตุผลได้ ไม่ใช่โมเดล ML ที่ผ่านการฝึก และห้ามใช้ประเมินพนักงานรายบุคคล',
      ],
    };
  }

  return { addRow, finalize };
}

export function fitLinearForecast(series, horizon = 6) {
  if (!series || series.length < 4) return null;
  const n = series.length;
  const regress = (ys) => {
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      sx += i;
      sy += ys[i];
      sxx += i * i;
      sxy += i * ys[i];
    }
    const denom = n * sxx - sx * sx;
    if (denom === 0) return { slope: 0, intercept: sy / n, r2: 0 };
    const slope = (n * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / n;
    const mean = sy / n;
    let ssTot = 0, ssRes = 0;
    for (let i = 0; i < n; i++) {
      const pred = intercept + slope * i;
      ssTot += (ys[i] - mean) ** 2;
      ssRes += (ys[i] - pred) ** 2;
    }
    const r2 = ssTot === 0 ? 0 : Math.max(0, 1 - ssRes / ssTot);
    return { slope, intercept, r2 };
  };

  const createdFit = regress(series.map((d) => d.created));
  const resolvedFit = regress(series.map((d) => d.resolved));
  const last = series[n - 1].month;
  const [yy, mm] = last.split('-').map(Number);

  const points = [];
  for (let h = 1; h <= horizon; h++) {
    const dt = new Date(Date.UTC(yy, mm - 1 + h, 1));
    const idx = n - 1 + h;
    const c = Math.max(0, Math.round(createdFit.intercept + createdFit.slope * idx));
    const r = Math.max(0, Math.round(resolvedFit.intercept + resolvedFit.slope * idx));
    points.push({
      month: dt.toISOString().slice(0, 7),
      createdPred: c,
      resolvedPred: r,
      netBacklogPred: c - r,
    });
  }
  return {
    createdR2: createdFit.r2,
    resolvedR2: resolvedFit.r2,
    createdSlope: createdFit.slope,
    resolvedSlope: resolvedFit.slope,
    points,
  };
}

export function comparePeriods(monthly, splitMonth) {
  if (!monthly || !monthly.length) return null;
  const beforeRows = monthly.filter((m) => m.month < splitMonth);
  const afterRows = monthly.filter((m) => m.month >= splitMonth);
  const summarize = (rows) => {
    const created = rows.reduce((s, r) => s + r.created, 0);
    const resolved = rows.reduce((s, r) => s + r.resolved, 0);
    const months = rows.length || 1;
    return {
      months: rows.length,
      created,
      resolved,
      netBacklog: created - resolved,
      closureRate: created ? resolved / created : 0,
      avgCreatedPerMonth: created / months,
      avgResolvedPerMonth: resolved / months,
    };
  };
  return { splitMonth, before: summarize(beforeRows), after: summarize(afterRows) };
}

export function compareSnapshots(baseData, afterData) {
  const highRisk = (d) => (d.projectsAll || []).filter((p) => p.riskLevel === 'high').length;
  return {
    before: {
      label: baseData.source,
      total: baseData.total,
      open: baseData.open,
      closeRate: baseData.closeRate,
      medianCycleDays: baseData.medianCycleDays ?? 0,
      p90CycleDays: baseData.p90CycleDays ?? 0,
      highRiskProjects: highRisk(baseData),
    },
    after: {
      label: afterData.source,
      total: afterData.total,
      open: afterData.open,
      closeRate: afterData.closeRate,
      medianCycleDays: afterData.medianCycleDays ?? 0,
      p90CycleDays: afterData.p90CycleDays ?? 0,
      highRiskProjects: highRisk(afterData),
    },
  };
}

export function toProjectCsv(projects) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'Project', 'Name', 'Created', 'Resolved', 'Open', 'CloseRate_%',
    'AvgCycleDays', 'MedianCycleDays', 'P75CycleDays', 'P90CycleDays',
    'RiskScore', 'RiskLevel', 'BacklogScore', 'CycleScore', 'ClosureScore', 'PressureScore', 'ExplainableReasons',
  ];
  const rows = projects.map((p) => [
    p.project, p.name, p.created, p.resolved, p.open,
    (p.closeRate * 100).toFixed(1),
    p.avgCycleDays != null ? p.avgCycleDays.toFixed(1) : '',
    p.medianCycleDays ?? '',
    p.p75CycleDays ?? '',
    p.p90CycleDays ?? '',
    p.openRisk,
    p.riskLevel,
    p.riskBreakdown?.backlog ?? 0,
    p.riskBreakdown?.cycle ?? 0,
    p.riskBreakdown?.closure ?? 0,
    p.riskBreakdown?.pressure ?? 0,
    (p.riskReasons || []).join(' | '),
  ].map(q).join(','));
  return '\uFEFF' + [headers.map(q).join(','), ...rows].join('\n');
}

export function generateSyntheticDemo() {
  const agg = createAggregator('ข้อมูลสาธิตจำลอง (Synthetic Demo — ไม่ใช่ข้อมูลจริงของ Red Hat)', {
    snapshotDate: SNAPSHOT_DATE,
    isSynthetic: true,
  });
  const projects = [
    ['DEMO-CORE', 'Core Platform (Demo)', 42, 0.72],
    ['DEMO-CLOUD', 'Cloud Service (Demo)', 18, 0.88],
    ['DEMO-LEGACY', 'Legacy Tooling (Demo)', 75, 0.50],
    ['DEMO-DOCS', 'Docs & UX (Demo)', 12, 0.92],
    ['DEMO-SEC', 'Security Ops (Demo)', 55, 0.62],
    ['DEMO-API', 'API Gateway (Demo)', 28, 0.80],
  ];
  const types = ['Bug', 'Story', 'Task', 'Enhancement', 'Sub-task'];
  const start = Date.UTC(2022, 11, 1);
  let seq = 1;
  for (let m = 0; m < 24; m++) {
    for (const [pk, pn, avgDays, resolveProb] of projects) {
      const vol = 10 + ((m * 3 + seq) % 9);
      for (let i = 0; i < vol; i++) {
        const cMs = start + m * 30 * 86400000 + ((i * 2) % 27) * 86400000;
        const type = types[(m + i + seq) % types.length];
        const resolved = ((seq * 17) % 100) / 100 < resolveProb;
        const mult = type === 'Bug' ? 0.8 : type === 'Enhancement' ? 1.5 : 1.0;
        const dur = Math.max(1, Math.round(avgDays * mult * (0.4 + ((seq * 13) % 120) / 100)));
        const rMs = cMs + dur * 86400000;
        const validR = resolved && rMs <= Date.UTC(2024, 10, 27);
        agg.addRow({
          'Issue key': `${pk}-${seq}`,
          'Issue Type': type,
          'Status': validR ? (seq % 5 === 0 ? 'Resolved' : 'Closed') : (seq % 3 === 0 ? 'In Progress' : (seq % 7 === 0 ? 'To Do' : 'Open')),
          'Project key': pk,
          'Project name': pn,
          'Created': new Date(cMs).toISOString(),
          'Resolved': validR ? new Date(rMs).toISOString() : '',
        });
        // Add intentional duplicate & bad date rows to demonstrate Data Cleaning Audit Log
        if (seq % 53 === 0) {
          agg.addRow({
            'Issue key': `${pk}-${seq}`,
            'Issue Type': type,
            'Status': 'Open',
            'Project key': pk,
            'Project name': pn,
            'Created': new Date(cMs).toISOString(),
          });
        }
        seq++;
      }
    }
  }
  // Intentional invalid Created and negative cycle rows
  agg.addRow({ 'Issue key': 'BAD-DATE-1', 'Project key': 'DEMO-CORE', 'Created': 'not-a-date' });
  agg.addRow({ 'Issue key': 'BAD-DATE-2', 'Project key': 'DEMO-LEGACY', 'Created': '' });
  agg.addRow({
    'Issue key': 'NEG-CYCLE-1',
    'Issue Type': 'Bug',
    'Status': 'Closed',
    'Project key': 'DEMO-SEC',
    'Project name': 'Security Ops (Demo)',
    'Created': '2024-05-10T00:00:00Z',
    'Resolved': '2024-05-02T00:00:00Z',
  });
  return agg.finalize();
}
