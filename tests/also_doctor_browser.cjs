const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* "Also a doctor": a Super Admin who also sees patients shows up in doctor lists and Consultation Fees, keeping Admin access */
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
 const shot=n=>page.screenshot({path:(process.env.CF_SHOT||'/tmp')+'/'+n});
 async function go(route){await page.goto('http://127.0.0.1:8099/aesthetics/'+route);await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'))}
 async function api(c,id,data){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'collection',collection:a.c,id:a.id,data:a.data})});return r.status+' '+await r.text()},{c,id,data})}
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},col)}
 await go('users');
 await page.locator('#sm-add').click();await page.locator('#mf-role').waitFor({state:'attached'});
 await page.locator('#mf-name').fill('Dr Test Admin Doctor');await page.locator('#mf-userId').fill('admindoc');await page.locator('#mf-password').fill('AdminDoc-Only-123');
 const tick=page.locator('#mfw-alsoDoctor');
 await page.locator('#mf-role').selectOption('Consultant/Doctor');assert.ok(await tick.isHidden(),'no tick for a doctor role');
 await page.locator('#mf-role').selectOption('Therapist');assert.ok(await tick.isHidden(),'no tick for a therapist');
 await page.locator('#mf-role').selectOption('Admin');assert.ok(await tick.isVisible(),'tick shown for Super Admin');
 await page.locator('#mf-alsoDoctor').check();
 await page.locator('#mf-branchIds').selectOption('main');
 await shot('1-user-form.png');
 await page.locator('#mf button[type=submit]').click();await page.locator('#modal').waitFor({state:'hidden'});
 let u=(await list('spa_users')).find(x=>x.userId==='admindoc');
 assert.equal(u.role,'Admin');assert.equal(u.alsoDoctor,true);
 const row=page.locator('tr',{hasText:'Dr Test Admin Doctor'});
 await row.waitFor();assert.match(await row.innerText(),/Super Admin \+ Doctor/);
 await shot('2-users-list.png');
 // a save that leaves the field out (Users import) keeps it
 const raw=Object.assign({},u);delete raw.id;delete raw.alsoDoctor;
 assert.match(await api('spa_users',u.id,raw),/^200/);
 assert.equal((await list('spa_users')).find(x=>x.id===u.id).alsoDoctor,true,'kept when left out');
 // doctor pickers and Consultation Fees list her; a plain Super Admin stays out
 await go('consultation-fees');await page.locator('#cf-tbl').waitFor();
 assert.equal(await page.locator('#cf-tbl tbody tr',{hasText:'Dr Test Admin Doctor'}).count(),1,'listed on Consultation Fees');
 await page.locator('#cf-tbl tbody tr',{hasText:'Dr Test Admin Doctor'}).locator('input[data-cf]').fill('1200');
 await page.locator('#cf-save').click();await page.locator('#toast',{hasText:'1 fee saved'}).waitFor();
 await shot('3-consultation-fees.png');
 u=(await list('spa_users')).find(x=>x.id===u.id);assert.equal(u.conFee,1200);assert.equal(u.alsoDoctor,true);assert.equal(u.role,'Admin');
 // appointment Doctor picker
 async function apDoctors(){
  await go('appointments');await page.locator('#ap-new').click();
  await page.keyboard.press('Escape').catch(()=>{});await page.locator('#apf-staff').focus();await page.locator('#apf-staff').fill('');await page.locator('#apf-staff').press('ArrowDown');
  const names=await page.locator('#apf-staff-host li[data-i]').allInnerTexts();
  return names.map(t=>t.split('\n')[0].trim()).join('|');
 }
 const docs=await apDoctors();
 assert.match(docs,/Dr Test Admin Doctor/,'in the appointment doctor picker');
 await page.locator('#apf-staff').fill('Test Admin');await shot('4-appointment-doctor.png');
 assert.ok(!docs.split('|').includes('admin'),'a Super Admin without the tick is not a doctor: '+docs);
 // editing back to a doctor role or unticking clears it
 await go('users');await page.locator('tr',{hasText:'Dr Test Admin Doctor'}).getByRole('button',{name:'Edit',exact:true}).click();
 await page.locator('#mf-role').waitFor({state:'attached'});assert.ok(await page.locator('#mf-alsoDoctor').isChecked(),'tick kept on edit');
 await page.locator('#mf-alsoDoctor').uncheck();await page.locator('#mf button[type=submit]').click();await page.locator('#modal').waitFor({state:'hidden'});
 u=(await list('spa_users')).find(x=>x.id===u.id);assert.equal(u.alsoDoctor,false);assert.equal(u.conFee,1200,'fee kept');
 assert.doesNotMatch(await apDoctors(),/Dr Test Admin Doctor/,'unticked: not a doctor');
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('also a doctor ok');
})().catch(e=>{console.error(e);process.exit(1)});
