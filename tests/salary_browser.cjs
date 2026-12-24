const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* HR > Salary Slips: draft, extras, finalise, reopen, pay and undo; the figures match the Monthly Sheet. Needs the records of tests/salary_http.py */
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 async function open(user){
  const page=await (await browser.newContext({viewport:{width:1600,height:950},acceptDownloads:true})).newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());await page.goto('http://127.0.0.1:8099');
  await page.locator('#login-user').fill(user);await page.locator('#login-pass').fill('ClinicTest-Only-123');await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.locator('#auth-overlay').waitFor({state:'detached'});await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));return page;
 }
 const page=await open('admin'),work=page.locator('#work-hr');
 const month=async m=>{await work.locator('[name=month]').fill(m);await work.locator('[name=month]').dispatchEvent('change')};
 await page.goto('http://127.0.0.1:8099/hr/monthly-sheet');await work.locator('.hr-summary').waitFor();await month('2025-02');
 const heads=await work.locator('.hr-summary thead tr').first().locator('th').allInnerTexts();assert.ok(heads.length);
 const sheet=(await work.locator('.hr-summary tbody tr').filter({hasText:'salone'}).locator('td').allInnerTexts()).map(t=>t.trim());
 await page.goto('http://127.0.0.1:8099/hr/salary-slips');await work.getByRole('heading',{name:'Salary Slips',exact:true}).waitFor();await month('2025-02');
 const row=n=>work.locator('.hr-scroll tbody tr').filter({has:page.locator('td:first-child',{hasText:new RegExp('^'+n+'(?![a-z])')})}).filter({has:page.locator('.hr-sal-badge')});
 const act=(n,label)=>row(n).getByRole('button',{name:label,exact:true});const idle=()=>page.waitForFunction(()=>!document.querySelector('#hr-shell').hasAttribute('aria-busy')&&document.querySelector('.hr-sal-badge'));
 await row('salone').waitFor();
 let cells=(await row('salone').locator('td').allInnerTexts()).map(t=>t.trim());
 const payable=cells.find(t=>/^\d+(\.5)? \/ 28$/.test(t)).split(' / ')[0],pay=cells[cells.indexOf(payable+' / 28')+1].replace(/,/g,'').replace('.00','');
 assert.ok(sheet.includes(pay)&&sheet.includes(payable),'Monthly Sheet '+sheet+' matches slip '+cells);
 assert.match(await row('salnone').innerText(),/Salary Not Set/i);assert.equal(await row('salnone').getByRole('button').count(),0);
 /* missed punch-outs are separated by a comma, and each date opens that day */
 const review=work.locator('.hr-sal-review tbody tr').filter({hasText:'salone'});assert.equal((await review.locator('td').nth(1).innerText()).trim(),'03/02/2025, 04/02/2025');
 await review.getByRole('button',{name:'04/02/2025',exact:true}).click();const day=page.locator('#modal');await day.getByRole('heading',{name:'Attendance Details'}).waitFor();assert.match(await day.innerText(),/salone · 04\/02\/2025/);await day.getByRole('button',{name:/close/i}).first().click();
 /* everyone with a salary has a draft without a create step */
 assert.equal(await work.getByRole('button',{name:/^Create|Excel|^Delete$/}).count(),0);assert.match(await row('salone').innerText(),/Draft/);
 await act('salfixed','Edit').click();const form=page.locator('#hr-form');await form.locator('[name=bonus]').fill('1000');await form.locator('[name=advance]').fill('2500');await form.locator('[name=otherDed]').fill('100');await form.locator('[name=otherDedLabel]').fill('<b>Uniform</b>');
 assert.equal(await form.locator('[data-net]').innerText(),'₹48,400.00');await form.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});await idle();
 assert.match(await row('salfixed').innerText(),/48,400\.00/);
 await act('salfixed','Finalise').click();await page.locator('#modal [data-yes]').click();await act('salfixed','Mark as Paid').waitFor();
 await act('salfixed','Reopen').click();await form.locator('[name=reason]').fill('Check');await form.getByRole('button',{name:'Save',exact:true}).click();await act('salfixed','Finalise').waitFor();await idle();
 await act('salfixed','Finalise').click();await page.locator('#modal [data-yes]').click();await act('salfixed','Mark as Paid').waitFor();await idle();
 await act('salfixed','Mark as Paid').click();await form.locator('[name=salaryMode]').selectOption('Cheque');await form.locator('[name=reference]').fill('000123');await form.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});await idle();
 assert.match(await row('salfixed').innerText(),/Paid/);await act('salfixed','View').click();const view=await page.locator('#modal').innerText();assert.match(view,/<b>Uniform<\/b>/);assert.match(view,/Cheque · 000123/);assert.match(view,/Reopened/);
 await page.getByRole('button',{name:'Undo Paid',exact:true}).click();await form.locator('[name=reason]').fill('Mistake');await form.getByRole('button',{name:'Save',exact:true}).click();await act('salfixed','Mark as Paid').waitFor();await idle();
 const dl=page.waitForEvent('download');await work.getByRole('button',{name:'Export CSV',exact:true}).click();const file=await dl;assert.equal(file.suggestedFilename(),'HR-Salary-Slips-All-Branches.csv');
 const csv=require('node:fs').readFileSync(await file.path(),'utf8');assert.match(csv,/^\ufeff"User","Role","Branch","Slip No."/);assert.match(csv,/"salfixed".*"February 2025".*"48400"/);assert.doesNotMatch(csv,/"salnone"/);
 await work.locator('[name=salStatus]').selectOption('Final');assert.equal(await row('salone').count(),0);assert.equal(await row('salfixed').count(),1);await work.locator('[name=salStatus]').selectOption('');
 await month('2025-01');await act('salone','Mark as Paid').waitFor();
 /* Last Working Day is on the user form */
 await page.goto('http://127.0.0.1:8099/hr/users');await work.locator('tr[data-row="salone"]').getByRole('button',{name:'Edit',exact:true}).click();await page.locator('#mf-attendance [name=leaving]').waitFor();assert.equal(await page.locator('#mf-attendance [name=leaving]').inputValue(),'');
 /* nobody else sees the page */
 const ba=await open('branchadmin');await ba.goto('http://127.0.0.1:8099/hr/salary-slips');await ba.locator('.hr-nav').waitFor({state:'attached'});assert.equal(await ba.getByRole('button',{name:'Salary Slips',exact:true}).count(),0);assert.equal(await ba.locator('.hr-sal-badge').count(),0);
 assert.deepEqual(errors,[]);await browser.close();console.log('salary slips browser ok');
})().catch(e=>{console.error(e);process.exit(1)});
