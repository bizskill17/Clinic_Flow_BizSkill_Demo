const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* When the server refuses a change it gives a reason; show that reason instead of
   "Could not save. Check your connection" (which is kept for real network failures). */
const BASE='http://127.0.0.1:8099';
const SHOTS=process.env.CF_SHOTS||'';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:900}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto(BASE);
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 const ready=()=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await ready();
 await page.goto(BASE+'/aesthetics/procedures');await ready();
 const reason='This master is used in branch records. Set its status to Inactive instead.';
 let mode='refuse';
 await page.route('**/api/index.php*',route=>{
  if(route.request().method()!=='DELETE')return route.continue();
  if(mode==='refuse')return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:reason})});
  return route.abort('internetdisconnected');
 });
 const row=page.locator('tr',{hasText:'Shared procedure'}).first();
 async function tryDelete(){
  await row.getByRole('button',{name:'Delete'}).click();
  await page.locator('.modal').getByRole('button',{name:'Delete',exact:true}).click();
 }
 await tryDelete();
 await page.locator('#toast',{hasText:reason}).waitFor({timeout:5000});
 if(SHOTS)await page.screenshot({path:SHOTS+'/1-delete-used-procedure.png'});
 assert.equal(await page.getByText('Check your connection').count(),0,'server reason shown, not the connection message');
 await page.waitForTimeout(3500);
 mode='offline';
 await tryDelete();
 await page.locator('#toast',{hasText:'Could not save. Check your connection and try again.'}).waitFor({timeout:5000});
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('save_error_browser: ok');
})().catch(e=>{console.error(e);process.exit(1)});
