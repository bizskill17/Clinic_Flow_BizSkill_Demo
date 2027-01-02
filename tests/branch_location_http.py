"""Each branch has its own attendance location. Punches are never blocked, only marked (PKJ, 2 Jan 2027)."""
import http.client,json,os
HOST=os.environ.get('CF_TEST_HOST','127.0.0.1:8099')
def req(cookie='',branch='main',**data):
 c=http.client.HTTPConnection(HOST,timeout=30);c.request('POST','/api/index.php',json.dumps(data),{'Content-Type':'application/json','X-Clinic-Branch':branch,'Cookie':cookie});r=c.getresponse();out=json.loads(r.read());co=r.getheader('Set-Cookie');c.close();return r.status,out,co
def login(u):
 st,d,c=req(action='login',userId=u,password='ClinicTest-Only-123');assert st==200,d;return c.split(';')[0]
def call(cookie,ok=True,branch='main',**data):
 st,d,_=req(cookie,branch,action='hr',**data);assert (st==200)==ok,(st,d,data);return d
admin=login('admin');ba=login('branchadmin');mult=login('multipha')
def setloc(cookie,branch,ok=True,**d):return call(cookie,ok,op='save',kind='settings',data=dict(locationBranchId=branch,**d))
def clear():
 # Start each round without today's record of this user.
 for r in call(admin,op='state')['data']['attendance']:
  if r['userId']=='multipha':call(admin,op='deleteAttendance',id=r['id'])
def punch(type_,lat,acc=10,branch='main'):
 r=call(mult,branch=branch,op='punch',type=type_,location=dict(lat=lat,lng=91,accuracy=acc))['record'];return r['inLocation' if type_=='in' else 'outLocation']
setloc(admin,'main',lat=26,lng=91,radius=200);setloc(admin,'north',lat='',lng='',radius=200)
locs={b['id']:b for b in call(admin,op='state')['branchLocations']};assert locs['main']['lat']==26 and locs['main']['radius']==200 and locs['north']['lat']=='' and locs['north']['radius']==50,locs
# 0.001 degree of latitude is about 111 metres.
clear();l=punch('in',26.001);assert l['distance']==111 and not l['outside'] and not l['unclear'],l
l=punch('out',26.0126,branch='north');assert l['outside'] and 1390<l['distance']<1410,l  # punch-out is checked against the day's branch
clear();l=punch('in',26.003,acc=50);assert l['outside'],l
l=punch('out',26.003,acc=500);assert l['unclear'] and not l['outside'],l
# A branch without a location is not checked; its own location is used once set.
clear();l=punch('in',40,branch='north');assert l['distance'] is None and not l['outside'] and not l['unclear'],l
setloc(admin,'north',lat=40,lng=91,radius=200);l=punch('out',40);assert l['distance']==0 and not l['outside'],l
# Removing the location turns the check off again.
setloc(admin,'north',lat='',lng='',radius=200);clear();assert punch('in',26,branch='north')['distance'] is None
# At 50 metres: about 78 m away with a 30 m GPS error cannot be told apart, 111 m can.
setloc(admin,'main',lat=26,lng=91);assert {b['id']:b for b in call(admin,op='state')['branchLocations']}['main']['radius']==50
clear();l=punch('in',26.0007,acc=30);assert l['unclear'] and not l['outside'],l
l=punch('out',26.001,acc=30);assert l['outside'],l
for bad in (dict(lat=26,lng='',radius=200),dict(lat=95,lng=91,radius=200),dict(lat=26,lng=91,radius=5),dict(lat=26,lng=91,radius='x')):setloc(admin,'main',ok=False,**bad)
setloc(admin,'nowhere',ok=False,lat=26,lng=91,radius=200)
# A Branch Admin sets only the assigned branch; other staff none.
assert [b['id'] for b in call(ba,op='state')['branchLocations']]==['main'];setloc(ba,'main',lat=26,lng=91,radius=200);setloc(ba,'north',ok=False,lat=26,lng=91,radius=200)
setloc(mult,'main',ok=False,lat=26,lng=91,radius=200)
st=call(mult,op='state');assert st['branchLocations']==[] and not any(s['id'].startswith('location') for s in st['data']['settings'])
clear();print('Branch location checks passed')
