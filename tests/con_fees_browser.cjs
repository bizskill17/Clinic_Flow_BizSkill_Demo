const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Consultation Fees page: one fee per doctor, used on bills; blank falls back to the "Consultation" procedure price */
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
 async function api(c,id,data){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'collection',collection:a.c,id:a.id,data:a.data})});return r.status+' '+await r.text()},{c,id,data})}
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},col)}
 /* the rate the invoice form puts on the consultation line */
 async function rate(){
  await go('invoices');await page.locator('#ai-new').click();
  await page.locator('#af-client').fill('Test Client');await page.locator('li[data-i]',{hasText:'Test Client'}).first().dispatchEvent('mousedown');
  await page.locator('[data-pcon="legacy-con"]').click();
  const v=+(await page.locator('#af-lines .al-rate').first().inputValue());
  const g=await page.locator('#af-lines .al-gst').first().inputValue();
  return {v,g};
 }
 // the standard "Consultation" procedure (₹500 before GST, 5% GST)
 const made=await api('ae_procedures','con-proc',{name:'Consultation',price:500,gst:5,sac:'999312',status:'Active'});assert.match(made,/^200/,made);
 await go('consultation-fees');
 await page.locator('#cf-tbl').waitFor();
 const row=page.locator('#cf-tbl tbody tr').filter({has:page.locator('td:first-child',{hasText:/^doctor$/})});
 assert.equal(await row.count(),1,'the doctor is listed');
 assert.equal(await page.locator('#cf-tbl tbody tr',{hasText:/Pharmacy|Super Admin/}).count(),0,'only doctors are listed');
 const box=row.locator('input[data-cf]');
 /* a "Consultation" procedure from an earlier test may come first; its price is the standard fee */
 const std=+(await box.getAttribute('placeholder'));assert.ok(std>0);
 assert.equal(await box.inputValue(),'');
 const base=await rate();assert.equal(base.v,std,'no fee set: standard price');await go('consultation-fees');await page.locator('#cf-tbl').waitFor();
 await box.fill('750');
 // a typed fee survives changing the search before saving
 await page.locator('#cf-q').fill('zzz');await page.locator('#cf-tbl',{hasText:'No doctor matches'}).waitFor();
 await page.locator('#cf-q').fill('');
 assert.equal(await box.inputValue(),'750');
 await page.locator('#cf-q').fill('zzz');
 await page.locator('#cf-save').click();
 await page.locator('#toast',{hasText:'1 fee saved'}).waitFor();
 assert.equal((await list('spa_users')).find(u=>u.id==='doctor').conFee,750,'fee saved on the doctor');
 await page.locator('#cf-q').fill('');
 // saving the user elsewhere (Users form, import) without the fee keeps it
 const du=(await list('spa_users')).find(u=>u.id==='doctor');delete du.id;delete du.conFee;
 assert.match(await api('spa_users','doctor',du),/^200/);
 assert.equal((await list('spa_users')).find(u=>u.id==='doctor').conFee,750,'fee kept when another save leaves it out');
 await page.screenshot({path:(process.env.CF_SHOT||'/tmp')+'/1-consultation-fees.png'});
 assert.deepEqual(await rate(),{v:750,g:base.g},'doctor fee used on the bill line, GST from the Consultation procedure');
 await page.screenshot({path:(process.env.CF_SHOT||'/tmp')+'/2-invoice-line.png'});
 // reload keeps it, and the invoice form picks it up
 await go('consultation-fees');
 assert.equal(await row.locator('input[data-cf]').inputValue(),'750');
 // clearing goes back to the standard price
 await row.locator('input[data-cf]').fill('');
 await page.locator('#cf-save').click();
 await page.locator('#toast',{hasText:'1 fee saved'}).waitFor();
 assert.deepEqual(await rate(),base);await go('consultation-fees');
 // negative fee refused
 await row.locator('input[data-cf]').fill('-5');
 await page.locator('#cf-save').click();
 await page.locator('#toast',{hasText:'must be 0 or more'}).waitFor();
 assert.equal((await list('spa_users')).find(u=>u.id==='doctor').conFee,'');
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('consultation fees ok');
})().catch(e=>{console.error(e);process.exit(1)});
