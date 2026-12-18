const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Real clicks land on the field behind the dropdown (it ignores the pointer), so the test clicks with force.
   Every plain dropdown opens a type-to-search panel (select-search.js) instead of the browser's own list.
   The real <select> keeps the value and still fires change, so pages react exactly as before. */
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
 const panel=page.locator('.ss-panel');
 const q=page.locator('.ss-panel .ss-q');

 // Pharmacy Item In: GST rate on an item line. Typing narrows the list, Enter picks, the line recalculates.
 await page.goto(BASE+'/pharmacy/item-in');await ready();
 await page.locator('#pl-new').click();await page.locator('#pe-form').waitFor();
 const gst=page.locator('#pl-gst-0');
 await gst.click({force:true});
 await panel.waitFor();
 assert.equal(await q.evaluate(el=>document.activeElement===el),true,'search box has focus');
 assert.equal(await page.locator('.ss-panel li[data-i]').count(),await gst.locator('option').count(),'all options listed');
 await q.fill('28');
 assert.deepEqual(await page.locator('.ss-panel li[data-i]').allTextContents(),['28%']);
 if(SHOTS)await page.screenshot({path:SHOTS+'/1-gst-search.png',clip:await page.locator('#pe-form').boundingBox().then(b=>({x:b.x,y:b.y,width:b.width,height:Math.min(b.height,520)}))});
 let changed=page.evaluate(()=>new Promise(r=>document.querySelector('#pl-gst-0').addEventListener('change',()=>r(true),{once:true})));
 await q.press('Enter');
 assert.equal(await changed,true,'change event fired');
 assert.equal(await gst.inputValue(),'28');
 assert.equal(await panel.count(),0,'panel closed after pick');
 assert.equal(await gst.evaluate(el=>document.activeElement===el),true,'focus back on the dropdown');
 // Keyboard: a letter on the focused dropdown opens the panel with that letter typed
 await gst.press('1');
 await panel.waitFor();
 assert.equal(await q.inputValue(),'1');
 assert.deepEqual(await page.locator('.ss-panel li[data-i]').allTextContents(),['12%','18%']);
 await q.press('Escape');
 assert.equal(await panel.count(),0);assert.equal(await gst.inputValue(),'28','Escape keeps the value');

 // Aesthetics Expenses list: Status filter (a list filter, not a form)
 await page.goto(BASE+'/aesthetics/expenses');await ready();
 await page.locator('#ex-fs').click({force:true});await panel.waitFor();
 await q.fill('part');
 await page.locator('.ss-panel li[data-i]',{hasText:'Part paid'}).dispatchEvent('mousedown');
 assert.equal(await page.locator('#ex-fs').inputValue(),'partial');

 // Client form in a pop-up: Gender. Clicking outside closes the panel but not the pop-up; no match message.
 await page.goto(BASE+'/aesthetics/clients');await ready();
 await page.locator('#c-add').click();await page.locator('#cf-gender').waitFor();
 await page.locator('#cf-gender').click({force:true});await panel.waitFor();
 await q.fill('zzz');assert.equal(await page.locator('.ss-panel li.none').textContent(),'No matches');
 await q.fill('fem');
 if(SHOTS)await page.screenshot({path:SHOTS+'/2-client-gender.png',clip:await page.locator('.modal').boundingBox().then(b=>({x:b.x,y:b.y,width:b.width,height:Math.min(b.height,560)}))});
 await page.locator('#cf-name').click();
 assert.equal(await panel.count(),0,'outside click closes the panel');
 assert.equal(await page.locator('#modal').isVisible(),true,'pop-up stays open');
 await page.locator('#cf-gender').click({force:true});await q.fill('fem');await q.press('Enter');
 assert.equal(await page.locator('#cf-gender').inputValue(),'Female');
 // Clicking the open dropdown again closes it
 await page.locator('#cf-gender').click({force:true});await panel.waitFor();await page.locator('#cf-gender').click({force:true});assert.equal(await panel.count(),0);
 await page.locator('.modal [data-x], .modal-close').first().click();

 // HR pages use the same dropdowns (hr.js)
 await page.goto(BASE+'/hr/');await ready();
 await page.getByRole('button',{name:'Monthly Sheet',exact:true}).click();
 const hrSel=page.locator('#work-hr select:not([disabled])').first();
 await hrSel.waitFor();
 await hrSel.click({force:true});await panel.waitFor();
 assert.ok(await page.locator('.ss-panel li[data-i]').count()>=1,'HR dropdown lists its options');
 if(SHOTS)await page.screenshot({path:SHOTS+'/3-hr-filter.png',clip:{x:0,y:0,width:1440,height:620}});
 await q.press('Escape');

 // Plain selectOption (used by other tests and scripts) still works on the real dropdown
 await page.goto(BASE+'/aesthetics/expenses');await ready();
 await page.locator('#ex-fs').selectOption('unpaid');assert.equal(await page.locator('#ex-fs').inputValue(),'unpaid');

 // Phone: a tap opens the search panel too
 const mctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const m=await login(mctx);
 await m.goto(BASE+'/aesthetics/expenses');await m.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await m.locator('#ex-fs').tap({force:true});
 await m.locator('.ss-panel').waitFor();
 await m.locator('.ss-panel .ss-q').fill('can');
 if(SHOTS)await m.screenshot({path:SHOTS+'/4-phone.png'});
 await m.locator('.ss-panel li[data-i]',{hasText:'Cancelled'}).tap();
 assert.equal(await m.locator('#ex-fs').inputValue(),'cancelled');

 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('select search browser ok');
})().catch(e=>{console.error(e);process.exit(1)});
