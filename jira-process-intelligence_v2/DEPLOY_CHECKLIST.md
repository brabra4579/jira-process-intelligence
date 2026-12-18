# Netlify Deployment Checklist (v2.0)

- [ ] ตรวจสอบไฟล์ `jira-process-intelligence-preview.html` ในเครื่องก่อน Deploy
- [ ] รัน `npm install` และ `npm run build` ในเครื่องให้ผ่านโดยไม่มี error
- [ ] Push เนื้อหาภายในโฟลเดอร์ `jira-process-intelligence/` ขึ้น GitHub (ให้ `package.json` และ `netlify.toml` อยู่ระดับบนสุด)
- [ ] Import Repository เข้า Netlify โดยใช้ Build command: `npm run build`, Publish directory: `dist`, Functions directory: `netlify/functions`
- [ ] หลัง Deploy ทดสอบหน้าเว็บครบทั้ง 5 แท็บด้วยปุ่ม **"โหลดข้อมูลสาธิต UI"**
- [ ] ทดสอบ `/api/dashboard` (ปุ่ม **"เชื่อมต่อ Dashboard เดิม"**)
- [ ] ทดสอบ `/api/data` (ปุ่ม **"ดึงข้อมูล Zenodo"**) — หากติด Timeout หรือ Zenodo จำกัดการดึง ให้ดาวน์โหลด ZIP แล้วทดสอบผ่านปุ่ม **"อัปโหลด CSV / ZIP (หลัก)"**
- [ ] ตรวจสอบตาราง Data Reconciliation เทียบตัวเลขกับรายงาน (`499,373` Issues, `249` Projects, ลบซ้ำ `5,202` แถว) ก่อนนำเสนอจริง
- [ ] ทดสอบปุ่ม **"ส่งออก CSV รายงานประชุม"** และ **"พิมพ์ / บันทึก PDF ประชุม"**
