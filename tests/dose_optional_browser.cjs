const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Dose is optional on a consultation's medicines; Duration is still required */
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
 async function api(c,id,data){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'collection',collection:a.c,id:a.id,data:a.data})});return r.status+' '+await r.text()},{c,id,data})}
 const ok=async(c,id,data)=>{const r=await api(c,id,data);assert.match(r,/^200/,r)};
 await ok('spa_clients','dose-client',{name:'Dose Client',phone:'9000000088'});
 await ok('ph_items','dose-med',{name:'Dose Cream',unit:'Tube',gst:12,status:'Active'});
 await ok('ae_appointments','dose-appt',{no:'APT-901',seq:901,date:'2026-12-21',from:'10:00',to:'10:30',clientId:'dose-client',clientName:'Dose Client',status:'Booked',createdAt:'2026-12-21T04:00:00.000Z'});
 await page.goto('http://127.0.0.1:8099/aesthetics/consultations');await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.locator('#cn-new').click();
 await page.locator('#cf-client-host input').fill('Dose Client');await page.locator('li[data-i]',{hasText:'Dose Client'}).first().dispatchEvent('mousedown');
 await page.locator('#cf-appt').selectOption('dose-appt');
 assert.doesNotMatch(await page.locator('label[for="cm-dose-0"]').innerText(),/\*/,'Dose has no required star');
 await page.locator('#cm-item-0').fill('Dose Cream');await page.locator('li[data-i]',{hasText:'Dose Cream'}).first().dispatchEvent('mousedown');
 await page.locator('#cf [type=submit], #cf-err ~ .form-actions [type=submit]').first().click();
 assert.match(await page.locator('#cf-err').innerText(),/Enter the duration for Dose Cream/,'duration still required');
 await page.locator('#cm-dur-0').fill('5 days');
 await page.locator('#cf-err ~ .form-actions [type=submit]').click();
 await page.locator('#toast',{hasText:/saved/i}).waitFor();
 const boot=await page.evaluate(async()=>{const r=await fetch('/api/index.php?action=bootstrap',{headers:{'X-Clinic-Branch':'main'}});return r.json()});
 const find=o=>{if(!o||typeof o!=='object')return null;if(o.apptId==='dose-appt'&&o.meds)return o;for(const v of Object.values(o)){const f=find(v);if(f)return f}return null};
 const saved=find(boot);assert.ok(saved,'consultation saved');
 assert.equal(saved.meds.length,1);assert.equal(saved.meds[0].dose,'');assert.equal(saved.meds[0].duration,'5 days');
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('dose optional ok');
})().catch(e=>{console.error(e);process.exit(1)});
