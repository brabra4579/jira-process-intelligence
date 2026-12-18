import JSZip from 'jszip';
import Papa from 'papaparse';
const ZIP_URL='https://zenodo.org/records/14558684/files/RedHat_OpenJira_ProcessDataset2024_Inputs.zip?download=1';
const SNAPSHOT='2024-11-27T00:00:00Z';
const norm=s=>String(s??'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const pick=(row,names)=>{const keys=Object.keys(row);for(const n of names){const k=keys.find(x=>norm(x)===norm(n));if(k)return row[k]}return ''};
const date=v=>{if(!v)return null;const d=new Date(v);return Number.isNaN(d.getTime())?null:d};
const month=d=>d.toISOString().slice(0,7);
const days=(a,b)=>(b-a)/86400000;
export const handler = async()=>{
 try{
  const response=await fetch(ZIP_URL,{headers:{'User-Agent':'JiraProcessIntelligence/1.0'}});
  if(!response.ok)throw new Error(`Zenodo returned ${response.status}`);
  const zip=await JSZip.loadAsync(await response.arrayBuffer());
  const files=Object.values(zip.files).filter(f=>!f.dir&&f.name.toLowerCase().endsWith('.csv'));
  if(!files.length)throw new Error('ไม่พบไฟล์ CSV ใน ZIP');
  const issues=[], errors=[];
  for(const file of files){
   try{
    const csv=await file.async('text');
    const parsed=Papa.parse(csv,{header:true,skipEmptyLines:true,dynamicTyping:false});
    for(const r of parsed.data){
     const created=date(pick(r,['Created'])); if(!created)continue;
     const resolved=date(pick(r,['Resolved']));
     issues.push({key:pick(r,['Issue key','Issue Key']),type:pick(r,['Issue Type','Issue type'])||'Unknown',status:pick(r,['Status'])||'Unknown',project:pick(r,['Project key','Project Key'])||'Unknown',projectName:pick(r,['Project name','Project Name'])||pick(r,['Project key','Project Key'])||'Unknown',created:created.toISOString(),resolved:resolved?.toISOString()||null,cycleDays:resolved?Math.max(0,days(created,resolved)):null});
    }
   }catch(e){errors.push(`${file.name}: ${e.message}`)}
  }
  if(!issues.length)throw new Error('อ่านข้อมูล CSV ไม่สำเร็จ: '+errors.join('; '));
  const byMonth={},byProject={},byType={},byStatus={};let resolvedCount=0,totalCycle=0,cycleN=0,openCount=0;
  const cycleByProject={};
  for(const x of issues){
   const m=month(new Date(x.created));byMonth[m]??={month:m,created:0,resolved:0};byMonth[m].created++;
   if(x.resolved){resolvedCount++;totalCycle+=x.cycleDays;cycleN++;byMonth[month(new Date(x.resolved))]??={month:month(new Date(x.resolved)),created:0,resolved:0};byMonth[month(new Date(x.resolved))].resolved++;(cycleByProject[x.project]??=[]).push(x.cycleDays)}else openCount++;
   const p=x.project;byProject[p]??={project:p,name:x.projectName,created:0,resolved:0,open:0,cycleTotal:0,cycleN:0};byProject[p].created++;if(x.resolved){byProject[p].resolved++;byProject[p].cycleTotal+=x.cycleDays;byProject[p].cycleN++}else byProject[p].open++;
   const t=x.type;byType[t]??={type:t,count:0,resolved:0};byType[t].count++;if(x.resolved)byType[t].resolved++;
   const s=x.status;byStatus[s]=(byStatus[s]||0)+1;
  }
  const median=a=>{if(!a?.length)return null;const z=[...a].sort((x,y)=>x-y),i=Math.floor(z.length/2);return z.length%2?z[i]:(z[i-1]+z[i])/2};
  const projects=Object.values(byProject).map(p=>{const med=median(cycleByProject[p.project]||[]);return {...p,closeRate:p.created?p.resolved/p.created:0,avgCycleDays:p.cycleN?p.cycleTotal/p.cycleN:null,medianCycleDays:med,openRisk:p.open&&med?Math.min(100,Math.round((p.open/Math.max(1,p.created))*45+Math.min(55,(p.open/Math.max(1,p.resolved))*10))):null}}).sort((a,b)=>b.open-a.open);
  return {statusCode:200,headers:{'content-type':'application/json','cache-control':'public, max-age=3600'},body:JSON.stringify({source:'Zenodo 14558684',snapshot:'2024-11-27',total:issues.length,projects:projects.length,resolved:resolvedCount,open:openCount,closeRate:issues.length?resolvedCount/issues.length:0,avgCycleDays:cycleN?totalCycle/cycleN:null,monthly:Object.values(byMonth).sort((a,b)=>a.month.localeCompare(b.month)),projectsTop:projects.slice(0,40),types:Object.values(byType).sort((a,b)=>b.count-a.count),statuses:Object.entries(byStatus).map(([status,count])=>({status,count})),risk:projects.filter(p=>p.open>0).sort((a,b)=>(b.openRisk??0)-(a.openRisk??0)).slice(0,12),notes:['ข้อมูลไม่มีรายได้หรือข้อมูลพนักงาน','ไม่มีประวัติการเปลี่ยนสถานะระหว่างทาง','งานที่ยังไม่ Resolved คำนวณอายุถึงวัน snapshot 2024-11-27','คะแนนความเสี่ยงเป็นกฎเชิงอธิบาย ไม่ใช่ผลทำนายจากโมเดลที่ฝึกแล้ว'],errors:errors.slice(0,5)})};
 }catch(e){return {statusCode:502,headers:{'content-type':'application/json'},body:JSON.stringify({error:e.message,help:'หาก Netlify Function ดาวน์โหลด ZIP ไม่ได้ ให้อัปโหลด CSV ที่แตกจาก ZIP ผ่านหน้าเว็บ'})}}
};
