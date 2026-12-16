const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
/* Excel/CSV import for Expense Categories and Vendors */
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const context=await browser.newContext({viewport:{width:1440,height:1000}});const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cf-imp-'));
 async function list(col){return page.evaluate(async c=>{const r=await fetch('/api/index.php?collection='+c,{headers:{'X-Clinic-Branch':'main'}});return (await r.json()).records},col)}
 async function importCsv(route,file,body,expect){
  await page.goto('http://127.0.0.1:8099/aesthetics/'+route);
  await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
  await page.locator('button[data-import]').click();
  const p=path.join(dir,file);fs.writeFileSync(p,body);
  await page.locator('.imp-file input[type=file]').setInputFiles(p);
  await page.locator('.imp-sum').waitFor();
  assert.match(await page.locator('.imp-sum').textContent(),expect);
  await page.locator('[data-go]').click();
  await page.locator('[data-go]').waitFor({state:'detached'});
 }
 await importCsv('expense-categories','cats.csv','Category name,Who can see these expenses,Status\nPantry Expense,Everyone,Active\nSalary Advance,Admin only,Active\nOld Head,Everyone,Inactive\n',/3 new.*0 with errors/);
 const cats=await list('exp_categories');
 const pantry=cats.find(c=>c.name==='Pantry Expense'),adv=cats.find(c=>c.name==='Salary Advance'),old=cats.find(c=>c.name==='Old Head');
 assert.equal(pantry.adminOnly,false);assert.equal(adv.adminOnly,true);assert.equal(old.status,'Inactive');
 await importCsv('vendors','vendors.csv','Vendor name,Phone,GSTIN,PAN,Opening balance payable,Address,Status\nSneha Enterprise,,18aczfs6640k1z5,ACZFS6640K,0,,Active\nBad Vendor,,12345,,,,Active\n',/1 new.*1 with errors/);
 const vendors=await list('exp_vendors');const v=vendors.find(x=>x.name==='Sneha Enterprise');assert.equal('visible' in pantry,false);
 assert.equal(v.gstin,'18ACZFS6640K1Z5');assert.equal(v.pan,'ACZFS6640K');assert.equal(v.openingBal,0);assert.equal(v.status,'Active');
 assert.equal(vendors.some(x=>x.name==='Bad Vendor'),false);
 await page.locator('table tbody tr',{hasText:'Sneha Enterprise'}).waitFor();
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('Import browser: expense categories and vendors passed');
})().catch(e=>{console.error(e);process.exit(1)});
