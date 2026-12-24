const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Organization › Daily Report (PKJ, 18 Dec 2026): billed, collected, due, expenses; medicine-wise pharmacy sales,
   doctor-wise consultations, treatment-wise billing, collection by mode, expenses by category, cash in hand. */
const SHOTS=process.env.CF_SHOTS||'';
const D='2025-03-10';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 async function post(collection,id,data){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'collection',collection:a.collection,id:a.id,data:a.data})});const x=await r.json();return x.error||'ok'},{collection,id,data})}
 const ok=async(c,id,d)=>assert.equal(await post(c,id,d),'ok',c+' '+id);
 await ok('spa_clients','drc1',{name:'Daily Client',phone:'9000000501'});
 await ok('ph_items','drmed1',{name:'Dolo 650',unit:'Strip',gst:12,status:'Active'});
 await ok('ph_items','drmed2',{name:'Sunscreen SPF50',unit:'Tube',gst:18,status:'Active'});
 const line=(itemId,name,qty,rate,gst)=>{const t=qty*rate,tax=Math.round(t*gst)/100;return {itemId,name,qty,rate,gst,taxable:t,tax,total:t+tax}};
 // walk-in sale 2 x Dolo + 1 sunscreen (paid UPI), client sale 3 x Dolo (unpaid), return 1 x Dolo
 const s1=[line('drmed1','Dolo 650',2,30,12),line('drmed2','Sunscreen SPF50',1,500,18)];
 await ok('ph_moves','drsale1',{kind:'out',type:'Sale',date:D,no:'DR-SAL-1',customerName:'Walk-in',lines:s1,total:s1.reduce((n,l)=>n+l.total,0)});
 const s2=[line('drmed1','Dolo 650',3,30,12)];
 await ok('ph_moves','drsale2',{kind:'out',type:'Sale',date:D,no:'DR-SAL-2',clientId:'drc1',clientName:'Daily Client',lines:s2,total:s2[0].total});
 const r1=[line('drmed1','Dolo 650',1,30,12)];
 await ok('ph_moves','drret1',{kind:'in',type:'Return',date:D,no:'DR-SRN-1',clientId:'drc1',clientName:'Daily Client',saleId:'drsale2',lines:r1,total:r1[0].total});
 await ok('ph_receipts','drrec1',{date:D,no:'DR-RCT-1',saleId:'drsale1',amount:s1.reduce((n,l)=>n+l.total,0),mode:'UPI'});
 // two consultations by Dr Rao (one billed), one by Dr Sen
 await ok('ae_consultations','drcon1',{date:D,no:'DR-CON-1',clientId:'drc1',clientName:'Daily Client',doctor:'Dr Rao',status:'Complete'});
 await ok('ae_consultations','drcon2',{date:D,no:'DR-CON-2',clientId:'drc1',clientName:'Daily Client',doctor:'Dr Rao',status:'Complete'});
 await ok('ae_consultations','drcon3',{date:D,no:'DR-CON-3',clientId:'drc1',clientName:'Daily Client',doctor:'Dr Sen',status:'Complete'});
 await ok('ae_procedures','drproc1',{name:'Hydrafacial',price:4500,gst:18,status:'Active'});
 await ok('ae_sessions','drses1',{date:D,no:'DR-SES-1',clientId:'drc1',clientName:'Daily Client',procId:'drproc1',procName:'Hydrafacial'});
 await ok('ae_invoices','drinv1',{date:D,no:'DR-INV-1',clientId:'drc1',clientName:'Daily Client',total:6110,lines:[
  {src:'con',srcId:'drcon1',name:'Consultation fee',qty:1,rate:800,gst:0,net:800,tax:0,total:800},
  {src:'ses',srcId:'drses1',procId:'drproc1',name:'Hydrafacial',qty:1,rate:4500,gst:18,net:4500,tax:810,total:5310}]});
 await ok('spa_receipts','drrec2',{date:D,no:'DR-RCT-2',clientId:'drc1',clientName:'Daily Client',aeInvId:'drinv1',aeInvNo:'DR-INV-1',amount:5000,mode:'Cash'});
 // expenses: 300 cash, 1,000 on credit
 await ok('exp_categories','drcat1',{name:'Tea and snacks',status:'Active'});
 await ok('exp_categories','drcat2',{name:'Repairs',status:'Active'});
 await ok('exp_expenses','drexp1',{date:D,no:'DR-EXP-1',catId:'drcat1',catName:'Tea and snacks',amount:300,tax:0,total:300,paidNow:true,mode:'Cash'});
 await ok('exp_expenses','drexp2',{date:D,no:'DR-EXP-2',catId:'drcat2',catName:'Repairs',amount:1000,tax:0,total:1000,paidNow:false});

 await page.goto('http://127.0.0.1:8099/organization/dashboard');
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 // the first report of the Reports page (PKJ, 24 Dec 2026); the dashboard has one Reports button
 await page.locator('#daily-report').waitFor({state:'attached'});
 assert.equal(await page.locator('#daily-report').isHidden(),true);
 if(SHOTS){await page.locator('#branch-overview').waitFor();await page.screenshot({path:SHOTS+'/0-button-next-to-branches.png'})}
 assert.equal(await page.locator('#branch-daily-report').count(),0);
 await page.locator('#branch-reports').click();
 await page.waitForURL('**/organization/reports');
 await page.locator('#daily-report').waitFor();
 assert.equal(await page.locator('#branch-overview').isHidden(),true);
 await page.locator('#dr-back').click();await page.waitForURL('**/organization/dashboard');
 assert.equal(await page.locator('#branch-overview').isVisible(),true);
 await page.goBack();await page.waitForURL('**/organization/reports');await page.locator('#daily-report').waitFor();
 // while its data loads, only its own dates show
 await page.route('**/api/index.php',async r=>{if((r.request().postData()||'').includes('branch_dashboard'))await new Promise(f=>setTimeout(f,1500));await r.continue()});
 await page.locator('#dr-back').click();await page.locator('#branch-reports').click();
 assert.equal(await page.locator('#rp-tools').isHidden(),true);await page.unroute('**/api/index.php');
 // another report hides it; the old address still opens it, whichever report was open last
 await page.locator('[data-rp-tab="gst"]').click();assert.equal(await page.locator('#daily-report').isHidden(),true);
 await page.goto('http://127.0.0.1:8099/organization/daily-report');
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.locator('#daily-report').waitFor();await page.waitForURL('**/organization/reports');
 assert.equal(await page.locator('#rp-tools').isHidden(),true);assert.equal(await page.locator('#rp-body').isHidden(),true);
 assert.equal(await page.locator('#branch-overview').isHidden(),true);
 await page.locator('#dr-from').fill(D);await page.locator('#dr-from').dispatchEvent('change');
 await page.locator('#dr-to').fill(D);await page.locator('#dr-to').dispatchEvent('change');
 await page.locator('#dr-body .dr-cards').waitFor();
 const card=async k=>(await page.locator('[data-dr-kpi="'+k+'"] strong').textContent()).trim();
 // billed: walk-in 657.20 + client sale 100.80 + invoice 6,110 = 6,868
 assert.equal(await card('billed'),'₹6,868.00');
 // collected: UPI 657.20 + cash 5,000
 assert.equal(await card('collected'),'₹5,657.20');
 // due: invoice 1,110 + client sale (100.80 less the 33.60 return) 67.20
 assert.equal(await card('due'),'₹1,177.20');
 assert.equal(await card('expenses'),'₹1,300.00');
 const rowOf=async(sec,name)=>(await page.locator('[data-dr-sec="'+sec+'"] tbody tr',{hasText:name}).first().locator('td').allTextContents()).map(s=>s.trim());
 assert.deepEqual(await rowOf('med','Dolo 650'),['Dolo 650','4','₹120.00','₹14.40','₹134.40']);
 assert.deepEqual(await rowOf('med','Sunscreen'),['Sunscreen SPF50','1','₹500.00','₹90.00','₹590.00']);
 assert.deepEqual(await rowOf('cons','Dr Rao'),['Dr Rao','2','1','₹800.00']);
 assert.deepEqual(await rowOf('cons','Dr Sen'),['Dr Sen','1','1','₹0.00']);
 assert.deepEqual(await rowOf('treat','Hydrafacial'),['Hydrafacial','1','1','₹4,500.00','₹810.00','₹5,310.00']);
 assert.deepEqual(await rowOf('modes','Cash'),['Cash','1','₹5,000.00']);
 assert.deepEqual(await rowOf('modes','UPI'),['UPI','1','₹657.20']);
 assert.deepEqual(await rowOf('exp','Repairs'),['Repairs','1','₹1,000.00']);
 assert.match(await page.locator('[data-dr-sec="cash"] tfoot').textContent(),/₹4,700\.00/);
 if(SHOTS)await page.screenshot({path:SHOTS+'/1-daily-report.png',fullPage:true});
 // a row opens the bills behind it
 await page.locator('[data-dr-sec="med"] tbody tr',{hasText:'Dolo 650'}).click();
 const modal=page.locator('.modal').last();await modal.waitFor();
 assert.match(await modal.textContent(),/SAL-\d+[\s\S]*SAL-\d+[\s\S]*SRN-\d+[\s\S]*− ₹33\.60/);
 assert.match(await modal.textContent(),/₹134\.40/);
 if(SHOTS)await page.screenshot({path:SHOTS+'/2-row-opens-bills.png'});
 await modal.locator('[data-x]').click();
 await page.locator('[data-dr-kpi="due"]').click();
 assert.match(await page.locator('.modal').last().textContent(),/INV-\d+[\s\S]*Daily Client[\s\S]*₹1,110\.00/);
 await page.locator('.modal').last().locator('[data-x]').click();
 // look: cards compare with yesterday, top-5 charts, mode donut, sections show their total
 assert.match(await page.locator('[data-dr-kpi="billed"] .dr-trend').textContent(),/vs yesterday/);
 assert.equal(await page.locator('#dr-body .dr-chart .dr-bar').count(),3);
 assert.equal(await page.locator('#dr-body .dr-donut circle').count(),2);
 assert.match(await page.locator('[data-dr-sec="med"] summary .dr-tot').textContent(),/₹724\.40/);
 await page.locator('[data-dr-sec="med"] summary').click();
 assert.equal(await page.locator('[data-dr-sec="med"] table').isVisible(),false,'a section closes');
 await page.locator('[data-dr-sec="med"] summary').click();
 // CSV export
 const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#dr-export').click()]);
 assert.match(dl.suggestedFilename(),/^Organization-Daily-Report-[A-Za-z0-9_-]+\.csv$/);
 const txt=require('fs').readFileSync(await dl.path(),'utf8');
 assert.match(txt,/Dolo 650,4,120,14\.4,134\.4/);assert.match(txt,/Cash in hand from this period,4700/);
 // a day with nothing shows soft empty notes, and the cards compare with the day before
 await page.locator('#dr-from').fill('2025-03-11');await page.locator('#dr-from').dispatchEvent('change');
 await page.locator('#dr-to').fill('2025-03-11');await page.locator('#dr-to').dispatchEvent('change');
 assert.match(await page.locator('[data-dr-sec="med"] .dr-empty').textContent(),/No medicines sold on this day/);
 assert.match(await page.locator('[data-dr-kpi="billed"] .dr-trend').textContent(),/▼ 100% vs yesterday/);
 // plain Branch list, no Print button (PKJ)
 assert.equal(await page.locator('#dr-print').count(),0);
 assert.equal(await page.locator('#dr-body .dr-panel > p.hint').count(),0,'no grey notes under the sections (PKJ)');
 assert.equal(await page.locator('#dr-today').count(),0,'no Today button, dates start on today (PKJ)');
 assert.equal(await page.locator('#dr-branch ~ input.ss-in').count(),0);
 assert.equal(await page.locator('#dr-branch').isVisible(),true);
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('daily report ok');
})().catch(e=>{console.error(e);process.exit(1)});
