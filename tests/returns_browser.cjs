const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Pharmacy sales return: rate, discount and GST come from the sale bill, so a return can't be worth more than was paid */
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
 async function pick(id,text){await page.locator('#'+id).fill(text);await page.locator('li[data-i]',{hasText:text}).first().dispatchEvent('mousedown')}
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},col)}
 async function newEntry(path,type){await page.goto('http://127.0.0.1:8099/pharmacy/'+path);await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));await page.locator('#pl-new').click();await page.locator('#pe-form').waitFor();if(type)await page.locator('[data-type="'+type+'"]').click()}
 const amt=async()=>+(await page.locator('#pl-amt-0').inputValue());
 // sale: 1 x 124.70 + 18% GST = 147.15
 await newEntry('item-issue','Sale');
 await pick('pe-client','Test Client');
 await pick('pl-item-0','Test Medicine');
 await page.locator('#pl-gst-0').selectOption('18');
 await page.locator('#pl-rate-0').fill('124.70');
 assert.equal(await amt(),147.15);
 await page.locator('#pe-round').uncheck();
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Sale'}).waitFor();
 const sale=(await list('ph_moves')).find(m=>m.type==='Sale'&&+m.total===147.15);
 assert.ok(sale,'sale saved');
 // return against that bill: line filled from the bill, price locked
 await newEntry('item-in','Return');
 await pick('pe-client','Test Client');
 await page.locator('#pe-sale').selectOption(sale.id);
 assert.equal(await page.locator('#pl-rate-0').inputValue(),'124.7');
 assert.equal(await page.locator('#pl-qty-0').inputValue(),'1');
 assert.equal(await amt(),147.15);
 assert.equal(await page.locator('#pl-rate-0').isDisabled(),true);
 assert.equal(await page.locator('#pl-gst-0').isDisabled(),true);
 assert.match(await page.locator('.pl-src').textContent(),new RegExp(sale.no));
 if(process.env.CF_SHOTS){await page.locator('#pe-form').screenshot({path:process.env.CF_SHOTS+'/1-return-against-bill.png'})}
 await page.locator('#pl-qty-0').fill('2');
 await page.locator('#pe-form [type=submit]').click();
 assert.match(await page.locator('#pe-err').textContent(),/Only 1 of Test Medicine can be returned against/);
 await page.locator('#pl-qty-0').fill('1');
 await page.locator('#pe-round').uncheck();
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Return'}).waitFor();
 const ret=(await list('ph_moves')).find(m=>m.type==='Return'&&m.saleId===sale.id);
 assert.equal(+ret.total,147.15,'return equals what was paid');
 // a second return against the same bill is refused
 await newEntry('item-in','Return');
 await pick('pe-client','Test Client');
 await page.locator('#pe-sale').selectOption(sale.id);
 await pick('pl-item-0','Test Medicine');
 await page.locator('#pe-form [type=submit]').click();
 assert.match(await page.locator('#pe-err').textContent(),/already returned/);
 // not linked to a bill: still takes the client's latest sale price for that item
 await newEntry('item-in','Return');
 await pick('pe-client','Test Client');
 await pick('pl-item-0','Test Medicine');
 assert.equal(await page.locator('#pl-rate-0').inputValue(),'124.7');
 assert.equal(await amt(),147.15);
 if(process.env.CF_SHOTS){await page.locator('#pe-form').screenshot({path:process.env.CF_SHOTS+'/2-return-not-linked.png'})}
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('returns browser test passed');
})().catch(e=>{console.error(e);process.exit(1)});
