"""Organisation-wide HR, attendance and approval integration checks."""
import http.client,json,os,concurrent.futures
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
HOST=os.environ.get('CF_TEST_HOST','127.0.0.1:8099');TODAY=datetime.now(ZoneInfo('Asia/Kolkata')).date();checks=0

def req(cookie='',branch='main',**data):
 c=http.client.HTTPConnection(HOST,timeout=30);c.request('POST','/api/index.php',json.dumps(data),{'Content-Type':'application/json','X-Clinic-Branch':branch,'Cookie':cookie});r=c.getresponse();raw=r.read();out=json.loads(raw);co=r.getheader('Set-Cookie');c.close();return r.status,out,co

def login(u):
 st,d,c=req(action='login',userId=u,password='ClinicTest-Only-123');assert st==200;return c.split(';')[0]
def call(cookie,branch='main',ok=True,**data):
 global checks
 st,d,_=req(cookie,branch,action='hr',**data);assert (st==200)==ok,(st,d,data);checks+=1;return d
admin=login('admin');staff=login('pharmacy');north=login('northpharmacy');ba=login('branchadmin')
def save(kind,data,branch='main',**kw):return call(admin,branch,op='save',kind=kind,data=data,**kw)['record']
shift=save('shifts',dict(name='Day',start='09:00',end='18:00',grace=15,halfHours=4))
type_=save('types',dict(name='Casual',days=12))
for uid in ['pharmacy','admin']:
 save('employees',dict(name=uid,code=uid,userId=uid,joining='2020-01-01',scheduledIn='09:00',scheduledOut='18:00',shiftId=shift['id'],weeklyOff=[],entitlements={type_['id']:12},opening={},openingYear=TODAY.year))
call(staff,op='save',kind='types',data={'name':'Bad','days':99},ok=False)
assert call(admin,op='userFormDetails',id='pharmacy')['employee']['scheduledIn']=='09:00'
call(staff,op='userFormDetails',id='pharmacy',ok=False)
assert 'salary' not in call(ba,op='userFormDetails',id='pharmacy')['employee']
call(ba,branch='north',op='state',ok=False)
assert call(ba,op='state')['manage']
assert all(e['userId']=='northpharmacy' for e in call(north,branch='north',op='state')['data']['employees'])
assert any(e['userId']=='northpharmacy' and e.get('automatic') for e in call(admin,op='state')['data']['employees'])
st=call(admin,op='state');assert [b['id'] for b in st['reportBranches']][0]=='main','HR branch list starts with the branch with most clients'
save('settings',dict(locationBranchId='main',lat=26,lng=91,radius=100))
call(staff,op='punch',type='in',location={},ok=False)
a=call(staff,op='punch',type='in',location=dict(lat=27,lng=91,accuracy=900))['record'];assert a['inAt'].endswith('+05:30')
assert a['inLocation']['accuracy']==900
call(staff,op='punch',type='in',location=dict(lat=26,lng=91,accuracy=10),ok=False)
geo=dict(lat=26,lng=91,accuracy=10)
call(staff,op='punch',type='breakIn',location=geo,ok=False)
for i in range(2):
 call(staff,op='punch',type='breakOut',location=dict(geo,accuracy=500))
 call(staff,op='punch',type='breakOut',location=geo,ok=False)
 call(staff,op='punch',type='out',location=geo,ok=False)
 call(staff,op='punch',type='breakIn',location=dict(geo,accuracy=1000))
completed=call(staff,op='punch',type='out',location=dict(geo,accuracy=1500))['record']
assert completed['outLocation']['accuracy']==1500
assert len(completed['breaks'])==2 and all(b.get('inAt') for b in completed['breaks'])
assert completed['breakMinutes']>=0 and completed['hours']>=0
call(staff,op='punch',type='out',location=dict(lat=26,lng=91,accuracy=10),ok=False)
start=TODAY+timedelta(days=2)
if start.year!=TODAY.year:start=TODAY-timedelta(days=3)
def apply(cookie,date):return call(cookie,op='leave',from_=date)
def leave(cookie,date,**kw):return call(cookie,op='leave',**{'from':str(date),'to':str(date),'typeId':type_['id'],'reason':'Personal',**kw})
l=leave(staff,start)['record'];assert l['status']=='Pending'
leave(staff,start,ok=False)
call(staff,op='decision',id=l['id'],status='Approved',ok=False)
call(north,branch='north',op='decision',id=l['id'],status='Approved',ok=False)
call(admin,op='decision',id=l['id'],status='Approved',remarks='Approved')
call(admin,op='decision',id=l['id'],status='Approved',ok=False)
s=call(staff,op='state');assert s['balances']['pharmacy'][type_['id']]==11;assert len(s['data']['employees'])==1
la=leave(admin,start)['record']
own_approved=call(admin,op='decision',id=la['id'],status='Approved')['record'];assert own_approved['status']=='Approved' and own_approved['decidedBy']=='admin' and own_approved['decidedAt']
call(ba,op='decision',id=la['id'],status='Approved',ok=False)
la2=leave(admin,start+timedelta(days=1))['record']
call(admin,op='decision',id=la2['id'],status='Rejected',ok=False)
own_rejected=call(admin,op='decision',id=la2['id'],status='Rejected',remarks='Self rejection')['record'];assert own_rejected['status']=='Rejected' and own_rejected['decidedBy']=='admin' and own_rejected['decidedAt']
la3=leave(admin,start+timedelta(days=2))['record'];call(ba,op='decision',id=la3['id'],status='Rejected',remarks='Not approved')
l2=leave(staff,start+timedelta(days=1),halfDay=True)['record'];call(staff,op='decision',id=l2['id'],status='Cancelled')
assert call(staff,op='state')['balances']['pharmacy'][type_['id']]==11
save('holidays',dict(name='Shared holiday',date=str(start+timedelta(days=3))),branchIds=['main','north'])
assert any(h['name']=='Shared holiday' for h in call(admin,branch='north',op='state')['data']['holidays'])
leave(staff,start+timedelta(days=3),ok=False)
yday=str(TODAY-timedelta(days=1))
call(staff,op='correct',userId='pharmacy',date=yday,inAt=yday+'T09:00',outAt=yday+'T17:00',reason='Fix',ok=False)
call(admin,op='correct',userId='pharmacy',date=yday,inAt=yday+'T09:00',outAt=yday+'T17:00',reason='',ok=False)
call(admin,op='correct',userId='pharmacy',date=yday,inAt=yday+'T09:00',outAt=yday+'T17:00',reason='Forgot to punch')
s=call(staff,op='state');assert len(s['data']['audit'])==1 and all(x['userId']=='pharmacy' for x in s['data']['attendance']);assert any(x.get('hours')==8 for x in s['data']['attendance'])
north_context=call(admin,branch='north',op='state')
assert north_context['allReports'] and north_context['reportBranch']=='all'
assert north_context['data']['attendance']==call(admin,op='state')['data']['attendance']
assert all(x['reportBranchId']=='north' for x in call(admin,branch='north',op='state',reportBranch='north')['data']['attendance'])
assert all(x['reportBranchId']=='main' for x in call(admin,branch='north',op='state',reportBranch='main')['data']['attendance'])
assert all(x['reportBranchId']=='main' for x in call(admin,op='state',reportBranch='main')['data']['attendance'])
call(north,branch='north',op='state',reportBranch='all',ok=False)
call(north,branch='north',op='state',reportBranch='main',ok=False)
# A user can punch without HR setup and check out from another branch context.
mult=login('multipha')
call(mult,branch='main',op='punch',type='in',location=geo)
call(mult,branch='north',op='punch',type='in',location=geo,ok=False)
call(mult,branch='north',op='punch',type='out',location=geo)
assert call(mult,op='state')['data']['attendance']
assert not call(mult,branch='north',op='state')['data']['attendance']

# Employee setup and attendance must work without code, shift or reporting manager.
simple=save('employees',dict(name='Doctor',userId='doctor',joining='2020-01-01',scheduledIn='09:00',scheduledOut='18:00',weeklyOff=[]))
doc=login('doctor')
punch=call(doc,op='punch',type='in',location=dict(lat=26,lng=91,accuracy=10))['record']
assert punch['shift']['start']=='09:00' and punch['shift']['end']=='18:00'
call(doc,op='punch',type='out',location=dict(lat=26,lng=91,accuracy=10))
call(admin,op='correct',userId='doctor',date=yday,inAt=yday+'T09:00',outAt=yday+'T17:00',reason='No shift required')

# Holiday deletion is restricted to branch admins and removes only the selected branch copy.
holiday=save('holidays',dict(name='Delete test',date=str(start+timedelta(days=4))),branchIds=['main','north'])
call(staff,op='deleteHoliday',id=holiday['id'],ok=False)
call(admin,op='deleteHoliday',id='not-found',ok=False)
call(ba,op='deleteHoliday',id=holiday['id'])
assert not any(h['id']==holiday['id'] for h in call(admin,op='state')['data']['holidays'])
assert not any(h['id']==holiday['id'] for h in call(admin,branch='north',op='state')['data']['holidays'])
call(admin,op='deleteHoliday',id=holiday['id'],ok=False)
# Only Main Admin may delete leave, including approved leave.
assert call(admin,op='state')['canDeleteLeave']
assert not call(ba,op='state')['canDeleteLeave']
assert call(admin,op='state')['canDecideOwnLeave'] is True
assert call(ba,op='state')['canDecideOwnLeave'] is False
assert call(staff,op='state')['canDecideOwnLeave'] is False
ba_day=start+timedelta(days=8)
if ba_day.weekday()==6:ba_day+=timedelta(days=1)  # Branch admin has the default Sunday weekly off.
ba_leave=leave(ba,ba_day,typeId='')['record']
call(ba,op='decision',id=ba_leave['id'],status='Approved',ok=False)
call(ba,op='decision',id=ba_leave['id'],status='Rejected',remarks='Self rejection',ok=False)
assert call(admin,op='decision',id=ba_leave['id'],status='Rejected',remarks='Not approved')['record']['status']=='Rejected'
call(staff,op='deleteLeave',id=l['id'],ok=False)
call(ba,op='deleteLeave',id=l['id'],ok=False)
call(admin,op='deleteLeave',id=l['id'])
assert not any(x['id']==l['id'] for x in call(staff,op='state')['data']['leaves'])
assert call(staff,op='state')['balances']['pharmacy'][type_['id']]==12
call(admin,op='deleteLeave',id=l['id'],ok=False)
# Attendance exemption is independent of role and does not remove historical records or leave eligibility.
assert call(admin,op='userFormDetails',id='doctor')['employee']['attendanceApplicable'] is True
save('employees',dict(simple,attendanceApplicable='No'))
assert call(admin,op='userFormDetails',id='doctor')['employee']['attendanceApplicable'] is False
assert call(doc,op='personalAttendance')['eligible'] is False
assert call(doc,op='state')['attendanceApplicable'] is False
assert not any(x['userId']=='doctor' for x in call(admin,op='state')['data']['attendance'])
assert 'doctor' in call(admin,op='state')['balances']
call(doc,op='punch',type='in',location=geo,ok=False)
save('employees',dict(simple,attendanceApplicable='Yes'))
assert call(doc,op='personalAttendance')['eligible'] is True
assert any(x['userId']=='doctor' for x in call(admin,op='state')['data']['attendance'])
print(f'HR API: {checks} checks passed')
