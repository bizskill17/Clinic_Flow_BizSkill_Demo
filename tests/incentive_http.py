"""HR incentive report and settings checks (fixtures from tests/incentive_seed.php)."""
import http.client,json,os,subprocess
HOST=os.environ.get('CF_TEST_HOST','127.0.0.1:8099');checks=0
subprocess.run(['php','tests/incentive_seed.php'],check=True)
def req(cookie='',branch='main',**data):
 c=http.client.HTTPConnection(HOST,timeout=30);c.request('POST','/api/index.php',json.dumps(data),{'Content-Type':'application/json','X-Clinic-Branch':branch,'Cookie':cookie});r=c.getresponse();out=json.loads(r.read());co=r.getheader('Set-Cookie');c.close();return r.status,out,co
def login(u):
 st,d,c=req(action='login',userId=u,password='ClinicTest-Only-123');assert st==200,d;return c.split(';')[0]
def call(cookie,branch='main',ok=True,**data):
 global checks
 st,d,_=req(cookie,branch,action='hr',**data);assert (st==200)==ok,(st,d,data);checks+=1;return d
def totals(d):
 t={}
 for r in d['rows']:t[r['userId']]=round(t.get(r['userId'],0)+r['incentive'],2)
 return t
def kinds(d,uid):return sorted((r['type'],r['docNo'],r['incentive']) for r in d['rows'] if r['userId']==uid)
admin=login('admin');staff=login('pharmacy');ba=login('branchadmin')
d=call(admin,op='incentives',month='2025-03',reportBranch='main')
# doctor: 75% of 700 consult + 5% exec and 3% sale on Peel + 5% of half of one upfront Laser session (1800/2)
assert totals(d)['doctor']==round(525+50+30+45,2),kinds(d,'doctor')
# therapist: 3% of 4500 + 3% of 900 (shared session) + 3% of 1800 (2nd upfront session); 3rd session not covered, cancelled session ignored
assert totals(d)['inctherapist']==round(135+27+54,2),kinds(d,'inctherapist')
# Pharmacy referred the consultation (ignored) and the Hydrafacial (3% of 4500)
assert totals(d)['pharmacy']==135,kinds(d,'pharmacy')
assert not any(r['docNo']=='INV-9002' for r in d['rows'])
assert not any(r['branchId']=='north' for r in d['rows'])
assert totals(call(admin,op='incentives',month='2025-03',reportBranch='all'))['doctor']==650+100
call(admin,op='incentives',month='2025-3',ok=False)
# employees only see their own incentive
own=call(staff,op='incentives',month='2025-03')
assert own['rows'] and all(r['userId']=='pharmacy' for r in own['rows'])
call(staff,op='incentives',month='2025-03',reportBranch='north',ok=False)
# settings: Main Admin only, validated, branch override and "both" switch
call(ba,op='saveIncentive',data={},ok=False)
call(admin,op='saveIncentive',data={'rates':{'Therapist':{'exec':150}}},ok=False)
call(admin,op='saveIncentive',data={'branchRates':{'nowhere':{'Therapist':{'exec':5}}}},ok=False)
saved=call(admin,op='saveIncentive',data={'rates':{'Therapist':{'exec':4}},'branchRates':{'north':{'Consultant/Doctor':{'exec':10}}},'both':False})['record']
assert saved['rates']['Therapist']['exec']==4 and saved['rates']['Consultant/Doctor']['con']==75 and saved['both'] is False
d=call(admin,op='incentives',month='2025-03',reportBranch='all')
assert totals(d)['inctherapist']==round(180+36+72,2),kinds(d,'inctherapist')
assert totals(d)['doctor']==round(525+50+45+200,2),kinds(d,'doctor')
assert any(s['id']=='incentive' for s in call(admin,op='state')['data']['settings'])
assert call(admin,op='state')['canEditIncentive'] is True and call(ba,op='state')['canEditIncentive'] is False
call(admin,op='saveIncentive',data={'both':True})
# per-unit: 4 of 6 units come from upfront bills (2 at 100 + 2 at 200), 2 units billed by visit (400): 5% of (200+400) + 5% of 400
d=call(admin,op='incentives',month='2025-04',reportBranch='main')
assert totals(d)['doctor']==round(0.05*600+0.05*400,2),kinds(d,'doctor')
# "Also a doctor": a Super Admin with the tick earns the doctor rates; without it, the Admin rates (sale only)
def user_save(data):
 st,d,_=req(admin,action='collection',collection='spa_users',id='doctor',data=data);assert st==200,d
c=http.client.HTTPConnection(HOST,timeout=30);c.request('GET','/api/index.php?collection=spa_users',headers={'X-Clinic-Branch':'main','Cookie':admin});doc=[u for u in json.loads(c.getresponse().read())['records'] if u['id']=='doctor'][0];c.close()
base=dict({k:v for k,v in doc.items() if k not in('id','assignmentReadOnly')},branchIds=(doc.get('branchIds') or ['main'])[:1])
user_save(dict(base,role='Admin',alsoDoctor=True))
assert totals(call(admin,op='incentives',month='2025-03',reportBranch='main'))['doctor']==650
user_save(dict(base,role='Admin',alsoDoctor=False))
assert totals(call(admin,op='incentives',month='2025-03',reportBranch='main'))['doctor']==30
user_save(dict(base,alsoDoctor=False))
print(f'Incentive API: {checks} checks passed')
