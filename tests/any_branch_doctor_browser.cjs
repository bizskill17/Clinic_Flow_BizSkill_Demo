const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* A doctor or therapist of another branch can be booked, and recorded on the consultation, session and bill that follow.
   The records stay with the booking branch, other staff stay limited to their branch, and nobody is booked twice at one time. */
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const ready=p=>p.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 async function login(user){
  const page=await (await browser.newContext({viewport:{width:1500,height:1000}})).newPage();
  page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',route=>route.abort());
  await page.goto('http://127.0.0.1:8099');
  await page.locator('#login-user').fill(user);await page.locator('#login-pass').fill('ClinicTest-Only-123');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.locator('#auth-overlay').waitFor({state:'detached'});await ready(page);
  return page;
 }
 const api=(page,c,id,data,branch='main')=>page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':a.branch},body:JSON.stringify({action:'collection',collection:a.c,id:a.id,data:a.data})});return {s:r.status,b:await r.json()}},{c,id,data,branch});
 const ok=async(...a)=>{const r=await api(...a);assert.equal(r.s,200,JSON.stringify(r.b));return r.b.record};
 const no=async(re,...a)=>{const r=await api(...a);assert.equal(r.s,403,JSON.stringify(r.b));assert.match(r.b.error,re)};
 const list=(page,c,branch='main')=>page.evaluate(async a=>{const r=await fetch('/api/index.php?collection='+a.c,{headers:{'X-Clinic-Branch':a.branch}});return (await r.json()).records},{c,branch});
 const admin=await login('admin');
 const today=await admin.evaluate(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date()));
 const day=n=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 if(!(await list(admin,'branches')).some(b=>b.id==='north'))await ok(admin,'branches','north',{name:'North Branch',code:'NTH',status:'Active',prefixes:{}});
 const north=(await list(admin,'branches')).find(b=>b.id==='north').name;
 const user=(id,name,role,branch,more)=>ok(admin,'spa_users',id,{name,userId:id,role,status:'Active',branchIds:[branch],password:'ClinicTest-Only-123',...more});
 await user('xb-doc','Dr Nora North','Consultant/Doctor','north',{conFee:900});
 await user('xb-ther','Tina North','Therapist','north');
 await user('xb-also','Mona North','Front Desk','north',{alsoDoctor:true});
 await user('xb-desk','Nila North','Front Desk','north');
 await user('xb-fd','Desk Main','Front Desk','main');
 await ok(admin,'spa_clients','xb-c',{name:'Visit Client',phone:'9000000401'});
 await ok(admin,'ae_procedures','xb-p',{name:'North Peel',price:2000,gst:18,sac:'999722',billing:'Per session',status:'Active'});

 const page=await login('xb-fd'); // ordinary staff of the main branch
 const shot=async n=>{if(process.env.CF_SHOT){await page.waitForTimeout(300);await page.screenshot({path:process.env.CF_SHOT+'/'+n+'.png'})}};
 const go=async r=>{await page.goto('http://127.0.0.1:8099/aesthetics/'+r);await ready(page)};
 const pick=async(id,t)=>{await page.locator(id).fill(t);await page.locator('li[data-i]',{hasText:t}).first().dispatchEvent('mousedown')};
 const offers=async(id,t)=>{await page.locator(id).fill(t);await page.waitForTimeout(150);const n=await page.locator('li[data-i]',{hasText:t}).count();await page.locator(id).fill('');return n>0};

 // 1. book the other branch's doctor and make the bill
 await go('appointments');await page.locator('#ap-new').click();
 await pick('#apf-client','Visit Client');await pick('#apf-staff','Dr Nora North');
 await page.locator('#apf-date').fill(today);await page.locator('#apf-from').fill('20:00');await page.locator('#apf-to').fill('20:15');
 await shot('1-other-branch-doctor');
 await page.locator('#apf [type=submit]').click();await page.locator('.ap-tbl tbody tr',{hasText:'Visit Client'}).first().locator('[data-apbill]').click();await page.locator('#af-lines .al-rate').waitFor();
 assert.equal(+(await page.locator('#af-lines .al-rate').inputValue()),900,'the doctor’s own fee');
 assert.equal(await offers('#al-perf-0','Dr Nora North'),true,'Performed by lists the doctor');
 assert.equal(await offers('#al-perf-0','Tina North'),true,'and therapists');
 assert.equal(await offers('#al-perf-0','Nila North'),false,'but no other staff of that branch');
 await pick('#al-perf-0','Dr Nora North');
 await shot('2-bill');
 await page.locator('#ai-form [type=submit]').click();await page.locator('#toast',{hasText:'saved'}).waitFor();
 const appt=(await list(page,'ae_appointments')).find(a=>a.clientId==='xb-c'), inv=(await list(page,'ae_invoices')).find(v=>v.clientId==='xb-c');
 assert.deepEqual([appt.staffIds,appt.branchId],[['xb-doc'],'main']);
 assert.deepEqual([inv.branchId,inv.lines[0].performedBy],['main','xb-doc']);
 assert.equal((await list(admin,'ae_appointments','north')).some(a=>a.id===appt.id),false,'the booking stays with its branch');

 // 2. consultation for that appointment
 await go('consultations');await page.locator('#cn-new').click();
 await pick('#cf-client2','Visit Client');await page.locator('#cf-appt').selectOption(appt.id,{force:true});
 await page.locator('#cf-status').selectOption('Complete');await page.locator('#con-form [type=submit]').click();
 await page.locator('#toast',{hasText:'marked Completed'}).waitFor();
 const con=(await list(page,'ae_consultations')).find(c=>c.clientId==='xb-c');
 assert.deepEqual([con.staffIds,con.doctor,con.branchId],[['xb-doc'],'Dr Nora North','main']);

 // 3. session performed by the other branch's therapist, chosen on the form
 await ok(page,'ae_quotations','xb-q',{date:today,clientId:'xb-c',clientName:'Visit Client',conId:con.id,lines:[{id:'ql1',procId:'xb-p',name:'North Peel',sessions:2,rate:2000,gst:18,discPct:0}],total:4720});
 await ok(page,'ae_consents','xb-cs',{date:today,clientId:'xb-c',quoteId:'xb-q',method:'signed',signedBy:'Visit Client'});
 await go('completed-sessions');
 if(!await page.locator('#se-new').count())await go('sessions');
 await page.locator('#se-new').click();await pick('#sf-client','Visit Client');
 assert.equal(await offers('#sf-staff','Nila North'),false);
 await pick('#sf-staff','Tina North');
 assert.match(await page.locator('#sf-chips').innerText(),/Dr Nora North[\s\S]*Tina North/);
 await shot('3-session');

 // 4. what the server accepts and refuses
 const refuse=/Choose staff assigned to this branch/;
 await ok(page,'ae_sessions','xb-s',{date:today,clientId:'xb-c',clientName:'Visit Client',quoteId:'xb-q',quoteLineId:'ql1',procId:'xb-p',procName:'North Peel',staffIds:['xb-ther','xb-also']});
 await ok(page,'ae_invoices','xb-i2',{date:today,clientId:'xb-c',clientName:'Visit Client',lines:[{lid:'m',src:'manual',name:'North Peel',qty:1,rate:10,total:10,performedBy:'xb-ther',referredBy:'xb-doc'}],total:10});
 const visit=(staffIds,date,from,to,more)=>({date,from,to,type:'Consultation',clientId:'xb-c',clientName:'Visit Client',staffIds,status:'Booked',...more});
 await no(refuse,page,'ae_appointments','xb-no1',visit(['xb-desk'],day(1),'10:00','10:15'));
 await no(refuse,page,'ae_sessions','xb-no2',{date:today,clientId:'xb-c',staffIds:['xb-desk']});
 await no(refuse,page,'ae_invoices','xb-no3',{date:today,clientId:'xb-c',lines:[{lid:'m',src:'manual',name:'x',qty:1,rate:1,total:1,performedBy:'xb-desk'}],total:1});
 await no(refuse,page,'ae_consents','xb-no4',{date:today,clientId:'xb-c',witnessId:'xb-doc'});

 // 5. the same doctor can't be in two branches at one time
 await ok(admin,'ae_appointments','xb-n1',visit(['xb-doc'],day(2),'11:00','11:30'),'north');
 const clash=new RegExp('Dr Nora North is already booked from 11:00 AM to 11:30 AM in '+north);
 await no(clash,page,'ae_appointments','xb-m1',visit(['xb-doc'],day(2),'11:15','11:45'));
 await go('appointments');await page.locator('#ap-new').click();
 await pick('#apf-client','Visit Client');await pick('#apf-staff','Dr Nora North');
 await page.locator('#apf-date').fill(day(2));await page.locator('#apf-from').fill('11:00');await page.locator('#apf-to').fill('11:15');
 await page.locator('#apf [type=submit]').click();
 await page.locator('#apf-err',{hasText:clash}).waitFor();await shot('4-already-booked');
 await ok(page,'ae_appointments','xb-m2',visit(['xb-doc'],day(2),'11:30','11:45')); // right after is fine
 await ok(page,'ae_appointments','xb-m3',visit(['xb-ther'],day(2),'11:00','11:30')); // so is another person
 await no(clash,admin,'ae_appointments','xb-m2',visit(['xb-doc'],day(2),'11:00','11:15')); // moving onto it is not
 await ok(admin,'ae_appointments','xb-m2',visit(['xb-doc'],day(2),'11:30','11:45',{status:'Arrived'}));
 await ok(admin,'ae_appointments','xb-n1',visit(['xb-doc'],day(2),'11:00','11:30',{status:'No-show'}),'north');
 await ok(admin,'ae_appointments','xb-m2',visit(['xb-doc'],day(2),'11:00','11:15')); // a no-show frees the time

 assert.deepEqual(errors,[]);
 await browser.close();console.log('any-branch doctor ok');
})().catch(e=>{console.error(e);process.exit(1)});
