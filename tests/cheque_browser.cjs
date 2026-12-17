const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Cheque payment mode: cheque number and bank name are asked for and saved */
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
 async function newReceipt(){await go('receipts');await page.locator('#r-new').click();await pick('pf-client','Test Client')}
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},col)}
 // client receipt (shared split-payment editor)
 await newReceipt();
 const row=page.locator('#pf-split [data-split-row="0"]');
 await row.locator('[data-sp-amount]').fill('150');
 assert.deepEqual(await row.locator('[data-sp-mode] option').allTextContents(),['Cash','UPI','Card','Cheque','Bank transfer','Other']);
 assert.equal(await row.locator('[data-sp-bank]').count(),0);
 await row.locator('[data-sp-mode]').selectOption('Cheque');
 await row.locator('[data-sp-bank]').waitFor();
 assert.match(await row.locator('label').nth(2).textContent(),/Cheque no\./);
 await page.locator('#pf [type=submit]').click();
 assert.equal(await page.locator('#pf-err').textContent(),'Enter the cheque number for payment 1.');
 await row.locator('[data-sp-ref]').fill('004512');
 await page.locator('#pf [type=submit]').click();
 assert.equal(await page.locator('#pf-err').textContent(),'Enter the bank name for payment 1.');
 await row.locator('[data-sp-bank]').fill('State Bank of India');
 await page.locator('#pf [type=submit]').click();
 await page.locator('#pf').waitFor({state:'detached'});
 const rc=(await list('spa_receipts')).find(r=>r.reference==='004512');
 assert.ok(rc,'cheque receipt saved');assert.equal(rc.mode,'Cheque');assert.equal(rc.bank,'State Bank of India');assert.equal(+rc.amount,150);
 // switching back from Cheque hides the bank field and saves no bank
 await newReceipt();
 await row.locator('[data-sp-amount]').fill('20');
 await row.locator('[data-sp-mode]').selectOption('Cheque');await row.locator('[data-sp-bank]').fill('HDFC');
 await row.locator('[data-sp-mode]').selectOption('UPI');
 assert.equal(await row.locator('[data-sp-bank]').count(),0);
 await row.locator('[data-sp-ref]').fill('UPI-REF-9');
 await page.locator('#pf [type=submit]').click();await page.locator('#pf').waitFor({state:'detached'});
 const up=(await list('spa_receipts')).find(r=>r.reference==='UPI-REF-9');
 assert.equal(up.mode,'UPI');assert.equal(up.bank||'','');
 // vendor payment (single mode/reference form)
 await go('vendor-payments');await page.locator('#vp-new').click();await pick('vp-v','Test Vendor');
 const bank=page.locator('#vp-ref-bank');
 assert.equal(await bank.isVisible(),false);
 await page.locator('#vp-amt').fill('50');
 await page.locator('#vp-mode').selectOption('Cheque');
 assert.equal(await bank.isVisible(),true);
 await page.locator('#vp-ref').fill('778899');
 await page.locator('#vpf [type=submit]').click();
 assert.equal(await page.locator('#vp-err').textContent(),'Enter the bank name.');
 await bank.fill('Axis Bank');
 await page.locator('#vpf [type=submit]').click();await page.locator('#vpf').waitFor({state:'detached'});
 const vp=(await list('exp_vendor_payments')).find(p=>p.reference==='778899');
 assert.equal(vp.mode,'Cheque');assert.equal(vp.bank,'Axis Bank');
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('cheque browser test passed');
})().catch(e=>{console.error(e);process.exit(1)});
