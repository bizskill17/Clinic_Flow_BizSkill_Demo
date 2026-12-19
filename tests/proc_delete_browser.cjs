const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* A procedure already used on branch records can still be deleted (PKJ, 19 Dec 2026);
   the records keep their own copy of its name. */
const BASE='http://127.0.0.1:8099';
const SHOTS=process.env.CF_SHOTS||'';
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
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records||[]},col)}
 let made=await api('ae_procedures','old-con-700',{name:'OLD CONSULTATION 700',price:700,gst:0,sac:'999312',status:'Inactive'});assert.match(made,/^200/,made);
 made=await api('ae_line_events','le-old-700',{lineKey:'k1',procId:'old-con-700',procName:'OLD CONSULTATION 700',action:'stop',at:new Date().toISOString()});assert.match(made,/^200/,made);
 await page.goto(BASE+'/aesthetics/procedures');await ready();
 const row=page.locator('tr',{hasText:'OLD CONSULTATION 700'});
 await row.getByRole('button',{name:'Delete'}).click();
 if(SHOTS)await page.screenshot({path:SHOTS+'/1-confirm-delete.png'});
 await page.locator('.modal').getByRole('button',{name:'Delete',exact:true}).click();
 await page.locator('#toast',{hasText:'Procedure deleted'}).waitFor({timeout:5000});
 if(SHOTS)await page.screenshot({path:SHOTS+'/2-deleted.png'});
 assert.equal(await row.count(),0,'gone from the list');
 assert.ok(!(await list('ae_procedures')).some(x=>x.id==='old-con-700'),'gone from the server');
 assert.ok((await list('ae_line_events')).some(x=>x.id==='le-old-700'&&x.procName==='OLD CONSULTATION 700'),'the old record keeps its name');
 // other masters in use are still protected
 const del=await page.evaluate(async()=>{const r=await fetch('/api/index.php',{method:'DELETE',headers:{'Content-Type':'application/json','X-Clinic-Branch':'main'},body:JSON.stringify({collection:'spa_clients',id:'client1'})});return r.status+' '+await r.text()});
 assert.match(del,/^403 .*used in branch records/,del);
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('proc_delete_browser: ok');
})().catch(e=>{console.error(e);process.exit(1)});
