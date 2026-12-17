import assert from 'node:assert/strict';
import test from 'node:test';
import '../../offline/core.js';

const core = globalThis.Avreniq;
const future = days => new Date(Date.now()+days*86400000).toISOString();

test('eligibility checks posting state, deadline, CGPA, backlog, year and department', () => {
  const student = {cgpa:8.5,backlogs:0,graduation_year:2027,department_id:'cs'};
  const job = {state:'Open',closes_at:future(2)};
  const rule = {min_cgpa:8,max_backlogs:0,graduation_year:2027,department_id:'cs'};
  assert.equal(core.eligibility(student,job,rule),'');
  for (const changes of [{cgpa:7.5},{backlogs:1},{graduation_year:2028},{department_id:'it'}]) {
    assert.match(core.eligibility({...student,...changes},job,rule),/eligibility/);
  }
  assert.match(core.eligibility(student,{...job,state:'Draft'},rule),/closed/);
  assert.match(core.eligibility(student,{...job,closes_at:future(-1)},rule),/closed/);
  assert.match(core.eligibility(undefined,job,rule),/profile/);
});

test('offline workflow prevents duplicates and requires interview and offer records', () => {
  let data=core.seed();
  const officer=data.profiles.find(row=>row.role==='officer');
  const student=data.profiles.find(row=>row.role==='student');
  const job=data.jobs.find(row=>row.id==='j-1');
  data=core.applyLocal(data,'student',student,'apply','Jobs',job);
  assert.throws(()=>core.applyLocal(data,'student',student,'apply','Jobs',job),/already applied/);
  const id=data.applications[0].id;
  const app=()=>data.applications.find(row=>row.id===id);
  const move=(action,input)=>{ data=core.applyLocal(data,'officer',officer,action,'Applications',app(),input); };
  assert.throws(()=>move('Shortlisted'),/unavailable/);
  move('Under Review');
  move('Shortlisted');
  assert.throws(()=>move('schedule',{scheduled_at:future(-1)}),/future/);
  move('schedule',{scheduled_at:future(2),mode:'Online',venue:'Interview room'});
  move('Selected');
  move('offer',{respond_by:future(7),package:'8 LPA',notes:''});
  assert.throws(()=>move('offer',{respond_by:future(7)}),/unavailable/);
  const offer=data.offers.find(row=>row.application_id===id);
  data=core.applyLocal(data,'student',student,'Accepted','Offers',offer);
  assert.equal(app().status,'Offer Accepted');
  assert.throws(()=>core.applyLocal(data,'student',student,'Declined','Offers',data.offers.find(row=>row.id===offer.id)),/unavailable/);
  assert.ok(data.notifications.some(row=>row.recipient_id===student.id && row.message.includes('Offer Accepted')));
});

test('reports count unique placed candidates and escape spreadsheet formulas', () => {
  const data={departments:[{id:'d',name:'=HYPERLINK("example")'}],students:[{id:'s',department_id:'d'},{id:'t',department_id:'d'}],applications:[
    {student_id:'s',status:'Offer Accepted'},{student_id:'s',status:'Offer Accepted'},{student_id:'t',status:'Selected'}
  ]};
  assert.deepEqual(core.report(data),[{name:'=HYPERLINK("example")',total:2,placed:1,rate:50}]);
  assert.match(core.csv(data),/"'=HYPERLINK\(""example""\)","2","1","50%"/);
});

test('demo scopes applicant details and notifications by role', () => {
  const data=core.seed(), student=data.profiles.find(row=>row.role==='student');
  const own=core.scoped(data,'student',student);
  assert.equal(own.students.length,1);
  assert.ok(own.applications.every(row=>row.student_id===own.students[0].id));
  assert.ok(own.notifications.every(row=>row.recipient_id===student.id));
  const recruiter=data.profiles.find(row=>row.role==='recruiter');
  assert.ok(core.scoped(data,'recruiter',recruiter).jobs.every(row=>row.company_id==='co-0'));
});

