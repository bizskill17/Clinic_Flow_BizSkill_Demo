const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* IGST: inter-state purchases and sales show IGST; walk-in and same-state bills keep CGST + SGST.
   Run last: it gives the main branch an Assam GSTIN. */
const BASE='http://127.0.0.1:8099';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:1000}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 const ready=()=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.goto(BASE);
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});await ready();
 const api=(c,id,data)=>page.evaluate(async([c,id,data])=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({collection:c,id,data})});if(!r.ok)throw new Error(await r.text())},[c,id,data]);
 const list=c=>page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},c);

 /* before the branch has a GSTIN or state, nothing is inter-state */
 assert.equal(await page.evaluate(()=>clinicTax.isInterState('19')),false);

 const branch=(await list('branches')).find(b=>b.id==='main');delete branch.id;
 await api('branches','main',{...branch,gstin:'18AABCI1234F1Z5',state:'Assam'});
 const now=new Date().toISOString();
 await api('ph_suppliers','sup-wb',{name:'Kolkata Pharma',gstin:'19AABCK1234F1Z5',status:'Active',createdAt:now,updatedAt:now});
 await api('ph_suppliers','sup-as',{name:'Guwahati Pharma',gstin:'18AABCG1234F1Z5',status:'Active',createdAt:now,updatedAt:now});
 await page.reload();await ready();

 /* helpers */
 const h=await page.evaluate(()=>{const T=clinicTax;return {
  assam:T.gstStateCode(' assam '),orissa:T.gstStateCode('Orissa'),none:T.gstStateCode('Atlantis'),wb:T.gstinState('19aabck1234f1z5'),bad:T.gstinState('99AABCK1234F1Z5'),
  home:T.branchStateCode(),homeName:T.branchStateName(),inter:T.isInterState('19'),intra:T.isInterState('18'),unknown:T.isInterState(''),
  split:T.taxParts(100.01,false),ig:T.taxParts(100.01,true),
  walkin:T.posResolve({pos:'',buyerGstin:''}),buyer:T.posResolve({pos:'West Bengal',buyerGstin:'19AABCK1234F1Z5'}),
  mismatch:T.posResolve({pos:'',buyerGstin:'19AABCK1234F1Z5'}),badG:T.posResolve({pos:'',buyerGstin:'12345'}),
  supWb:T.supplierStateCode({gstin:'19AABCK1234F1Z5'}),label:T.posLabel({pos:'West Bengal'})}});
 assert.equal(h.assam,'18');assert.equal(h.orissa,'21');assert.equal(h.none,'');assert.equal(h.wb,'19');assert.equal(h.bad,'');
 assert.equal(h.home,'18');assert.equal(h.homeName,'Assam');assert.equal(h.inter,true);assert.equal(h.intra,false);assert.equal(h.unknown,false);
 assert.deepEqual(h.split,{cgst:50.01,sgst:50,igst:0});assert.deepEqual(h.ig,{cgst:0,sgst:0,igst:100.01});
 assert.deepEqual(h.walkin,{pos:'Assam',posCode:'18',buyerGstin:'',igst:false});
 assert.deepEqual(h.buyer,{pos:'West Bengal',posCode:'19',buyerGstin:'19AABCK1234F1Z5',igst:true});
 assert.match(h.mismatch,/from West Bengal/);assert.match(h.badG,/15 characters/);
 assert.equal(h.supWb,'19');assert.equal(h.label,'19 - West Bengal');

 async function pick(sel,text){await page.locator(sel).fill(text);await page.locator(sel).locator('xpath=..').locator('li[data-i]').first().click()}
 async function purchase(supplier){
  await page.goto(BASE+'/pharmacy/item-in');await ready();
  await page.locator('#pl-new').click();
  await pick('#pe-sup',supplier);
  await pick('#pl-item-0','Test Medicine');
  await page.locator('#pl-rate-0').fill('100');await page.locator('#pl-mrp-0').fill('150');await page.locator('#pl-gst-0').selectOption('12');
 }
 /* purchase from another state: IGST */
 await purchase('Kolkata Pharma');
 assert.match(await page.locator('#pe-supst').textContent(),/West Bengal: IGST/);
 const tot=await page.locator('#pe-totals').textContent();assert.match(tot,/IGST/);assert.doesNotMatch(tot,/CGST/);
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Purchase'}).waitFor();
 assert.match(await page.locator('.modal .totals').textContent(),/IGST₹?\s*12\.00|IGST.*12/);
 assert.match(await page.locator('.modal').textContent(),/Supplier stateWest Bengal · IGST/);
 await page.locator('.modal [data-x]').click();
 let p=(await list('ph_moves')).find(m=>m.supplierId==='sup-wb');
 assert.equal(p.igst,true);assert.equal(p.tax,12);assert.equal(p.supplierState,'West Bengal');
 /* same-state purchase: CGST + SGST */
 await purchase('Guwahati Pharma');
 assert.match(await page.locator('#pe-totals').textContent(),/CGST.*SGST/);
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Purchase'}).waitFor();await page.locator('.modal [data-x]').click();
 p=(await list('ph_moves')).find(m=>m.supplierId==='sup-as');assert.equal(p.igst,false);

 /* pharmacy sale: walk-in stays CGST + SGST; a registered buyer from West Bengal gets IGST */
 async function sale(gstin){
  await page.goto(BASE+'/pharmacy/item-issue');await ready();
  await page.locator('#pl-new').click();
  await page.locator('#pe-walkin').fill(gstin?'WB Buyer':'Walk-in from Bihar');
  if(gstin)await page.locator('#pe-bgst').fill(gstin);
  await pick('#pl-item-0','Test Medicine');
  await page.locator('#pl-rate-0').fill('100');await page.locator('#pl-gst-0').selectOption('12');
  const total=(await page.locator('#pe-total-val').textContent()).replace(/[^\d.]/g,'');
  await page.locator('#pe-split input[type=number]').first().fill(total);
  return total;
 }
 await sale('');
 assert.match(await page.locator('#pe-posnote').textContent(),/Same state/);
 assert.match(await page.locator('#pe-totals').textContent(),/CGST.*SGST/);
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Sale'}).waitFor();await page.locator('.modal [data-x]').click();
 let s=(await list('ph_moves')).find(m=>m.customerName==='Walk-in from Bihar');assert.equal(s.igst,false);assert.equal(s.pos,'Assam');
 await sale('19AABCK1234F1Z5');
 assert.equal(await page.locator('#pe-pos').inputValue(),'West Bengal');
 assert.match(await page.locator('#pe-posnote').textContent(),/IGST is charged/);
 assert.match(await page.locator('#pe-totals').textContent(),/IGST/);
 if(process.env.CF_SCREENSHOTS)await page.screenshot({path:process.env.CF_SCREENSHOTS+'/igst-sale-form.png',fullPage:true});
 await page.locator('#pe-form [type=submit]').click();
 await page.locator('.modal h2',{hasText:'Sale'}).waitFor();
 const view=await page.locator('.modal').textContent();
 assert.match(view,/Place of supply19 - West Bengal · IGST/);assert.match(view,/Buyer GSTIN19AABCK1234F1Z5/);
 await page.locator('.modal [data-x]').click();
 s=(await list('ph_moves')).find(m=>m.customerName==='WB Buyer');
 assert.equal(s.igst,true);assert.equal(s.tax,12);assert.equal(s.posCode,'19');assert.equal(s.buyerGstin,'19AABCK1234F1Z5');

 /* aesthetics invoice: treatments are taxed where they are done, so a registered buyer from West Bengal still pays CGST + SGST;
    the buyer GSTIN is saved and printed, and the CSV splits the tax */
 await page.goto(BASE+'/aesthetics/invoices');await ready();
 await page.locator('#ai-new').click();
 await pick('#af-client','Test Client');
 await page.locator('#af-add').click();await pick('#al-proc-0','Shared procedure');
 await page.locator('#al-rate-0').fill('1000');await page.locator('#af-lines .al-gst').first().selectOption('18');
 assert.equal(await page.locator('#af-pos').count(),0);
 await page.locator('#af-bgst').fill('19aabck1234f1z5');
 assert.match(await page.locator('#af-totals').textContent(),/CGST₹?\s*90.*SGST₹?\s*90/);
 if(process.env.CF_SCREENSHOTS)await page.screenshot({path:process.env.CF_SCREENSHOTS+'/igst-ae-invoice-form.png',fullPage:true});
 await page.locator('#ai-form [type=submit]').click();
 await Promise.race([page.locator('.modal h2',{hasText:'Invoice'}).waitFor(),page.locator('#af-err:not([hidden])').waitFor().then(async()=>{throw new Error(await page.locator('#af-err').textContent())})]);
 assert.match(await page.locator('.modal').textContent(),/Place of supply18 - Assam/);
 await page.locator('.modal [data-x]').click();
 const inv=(await list('ae_invoices')).find(v=>v.buyerGstin);
 assert.equal(inv.buyerGstin,'19AABCK1234F1Z5');assert.equal(inv.igst,false);assert.equal(inv.pos,'Assam');assert.equal(inv.tax,180);
 const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#ai-export').click()]);
 const csv=require('node:fs').readFileSync(await dl.path(),'utf8');
 assert.match(csv,/CGST,SGST,IGST,Place of supply,Buyer GSTIN/);assert.match(csv,/,90,90,0,18 - Assam,19AABCK1234F1Z5,/);

 /* PDFs: a recording stand-in for jsPDF captures the printed text */
 const stubPdf=()=>page.evaluate(()=>{
  window.pdfTexts=[];
  function J(){const self=new Proxy({},{get(_,k){
   if(k==='text')return t=>{window.pdfTexts.push([].concat(t).join(' '));return self};
   if(k==='splitTextToSize')return t=>String(t).split(/\n/);
   if(k==='getNumberOfPages')return ()=>1;
   if(k==='getTextWidth')return t=>String(t).length;
   if(k==='getImageProperties')return ()=>({width:1,height:1});
   if(k==='output')return ()=>new ArrayBuffer(4);
   if(k==='internal')return {pageSize:{getWidth:()=>210,getHeight:()=>297}};
   return ()=>self}});return self}
  window.jspdf={jsPDF:J};
 });
 async function pdfText(path,linkSel,label){
  await page.goto(BASE+path);await ready();
  await page.locator(linkSel,{hasText:label}).first().click();
  await stubPdf();
  await page.evaluate(()=>{window.pdfTexts=[]});
  await page.locator('.modal [data-dl]').click();
  await page.locator('#pdfv [data-pclose]').click();
  await page.locator('.modal [data-x]').click();
  return page.evaluate(()=>window.pdfTexts.join('|'));
 }
 const aeNo=inv.no, saleNo=s.no, walkNo=(await list('ph_moves')).find(m=>m.customerName==='Walk-in from Bihar').no;
 const printed={ae:await pdfText('/aesthetics/invoices','[data-aeinv]',aeNo),sale:await pdfText('/pharmacy/item-issue','[data-pm]',saleNo),walk:await pdfText('/pharmacy/item-issue','[data-pm]',walkNo)};
 assert.doesNotMatch(printed.sale,/CGST|SGST/);assert.match(printed.sale,/IGST/);assert.match(printed.sale,/19 - West Bengal/);
 assert.match(printed.ae,/CGST\|SGST/);assert.doesNotMatch(printed.ae,/IGST/);assert.match(printed.ae,/18 - Assam/);assert.match(printed.ae,/GSTIN 19AABCK1234F1Z5/);
 assert.match(printed.sale,/GSTIN: 19AABCK1234F1Z5/);
 assert.match(printed.walk,/CGST\|SGST/);assert.doesNotMatch(printed.walk,/IGST/);assert.match(printed.walk,/18 - Assam/);
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('IGST browser tests passed');
})().catch(e=>{console.error(e);process.exit(1)});
