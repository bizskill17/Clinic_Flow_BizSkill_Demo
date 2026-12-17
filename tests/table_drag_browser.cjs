const {chromium}=require('playwright');
const assert=require('node:assert/strict');
/* Tables can be scrolled by holding the mouse and dragging; a drag never opens the row, a plain click still does */
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:820,height:900}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.goto('http://127.0.0.1:8099/aesthetics/users');
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 const tbl=page.locator('.tbl').first();
 await tbl.locator('tr[data-row] td').first().waitFor();
 assert.ok(await tbl.evaluate(t=>t.scrollWidth>t.clientWidth),'users table is wider than the screen at this size');
 const cell=tbl.locator('tr[data-row] td').nth(1);
 const b=await cell.boundingBox();const x=b.x+b.width/2,y=b.y+b.height/2;
 await page.mouse.move(x,y);
 assert.equal(await tbl.evaluate(t=>t.classList.contains('can-drag')),true,'grab cursor shown');
 await page.mouse.down();await page.mouse.move(x-60,y,{steps:4});await page.mouse.move(x-150,y,{steps:4});await page.mouse.up();
 const left=await tbl.evaluate(t=>t.scrollLeft);
 assert.ok(left>=140,'dragged left scrolls the table right (scrollLeft '+left+')');
 assert.equal(await page.locator('#modal').isHidden(),true,'a drag does not open the row');
 assert.equal(await tbl.evaluate(t=>t.classList.contains('dragging')),false);
 // drag back
 await page.mouse.move(x-150,y);await page.mouse.down();await page.mouse.move(x,y,{steps:6});await page.mouse.up();
 assert.ok(await tbl.evaluate(t=>t.scrollLeft)<left,'dragging right scrolls back');
 // a plain click on a row still opens it
 await cell.click();
 await page.locator('#modal .modal').waitFor();
 await page.locator('#modal .modal-close').click();
 await page.locator('#modal').waitFor({state:'hidden'});
 // a drag that starts on a button does not scroll; the button still works
 const btn=tbl.locator('[data-edit]').first();await btn.scrollIntoViewIfNeeded();await tbl.evaluate(t=>{t.scrollLeft-=40});const bb=await btn.boundingBox();
 await page.mouse.move(bb.x+5,bb.y+5);await page.mouse.down();
 const before=await tbl.evaluate(t=>t.scrollLeft);
 await page.mouse.move(bb.x+120,bb.y+5,{steps:4});await page.mouse.up();
 assert.equal(await tbl.evaluate(t=>t.scrollLeft),before,'drag starting on a button does not scroll');
 await btn.click();await page.locator('#modal .modal').waitFor();
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('table drag ok');
})().catch(e=>{console.error(e);process.exit(1)});
