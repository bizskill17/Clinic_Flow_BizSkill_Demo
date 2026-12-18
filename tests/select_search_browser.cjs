const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Every plain dropdown works like the Client picker (select-search.js): you type straight into the field
   and the list below narrows. The real <select> keeps the value and still fires change. */
const BASE='http://127.0.0.1:8099';
const SHOTS=process.env.CF_SHOTS||'';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 async function login(ctx){
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',route=>route.abort());
  await page.goto(BASE);
  await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.locator('#auth-overlay').waitFor({state:'detached'});
  await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
  return page;
 }
 const page=await login(await browser.newContext({viewport:{width:1440,height:1000}}));
 const ready=()=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 const box=(p,id)=>p.locator('#'+id+' ~ input.ss-in');
 const list=page.locator('.ss-list');
 const items=()=>page.locator('.ss-list li[data-i]').allTextContents();

 // Pharmacy Item In: GST rate on an item line. The field shows the chosen rate; typing in it narrows the list.
 await page.goto(BASE+'/pharmacy/item-in');await ready();
 await page.locator('#pl-new').click();await page.locator('#pe-form').waitFor();
 const gst=box(page,'pl-gst-0');
 assert.equal(await gst.inputValue(),'12%','field shows the selected option');
 assert.equal(await page.locator('.ss-panel').count(),0,'no separate search box');
 await gst.click();
 await list.waitFor();
 assert.equal((await items()).length,await page.locator('#pl-gst-0 option').count(),'all options listed');
 await gst.pressSequentially('2');
 assert.deepEqual(await items(),['12%','28%']);
 await gst.pressSequentially('8');
 assert.deepEqual(await items(),['28%']);
 if(SHOTS)await page.screenshot({path:SHOTS+'/1-gst-typed.png',clip:await page.locator('#pe-form').boundingBox().then(b=>({x:b.x,y:b.y,width:b.width,height:Math.min(b.height,520)}))});
 let changed=page.evaluate(()=>new Promise(r=>document.querySelector('#pl-gst-0').addEventListener('change',()=>r(true),{once:true})));
 await gst.press('Enter');
 assert.equal(await changed,true,'change event fired');
 assert.equal(await page.locator('#pl-gst-0').inputValue(),'28');
 assert.equal(await gst.inputValue(),'28%');
 assert.equal(await list.count(),0,'list closed after pick');
 // Escape puts the chosen text back
 await gst.fill('xyz');assert.equal(await page.locator('.ss-list li.none').textContent(),'No matches');
 await gst.press('Escape');assert.equal(await gst.inputValue(),'28%');assert.equal(await page.locator('#pl-gst-0').inputValue(),'28');

 // Aesthetics Expenses list: Status filter
 await page.goto(BASE+'/aesthetics/expenses');await ready();
 const fs=box(page,'ex-fs');
 await fs.click();await list.waitFor();await fs.fill('part');
 await page.locator('.ss-list li[data-i]',{hasText:'Part paid'}).dispatchEvent('mousedown');
 assert.equal(await page.locator('#ex-fs').inputValue(),'partial');assert.equal(await fs.inputValue(),'Part paid');
 // Page code setting the value (and selectOption in tests) updates the field text
 await page.locator('#ex-fs').selectOption('unpaid');assert.equal(await fs.inputValue(),'Unpaid');
 await page.evaluate(()=>{document.querySelector('#ex-fs').value=''});assert.equal(await fs.inputValue(),'All');

 // Client form pop-up: Gender. Clicking outside closes the list, not the pop-up. Label click goes to the field.
 await page.goto(BASE+'/aesthetics/clients');await ready();
 await page.locator('#c-add').click();await page.locator('#cf-gender').waitFor({state:'attached'});
 const g=box(page,'cf-gender');
 assert.equal(await g.inputValue(),'Not specified');
 await page.locator('label[for=cf-gender]').click();
 assert.equal(await g.evaluate(el=>document.activeElement===el),true,'label focuses the field');
 await list.waitFor();
 await g.fill('fem');
 if(SHOTS)await page.screenshot({path:SHOTS+'/2-client-gender.png',clip:await page.locator('.modal').boundingBox().then(b=>({x:b.x,y:b.y,width:b.width,height:Math.min(b.height,560)}))});
 await page.locator('#cf-name').click();
 assert.equal(await list.count(),0,'outside click closes the list');
 assert.equal(await g.inputValue(),'Not specified','unfinished typing is undone');
 assert.equal(await page.locator('#modal').isVisible(),true,'pop-up stays open');
 await g.click();await g.fill('fem');await g.press('Enter');
 assert.equal(await page.locator('#cf-gender').inputValue(),'Female');
 // Tab moves to the next field
 await g.press('Tab');assert.equal(await g.evaluate(el=>document.activeElement!==el),true);
 await page.locator('.modal [data-x], .modal-close').first().click();

 // HR pages use the same dropdowns (hr.js)
 await page.goto(BASE+'/hr/');await ready();
 await page.getByRole('button',{name:'Monthly Sheet',exact:true}).click();
 const hrIn=page.locator('#work-hr input.ss-in:not([disabled])').first();
 await hrIn.waitFor();
 await hrIn.click();await list.waitFor();
 assert.ok((await items()).length>=2,'HR dropdown lists its options');
 await hrIn.fill('ma');
 if(SHOTS)await page.screenshot({path:SHOTS+'/3-hr-filter.png',clip:{x:0,y:0,width:1440,height:620}});
 await hrIn.press('Escape');

 // Disabled dropdowns stay disabled
 assert.equal(await page.locator('input.ss-in[disabled]').evaluateAll(els=>els.every(e=>e.parentNode.querySelector('select').disabled)),true);

 // Phone: tap and type
 const m=await login(await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}));
 await m.goto(BASE+'/aesthetics/expenses');await m.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 const mf=box(m,'ex-fs');
 await mf.tap();await m.locator('.ss-list').waitFor();
 await mf.fill('can');
 if(SHOTS)await m.screenshot({path:SHOTS+'/4-phone.png'});
 await m.locator('.ss-list li[data-i]',{hasText:'Cancelled'}).tap();
 assert.equal(await m.locator('#ex-fs').inputValue(),'cancelled');

 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('select search browser ok');
})().catch(e=>{console.error(e);process.exit(1)});
