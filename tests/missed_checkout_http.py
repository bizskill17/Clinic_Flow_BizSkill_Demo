"""A forgotten punch-out never blocks the next day's punch-in."""
import http.client,json,os
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
HOST=os.environ.get('CF_TEST_HOST','127.0.0.1:8099');TODAY=datetime.now(ZoneInfo('Asia/Kolkata')).date()
def req(cookie='',branch='main',**data):
 c=http.client.HTTPConnection(HOST,timeout=30);c.request('POST','/api/index.php',json.dumps(data),{'Content-Type':'application/json','X-Clinic-Branch':branch,'Cookie':cookie});r=c.getresponse();out=json.loads(r.read());co=r.getheader('Set-Cookie');c.close();return r.status,out,co
def login(u):
 st,d,c=req(action='login',userId=u,password='ClinicTest-Only-123');assert st==200,d;return c.split(';')[0]
def call(cookie,ok=True,**data):
 st,d,_=req(cookie,action='hr',**data);assert (st==200)==ok,(st,d,data);return d
admin=login('admin');geo=dict(lat=26,lng=91,accuracy=10)
call(admin,op='save',kind='employees',data=dict(name='Manager',userId='manager',joining='2020-01-01',scheduledIn='09:00',scheduledOut='18:00',weeklyOff=[]))
user=login('manager')
old=(TODAY-timedelta(days=3)).isoformat();yday=(TODAY-timedelta(days=1)).isoformat()
# Two forgotten punch-outs: one three days ago and one yesterday (Admin keyed only the check-in).
for d in (old,yday):call(admin,op='correct',userId='manager',date=d,inAt=d+'T09:00',reason='Forgot to punch out')
st=call(user,op='personalAttendance')
assert st['missedCheckoutDate']==yday and not st['needsReview'] and st['record']['inAt'] is None,st
rec=call(user,op='punch',type='in',location=geo)['record'];assert rec['date']==TODAY.isoformat() and not rec.get('outAt')
rows={r['date']:r for r in call(admin,op='state')['data']['attendance'] if r['userId']=='manager'}
for d in (old,yday):assert rows[d].get('missedCheckout') is True and not rows[d].get('outAt'),rows[d]
st=call(user,op='personalAttendance');assert st['record']['date']==TODAY.isoformat() and st['record']['inAt'] and st['missedCheckoutDate'] is None,st
call(user,op='punch',type='in',location=geo,ok=False)
call(user,op='punch',type='out',location=geo)
# Admin can still put the real out time on a missed day; the mark goes away.
fixed=call(admin,op='correct',userId='manager',date=yday,inAt=yday+'T09:00',outAt=yday+'T18:00',reason='Left at 6')['record']
assert fixed['outAt'] and not fixed.get('missedCheckout'),fixed
# Forgot to end a break as well: the break is closed with the day, so Admin can still enter the out time.
import subprocess
call(admin,op='save',kind='employees',data=dict(name='Branch Admin',userId='branchadmin',joining='2020-01-01',scheduledIn='09:00',scheduledOut='18:00',weeklyOff=[]))
ba=login('branchadmin');call(ba,op='punch',type='in',location=geo);call(ba,op='punch',type='breakOut',location=geo)
d4=(TODAY-timedelta(days=4)).isoformat()
dsn=dict(x.split('=',1) for x in os.environ['CF_TEST_DSN'][6:].split(';') if '=' in x)
sql=("UPDATE docs SET data=JSON_SET(data,'$.date','%s','$.inAt','%sT09:00:00+05:30','$.breaks[0].outAt','%sT13:00:00+05:30') "
     "WHERE collection='hr_attendance' AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.userId'))='branchadmin'")%(d4,d4,d4)
subprocess.run(['mysql','-uroot','-h',dsn.get('host','127.0.0.1'),'-P',dsn.get('port','3306'),dsn['dbname'],'-e',sql],check=True)
assert call(ba,op='personalAttendance')['missedCheckoutDate']==d4
call(ba,op='punch',type='in',location=geo)
old_=[r for r in call(admin,op='state')['data']['attendance'] if r['userId']=='branchadmin' and r['date']==d4][0]
assert old_['missedCheckout'] and old_['breaks'][0]['inAt']==old_['breaks'][0]['outAt'],old_
call(admin,op='correct',userId='branchadmin',date=d4,inAt=d4+'T09:00',outAt=d4+'T18:00',reason='Left at 6')
print('Missed checkout checks passed')
