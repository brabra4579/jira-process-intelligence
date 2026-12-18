# Jira Process Intelligence v2.0 (AI-Powered Software Process Intelligence)

โปรเจกต์ต้นแบบฉบับปรับปรุงให้ตรงกับ **รายงานฉบับปรับปรุง AI-Powered Software Process Intelligence** ครบทั้งหัวข้อ 1.1 (8 องค์ประกอบ), 2 (2.1–2.6), 2.2, 3 (ผลกระทบ 6 ด้าน), 4 (แผนทดลอง 4 สัปดาห์) และ 5 (ข้อจำกัดและข้อเสนอแนะ) พร้อม **Dashboard เปรียบเทียบของเก่า vs ของใหม่**

## สิ่งที่ปรับปรุงจาก v1 เป็น v2
1. **รวมสมองคำนวณไว้ไฟล์เดียว (`src/lib/analytics.js`)**: ใช้ร่วมกันทั้ง Netlify Function (`data.mjs`) และ Frontend (`main.js`) ทำให้สูตรคำนวณตรงกัน 100%
2. **Online Aggregation + Histogram Cycle Time**: ลดการใช้ RAM และคำนวณ Mean, Median, P75, P90 แยกตาม Project และ Issue Type
3. **Data Cleaning Audit Log**: บันทึกจำนวนแถวดิบ, แถวผ่านเกณฑ์, Issue Key ซ้ำที่ตัดออก, `Created` ผิดรูปแบบ และ `Resolved < Created` (ตัดออกจากสถิติ Cycle Time)
4. **Explainable AI (XAI) Risk Score (0–100)**: แยก 4 องค์ประกอบ (Backlog 35, Cycle Time 30, Closure Deficit 20, Open/Resolved Pressure 15) พร้อมแถบคะแนนและเหตุผลภาษาไทย
5. **Before vs After Comparison Dashboard**:
   - ตาราง **Data Reconciliation** เทียบค่า Dashboard ต้นทาง (`499,373` Issues / `249` Projects / ลบซ้ำ `5,202` แถว) กับไฟล์ที่ประมวลผลจริง
   - **โหมด A**: เทียบช่วงเดือนก่อน–หลัง หรืออัปโหลดไฟล์ Snapshot ก่อนและหลังแยกกัน
   - **โหมด B**: แบบจำลองเป้าหมายทดลอง 4 สัปดาห์ (Slider ปรับค่าได้ทันที พร้อมป้ายกำกับชัดเจนว่าเป็น Simulation ไม่ใช่ผลจริง)
6. **Forecast & ML Readiness**: พยากรณ์แนวโน้ม 6 เดือนแบบ Linear Baseline พร้อม R² และ Checklist ความพร้อมของฟิลด์ข้อมูลสำหรับฝึก ML / Process Mining
7. **โหมดสาธิต UI (Synthetic Demo)**: กดทดสอบทุกแท็บและกราฟได้ทันทีโดยไม่ปลอมแปลงข้อมูลจริง

## เริ่มใช้งานในเครื่อง
```bash
npm install
npm run dev
```

ทดสอบ Production Build:
```bash
npm run build
npm run preview
```

ทดสอบ Netlify Functions ในเครื่อง (ตัวเลือก):
```bash
npx netlify dev
```

## วิธี Deploy บน GitHub และ Netlify
1. แตกไฟล์ ZIP แล้วอัปโหลด **ไฟล์และโฟลเดอร์ภายใน `jira-process-intelligence/`** ขึ้น GitHub (ให้ `package.json` และ `netlify.toml` อยู่ระดับบนสุดของ Repository)
2. เข้า Netlify → **Add new site / Add new project** → **Import from Git** → เลือก Repository
3. ตรวจสอบค่า Build Settings (Netlify จะอ่านจาก `netlify.toml` ให้อัตโนมัติ):
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
   - **Functions directory:** `netlify/functions`
4. กด **Deploy**

## โครงสร้างโปรเจกต์
```text
jira-process-intelligence/
├── index.html
├── package.json
├── netlify.toml
├── .gitignore
├── README.md
├── DEPLOY_CHECKLIST.md
├── public/
│   └── favicon.svg
├── docs/
│   └── รายงานฉบับปรับปรุง_AI_Software_Process_Intelligence.docx
├── netlify/
│   └── functions/
│       ├── data.mjs
│       └── dashboard.mjs
└── src/
    ├── lib/
    │   └── analytics.js
    ├── main.js
    └── style.css
```

## ข้อจำกัดด้านข้อมูลที่ต้องสื่อสารอย่างโปร่งใส
- ชุดข้อมูลไม่มีรายได้ ต้นทุนจริง คะแนนความพึงพอใจลูกค้า หรือตัวระบุตัวตนรายบุคคล
- ไม่มีประวัติการเปลี่ยนสถานะ (Status Transition Log) จึงยังระบุขั้นตอนคอขวดภายในไม่ได้
- คะแนนความเสี่ยงเป็น Heuristic Rule ที่อธิบายเหตุผลได้ ไม่ใช่โมเดล ML ที่ผ่านการฝึก และห้ามใช้ประเมินพนักงานรายบุคคล
- หาก `/api/data` ดาวน์โหลดไฟล์ ZIP จาก Zenodo ไม่ทันเวลาจำกัดของ Serverless Function ให้ดาวน์โหลดไฟล์ `RedHat_OpenJira_ProcessDataset2024_Inputs.zip` แล้วกดปุ่ม **"อัปโหลด CSV / ZIP (หลัก)"** ซึ่งประมวลผลบนเบราว์เซอร์โดยตรง
