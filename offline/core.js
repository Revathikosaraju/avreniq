(() => {
  'use strict';
  const stages = ['Applied', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Selected', 'Rejected', 'Offer Accepted', 'Offer Declined'];
  const transitions = {
    Applied: ['Under Review'],
    'Under Review': ['Shortlisted', 'Rejected'],
    Shortlisted: ['Interview Scheduled', 'Rejected'],
    'Interview Scheduled': ['Selected', 'Rejected']
  };
  const roles = { admin: 'College Admin', officer: 'Placement Officer', recruiter: 'Recruiter', student: 'Student' };
  const modules = [
    ['Dashboard','⌂','Workspace'], ['Students','♙','Workspace'], ['Departments','▦','Workspace'],
    ['Companies','▥','Workspace'], ['Jobs','▣','Recruitment'], ['Applications','▤','Recruitment'],
    ['Interviews','▧','Recruitment'], ['Offers','◇','Recruitment'], ['Placement Reports','◩','Insights'],
    ['Notifications','♧','Account'], ['Profile','◎','Account'], ['Settings','⚙','Account']
  ];
  const recordTables = { Students:'students', Departments:'departments', Companies:'companies', Jobs:'jobs', Applications:'applications', Interviews:'interviews', Offers:'offers', Notifications:'notifications' };
  const columns = {
    Students:[['Name','name'],['Department','department'],['CGPA','cgpa'],['Graduation','graduation_year']],
    Departments:[['Department','name'],['Code','code']],
    Companies:[['Company','name'],['Industry','industry'],['Website','website']],
    Jobs:[['Job title','title'],['Company','company'],['Location','location'],['Applications close','closes_at'],['Status','state']],
    Applications:[['Candidate','student'],['Role','job'],['Company','company'],['Applied','created_at'],['Stage','status']],
    Interviews:[['Candidate','student'],['Role','job'],['Starts','scheduled_at'],['Mode','mode'],['Venue / link','venue']],
    Offers:[['Candidate','student'],['Role','job'],['Package','package'],['Respond by','respond_by'],['Status','status']],
    Notifications:[['Notification','message'],['Received','created_at'],['Status','read_status']]
  };
  const fields = {
    Students:[['name','Full name'],['email','Email','email'],['department_id','Department','departments'],['cgpa','CGPA','number',0,10],['graduation_year','Graduation year','number',2000,2100],['backlogs','Active backlogs','number',0,50],['skills','Skills (comma-separated)']],
    Departments:[['name','Department name'],['code','Department code']],
    Companies:[['name','Company name'],['industry','Industry'],['website','Website','url']],
    Jobs:[['title','Job title'],['company_id','Company','companies'],['location','Location'],['description','Job description','textarea'],['closes_at','Applications close','datetime-local'],['state','Posting status','jobStates'],['min_cgpa','Minimum CGPA','number',0,10],['max_backlogs','Maximum active backlogs','number',0,50],['graduation_year','Eligible graduation year (optional)','number',2000,2100],['department_id','Eligible department (optional)','departments']],
    Interviews:[['scheduled_at','Interview date and time','datetime-local'],['mode','Mode','modes'],['venue','Venue or meeting link']],
    Offers:[['package','Compensation'],['respond_by','Respond by','datetime-local'],['notes','Offer notes','textarea']],
    Profile:[['name','Full name'],['email','Email','email'],['skills','Skills (comma-separated)']],
    Settings:[['email_updates','Email preference','preferences']]
  };
  const choices = {
    jobStates:[{id:'Open',name:'Open'},{id:'Draft',name:'Draft'},{id:'Closed',name:'Closed'}],
    modes:[{id:'Online',name:'Online'},{id:'On campus',name:'On campus'},{id:'On site',name:'On site'}],
    preferences:[{id:'true',name:'Enabled'},{id:'false',name:'Disabled'}]
  };
  const subtitles = {
    Dashboard:'Track placement activity, hiring progress and upcoming interviews.',
    Students:'Manage candidate profiles and academic eligibility.',
    Departments:'Maintain academic departments and their placement records.',
    Companies:'Manage employers participating in campus recruitment.',
    Jobs:'Browse vacancies, posting deadlines and eligibility requirements.',
    Applications:'Review candidates and move them through the hiring process.',
    Interviews:'View scheduled interviews, meeting details and candidate assignments.',
    Offers:'Issue offers and track candidate decisions.',
    'Placement Reports':'Measure placement outcomes across departments.',
    Notifications:'Review updates that need your attention.',
    Profile:'Manage your account and placement profile.',
    Settings:'Manage your workspace preferences.'
  };
  const groups = ['Workspace','Recruitment','Insights','Account'];
  const persistedTables = ['organizations','profiles','departments','students','companies','recruiters','jobs','eligibility_rules','applications','interviews','offers','notifications'];
  const staff = role => role === 'admin' || role === 'officer';
  const visible = (module,role) => (module !== 'Departments' && module !== 'Students' && module !== 'Placement Reports') || staff(role);
  const editable = (module,role) => staff(role) && ['Students','Departments','Companies','Jobs'].includes(module) || role === 'recruiter' && module === 'Jobs';
  const resolve = (data,table,id) => (data[table] || []).find(row => row.id === id);
  const initials = name => String(name || 'Avreniq').trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
  const safeDate = (value,time=false) => value ? new Intl.DateTimeFormat('en-GB',time ? {dateStyle:'medium',timeStyle:'short'} : {day:'numeric',month:'short',year:'numeric'}).format(new Date(value)) : '—';
  const rowValue = (data,row,key) => {
    if (key==='read_status') return row.read_at ? 'Read' : 'Unread';
    if (key==='department') return resolve(data,'departments',row.department_id)?.name ?? '—';
    if (['student','job','company'].includes(key)) {
      const application = row.application_id ? resolve(data,'applications',row.application_id) : row;
      if (key==='student') return resolve(data,'students',application?.student_id)?.name ?? '—';
      const job=resolve(data,'jobs',application?.job_id);
      if (key==='job') return job?.title ?? '—';
      return resolve(data,'companies',row.company_id || job?.company_id)?.name ?? '—';
    }
    if (['_at','respond_by'].some(suffix=>key.endsWith(suffix))) return safeDate(row[key],key === 'scheduled_at');
    return row[key] ?? '—';
  };
  const statusClass = status => ['Selected','Offer Accepted','Accepted','Open'].includes(status) ? 'green' :
    ['Rejected','Offer Declined','Declined','Closed'].includes(status) ? 'red' :
    ['Under Review','Pending','Unread'].includes(status) ? 'amber' :
    ['Shortlisted','Interview Scheduled'].includes(status) ? 'purple' : 'blue';
  const eligibility = (student,job,rule,now = new Date()) => {
    if (!student) return 'Complete your student profile before applying.';
    if (job.state !== 'Open' || new Date(job.closes_at) <= now) return 'Applications are closed.';
    if (rule && (student.cgpa < rule.min_cgpa || student.backlogs > rule.max_backlogs ||
      rule.graduation_year && student.graduation_year !== rule.graduation_year ||
      rule.department_id && student.department_id !== rule.department_id)) return 'Your academic record does not meet the eligibility criteria.';
    return '';
  };
  const actions = (data,role,module,row,profile) => {
    if (!row) return [];
    if (module === 'Applications' && role !== 'student') {
      const next = (transitions[row.status] || []).map(stage => [stage === 'Interview Scheduled' ? 'schedule' : stage, {
        'Under Review':'Start review', Shortlisted:'Shortlist', 'Interview Scheduled':'Schedule interview', Selected:'Select candidate', Rejected:'Reject'
      }[stage]]);
      if (row.status === 'Selected' && !(data.offers || []).some(offer=>offer.application_id===row.id)) next.push(['offer','Issue offer']);
      return next;
    }
    if (module === 'Jobs' && role === 'student') {
      const student = (data.students || []).find(candidate=>candidate.profile_id === profile.id);
      return data.applications.some(app=>app.job_id===row.id && app.student_id===student?.id) ? [] : [['apply','Apply for job']];
    }
    if (module === 'Offers' && role === 'student' && row.status === 'Pending' && new Date(row.respond_by) > new Date()) return [['Accepted','Accept offer'],['Declined','Decline offer']];
    if (module === 'Notifications' && !row.read_at) return [['read','Mark as read']];
    if (editable(module,role) && (module !== 'Jobs' || role !== 'recruiter' || data.recruiters.some(item=>item.profile_id===profile.id && item.company_id===row.company_id))) return [['edit','Edit record']];
    return [];
  };
  const report = data => {
    const placed = new Set(data.applications.filter(app=>app.status==='Offer Accepted').map(app=>app.student_id));
    return data.departments.map(department=>{
      const students = data.students.filter(student=>student.department_id===department.id);
      const count = students.filter(student=>placed.has(student.id)).length;
      return {name:department.name, total:students.length, placed:count, rate:students.length ? Math.round(count/students.length*100) : 0};
    });
  };
  const filtered = (data,module,query,status) => {
    const search = query.trim().toLowerCase();
    const rows = (data[recordTables[module]] || []).filter(row =>
      (!status || row.status === status) &&
      (!search || columns[module].some(([,key]) => String(rowValue(data,row,key)).toLowerCase().includes(search))));
    if (module === 'Applications' || module === 'Notifications') return rows.sort((a,b)=>b.created_at.localeCompare(a.created_at));
    if (module === 'Interviews') return rows.sort((a,b)=>a.scheduled_at.localeCompare(b.scheduled_at));
    return rows;
  };
  const dashboard = data => {
    const now = new Date();
    const active = data.jobs.filter(job=>job.state==='Open' && new Date(job.closes_at)>now).length;
    const pending = data.interviews.filter(row=>new Date(row.scheduled_at)>now).sort((a,b)=>a.scheduled_at.localeCompare(b.scheduled_at));
    const placed = new Set(data.applications.filter(a=>a.status==='Offer Accepted').map(a=>a.student_id)).size;
    const trend = Array.from({length:6},(_,i)=>{
      const date = new Date(now.getFullYear(),now.getMonth()-5+i,1);
      const next = new Date(date.getFullYear(),date.getMonth()+1,1);
      const monthly = data.applications.filter(a=>new Date(a.created_at)>=date && new Date(a.created_at)<next);
      return {month:new Intl.DateTimeFormat('en',{month:'short'}).format(date), applications:monthly.length, advanced:monthly.filter(a=>!['Applied','Under Review','Rejected'].includes(a.status)).length};
    });
    const chartMax = Math.max(4, Math.ceil(Math.max(...trend.map(month=>month.applications))/4)*4);
    const pipeline = [
      ['New / reviewing', data.applications.filter(a=>['Applied','Under Review'].includes(a.status)).length,'blue'],
      ['Shortlisted', data.applications.filter(a=>a.status==='Shortlisted').length,'purple'],
      ['Interview scheduled', data.applications.filter(a=>a.status==='Interview Scheduled').length,'amber'],
      ['Selected / accepted', data.applications.filter(a=>['Selected','Offer Accepted'].includes(a.status)).length,'green'],
      ['Rejected / declined', data.applications.filter(a=>['Rejected','Offer Declined'].includes(a.status)).length,'red']
    ];
    return { active, pending, placed, trend, chartMax, pipeline, recent:[...data.applications].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,5) };
  };
  const seed = () => {
    const now = new Date();
    const after = days => new Date(now.getTime()+days*86400000).toISOString();
    const data = Object.fromEntries(persistedTables.map(table=>[table,[]]));
    data.organizations = [{id:'campus',name:'Westbridge College'}];
    data.profiles = [
      {id:'officer',name:'Maya Patel',email:'maya@westbridge.example',role:'officer',email_updates:true},
      {id:'admin',name:'Jordan Lee',email:'jordan@westbridge.example',role:'admin',email_updates:true},
      {id:'recruiter',name:'Morgan Chen',email:'morgan@northstar.example',role:'recruiter',email_updates:true},
      {id:'student',name:'Aarav Mehta',email:'aarav@westbridge.example',role:'student',email_updates:true}
    ].map(profile=>({...profile,organization_id:'campus'}));
    data.departments = ['Computer Science','Information Technology','Electronics','Business Administration'].map((name,i)=>({id:'dep-'+i,name,code:['CSE','IT','ECE','BBA'][i]}));
    data.companies = ['Northstar Labs','Vertex Systems','Brightline Health','Meridian Financial','Fieldwork Studio','Atlas Robotics'].map((name,i)=>({id:'co-'+i,name,industry:['Software','Technology','Healthcare','Finance','Design','Industrial'][i],website:'https://example.com'}));
    data.recruiters = [{id:'rec-1',profile_id:'recruiter',company_id:'co-0'}];
    const first = ['Aarav','Ishita','Rohan','Ananya','Vivaan','Diya','Arjun','Meera','Rehan','Sara','Nikhil','Neha','Tara','Ishan','Kavya','Dev','Aditi','Riya','Kabir','Priya','Vikram','Siya','Aditya','Zoya'];
    const last = ['Mehta','Rao','Sharma','Iyer','Verma','Nair','Shah','Kapoor','Khan','Das','Jain','Gupta'];
    data.students = Array.from({length:96},(_,i)=>({id:'s-'+i,profile_id:i===0?'student':null,name:first[i%first.length]+' '+last[(i+Math.floor(i/first.length))%last.length],
      email:'student'+(i+1)+'@westbridge.example',department_id:'dep-'+(i%4),cgpa:i===0?8.7:(68+i%30)/10,graduation_year:now.getFullYear()+1,backlogs:i%11===1?1:0,skills:i%2?'SQL, Python, Research':'TypeScript, SQL, Communication'}));
    data.students[0].email=data.profiles[3].email;
    data.jobs = ['Software Engineer I','Product Analyst','Clinical Data Associate','Finance Graduate','UX Design Associate','Robotics Engineer','Cloud Support Engineer','Business Operations','Quality Engineer','Data Analyst','IT Associate','Customer Success'].map((title,i)=>({
      id:'j-'+i,title,company_id:'co-'+i%6,location:['Bengaluru','Hyderabad','Chennai','Pune'][i%4],description:'Join the graduate hiring program and collaborate with an experienced team on customer-facing projects.',closes_at:after(20+i),state:i===11?'Draft':'Open'
    }));
    data.eligibility_rules = data.jobs.map((job,i)=>({id:'r-'+i,job_id:job.id,min_cgpa:i%4===3?8.5:7,max_backlogs:0,graduation_year:now.getFullYear()+1,department_id:null}));
    const order = ['Under Review','Shortlisted','Applied','Interview Scheduled','Selected','Offer Accepted','Rejected','Offer Declined','Applied','Shortlisted'];
    data.applications = Array.from({length:106},(_,i)=>{
      const month = Math.min(5,Math.floor(Math.sqrt(i/106)*6));
      const date = new Date(now.getFullYear(),now.getMonth()-5+month,1+ i%Math.min(20,month===5?now.getDate():20),9);
      return {id:'a-'+i,student_id:'s-'+i%96,job_id:'j-'+(i===0?0:1+i%10),status:order[i%order.length],created_at:i<5?after(-i):date.toISOString()};
    });
    data.interviews = data.applications.filter(a=>['Interview Scheduled','Selected','Offer Accepted','Rejected','Offer Declined'].includes(a.status)).map((a,i)=>({
      id:'i-'+i,application_id:a.id,scheduled_at:after(a.status==='Interview Scheduled'?i%16+1:-i-1),mode:i%2?'On campus':'Online',venue:i%2?'Placement Cell, Room 204':'Meet link shared by recruiter'
    }));
    data.offers = data.applications.filter(a=>['Offer Accepted','Offer Declined'].includes(a.status)).map((a,i)=>({id:'o-'+i,application_id:a.id,package:'₹8 LPA',respond_by:after(10),status:a.status.slice(6),notes:'Graduate hiring program'}));
    data.notifications = data.profiles.map(profile=>({id:'n-'+profile.id,recipient_id:profile.id,message:'Welcome to the Westbridge placement workspace.',read_at:null,created_at:after(0)}));
    return data;
  };
  const scoped = (data,role,profile) => {
    const student = data.students.find(row=>row.profile_id===profile.id);
    const company = data.recruiters.find(row=>row.profile_id===profile.id)?.company_id;
    const relatedJobs = data.jobs.filter(job=>role==='recruiter'?job.company_id===company:job.state==='Open' || data.applications.some(app=>app.job_id===job.id && app.student_id===student?.id));
    const applications = staff(role)?data.applications:data.applications.filter(app=>role==='student'?app.student_id===student?.id:relatedJobs.some(job=>job.id===app.job_id));
    return {
      ...data,
      profiles:[profile],
      students:staff(role)?data.students:data.students.filter(row=>row.id===student?.id || applications.some(app=>app.student_id===row.id)),
      jobs:staff(role)?data.jobs:relatedJobs,
      applications,
      interviews:data.interviews.filter(row=>applications.some(app=>app.id===row.application_id)),
      offers:data.offers.filter(row=>applications.some(app=>app.id===row.application_id)),
      notifications:data.notifications.filter(row=>row.recipient_id===profile.id)
    };
  };
  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)) || seed(); }
    catch { return seed(); }
  }
  const save = (key,data) => localStorage.setItem(key,JSON.stringify(data));
  const recordDefaults = { cgpa:0, backlogs:0, graduation_year:'', min_cgpa:0, max_backlogs:0, state:'Open', mode:'Online', email_updates:'true' };
  const newId = () => globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)+Date.now();
  const applyLocal = (data,role,profile,action,module,row,input={}) => {
    const now = new Date().toISOString();
    const next = structuredClone(data);
    const selected = resolve(next,recordTables[module],row?.id);
    const setStatus = (app,status) => {
      app.status=status;
      const recipient = resolve(next,'students',app.student_id)?.profile_id;
      if (recipient) next.notifications.unshift({id:newId(),recipient_id:recipient,message:rowValue(next,app,'job')+' · '+status,created_at:now,read_at:null});
    };
    if (action==='save') {
      if (!editable(module,role) && !['Profile','Settings'].includes(module)) throw Error('This action is unavailable to your role.');
      if (module==='Profile' || module==='Settings') {
        Object.assign(resolve(next,'profiles',profile.id),input);
        const student = next.students.find(item=>item.profile_id===profile.id);
        if (student && module==='Profile') Object.assign(student,input);
        return next;
      }
      if (role==='recruiter' && !next.recruiters.some(item=>item.profile_id===profile.id&&item.company_id===input.company_id)) throw Error('Choose your assigned company.');
      const payload = {...input};
      if (module==='Jobs') {
        const rule = selected && next.eligibility_rules.find(item=>item.job_id===selected.id);
        if (selected && selected.company_id!==input.company_id && next.applications.some(app=>app.job_id===selected.id)) throw Error('A job with applications cannot change companies.');
        const rules = Object.fromEntries(['min_cgpa','max_backlogs','graduation_year','department_id'].map(key=>[key,payload[key]]));
        Object.keys(rules).forEach(key=>delete payload[key]);
        if (rule) Object.assign(rule,rules);
        else {
          const jobId=selected?.id ?? newId();
          if (!selected) payload.id=jobId;
          next.eligibility_rules.push({id:newId(),job_id:jobId,...rules});
        }
      }
      if (selected) Object.assign(selected,payload);
      else next[recordTables[module]].unshift({id:newId(),...payload});
      return next;
    }
    if (action==='apply' && role==='student') {
      const student=next.students.find(item=>item.profile_id===profile.id);
      const result=eligibility(student,selected,next.eligibility_rules.find(rule=>rule.job_id===selected.id));
      if (result) throw Error(result);
      if (next.applications.some(app=>app.job_id===selected.id&&app.student_id===student.id)) throw Error('You have already applied to this job.');
      next.applications.unshift({id:newId(),job_id:selected.id,student_id:student.id,status:'Applied',created_at:now});
      return next;
    }
    if (!actions(data,role,module,row,profile).some(([key])=>key===action)) throw Error('This action is unavailable for the current record.');
    if (action==='read') selected.read_at=now;
    else if (module==='Offers') {
      selected.status=action;
      setStatus(resolve(next,'applications',selected.application_id),'Offer '+action);
    } else if (action==='schedule') {
      if (input.scheduled_at<=now) throw Error('Choose a future interview time.');
      next.interviews.push({id:newId(),application_id:selected.id,...input});
      setStatus(selected,'Interview Scheduled');
    } else if (action==='offer') {
      if (input.respond_by<=now) throw Error('Choose a future response deadline.');
      next.offers.push({id:newId(),application_id:selected.id,status:'Pending',...input});
      const recipient=resolve(next,'students',selected.student_id)?.profile_id;
      if (recipient) next.notifications.unshift({id:newId(),recipient_id:recipient,message:'New offer for '+rowValue(next,selected,'job'),created_at:now,read_at:null});
    } else setStatus(selected,action);
    return next;
  };
  const fieldValue = (row,key,type) => {
    const value = row?.[key] ?? recordDefaults[key] ?? '';
    if (type==='datetime-local' && value) {
      const date=new Date(value);
      return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
    }
    return String(value ?? '');
  };
  const parseField = (value,type) => type==='number' ? (value===''?null:Number(value)) :
    type==='datetime-local' ? new Date(value).toISOString() : type==='preferences' ? value==='true' : value || null;
  const csvCell = value => {
    const string=String(value ?? '');
    return '"'+(/^[\s]*[=+\-@\t\r]/.test(string)?"'":'')+string.replaceAll('"','""')+'"';
  };
  const csv = data => [['Department','Students','Placed','Placement rate'], ...report(data).map(row=>[row.name,row.total,row.placed,row.rate+'%'])].map(row=>row.map(csvCell).join(',')).join('\r\n');
  const downloadReport = data => {
    const url=URL.createObjectURL(new Blob([csv(data)],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='avreniq-placement-report.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  globalThis.Avreniq = {stages,roles,modules,groups,recordTables,columns,fields,choices,subtitles,persistedTables,staff,visible,editable,initials,safeDate,rowValue,statusClass,eligibility,actions,report,filtered,dashboard,seed,scoped,load,save,applyLocal,fieldValue,parseField,csv,downloadReport,resolve};
})();

