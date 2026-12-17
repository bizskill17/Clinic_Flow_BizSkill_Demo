const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
/* Record payment stays quick with a live-sized client list (about 13,000 clients, some with opening balances) */
execFileSync('php',['-r',`
$p=new PDO(getenv('CF_TEST_DSN'),'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
if(!str_contains(getenv('CF_TEST_DSN'),'dbname=clinic_test_'))exit(1);
$p->beginTransaction();$q=$p->prepare('INSERT IGNORE INTO docs VALUES(?,?,?,NOW(3))');
for($i=0;$i<13000;$i++){$d=['name'=>'Bulk Client '.str_pad((string)$i,5,'0',STR_PAD_LEFT),'phone'=>(string)(7000000000+$i)];if($i%10===0){$d['openingBal']=100+$i;$d['obType']='Receivable';}$q->execute(['spa_clients','bulk'.$i,json_encode($d)]);}
$p->commit();`],{stdio:'inherit'});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CF_CHROMIUM||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const errors=[];
 const page=await (await browser.newContext({viewport:{width:1440,height:1000}})).newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:8099');
 await page.locator('#login-user').fill('admin');await page.locator('#login-pass').fill('ClinicTest-Only-123');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.locator('#auth-overlay').waitFor({state:'detached'});
 await page.goto('http://127.0.0.1:8099/aesthetics/receipts');
 await page.waitForFunction(()=>!document.documentElement.classList.contains('booting'));
 await page.waitForLoadState('networkidle');
 const t0=Date.now();
 await page.locator('#r-new').click();
 await page.locator('#pf-client-host li[data-i]').first().waitFor();
 const openMs=Date.now()-t0;
 const t1=Date.now();
 await page.locator('#pf-client').fill('Bulk Client 12340');
 await page.locator('#pf-client-host li[data-i]',{hasText:'Bulk Client 12340'}).first().dispatchEvent('mousedown');
 await page.waitForFunction(()=>/Total due from this client/.test(document.querySelector('#pf-due').textContent));
 const pickMs=Date.now()-t1;
 console.log('Record payment with 13k clients: open '+openMs+' ms, search+pick '+pickMs+' ms');
 assert.match(await page.locator('#pf-due').textContent(),/₹\s?12,440\.00/);
 assert.ok(openMs<3000,'Record payment opened in '+openMs+' ms');
 assert.ok(pickMs<3000,'Client search and pick took '+pickMs+' ms');
 assert.deepEqual(errors,[]);
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
