const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* In every list the Action cell starts at the left, under the "Action" heading. Cancelled rows show a badge before the button */
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1600,height:900}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 const ready=()=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await ready();
 const seen=[];
 for(const path of ('aesthetics/users,aesthetics/clients,aesthetics/appointments,aesthetics/pending-tasks,aesthetics/consultations,aesthetics/completed-sessions,aesthetics/sessions-tracker,aesthetics/quotations,aesthetics/invoices,aesthetics/receipts,aesthetics/outstanding,aesthetics/procedures,aesthetics/expenses,aesthetics/vendors,aesthetics/vendor-payments,aesthetics/vendor-payable,aesthetics/emi-finance,pharmacy/items,pharmacy/suppliers,pharmacy/item-in,pharmacy/item-out,pharmacy/in,pharmacy/out,pharmacy/payables,pharmacy/supplier-payments,pharmacy/stock-transfers,hr/users,hr/holidays,hr/settings,organization/dashboard').split(',')){
  await page.goto('http://127.0.0.1:8099/'+path);await ready();await page.waitForTimeout(300);
  const gaps=await page.evaluate(()=>[...document.querySelectorAll('table')].flatMap(t=>{
   const th=[...t.querySelectorAll('thead th')].find(h=>/^actions?$/i.test(h.textContent.trim()));
   if(!th||!th.offsetWidth)return [];
   const start=th.getBoundingClientRect().left+parseFloat(getComputedStyle(th).paddingLeft);
   return [...t.querySelectorAll('tbody tr')].filter(r=>r.children.length===th.parentElement.children.length).map(r=>[...r.children[th.cellIndex].querySelectorAll('button,a,span')].filter(x=>x.offsetWidth)).filter(b=>b.length).map(b=>Math.round(Math.min(...b.map(x=>x.getBoundingClientRect().left))-start));
  }));
  for(const g of gaps)assert.ok(Math.abs(g)<=3,path+': Action button starts '+g+'px from its heading');
  if(gaps.length)seen.push(path+' '+gaps.length);
 }
 assert.ok(seen.length,'at least one list has Action buttons');
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('action left ok: '+seen.join(', '));
})().catch(e=>{console.error(e);process.exit(1)});
