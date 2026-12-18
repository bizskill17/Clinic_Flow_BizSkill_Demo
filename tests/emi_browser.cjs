const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* EMI / Finance: lender + plans, EMI payment with down payment, lender settlement and its finance cost */
const SHOTS=process.env.CF_SHOTS||'';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:1000}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 async function go(route){await page.goto('http://127.0.0.1:8099/aesthetics/'+route);await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'))}
 async function pick(id,text){await page.locator('#'+id).fill(text);await page.locator('li[data-i]',{hasText:text}).first().dispatchEvent('mousedown')}
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},col)}
 async function post(collection,id,data){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'collection',collection:a.collection,id:a.id,data:a.data})});const x=await r.json();if(!r.ok)return 'ERR '+(x.error||'');return 'ok'},{collection,id,data})}
 const today=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);
 const tileVal=async k=>(await page.locator('.tile',{hasText:k}).first().locator('.v').textContent()).trim();
 const shot=async name=>{if(SHOTS)await page.screenshot({path:SHOTS+'/'+name+'.png'})};
 // lender and the rate card
 await go('emi-lenders');await page.locator('#sm-add').click();
 await page.locator('#mf-name').fill('Bajaj Finance');await page.locator('#mf [type=submit]').click();await page.locator('#mf').waitFor({state:'detached'});
 await go('emi-plans');await page.locator('#sm-quick').click();
 await page.waitForFunction(()=>document.querySelectorAll('#body tr[data-row]').length===8);
 await shot('1-emi-plans');
 // a 30,000 bill
 assert.equal(await post('spa_clients','emiclient',{name:'EMI Client',phone:'9000000077'}),'ok');
 assert.equal(await post('ae_invoices','emiinv',{date:today,clientId:'emiclient',clientName:'EMI Client',clientPhone:'9000000077',total:30000,lines:[]}),'ok');
 await go('receipts');await page.locator('#r-new').click();await pick('pf-client','EMI Client');
 await page.locator('#pf-inv').selectOption({index:1});
 const row=page.locator('#pf-split [data-split-row="0"]');
 assert.ok((await row.locator('[data-sp-mode] option').allTextContents()).includes('EMI / Finance'));
 await row.locator('[data-sp-mode]').selectOption('EMI / Finance');
 await row.locator('[data-sp-plan]').waitFor();
 assert.equal(await row.locator('[data-sp-txn]').inputValue(),'30000');
 assert.equal(await row.locator('[data-sp-plan] [data-plan]').count(),8,'all 8 plans qualify for 30,000');
 // a 20,000 bill only qualifies for the 3- and 6-month plans
 await row.locator('[data-sp-txn]').fill('20000');await row.locator('[data-sp-txn]').dispatchEvent('change');
 assert.equal(await page.locator('#pf-split [data-split-row="0"] [data-sp-plan] [data-plan]').count(),3);
 await page.locator('#pf-split [data-split-row="0"] [data-sp-txn]').fill('30000');await page.locator('#pf-split [data-split-row="0"] [data-sp-txn]').dispatchEvent('change');
 await page.locator('#pf-split [data-split-row="0"] [data-plan]',{hasText:'12 months (10 net)'}).click();
 await page.locator('#pf-split [data-split-row="1"]').waitFor();
 assert.equal(await page.locator('#pf-split [data-split-row="0"] [data-sp-amount]').inputValue(),'25000');
 assert.equal(await page.locator('#pf-split [data-split-row="1"] [data-sp-amount]').inputValue(),'5000');
 assert.match(await page.locator('[data-emi-sum]').textContent(),/22,240/);
 await page.locator('#pf [type=submit]').click();
 assert.equal(await page.locator('#pf-err').textContent(),'Enter the loan / DO number for payment 1.');
 await page.locator('#pf-split [data-split-row="0"] [data-sp-ref]').fill('BFL-778812');
 await page.locator('#pf-split [data-split-row="1"] [data-sp-amount]').fill('3000');
 await page.locator('#pf [type=submit]').click();
 assert.match(await page.locator('#pf-err').textContent(),/down payment of ₹5,000/);
 await page.locator('#pf-split [data-split-row="1"] [data-sp-amount]').fill('5000');
 await page.locator('#pf-split [data-split-row="1"] [data-sp-mode]').selectOption('UPI');
 await page.evaluate(()=>{document.querySelector('#pf-err').hidden=true});await shot('2-record-payment-emi');
 await page.locator('#pf [type=submit]').click();await page.locator('#pf').waitFor({state:'detached'});
 const rs=(await list('spa_receipts')).filter(r=>r.clientId==='emiclient');
 const emi=rs.find(r=>r.mode==='EMI / Finance'),down=rs.find(r=>r.mode==='UPI');
 assert.equal(+emi.amount,25000);assert.equal(emi.reference,'BFL-778812');assert.equal(emi.aeInvId,'emiinv');
 assert.equal(emi.emi.lenderName,'Bajaj Finance');assert.equal(emi.emi.subvention,2760);assert.equal(emi.emi.expectedNet,22240);assert.equal(emi.emi.down,5000);assert.equal(emi.emi.gross,12);assert.equal(emi.emi.net,10);
 assert.equal(+down.amount,5000);assert.equal(down.emiDown,true);
 // the bill is paid in full; the lender owes 25,000
 assert.equal(rs.filter(r=>r.aeInvId==='emiinv').reduce((t,r)=>t+ +r.amount,0),30000);
 await go('dashboard');await shot('3-dashboard');
 await go('emi-finance');await page.locator('#body table').first().waitFor();assert.equal(await tileVal('Due from lenders'),'₹25,000');await shot('4-emi-finance-due');
 // Date has its own column after Receipt; the tiles open the records behind them
 assert.deepEqual((await page.locator('#body table').first().locator('thead th').allTextContents()).slice(0,2).map(t=>t.trim().toLowerCase()),['receipt','date']);
 await page.locator('.tile',{hasText:'Due from lenders'}).first().click();await page.locator('.modal h2',{hasText:'Due from lenders'}).waitFor();
 assert.match(await page.locator('.modal .hint').first().textContent(),/1 record · ₹25,000/);assert.equal(await page.locator('.modal tbody tr').count(),1);
 await shot('4b-due-popup');await page.locator('.modal [data-x]').click();
 // the EMI receipt is safe to cancel only before settlement; settle it now
 await page.locator('#emi-settle').click();
 assert.equal(await page.locator('#es-amt').inputValue(),'22240');
 await page.locator('#es-amt').fill('22200');await page.locator('#es-amt').dispatchEvent('input');
 await page.locator('#es-ref').fill('UTR998877');
 await shot('5-settlement');
 await page.locator('#esf [type=submit]').click();await page.locator('#esf').waitFor({state:'detached'});
 for(let i=0;i<40&&!(await list('exp_expenses')).some(e=>e.emiSettleId);i++)await page.waitForTimeout(250);
 const st=(await list('emi_settlements'))[0];
 assert.equal(+st.financed,25000);assert.equal(+st.received,22200);assert.equal(+st.cost,2800);assert.deepEqual(st.receiptIds,[emi.id]);assert.match(st.no,/EMS-0001$/);
 const ex=(await list('exp_expenses')).find(e=>e.emiSettleId===st.id);
 assert.ok(ex,'finance cost expense saved');assert.equal(+ex.total,2800);assert.equal(ex.catName,'EMI subvention (finance cost)');
 await go('emi-finance');await page.locator('#body table').first().waitFor();assert.equal(await tileVal('Due from lenders'),'₹0');await shot('6-emi-finance-settled');
 await page.locator('.tile',{hasText:'Finance cost in'}).first().click();await page.locator('.modal h2',{hasText:'Finance cost in'}).waitFor();
 assert.match(await page.locator('.modal .hint').first().textContent(),/1 record · ₹2,800/);await shot('6b-cost-popup');
 await page.locator('.modal [data-emi-tv]').click();await page.locator('.modal h2',{hasText:'Settlement'}).waitFor();await page.locator('.modal [data-x]').click();
 await go('dashboard');assert.match(await page.locator('.tile',{hasText:'Collected in'}).first().locator('.s').textContent(),/₹22,200 from lenders/);
 // the server refuses a second settlement of the same receipt
 const dup=await post('emi_settlements','dup1',{date:today,lenderId:emi.emi.lenderId,receiptIds:[emi.id],received:100});
 assert.match(dup,/already settled/);
 // a settled EMI receipt can't be cancelled; cancelling the settlement brings the receivable back
 await go('receipts');await page.locator('[data-del="receipts:'+emi.id+'"]').click();
 assert.match(await page.locator('#toast').textContent(),/Cancel that settlement first/);
 await go('emi-finance');await page.locator('[data-emi-cancel="'+st.id+'"]').click();
 await page.locator('#cancel-reason').fill('Wrong amount');await page.locator('#voucher-cancel [type=submit]').click();await page.locator('#voucher-cancel').waitFor({state:'detached'});
 const ex2=(await list('exp_expenses')).find(e=>e.id===ex.id);assert.equal(ex2.cancelled,true);
 await go('emi-finance');await page.locator('#body table').first().waitFor();assert.equal(await tileVal('Due from lenders'),'₹25,000');
 assert.deepEqual(errors,[]);
 await browser.close();console.log('emi browser ok');
})().catch(e=>{console.error(e);process.exit(1)});
