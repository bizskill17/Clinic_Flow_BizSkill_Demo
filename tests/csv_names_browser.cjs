const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Every CSV download is named Department-Page-Branch.csv (no date); never "spa-..." while the Spa module is off (PKJ, 17 Dec 2026) */
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 async function name(path,btn){
  await page.goto('http://127.0.0.1:8099'+path);
  await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
  const b=page.locator(btn).first();await b.waitFor();
  const [d]=await Promise.all([page.waitForEvent('download'),b.click()]);
  return d.suggestedFilename();
 }
 const inv=await name('/aesthetics/invoices','#ai-export');
 const m=inv.match(new RegExp('^Aesthetics-Invoices-([A-Za-z0-9_-]+)\\.csv$'));
 assert.ok(m&&!/\d{4}-\d{2}-\d{2}/.test(inv),'invoices gave '+inv);const branch=m[1];assert.notEqual(branch,'main','branch name, not its id');
 const cases=[
  ['/aesthetics/clients','#c-export',new RegExp('^Aesthetics-Clients-(All-branches|'+branch+')\\.csv$')],
  ['/aesthetics/users','#sm-export',new RegExp('^Aesthetics-Users-[A-Za-z0-9_-]+\\.csv$')],
  ['/aesthetics/appointments','#ap-export',new RegExp('^Aesthetics-Appointments-'+branch+'\\.csv$')],
  ['/pharmacy/suppliers','#sm-export',new RegExp('^Pharmacy-Suppliers-'+branch+'\\.csv$')],
  ['/pharmacy/expenses','#ex-export',new RegExp('^Pharmacy-Expenses-'+branch+'\\.csv$')],
 ];
 for(const [path,btn,re] of cases){const n=await name(path,btn);assert.match(n,re,path+' gave '+n);assert.doesNotMatch(n,/^spa-/i);assert.doesNotMatch(n,/\d{4}-\d{2}-\d{2}/,'no date in '+n)}
 const hr=await name('/hr/monthly-sheet','[data-hr="export"]');
 assert.match(hr,/^HR-Monthly-[A-Za-z0-9_-]+\.csv$/,'HR monthly gave '+hr);
 assert.doesNotMatch(hr,/\d{4}-\d{2}/,'no month in '+hr);assert.doesNotMatch(hr,/-main\./,'HR uses the branch name, not its id');
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('csv names ok ('+inv+', '+hr+')');
})().catch(e=>{console.error(e);process.exit(1)});
