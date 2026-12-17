import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.AVRENIQ_TEST_DATABASE_URL;
const org='10000000-0000-4000-8000-000000000001';
const job='40000000-0000-4000-8000-000000000001';
const restricted='40000000-0000-4000-8000-000000000002';
const users=Object.fromEntries(['admin','officer','recruiter','student','outsider','unassigned'].map((role,index)=>[role,'71000000-0000-4000-8000-00000000000'+(index+1)]));
const read = path => readFile(new URL(path,import.meta.url),'utf8');

test('PostgreSQL migrations, row policies, workflow, race protection and resume privacy', {skip:!url && 'Set AVRENIQ_TEST_DATABASE_URL to a disposable PostgreSQL server'}, async t => {
  const admin = new pg.Client({connectionString:url});
  await admin.connect();
  t.after(()=>admin.end());
  const name='avreniq_test_'+randomUUID().replaceAll('-','');
  await admin.query('create database '+name);
  const testURL=new URL(url);
  testURL.pathname='/'+name;
  const db = new pg.Client({connectionString:testURL.toString()});
  try {
    await db.connect();
    await db.query(await read('./supabase-fixture.sql'));
    for (const path of ['migrations/202612150001_placement_schema.sql','migrations/202612150002_placement_operations.sql','migrations/202612150003_public_registration.sql','migrations/202612150004_registration_details.sql','migrations/202612150005_workspace_reference_deletion.sql','migrations/202612150006_academic_recruitment_catalog.sql','migrations/202612150007_registration_review_workflow.sql','migrations/202612150008_workspace_queries.sql','migrations/202612150009_placement_notification_events.sql','seed.sql']) {
      await db.query(await read('../../supabase/'+path));
    }
    for (const [role,id] of Object.entries(users)) await db.query('insert into auth.users(id,email) values ($1,$2)',[id,role+'@avreniq.example']);
    await db.query(await read('../../supabase/link-demo-accounts.sql'));
    const other='10000000-0000-4000-8000-000000000002';
    await db.query('insert into public.organizations (id,name) values ($1,$2)',[other,'Other College']);
    await db.query("insert into public.profiles (id,organization_id,role,name,email) values ($1,$2,'officer','Outsider','outsider@avreniq.example'),($3,$4,'recruiter','Unassigned','unassigned@avreniq.example')",[users.outsider,other,users.unassigned,org]);

    async function as(role, callback, client=db, databaseRole='authenticated') {
      await client.query('set role '+databaseRole);
      await client.query("select set_config('request.jwt.claim.sub',$1,false)",[users[role] ?? '']);
      try { return await callback(client); }
      finally { await client.query('reset role'); await client.query("select set_config('request.jwt.claim.sub','',false)"); }
    }
    const action=(client,actionName,module,id,input={})=>client.query('select public.placement_action($1,$2,$3,$4) as id',[actionName,module,id,input]).then(result=>result.rows[0].id);
    const count=async (client,table)=>(await client.query('select count(*)::int as total from '+table)).rows[0].total;
    await t.test('isolates organizations and blocks direct writes and anonymous actions',async()=>{
      assert.equal(await as('outsider',c=>count(c,'public.jobs')),0);
      assert.equal(await as('recruiter',c=>count(c,'public.jobs')),1);
      assert.equal(await as('unassigned',c=>count(c,'public.jobs')),0);
      assert.equal(await as('officer',c=>count(c,'public.jobs')),2);
      await assert.rejects(as('student',c=>c.query('update public.profiles set role=\'admin\'')),{code:'42501'});
      await assert.rejects(as('',c=>action(c,'apply','Jobs',job),db,'anon'),{code:'42501'});
      await assert.rejects(as('outsider',c=>action(c,'save','Students','50000000-0000-4000-8000-000000000001',{})),{code:'42501'});
    });

    let application;
    await t.test('checks eligibility and prevents simultaneous duplicate applications',async()=>{
      await assert.rejects(as('student',c=>action(c,'apply','Jobs',restricted)),/eligibility/);
      const peer=new pg.Client({connectionString:testURL.toString()});
      await peer.connect();
      try {
        const results=await Promise.allSettled([as('student',c=>action(c,'apply','Jobs',job)),as('student',c=>action(c,'apply','Jobs',job),peer)]);
        const success=results.filter(result=>result.status==='fulfilled');
        const failed=results.filter(result=>result.status==='rejected');
        assert.equal(success.length,1);
        assert.equal(failed[0].reason.code,'23505');
        application=success[0].value;
      } finally { await peer.end(); }
    });
    await t.test('allows recruiters to post for their company and staff to reject candidates',async()=>{
      const input={title:'Application Engineer',company_id:'30000000-0000-4000-8000-000000000001',
        location:'Remote',description:'Build campus recruitment tools.',closes_at:new Date(Date.now()+259200000).toISOString(),
        state:'Open',min_cgpa:7,max_backlogs:1};
      const id=await as('recruiter',c=>action(c,'save','Jobs',null,input));
      const rule=(await db.query('select min_cgpa,max_backlogs from public.eligibility_rules where job_id=$1',[id])).rows[0];
      assert.deepEqual(rule,{min_cgpa:'7.00',max_backlogs:1});
      await assert.rejects(as('recruiter',c=>action(c,'save','Jobs',null,{...input,company_id:'30000000-0000-4000-8000-000000000002'})),{code:'42501'});
      const existing='60000000-0000-4000-8000-000000000001';
      await assert.rejects(as('recruiter',c=>action(c,'Rejected','Applications',existing)),{code:'42501'});
      await as('officer',c=>action(c,'Rejected','Applications',existing));
      assert.equal((await db.query('select status from public.applications where id=$1',[existing])).rows[0].status,'Rejected');
    });
    await t.test('enforces staff and recruiter permissions and records an accepted offer',async()=>{
      const move=(role,name,input)=>as(role,c=>action(c,name,'Applications',application,input));
      const schedule={scheduled_at:new Date(Date.now()+86400000).toISOString(),mode:'Online',venue:'Room 2'};
      await assert.rejects(move('outsider','Under Review'),{code:'42501'});
      await assert.rejects(move('unassigned','Under Review'),{code:'42501'});
      await assert.rejects(move('student','Under Review'),{code:'42501'});
      await assert.rejects(move('recruiter','Shortlisted'),/stage/);
      await move('recruiter','Under Review');
      await move('officer','Shortlisted');
      await assert.rejects(move('officer','schedule',{...schedule,scheduled_at:'2020-01-01'}),/future/);
      await move('officer','schedule',schedule);
      await move('officer','Selected');
      const input={package:'8 LPA',respond_by:new Date(Date.now()+86400000).toISOString(),notes:'Graduate offer'};
      const offer=await move('recruiter','offer',input);
      await assert.rejects(move('officer','offer',input),{code:'23505'});
      await as('student',c=>action(c,'Accepted','Offers',offer));
      await assert.rejects(as('student',c=>action(c,'Declined','Offers',offer)),/no longer/);
      assert.equal((await db.query('select status from public.applications where id=$1',[application])).rows[0].status,'Offer Accepted');
      assert.equal(await as('student',c=>count(c,'public.notifications')),7);
      assert.equal((await as('student',c=>c.query("select count(*)::int total from public.notifications where event_key like 'application:%:submitted'"))).rows[0].total,1);
      assert.equal(await as('officer',c=>count(c,'public.audit_logs')),0);
      assert.ok(await as('admin',c=>count(c,'public.audit_logs'))>10);
    });
    await t.test('applies resume ownership and recruiter access policies',async()=>{
      const path=users.student+'/resume.pdf';
      const upload=(role,key)=>as(role,c=>c.query("insert into storage.objects (bucket_id,name) values ('resumes',$1)",[key]));
      await assert.rejects(upload('outsider',path),{code:'42501'});
      await upload('student',path);
      await as('student',c=>c.query('select public.set_resume($1)',[path]));
      assert.equal(await as('recruiter',c=>count(c,'storage.objects')),1);
      assert.equal(await as('unassigned',c=>count(c,'storage.objects')),0);
      assert.equal(await as('outsider',c=>count(c,'storage.objects')),0);
    });
    await t.test('original registration contract isolates queue and requires a verified routed target', async()=>{
      const applicant='71000000-0000-4000-8000-000000000020', unconfirmed='71000000-0000-4000-8000-000000000021';
      users.applicant=applicant; users.unconfirmed=unconfirmed;
      await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'new@example.test',now()),($2,'pending@example.test',null)",[applicant,unconfirmed]);
      const department=(await db.query('select id from public.departments where organization_id=$1 limit 1',[org])).rows[0].id;
      const roster=(await db.query("insert into public.students(organization_id,department_id,name,email,cgpa,graduation_year) values ($1,$2,'New Candidate','new@example.test',8,2027) returning id",[org,department])).rows[0].id;
      const submit=(role,requestedRole='student')=>as(role,c=>c.query("select public.request_registration($1,'New Candidate','College','Enrollment 123') as id",[requestedRole]));
      await assert.rejects(submit('unconfirmed'),{code:'42501'});
      await assert.rejects(submit('applicant','admin'),{code:'22023'});
      const request=(await submit('applicant')).rows[0].id;
      assert.equal((await submit('applicant')).rows[0].id,request);
      assert.equal(await as('applicant',c=>count(c,'public.registration_requests')),1);
      assert.equal(await as('admin',c=>count(c,'public.registration_requests')),0);
      await assert.rejects(as('applicant',c=>c.query('select avreniq_private.route_registration($1,$2,$3)',[request,org,roster])),{code:'42501'});
      const queue=await as('admin',c=>c.query("select public.registration_admin_queue('', 'pending', 0,null,null,true) as q"));
      assert.equal(queue.rows[0].q.rows[0].id,request);
      const decision=(role)=>as(role,c=>c.query("select public.decide_registration($1,'approve','Case 123',$2)",[request,queue.rows[0].q.rows[0].details_updated_at]));
      await assert.rejects(decision('outsider'),{code:'42501'});
      await assert.rejects(decision('officer'),{code:'42501'});
      await assert.rejects(decision('recruiter'),{code:'42501'});
      await decision('admin');
      assert.equal((await db.query('select role from public.profiles where id=$1',[applicant])).rows[0].role,'student');
      assert.equal((await db.query('select profile_id from public.students where id=$1',[roster])).rows[0].profile_id,applicant);
      await assert.rejects(as('admin',c=>count(c,'avreniq_private.registration_reviews')),{code:'42501'});
    });
  } finally {
    await db.end();
    await admin.query('drop database '+name);
  }
});

