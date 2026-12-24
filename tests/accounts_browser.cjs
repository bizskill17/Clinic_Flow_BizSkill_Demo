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
 assert.equal(await page.locator('#accounts-content h1').textContent(),'Reports');
 if(SHOTS)await page.screenshot({path:SHOTS+'/2-accounts-page.png'});
 await page.reload();await ready(page);assert.equal(await page.locator('#view-acc').isVisible(),true);
 await page.locator('#back-home-acc').click();await page.locator('#view-home').waitFor();
 await page.goBack();await page.locator('#view-acc').waitFor();
 // everyone else: no tile, and the address leads to All departments
 for(const user of ['doctor','pharmacy']){const p=await signIn(user);assert.equal(await p.locator('#btn-acc').isVisible(),false);
  await p.goto(BASE+'/accounts');await ready(p);assert.equal(await p.locator('#view-acc').isVisible(),false);await p.locator('#view-home').waitFor()}
 assert.deepEqual(errors,[]);await browser.close();console.log('accounts ok');
})().catch(e=>{console.error(e);process.exit(1)});
