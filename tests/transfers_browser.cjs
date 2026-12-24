const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Pharmacy stock transfers: same GSTIN = transfer note (no GST), different GSTIN = tax invoice (IGST / CGST+SGST),
   receiving branch accepts as Transfer In or as a Purchase from the sending branch; refuse and cancel give stock back. */
const SHOTS=process.env.CF_SHOTS||'';
const BASE='http://127.0.0.1:8099';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:1000}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 if(process.env.CF_JSPDF)await page.route('**/jspdf.umd.min.js',route=>route.fulfill({path:process.env.CF_JSPDF,contentType:'application/javascript'}));
 await page.goto(BASE);
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 const shot=async name=>{if(SHOTS)await page.screenshot({path:SHOTS+'/'+name+'.png'})};
 async function api(body,branch){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':a.branch},body:JSON.stringify(a.body)});const x=await r.json();return r.ok?x:{error:x.error||'ERR'}},{body,branch})}
 async function list(col,branch){return page.evaluate(async a=>{const r=await fetch('/api/index.php?collection='+a.col,{headers:{'X-Clinic-Branch':a.branch}});return (await r.json()).records},{col,branch})}
 async function inBranch(b,route){await page.evaluate(b=>sessionStorage.setItem('clinicBranch:admin',b),b);await page.goto(BASE+'/pharmacy/'+route);await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));await page.waitForFunction(()=>document.querySelector('#body')&&!/Loading/.test(document.querySelector('#body').textContent))}
 async function stockOf(b,item){const it=(await list('ph_items',b)).find(x=>x.id===item);let q=+it.openingQty||0;for(const m of await list('ph_moves',b)){if(m.cancelled)continue;const inn=['Purchase','Return','Transfer In'].includes(m.type);for(const l of m.lines||[])if(l.itemId===item)q+=(inn?1:-1)*l.qty}return q}
 const VCOLS=['spa_invoices','spa_receipts','ph_receipts','ph_moves','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','dept_usage','spa_memberships','spa_redemptions','ph_supplier_payments','spa_mships','exp_expenses','exp_vendor_payments','ae_appointments','emi_settlements','ph_items','dept_openings'];
 async function cancelApi(id,branch){const snapshot={};for(const c of VCOLS)snapshot[c]=await list(c,branch);return api({action:'cancel_voucher',collection:'ph_moves',id,reason:'test',snapshot},branch)}
 const post=(collection,id,data,branch)=>api({action:'collection',collection,id,data},branch||'main');
 // GSTINs: main and East share one GSTIN; West is another state (IGST); South is the same state, another GSTIN (CGST+SGST)
 const main=(await list('branches','main')).find(b=>b.id==='main');
 assert.ok(!(await post('branches','main',Object.assign({},main,{id:undefined,gstin:'18AABCI1234A1Z5',state:'Assam'}))).error);
 for(const [id,name,code,gstin,state] of [['east','Dibru Branch','TRE','18AABCI1234A1Z5','Assam'],['west','Kolkata Branch','TRW','19AABCI1234A1Z3','West Bengal'],['south','Tezpur Branch','TRS','18AABCI9999B1Z1','Assam']])
  {const r=await post('branches',id,{name,code,status:'Active',gstin,state,prefixes:{},createdAt:new Date().toISOString()});assert.ok(!r.error,name+': '+r.error)}
 assert.ok(!(await post('ph_items','tritem',{name:'Transfer Cream',unit:'Tube',hsn:'3304',gst:18,openingQty:50,openingRate:40,reorder:2,status:'Active'})).error);
 const today=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);
 await post('ph_moves','trpur',{type:'Purchase',date:today,supplierId:'supplier1',supplierName:'Test Supplier',lines:[{itemId:'tritem',name:'Transfer Cream',hsn:'3304',batch:'ALL',qty:1,rate:40,mrp:99,gst:18}],taxable:40,tax:7.2,total:47.2});

 // 1. same GSTIN: transfer note, no GST
 await inBranch('main','stock-transfers');
 assert.match(await page.locator('#body').textContent(),/No transfers sent yet/);
 const before=await stockOf('main','tritem');
 assert.equal(before,51);
 await page.locator('#tr-new').click();
 await shot('0-new-transfer-empty');
 await page.locator('#trf-to').click();await page.locator('#trf-to-host li[data-i]').first().waitFor();
 assert.match(await page.locator('#trf-to-host').textContent(),/Kolkata Branch 19AABCI1234A1Z3/);
 await shot('0b-branch-list');
 await page.locator('#trf-to').fill('Dibru');await page.locator('#trf-to-host li[data-i]',{hasText:'Dibru Branch'}).first().dispatchEvent('mousedown');
 assert.match(await page.locator('#trf-kind').textContent(),/Stock transfer note, no GST/);
 await page.locator('#trl-item-0').fill('Transfer');await page.locator('li[data-i]',{hasText:'Transfer Cream'}).first().dispatchEvent('mousedown');
 assert.equal(await page.locator('#trl-rate-0').inputValue(),'40');
 await page.locator('#trl-qty-0').fill('99');
 assert.equal(await page.locator('#trl-qty-0.trl-over').count(),1,'over-stock quantity is flagged');
 await page.locator('#trf [type=submit]').click();
 assert.match(await page.locator('#trf-err').textContent(),/Only 51 of Transfer Cream is in stock here/);await shot('0c-over-stock');
 // the × on the only line clears it
 await page.locator('.trl-del').click();
 assert.equal(await page.locator('#trl-item-0').inputValue(),'');
 await page.locator('#trl-item-0').fill('Transfer');await page.locator('li[data-i]',{hasText:'Transfer Cream'}).first().dispatchEvent('mousedown');
 // the × on one of two lines removes it
 await page.locator('#trf-add').click();
 assert.equal(await page.locator('.trf-row[data-i]').count(),2);
 await page.locator('.trf-row[data-i="1"] .trl-del').click();
 assert.equal(await page.locator('.trf-row[data-i]').count(),1);
 await page.locator('#trl-qty-0').fill('5');
 assert.match(await page.locator('#trf-tot').textContent(),/Value at cost₹200\.00/);
 assert.doesNotMatch(await page.locator('#trf-tot').textContent(),/GST/);
 await page.locator('#trf [type=submit]').click();await page.locator('#trf').waitFor({state:'detached'});
 let sent=(await list('ph_moves','main')).filter(m=>m.type==='Transfer Out');
 assert.equal(sent.length,1);assert.match(sent[0].no,/^MAIN-STN-0001$/);assert.equal(sent[0].tax,0);assert.equal(sent[0].total,200);assert.equal(sent[0].docKind,'note');
 assert.equal(await stockOf('main','tritem'),46);

 // 2. other state: tax invoice with IGST
 await page.locator('#tr-new').click();
 await page.locator('#trf-to').fill('Kolkata');await page.locator('#trf-to-host li[data-i]',{hasText:'Kolkata Branch'}).first().dispatchEvent('mousedown');
 assert.match(await page.locator('#trf-kind').textContent(),/Tax invoice with IGST/);
 await page.locator('#trl-item-0').fill('Transfer');await page.locator('li[data-i]',{hasText:'Transfer Cream'}).first().dispatchEvent('mousedown');
 await page.locator('#trl-qty-0').fill('10');
 assert.match(await page.locator('#trf-tot').textContent(),/IGST₹72\.00/);
 assert.match(await page.locator('#trf-tot').textContent(),/Total₹472\.00/);
 await shot('1-new-transfer-igst');
 await page.locator('#trf [type=submit]').click();await page.locator('#trf').waitFor({state:'detached'});
 // 3. same state, different GSTIN: CGST + SGST
 await page.locator('#tr-new').click();
 await page.locator('#trf-to').fill('Tezpur');await page.locator('#trf-to-host li[data-i]',{hasText:'Tezpur Branch'}).first().dispatchEvent('mousedown');
 assert.match(await page.locator('#trf-kind').textContent(),/Tax invoice with CGST \+ SGST/);
 await page.locator('#trl-item-0').fill('Transfer');await page.locator('li[data-i]',{hasText:'Transfer Cream'}).first().dispatchEvent('mousedown');
 await page.locator('#trl-qty-0').fill('2');
 assert.match(await page.locator('#trf-tot').textContent(),/CGST₹7\.20SGST₹7\.20/);
 await page.locator('#trf [type=submit]').click();await page.locator('#trf').waitFor({state:'detached'});
 // too much stock is refused by the server too
 const tooMuch=await api({action:'ph_transfer',op:'send',data:{toBranchId:'west',date:today,lines:[{itemId:'tritem',qty:999,rate:40}]}},'main');
 assert.match(tooMuch.error,/Only 34 of Transfer Cream/);
 sent=(await list('ph_moves','main')).filter(m=>m.type==='Transfer Out');
 const west=sent.find(m=>m.toBranchId==='west'),south=sent.find(m=>m.toBranchId==='south');
 assert.match(west.no,/^MAIN-STI-0001$/);assert.equal(west.igst,true);assert.equal(west.igstAmt,72);assert.equal(west.total,472);
 assert.equal(south.igst,false);assert.equal(south.cgst,7.2);assert.equal(south.sgst,7.2);
 await page.locator('#body tbody tr').first().waitFor();
 assert.equal(await page.locator('#body tbody tr').count(),3);
 await shot('2-sent-list');
 // tax invoice PDF
 if(!process.env.CF_REAL_PDF)await page.evaluate(()=>{window.jspdf={jsPDF:function(){}};window.PDFKIT.invoice=function(J,data){window.__pdf=data;return new Uint8Array([37,80,68,70])}});
 await page.locator('[data-trv="'+west.id+'"]').first().click();
 assert.match(await page.locator('#modal').textContent(),/IGST₹72\.00/);
 await shot('2b-tax-invoice-view');
 await page.locator('#modal [data-trpdf]').click();
 await page.locator('#pdfv').waitFor();
 if(!process.env.CF_REAL_PDF){const pdf=await page.evaluate(()=>window.__pdf);assert.equal(pdf.title,'TAX INVOICE');assert.equal(pdf.igst,true);assert.equal(pdf.client.gstin,'19AABCI1234A1Z3');assert.equal(pdf.inv.no,'MAIN-STI-0001')}
 else{await page.waitForTimeout(1500);await shot('2c-tax-invoice-pdf')}
 await page.locator('#pdfv [data-pclose]').click();
 await page.locator('#modal [data-x]').click();

 // 4. West accepts: a purchase from Main with IGST, payable to Main
 await inBranch('west','stock-transfers');
 await page.locator('[data-trview="received"]').click();
 await page.locator('[data-tracc="'+west.id+'"]').waitFor();
 assert.equal(await page.locator('#tr-pend').textContent(),'1');
 await shot('3-received-list');
 assert.equal(await stockOf('west','tritem'),0);
 await page.locator('[data-tracc="'+west.id+'"]').click();
 assert.match(await page.locator('#modal').textContent(),/as a purchase from Main Branch, with ₹72\.00 GST/);
 await page.locator('#modal [data-yes]').click();
 await page.locator('#toast',{hasText:'Stock received as TRW-PUR-0001'}).waitFor();
 await page.waitForFunction(()=>!document.querySelector('[data-tracc]'));
 assert.equal(await stockOf('west','tritem'),10);
 const wpur=(await list('ph_moves','west')).find(m=>m.transferId===west.id);
 assert.equal(wpur.type,'Purchase');assert.equal(wpur.total,472);assert.equal(wpur.tax,72);assert.equal(wpur.supplierBillNo,'MAIN-STI-0001');
 const sup=(await list('ph_suppliers','west')).find(s=>s.id===wpur.supplierId);
 assert.equal(sup.branchLinkId,'main');assert.equal(sup.gstin,'18AABCI1234A1Z5');assert.match(sup.name,/Main Branch/);
 await shot('4-received-accepted');
 // it shows on the Purchase page
 await page.goto(BASE+'/pharmacy/item-in');await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.locator('#body tbody tr',{hasText:'TRW-PUR-0001'}).waitFor();
 await shot('4b-west-item-in-purchase');
 // a second accept is refused
 assert.match((await api({action:'ph_transfer',op:'accept',id:west.id},'west')).error,/no longer waiting/);

 // 5. East accepts the note as a Transfer In; South refuses its invoice
 await inBranch('east','stock-transfers');await page.locator('[data-trview="received"]').click();
 await page.locator('[data-tracc="'+sent.find(m=>m.toBranchId==='east').id+'"]').click();
 assert.match(await page.locator('#modal').textContent(),/as a transfer in \(same GSTIN, no GST\)/);
 await page.locator('#modal [data-yes]').click();
 await page.locator('#toast',{hasText:'TRE-STR-0001'}).waitFor();
 assert.equal(await stockOf('east','tritem'),5);
 await inBranch('south','stock-transfers');await page.locator('[data-trview="received"]').click();
 await page.locator('[data-trrej="'+south.id+'"]').click();
 await page.locator('#modal form [type=submit]').click();
 await page.locator('#toast',{hasText:'not accepted'}).waitFor();
 assert.equal(await stockOf('south','tritem'),0);

 // 6. back at Main: statuses, stock returned for the refused one, cancel rules
 await inBranch('main','stock-transfers');
 await page.locator('#body tbody tr').first().waitFor();
 const txt=await page.locator('#body').textContent();
 assert.match(txt,/Accepted/);assert.match(txt,/TRW-PUR-0001/);assert.match(txt,/Not accepted/);
 assert.equal(await stockOf('main','tritem'),51-5-10);
 await shot('5-sent-statuses');
 await page.locator('[data-trv="'+west.id+'"]').first().click();
 assert.equal(await page.locator('#modal [data-trcancel]').count(),0,'no cancel once accepted');
 await page.locator('#modal [data-x]').click();
 assert.match((await cancelApi(west.id,'main')).error,/has received this transfer as TRW-PUR-0001/);
 // West cancels its purchase: the transfer goes back to In transit at Main
 await inBranch('west','item-in');await page.locator('#body tbody tr',{hasText:'TRW-PUR-0001'}).waitFor();
 assert.ok(!(await cancelApi(wpur.id,'west')).error);
 const again=(await list('ph_moves','main')).find(m=>m.id===west.id);
 assert.equal(again.status,'In transit');assert.ok(!again.receivedMoveId);
 // a stock transfer can't be restored
 assert.match((await api({action:'restore_voucher',collection:'ph_moves',id:wpur.id,reason:'x'},'west')).error,/can’t be restored/);
 // Main cancels the in-transit invoice: stock comes back
 await inBranch('main','stock-transfers');
 await page.locator('[data-trv="'+west.id+'"]').first().click();
 await page.locator('#modal [data-trcancel]').click();
 await page.locator('#cancel-reason').fill('Not needed');
 await page.locator('#voucher-cancel [type=submit]').click();
 await page.locator('#toast',{hasText:'MAIN-STI-0001 cancelled'}).waitFor();
 assert.equal(await stockOf('main','tritem'),46);
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('transfers browser ok');
})().catch(e=>{console.error(e);process.exit(1)});
