import pg from 'pg';
import { pathToFileURL } from 'node:url';

// Synthetic benchmark only. No auth users; never run against hosted Supabase.
export async function seedScale(client, size) {
  if (!['medium','large'].includes(size)) throw Error('Choose medium or large.');
  const students=size==='medium'?500:5000, jobs=size==='medium'?60:500, companies=size==='medium'?24:150, perStudent=size==='medium'?2:3;
  const key='synthetic-scale-'+size;
  const {rows:[org]}=await client.query("select md5($1)::uuid id",[key]);
  await client.query('begin');
  try {
    await client.query("insert into public.organizations(id,name,synthetic_dataset) values($1,$2,$3) on conflict(id) do nothing",[org.id,'Synthetic '+size+' college','avreniq-'+size+'-v1']);
    await client.query("insert into public.departments(id,organization_id,name,code) select md5($1||'dep'||i)::uuid,$2,'Department '||i,'D'||i from generate_series(1,10) i on conflict(id) do nothing",[key,org.id]);
    await client.query("insert into public.companies(id,organization_id,name,industry) select md5($1||'company'||i)::uuid,$2,'Synthetic employer '||i,'Technology' from generate_series(1,$3::int) i on conflict(id) do nothing",[key,org.id,companies]);
    await client.query("insert into public.students(id,organization_id,department_id,name,email,cgpa,graduation_year,skills) select md5($1||'student'||i)::uuid,$2,md5($1||'dep'||(1+i%10))::uuid,'Synthetic student '||i,$1||i||'@example.test',6+(i%40)/10.0,extract(year from now())::int+1,'HTML, SQL' from generate_series(1,$3::int) i on conflict(id) do nothing",[key,org.id,students]);
    await client.query("insert into public.jobs(id,organization_id,company_id,title,location,description,closes_at,state) select md5($1||'job'||i)::uuid,$2,md5($1||'company'||(1+i%$4::int))::uuid,'Synthetic job '||i,'Remote','Synthetic test posting',now()+interval '30 days','Open' from generate_series(1,$3::int) i on conflict(id) do nothing",[key,org.id,jobs,companies]);
    await client.query("insert into public.eligibility_rules(organization_id,job_id,min_cgpa,max_backlogs) select $1,id,6,0 from public.jobs where organization_id=$1 on conflict(job_id) do nothing",[org.id]);
    await client.query("insert into public.applications(id,organization_id,student_id,job_id,status) select md5($1||'app'||i||':'||j)::uuid,$2,md5($1||'student'||i)::uuid,md5($1||'job'||(1+(i+j)%$4::int))::uuid,'Applied' from generate_series(1,$3::int) i cross join generate_series(1,$5::int) j on conflict(id) do nothing",[key,org.id,students,jobs,perStudent]);
    await client.query('commit');
  } catch(error) { await client.query('rollback'); throw error; }
  return {organizationId:org.id,students,jobs,companies,applications:students*perStudent};
}
if (import.meta.url===pathToFileURL(process.argv[1]||'').href) {
  const url=new URL(process.env.AVRENIQ_TEST_DATABASE_URL||'postgresql://invalid.invalid');
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || process.env.AVRENIQ_ALLOW_SYNTHETIC_SEED!=='YES') throw Error('Use a disposable loopback database and explicitly set AVRENIQ_ALLOW_SYNTHETIC_SEED=YES.');
  const db=new pg.Client({connectionString:url.href}); await db.connect();
  try { console.log(await seedScale(db,process.argv[2])); } finally { await db.end(); }
}
