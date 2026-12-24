const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Accounts › Reports (PKJ, 24 Dec 2026): GST, employee sales, accrual sale, petty cash, package liability, targets.
   Everything is in its own branch and in last month, so records of the other tests don't count. */
const SHOTS=process.env.CF_SHOTS||'';
const now=new Date(Date.now()+5.5*36e5),ym=n=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+n,1)).toISOString().slice(0,7);
const M=ym(-1),OLD=ym(-2)+'-20',D=d=>M+'-'+String(d).padStart(2,'0'),N=new Date(Date.UTC(+M.slice(0,4),+M.slice(5),0)).getUTCDate();
const rs=n=>'₹'+n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),dmy=s=>s.split('-').reverse().join('/');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const signIn=async(ctx,user)=>{const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.route('https://**/*',r=>r.abort());await page.goto('http://127.0.0.1:8099');
  await page.locator('#login-user').fill(user);await page.locator('#login-pass').fill('ClinicTest-Only-123');await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.locator('#auth-overlay').waitFor({state:'detached'});await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));return page};
 const post=(page,branch,collection,id,data)=>page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':a.branch},body:JSON.stringify({action:'collection',collection:a.collection,id:a.id,data:a.data})});const x=await r.json();return x.error||'ok'},{branch,collection,id,data});
 const page=await signIn(await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),'admin');
 const save=async(b,c,id,d)=>assert.equal(await post(page,b,c,id,d),'ok',c+' '+id),ok=(c,id,d)=>save('rpt',c,id,d);
 await save('main','branches','rpt',{name:'Report Branch',code:'RPT',status:'Active',gstin:'18ABCDE1234F1Z5'});
 await save('main','spa_users','rpstaff',{name:'Riya Sales',userId:'rpstaff',role:'Front Desk',status:'Active',password:'ClinicTest-Only-123',branchIds:['rpt']});
 for(const [i,n] of ['Asha','Bina','Chitra','Dipa','Esha'].entries())await ok('spa_clients','rpc'+(i+1),{name:n,phone:'900000070'+i});
 // a bill with a treatment sold by Riya and a consultation: 12,800, of which 5,000 paid in cash
 await ok('ae_invoices','rpi1',{date:D(10),clientId:'rpc1',clientName:'Asha',total:12800,lines:[{name:'Hydrafacial',sac:'999722',qty:1,rate:10000,gst:18,net:10000,tax:1800,total:11800,referredBy:'rpstaff'},{src:'con',name:'Consultation',sac:'999312',qty:1,rate:1000,gst:0,net:1000,tax:0,total:1000}]});
 await ok('spa_receipts','rpr1',{date:D(10),clientId:'rpc1',clientName:'Asha',aeInvId:'rpi1',amount:5000,mode:'Cash'});
 // pharmacy: a walk-in sale paid in cash, and a client return
 await ok('ph_items','rpm1',{name:'Report Cream',unit:'Tube',gst:12,hsn:'3304',status:'Active'});
 const ln=(q)=>({itemId:'rpm1',name:'Report Cream',hsn:'3304',qty:q,rate:100,gst:12,taxable:q*100,tax:q*12,total:q*112});
 await ok('ph_moves','rps1',{kind:'out',type:'Sale',date:D(12),customerName:'Walk-in',lines:[ln(10)],total:1120});
 await ok('ph_receipts','rpr2',{date:D(12),saleId:'rps1',amount:1120,mode:'Cash'});
 await ok('ph_moves','rpx1',{kind:'in',type:'Return',date:D(13),clientId:'rpc1',clientName:'Asha',lines:[ln(1)],total:112});
 // purchase from another state (IGST), cash expense with GST, an older unpaid bill
 await ok('ph_suppliers','rpsup',{name:'Kolkata Pharma',gstin:'19ABCDE1234F1Z5'});
 await ok('ph_moves','rpp1',{kind:'in',type:'Purchase',date:D(5),supplierId:'rpsup',supplierName:'Kolkata Pharma',supplierBillNo:'KP-9',lines:[ln(5)],total:560});
 await ok('exp_expenses','rpe1',{date:D(6),catName:'Repairs',amount:1000,gst:18,tax:180,total:1180,paidNow:true,mode:'Cash'});
 await ok('ae_invoices','rpi0',{date:OLD,clientId:'rpc2',clientName:'Bina',total:2000,lines:[{name:'Peel',qty:1,rate:2000,gst:0,net:2000,tax:0,total:2000}]});
 // package paid in advance: 6 sessions of 1,000, 2 done. Advance without a quotation: 500. Billed upfront 2,000, half paid, 1 of 4 done
 await ok('ae_quotations','rpq1',{date:D(1),clientId:'rpc3',clientName:'Chitra',total:6000,lines:[{lid:'a',name:'Laser',sessions:6,rate:1000,gst:0}]});
 await ok('spa_receipts','rpr3',{date:D(1),clientId:'rpc3',clientName:'Chitra',amount:6000,mode:'UPI'});
 for(const d of [15,20])await ok('ae_sessions','rpse'+d,{date:D(d),clientId:'rpc3',clientName:'Chitra',quoteId:'rpq1',quoteLineId:'a',procName:'Laser'});
 await ok('spa_receipts','rpr4',{date:D(2),clientId:'rpc4',clientName:'Dipa',amount:500,mode:'UPI'});
 await ok('ae_quotations','rpq2',{date:D(3),clientId:'rpc5',clientName:'Esha',total:2000,lines:[{lid:'b',name:'Peel',sessions:4,rate:500,gst:0}]});
 await ok('ae_invoices','rpi2',{date:D(3),clientId:'rpc5',clientName:'Esha',total:2000,lines:[{src:'qt',quoteId:'rpq2',quoteLineId:'b',name:'Peel',qty:4,rate:500,gst:0,net:2000,tax:0,total:2000}]});
 await ok('spa_receipts','rpr5',{date:D(3),clientId:'rpc5',clientName:'Esha',aeInvId:'rpi2',amount:1000,mode:'UPI'});
 await ok('ae_sessions','rpse9',{date:D(9),clientId:'rpc5',clientName:'Esha',quoteId:'rpq2',quoteLineId:'b',procName:'Peel'});

 // the old address opens it in Accounts
 await page.goto('http://127.0.0.1:8099/organization/reports');await page.waitForURL('**/accounts');
 assert.equal(await page.locator('#view-org').isHidden(),true);
 await page.locator('#dr-body .dr-cards').waitFor();
 await page.locator('[data-rp-tab="gst"]').click();await page.reload();await page.locator('#rp-body .dr-cards').waitFor();
 const set=async(id,v)=>{await page.locator(id).fill(v);await page.locator(id).dispatchEvent('change')};
 await page.locator('#rp-branch').selectOption('rpt');await set('#rp-from',D(1));await set('#rp-to',D(N));
 const tab=async t=>{await page.locator('[data-rp-tab="'+t+'"]').click();await page.locator('#rp-body .dr-cards').waitFor()};
 const cards=async()=>(await page.locator('#rp-body [data-rp-card] strong').allTextContents());
 const row=async(sec,t)=>(await page.locator('[data-rp-sec="'+sec+'"] tbody tr',{hasText:t}).first().locator('td').allTextContents()).map(s=>s.trim());
 const foot=async sec=>(await page.locator('[data-rp-sec="'+sec+'"] tfoot td').allTextContents()).map(s=>s.trim());
 const shot=async n=>{if(SHOTS)await page.screenshot({path:SHOTS+'/'+n+'.png',fullPage:true})};
 // GST
 assert.deepEqual(await cards(),[rs(13900),rs(1908),rs(240),rs(1668)]);
 assert.deepEqual(await row('gst-out','18%'),['18%',rs(10000),rs(900),rs(900),rs(0),rs(1800),rs(11800)]);
 assert.deepEqual(await row('gst-in','12%'),['12%',rs(500),rs(0),rs(0),rs(60),rs(60),rs(560)]);
 assert.deepEqual(await row('gst-hsn','3304'),['3304','12%','9',rs(900),rs(54),rs(54),rs(0),rs(108),rs(1008)]);
 assert.deepEqual(await foot('gst-sales'),['Total','','','','',...(await foot('gst-out')).slice(1)]);
 await shot('1-gst');
 // employee sales
 await tab('staff');
 assert.deepEqual(await cards(),[rs(10000),rs(1000),rs(2000),rs(13000)]);
 assert.deepEqual(await row('staff','Riya Sales'),['Riya Sales','1','1',rs(10000),rs(1800),rs(11800),'77%']);
 await page.locator('[data-rp-sec="staff"] tbody tr',{hasText:'Riya Sales'}).click();
 assert.match(await page.locator('.modal').last().textContent(),/Asha[\s\S]*Hydrafacial[\s\S]*₹11,800\.00/);await page.locator('.modal [data-x]').click();
 await shot('2-employee-sales');
 // accrual: the 112 return is credited to Asha's bill
 await tab('accrual');
 assert.deepEqual(await cards(),[rs(15920),rs(7232),rs(8688),rs(2000)]);
 assert.deepEqual((await row('acc-bills','Asha')).slice(-3),[rs(12800),rs(5112),rs(7688)]);
 assert.equal((await row('acc-old','Bina')).pop(),rs(2000));
 await shot('3-accrual-sale');
 // petty cash: opening cash, then a bank deposit
 await tab('cash');
 assert.match(await page.locator('#rp-body').textContent(),/Opening cash not entered/);
 const cash=async(type,date,amt)=>{await page.locator('#rp-cash').click();await page.locator('#ce-type').selectOption(type);await page.locator('#ce-date').fill(date);await page.locator('#ce-amt').fill(amt);await page.locator('.modal [type=submit]').click();await page.locator('#ce-amt').waitFor({state:'detached'})};
 await cash('Opening cash',D(1),'1000');await cash('Bank deposit',D(25),'3000');
 assert.deepEqual(await cards(),[rs(1000),rs(6120),rs(4180),rs(2940)]);
 assert.equal((await row('cash-book','Bank deposit')).pop(),rs(2940));
 // the next days start from the closing balance
 await set('#rp-from',D(11));assert.deepEqual(await cards(),[rs(4820),rs(1120),rs(3000),rs(2940)]);await set('#rp-from',D(1));
 // a report that starts before the opening cash shows it on its own date
 await set('#rp-from',OLD);assert.deepEqual(await cards(),[rs(0),rs(7120),rs(4180),rs(2940)]);
 assert.deepEqual(await row('cash-book','Opening cash'),[dmy(D(1)),'','','Opening cash',rs(1000),'',rs(1000)]);await set('#rp-from',D(1));
 await cash('Opening cash',D(1),'1500');assert.equal((await cards())[0],rs(1500),'opening cash is changed, not added twice');
 await shot('4-petty-cash');
 await page.locator('[data-rp-entry]').first().click();await page.locator('.modal [data-cedel]').click();await page.locator('.modal [data-yes]').click();
 await page.waitForFunction(()=>!document.querySelector('[data-rp-entry]'));assert.equal((await cards())[3],rs(6440));
 // package liability
 await tab('liability');await set('#rp-asof',D(N));
 assert.deepEqual(await cards(),[rs(5000),rs(4500),rs(500),'3']);
 assert.deepEqual((await row('liab','Chitra')).slice(-4),['Laser: 4 of 6 sessions left'.replace(' left',''),rs(6000),rs(2000),rs(4000)]);
 assert.deepEqual((await row('liab','Esha')).slice(-3),[rs(1000),rs(500),rs(500)]);
 await set('#rp-asof',D(16));assert.equal((await row('liab','Chitra')).pop(),rs(5000),'as on an earlier date');
 await set('#rp-asof',D(N));await shot('5-package-liability');
 // targets
 await tab('target');await page.locator('#rp-month').selectOption(M);
 assert.equal((await cards())[0],'—');
 await page.locator('#rp-targets').click();await page.locator('#tg-branches-rpt').fill(String(N*1000));await page.locator('#tg-staff-rpstaff').fill('20000');
 if(SHOTS)await page.screenshot({path:SHOTS+'/7-set-targets.png'});
 await page.locator('.modal [type=submit]').click();await page.locator('#tg-branches-rpt').waitFor({state:'detached'});
 const pct=Math.round(13900/(N*1000)*100)+'%';
 assert.deepEqual(await cards(),[rs(N*1000),rs(13900),pct,rs(N*1000-13900)]);
 assert.deepEqual(await row('tg-staff','Riya Sales'),['Riya Sales',rs(20000),rs(10000),'− '+rs(10000),'50%']);
 await shot('6-target-vs-achievement');
 await tab('daily');
 assert.deepEqual(await row('tg-day',dmy(D(10))),[dmy(D(10)),rs(1000),rs(11000),rs(10000),'1100%',rs(10000),rs(13000)]);
 assert.equal((await foot('tg-day'))[2],rs(13900));
 await shot('8-daily-target');
 await page.locator('#rp-who').evaluate(e=>{e.value='rpstaff';e.dispatchEvent(new Event('change',{bubbles:true}))});
 assert.equal((await foot('tg-day'))[2],rs(10000));
 const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#rp-export').click()]);
 assert.equal(dl.suggestedFilename(),'Accounts-Daily-Target-vs-Achievement-Report-Report-Branch.csv');
 assert.match(require('fs').readFileSync(await dl.path(),'utf8'),/Target of,Riya Sales/);
 // the page opens whichever of its two requests answers last
 for(const slow of ['bootstrap','branch_dashboard']){
  const hold=async r=>{if((r.request().postData()||'').includes('"action":"'+slow+'"'))await new Promise(f=>setTimeout(f,1500));await r.continue()};
  await page.route('**/api/index.php',hold);await page.reload();await page.locator('#rp-body .dr-cards').waitFor({timeout:15000});await page.unroute('**/api/index.php',hold)}
 // saved on the server, and every report opens for all branches
 await page.reload();await page.locator('#rp-body .dr-cards').waitFor();await tab('target');await page.locator('#rp-month').selectOption(M);
 assert.equal((await row('tg-branch','Report Branch'))[1],rs(N*1000));
 for(const t of ['gst','staff','accrual','cash','liability','target','daily']){await tab(t);assert.equal((await cards()).length,4,t)}
 assert.equal(await page.locator('#rp-body .dr-panel > p.hint').count(),0);
 // saving a branch rebuilds the Organization pages with the new branch list, and Reports still opens
 await page.goto('http://127.0.0.1:8099/aesthetics/branches');await page.locator('[data-branch-edit="rpt"]').click();
 await page.locator('#branch-name').fill('Report Branch Two');await page.locator('#branch-form [type=submit]').click();await page.locator('#branch-form').waitFor({state:'detached'});
 await page.locator('#back-home-aes').click();await page.locator('#btn-acc').click();
 await tab('gst');assert.equal(await page.locator('#rp-branch option[value="rpt"]').textContent(),'Report Branch Two');
 await page.locator('[data-rp-tab="day"]').click();await page.locator('#dr-body .dr-cards').waitFor();
 assert.equal(await page.locator('#dr-branch option[value="rpt"]').textContent(),'Report Branch Two');
 // Accountant: tile, every branch, every cash entry and expense, no targets
 await page.goto('http://127.0.0.1:8099/aesthetics/users');await page.getByRole('button',{name:'Add user',exact:true}).click();
 assert.ok((await page.locator('#mf-role option').allTextContents()).includes('Accountant'));
 await page.locator('.modal [data-x], .modal [data-close]').first().click().catch(()=>{});
 await save('main','spa_users','rpacct',{name:'Asha Accounts',userId:'rpacct',role:'Accountant',status:'Active',password:'ClinicTest-Only-123',branchIds:['main']});
 await save('main','spa_users','rpba',{name:'Bipul Branch',userId:'rpba',role:'Branch Admin',status:'Active',password:'ClinicTest-Only-123',branchIds:['rpt']});
 await ok('exp_expenses','rpsal',{date:D(7),catName:'Salaries',adminOnly:true,amount:9999,tax:0,total:9999,paidNow:true,mode:'Cash'});
 const tiles=p=>p.locator('#view-home .dept:visible').evaluateAll(n=>n.map(x=>x.dataset.name));
 const role=async(user)=>{const p=await signIn(await browser.newContext({viewport:{width:1440,height:1000}}),user);const t=await tiles(p);
  if(SHOTS)await p.screenshot({path:SHOTS+'/home-'+user+'.png'});
  await p.goto('http://127.0.0.1:8099/organization/daily-report');await p.waitForURL('**/accounts');await p.locator('#dr-body .dr-cards').waitFor();
  const o={p,t,put:async(id,v)=>{await p.locator(id).fill(v);await p.locator(id).dispatchEvent('change')},open:async k=>{await p.locator('[data-rp-tab="'+k+'"]').click();await p.locator('#rp-body .dr-cards').waitFor()},cards:()=>p.locator('#rp-body [data-rp-card] strong').allTextContents()};return o};
 const ac=await role('rpacct');
 assert.deepEqual(ac.t,['HR','Accounts']);
 if(SHOTS)await ac.p.screenshot({path:SHOTS+'/accountant-daily.png'});
 assert.deepEqual((await ac.p.locator('#dr-branch option').allTextContents()).sort(),(await page.evaluate(async()=>(await (await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"action":"branch_context"}'})).json()).branches.map(b=>b.name))).concat('All Branches').sort());
 await ac.open('gst');await ac.p.locator('#rp-branch').selectOption('rpt');await ac.put('#rp-from',D(1));await ac.put('#rp-to',D(N));
 assert.deepEqual(await ac.cards(),[rs(13900),rs(1908),rs(240),rs(1668)],'same figures as the Super Admin');
 await ac.open('staff');assert.equal(await ac.p.locator('[data-rp-sec="staff"] tbody tr',{hasText:'Riya Sales'}).count(),1);
 // admin-only expenses count, so the cash book is the same as the Super Admin's
 await ac.open('cash');const book=async p=>(await p.locator('[data-rp-sec="cash-book"] tbody').textContent());
 assert.match(await book(ac.p),/Salaries[\s\S]*₹9,999\.00/);assert.doesNotMatch(await ac.p.locator('#rp-body').textContent(),/not included/);
 const today=now.toISOString().slice(0,10),entry=async(p,type,date,amt)=>{await p.locator('#rp-cash').click();if(type)await p.locator('#ce-type').selectOption(type);await p.locator('#ce-date').fill(date);await p.locator('#ce-amt').fill(amt);await p.locator('.modal [type=submit]').click()};
 const done=p=>p.locator('#ce-amt').waitFor({state:'detached'});
 await ac.p.locator('#rp-cash').click();assert.deepEqual(await ac.p.locator('#ce-type option').allTextContents(),['Opening cash','Cash added','Bank deposit']);await ac.p.locator('.modal [data-x]').click();
 await entry(ac.p,'Cash added',D(2),'111');await done(ac.p);await entry(ac.p,'Bank deposit',D(3),'250');await done(ac.p);
 await ac.p.locator('[data-rp-entry]',{hasText:'Cash added'}).click();await ac.p.locator('.modal [data-cedel]').click();await ac.p.locator('.modal [data-yes]').click();
 await ac.p.waitForFunction(()=>!/Cash added/.test(document.querySelector('[data-rp-sec="cash-book"] tbody').textContent));
 if(SHOTS)await ac.p.screenshot({path:SHOTS+'/accountant-petty-cash.png'});
 await ac.open('target');assert.equal(await ac.p.locator('#rp-targets').isVisible(),false);
 await ac.p.reload();await ac.p.locator('#rp-body .dr-cards').waitFor();
 // Branch Admin: the own branch only, bank deposits dated today
 const ba=await role('rpba');assert.ok(ba.t.includes('Accounts')&&!ba.t.includes('Organization'));
 for(const id of ['#dr-branch','#rp-branch']){assert.deepEqual(await ba.p.locator(id+' option').allTextContents(),['Report Branch Two']);assert.equal(await ba.p.locator(id).isDisabled(),true)}
 await ba.open('gst');await ba.put('#rp-from',D(1));await ba.put('#rp-to',D(N));
 assert.deepEqual(await ba.cards(),[rs(13900),rs(1908),rs(240),rs(1668)]);
 if(SHOTS)await ba.p.screenshot({path:SHOTS+'/branch-admin-gst.png'});
 await ba.open('cash');await ba.put('#rp-to',today);
 await ac.open('cash');await ac.p.locator('#rp-branch').selectOption('rpt');await ac.put('#rp-from',D(1));await ac.put('#rp-to',today);assert.deepEqual(await ba.cards(),await ac.cards(),'same cash for the branch');
 await entry(ba.p,'',D(4),'70');assert.match(await ba.p.locator('.modal .err').textContent(),/Only Admin can enter a back date/);
 assert.deepEqual(await ba.p.locator('#ce-type option').allTextContents(),['Bank deposit']);assert.deepEqual(await ba.p.locator('#ce-branch option').allTextContents(),['Report Branch Two']);
 await ba.p.locator('#ce-date').fill(today);await ba.p.locator('.modal [type=submit]').click();await done(ba.p);
 await ba.p.locator('[data-rp-entry]').last().click();assert.equal(await ba.p.locator('.modal [data-cedel]').count(),0);await ba.p.locator('.modal [data-x]').click();
 if(SHOTS)await ba.p.screenshot({path:SHOTS+'/branch-admin-petty-cash.png'});
 await ba.open('target');assert.equal(await ba.p.locator('#rp-targets').isVisible(),false);await ba.p.locator('#rp-month').selectOption(M);assert.equal((await ba.cards())[0],rs(N*1000));
 for(const t of ['staff','accrual','liability','daily']){await ba.open(t);assert.equal((await ba.cards()).length,4,t)}
 assert.equal(await ba.p.locator('#rp-export').isVisible(),true);
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('reports ok');
})().catch(e=>{console.error(e);process.exit(1)});
