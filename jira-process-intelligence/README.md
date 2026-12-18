# Jira Process Intelligence

Prototype สำหรับ Phase 1.1–1.3: วิเคราะห์งาน Jira เพื่อหางานค้าง ระยะเวลาปิดงาน และโครงการที่ควรตรวจสอบก่อน

## เทคโนโลยี
- Vite + JavaScript: frontend แบบ static deploy บน Netlify
- Chart.js: กราฟแนวโน้ม
- PapaParse: อ่าน CSV
- JSZip: อ่าน ZIP ที่มี CSV
- Netlify Functions: ดาวน์โหลด ZIP จาก Zenodo และอ่านหน้า Dashboard ต้นทางผ่าน server-side proxy

## เริ่มใช้งานในเครื่อง
```bash
npm install
npm run dev
```

## Deploy บน Netlify
1. แตก ZIP โปรเจกต์และ push ทั้งโฟลเดอร์ขึ้น GitHub
2. Netlify > Add new site > Import from Git
3. Build command: `npm run build`
4. Publish directory: `dist`
5. Netlify จะอ่าน `netlify.toml` และ deploy Functions ให้อัตโนมัติ

หรือใช้ Netlify CLI: `npx netlify dev` เพื่อทดสอบ Functions ในเครื่อง

## วิธีใช้งาน
- ปุ่ม **ดึงข้อมูล Zenodo** เรียก `/.netlify/functions/data` ซึ่งดาวน์โหลดไฟล์ ZIP จาก Zenodo, แตก CSV และคำนวณสรุปฝั่ง Function
- **อัปโหลด CSV / ZIP** ใช้กรณี Function ดึง Zenodo ไม่สำเร็จ หรือผู้ใช้ต้องการวิเคราะห์ไฟล์ที่ดาวน์โหลดเอง
- **เชื่อมต่อ Dashboard** อ่าน HTML ที่ Dashboard เปิดเผยผ่าน Function; การอ่าน HTML ไม่ได้แปลว่าจะเข้าถึงข้อมูลกราฟภายในทั้งหมด

## โครงสร้าง
```text
src/main.js                 UI, import CSV/ZIP, analytics, charts
src/style.css               responsive dark dashboard
netlify/functions/data.mjs  download + parse Zenodo ZIP, aggregate data
netlify/functions/dashboard.mjs  read dashboard page summary
netlify.toml                build, functions, redirects
```

## ข้อจำกัดและความซื่อสัตย์ของข้อมูล
- Dataset มีฟิลด์ Issue key, Issue Type, Status, Project key, Project name, Project type, Resolution, Created, Resolved
- ไม่มี assignee, priority, sprint, comments, status transition history, effort/story points, revenue หรือ customer satisfaction
- จึงวิเคราะห์งานค้าง/ระยะเวลาปิด/ปริมาณงานรายโครงการได้ แต่ไม่ควรสรุปสาเหตุเชิงลึกว่าเกิดจากบุคคลใดหรือขั้นตอนสถานะใด
- คะแนนคัดกรองความเสี่ยงในต้นแบบเป็น heuristic rule เพื่อจัดลำดับตรวจสอบ ไม่ใช่ ML prediction ที่ผ่านการฝึกและ validation
- Dashboard ระบุ 499,373 issues / 249 projects, ข้อมูลถึง 27 Nov 2024; Dataset record อธิบายประมาณ 490,000 PBIs ใน 238 systems. จำนวนอาจต่างกันจากการทำความสะอาด/นิยามที่ใช้ใน Dashboard; อย่ารวมตัวเลขโดยไม่ตรวจสอบขั้นตอน preprocessing
- Dashboard ระบุว่าข้อมูลไม่มีรายได้ และเวลา close ของปี 2023–24 ต่ำกว่าจริงจากการนับเฉพาะงานที่ปิดแล้ว

## แนวทางพัฒนาต่อ
1. เพิ่ม validation เปรียบเทียบผล aggregation กับ Dashboard
2. เพิ่ม export CSV/PDF ของผลวิเคราะห์
3. หากได้ข้อมูล status history ให้ทำ process mining จริง (เช่น PM4Py)
4. เมื่อมี feature เพียงพอและนิยาม label ชัดเจน จึงฝึก survival analysis หรือ gradient boosting เพื่อคาดการณ์เวลาปิด พร้อม temporal validation และ calibration
5. เพิ่มการจัดการข้อมูลขนาดใหญ่แบบ streaming/worker หากจำนวนแถวเพิ่มขึ้น
