const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* HR > Settings > Branch Location, and the marks it puts on punches in HR > Attendance (PKJ, 2 Jan 2027). */
const SHOTS=process.env.CF_SHOTS||'',BASE='http://127.0.0.1:8099';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const context=await browser.newContext({viewport:{width:1440,height:760},geolocation:{latitude:26,longitude:91,accuracy:12},permissions:['geolocation']});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.route('https://**/*',r=>r.abort());await page.goto(BASE);
 const shot=async n=>{if(SHOTS)await page.screenshot({path:SHOTS+'/'+n+'.png'})};
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('#auth-overlay').waitFor({state:'detached'});
 const api=(branch,data)=>page.evaluate(async([branch,data])=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':branch},body:JSON.stringify({action:'hr',...data})});return [r.status,await r.json()]},[branch,data]);
 for(const b of ['main','north'])assert.equal((await api('main',{op:'save',kind:'settings',data:{locationBranchId:b,lat:'',lng:'',radius:200}}))[0],200);
 for(const a of (await api('main',{op:'state'}))[1].data.attendance)await api('main',{op:'deleteAttendance',id:a.id});
 await page.goto(BASE+'/hr/branch-location');const main=page.locator('#work-hr tbody tr').filter({hasText:'Not set'}).first();await main.waitFor();
 assert.equal(await page.locator('#work-hr h1').innerText(),'Branch Location');assert.deepEqual(await page.locator('#work-hr th').allTextContents(),['Action','Branch','Location','Allowed Distance']);
 // Use My Location fills the numbers and warns when the GPS is weak
 await page.locator('#work-hr [data-hr=location][data-id=main]').click();const note=page.locator('[data-location-note]');
 await context.setGeolocation({latitude:26,longitude:91,accuracy:3000});await page.getByRole('button',{name:'Use My Location',exact:true}).click();await note.filter({hasText:'3.0 km'}).waitFor();
 await context.setGeolocation({latitude:26,longitude:91,accuracy:12});await page.getByRole('button',{name:'Use My Location',exact:true}).click();await note.filter({hasText:'12 m'}).waitFor();
 assert.equal(await page.locator('#hr-form [name=lat]').inputValue(),'26.000000');assert.equal(await page.locator('#hr-form [name=radius]').inputValue(),'200');await shot('2-set-location');
 await page.locator('#hr-form [type=submit]').click();const row=page.locator('#work-hr tr').filter({has:page.locator('[data-hr=location][data-id=main]')});await row.filter({hasText:'200 metres'}).waitFor();
 assert.match(await row.innerText(),/^Edit\s/);assert.equal(await page.locator('#work-hr .hr-place-none').count(),await page.locator('#work-hr tbody tr').count()-1);await shot('1-branch-location');
 // punches by three people
 const post=(cookie,branch,data)=>fetch(BASE+'/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':branch,Cookie:cookie},body:JSON.stringify(data)});
 const staff=async(user,branch,punches)=>{const cookie=(await post('',branch,{action:'login',userId:user,password:'ClinicTest-Only-123'})).headers.get('set-cookie').split(';')[0];for(const [type,lat] of punches){const r=await post(cookie,branch,{action:'hr',op:'punch',type,location:{lat,lng:91,accuracy:10}});assert.equal(r.status,200,await r.text())}};
 await staff('pharmacy','main',[['in',26.0005],['out',26.0003]]);await staff('doctor','main',[['in',26.0126],['out',26.0002]]);await staff('northpharmacy','north',[['in',30]]);
 await page.goto(BASE+'/hr/attendance');const cells=async user=>{const r=page.locator('#work-hr tbody tr').filter({has:page.locator('[data-hr=sheetDay][data-id^="'+user+'|"]')});await r.waitFor();return [await r.locator('[data-label="In Location"]').innerText(),await r.locator('[data-label="Out Location"]').innerText()]};
 assert.deepEqual(await cells('pharmacy'),['At branch','At branch']);assert.deepEqual(await cells('doctor'),['Outside branch · 1.4 km','At branch']);assert.deepEqual(await cells('northpharmacy'),['Not checked','—']);await shot('3-attendance');
 await page.locator('#work-hr .hr-icon-action[data-hr=sheetDay][data-id^="doctor|"]').click();await page.locator('#modal').getByText('Outside branch · 1.4 km').waitFor();
 await page.setViewportSize({width:390,height:800});await page.goto(BASE+'/hr/branch-location');await page.locator('#work-hr tbody tr').first().waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.deepEqual(errors,[]);await browser.close();console.log('branch location ok');
})().catch(e=>{console.error(e);process.exit(1)});
