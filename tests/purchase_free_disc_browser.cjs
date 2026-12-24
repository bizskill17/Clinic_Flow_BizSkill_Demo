const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Pharmacy purchase: free qty adds to stock but not to the bill; discount % lowers the taxable value and GST */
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
 await page.goto('http://127.0.0.1:8099/pharmacy/item-in');
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 async function pick(id,text){await page.locator('#'+id).fill(text);await page.locator('li[data-i]',{hasText:text}).first().dispatchEvent('mousedown')}
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},col)}
 async function newEntry(path){await page.goto('http://127.0.0.1:8099/pharmacy/'+path);await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));await page.locator('#pl-new').click();await page.locator('#pe-form').waitFor()}
 const inStock=async()=>+(await page.locator('.line-top .ro-field').first().textContent());
 await newEntry('item-in');
 await pick('pe-sup','Test Supplier');
 await pick('pl-item-0','Test Medicine');
 const before=await inStock();
 // HSN defaults from the item master and can be changed for this bill
 assert.equal(await page.locator('#pl-hsn-0').inputValue(),'3004');
 await page.locator('#pl-hsn-0').fill('3004ab9099');
 assert.equal(await page.locator('#pl-hsn-0').inputValue(),'30049099');
 await page.locator('#pl-bno-0').fill('B2412-7');
 await page.locator('#pl-qty-0').fill('10');
 await page.locator('#pl-free-0').fill('1');
 await page.locator('#pl-rate-0').fill('100');
 await page.locator('#pl-mrp-0').fill('150');
 await page.locator('#pl-gst-0').selectOption('12');
 await page.locator('#pl-pct-0').fill('10');
 // 10 x 100 = 1000, 10% discount = 100, taxable 900, GST 12% = 108, total 1008
 assert.equal((await page.locator('.pl-disc').textContent()).replace(/[^\d.]/g,''),'100.00');
 assert.equal((await page.locator('.pl-tx').textContent()).replace(/[^\d.]/g,''),'900.00');
 assert.equal(await page.locator('#pl-amt-0').inputValue(),'1008.00');
 const note=await page.locator('.pl-cost').textContent();
 assert.match(note,/Stock in: 11 \(10 billed \+ 1 free\)/);
 assert.match(note,/81\.82/); // 900 / 11
 const tot=await page.locator('#pe-totals').textContent();
 assert.match(tot,/Discount/);assert.match(tot,/1,008/);
 if(process.env.CF_SHOTS){await page.locator('#pe-form').screenshot({path:process.env.CF_SHOTS+'/1-purchase-entry.png'})}
 await page.locator('#pl-hsn-0').fill('12');
 await page.locator('#pe-form [type=submit]').click();
 assert.match(await page.locator('#pe-err').textContent(),/HSN code for Test Medicine should be 4 to 8 digits/);
 await page.locator('#pl-hsn-0').fill('30049099');
 // free qty must be whole
 await page.locator('#pl-free-0').fill('1.5');
 await page.locator('#pe-form [type=submit]').click();
 assert.match(await page.locator('#pe-err').textContent(),/Free qty for Test Medicine must be a whole number/);
 await page.locator('#pl-free-0').fill('1');
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Purchase'}).waitFor();
 if(process.env.CF_SHOTS){await page.locator('.modal').first().screenshot({path:process.env.CF_SHOTS+'/2-purchase-saved.png'})}
 const pm=(await list('ph_moves')).find(m=>m.type==='Purchase'&&m.supplierId==='supplier1'&&(m.lines||[]).some(x=>x.itemId==='item1'&&+x.freeQty===1));
 assert.ok(pm,'purchase saved');
 const l=pm.lines[0];
 assert.equal(l.hsn,'30049099');assert.equal(l.batchNo,'B2412-7');assert.equal(+l.qty,10);assert.equal(+l.freeQty,1);assert.equal(+l.discPct,10);assert.equal(+l.disc,100);
 assert.equal(+l.taxable,900);assert.equal(+l.tax,108);assert.equal(+l.cost,81.82);
 assert.equal(+pm.subtotal,1000);assert.equal(+pm.discount,100);assert.equal(+pm.taxable,900);assert.equal(+pm.tax,108);assert.equal(+pm.total,1008);
 // editing keeps free qty and discount
 await page.locator('.modal [data-edit]').click();
 await page.locator('#pe-form').waitFor();
 assert.equal(await page.locator('#pl-free-0').inputValue(),'1');
 assert.equal(await page.locator('#pl-pct-0').inputValue(),'10');
 assert.equal(await page.locator('#pl-hsn-0').inputValue(),'30049099');
 assert.equal(await page.locator('#pl-bno-0').inputValue(),'B2412-7');
 // stock goes up by billed + free; next purchase still starts from the supplier rate
 await newEntry('item-in');
 await pick('pl-item-0','Test Medicine');
 assert.equal(await inStock(),before+11);
 assert.equal(await page.locator('#pl-rate-0').inputValue(),'100');
 // issues are costed at the cost per unit after discount and free units
 await newEntry('item-issue');
 await page.locator('[data-type="Expiry"]').click();
 await pick('pl-item-0','Test Medicine');
 assert.match(await page.locator('.line-nums .ro-box').first().textContent(),/81\.82/);
 // lines on the Sale page (Sale, Expiry, Damage, Aesthetics Issue) also have Batch no before HSN code
 const il=await page.locator('.line-top label').allTextContents();
 assert.ok(il.indexOf('Batch no')>=0&&il.indexOf('Batch no')<il.indexOf('HSN code'),'Batch no before HSN on issue');
 assert.equal(await page.locator('#pl-hsn-0').inputValue(),'3004');
 await page.locator('#pl-bno-0').fill('EX-9');
 if(process.env.CF_SHOTS){await page.locator('#pe-form').screenshot({path:process.env.CF_SHOTS+'/5-expiry-entry.png'})}
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Expiry'}).waitFor();
 const ex=(await list('ph_moves')).find(m=>m.type==='Expiry'&&(m.lines||[]).some(x=>x.batchNo==='EX-9'));
 assert.ok(ex,'expiry saved with batch no');assert.equal(ex.lines[0].hsn,'3004');
 for(const ty of ['Sale','Damage','Aesthetics Issue']){await newEntry('item-issue');await page.locator('[data-type="'+ty+'"]').click();await pick('pl-item-0','Test Medicine');assert.equal(await page.locator('#pl-bno-0').count(),1,ty);assert.equal(await page.locator('#pl-hsn-0').inputValue(),'3004',ty);if(ty==='Sale'&&process.env.CF_SHOTS){await page.locator('#pe-form').screenshot({path:process.env.CF_SHOTS+'/6-sale-entry.png'})}}
 // sales return form has Batch no before HSN code too
 await newEntry('item-in');
 await page.locator('[data-type="Return"]').click();
 await pick('pe-client','Test Client');
 await pick('pl-item-0','Test Medicine');
 const labels=await page.locator('.line-top label').allTextContents();
 assert.ok(labels.indexOf('Batch no')>=0&&labels.indexOf('Batch no')<labels.indexOf('HSN code'),'Batch no before HSN on return');
 assert.equal(await page.locator('#pl-hsn-0').inputValue(),'3004');
 await page.locator('#pl-bno-0').fill('RB-55');
 await page.locator('#pl-rate-0').fill('50');
 if(process.env.CF_SHOTS){await page.locator('#pe-form').screenshot({path:process.env.CF_SHOTS+'/4-return-entry.png'})}
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Return'}).waitFor();
 const rt=(await list('ph_moves')).find(m=>m.type==='Return'&&(m.lines||[]).some(x=>x.batchNo==='RB-55'));
 assert.ok(rt,'return saved with batch no');assert.equal(rt.lines[0].hsn,'3004');
 // item-wise list shows the free qty column
 await page.goto('http://127.0.0.1:8099/pharmacy/item-in');
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.locator('[data-phview="items"]').click();
 const head=await page.locator('#body thead').textContent();
 assert.match(head,/Free qty/);assert.match(head,/HSN/);assert.match(head,/Batch no/);assert.match(await page.locator('#body tbody').textContent(),/B2412-7/);assert.match(await page.locator('#body tbody').textContent(),/30049099/);assert.match(head,/Discount %/);
 if(process.env.CF_SHOTS){await page.locator('#body').screenshot({path:process.env.CF_SHOTS+'/3-item-in-items-view.png'})}
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('purchase free qty / discount browser test passed');
})().catch(e=>{console.error(e);process.exit(1)});
