const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Accounts (PKJ, 24 Dec 2026): a tile after HR that opens Reports, for the Super Admin, the Accountant and Branch Admins (roles: org_reports_browser.cjs). */
const SHOTS=process.env.CF_SHOTS||'',BASE='http://127.0.0.1:8099';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const signIn=async user=>{const page=await (await browser.newContext({viewport:{width:1440,height:900}})).newPage();page.on('pageerror',e=>errors.push(e.message));await page.route('https://**/*',r=>r.abort());await page.goto(BASE);
  await page.locator('#login-user').fill(user);await page.locator('#login-pass').fill('ClinicTest-Only-123');await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.locator('#auth-overlay').waitFor({state:'detached'});await ready(page);return page};
 const ready=page=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 const page=await signIn('admin');
 const tiles=await page.locator('#view-home .dept:visible').evaluateAll(n=>n.map(x=>x.dataset.name));
 assert.equal(tiles[tiles.indexOf('HR')+1],'Accounts');
 if(SHOTS)await page.screenshot({path:SHOTS+'/1-all-departments.png'});
 await page.locator('#btn-acc').click();await page.waitForURL('**/accounts');
 await page.locator('#view-acc').waitFor();assert.equal(await page.locator('#view-home').isVisible(),false);
 // left menu like the other departments (PKJ, 2 Jan 2027): reports in a group, the page takes the name of the chosen item
 const title=()=>page.locator('#accounts-content h1:visible').textContent(),current=()=>page.locator('#nav-acc [aria-current="page"]').allTextContents().then(a=>a.map(x=>x.trim()));
 const names=(await page.locator('#nav-acc .mi:visible').allTextContents()).map(x=>x.trim());
 assert.deepEqual(names,['Reports','Daily Report','GST','Employee Sales','Accrual Sale','Petty Cash','Package Liability','Target vs Achievement','Daily Target vs Achievement','Bank Ledger','Bank Accounts']);
 assert.equal(await page.locator('#accounts-content [data-rp-tab],#accounts-content [data-acc-page]').count(),0);
 for(const n of names.slice(1)){await page.locator('#nav-acc .mi',{hasText:new RegExp('^\\s*'+n+'\\s*$')}).click();assert.equal(await title(),n);assert.deepEqual(await current(),[n])}
 await page.waitForURL('**/accounts/bank-accounts');await page.mouse.move(900,700);await page.waitForTimeout(250);if(SHOTS)await page.screenshot({path:SHOTS+'/3-bank-accounts.png'});
 await page.goBack();await page.waitForURL('**/accounts/bank-ledger');assert.deepEqual(await current(),['Bank Ledger']);
 await page.locator('#nav-acc .mgroup').click();assert.equal(await page.locator('#acc-reports-sub').isVisible(),false);await page.locator('#nav-acc .mgroup').click();
 await page.locator('#nav-acc [data-rp-tab="day"]').click();await page.waitForURL('**/accounts');assert.equal(await title(),'Daily Report');
 // the menu button hides it on a computer and opens it as a drawer on a phone
 await page.locator('#view-acc [data-menu]').click();assert.equal(await page.locator('#nav-acc').isVisible(),false);await page.locator('#view-acc [data-menu]').click();
 await page.setViewportSize({width:390,height:800});await page.waitForFunction(()=>getComputedStyle(document.querySelector('#nav-acc')).visibility==='hidden');
 if(SHOTS)await page.screenshot({path:SHOTS+'/4-phone.png'});
 await page.locator('#view-acc [data-menu]').click();await page.locator('#nav-acc .sidebar-user').waitFor();await page.waitForTimeout(300);assert.ok(await page.locator('#nav-acc').evaluate(n=>n.getBoundingClientRect().bottom>=innerHeight-1));
 if(SHOTS)await page.screenshot({path:SHOTS+'/5-phone-menu.png'});
 await page.locator('#nav-acc [data-rp-tab="gst"]').click();await page.waitForFunction(()=>!document.body.classList.contains('nav-open'));assert.equal(await title(),'GST');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.setViewportSize({width:1440,height:900});await page.locator('#nav-acc [data-rp-tab="day"]').click();
 if(SHOTS)await page.screenshot({path:SHOTS+'/2-accounts-page.png'});
 await page.reload();await ready(page);assert.equal(await page.locator('#view-acc').isVisible(),true);
 await page.locator('#back-home-acc').click();await page.locator('#view-home').waitFor();
 await page.goBack();await page.locator('#view-acc').waitFor();
 // everyone else: no tile, and the address leads to All departments
 for(const user of ['doctor','pharmacy']){const p=await signIn(user);assert.equal(await p.locator('#btn-acc').isVisible(),false);
  await p.goto(BASE+'/accounts');await ready(p);assert.equal(await p.locator('#view-acc').isVisible(),false);await p.locator('#view-home').waitFor()}
 assert.deepEqual(errors,[]);await browser.close();console.log('accounts ok');
})().catch(e=>{console.error(e);process.exit(1)});
