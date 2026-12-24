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
nctx=api(north,{'action':'branch_context'},branch='north')
check([b['id'] for b in nctx['branches']]==['north'] and nctx['branchNames'].get('main')=='Main Branch' and nctx['branchNames'].get('north')=='North Branch','one-branch user still gets every branch name for labels')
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
api(ba,{'action':'branch_dashboard'},expected=403)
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
