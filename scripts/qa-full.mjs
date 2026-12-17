import { spawnSync } from 'node:child_process';
import { mkdirSync,writeFileSync } from 'node:fs';
const steps=['build','test','test:integration','test:scale','test:e2e'];
const report=[];
for(const step of steps){
  if (['test:integration','test:scale'].includes(step) && !process.env.AVRENIQ_TEST_DATABASE_URL) { report.push({step,status:'blocked',reason:'Disposable PostgreSQL URL not configured'}); continue; }
  const result=spawnSync(process.platform==='win32'?'npm.cmd':'npm',['run',step],{stdio:'inherit',shell:process.platform==='win32'});
  report.push({step,status:result.status===0?'passed':'failed'});
}
mkdirSync('.qa/full',{recursive:true});writeFileSync('.qa/full/report.json',JSON.stringify({generatedAt:new Date().toISOString(),checks:report},null,2));
console.table(report);
if(report.some(x=>x.status!=='passed'))process.exitCode=1;
