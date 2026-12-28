const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Bill as soon as the appointment is taken: Make Bill in the list, the later consultation counts as
   billed, no second bill, rescheduling keeps the bill, cancelling turns the payment into an advance */
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1500,height:1000}})).newPage();
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.route('https://**/*',route=>route.abort());
 // the app keeps its data private; this test-only probe lets the checks below read it
 const html=require('node:fs').readFileSync(__dirname+'/../index.html','utf8'), at=html.lastIndexOf('\n})();\n</script>\n<script>');
 assert.ok(at>0,'end of the app script');
 const probed=html.slice(0,at)+'\nwindow.__t=function(c){return eval(c)};'+html.slice(at);
 await page.route(u=>u.origin==='http://127.0.0.1:8099'&&!/^\/api\/|\.[a-z0-9]+$/i.test(u.pathname),route=>route.fulfill({contentType:'text/html; charset=utf-8',body:probed}));
 const shot=async n=>{if(process.env.CF_SHOT){await page.waitForTimeout(300);await page.screenshot({path:process.env.CF_SHOT+'/'+n+'.png'})}};
 const ready=()=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});await ready();
 const go=async r=>{await page.goto('http://127.0.0.1:8099/aesthetics/'+r);await ready()};
 const api=(c,id,data)=>page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'collection',collection:a.c,id:a.id,data:a.data})});return {s:r.status,b:await r.json()}},{c,id,data});
 const ok=async(c,id,data)=>{const r=await api(c,id,data);assert.equal(r.s,200,JSON.stringify(r.b));return r.b.record};
 const S=(f,...a)=>page.evaluate(c=>window.__t(c),'('+f+')('+a.map(x=>JSON.stringify(x)).join(',')+')');
 const today=await S(()=>todayStr()), plus=n=>S(n=>addDays(todayStr(),n),n), d2=await plus(2), d5=await plus(5);
 await ok('spa_users','ab-doc',{name:'Dr Asha',userId:'drasha',role:'Consultant/Doctor',status:'Active',branchIds:['main'],password:'Asha-Test-123',conFee:1000});
 for(const [id,name,ph] of [['ab-c1','Riya Sen','9000000301'],['ab-c2','Mina Das','9000000302'],['ab-c3','Tara Roy','9000000303']])await ok('spa_clients',id,{name,phone:ph});
 await ok('ae_procedures','ab-p',{name:'Glow Peel',price:2000,gst:18,sac:'999722',billing:'Per session',status:'Active'});
 const row=t=>page.locator('.ap-tbl tbody tr',{hasText:t}).first();
 const pick=async(id,t)=>{await page.locator(id).fill(t);await page.locator('li[data-i]',{hasText:t}).first().dispatchEvent('mousedown')};

 // the consultation procedure left by earlier tests carries GST; the amounts below are without it
 for(const p of await S(()=>S.aeProcs.filter(p=>/consultation/i.test(p.name))))await ok('ae_procedures',p.id,{...p,gst:0});

 // 1. book, then Make Bill in the list opens the bill filled in; payment is taken there
 await go('appointments');await page.locator('#ap-new').click();
 await pick('#apf-client','Riya Sen');await pick('#apf-staff','Dr Asha');
 await page.locator('#apf-date').fill(d2);await page.locator('#apf-from').fill('17:00');await page.locator('#apf-to').fill('17:15');
 assert.deepEqual(await page.locator('#apf .m-actions button').allInnerTexts(),['Cancel','Book appointment'],'no billing button in the form (PKJ, 28 Dec 2026)');
 await shot('5-new-appointment-form');
 await page.locator('#apf [type=submit]').click();
 await page.locator('#toast',{hasText:'booked for'}).waitFor();
 await row('Riya Sen').locator('[data-apbill]').click();
 await page.locator('#af-lines .al-rate').waitFor();
 assert.equal(+(await page.locator('#af-lines .al-rate').inputValue()),1000);
 assert.equal(await page.locator('#af-client').inputValue(),'Riya Sen');
 assert.match(await page.locator('#af-lines').innerText(),/APT-\d+ · .*Dr Asha/);
 assert.equal(await page.locator('[data-pappt]').count(),0,'the appointment on the bill is not offered again');
 await page.locator('#af-split input[type=number]').first().fill('1000');
 await shot('2-bill-filled-in');
 await page.locator('#ai-form [type=submit]').click();
 await page.locator('#toast',{hasText:'saved with payment'}).waitFor();
 const inv=await S(()=>{const v=S.aeInvoices.find(x=>x.clientId==='ab-c1');return {id:v.id,no:v.no,total:v.total,l:v.lines[0],rec:S.receipts.filter(r=>r.aeInvId===v.id).map(r=>r.amount)}});
 const ap=await S(()=>S.aeAppts.find(x=>x.clientId==='ab-c1'));
 assert.equal(inv.total,1000);assert.equal(inv.l.apptId,ap.id);assert.deepEqual(inv.rec,[1000]);

 // 2. the list shows the bill and no Make Bill; the server refuses a second bill
 await go('appointments');
 assert.match(await row('Riya Sen').innerText(),new RegExp(inv.no+'[\\s\\S]*Paid'));
 assert.equal(await row('Riya Sen').locator('[data-apbill]').count(),0);
 const line={lid:'x',src:'appt',srcId:'',apptId:ap.id,apptType:'Consultation',name:'Consultation fee',qty:1,rate:1000,total:1000};
 let r=await api('ae_invoices','ab-dup',{date:today,clientId:'ab-c1',clientName:'Riya Sen',lines:[line],total:1000});
 assert.equal(r.s,403);assert.match(r.b.error,/already billed on/);

 // 3. a second visit booked now is a free follow-up; a plain booking can be billed later from the list
 await ok('ae_appointments','ab-a2',{date:d5,from:'10:00',to:'10:15',type:'Consultation',clientId:'ab-c1',clientName:'Riya Sen',staffIds:['ab-doc'],status:'Booked',createdAt:new Date().toISOString()});
 await go('appointments');await page.locator('[data-apbill="ab-a2"]').click();
 assert.equal(+(await page.locator('#af-lines .al-pct').inputValue()),100,'follow-up of a billed booking is free');

 // 4. rescheduling keeps the bill, and the client can't be changed on a billed appointment
 await go('appointments');await page.locator('[data-apedit="'+ap.id+'"]').click();
 await page.locator('#apf-date').fill(today);await page.locator('#apf-from').fill('20:00');await page.locator('#apf-to').fill('20:15');await page.locator('#apf [type=submit]').click();
 await page.locator('#toast',{hasText:'updated'}).waitFor();
 assert.match(await row('20').innerText().catch(()=>''),/./);
 assert.equal(await S(()=>{const a=S.aeAppts.find(x=>x.clientId==='ab-c1'&&x.id!=='ab-a2');return apBill(a).inv.no}),inv.no);
 await page.locator('[data-apedit="'+ap.id+'"]').click();await pick('#apf-client','Mina Das');await page.locator('#apf [type=submit]').click();
 assert.match(await page.locator('#apf-err').innerText(),/is billed on/);

 // 5. the consultation recorded for it counts as billed everywhere, and can't be billed again
 await ok('ae_consultations','ab-con',{date:today,clientId:'ab-c1',clientName:'Riya Sen',apptId:ap.id,apptNo:ap.no,staffIds:['ab-doc'],doctor:'Dr Asha',status:'Complete',createdAt:new Date().toISOString()});
 await go('invoices');
 assert.equal(await S(()=>aiBilledMap().con['ab-con']),inv.no);
 assert.equal(await S(()=>aiPending({clientId:'ab-c1'}).cons.length),0);
 assert.equal(await S(()=>wrEntries().find(e=>e.id==='ab-con').value),1000,'work report values it once');
 r=await api('ae_invoices','ab-dup2',{date:today,clientId:'ab-c1',clientName:'Riya Sen',lines:[{lid:'y',src:'con',srcId:'ab-con',name:'Consultation fee',qty:1,rate:1000,total:1000}],total:1000});
 assert.equal(r.s,403);
 await go('appointments');await shot('3-appointments-list');

 // 6. cancelling a billed appointment cancels its bill; the payment becomes an advance
 await ok('ae_appointments','ab-a3',{date:d2,from:'11:00',to:'11:15',type:'Consultation',clientId:'ab-c2',clientName:'Mina Das',staffIds:['ab-doc'],status:'Booked',createdAt:new Date().toISOString()});
 await go('appointments');await page.locator('[data-apbill="ab-a3"]').click();
 await page.locator('#af-split input[type=number]').first().fill('1000');await page.locator('#ai-form [type=submit]').click();
 await page.locator('#toast',{hasText:'saved with payment'}).waitFor();
 await go('appointments');await page.locator('.ap-st[data-id="ab-a3"]').selectOption('Cancelled');
 assert.match(await page.locator('#cancel-bill-note').innerText(),/cancelled with it[\s\S]*1,000[\s\S]*advance/);
 await shot('4-cancel-keeps-advance');
 await page.locator('#cancel-reason').fill('Client cancelled');await page.locator('#voucher-cancel [type=submit]').click();
 await page.locator('#toast',{hasText:'cancelled'}).waitFor();
 assert.deepEqual(await S(()=>({a:S.aeAppts.find(x=>x.id==='ab-a3').cancelled,i:S.aeInvoices.find(x=>x.clientId==='ab-c2').cancelled,adv:allocate().advance['ab-c2'],rec:activeVouchers('receipts').filter(x=>x.clientId==='ab-c2').length})),{a:true,i:true,adv:1000,rec:1});

 // 7. quotation visits: one session is billed, the session done later counts as billed, other visits still can be
 await ok('ae_consultations','ab-con3',{date:today,clientId:'ab-c3',clientName:'Tara Roy',staffIds:['ab-doc'],doctor:'Dr Asha',status:'Complete'});
 await ok('ae_quotations','ab-q',{date:today,clientId:'ab-c3',clientName:'Tara Roy',conId:'ab-con3',lines:[{id:'ql1',procId:'ab-p',name:'Glow Peel',sessions:3,rate:2000,gst:18,discPct:10}],total:6372});
 await go('quotations');const key=await S(()=>{const q=findIn('aeQuotes','ab-q');return qtLineKey(q,q.lines[0],0)});
 for(const [id,d] of [['ab-t1',today],['ab-t2',d2]])await ok('ae_appointments',id,{date:d,from:'12:00',to:'12:15',type:'Procedure',procedureId:'ab-p',procedureName:'Glow Peel',quoteId:'ab-q',quoteLineId:key,clientId:'ab-c3',clientName:'Tara Roy',staffIds:['ab-doc'],status:'Booked'});
 await go('appointments');await page.locator('[data-apbill="ab-t1"]').click();
 assert.equal(+(await page.locator('#af-lines .al-qty').inputValue()),1);assert.equal(+(await page.locator('#af-lines .al-pct').inputValue()),10);
 await page.locator('#ai-form [type=submit]').click();await page.locator('#toast',{hasText:'saved'}).waitFor();
 assert.equal(await S(()=>S.aeInvoices.find(x=>x.clientId==='ab-c3').total),2124);
 await go('appointments');
 assert.equal(await page.locator('[data-apbill="ab-t1"]').count(),0);assert.equal(await page.locator('[data-apbill="ab-t2"]').count(),1);
 await ok('ae_sessions','ab-s1',{date:today,clientId:'ab-c3',clientName:'Tara Roy',quoteId:'ab-q',quoteLineId:key,procId:'ab-p',procName:'Glow Peel',apptId:'ab-t1',staffIds:['ab-doc']});
 await go('appointments');
 assert.deepEqual(await S(()=>[sesBilling(findIn('aeSessions','ab-s1')).billed,apBill(findIn('aeAppts','ab-t2'))]),[true,{}]);

 // 8. a procedure without a quotation is billed at its price; cancelling the bill alone lets it be billed again
 await ok('ae_appointments','ab-p1',{date:d5,from:'15:00',to:'15:15',type:'Procedure',procedureId:'ab-p',procedureName:'Glow Peel',clientId:'ab-c2',clientName:'Mina Das',staffIds:['ab-doc'],status:'Booked'});
 await go('invoices');await page.locator('#ai-new').click();await pick('#af-client','Mina Das');
 await page.locator('[data-pappt="ab-p1"]').click();
 assert.equal(+(await page.locator('#af-lines .al-rate').inputValue()),2000);
 await page.locator('#ai-form [type=submit]').click();await page.locator('#toast',{hasText:'saved'}).waitFor();
 await S(()=>commitCancellation('aeInvoices',activeVouchers('aeInvoices').find(v=>v.clientId==='ab-c2').id,'Wrong bill'));
 await go('appointments');assert.equal(await page.locator('[data-apbill="ab-p1"]').count(),1);

 // 9. daily report: the fee billed at booking is counted once under the doctor
 await page.goto('http://127.0.0.1:8099/accounts/reports');await ready();await page.waitForTimeout(500);
 const cons=await S(d=>typeof BRANCH_DASH!=='undefined'&&BRANCH_DASH?drCompute('',d,d).cons['Dr Asha']:null,today);
 if(cons)assert.deepEqual([cons.n,cons.fee],[2,1000]);else throw new Error('daily report did not load');

 // 10. the doctor's incentive for a consultation billed at booking comes once it is recorded: one row, at the billed fee
 const inc=await page.evaluate(async m=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'hr',op:'incentives',month:m,reportBranch:'main'})});return r.json()},today.slice(0,7));
 const mine=(inc.rows||[]).filter(x=>x.userId==='ab-doc'&&x.type==='Consultation');
 assert.deepEqual(mine.map(x=>[x.docNo,x.base]),[[inv.no,1000]],JSON.stringify(inc).slice(0,300));

 assert.deepEqual(errors,[]);
 await browser.close();console.log('appointment billing ok');
})().catch(e=>{console.error(e);process.exit(1)});
