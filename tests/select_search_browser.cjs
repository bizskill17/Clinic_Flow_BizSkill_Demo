const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Long dropdowns work like the Client picker (select-search.js): you type straight into the field and the list
   below narrows; the real <select> keeps the value and still fires change. Short fixed lists (branch, GST rate,
   payment mode, status, gender, role, ...) stay plain dropdowns. */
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
 const plain=async(sel,opt)=>{const el=page.locator(sel).first();if(opt){await page.waitForTimeout(300);if(!await el.count())return}else await el.waitFor({state:'attached'});
  assert.equal(await el.evaluate(e=>!!e.parentNode.querySelector('input.ss-in')||e.classList.contains('ss-sel')),false,sel+' stays a plain dropdown')};

 // Masters › Procedures: "Stock item used per unit" (all pharmacy items) is searchable
 await page.goto(BASE+'/aesthetics/procedures');await ready();
 await page.locator('#sm-add').click();await page.locator('#mf-unitItemId').waitFor({state:'attached'});
 const unit=box(page,'mf-unitItemId');
 await plain('#mf-gst');await plain('#mf-billing');await plain('#mf-status');
 await unit.click();await list.waitFor();
 assert.equal((await items()).length,await page.locator('#mf-unitItemId option').count(),'all options listed');
 await unit.fill('test med');
 assert.deepEqual((await items()).map(t=>t.trim()).filter(t=>/Test Medicine/.test(t)).length,1);
 if(SHOTS)await page.screenshot({path:SHOTS+'/1-procedure-stock-item.png',clip:await page.locator('.modal').boundingBox().then(b=>({x:b.x,y:b.y,width:b.width,height:Math.min(b.height,620)}))});
 let changed=page.evaluate(()=>new Promise(r=>document.querySelector('#mf-unitItemId').addEventListener('change',()=>r(true),{once:true})));
 await unit.press('Enter');
 assert.equal(await changed,true,'change event fired');
 assert.equal(await page.locator('#mf-unitItemId').inputValue(),'item1');
 assert.match(await unit.inputValue(),/Test Medicine/);
 assert.equal(await list.count(),0,'list closed after pick');
 // Escape puts the chosen text back; outside click closes the list, not the pop-up
 await unit.fill('xyz');assert.equal(await page.locator('.ss-list li.none').textContent(),'No matches');
 await unit.press('Escape');assert.match(await unit.inputValue(),/Test Medicine/);
 await unit.fill('abc');await page.locator('.modal h2').first().click();
 assert.equal(await list.count(),0);assert.match(await unit.inputValue(),/Test Medicine/);assert.equal(await page.locator('#modal').isVisible(),true);
 // Page code setting the value updates the field text
 await page.evaluate(()=>{document.querySelector('#mf-unitItemId').value=''});assert.doesNotMatch(await unit.inputValue(),/Test Medicine/);
 await page.locator('#mf-unitItemId').selectOption('item1');assert.match(await unit.inputValue(),/Test Medicine/);
 await page.locator('.modal [data-x], .modal-close').first().click();

 // HR Monthly Sheet: Employee filter is searchable; HR header Branch stays plain
 await page.goto(BASE+'/hr/');await ready();
 await page.getByRole('button',{name:'Monthly Sheet',exact:true}).click();
 const emp=page.locator('#work-hr input.ss-in:not([disabled])').first();
 await emp.waitFor();
 await plain('select[name=reportBranch]');
 await emp.click();await list.waitFor();
 assert.ok((await items()).length>=2,'HR dropdown lists its options');
 await emp.fill('ma');
 if(SHOTS)await page.screenshot({path:SHOTS+'/2-hr-employee.png',clip:{x:0,y:0,width:1440,height:620}});
 await emp.press('Escape');

 // Short fixed lists stay plain
 await page.goto(BASE+'/pharmacy/item-in');await ready();
 await page.locator('#pl-new').click();await page.locator('#pe-form').waitFor();
 await plain('#pl-gst-0');
 await page.goto(BASE+'/aesthetics/expenses');await ready();
 await plain('#ex-fs');await plain('#ex-fd');await plain('[data-branch-select]');
 // The All / Cancelled Status filter on list pages stays plain
 await page.goto(BASE+'/aesthetics/quotations');await ready();
 await plain('#qt-cancel-status');
 if(SHOTS)await page.screenshot({path:SHOTS+'/4-quotations-status-plain.png',clip:{x:0,y:0,width:1440,height:420}});
 await page.goto(BASE+'/aesthetics/consultations');await ready();
 await plain('#cn-cancel-status');
 await page.goto(BASE+'/organization/dashboard');await ready();
 await plain('#branch-dash-filter');
 await page.goto(BASE+'/aesthetics/clients');await ready();
 await plain('#c-br',1);
 await page.locator('#c-add').click();await page.locator('#cf-gender').waitFor({state:'attached'});
 for(const s of ['#cf-gender','#cf-branch','#cf-wa','#cf-obtype'])await plain(s);
 if(SHOTS)await page.screenshot({path:SHOTS+'/3-client-form-plain.png',clip:await page.locator('.modal').boundingBox().then(b=>({x:b.x,y:b.y,width:b.width,height:Math.min(b.height,560)}))});
 await page.locator('.modal [data-x], .modal-close').first().click();
 await page.goto(BASE+'/aesthetics/users');await ready();
 await plain('#sm-f',1);
 await page.locator('#sm-add').click();await page.locator('#mf-role').waitFor({state:'attached'});
 await plain('#mf-role');await plain('#mf-branchIds',1);
 await page.locator('.modal [data-x], .modal-close').first().click();

 // Phone: tap and type
 const m=await login(await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}));
 await m.goto(BASE+'/aesthetics/procedures');await m.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await m.locator('#sm-add').click();await m.locator('#mf-unitItemId').waitFor({state:'attached'});
 const mu=box(m,'mf-unitItemId');
 await mu.tap();await m.locator('.ss-list').waitFor();
 await mu.fill('test');
 await m.locator('.ss-list li[data-i]',{hasText:'Test Medicine'}).tap();
 assert.equal(await m.locator('#mf-unitItemId').inputValue(),'item1');

 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('select search browser ok');
})().catch(e=>{console.error(e);process.exit(1)});
