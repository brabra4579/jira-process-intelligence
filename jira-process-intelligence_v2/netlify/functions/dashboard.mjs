import { SOURCE_DASHBOARD_REF } from '../../src/lib/analytics.js';

export const handler = async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const r = await fetch(SOURCE_DASHBOARD_REF.url, { signal: controller.signal });
    if (!r.ok) throw new Error(`Dashboard HTTP ${r.status}`);
    const html = await r.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const issueMatch = text.match(/(?:Issues?|Issue)\s*[:\-]?\s*([\d,]{4,})/i);
    const projMatch = text.match(/([\d,]{2,})\s*Projects?/i);
    const dupMatch = text.match(/([\d,]+)\s*(?:duplicate|ซ้ำ)/i);

    return {
      statusCode: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=900',
      },
      body: JSON.stringify({
        url: SOURCE_DASHBOARD_REF.url,
        reachable: true,
        title: 'Red Hat Jira · Software Development Dashboard',
        scraped: {
          issueCount: issueMatch ? Number(issueMatch[1].replace(/,/g, '')) : null,
          projectCount: projMatch ? Number(projMatch[1].replace(/,/g, '')) : null,
          duplicatesRemoved: dupMatch ? Number(dupMatch[1].replace(/,/g, '')) : null,
        },
        referenceFromReport: SOURCE_DASHBOARD_REF,
        summary: text.slice(0, 1200),
        notice: 'หากหน้าต้นทางวาดตัวเลขด้วย JavaScript จะไม่สามารถดึงตัวเลขกราฟทั้งหมดจาก HTML โดยตรงได้ ระบบจึงเทียบกับค่าอ้างอิงในรายงานฉบับปรับปรุงควบคู่กัน',
      }),
    };
  } catch (e) {
    return {
      statusCode: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        reachable: false,
        url: SOURCE_DASHBOARD_REF.url,
        error: e.name === 'AbortError' ? 'เชื่อมต่อ Dashboard ต้นทางเกินเวลา (5 วินาที)' : e.message,
        referenceFromReport: SOURCE_DASHBOARD_REF,
      }),
    };
  } finally {
    clearTimeout(timer);
  }
};
