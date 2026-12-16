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
 async function importCsv(route,file,body,expect,noGo){
  await page.goto('http://127.0.0.1:8099/aesthetics/'+route);
  await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
  await page.locator('button[data-import]').click();
  const p=path.join(dir,file);fs.writeFileSync(p,body);
  await page.locator('.imp-file input[type=file]').setInputFiles(p);
  await page.locator('.imp-sum').waitFor();
  assert.match(await page.locator('.imp-sum').textContent(),expect);
  if(noGo){assert.equal(await page.locator('[data-go]').isDisabled(),true);await page.locator('.modal [data-x]').click();return}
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
 /* clients: phone is optional; a bad phone and a repeated no-phone name are errors */
 await importCsv('clients','clients.csv','Full name,Phone,Email\nNo Phone Client,,\nPhone Client,9812345678,\nBad Phone Client,12345,\nNo Phone Client,,\n',/2 new.*2 with errors/);
 const clients=await list('spa_clients');
 const np=clients.filter(c=>c.name==='No Phone Client');assert.equal(np.length,1);assert.equal(np[0].phone||'','');
 assert.equal(clients.find(c=>c.name==='Phone Client').phone,'9812345678');assert.equal(clients.some(c=>c.name==='Bad Phone Client'),false);
 await importCsv('clients','clients2.csv','Full name,Phone\nNo Phone Client,\nPhone Client,9812345678\n',/0 new.*2 skipped/,true);
 /* the Add client form saves without a phone, but not a second phone-less client with the same name */
 async function addClient(name,phone){await page.locator('#c-add').click();await page.locator('#cf-name').fill(name);if(phone)await page.locator('#cf-phone').fill(phone);await page.locator('#cf [type=submit]').click()}
 await addClient('Walk In Guest');await page.locator('#cf').waitFor({state:'detached'});
 assert.equal((await list('spa_clients')).find(c=>c.name==='Walk In Guest').phone,'');
 await addClient('Walk In Guest');assert.match(await page.locator('#cf-err').textContent(),/no phone number already exists/);await page.locator('.modal [data-x], .modal-close').first().click();
 await addClient('Phone Client Sister','9812345678');await page.locator('#cf').waitFor({state:'detached'});
 assert.equal((await list('spa_clients')).filter(c=>c.phone==='9812345678').length,2);
 /* clients carry a home branch: the form defaults to the branch you are in, the import matches Branch by name or code */
 assert.equal((await list('spa_clients')).find(c=>c.name==='Walk In Guest').homeBranchId,'main');
 assert.equal((await list('spa_clients')).find(c=>c.name==='Phone Client').homeBranchId,'main');
 await importCsv('clients','clients3.csv','Full name,Phone,Branch\nBranch Named Client,9811111111,main branch\nWrong Branch Client,9822222222,Nowhere\n',/1 new.*1 with errors/);
 assert.equal((await list('spa_clients')).find(c=>c.name==='Branch Named Client').homeBranchId,'main');
 assert.equal(await page.locator('table thead th',{hasText:'Branch'}).count(),1);
 await page.locator('table tbody tr',{hasText:'Branch Named Client'}).waitFor();
 await page.locator('#c-add').click();assert.equal(await page.locator('#cf-branch').inputValue(),'main');await page.locator('.modal [data-x]').first().click();
 /* users: the Branch column (name or code) sets the one branch; no Branch means the branch you are in */
 await importCsv('users','users.csv','Full name,User ID,Temporary password,Role,Branch\nNorth Therapist,norththera,12345678,Therapist,NTH\nMain Front Desk,mainfront,12345678,Front Desk,\nLost User,lostuser,12345678,Therapist,Nowhere\n',/2 new.*1 with errors/);
 const users=await list('spa_users');
 const nt=users.find(u=>u.userId==='norththera'),mf=users.find(u=>u.userId==='mainfront');
 assert.deepEqual(nt.branchIds,['north']);assert.deepEqual(mf.branchIds,['main']);assert.equal(users.some(u=>u.userId==='lostuser'),false);
 /* procedures: optional Sub category column (import, form right after SAC code, list column) */
 await importCsv('procedures','procs.csv','Procedure name,SAC code,Sub category,Price before GST,GST rate,Status\nTest Laser Face,999312,Laser,1000,18,Active\nTest Peel,,,500,18,Active\n',/2 new.*0 with errors/);
 const procs=await list('ae_procedures');
 assert.equal(procs.find(x=>x.name==='Test Laser Face').subCat,'Laser');assert.equal(procs.find(x=>x.name==='Test Peel').subCat||'','');
 assert.equal(await page.locator('table thead th',{hasText:'Sub category'}).count(),1);
 await page.locator('table tbody tr',{hasText:'Test Laser Face'}).waitFor();
 await page.getByRole('button',{name:/Add procedure/}).first().click();
 const ids=await page.locator('#mf .f-grid input, #mf .f-grid select').evaluateAll(els=>els.map(e=>e.id));
 assert.equal(ids.indexOf('mf-subCat'),ids.indexOf('mf-sac')+1);
 assert.deepEqual(await page.locator('#mfl-subCat option').evaluateAll(o=>o.map(x=>x.value)),['Laser']);
 await page.locator('#mf-name').fill('Test Hydra Facial');await page.locator('#mf-price').fill('800');await page.locator('#mf-subCat').fill('Facials');
 await page.locator('#mf [type=submit]').click();await page.locator('#mf').waitFor({state:'detached'});
 assert.equal((await list('ae_procedures')).find(x=>x.name==='Test Hydra Facial').subCat,'Facials');
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('Import browser: expense categories, vendors, clients, users and procedures passed');
})().catch(e=>{console.error(e);process.exit(1)});
