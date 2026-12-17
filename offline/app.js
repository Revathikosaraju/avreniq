(() => {
  'use strict';
  const core = globalThis.Avreniq;
  const key = 'avreniq-offline-workspace-v1';
  const root = document.querySelector('#workspace');
  const dialog = document.querySelector('#editor');
  const state = { data:core.load(key), role:'officer', page:'Dashboard', selected:'', search:'', stage:'', offset:0, menu:false, message:'', error:'', editor:null };
  const pageSize=25;
  const escape = value => String(value ?? '').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  const profile = () => state.data.profiles.find(row=>row.role===state.role);
  const view = () => core.scoped(state.data,state.role,profile());
  const name = (data,row,col) => escape(core.rowValue(data,row,col));
  const avatar = (text,extra='') => '<span class="avatar '+extra+'" aria-hidden="true">'+escape(core.initials(text))+'</span>';
  const command = (action,label,id='',className='button') => '<button type="button" class="'+className+'" data-action="'+escape(action)+'" data-id="'+escape(id)+'">'+escape(label)+'</button>';
  const badge = value => '<span class="badge '+core.statusClass(value)+'">'+escape(value)+'</span>';
  const singular = () => ({Students:'student',Departments:'department',Companies:'company',Jobs:'job'}[state.page] ?? 'record');
  const found = () => core.filtered(view(),state.page,state.search,state.stage);
  const start = rows => Math.min(state.offset,Math.max(0,Math.floor((rows.length-1)/pageSize)*pageSize));
  const chosen = (rows) => {
    if (!rows) {
      const all=found(), first=start(all);
      rows=all.slice(first,first+pageSize);
    }
    return rows.find(row=>row.id===state.selected) || (state.page==='Applications'?rows[0]:null);
  };
  const errorMarkup = text => text ? '<p class="message error" role="alert">'+escape(text)+'</p>' : '';
  const setPage = (page,id='') => {
    Object.assign(state,{page,selected:id,search:'',stage:'',offset:0,menu:false,message:'',error:''});
    if (id) state.offset=Math.max(0,Math.floor(found().findIndex(row=>row.id===id)/pageSize)*pageSize);
    render();
    window.scrollTo({top:0});
    document.querySelector('#main').focus({preventScroll:true});
  };
  const sidebar = data => {
    const campus = data.organizations[0]?.name ?? 'Placement workspace';
    const user=profile();
    return '<aside class="sidebar '+(state.menu?'open':'')+'" id="workspace-navigation"><div class="brand"><span class="brand-mark" aria-hidden="true"></span>Avreniq</div>'+
      '<div class="campus">'+avatar(campus)+'<div><strong>'+escape(campus)+'</strong><small>Placement workspace</small></div></div>'+
      '<nav aria-label="Main navigation">'+core.groups.map(group=>'<div class="nav-group"><p class="nav-heading">'+group+'</p>'+core.modules
        .filter(([page,,section])=>section===group&&core.visible(page,state.role))
        .map(([page,icon])=>'<button type="button" class="nav-item" data-action="navigate" data-id="'+page+'" '+(state.page===page?'aria-current="page"':'')+'><span class="nav-icon '+(page==='Notifications'?'bell-icon':'')+'" aria-hidden="true">'+(page==='Notifications'?'':icon)+'</span>'+page+'</button>').join('')+'</div>').join('')+'</nav>'+
      '<div class="sidebar-bottom"><div class="sidebar-profile">'+avatar(user.name,'round')+'<div class="profile-text"><strong>'+escape(user.name)+'</strong><small>'+core.roles[state.role]+'</small></div></div>'+
      '<label class="role-switch">Demo role<select aria-label="Demo role" id="demo-role">'+Object.entries(core.roles).map(([role,label])=>'<option value="'+role+'" '+(role===state.role?'selected':'')+'>'+label+'</option>').join('')+'</select></label></div></aside>';
  };
  const topbar = data => '<header class="topbar"><div class="crumb"><button type="button" class="icon-button mobile-toggle" data-action="menu" aria-label="Toggle navigation" aria-controls="workspace-navigation" aria-expanded="'+state.menu+'">☰</button><span>Workspace</span><span aria-hidden="true">›</span><strong>'+state.page+'</strong></div>'+
    '<div class="top-actions"><button type="button" class="icon-button" data-action="navigate" data-id="Notifications" aria-label="Open notifications"><span class="bell-icon" aria-hidden="true"></span>'+(data.notifications.some(row=>!row.read_at)?'<span class="notification-dot" aria-hidden="true"></span>':'')+'</button>'+
    '<button type="button" class="icon-button avatar round" aria-label="Open profile" data-action="navigate" data-id="Profile">'+escape(core.initials(profile().name))+'</button></div></header>';
  const heading = () => {
    const action = state.page==='Placement Reports' ? command('export','↓ Download CSV','','button primary') :
      state.page==='Dashboard'&&core.staff(state.role) ? command('navigate','◩ View reports','Placement Reports') :
      core.editable(state.page,state.role) ? command('new','＋ Add '+singular(),'','button primary') : '';
    return '<div class="page-heading"><div><h1>'+state.page+'</h1><p>'+core.subtitles[state.page]+'</p></div>'+action+'</div>';
  };
  const tableHeader = columns=>'<thead><tr>'+columns.map(([label])=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead>';
  const dashboard = data => {
    const s=core.dashboard(data);
    const student=state.role==='student';
    const metrics=student?[
      ['Open jobs',s.active,'▣','purple','Visible job postings'],['My applications',data.applications.length,'▤','blue','All hiring stages'],
      ['Upcoming interviews',s.pending.length,'▧','amber','Scheduled interviews'],['Offers accepted',s.placed,'◇','green','Confirmed placement']
    ]:[
      [core.staff(state.role)?'Students':'Candidates',data.students.length,'♙','purple',core.staff(state.role)?'Registered candidates':'Applicants to your jobs'],
      ['Open jobs',s.active,'▣','blue','Accepting applications'],['Applications',data.applications.length,'▤','amber','Across all stages'],['Students placed',s.placed,'◇','green','Accepted offers']
    ];
    const monthRows=s.trend.map(month=>'<div class="chart-month" title="'+month.month+': '+month.applications+' applications, '+month.advanced+' shortlisted or further"><span class="chart-bar" style="height:'+100*month.applications/s.chartMax+'%"></span><span class="chart-bar light" style="height:'+100*month.advanced/s.chartMax+'%"></span><span class="chart-label">'+month.month+'</span></div>').join('');
    const pipeline=s.pipeline.map(([label,count,color])=>'<div class="pipeline-row"><div class="pipeline-title"><span>'+label+'</span><strong>'+count+'</strong></div><div class="track" aria-hidden="true"><span class="'+color+'" style="width:'+(data.applications.length?100*count/data.applications.length:0)+'%"></span></div></div>').join('');
    const recent=s.recent.map(row=>'<tr><td><div class="cell-main">'+avatar(core.rowValue(data,row,'student'),'round')+command('application',core.rowValue(data,row,'student'),row.id,'cell-button')+'</div></td>'+['job','company','created_at'].map(col=>'<td>'+name(data,row,col)+'</td>').join('')+'<td>'+badge(row.status)+'</td></tr>').join('');
    return '<section class="hero" aria-label="Placement overview"><div><h2>Where potential meets opportunity.</h2><p>'+s.pending.length+' upcoming '+(s.pending.length===1?'interview':'interviews')+' in your workspace.</p>'+command('navigate',student?'Explore jobs →':'Open applications →',student?'Jobs':'Applications')+'</div>'+
      '<div class="hero-mark" aria-hidden="true"><i class="hero-track"></i><i class="hero-track"></i><i class="hero-track"></i><i class="hero-capsule"></i><i class="hero-capsule"></i><i class="hero-capsule"></i></div></section>'+
      '<section class="metric-grid" aria-label="Placement totals">'+metrics.map(([label,count,icon,color,caption])=>'<div class="metric"><span class="metric-icon '+color+'" aria-hidden="true">'+icon+'</span><div><p>'+label+'</p><strong>'+count+'</strong><small>'+caption+'</small></div></div>').join('')+'</section>'+
      '<div class="analytics"><section class="panel" aria-labelledby="trend-title"><div class="panel-header"><div><h2 id="trend-title">Application activity</h2><p>Last 6 months</p></div></div><div class="chart-content"><div class="chart-legend" aria-hidden="true"><span><i class="legend-dot"></i>Applications</span><span><i class="legend-dot light"></i>Shortlisted or further</span></div>'+
      '<div class="chart-body chart-foot" aria-hidden="true"><div class="y-labels">'+[4,3,2,1,0].map(mark=>'<span>'+s.chartMax*mark/4+'</span>').join('')+'</div><div class="chart-grid">'+monthRows+'</div></div>'+
      '<ul class="sr-only">'+s.trend.map(month=>'<li>'+month.month+': '+month.applications+' applications, '+month.advanced+' shortlisted or further.</li>').join('')+'</ul></div></section>'+
      '<section class="panel" aria-labelledby="pipeline-title"><div class="panel-header"><div><h2 id="pipeline-title">Hiring pipeline</h2><p>Current application stages</p></div></div><div class="pipeline">'+pipeline+'</div></section></div>'+
      '<section class="panel" aria-labelledby="recent-title"><div class="panel-header"><div><h2 id="recent-title">Recent applications</h2><p>Latest submissions to visible jobs</p></div>'+command('navigate','View all →','Applications')+'</div>'+
      (recent?'<div class="table-wrap"><table>'+tableHeader(core.columns.Applications)+'<tbody>'+recent+'</tbody></table></div>':'<p class="empty">No applications yet.</p>')+'</section>';
  };
  const detailsList = entries => '<dl>'+entries.map(([label,value])=>'<div><dt>'+escape(label)+'</dt><dd>'+escape(value ?? '—')+'</dd></div>').join('')+'</dl>';
  const detail = (data,row,columns) => {
    const base = core.rowValue(data,row,columns[0][1]);
    const candidate=state.page==='Applications'?core.resolve(data,'students',row.student_id):null;
    const rule=state.page==='Jobs'?data.eligibility_rules.find(item=>item.job_id===row.id):null;
    const extra = candidate ? '<div class="detail-section"><h3>Candidate profile</h3>'+detailsList([['Department',core.rowValue(data,candidate,'department')],['CGPA',candidate.cgpa],['Graduation year',candidate.graduation_year],['Skills',candidate.skills]])+'</div>' :
      state.page==='Jobs' ? '<div class="detail-section"><h3>Job description</h3><p>'+escape(row.description)+'</p></div><div class="detail-section"><h3>Eligibility</h3>'+detailsList(rule?[['Minimum CGPA',rule.min_cgpa],['Maximum active backlogs',rule.max_backlogs],['Graduation year',rule.graduation_year??'Any'],['Department',core.resolve(data,'departments',rule.department_id)?.name??'Any']]:[])+'</div>' :
      state.page==='Students' ? '<div class="detail-section"><h3>Academic and contact details</h3>'+detailsList([['Email',row.email],['Active backlogs',row.backlogs],['Skills',row.skills]])+'</div>' :
      state.page==='Offers' && row.notes ? '<div class="detail-section"><h3>Offer notes</h3><p>'+escape(row.notes)+'</p></div>' : '';
    const actions=core.actions(data,state.role,state.page,row,profile());
    return '<section class="panel detail" id="record-detail" aria-label="Record details"><div class="detail-title">'+avatar(base,'large')+'<div><h2>'+escape(base)+'</h2><p>'+escape(state.page==='Applications'?core.rowValue(data,row,'job'):state.page)+'</p></div></div>'+
      detailsList(columns.slice(1).map(([label,col])=>[label,core.rowValue(data,row,col)]))+extra+
      (actions.length?'<div class="actions">'+actions.map(([action,label],i)=>command('record',label,action,'button'+(['Rejected','Declined'].includes(action)?' danger':i===0?' primary':''))).join('')+'</div>':'')+'</section>';
  };
  const records = data => {
    const columns=core.columns[state.page], all=found(), first=start(all);
    const rows=all.slice(first,first+pageSize), selected=chosen(rows);
    const filter=state.page==='Applications'?'<select id="stage" aria-label="Filter by stage"><option value="">All stages</option>'+core.stages.map(stage=>'<option '+(stage===state.stage?'selected':'')+'>'+stage+'</option>').join('')+'</select>':'';
    const display=rows.length?'<div class="table-wrap"><table>'+tableHeader(columns)+'<tbody>'+rows.map(row=>'<tr class="'+(row.id===selected?.id?'active':'')+'">'+columns.map(([,column],i)=>{
      const value=core.rowValue(data,row,column);
      return '<td>'+(i===0?'<button type="button" class="cell-button" data-action="choose" data-id="'+escape(row.id)+'" aria-pressed="'+(row.id===selected?.id)+'">'+escape(value)+'</button>':['state','status','read_status'].includes(column)?badge(value):escape(value))+'</td>';
    }).join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="empty">'+(state.search||state.stage?'No records match this search.':'No records to display.')+'</p>';
    const paging=all.length>pageSize?'<div class="pagination"><small>'+(first+1)+'–'+(first+rows.length)+' of '+all.length+'</small><button type="button" class="button" data-action="paginate" data-id="-1" '+(first===0?'disabled':'')+'>Previous</button><button type="button" class="button" data-action="paginate" data-id="1" '+(first+pageSize>=all.length?'disabled':'')+'>Next</button></div>':'';
    return '<div class="'+(selected||state.page==='Applications'?'split':'')+'"><section class="panel" aria-label="'+state.page+' records"><div class="toolbar"><input type="search" id="record-search" aria-label="Search '+state.page.toLowerCase()+'" placeholder="Search '+state.page.toLowerCase()+'…" value="'+escape(state.search)+'">'+filter+'<small>'+all.length+' '+(all.length===1?'record':'records')+'</small></div>'+display+paging+'</section>'+
      (selected?detail(data,selected,columns):state.page==='Applications'?'<section class="panel empty">Candidate details appear here when an application is available.</section>':'')+'</div>';
  };
  const report = data => '<section class="panel" aria-labelledby="outcomes-title"><div class="panel-header"><div><h2 id="outcomes-title">Department outcomes</h2><p>Students are counted as placed after accepting an offer.</p></div></div><div class="table-wrap"><table>'+tableHeader([['Department'],['Students'],['Placed'],['Placement rate']])+'<tbody>'+
    (core.report(data).map(row=>'<tr><th scope="row">'+escape(row.name)+'</th><td>'+row.total+'</td><td>'+row.placed+'</td><td>'+row.rate+'%</td></tr>').join('')||'<tr><td colspan="4">No departments to report.</td></tr>')+'</tbody></table></div></section>';
  const fieldOptions = (data,type) => type==='companies'&&state.role==='recruiter' ? data.companies.filter(item=>data.recruiters.some(recruiter=>recruiter.profile_id===profile().id&&recruiter.company_id===item.id)) : core.choices[type]||data[type];
  const fieldGrid = (data,module,row) => '<div class="form-grid">'+core.fields[module].map(([key,label,type='text',min,max])=>{
    const value=core.fieldValue(row,key,type);
    const required=label.includes('(optional)')||['skills','website','notes'].includes(key)?'':' required';
    const options=fieldOptions(data,type);
    let control;
    if (type==='textarea') control='<textarea name="'+key+'" maxlength="4000"'+required+'>'+escape(value)+'</textarea>';
    else if (options) control='<select name="'+key+'"'+required+'>'+(['companies','departments'].includes(type)?'<option value="">Select an option</option>':'')+options.map(option=>'<option value="'+escape(option.id)+'" '+(option.id===value?'selected':'')+'>'+escape(option.name)+'</option>').join('')+'</select>';
    else control='<input name="'+key+'" type="'+type+'" value="'+escape(value)+'" maxlength="250"'+required+(min==null?'':' min="'+min+'" max="'+max+'"')+(key.includes('cgpa')?' step=".01"':'')+'>';
    return '<label class="field '+(type==='textarea'?'full':'')+'">'+label+control+'</label>';
  }).join('')+'</div>';
  const account = data => {
    const user=profile(), row={...data.students.find(item=>item.profile_id===user.id),...user};
    return '<section class="panel form-panel"><h2>'+(state.page==='Profile'?'Account details':'Preferences')+'</h2><form id="account">'+fieldGrid(data,state.page,row)+
      (state.page==='Settings'?'<p class="muted">This preference is saved on your sample account.</p>':'')+'<div class="form-actions"><button type="submit" class="button primary">Save changes</button></div></form></section>';
  };
  function render() {
    const data=view();
    const body=state.page==='Dashboard'?dashboard(data):state.page==='Placement Reports'?report(data):['Profile','Settings'].includes(state.page)?account(data):records(data);
    root.innerHTML='<div class="shell">'+sidebar(data)+'<div class="main-column">'+topbar(data)+'<main id="main" tabindex="-1">'+heading()+
      '<div role="status" aria-live="polite">'+(state.message?'<p class="message">'+escape(state.message)+'</p>':'')+'</div>'+errorMarkup(state.error)+body+'</main></div></div>';
  }
  const edit = (mode,row) => {
    const module=mode==='schedule'?'Interviews':mode==='offer'?'Offers':state.page;
    const data=view(), rule=module==='Jobs'&&row?data.eligibility_rules.find(item=>item.job_id===row.id):null;
    state.editor={mode,module,row};
    dialog.innerHTML='<div class="panel form-panel"><h2 id="editor-title">'+(mode==='schedule'?'Schedule interview':mode==='offer'?'Issue offer':(mode==='edit'?'Edit ':'Add ')+singular())+'</h2><div id="editor-error"></div>'+
      '<form id="editor-form">'+fieldGrid(data,module,{...row,...rule})+'<div class="form-actions"><button type="submit" class="button primary">Save</button>'+command('cancel','Cancel')+'</div></form></div>';
    dialog.showModal();
  };
  const mutate = (action,row,input={}) => {
    state.error='';
    state.message='';
    try {
      const next=core.applyLocal(state.data,state.role,profile(),action,state.page,row,input);
      core.save(key,next);
      state.data=next;
      state.message=action==='apply'?'Application submitted.':action==='save'?'Changes saved.':action==='schedule'?'Interview scheduled.':action==='offer'?'Offer issued.':'Record updated.';
      if (dialog.open) dialog.close();
    } catch (error) {
      if (dialog.open) { dialog.querySelector('#editor-error').innerHTML=errorMarkup(error.message); return; }
      state.error=error.message;
    }
    render();
  };
  document.addEventListener('click',event=>{
    const button=event.target.closest('button[data-action]');
    if (!button) return;
    const {action,id}=button.dataset;
    if (action==='navigate') setPage(id);
    else if (action==='menu') {
      state.menu=!state.menu;
      render();
      document.querySelector(state.menu?'.nav-item[aria-current="page"]':'.mobile-toggle')?.focus();
    } else if (action==='application') setPage('Applications',id);
    else if (action==='choose') {
      state.selected=id;
      state.error='';
      render();
      [...root.querySelectorAll('[data-action="choose"]')].find(item=>item.dataset.id===id)?.focus();
      if (matchMedia('(max-width: 880px)').matches) document.querySelector('#record-detail')?.scrollIntoView({block:'start'});
    } else if (action==='paginate') {
      state.offset=Math.max(0,start(found())+Number(id)*pageSize);
      state.selected='';
      render();
      (root.querySelector('[data-action="paginate"][data-id="'+id+'"]:enabled') ?? root.querySelector('#record-search'))?.focus();
    } else if (action==='export') core.downloadReport(view());
    else if (action==='new') edit('new',null);
    else if (action==='cancel') dialog.close();
    else if (action==='record') ['edit','schedule','offer'].includes(id)?edit(id,chosen()):mutate(id,chosen());
  });
  root.addEventListener('input',event=>{
    if (event.target.id!=='record-search') return;
    state.search=event.target.value;
    state.offset=0;
    const caret=event.target.selectionStart;
    render();
    const search=document.querySelector('#record-search');
    search?.focus();
    if (caret!==null) search?.setSelectionRange(caret,caret);
  });
  root.addEventListener('change',event=>{
    if (event.target.id==='demo-role') { state.role=event.target.value; setPage('Dashboard'); }
    if (event.target.id==='stage') { state.stage=event.target.value; state.offset=0; render(); document.querySelector('#stage')?.focus(); }
  });
  document.addEventListener('submit',event=>{
    if (!['editor-form','account'].includes(event.target.id)) return;
    event.preventDefault();
    const isEditor=event.target.id==='editor-form', editor=state.editor;
    const module=isEditor?editor.module:state.page, form=new FormData(event.target);
    const input=Object.fromEntries(core.fields[module].map(([key,,type])=>[key,core.parseField(String(form.get(key)??''),type)]));
    const action=isEditor&&['schedule','offer'].includes(editor.mode)?editor.mode:'save';
    mutate(action,isEditor?editor.row:profile(),input);
  });
  render();
})();

