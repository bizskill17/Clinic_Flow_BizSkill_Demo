"""Integration tests against the isolated database seeded by tests/seed.php."""
import concurrent.futures, http.client, json, os
from datetime import datetime
from zoneinfo import ZoneInfo
TODAY=datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()
HOST=os.environ.get('CF_TEST_HOST','127.0.0.1:8099')
checks=0

def check(v,msg):
 global checks
 assert v,msg
 checks+=1

def request(method='POST',data=None,branch='main',cookie='',query=''):
 c=http.client.HTTPConnection(HOST,timeout=30)
 h={'Content-Type':'application/json','X-Clinic-Branch':branch}
 if cookie:h['Cookie']=cookie
 c.request(method,'/api/index.php'+query,json.dumps(data) if data is not None else None,h)
 r=c.getresponse();raw=r.read().decode();cookies=r.getheader('Set-Cookie');status=r.status
 try:body=json.loads(raw)
 except Exception:raise AssertionError((status,raw[:2000]))
 c.close();return status,body,cookies

def login(name):
 st,d,c=request(data={'action':'login','userId':name,'password':'ClinicTest-Only-123'})
 check(st==200,f'login {name}: {d}')
 return c.split(';')[0]

def api(cookie,data=None,branch='main',method='POST',query='',expected=200):
 st,d,_=request(method,data,branch,cookie,query)
 check(st==expected,f'{method} {data or query}: expected {expected}, got {st}: {d}')
 return d

def get(cookie,col,branch='main'):
 return api(cookie,branch=branch,method='GET',query='?collection='+col)['records']

def put(cookie,col,id,d,branch='main',expected=200):
 return api(cookie,{'collection':col,'id':id,'data':d},branch,expected=expected)

a=login('admin');ba=login('branchadmin');pha=login('pharmacy');north=login('northpharmacy');multi=login('multipha');doc=login('doctor');mgr=login('manager');northaes=login('northaes')
ctx=api(a,{'action':'branch_context'})
check(ctx['defaultBranchId']=='main' and ctx['branches'][0]['name']=='Main Branch','legacy default branch')
put(a,'branches','north',{'name':'North Branch','code':'NTH','status':'Active','prefixes':{}})
api(north,{'action':'branch_context'},branch='north')
check(get(a,'ae_invoices')[0]['no']=='INV-0007','legacy number retained')
check(get(a,'ae_invoices','north')==[],'new branch has no old invoices')
check(get(a,'ph_items','north')[0]['openingQty']==0,'new branch has zero opening stock')
check(get(a,'ph_items')[0]['openingQty']==20,'original opening stock retained')
check(get(a,'spa_clients','north')[0]['openingBal']==0,'client opening balance separated')
check(get(a,'ph_suppliers','north')[0]['openingBal']==0,'supplier opening separated')
check(get(a,'exp_vendors','north')[0]['openingBal']==0,'vendor opening separated')
item=get(a,'ph_items','north')[0];item['openingQty']=9
put(a,'ph_items','item1',item,'north')
check(get(a,'ph_items','north')[0]['openingQty']==9,'new branch opening saved')
check(get(a,'ph_items')[0]['openingQty']==20,'other branch opening unmodified')
check('branchOpenings' not in get(pha,'ph_items')[0],'opening maps not leaked')
api(pha,branch='north',method='GET',query='?collection=ph_items',expected=403)
api(north,branch='main',method='GET',query='?collection=ph_items',expected=403)
check(len(api(multi,{'action':'branch_context'})['branches'])==2,'multiple branch assignments')
get(multi,'ph_items','north')
for who in (pha,north,doc,mgr):api(who,{'action':'branch_dashboard'},branch='north' if who==north else 'main',expected=403)
put(ba,'branches','blocked',{'name':'Blocked','code':'BLK','status':'Active'},expected=403)
put(a,'branches','dup',{'name':'Dup','code':'NTH','status':'Active'},expected=403)
put(a,'branches','dup-prefix',{'name':'Dup Prefix','code':'DP','status':'Active','prefixes':{'INV':'MAIN-INV'}},expected=403)
put(a,'branches','main',{'name':'Main Branch','code':'MAIN','status':'Inactive'},expected=403)
for role in ['Admin','Branch Admin','Manager']:
 put(ba,'spa_users','escalate',{'name':'Escalate','userId':'esc','role':role,'status':'Active','password':'TestOnly123','branchIds':['main']},expected=403)
put(ba,'spa_users','outside',{'name':'Outside','userId':'out','role':'Pharmacy','status':'Active','password':'TestOnly123','branchIds':['north']},expected=403)
put(ba,'spa_users','permitted',{'name':'Permitted','userId':'permitted','phone':'9876543210','role':'Pharmacy','status':'Active','password':'TestOnly123','branchIds':['main'],'defaultBranchId':'main'})
put(ba,'spa_users','multipha',{'name':'multi','userId':'multipha','role':'Pharmacy','status':'Active','branchIds':['main']},expected=403)
api(mgr,{'collection':'spa_users','id':'admin','data':{}},expected=403)
check(all(r.get('userId')!='northpharmacy' for r in get(ba,'spa_users')),'other branch users hidden')
check(all('passwordHash' not in r for r in get(a,'spa_users')),'hashes never returned')
# Server ignores submitted serials and numbers, preserves issued ones and branch identity.
inv={'clientId':'client1','clientName':'Test Client','date':TODAY,'lines':[],'total':150,'seq':1,'no':'forged'}
r=put(a,'ae_invoices','main-new',inv)['record']
check(r['no']=='MAIN-INV-0008' and r['branchId']=='main','legacy-aware server numbering')
rn=put(a,'ae_invoices','north-new',inv,'north')['record']
check(rn['no']=='NTH-INV-0001','independent branch numbering')
put(a,'ae_invoices','north-new',{**inv,'branchId':'main'},'main',expected=403)
put(ba,'ae_invoices','main-new',{**r,'no':'changed','seq':1})
check(next(r for r in get(a,'ae_invoices') if r['id']=='main-new')['no']=='MAIN-INV-0008','edit retains issued number')
put(ba,'spa_receipts','bad-link',{'date':TODAY,'clientId':'client1','aeInvId':'north-new','amount':20},expected=403)
put(a,'spa_receipts','valid-link',{'date':TODAY,'clientId':'client1','aeInvId':'north-new','amount':20},'north')
put(a,'ae_invoices','bad-source',{**inv,'lines':[{'src':'con','srcId':'legacy-con'}]},'north',expected=403)
api(ba,{'action':'wa_send','group':'invoice','kind':'aeinv','docId':'north-new'},expected=403)
api(ba,{'action':'wa_get'},expected=403)
api(ba,method='GET',query='?collection=wa_inbox',expected=403)
api(ba,{'collection':'ae_invoices','id':'north-new'},method='DELETE',expected=403)
put(ba,'ae_appointments','foreign-staff',{'date':TODAY,'staffIds':['northpharmacy']},expected=403)
put(ba,'ae_appointments','foreign-aes',{'date':TODAY,'staffIds':['northaes']},expected=403)
# Parallel saves use distinct logins to avoid PHP's per-session serialization hiding races.
def make(i):
 return put(a if i%2 else ba,'ae_invoices','parallel-'+str(i),inv)['record']['no']
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex: numbers=list(ex.map(make,range(10)))
check(len(set(numbers))==10,'concurrent document numbers unique')
check(set(numbers)=={'MAIN-INV-'+str(n).zfill(4) for n in range(9,19)},'concurrent serial sequence contiguous')
# Cancellation compares a branch-only snapshot; another branch does not block or change it.
cols=['spa_invoices','spa_receipts','ph_receipts','ph_moves','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','dept_usage','spa_memberships','spa_redemptions','ph_supplier_payments','spa_mships','exp_expenses','exp_vendor_payments','ae_appointments','ph_items','dept_openings']
snap={c:get(a,c) for c in cols}
api(ba,{'action':'cancel_voucher','collection':'ae_invoices','id':'main-new','reason':'Test','snapshot':snap})
check(next(r for r in get(a,'ae_invoices') if r['id']=='main-new')['cancelled'],'branch admin cancellation')
check(not get(a,'ae_invoices','north')[0].get('cancelled'),'other branch untouched by cancel')
api(ba,{'action':'restore_voucher','collection':'ae_invoices','id':'main-new','reason':'Test restore'})
check(not next(r for r in get(a,'ae_invoices') if r['id']=='main-new').get('cancelled'),'restore remains scoped')
# Atomic bulk rollback on a forged cross-branch reference.
api(ba,{'action':'bulk','collection':'spa_receipts','records':[{'id':'bulk-good','data':{'clientId':'client1','date':TODAY,'amount':1}},{'id':'bulk-bad','data':{'clientId':'client1','aeInvId':'north-new','amount':1}}]},expected=403)
check(not any(r['id']=='bulk-good' for r in get(a,'spa_receipts')),'invalid import rolls back whole batch')
# Uploaded files and shared educational content use independent access checks.
for who,bid,fileid,expected in [(pha,'main','a',200),(pha,'main','b',403),(north,'north','a',403),(north,'north','b',200),(north,'north','c',403),(northaes,'north','c',200),(doc,'main','a',403)]:
 c=http.client.HTTPConnection(HOST,timeout=20)
 c.request('GET','/api/index.php?action=file&id='+fileid*32+'&branchId='+bid,headers={'Cookie':who})
 r=c.getresponse();r.read();check(r.status==expected,'file scope '+fileid+' expected '+str(expected));c.close()
api(ba,{'action':'file_delete','id':'b'*32},expected=403)
api(ba,{'action':'file_delete','id':'c'*32},expected=403)
api(ba,{'collection':'spa_users','id':'multipha'},method='DELETE',expected=403)
api(a,{'collection':'ph_items','id':'item1'},method='DELETE',expected=403)
api(ba,{'collection':'ph_items','id':'item1'},method='DELETE',expected=403)
# Revoked/empty assignments and deactivated branches must not fall back to Main.
# Phone and email are optional for staff, but a phone that is given must be 10 digits.
put(a,'spa_users','badphone',{'name':'Bad Phone','userId':'badphone','phone':'12345','role':'Pharmacy','status':'Active','branchIds':['main'],'password':'TestOnly123'},expected=403)
put(a,'spa_users','nophone',{'name':'No Phone','userId':'nophone','role':'Pharmacy','status':'Active','branchIds':['main'],'password':'TestOnly123'})
api(a,{'collection':'spa_users','id':'nophone'},method='DELETE')
put(a,'spa_users','multipleassign',{'name':'Multiple assignment','userId':'multipleassign','role':'Pharmacy','status':'Active','branchIds':['main','north'],'password':'TestOnly123'},expected=403)
put(a,'spa_users','noaccess',{'name':'No access','userId':'noaccess','role':'Pharmacy','status':'Active','branchIds':[],'password':'TestOnly123'},expected=403)
# The bundled startup response must match normal collection reads for every role.
for who,bid,collections in [(a,'main',['ae_invoices','spa_clients','ph_items','spa_users']), (ba,'main',['ae_invoices','spa_users']), (pha,'main',['ph_items','ph_moves']), (doc,'main',['ae_consultations','ae_sessions','spa_users']), (multi,'north',['ph_items','ph_moves'])]:
 bundle=api(who,{'action':'bootstrap'},branch=bid)
 check(bundle['branchId']==bid,'bootstrap branch identity')
 check('wa_inbox' not in bundle['collections'],'inbox is not on the startup path')
 for col in collections:
  normal=api(who,branch=bid,method='GET',query='?collection='+col)
  bundled=bundle['collections'][col]
  check(sorted(bundled['records'],key=lambda r:r['id'])==sorted(normal['records'],key=lambda r:r['id']),'bootstrap same permissions/projection as '+col)
  check(bundled['maxSeq']==normal['maxSeq'],'bootstrap same serial floor')
 check(all('passwordHash' not in r for r in bundle['collections'].get('spa_users',{}).get('records',[])),'bootstrap does not expose password hashes')
 check(all('branchOpenings' not in r for r in bundle['collections'].get('ph_items',{}).get('records',[])),'bootstrap does not expose other branch openings')
api(pha,{'action':'bootstrap'},branch='north',expected=403)
report=api(a,{'action':'branch_dashboard'})
check(len(report['branches'])==2,'dashboard contains all branches')
check('spa_users' not in report['collections'],'dashboard excludes account details')
# Job roles: Therapist and Front Desk get Aesthetics access; Housekeeping gets no module access.
for uid,role in [('therapist1','Therapist'),('frontdesk1','Front Desk'),('housekeeping1','Housekeeping')]:
 put(a,'spa_users',uid,{'name':role+' One','userId':uid,'phone':'9876500000','role':role,'status':'Active','branchIds':['main'],'password':'ClinicTest-Only-123'})
for uid in ['therapist1','frontdesk1']:
 api(login(uid),method='GET',query='?collection=ae_procedures')
 api(login(uid),method='GET',query='?collection=ph_suppliers',expected=403)
# Therapist has the same access as Consultant/Doctor; Front Desk keeps full Aesthetics access.
th=login('therapist1');fd=login('frontdesk1')
for who in [th,doc]:
 api(who,method='GET',query='?collection=exp_vendors',expected=403)
 put(who,'ae_invoices','thinv-'+str(id(who)),{'clientId':'client1','lines':[]},expected=403)
api(fd,method='GET',query='?collection=exp_vendors')
# Front Desk reads receipts (EMI dues, PKJ 18 Dec 2026) but cannot write them directly.
api(fd,method='GET',query='?collection=spa_receipts')
api(fd,method='GET',query='?collection=emi_settlements')
put(fd,'spa_receipts','fdrc',{'clientId':'client1','amount':1,'mode':'Cash'},expected=403)
hk=login('housekeeping1')
api(hk,method='GET',query='?collection=spa_clients',expected=403)
api(hk,method='GET',query='?collection=ae_procedures',expected=403)
api(hk,method='GET',query='?collection=exp_vendors',expected=403)
put(hk,'exp_categories','hkcat',{'name':'Housekeeping cat'},expected=403)
check(not any(c.startswith('exp_') for c in api(hk,{'action':'bootstrap'})['collections']),'housekeeping startup excludes expenses')
# Accounts > Reports (PKJ, 24 Dec 2026): Accountant sees every branch, Branch Admin only the assigned one.
put(a,'spa_users','acct1',{'name':'Asha Accounts','userId':'acct1','phone':'9876500002','role':'Accountant','status':'Active','branchIds':['main'],'password':'ClinicTest-Only-123'})
ac=login('acct1')
put(a,'exp_categories','salcat',{'name':'Salaries','adminOnly':True,'status':'Active'})
for bid in ('main','north'):
 put(a,'exp_expenses','acsal-'+bid,{'date':TODAY,'catId':'salcat','catName':'Salaries','adminOnly':True,'amount':54321,'total':54321,'paidNow':True,'mode':'Cash'},bid)
 put(a,'exp_expenses','actea-'+bid,{'date':TODAY,'catName':'Tea','amount':10,'total':10,'paidNow':True,'mode':'Cash'},bid)
 put(a,'cash_entries','open-'+bid,{'branchId':bid,'type':'Opening cash','date':TODAY,'amount':100})
put(a,'cash_entries','added',{'branchId':'main','type':'Cash added','date':'2026-12-01','amount':5})
put(a,'sales_targets','2026-12',{'month':'2026-12','branches':{'main':111,'north':222},'staff':{'pharmacy':333,'northaes':444}})
put(a,'ae_consultations','acnote',{'date':TODAY,'clientId':'client1','staffIds':['doctor'],'status':'Complete','doctor':'doctor','notes':'PRIVATE-NOTE'})
full=api(a,{'action':'branch_dashboard'});ar=api(ac,{'action':'branch_dashboard'});br=api(ba,{'action':'branch_dashboard'})
ids=lambda r,c:{x['id'] for x in r['collections'].get(c,[])}
check({'acsal-main','actea-north'}<=ids(full,'exp_expenses'),'Super Admin gets every expense')
check({b['id'] for b in ar['branches']}=={'main','north'} and [b['id'] for b in br['branches']]==['main'],'report branches by role')
check({'actea-main','actea-north','acsal-main','acsal-north'}<=ids(ar,'exp_expenses'),'accountant: every expense of every branch')
check({'actea-main','acsal-main'}<=ids(br,'exp_expenses') and not {'actea-north','acsal-north'}&ids(br,'exp_expenses'),'Branch Admin: every expense of the own branch only')
check('acsal-main' not in {x['id'] for x in get(ba,'exp_expenses')},'the Expenses page still hides admin-only expenses')
check(ids(br,'cash_entries')=={'open-main','added'} and ids(ar,'cash_entries')=={'open-main','open-north','added'},'cash entries by branch')
t=[x for x in br['collections']['sales_targets'] if x['id']=='2026-12'][0]
check(t['branches']=={'main':111} and t['staff']=={'pharmacy':333},'Branch Admin gets the own targets only')
for c,rows in br['collections'].items():
 check(all(x.get('branchId','main')=='main' for x in rows),'Branch Admin report has no other branch in '+c)
 check(all(set(x.get('branchOpenings') or {})<={'main'} for x in rows),'no other branch openings in '+c)
check('passwordHash' not in json.dumps([full['staff'],ar['staff'],br['staff']]) and 'spa_users' not in ar['collections'],'staff names only')
check('northaes' not in {x['id'] for x in br['staff']} and 'northaes' in {x['id'] for x in ar['staff']},'staff by branch')
check('PRIVATE-NOTE' not in json.dumps([ar,br]) and 'acnote' in ids(ar,'ae_consultations'),'reports carry no medical notes')
check('phone' not in ar['collections']['spa_clients'][0],'reports carry no client phone numbers')
api(ba,{'action':'branch_dashboard','branchId':'north'},branch='north');check([b['id'] for b in api(ba,{'action':'branch_dashboard'},branch='north')['branches']]==['main'],'asking for another branch changes nothing')
# direct reads stay closed; the accountant opens nothing else
for who in (ac,ba):
 for c in ('cash_entries','sales_targets'):api(who,method='GET',query='?collection='+c,expected=403)
for c in ('spa_clients','spa_users','exp_expenses','exp_categories','ae_invoices','spa_receipts','wa_log','ph_items'):
 api(ac,method='GET',query='?collection='+c,expected=403);put(ac,c,'acx',{'name':'x','date':TODAY},expected=403)
check(set(api(ac,{'action':'bootstrap'})['collections'])=={'branches','spa_business'},'accountant start-up data')
put(ac,'spa_business','profile',{'name':'x'},expected=403)
# cash entries: the accountant enters, back-dates and deletes any of them; a Branch Admin adds bank deposits of the own branch
dep=lambda **k:{'branchId':'north','type':'Bank deposit','date':TODAY,'amount':40,**k}
put(ac,'cash_entries','acdep',dep());put(ac,'cash_entries','acdep',dep(amount=45,date='2026-12-01'))
put(ac,'cash_entries','acold',dep(date='2026-12-01'));put(ac,'cash_entries','acadd',dep(type='Cash added',date='2026-12-02'))
put(ac,'cash_entries','open-north',{'branchId':'north','type':'Opening cash','date':'2026-12-01','amount':150})
for bad in (dep(type='Opening cash'),dep(type='Other'),dep(branchId='nowhere'),dep(amount=-1),dep(date='x')):put(ac,'cash_entries','acbad',bad,expected=403)
put(ac,'cash_entries','added',dep(branchId='main'),expected=403)
for i in ('acold','acadd'):api(ac,{'collection':'cash_entries','id':i},method='DELETE')
check(not {'acold','acadd'}&ids(api(a,{'action':'branch_dashboard'}),'cash_entries'),'accountant deletes cash entries')
api(ac,{'collection':'spa_clients','id':'client1'},method='DELETE',expected=403)
put(ac,'sales_targets','2026-12',{'branches':{}},expected=403);api(ac,{'collection':'sales_targets','id':'2026-12'},method='DELETE',expected=403)
put(ba,'cash_entries','badep',dep(branchId='main'));put(ba,'cash_entries','badep',dep(branchId='main',amount=41))
for i,bad in (('bax',dep()),('acdep',dep()),('acdep',dep(branchId='main')),('bax',dep(branchId='main',date='2026-12-01')),('bax',dep(branchId='main',type='Cash added')),('open-main',{'branchId':'main','type':'Opening cash','date':TODAY,'amount':1}),('added',dep(branchId='main'))):put(ba,'cash_entries',i,bad,expected=403)
api(ba,{'action':'bulk','collection':'cash_entries','records':[{'id':'babulk','data':dep()}]},expected=403)
api(ba,{'collection':'cash_entries','id':'badep'},method='DELETE',expected=403)
put(ba,'sales_targets','bax',{'branches':{}},expected=403)
# only the Super Admin gives, changes or removes the role
api(ba,{'collection':'spa_users','id':'baacct','data':{'name':'B','userId':'baacct','role':'Accountant','status':'Active','branchIds':['main'],'password':'ClinicTest-Only-123'}},expected=403)
api(ba,{'collection':'spa_users','id':'acct1','data':{'name':'B','userId':'acct1','role':'HR','status':'Active','branchIds':['main'],'password':'ClinicTest-Only-123'}},expected=403)
api(ba,{'collection':'spa_users','id':'acct1'},method='DELETE',expected=403)
for c,i in (('cash_entries','open-main'),('cash_entries','open-north'),('cash_entries','added'),('cash_entries','acdep'),('cash_entries','badep'),('sales_targets','2026-12'),('ae_consultations','acnote'),('exp_expenses','acsal-main'),('exp_expenses','actea-main')):api(a,{'collection':c,'id':i},method='DELETE')
for i in ('acsal-north','actea-north'):api(a,{'collection':'exp_expenses','id':i},branch='north',method='DELETE')
# Appointments list doctors and therapists of every branch: a north-only user still sees main's.
northusers={u['id'] for u in get(northaes,'spa_users',branch='north')}
check({'doctor','therapist1'}<=northusers,'doctors and therapists of other branches are visible for appointments')
check(not {'frontdesk1','housekeeping1','pharmacy'}&northusers,'other branch non-doctor staff stay hidden')
nu={u['id']:u for u in get(northaes,'spa_users',branch='north')}
check(nu['doctor'].get('branchIds')==['main'] and nu['admin'].get('branchIds')==['main'],'other-branch staff keep their real branch, not the current one')
put(a,'spa_users','badrole',{'name':'Bad Role','userId':'badrole','phone':'9876500001','role':'Gardener','status':'Active','branchIds':['main'],'password':'ClinicTest-Only-123'},expected=400)
# Branch dropdowns put the branch with the most clients first.
check(api(a,{'action':'branch_context'})['branches'][0]['id']=='main','main has most clients, so it is listed first')
for i in (1,2):put(a,'spa_clients','order'+str(i),{'name':'Order Client '+str(i),'phone':'900000010'+str(i),'homeBranchId':'north'})
check([b['id'] for b in api(a,{'action':'branch_context'})['branches']][:2]==['north','main'],'branch with more clients comes first')
check([b['id'] for b in api(a,{'action':'branch_dashboard'})['branches']][:2]==['north','main'],'Organization dashboard uses the same branch order')
for i in (1,2):api(a,{'collection':'spa_clients','id':'order'+str(i)},method='DELETE')
print(f'PASS: {checks} branch API assertions',flush=True)
