const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Consultation follow-up rule, per client and doctor: first visit full fee, repeats up to 3 months later free,
   after 3 months 50%, and from 1 year after the full-fee visit full again (cycle restarts) */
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
 const ok=async(c,id,data)=>{const r=await api(c,id,data);assert.match(r,/^200/,r)};
 await ok('spa_clients','fu-client',{name:'Follow Up Client',phone:'9000000077'});
 await ok('spa_users','fu-doc',{name:'Dr Follow',userId:'drfollow',role:'Consultant/Doctor',status:'Active',branchIds:['main'],password:'Follow-Test-123',conFee:1000});
 await ok('spa_users','fu-doc2',{name:'Dr Other',userId:'drother',role:'Consultant/Doctor',status:'Active',branchIds:['main'],password:'Follow-Test-123',conFee:800});
 const visits=[['fu1','2026-01-10','fu-doc'],['fu2','2026-04-10','fu-doc'],['fu3','2026-04-11','fu-doc'],['fu4','2026-02-01','fu-doc2'],['fu5','2027-01-10','fu-doc'],['fu6','2026-08-01','fu-doc'],['fu8','2027-02-01','fu-doc']];
 let n=100;
 for(const [id,date,doc] of visits) await ok('ae_consultations',id,{no:'CON-'+(++n),seq:n,date,clientId:'fu-client',clientName:'Follow Up Client',staffIds:[doc],doctor:doc==='fu-doc'?'Dr Follow':'Dr Other',status:'Complete',createdAt:date+'T10:00:00.000Z'});
 async function line(id){
  await go('invoices');await page.locator('#ai-new').click();
  await page.locator('#af-client').fill('Follow Up Client');await page.locator('li[data-i]',{hasText:'Follow Up Client'}).first().dispatchEvent('mousedown');
  await page.locator('[data-pcon="'+id+'"]').click();
  const row=page.locator('#af-lines .al-rate').first();
  return {rate:+(await row.inputValue()),pct:+(await page.locator('#af-lines .al-pct').first().inputValue()),text:await page.locator('#af-lines').innerText()};
 }
 const expect={fu1:[1000,0],fu2:[1000,100],fu3:[1000,50],fu4:[800,0],fu6:[1000,50],fu5:[1000,0],fu8:[1000,100]};
 for(const [id,[rate,pct]] of Object.entries(expect)){
  const l=await line(id);
  assert.equal(l.rate,rate,id+' rate');assert.equal(l.pct,pct,id+' discount %');
  if(pct===100)assert.match(l.text,/Follow-up of \S+: free/);
  if(pct===50)assert.match(l.text,/Follow-up of \S+: 50%/);
  if(id==='fu3'&&process.env.CF_SHOT)await page.locator('#af-lines').screenshot({path:process.env.CF_SHOT+'/3-follow-up-50.png'});
  if(id==='fu2'&&process.env.CF_SHOT)await page.locator('#af-lines').screenshot({path:process.env.CF_SHOT+'/4-follow-up-free.png'});
 }
 // a free follow-up can be billed (₹0 invoice) so it leaves Pending Billing
 await line('fu2');
 await page.locator('#ai-form [type=submit]').click();
 await page.locator('#toast',{hasText:'saved'}).waitFor();
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('consultation follow-up ok');
})().catch(e=>{console.error(e);process.exit(1)});
