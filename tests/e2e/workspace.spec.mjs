import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
const require=createRequire(import.meta.url);
const axe=require.resolve('axe-core/axe.min.js');
const offline=new URL('../../offline/index.html',import.meta.url).href;
const navigation=page=>page.getByRole('navigation',{name:'Main navigation'});
const detail=page=>page.getByRole('region',{name:'Record details'});
const fixedFuture=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,16);

for (const edition of [{name:'Angular',url:'/',role:'Sample role'},{name:'offline file',url:offline,role:'Demo role'}]) {
  test(edition.name+' supports application review, scheduling, offers, reports and persistence',async({page})=>{
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(edition.url);
    await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
    await expect(page.getByRole('combobox',{name:edition.role})).toHaveValue('officer');
    await page.getByRole('combobox',{name:edition.role}).selectOption('student');
    await navigation(page).getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Product Analyst',exact:true}).click();
    await detail(page).getByRole('button',{name:'Apply for job'}).click();
    await expect(page.getByRole('status')).toContainText('Application submitted');
    await expect(detail(page).getByRole('button',{name:'Apply for job'})).toHaveCount(0);
    await page.getByRole('combobox',{name:edition.role}).selectOption('officer');
    await navigation(page).getByRole('button',{name:'Applications',exact:true}).click();
    const search=page.getByRole('searchbox',{name:'Search applications'});
    await search.fill('Product Analyst');
    await page.getByRole('combobox',{name:'Filter by stage'}).selectOption('Applied');
    await page.getByRole('button',{name:'Aarav Mehta',exact:true}).click();
    await detail(page).getByRole('button',{name:'Start review'}).click();
    await page.getByRole('combobox',{name:'Filter by stage'}).selectOption('Under Review');
    await page.getByRole('button',{name:'Aarav Mehta',exact:true}).click();
    await detail(page).getByRole('button',{name:'Shortlist',exact:true}).click();
    await page.getByRole('combobox',{name:'Filter by stage'}).selectOption('Shortlisted');
    await page.getByRole('button',{name:'Aarav Mehta',exact:true}).click();
    await detail(page).getByRole('button',{name:'Schedule interview'}).click();
    let dialog=page.getByRole('dialog');
    await dialog.getByLabel('Interview date and time').fill(fixedFuture(3));
    await dialog.getByLabel('Venue or meeting link').fill('Review room');
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('combobox',{name:'Filter by stage'}).selectOption('Interview Scheduled');
    await page.getByRole('button',{name:'Aarav Mehta',exact:true}).click();
    await detail(page).getByRole('button',{name:'Select candidate'}).click();
    await page.getByRole('combobox',{name:'Filter by stage'}).selectOption('Selected');
    await page.getByRole('button',{name:'Aarav Mehta',exact:true}).click();
    await detail(page).getByRole('button',{name:'Issue offer'}).click();
    dialog=page.getByRole('dialog');
    await dialog.getByLabel('Compensation').fill('8 LPA');
    await dialog.getByLabel('Respond by').fill(fixedFuture(6));
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('combobox',{name:edition.role}).selectOption('student');
    await navigation(page).getByRole('button',{name:'Offers',exact:true}).click();
    await page.getByRole('row').filter({hasText:'Product Analyst'}).getByRole('button',{name:'Aarav Mehta',exact:true}).click();
    await detail(page).getByRole('button',{name:'Accept offer'}).click();
    await expect(detail(page)).toContainText('Accepted');
    await page.reload();
    await navigation(page).getByRole('button',{name:'Applications',exact:true}).click();
    await page.getByRole('searchbox',{name:'Search applications'}).fill('Product Analyst');
    await page.getByRole('combobox',{name:'Filter by stage'}).selectOption('Offer Accepted');
    await expect(page.getByRole('button',{name:'Aarav Mehta',exact:true})).toBeVisible();
    await navigation(page).getByRole('button',{name:'Placement Reports'}).click();
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/Download CSV/}).click()]);
    expect(download.suggestedFilename()).toBe('avreniq-placement-report.csv');
    expect(errors).toEqual([]);
  });

  test(edition.name+' accessibility on dashboard, candidate workspace and modal',async({page})=>{
    await page.goto(edition.url);
    await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
    async function scan() {
      await page.addScriptTag({path:axe});
      const violations=await page.evaluate(async()=> (await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations);
      expect(violations.map(item=>({id:item.id,nodes:item.nodes.map(node=>node.target)}))).toEqual([]);
    }
    await scan();
    await navigation(page).getByRole('button',{name:'Applications',exact:true}).click();
    await expect(detail(page)).toBeVisible();
    await scan();
    await navigation(page).getByRole('button',{name:'Companies',exact:true}).click();
    await page.getByRole('button',{name:/Add company/}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await scan();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test(edition.name+' responsive mobile navigation and candidate layout',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto(edition.url);
    await page.getByRole('button',{name:'Toggle navigation'}).click();
    await navigation(page).getByRole('button',{name:'Applications',exact:true}).click();
    await expect(detail(page)).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    await expect(page.getByRole('button',{name:'Toggle navigation'})).toHaveAttribute('aria-expanded','false');
  });

  test(edition.name+' manages records and limits actions by sample role',async({page})=>{
    await page.goto(edition.url);
    await navigation(page).getByRole('button',{name:'Students',exact:true}).click();
    await expect(page.getByRole('row')).toHaveCount(26);
    await page.getByRole('button',{name:'Next',exact:true}).click();
    await expect(page.getByText('26–50 of 96')).toBeVisible();
    await navigation(page).getByRole('button',{name:'Companies',exact:true}).click();
    await page.getByRole('button',{name:/Add company/}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByLabel('Company name').fill('Cobalt Research');
    await dialog.getByLabel('Industry').fill('Research');
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button',{name:'Cobalt Research',exact:true}).click();
    await detail(page).getByRole('button',{name:'Edit record'}).click();
    await expect(dialog.getByRole('heading',{name:'Edit company'})).toBeVisible();
    await expect(dialog.getByLabel('Industry')).toHaveValue('Research');
    await dialog.getByLabel('Industry').fill('Applied Research');
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await expect(detail(page)).toContainText('Applied Research');
    await page.getByRole('combobox',{name:edition.role}).selectOption('recruiter');
    await expect(navigation(page).getByRole('button',{name:'Students',exact:true})).toHaveCount(0);
    await navigation(page).getByRole('button',{name:'Companies',exact:true}).click();
    await expect(page.getByRole('button',{name:/Add company/})).toHaveCount(0);
  });
}

test('Angular performance budget for first workspace render and JS transfer',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  const timing=await page.evaluate(()=>{
    const scripts=performance.getEntriesByType('resource').filter(entry=>entry.name.endsWith('.js'));
    return {readyMs:performance.now(),jsBytes:scripts.reduce((total,entry)=>total+entry.encodedBodySize,0)};
  });
  test.info().annotations.push({type:'measurement',description:JSON.stringify(timing)});
  console.log('Workspace performance',JSON.stringify(timing));
  expect(timing.readyMs).toBeLessThan(3500);
  expect(timing.jsBytes).toBeLessThan(500_000);
});

test('production content policy allows the workspace stylesheet and application',async({page,baseURL})=>{
  const deployment=await readFile(new URL('../../netlify.toml',import.meta.url),'utf8');
  const policy=deployment.match(/Content-Security-Policy = "([^"]+)"/)?.[1];
  expect(policy).toBeTruthy();
  await page.route(new URL('/',baseURL).href,async route=>{
    const response=await route.fetch();
    await route.fulfill({response,headers:{...response.headers(),'content-security-policy':policy}});
  });
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  await expect(page.locator('.hero')).toHaveCSS('background-color','rgb(87, 85, 165)');
  await expect(page.locator('.shell')).toHaveCSS('display','grid');
});

test('Angular connects to Supabase Auth, hydrates tables and sends workflow RPC',async({page})=>{
  const user='71000000-0000-4000-8000-000000000004';
  const jobs=[{id:'job',title:'Test Analyst',company_id:'company',state:'Open',closes_at:new Date(Date.now()+86400000).toISOString(),description:'Contract test job',location:'Remote'}];
  const data={profiles:[{id:user,name:'Test Student',role:'student',email:'student@example.com'}],organizations:[{id:'org',name:'Test College'}],students:[{id:'candidate',name:'Test Student',profile_id:user}],jobs,companies:[{id:'company',name:'Test Employer'}],applications:[]};
  const calls=[];
  await page.route('**/config.js',route=>route.fulfill({contentType:'text/javascript',body:"window.AVRENIQ_CONFIG = {supabaseUrl:'https://avreniq-test.supabase.co',supabasePublishableKey:'sb_publishable_test'};"}));
  await page.route('https://avreniq-test.supabase.co/**',async route=>{
    const request=route.request(), url=new URL(request.url());
    let body=[];
    if (url.pathname==='/auth/v1/token') {
      calls.push({auth:request.postDataJSON().email});
      body={access_token:'mock-access-token',refresh_token:'mock-refresh-token',expires_in:3600,token_type:'bearer',user:{id:user,email:'student@example.com',aud:'authenticated'}};
    } else if (url.pathname==='/rest/v1/rpc/placement_action') {
      calls.push(request.postDataJSON());
      data.applications.push({id:'application',student_id:'candidate',job_id:'job',status:'Applied',created_at:new Date().toISOString()});
      body='application';
    } else body=data[url.pathname.split('/').pop()] || [];
    await route.fulfill({json:body});
  });
  await page.goto('/');
  await page.getByLabel('Email').fill('student@example.com');
  await page.getByLabel('Password').fill('test-only-password');
  await page.getByRole('button',{name:'Sign in'}).click();
  await expect(page.getByText('Test College',{exact:true})).toBeVisible();
  await navigation(page).getByRole('button',{name:'Jobs',exact:true}).click();
  await page.getByRole('button',{name:'Test Analyst',exact:true}).click();
  await detail(page).getByRole('button',{name:'Apply for job'}).click();
  await expect(page.getByRole('status')).toContainText('Application submitted');
  expect(calls).toEqual([{auth:'student@example.com'},{action_name:'apply',module_name:'Jobs',record_id:'job',input:{}}]);
});


test('connected registration request, validation, recovery and isolated demo',async({page})=>{
  const user='71000000-0000-4000-8000-000000000090';
  const calls=[];
  let registration=null;
  await page.route('**/config.js',route=>route.fulfill({contentType:'text/javascript',body:"window.AVRENIQ_CONFIG = {supabaseUrl:'https://registration-test.supabase.co',supabasePublishableKey:'sb_publishable_test'};"}));
  await page.route('https://registration-test.supabase.co/**',async route=>{
    const request=route.request(), url=new URL(request.url()); let body=[];
    if (url.pathname==='/auth/v1/signup') { calls.push('signup'); body={id:user,email:'new@example.test',aud:'authenticated'}; }
    else if (url.pathname==='/auth/v1/recover') { calls.push('recover'); body={}; }
    else if (url.pathname==='/auth/v1/token') { calls.push('login'); body={access_token:'test-token',refresh_token:'test-refresh',expires_in:3600,token_type:'bearer',user:{id:user,email:'new@example.test',aud:'authenticated'}}; }
    else if (url.pathname==='/rest/v1/rpc/request_registration') { calls.push(request.postDataJSON()); registration={id:'pending-id',status:'pending'}; body='pending-id'; }
    else if (url.pathname==='/rest/v1/registration_requests') body=registration?[registration]:[];
    await route.fulfill({json:body});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Create account'}).click();
  await page.getByLabel('Email').fill('new@example.test');
  await page.getByLabel('Password',{exact:true}).fill('weak');
  await page.getByLabel('Confirm password').fill('weak');
  await page.getByRole('button',{name:'Create account'}).click();
  await expect(page.getByRole('alert')).toContainText('at least 8');
  expect(calls).toEqual([]);
  await page.getByLabel('Password',{exact:true}).fill('GoodPass1!');
  await page.getByLabel('Confirm password').fill('GoodPass1!');
  await page.getByRole('button',{name:'Create account'}).click();
  await expect(page.getByRole('status')).toContainText('confirm your email');
  await page.getByRole('button',{name:'Forgot password?'}).click();
  await page.getByLabel('Email').fill('new@example.test');
  await page.getByRole('button',{name:'Send recovery link'}).click();
  await expect(page.getByRole('status')).toContainText('recovery link');
  await page.getByRole('button',{name:'Student',exact:true}).click();
  await expect(page.getByText('Demo mode · synthetic records only')).toBeVisible();
  await navigation(page).getByRole('button',{name:'Jobs',exact:true}).click();
  await page.getByRole('button',{name:'Product Analyst',exact:true}).click();
  await detail(page).getByRole('button',{name:'Apply for job'}).click();
  expect(calls).toEqual(['signup','recover']);
  await page.getByRole('button',{name:'Exit demo'}).click();
  await page.getByLabel('Email').fill('new@example.test');
  await page.getByLabel('Password').fill('GoodPass1!');
  await page.getByRole('button',{name:'Sign in'}).click();
  await expect(page.getByRole('heading',{name:'Request access'})).toBeVisible();
  await page.getByLabel('Full name').fill('New Candidate');
  await page.getByLabel('College name').fill('Test College');
  await page.getByLabel('Enrollment reference or employer affiliation').fill('EN123');
  await page.getByRole('button',{name:'Submit request'}).click();
  await expect(page.getByRole('status')).toContainText('pending');
  expect(calls).toEqual(['signup','recover','login',{requested_role:'student',applicant_name:'New Candidate',organization_name:'Test College',affiliation:'EN123'}]);
});

test('connected college admin uses the original routed registration queue and decision version',async({page})=>{
  const user='71000000-0000-4000-8000-000000000091';
  const requests=[{id:'request-1',name:'Applicant',email:'student@example.test',requested_role:'student',affiliation:'EN123',verified_target:'Matched roster student',email_verified:true,details_updated_at:'2026-12-17T00:00:00Z'}];
  const calls=[];
  await page.route('**/config.js',route=>route.fulfill({contentType:'text/javascript',body:"window.AVRENIQ_CONFIG = {supabaseUrl:'https://queue-test.supabase.co',supabasePublishableKey:'sb_publishable_test'};"}));
  await page.route('https://queue-test.supabase.co/**',async route=>{
    const request=route.request(), url=new URL(request.url()); let body=[];
    if (url.pathname==='/auth/v1/token') body={access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,token_type:'bearer',user:{id:user,email:'admin@example.test',aud:'authenticated'}};
    else if (url.pathname==='/rest/v1/rpc/registration_admin_queue') { calls.push({queue:request.postDataJSON()}); body={rows:requests,total:requests.length}; }
    else if (url.pathname==='/rest/v1/rpc/decide_registration') { calls.push({decision:request.postDataJSON()}); requests.length=0; body=null; }
    else if (url.pathname==='/rest/v1/profiles') body=[{id:user,role:'admin',name:'Test Admin',organization_id:'org'}];
    else if (url.pathname==='/rest/v1/organizations') body=[{id:'org',name:'Test College'}];
    await route.fulfill({json:body});
  });
  await page.goto('/');
  await page.getByLabel('Email').fill('admin@example.test');
  await page.getByLabel('Password').fill('TestPass1!');
  await page.getByRole('button',{name:'Sign in'}).click();
  await navigation(page).getByRole('button',{name:'Registration requests'}).click();
  await expect(page.getByText('Matched roster student',{exact:false})).toBeVisible();
  await page.getByLabel('Verification reference or reason').fill('Case 123');
  await page.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(page.getByText('No pending requests.')).toBeVisible();
  expect(calls.find(c=>c.decision)?.decision).toEqual({request:'request-1',decision:'approve',reference_text:'Case 123',expected_version:'2026-12-17T00:00:00Z'});
});
