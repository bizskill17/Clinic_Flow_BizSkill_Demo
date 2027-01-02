const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Accounts › Bank Accounts and Bank Ledger (PKJ, 2 Jan 2027). Made-up accounts in their own branches:
   Bank West has two accounts, one of them shared with Bank East; Bank South has none. */
const SHOTS=process.env.CF_SHOTS||'',BASE='http://127.0.0.1:8099';
const now=new Date(Date.now()+5.5*36e5),T=now.toISOString().slice(0,10),ago=n=>new Date(now-n*864e5).toISOString().slice(0,10);
const rs=n=>(n<0?'− ':'')+'₹'+Math.abs(n).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const ready=page=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 const signIn=async user=>{const page=await (await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true})).newPage();page.on('pageerror',e=>errors.push(e.message));await page.route('https://**/*',r=>r.abort());await page.goto(BASE);
  await page.locator('#login-user').fill(user);await page.locator('#login-pass').fill('ClinicTest-Only-123');await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.locator('#auth-overlay').waitFor({state:'detached'});await ready(page);return page};
 const call=(page,branch,body)=>page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':a.branch},body:JSON.stringify(a.body)});return Object.assign({status:r.status},await r.json())},{branch,body});
 const list=(page,branch,c)=>page.evaluate(async a=>{const r=await fetch('/api/index.php?collection='+a.c,{headers:{'X-Clinic-Branch':a.branch}});return (await r.json()).records},{branch,c});
 const post=(page,branch,collection,id,data)=>call(page,branch,{action:'collection',collection,id,data});
 const page=await signIn('admin');
 const save=async(b,c,id,d)=>{const r=await post(page,b,c,id,d);assert.equal(r.status,200,c+' '+id+' '+r.error);return r.record};
 const shot=async(p,n)=>{if(SHOTS)await p.screenshot({path:SHOTS+'/'+n+'.png',fullPage:true})};
 for(const [id,name] of [['bkw','Bank West'],['bke','Bank East'],['bks','Bank South']])await save('main','branches',id,{name,code:id.toUpperCase(),status:'Active'});
 for(const [id,role,b] of [['bkadmin','Branch Admin','bke'],['bkacct','Accountant','bkw'],['bkdesk','Aesthetics','bkw']])await save('main','spa_users',id,{name:id,userId:id,role,status:'Active',password:'ClinicTest-Only-123',branchIds:[b]});
 await save('bkw','spa_clients','bkc',{name:'Bank Client',phone:'9000000801'});
 // payments from before the accounts existed: one in each branch
 await save('bkw','spa_receipts','bkold',{date:ago(2),clientId:'bkc',clientName:'Bank Client',amount:700,mode:'UPI',reference:'OLD-W'});
 await save('bke','spa_receipts','bkolde',{date:ago(2),clientId:'bkc',clientName:'Bank Client',amount:300,mode:'Card'});

 // ---- Bank Accounts page
 const go=async(p,path,wait)=>{await p.goto(BASE+path);await ready(p);await p.locator(wait).first().waitFor()};
 await go(page,'/accounts','#dr-body');await page.locator('[data-acc-page="bank-accounts"]').click();await page.waitForURL('**/accounts/bank-accounts');
 const add=async a=>{await page.locator('#ba-add').click();await page.locator('#ba-name').fill(a.name);await page.locator('#ba-no').fill(a.no);await page.locator('#ba-ifsc').fill('TEST0000123');
  for(const b of a.branches)await page.getByLabel(b,{exact:true}).check();if(a.open!=null){await page.locator('#ba-open').fill(String(a.open));await page.locator('#ba-date').fill(a.date)}
  await page.locator('#modal [type=submit]').click()};
 await add({name:'Alpha Bank',no:', 1111 0000 1234',branches:['Bank West','Bank East'],open:10000,date:ago(3)});await page.locator('#ba-table').waitFor();
 await add({name:'Alpha Copy',no:'111100001234',branches:['Bank West']});
 await page.locator('#modal .err:visible').waitFor();assert.match(await page.locator('#modal .err').textContent(),/already added/);
 await page.locator('#ba-name').fill('Beta Bank');await page.locator('#ba-no').fill('222200005678');await page.locator('#modal [type=submit]').click();
 await page.locator('#ba-table tbody tr',{hasText:'Beta Bank'}).waitFor();
 assert.equal(await page.getByText('111100001234').count(),0,'the list shows only the last 4 digits');
 await shot(page,'1-bank-accounts');
 const accs=await list(page,'bkw','bank_accounts'),alpha=accs.find(a=>a.name==='Alpha Bank').id,beta=accs.find(a=>a.name==='Beta Bank').id;
 assert.equal(accs.find(a=>a.id===alpha).accountNo,'111100001234');

 // ---- payment forms: staff of the branch with two accounts choose one
 const desk=await signIn('bkdesk');
 const mine=await list(desk,'bkw','bank_accounts');assert.deepEqual(Object.keys(mine[0]).sort(),['branchIds','id','last4','name','status'],'no number or balance for staff');
 assert.equal((await post(desk,'bkw','bank_accounts','x',{name:'X'})).status,403);
 const pick=async(p,id,text)=>{await p.locator('#'+id).fill(text);await p.locator('li[data-i]',{hasText:text}).first().dispatchEvent('mousedown')};
 await page.evaluate(()=>sessionStorage.setItem('clinicBranch:admin','bkw'));
 await go(page,'/aesthetics/receipts','#r-new');await page.locator('#r-new').click();await pick(page,'pf-client','Bank Client');
 const row=i=>page.locator('#pf-split [data-split-row="'+i+'"]');
 await row(0).locator('[data-sp-amount]').fill('1500');assert.equal(await row(0).locator('[data-sp-acc]').count(),0,'cash has no bank');
 await row(0).locator('[data-sp-mode]').selectOption('UPI');
 assert.deepEqual(await row(0).locator('[data-sp-acc] option').allTextContents(),['Choose bank account','Alpha Bank ··1234','Beta Bank ··5678']);
 await page.locator('#pf [type=submit]').click();assert.equal(await page.locator('#pf-err').textContent(),'Choose the bank account for payment 1.');
 await row(0).locator('[data-sp-acc]').selectOption(alpha);
 await page.locator('#pf-split [data-sp-add]').click();await row(1).locator('[data-sp-amount]').fill('2000');await row(1).locator('[data-sp-mode]').selectOption('Cheque');
 await row(1).locator('[data-sp-ref]').fill('004512');await row(1).locator('[data-sp-bank]').fill('Client Bank');await row(1).locator('[data-sp-acc]').selectOption(beta);
 await page.locator('#pf-split [data-sp-add]').click();await row(2).locator('[data-sp-amount]').fill('50');
 await shot(page,'2-payment-bank-account');
 await page.locator('#pf [type=submit]').click();await page.locator('#pf').waitFor({state:'detached'});
 let rc=await list(page,'bkw','spa_receipts');
 assert.equal(rc.find(r=>r.mode==='UPI'&&+r.amount===1500).bankAccountId,alpha);
 const chq=rc.find(r=>r.mode==='Cheque');assert.equal(chq.bankAccountId,beta);assert.equal(chq.bank,'Client Bank');
 assert.equal(rc.find(r=>r.mode==='Cash').bankAccountId,undefined);
 // vendor payment and expense: the same dropdown
 await save('bkw','exp_vendors','bkv',{name:'Bank Vendor',openingBal:900});await save('bkw','exp_categories','bkcat',{name:'Bank Repairs',status:'Active'});
 await go(page,'/aesthetics/vendor-payments','#vp-new');await page.locator('#vp-new').click();await pick(page,'vp-v','Bank Vendor');await page.locator('#vp-amt').fill('400');
 await page.locator('#vp-mode').selectOption('Cash');assert.equal(await page.locator('#vp-ref-acc').isVisible(),false);
 await page.locator('#vp-mode').selectOption('Bank transfer');await page.locator('#vpf [type=submit]').click();assert.equal(await page.locator('#vp-err').textContent(),'Choose the bank account.');
 await page.locator('#vp-ref-acc').selectOption(alpha);await page.locator('#vpf [type=submit]').click();await page.locator('#vpf').waitFor({state:'detached'});
 await go(page,'/aesthetics/expenses','#work-aes h1');await page.locator('#work-aes .w-head button.primary').click();
 await page.locator('#ex-cat').selectOption('bkcat');await page.locator('#ex-amt').fill('600');await page.locator('#ex-gst').selectOption('0');await page.locator('#ex-mode').selectOption('UPI');
 await page.locator('#ex-ref-acc').selectOption(alpha);await shot(page,'3-expense-bank-account');await page.locator('#exf [type=submit]').click();
 await page.locator('#modal dd',{hasText:'Alpha Bank ··1234'}).waitFor();

 // ---- server rules
 const ded=(await post(page,'bke','spa_receipts','bke1',{date:T,clientId:'bkc',clientName:'Bank Client',amount:800,mode:'Card'})).record;assert.equal(ded.bankAccountId,alpha,'the only account is filled in');
 assert.equal((await post(page,'bke','spa_receipts','bke2',{date:T,clientId:'bkc',amount:5,mode:'UPI',bankAccountId:beta})).status,403,'an account of another branch');
 assert.equal((await save('bks','spa_receipts','bks1',{date:T,clientId:'bkc',amount:90,mode:'UPI'})).bankAccountId,undefined,'a branch without accounts is not blocked');
 await save('bkw','spa_refunds','bkrf',{date:T,clientId:'bkc',clientName:'Bank Client',amount:100,mode:'UPI',bankAccountId:alpha});
 await save('bke','cash_entries','bkdep',{branchId:'bke',type:'Bank deposit',date:T,amount:5000});
 const wrong=(await call(page,'main',{action:'collection',collection:'bank_accounts',id:'x',data:{name:'Z',accountNo:'12',branchIds:['bkw']}}));assert.equal(wrong.status,403);

 // ---- ledger of the shared account, asked from before its first day: 10,000 + 300 (East, before the accounts) + 1,500 + 800 + 5,000 - 400 - 600 - 100
 const openLedger=async(p,acc)=>{await go(p,'/accounts/bank-ledger','#bl-acc');if(acc)await p.locator('#bl-acc').selectOption(acc);await p.locator('#bl-from').fill(ago(5));await p.locator('#bl-from').dispatchEvent('change');await p.locator('#bl-body .dr-cards').waitFor()};
 const cards=p=>p.locator('[data-bl-card] strong').allTextContents();
 await openLedger(page,alpha);
 assert.deepEqual(await cards(page),[rs(10000),rs(7600),rs(1100),rs(16500)]);
 const last=p=>p.locator('#bl-table tbody tr').last().locator('td').last().textContent();
 assert.equal(await last(page),rs(16500));
 assert.match(await page.locator('#bl-table').textContent(),/Cash deposited/);assert.match(await page.locator('#bl-table').textContent(),/Bank East/);
 // West's old payment has two possible accounts: it waits until someone chooses
 assert.equal(await page.locator('#bl-unset tbody tr').count(),1);await shot(page,'4-bank-ledger');
 await page.locator('#bl-unset tbody tr').click();await page.locator('#bl-set').selectOption(alpha);await page.locator('#modal [type=submit]').click();await page.locator('#modal').waitFor({state:'hidden'});
 assert.equal(await page.locator('#bl-unset').count(),0);assert.deepEqual(await cards(page),[rs(10000),rs(8300),rs(1100),rs(17200)]);
 // a later From date moves earlier entries into the opening balance
 await page.locator('#bl-from').fill(T);await page.locator('#bl-from').dispatchEvent('change');
 assert.deepEqual(await cards(page),[rs(11000),rs(7300),rs(1100),rs(17200)]);
 const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#bl-export').click()]);assert.equal(dl.suggestedFilename().startsWith('Accounts-Bank-Ledger-Alpha-Bank'),true);
 const text=require('node:fs').readFileSync(await dl.path(),'utf8');assert.match(text,/Balance,17200/);assert.equal(text.includes('111100001234'),false);
 // cancelling a bounced cheque takes it out of the other account
 await openLedger(page,beta);assert.equal((await cards(page))[3],rs(2000));
 const docs={};for(const c of ['spa_invoices','spa_receipts','ph_receipts','ph_moves','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','dept_usage','spa_memberships','spa_redemptions','ph_supplier_payments','spa_mships','exp_expenses','exp_vendor_payments','ae_appointments','emi_settlements','ph_items','dept_openings'])docs[c]=await list(page,'bkw',c);
 const cx=await call(page,'bkw',{action:'cancel_voucher',collection:'spa_receipts',id:chq.id,reason:'Cheque bounced',snapshot:docs});assert.equal(cx.status,200,cx.error);
 await openLedger(page,beta);assert.equal((await cards(page))[3],rs(0));
 // an account with payments can't be deleted
 await page.locator('[data-acc-page="bank-accounts"]').click();await page.locator('#ba-table tr',{hasText:'Alpha Bank'}).getByRole('button').click();await page.locator('[data-ba-del]').click();await page.locator('[data-yes]').click();
 await page.locator('#toast:visible').waitFor();assert.match(await page.locator('#toast').textContent(),/Inactive instead/);

 // ---- Accountant: every account and its balance, can name the bank, can't change accounts
 const acct=await signIn('bkacct');await openLedger(acct,alpha);assert.equal((await cards(acct))[3],rs(17200));
 await acct.locator('[data-acc-page="bank-accounts"]').click();await acct.locator('#ba-table').waitFor();assert.equal(await acct.locator('#ba-add,[data-ba]').count(),0);
 assert.equal((await post(acct,'bkw','bank_accounts',alpha,{name:'X'})).status,403);
 assert.equal((await call(acct,'bkw',{action:'bank_assign',collection:'spa_receipts',id:'bkold',bankAccountId:beta})).status,200);
 // ---- Branch Admin of East: own entries only, no balance anywhere, no accounts page
 const ba=await signIn('bkadmin');await openLedger(ba);
 assert.deepEqual(await cards(ba),[rs(6100),rs(0)]);assert.equal(await ba.locator('#bl-table th',{hasText:'Balance'}).count(),0);assert.equal(await ba.locator('[data-acc-page="bank-accounts"]:visible').count(),0);
 const dash=await call(ba,'bke',{action:'branch_dashboard'});assert.equal(dash.collections.bank_accounts.length,1);
 assert.equal('opening' in dash.collections.bank_accounts[0]||'accountNo' in dash.collections.bank_accounts[0],false);assert.deepEqual(dash.collections.bank_accounts[0].branchIds,['bke']);
 assert.equal((await call(ba,'bke',{action:'bank_assign',collection:'spa_receipts',id:'bke1',bankAccountId:alpha})).status,403);await shot(ba,'5-branch-admin');
 await ba.goto(BASE+'/accounts/bank-accounts');await ready(ba);assert.equal(await ba.locator('#view-acc').isVisible(),false);
 // phone width: nothing wider than the screen
 await openLedger(page,alpha);await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=391);
 assert.deepEqual(errors,[]);await browser.close();console.log('bank ledger ok');
})().catch(e=>{console.error(e);process.exit(1)});
