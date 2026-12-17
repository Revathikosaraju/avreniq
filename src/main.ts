import { Component, ChangeDetectorRef, inject, ElementRef, OnDestroy, OnInit, ViewChild, computed, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { bootstrapApplication } from '@angular/platform-browser';
import type { SupabaseClient, Subscription } from '@supabase/supabase-js';
import '../offline/core.js';
import { validPassword } from '../offline/auth-utils.js';

type Role = 'admin' | 'officer' | 'recruiter' | 'student';
// Row fields are supplied by the SQL projection or the shared demo schema.
type Row = { id: string; [field: string]: any };
type Data = Record<string, Row[]>;
type TableColumn = [string, string];
type Field = [string, string, string?, number?, number?];
type Menu = [string, string, string];
type Action = [string, string];
const runtime = globalThis as typeof globalThis & {
  Avreniq: any;
  AVRENIQ_CONFIG?: { supabaseUrl?: string; supabasePublishableKey?: string };
};
const core = runtime.Avreniq;
const demoKey = 'avreniq-angular-workspace-v1';
const settings = runtime.AVRENIQ_CONFIG ?? {};
const tableNames: string[] = core.persistedTables;
const emptyData = (): Data => Object.fromEntries(tableNames.map(table => [table, []]));

@Component({
  selector:'avreniq-app',
  imports:[NgTemplateOutlet],
  templateUrl:'./workspace.html'
})
class Workspace implements OnInit, OnDestroy {
  private readonly cdr=inject(ChangeDetectorRef);
  @ViewChild('editor') editor?: ElementRef<HTMLDialogElement>;
  readonly core = core;
  readonly modules: Menu[] = core.modules;
  readonly groups: string[] = core.groups;
  readonly stages: string[] = core.stages;
  readonly roles = Object.entries(core.roles) as [Role,string][];
  readonly connected = Boolean(settings.supabaseUrl && settings.supabasePublishableKey);
  readonly demoMode = signal(!this.connected);
  readonly usingBackend = computed(()=>this.connected && !this.demoMode());
  readonly authMode = signal<'login'|'signup'|'forgot'|'recovery'|'request'>('login');
  readonly authNotice = signal('');
  readonly registration = signal<Row|null>(null);
  readonly registrationRole=signal('student');
  readonly registrationQueue = signal<Row[]>([]);
  readonly registrationQueueOffset = signal(0);
  readonly registrationQueueTotal = signal(0);
  readonly userId = signal<string|undefined>(undefined);
  readonly misconfigured = Boolean(settings.supabaseUrl) !== Boolean(settings.supabasePublishableKey);
  readonly data = signal<Data>(this.connected || this.misconfigured ? emptyData() : core.load(demoKey));
  readonly profile = signal<Row | null>(this.connected || this.misconfigured ? null : this.findDemoProfile('officer'));
  readonly role = computed<Role>(() => this.profile()?.['role'] ?? 'officer');
  readonly view = computed<Data>(() => this.demoMode() && this.profile() ? core.scoped(this.data(),this.role(),this.profile()) : this.data());
  readonly summary = computed(() => core.dashboard(this.view()));
  readonly report = computed<{name:string; total:number; placed:number; rate:number}[]>(() => core.report(this.view()));
  readonly organization = computed(() => this.view()['organizations'][0]?.['name'] ?? 'Placement workspace');
  readonly page = signal('Dashboard');
  readonly selected = signal('');
  readonly query = signal('');
  readonly stage = signal('');
  readonly offset = signal(0);
  readonly pageSize = 25;
  readonly menuOpen = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  readonly busy = signal(this.connected);
  readonly dialogMode = signal('');
  readonly dialogOpen = signal(false);
  readonly dialogFields = signal<Field[]>([]);
  readonly dialogRow = signal<Row | null>(null);
  readonly dialogGeneration = signal(0);
  readonly columns = computed<TableColumn[]>(() => core.columns[this.page()] ?? []);
  readonly records = computed<Row[]>(() => core.filtered(this.view(),this.page(),this.query(),this.stage()));
  readonly start = computed(() => Math.min(this.offset(),Math.max(0,Math.floor((this.records().length-1)/this.pageSize)*this.pageSize)));
  readonly pageRows = computed(() => this.records().slice(this.start(),this.start()+this.pageSize));
  readonly selectedRow = computed<Row | null>(() => this.pageRows().find(row=>row.id===this.selected()) ?? (this.page()==='Applications' ? this.pageRows()[0] ?? null : null));
  readonly actions = computed<Action[]>(() => this.profile() ? core.actions(this.view(),this.role(),this.page(),this.selectedRow(),this.profile()) : []);
  readonly unread = computed(() => this.view()['notifications'].some(row => !row['read_at']));
  readonly loginError = signal(this.misconfigured ? 'Set both the Supabase URL and publishable key in config.js.' : '');
  readonly metrics = computed(() => {
    const s=this.summary(), d=this.view();
    return this.role()==='student' ? [
      ['Open jobs',s.active,'▣','purple','Visible job postings'],['My applications',d['applications'].length,'▤','blue','All hiring stages'],
      ['Upcoming interviews',s.pending.length,'▧','amber','Scheduled interviews'],['Offers accepted',s.placed,'◇','green','Confirmed placement']
    ] : [
      ...(core.staff(this.role()) ? [['Students',d['students'].length,'♙','purple','Registered candidates']] : [['Candidates',d['students'].length,'♙','purple','Applicants to your jobs']]),
      ['Open jobs',s.active,'▣','blue','Accepting applications'],['Applications',d['applications'].length,'▤','amber','Across all stages'],['Students placed',s.placed,'◇','green','Accepted offers']
    ];
  });
  private client?: SupabaseClient;
  private subscription?: Subscription;
  private refreshToken = 0;
  private findDemoProfile(role:Role): Row {
    return this.data()['profiles'].find(row=>row['role']===role)!;
  }
  async ngOnInit() {
    if (!this.connected) return;
    try {
      const { createClient } = await import('@supabase/supabase-js');
      this.client = createClient(settings.supabaseUrl!,settings.supabasePublishableKey!);
      this.subscription = this.client.auth.onAuthStateChange((event,session)=>{
        if (event==='PASSWORD_RECOVERY') {
          this.demoMode.set(false); this.profile.set(null); this.data.set(emptyData());
          this.userId.set(session?.user.id); this.authMode.set('recovery'); this.busy.set(false);
          return;
        }
        if (this.demoMode() || (this.authMode()==='recovery' && session)) return;
        setTimeout(()=>{ if (!this.demoMode() && this.authMode()!=='recovery') void this.refresh(session?.user.id); });
      }).data.subscription;
    } catch (error) {
      this.loginError.set(this.errorText(error));
      this.busy.set(false);
    }
  }
  ngOnDestroy() { this.subscription?.unsubscribe(); }
  private async refresh(userId?:string) {
    if (this.demoMode()) return;
    const token=++this.refreshToken;
    this.userId.set(userId);
    this.busy.set(true);
    if (userId !== this.profile()?.id) {
      this.profile.set(null);
      this.registrationQueue.set([]);
      this.data.set(emptyData());
    }
    if (!userId || !this.client) {
      this.registration.set(null); this.authMode.set('login');
      this.profile.set(null);
      this.data.set(emptyData());
      this.busy.set(false);
      return;
    }
    try {
      const client=this.client;
      const profileResponse=await client.from('profiles').select('*').eq('id',userId).maybeSingle();
      if (profileResponse.error) throw profileResponse.error;
      if (!profileResponse.data) {
        const request=await client.from('registration_requests').select('*').eq('user_id',userId).order('created_at',{ascending:false}).limit(1).maybeSingle();
        if (token!==this.refreshToken) return;
        if (request.error) throw request.error;
        this.registration.set(request.data); this.authMode.set('request'); this.loginError.set(''); this.authNotice.set('');
        return;
      }
      const tables = await Promise.all(tableNames.map(async table=>{
        const result: Row[]=[];
        for (let offset=0;;offset+=500) {
          const response=await client.from(table).select('*').order('id').range(offset,offset+499);
          if (response.error) throw response.error;
          result.push(...response.data);
          if (response.data.length<500) return [table,result];
        }
      }));
      if (token!==this.refreshToken) return;
      this.data.set(Object.fromEntries(tables));
      this.profile.set(profileResponse.data);
      this.registration.set(null); this.authMode.set('login');
      this.loginError.set('');
    } catch (error) {
      if (token!==this.refreshToken) return;
      if (this.profile()) this.error.set(this.errorText(error));
      else this.loginError.set(this.errorText(error));
    } finally {
      if (token===this.refreshToken) this.busy.set(false);
    }
  }
  async login(event:SubmitEvent) {
    event.preventDefault();
    if (!this.client) return;
    this.loginError.set('');
    this.authNotice.set('');
    this.busy.set(true);
    const form=new FormData(event.currentTarget as HTMLFormElement);
    try {
      const response=await this.client.auth.signInWithPassword({email:String(form.get('email')),password:String(form.get('password'))});
      if (response.error) throw response.error;
    } catch (error) {
      this.loginError.set(this.errorText(error));
      this.busy.set(false);
    }
  }
  setAuthMode(mode:'login'|'signup'|'forgot') {
    this.authMode.set(mode); this.loginError.set(''); this.authNotice.set('');
  }
  private redirectUrl() { return window.location.origin + window.location.pathname; }
  async submitAuth(event:SubmitEvent) {
    event.preventDefault();
    if (!this.client || this.busy()) return;
    const form=new FormData(event.currentTarget as HTMLFormElement);
    const mode=this.authMode(), email=String(form.get('email')??'').trim(), password=String(form.get('password')??'');
    if (mode==='login') return this.login(event);
    this.loginError.set(''); this.authNotice.set(''); this.busy.set(true);
    try {
      if (mode==='signup' || mode==='recovery') {
        if (!validPassword(password)) throw Error('Use at least 8 characters with uppercase, lowercase, a number and a symbol.');
        if (password!==String(form.get('confirm_password'))) throw Error('Passwords do not match.');
      }
      if (mode==='signup') {
        const result=await this.client.auth.signUp({email,password,options:{emailRedirectTo:this.redirectUrl()}});
        if (result.error) throw result.error;
        if (result.data.session) await this.refresh(result.data.user?.id);
        else { this.setAuthMode('login'); this.authNotice.set('Check your inbox to confirm your email, then sign in.'); }
      } else if (mode==='forgot') {
        const result=await this.client.auth.resetPasswordForEmail(email,{redirectTo:this.redirectUrl()});
        // Generic response avoids exposing whether an email has an account.
        if (result.error && result.error.status!==400 && result.error.status!==422) throw result.error;
        this.setAuthMode('login'); this.authNotice.set('If the address is registered, a recovery link will arrive by email.');
      } else if (mode==='recovery') {
        const result=await this.client.auth.updateUser({password});
        if (result.error) throw result.error;
        this.authMode.set('login');
        await this.refresh(result.data.user?.id);
        this.authNotice.set('Password updated.');
      }
    } catch(error) { this.loginError.set(this.errorText(error)); }
    finally { this.busy.set(false); }
  }
  async requestAccess(event:SubmitEvent) {
    event.preventDefault();
    if (!this.client || this.busy()) return;
    const f=new FormData(event.currentTarget as HTMLFormElement);
    this.busy.set(true); this.loginError.set('');
    try {
      const role=String(f.get('role'));
      const designation=String(f.get('designation')??'').trim();
      const args={requested_role:role,applicant_name:String(f.get('name')),organization_name:String(f.get('organization')),affiliation:String(f.get('affiliation'))};
      await this.rpc('request_registration',role==='recruiter' ? {...args,recruiter_designation:designation||null} : args);
      await this.refresh(this.userId());
    } catch (error) { this.loginError.set(this.errorText(error)); }
    finally { this.busy.set(false); }
  }
  async updateRequest(event:SubmitEvent) {
    event.preventDefault();
    const request=this.registration();
    if (!this.client || !request || this.busy()) return;
    const form=new FormData(event.currentTarget as HTMLFormElement);
    this.busy.set(true); this.loginError.set('');
    try {
      await this.rpc('update_pending_registration',{request:request.id,applicant_name:String(form.get('name')),affiliation_text:String(form.get('affiliation')),designation:String(form.get('designation')??'').trim()||null});
      await this.refresh(this.userId());
    } catch(error) { this.loginError.set(this.errorText(error)); }
    finally { this.busy.set(false); }
  }
  checkRegistration() { void this.refresh(this.userId()); }
  async loadRegistrations(offset=0) {
    if (!this.client || !this.usingBackend() || this.role()!=='admin') return;
    this.busy.set(true); this.error.set('');
    try {
      const response=await this.rpc('registration_admin_queue',{search_text:'',state_filter:'pending',page_offset:offset,submitted_from:null,submitted_to:null,oldest_first:true});
      this.registrationQueue.set(response?.rows??[]); this.registrationQueueOffset.set(offset); this.registrationQueueTotal.set(response?.total??0);
    } catch(error) { this.error.set(this.errorText(error)); }
    finally { this.busy.set(false); }
  }
  async reviewRequest(event:SubmitEvent, request:Row) {
    event.preventDefault();
    if (!this.client || !this.usingBackend() || this.role()!=='admin' || this.busy()) return;
    const form=new FormData(event.currentTarget as HTMLFormElement);
    const decision=(event.submitter as HTMLButtonElement)?.value;
    const reference=String(form.get('reference')??'').trim();
    if (!reference || !['approve','reject','correction'].includes(decision)) { this.error.set('Provide a verification reference or a reason for the chosen decision.'); return; }
    if (decision==='approve' && !request['email_verified']) { this.error.set('The applicant email must be verified.'); return; }
    this.busy.set(true);
    try {
      await this.rpc('decide_registration',{request:request.id,decision,reference_text:reference,expected_version:request['details_updated_at']});
      await this.refresh(this.profile()?.id); await this.loadRegistrations();
      this.message.set(decision==='approve'?'Access approved.':decision==='correction'?'Correction requested.':'Request declined.');
    } catch(error) { this.error.set(this.errorText(error)); }
    finally { this.busy.set(false); }
  }
  enterDemo(role:Role) {
    if (this.misconfigured || this.busy()) return;
    ++this.refreshToken;
    this.demoMode.set(true); this.userId.set(undefined); this.registrationQueue.set([]);
    this.data.set(core.load(demoKey+'-isolated')); this.profile.set(this.findDemoProfile(role)); this.navigate('Dashboard');
  }
  async exitDemo() {
    this.profile.set(null); this.data.set(emptyData()); this.demoMode.set(false);
    this.authMode.set('login'); this.loginError.set(''); this.navigate('Dashboard');
    if (this.client) { const result=await this.client.auth.getSession(); await this.refresh(result.data.session?.user.id); }
  }
  resetDemo() {
    if (!this.demoMode()) return;
    const role=this.role();
    localStorage.removeItem(this.connected?demoKey+'-isolated':demoKey);
    this.data.set(core.load(this.connected?demoKey+'-isolated':demoKey)); this.profile.set(this.findDemoProfile(role)); this.navigate('Dashboard');
  }
  async logout() {
    if (!this.client) return;
    const response=await this.client.auth.signOut();
    if (response.error) this.loginError.set(response.error.message);
    else { this.authMode.set('login'); this.registrationQueue.set([]); this.navigate('Dashboard'); await this.refresh(); }
  }
  navigate(page:string, id='') {
    this.page.set(page);
    this.selected.set(id);
    this.query.set('');
    this.stage.set('');
    const index=this.records().findIndex(row=>row.id===id);
    this.offset.set(Math.max(0,Math.floor(index/this.pageSize)*this.pageSize));
    this.message.set('');
    this.error.set('');
    this.menuOpen.set(false);
    if (page==='Registration requests') void this.loadRegistrations();
    window.scrollTo({top:0});
    setTimeout(()=>document.getElementById('main')?.focus({preventScroll:true}));
  }
  switchRole(event:Event) {
    this.profile.set(this.findDemoProfile((event.target as HTMLSelectElement).value as Role));
    this.navigate('Dashboard');
  }
  select(row:Row) {
    this.selected.set(row.id);
    if (matchMedia('(max-width: 880px)').matches) setTimeout(()=>document.getElementById('record-detail')?.scrollIntoView({block:'start'}));
  }
  movePage(direction:number) {
    this.offset.set(Math.max(0,this.start()+direction*this.pageSize));
    this.selected.set('');
  }
  setFilter(filter:'query'|'stage',event:Event) {
    this[filter].set((event.target as HTMLInputElement).value);
    this.offset.set(0);
  }
  value(row:Row,key:string) { return core.rowValue(this.view(),row,key); }
  metricWidth(count:number) { return this.view()['applications'].length ? 100*count/this.view()['applications'].length : 0; }
  options(type:string): Row[] {
    if (type==='companies' && this.role()==='recruiter') {
      const recruiter=this.view()['recruiters'].find(row=>row['profile_id']===this.profile()?.id);
      return this.view()['companies'].filter(row=>row.id===recruiter?.['company_id']);
    }
    return core.choices[type] ?? this.view()[type] ?? [];
  }
  fieldInput(field:Field, row:Row | null):string {
    return core.fieldValue(row,field[0],field[2]);
  }
  accountRow():Row {
    const profile=this.profile()!;
    const student=this.view()['students'].find(row=>row['profile_id']===profile.id);
    return {...student,...profile};
  }
  edit(mode:string,row:Row | null = null) {
    const module = mode==='schedule' ? 'Interviews' : mode==='offer' ? 'Offers' : this.page();
    const rule = module==='Jobs' && row ? this.view()['eligibility_rules'].find(item=>item['job_id']===row.id) : null;
    this.dialogGeneration.update(value=>value+1);
    this.dialogMode.set(mode);
    this.dialogFields.set(core.fields[module]);
    this.dialogRow.set(row ? {...row,...rule,id:row.id} : null);
    this.error.set('');
    this.dialogOpen.set(true);
    // Render form values before making the native modal interactive.
    this.cdr.detectChanges();
    this.editor?.nativeElement.showModal();
  }
  onEditorClosed() { if (!this.editor?.nativeElement.open) { this.dialogOpen.set(false); this.error.set(''); } }
  dialogTitle() {
    const mode=this.dialogMode();
    return mode==='schedule' ? 'Schedule interview' : mode==='offer' ? 'Issue offer' : mode==='edit' ? 'Edit '+this.singular() : 'Add '+this.singular();
  }
  singular() { return ({Students:'student',Departments:'department',Companies:'company',Jobs:'job'} as Record<string,string>)[this.page()] ?? 'record'; }
  jobEligibility(row:Row) {
    const rule=this.view()['eligibility_rules'].find(item=>item['job_id']===row.id);
    const department=this.view()['departments'].find(item=>item.id===rule?.['department_id']);
    return rule ? [
      ['Minimum CGPA',rule['min_cgpa']],['Maximum active backlogs',rule['max_backlogs']],
      ['Graduation year',rule['graduation_year'] ?? 'Any'],['Department',department?.['name'] ?? 'Any']
    ] : [];
  }
  candidate(row:Row) { return this.view()['students'].find(item=>item.id===row['student_id']); }
  async openResume(row?:Row) {
    const path=row?.['resume_path'];
    if (!this.client || !path || !this.usingBackend()) return;
    const {data,error}=await this.client.storage.from('resumes').createSignedUrl(path,60);
    if (error) { this.error.set(error.message); return; }
    if (data?.signedUrl) {
      const link=document.createElement('a');
      link.href=data.signedUrl;
      link.target='_blank';
      link.rel='noopener noreferrer';
      link.click();
    }
  }
  async uploadResume(event:Event) {
    const input=event.target as HTMLInputElement;
    const file=input.files?.[0];
    if (!file || !this.client || !this.profile() || !this.usingBackend()) return;
    const path=this.profile()!.id+'/resume.pdf';
    this.error.set('');
    this.message.set('');
    if (file.type!=='application/pdf' || file.size>5*1024*1024) {
      this.error.set('Choose a PDF resume up to 5 MB.');
      input.value='';
      return;
    }
    this.busy.set(true);
    try {
      const result=await this.client.storage.from('resumes').upload(path,file,{upsert:true,contentType:'application/pdf'});
      if (result.error) throw result.error;
      await this.rpc('set_resume',{resume_path:path});
      this.message.set('Resume uploaded.');
      await this.refresh(this.profile()!.id);
    } catch (error) { this.error.set(this.errorText(error)); }
    finally { this.busy.set(false); input.value=''; }
  }
  perform(action:string,row:Row) {
    if (['edit','schedule','offer'].includes(action)) this.edit(action,row);
    else void this.mutate(action,row);
  }
  async submit(event:SubmitEvent, account=false) {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const fields:Field[] = account ? core.fields[this.page()] : this.dialogFields();
    const input = Object.fromEntries(fields.map(([key,,type])=>[key,core.parseField(String(form.get(key) ?? ''),type)]));
    const mode=this.dialogMode();
    const saved = await this.mutate(!account && ['schedule','offer'].includes(mode) ? mode : 'save',account ? this.accountRow() : this.dialogRow(),input);
    if (saved && !account) this.editor?.nativeElement.close();
  }
  private async rpc(name:string,args:Record<string,unknown>) {
    const response = await this.client!.rpc(name,args);
    if (response.error) throw response.error;
    return response.data;
  }
  private async mutate(action:string,row:Row | null,input:Record<string,unknown> = {}) {
    const profile=this.profile();
    if (!profile || this.busy()) return false;
    const module=this.page();
    this.message.set('');
    this.error.set('');
    this.busy.set(true);
    try {
      if (this.demoMode()) {
        const next:Data=core.applyLocal(this.data(),this.role(),profile,action,module,row,input);
        core.save(this.connected?demoKey+'-isolated':demoKey,next);
        this.data.set(next);
        this.profile.set(next['profiles'].find(item=>item.id===profile.id)!);
      } else {
        await this.rpc('placement_action',{action_name:action,module_name:module,record_id:row?.id ?? null,input});
        await this.refresh(profile.id);
      }
      this.message.set(action==='apply'?'Application submitted.':action==='save'?'Changes saved.':action==='schedule'?'Interview scheduled.':action==='offer'?'Offer issued.':'Record updated.');
      return true;
    } catch (error) {
      this.error.set(this.errorText(error));
      return false;
    } finally { this.busy.set(false); }
  }
  private errorText(error:unknown) {
    return error && typeof error==='object' && 'message' in error ? String(error.message) : 'The request could not be completed.';
  }
}
bootstrapApplication(Workspace).catch(error=>console.error(error));

