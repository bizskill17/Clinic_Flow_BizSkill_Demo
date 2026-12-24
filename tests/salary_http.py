"""Salary slips: day rules, extras, locking, numbering, payment and corrections (Main Admin only). Uses January to March 2025."""
import http.client,json,os,subprocess
from datetime import datetime
from zoneinfo import ZoneInfo
HOST=os.environ.get('CF_TEST_HOST','127.0.0.1:8099');TODAY=datetime.now(ZoneInfo('Asia/Kolkata')).date();checks=0
def req(cookie='',branch='main',**data):
 c=http.client.HTTPConnection(HOST,timeout=30);c.request('POST','/api/index.php',json.dumps(data),{'Content-Type':'application/json','X-Clinic-Branch':branch,'Cookie':cookie});r=c.getresponse();out=json.loads(r.read());co=r.getheader('Set-Cookie');c.close();return r.status,out,co
def login(u):
 st,d,c=req(action='login',userId=u,password='ClinicTest-Only-123');assert st==200,d;return c.split(';')[0]
def call(cookie,ok=True,**data):
 global checks
 st,d,_=req(cookie,action='hr',**data);assert (st==200)==ok,(st,d,data);checks+=1;return d
php=r"""
$p=new PDO(getenv('CF_TEST_DSN'),'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);$q=$p->prepare('REPLACE INTO docs VALUES(?,?,?,NOW(3))');
$f=function($c,$id,$d)use($q){$q->execute([$c,$c==='spa_users'?$id:sha1('hr-global|'.$id),json_encode($d+['id'=>$id,'branchId'=>'hr-global'])]);};
foreach(['salone'=>'Therapist','salfixed'=>'Consultant/Doctor','salleft'=>'Front Desk','salnone'=>'Pharmacy'] as $id=>$role)$q->execute(['spa_users',$id,json_encode(['name'=>$id,'userId'=>$id,'role'=>$role,'status'=>$id==='salleft'?'Inactive':'Active','branchIds'=>['main']])]);
$e=['joining'=>'2025-01-01','weeklyOff'=>[0],'scheduledIn'=>'09:00','scheduledOut'=>'18:00'];
$f('hr_employees','e1',$e+['userId'=>'salone','salary'=>31000,'clHistory'=>[['effectiveFrom'=>'2025-01-01','opening'=>1]]]);
$f('hr_employees','e2',$e+['userId'=>'salfixed','salary'=>50000,'attendanceApplicable'=>false]);
$f('hr_employees','e3',$e+['userId'=>'salleft','salary'=>31000,'leaving'=>'2025-01-10']);
$f('hr_employees','e4',$e+['userId'=>'salnone']);
$f('hr_holidays','h1',['name'=>'Holiday','date'=>'2025-01-14']);
$pol=$p->query("SELECT data FROM docs WHERE collection='hr_settings' AND id='".sha1('hr-global|policy')."'")->fetchColumn();
$f('hr_settings','policy',['clEffective'=>'2025-01-01','clCredit'=>0,'clLimit'=>1]+(json_decode((string)$pol,true)?:[]));
// January 2025 has 31 days and 4 Sundays: worked on every other day except the 14th (holiday), 15th (leave) and 16th (absent); no punch-out on the 17th.
for($d=1;$d<=31;$d++){$date=sprintf('2025-01-%02d',$d);if((int)date('w',strtotime($date))===0||in_array($d,[14,15,16],true))continue;
 $r=['date'=>$date,'inAt'=>$date.'T09:00:00+05:30','late'=>false];if($d!==17)$r['outAt']=$date.'T18:00:00+05:30';$f('hr_attendance','a'.$d,$r+['userId'=>'salone']);$f('hr_attendance','l'.$d,$r+['userId'=>'salleft']);}
$f('hr_leaves','v1',['userId'=>'salone','status'=>'Approved','typeId'=>'','from'=>'2025-01-15','to'=>'2025-01-15','days'=>1,'dayUnits'=>['2025-01-15'=>1],'reason'=>'x']);
$f('hr_leaves','v2',['userId'=>'salone','status'=>'Pending','typeId'=>'','from'=>'2025-01-16','to'=>'2025-01-16','days'=>1,'reason'=>'x']);
"""
subprocess.run(['php','-r',php],check=True)
admin=login('admin')
def rows(month='2025-01',**kw):return {r['userId']:r for r in call(admin,op='salaryList',month=month,**kw)['rows']}
# Main Admin only
for u in ('branchadmin','pharmacy'):
 c=login(u);call(c,ok=False,op='salaryList',month='2025-01');call(c,ok=False,op='salaryExtras',id='x',data={})
r=rows()
d=r['salone']['figures']['days']
assert (d['present'],d['weeklyOff'],d['holiday'],d['clUsed'],d['absent'],d['payable'])==(24,4,1,1,1,30),d
assert d['missing']==['2025-01-17'] and r['salone']['pendingLeave']==1
assert r['salone']['figures']['net']==30000 and r['salone']['status']=='Draft','a draft without any create step'
assert r['salfixed']['figures']['days']['payable']==31 and r['salfixed']['figures']['net']==50000,'attendance not applicable: full salary'
assert r['salleft']['figures']['days']['payable']==10 and r['salleft']['figures']['net']==10000,'nothing is paid after the last working day'
assert 'salleft' not in rows('2025-02') and r['salnone']['salarySet'] is False and r['salnone']['status']==''
assert rows(reportBranch='north').keys().isdisjoint({'salone','salfixed'})
call(admin,ok=False,op='salaryList',month='2099-01');call(admin,ok=False,op='salaryList',month='2025-13')
# drafts and extras
call(admin,ok=False,op='salaryExtras',id=r['salnone']['id'],data={'bonus':1})
import hashlib
slip=lambda uid,month:'sal-'+month+'-'+hashlib.sha1(uid.encode()).hexdigest()
for bad in (slip('salone','2099-01'),slip('salone','2024-12'),slip('salleft','2025-02'),slip('nobody','2025-01'),'x'):call(admin,ok=False,op='salaryExtras',id=bad,data={'bonus':1})
sid=rows()['salone']['id']
call(admin,ok=False,op='salaryExtras',id=sid,data={'pf':-5});call(admin,ok=False,op='salaryExtras',id=sid,data={'bonus':'abc'})
call(admin,op='salaryExtras',id=sid,data={'bonus':'500','otherEarn':'','advance':2000,'pt':150,'otherDed':10.5,'otherDedLabel':'Uniform','note':'Test'})
f=rows()['salone']['figures'];assert f['net']==28339.5 and [x['label'] for x in f['deductions']]==['Advance recovery','Professional tax','Uniform'],f
subprocess.run(['php','-r',php.split('foreach([')[0]+"$f('hr_salary','"+slip('salfixed','2025-03')+"',['userId'=>'salfixed','month'=>'2025-03','status'=>'Draft','extras'=>['bonus'=>700],'adjustments'=>[],'history'=>[['action'=>'Created','at'=>'2025-03-31T10:00:00+05:30','by'=>'admin']]]);"],check=True)
x=rows('2025-03')['salfixed'];assert x['status']=='Draft' and x['figures']['net']==50700 and x['extras']=={'bonus':700},x
# finalise: the figures must be the ones shown, and deductions cannot exceed earnings
call(admin,ok=False,op='salaryFinalise',items=[{'id':sid,'net':1}])
call(admin,op='salaryExtras',id=sid,data={'advance':99999});call(admin,ok=False,op='salaryFinalise',items=[{'id':sid,'net':30000-99999}])
call(admin,op='salaryExtras',id=sid,data={'advance':2000})
call(admin,ok=False,op='salaryPay',id=sid,date='2025-02-01',mode='UPI')
s=call(admin,op='salaryFinalise',items=[{'id':sid,'net':28000}])['records'][0];no=s['no'];assert no.endswith('-SAL-0001') and s['status']=='Final',s
other=rows();second=call(admin,op='salaryFinalise',items=[{'id':other[k]['id'],'net':other[k]['figures']['net']} for k in ('salfixed','salleft')])['records'];assert [x['no'][-4:] for x in second]==['0002','0003']
call(admin,ok=False,op='salaryExtras',id=sid,data={})
# a new salary does not change or flag a locked slip; changed attendance flags the difference only
emp=[e for e in call(admin,op='state')['data']['employees'] if e['userId']=='salone'][0]
call(admin,op='save',kind='employees',data=dict(emp,salary=62000));x=rows()['salone'];assert x['figures']['net']==28000 and x['difference']==0,x
call(admin,op='correct',userId='salone',date='2025-01-16',inAt='2025-01-16T09:00',outAt='2025-01-16T18:00',reason='Was present')
x=rows()['salone'];assert x['figures']['net']==28000 and x['difference']==1000,x
# not paid: reopen with a reason, same number afterwards
call(admin,ok=False,op='salaryReopen',id=sid);call(admin,op='salaryReopen',id=sid,reason='Attendance fixed')
call(admin,op='save',kind='employees',data=dict(emp,salary=31000))
x=rows()['salone'];assert x['status']=='Draft' and x['figures']['net']==29000 and x['no']==no
assert call(admin,op='salaryFinalise',items=[{'id':sid,'net':29000}])['records'][0]['no']==no
# payment
for bad in (dict(date='2024-12-31',mode='UPI'),dict(date='2099-01-01',mode='UPI'),dict(date='2025-02-01',mode='Other')):call(admin,ok=False,op='salaryPay',id=sid,**bad)
call(admin,ok=False,op='salaryCarry',id=sid)
call(admin,op='salaryPay',id=sid,date='2025-02-01',mode='UPI',reference='R1');assert rows()['salone']['payment']=={'date':'2025-02-01','mode':'UPI','reference':'R1'}
call(admin,ok=False,op='salaryReopen',id=sid,reason='x');call(admin,ok=False,op='salaryCarry',id=sid)
# paid: the difference goes to the next open slip, once
att=[a for a in call(admin,op='state')['data']['attendance'] if a['userId']=='salone' and a['date'] in('2025-01-30','2025-01-31')]
for a in att:call(admin,op='deleteAttendance',id=a['id'])
assert rows()['salone']['difference']==-2000
assert call(admin,op='salaryCarry',id=sid)['addedTo']=='February 2025'
x=rows()['salone'];assert x['difference']==0 and x['figures']['net']==29000 and x['status']=='Paid'
feb=rows('2025-02')['salone'];assert feb['status']=='Draft' and feb['adjustments'][0]['amount']==-2000 and {'label':'Adjustment for January 2025','amount':2000} in feb['figures']['deductions']
call(admin,op='correct',userId='salone',date='2025-01-31',inAt='2025-01-31T09:00',reason='Forgot');assert rows()['salone']['difference']==1000,'a day without punch-out is paid'
call(admin,op='salaryCarry',id=sid);assert rows('2025-02')['salone']['adjustments'][0]['amount']==-1000
call(admin,op='salaryExtras',id=feb['id'],data={},removeAdjustments=[sid]);assert rows()['salone']['difference']==-1000,'removed adjustment is owed again'
# undo paid needs a reason; history keeps every step
call(admin,ok=False,op='salaryUnpay',id=sid);call(admin,op='salaryUnpay',id=sid,reason='By mistake')
h=[x['action'] for x in rows()['salone']['history']];assert h[:6]==['Finalised','Reopened','Finalised','Marked as paid','Difference of -2,000.00 added to February 2025','Difference of 1,000.00 added to February 2025'] and h[-1]=='Payment removed',h
# two missed punch-outs in a draft month (used by the browser test)
for day in ('03','04'):call(admin,op='correct',userId='salone',date='2025-02-'+day,inAt='2025-02-'+day+'T09:00',reason='Forgot')
assert rows('2025-02')['salone']['missing']==['2025-02-03','2025-02-04']
# a month that is not over cannot be finalised (except on its last day)
now=TODAY.strftime('%Y-%m');cur=rows(now)['salfixed']
import calendar
call(admin,ok=TODAY.day==calendar.monthrange(TODAY.year,TODAY.month)[1],op='salaryFinalise',items=[{'id':cur['id'],'net':cur['figures']['net']}])
# Last Working Day: checked against joining, blocks punch-in, not readable through the generic record API
call(admin,ok=False,op='save',kind='employees',data=dict(emp,leaving='2024-01-01'))
st,_,_=req(admin,action='collection',collection='hr_salary',id='x',data={'a':1});assert st!=200
print(f'Salary slips API: {checks} checks passed')
