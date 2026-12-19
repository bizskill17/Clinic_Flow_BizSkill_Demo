const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* PKJ 19 Dec 2026: a procedure used only on cancelled records can be deleted; one used on a live record still cannot. */
const BASE='http://127.0.0.1:8099';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:900}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto(BASE);
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 const ready=()=>page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await ready();
 async function api(c,id,data){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'collection',collection:a.c,id:a.id,data:a.data})});return r.status+' '+await r.text()},{c,id,data})}
 async function del(c,id){return page.evaluate(async a=>{const r=await fetch('/api/index.php',{method:'DELETE',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({collection:a.c,id:a.id})});return r.status+' '+await r.text()},{c,id})}
 const now=new Date().toISOString();
 for(const id of ['pc-cancelled','pc-live'])assert.match(await api('ae_procedures',id,{name:id,price:700,gst:0,status:'Active'}),/^200/);
 let r=await api('ae_consultations','con-pc-c',{no:'CON-PC-1',seq:901,date:now.slice(0,10),clientId:'client1',staffIds:['doctor'],status:'Complete',procs:[{procId:'pc-cancelled',name:'pc-cancelled',sessions:1}]});assert.match(r,/^200/,r);
 // with this consultation live, the procedure is still protected
 assert.match(await del('ae_procedures','pc-cancelled'),/^403 .*used in branch records/);
 r=await page.evaluate(async()=>{const cols=['spa_invoices','spa_receipts','ph_receipts','ph_moves','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','dept_usage','spa_memberships','spa_redemptions','ph_supplier_payments','spa_mships','exp_expenses','exp_vendor_payments','ae_appointments','emi_settlements','ph_items','dept_openings'];
  const snap=async()=>{const o={};for(const c of cols){const g=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});o[c]=g.ok?((await g.json()).records||[]):[]}return o};
  const x=await fetch('/api/index.php',{method:'POST',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({action:'cancel_voucher',collection:'ae_consultations',id:'con-pc-c',reason:'test',snapshot:await snap()})});return x.status+' '+await x.text()});assert.match(r,/^200/,r);
 assert.match(await api('ae_line_events','le-pc-l',{lineKey:'k',procId:'pc-live',procName:'pc-live',action:'stop',at:now}),/^200/);
 // only a cancelled record uses it: delete works, from the Procedures page
 await page.goto(BASE+'/aesthetics/procedures');await ready();
 await page.locator('tr',{hasText:'pc-cancelled'}).getByRole('button',{name:'Delete'}).click();
 await page.locator('.modal').getByRole('button',{name:'Delete',exact:true}).click();
 await page.locator('#toast',{hasText:'Procedure deleted'}).waitFor({timeout:5000});
 await page.locator('tr',{hasText:'pc-cancelled'}).waitFor({state:'detached',timeout:5000});
 // a live record still blocks it
 assert.match(await del('ae_procedures','pc-live'),/^403 .*used in branch records/);
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('proc_delete_cancelled_browser: ok');
})().catch(e=>{console.error(e);process.exit(1)});
