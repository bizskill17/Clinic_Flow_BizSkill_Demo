"""HR branch isolation, attendance and approval integration checks."""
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
 save('employees',dict(name=uid,code=uid,userId=uid,joining='2020-01-01',shiftId=shift['id'],weeklyOff=[],entitlements={type_['id']:12},opening={},openingYear=TODAY.year))
call(staff,op='save',kind='types',data={'name':'Bad','days':99},ok=False)
call(ba,branch='north',op='state',ok=False)
call(north,op='state',ok=False)
call(admin,op='save',kind='employees',data=dict(name='Wrong',code='X',userId='northpharmacy',joining='2020-01-01',shiftId=shift['id']),ok=False)
save('settings',dict(lat=26,lng=91,radius=100))
call(staff,op='punch',type='in',location={},ok=False)
call(staff,op='punch',type='in',location=dict(lat=26,lng=91,accuracy=900),ok=False)
a=call(staff,op='punch',type='in',location=dict(lat=27,lng=91,accuracy=10))['record'];assert a['inLocation']['outside'] and a['inAt'].endswith('+05:30')
call(staff,op='punch',type='in',location=dict(lat=26,lng=91,accuracy=10),ok=False)
geo=dict(lat=26,lng=91,accuracy=10)
call(staff,op='punch',type='breakIn',location=geo,ok=False)
for i in range(2):
 call(staff,op='punch',type='breakOut',location=geo)
 call(staff,op='punch',type='breakOut',location=geo,ok=False)
 call(staff,op='punch',type='out',location=geo,ok=False)
 call(staff,op='punch',type='breakIn',location=geo)
completed=call(staff,op='punch',type='out',location=geo)['record']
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
call(admin,op='decision',id=la['id'],status='Approved',ok=False)
assert call(ba,op='decision',id=la['id'],status='Approved')['record']['status']=='Approved'
la2=leave(admin,start+timedelta(days=1))['record']
call(admin,op='decision',id=la2['id'],status='Rejected',remarks='Self rejection',ok=False)
call(ba,op='decision',id=la2['id'],status='Rejected',ok=False)
assert call(ba,op='decision',id=la2['id'],status='Rejected',remarks='Not approved')['record']['status']=='Rejected'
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
assert not call(admin,branch='north',op='state')['data']['attendance']
# The same settings ID and employee-day ID must remain independent between branches.
save('settings',dict(lat=20,lng=80,radius=500),branch='north')
assert call(admin,op='state')['data']['settings'][0]['lat']==26
assert call(admin,branch='north',op='state')['data']['settings'][0]['lat']==20
northshift=save('shifts',dict(name='North shift',start='10:00',end='19:00',grace=10,halfHours=4),branch='north')
for branch,sid in [('main',shift['id']),('north',northshift['id'])]:
 save('employees',dict(name='Multi',code='MULTI',userId='multipha',joining='2020-01-01',shiftId=sid,weeklyOff=[]),branch=branch)
mult=login('multipha')
for branch in ['main','north']:call(mult,branch=branch,op='punch',type='in',location=dict(lat=26,lng=91,accuracy=10))
assert len(call(mult,op='state')['data']['attendance'])==1
assert len(call(mult,branch='north',op='state')['data']['attendance'])==1

# Employee setup and attendance must work without code, shift or reporting manager.
simple=save('employees',dict(name='Doctor',userId='doctor',joining='2020-01-01',weeklyOff=[]))
doc=login('doctor')
punch=call(doc,op='punch',type='in',location=dict(lat=26,lng=91,accuracy=10))['record']
assert punch['late'] is False and not punch['shift']
call(doc,op='punch',type='out',location=dict(lat=26,lng=91,accuracy=10))
call(admin,op='correct',userId='doctor',date=yday,inAt=yday+'T09:00',outAt=yday+'T17:00',reason='No shift required')

# Holiday deletion is restricted to branch admins and removes only the selected branch copy.
holiday=save('holidays',dict(name='Delete test',date=str(start+timedelta(days=4))),branchIds=['main','north'])
call(staff,op='deleteHoliday',id=holiday['id'],ok=False)
call(admin,op='deleteHoliday',id='not-found',ok=False)
call(ba,op='deleteHoliday',id=holiday['id'])
assert not any(h['id']==holiday['id'] for h in call(admin,op='state')['data']['holidays'])
assert any(h['id']==holiday['id'] for h in call(admin,branch='north',op='state')['data']['holidays'])
call(admin,op='deleteHoliday',id=holiday['id'],ok=False)
print(f'HR API: {checks} checks passed')
