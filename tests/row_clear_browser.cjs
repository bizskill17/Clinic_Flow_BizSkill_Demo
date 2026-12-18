const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* The × on an item line: with one line it clears the line, with several it removes that line.
   Covers the Pharmacy Item In / Item Issue form and Aesthetics Quotations. */
const BASE='http://127.0.0.1:8099';
const SHOTS=process.env.CF_SHOTS||'';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:1000}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto(BASE);
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 const ready=()=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await ready();
 async function pick(id,text){await page.locator('#'+id).fill(text);await page.locator('li[data-i]',{hasText:text}).first().dispatchEvent('mousedown')}

 // Pharmacy: Item In and Item Issue share one form
 for(const path of ['item-in','item-issue']){
  await page.goto(BASE+'/pharmacy/'+path);await ready();
  await page.locator('#pl-new').click();await page.locator('#pe-form').waitFor();
  const del=page.locator('.pl-del');
  assert.equal(await del.count(),1);
  assert.equal(await del.isDisabled(),false,path+': × works on the only line');
  assert.equal(await del.getAttribute('title'),'Clear this line');
  await pick('pl-item-0','Test Medicine');
  await page.locator('#pl-qty-0').fill('3');
  if(SHOTS&&path==='item-in')await page.locator('#pe-form').screenshot({path:SHOTS+'/1-item-in-before.png'});
  await del.click();
  assert.equal(await page.locator('#pl-item-0').inputValue(),'',path+': only line cleared');
  assert.equal(await page.locator('.pl-del').count(),1);
  if(SHOTS&&path==='item-in')await page.locator('#pe-form').screenshot({path:SHOTS+'/2-item-in-cleared.png'});
  await pick('pl-item-0','Test Medicine');
  await page.locator('#pe-add').click();
  assert.equal(await page.locator('.pl-del').count(),2);
  assert.equal(await page.locator('.pl-del').first().getAttribute('title'),'Remove this line');
  await page.locator('.pl-del').nth(1).click();
  assert.equal(await page.locator('.pl-del').count(),1,path+': second line removed');
  assert.match(await page.locator('#pl-item-0').inputValue(),/Test Medicine/);
 }

 // Aesthetics Quotations
 await page.goto(BASE+'/aesthetics/quotations');await ready();
 await page.locator('#qt-new').click();await page.locator('#qf-lines').waitFor();
 const qdel=page.locator('.ql-del');
 assert.equal(await qdel.count(),1);
 assert.equal(await qdel.isDisabled(),false,'quotation: × works on the only line');
 await pick('ql-proc-0','Shared procedure');
 assert.match(await page.locator('#ql-proc-0').inputValue(),/Shared procedure/);
 await qdel.click();
 assert.equal(await page.locator('#ql-proc-0').inputValue(),'','quotation: only line cleared');
 if(SHOTS)await page.locator('#qf-lines').screenshot({path:SHOTS+'/3-quotation-cleared.png'});
 await pick('ql-proc-0','Shared procedure');
 await page.locator('#qf-add').click();
 assert.equal(await page.locator('.ql-del').count(),2);
 await page.locator('.ql-del').nth(1).click();
 assert.equal(await page.locator('.ql-del').count(),1,'quotation: second line removed');
 assert.match(await page.locator('#ql-proc-0').inputValue(),/Shared procedure/);

 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('Row × clear checks passed');
})().catch(e=>{console.error(e);process.exit(1)});
