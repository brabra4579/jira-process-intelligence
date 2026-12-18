import JSZip from 'jszip';
import Papa from 'papaparse';
import { createAggregator, SNAPSHOT_DATE } from '../../src/lib/analytics.js';

const ZIP_URL = 'https://zenodo.org/records/14558684/files/RedHat_OpenJira_ProcessDataset2024_Inputs.zip?download=1';

export const handler = async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const response = await fetch(ZIP_URL, {
      headers: { 'User-Agent': 'JiraProcessIntelligence/2.0' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Zenodo returned HTTP ${response.status}`);
    const zip = await JSZip.loadAsync(await response.arrayBuffer());
    const files = Object.values(zip.files).filter((f) => !f.dir && f.name.toLowerCase().endsWith('.csv'));
    if (!files.length) throw new Error('ไม่พบไฟล์ CSV ภายใน ZIP');

    const agg = createAggregator('Zenodo Record 14558684 (ดึงอัตโนมัติ)', { snapshotDate: SNAPSHOT_DATE });
    const errors = [];

    for (const file of files) {
      try {
        const csv = await file.async('text');
        Papa.parse(csv, {
          header: true,
          skipEmptyLines: true,
          dynamicTyping: false,
          step: (res) => {
            if (res && res.data) agg.addRow(res.data);
          },
        });
      } catch (e) {
        errors.push(`${file.name}: ${e.message}`);
      }
    }

    const result = agg.finalize();
    if (!result.total) throw new Error('ประมวลผลแถวที่ใช้ได้ไม่สำเร็จ: ' + errors.join('; '));

    result.errors = errors.slice(0, 5);
    result.projectsAll = result.projectsAll.slice(0, 300);

    return {
      statusCode: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=3600',
      },
      body: JSON.stringify(result),
    };
  } catch (e) {
    return {
      statusCode: e.name === 'AbortError' ? 504 : 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        error: e.name === 'AbortError'
          ? 'Netlify Function หมดเวลาก่อนประมวลผล ZIP ขนาดใหญ่เสร็จ'
          : e.message,
        help: 'กรุณาดาวน์โหลดไฟล์ RedHat_OpenJira_ProcessDataset2024_Inputs.zip แล้วกดปุ่ม "อัปโหลด CSV / ZIP" บนหน้าเว็บ (ประมวลผลบนเบราว์เซอร์โดยไม่ติดเวลาจำกัดของ Function)',
      }),
    };
  } finally {
    clearTimeout(timer);
  }
};
