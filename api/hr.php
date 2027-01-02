<?php
// HR uses dedicated actions so generic collection writes cannot bypass approval or GPS rules.
declare(strict_types=1);
require_once __DIR__.'/incentive.php';
require_once __DIR__.'/salary.php';
function hrNow(): DateTimeImmutable {return new DateTimeImmutable('now',new DateTimeZone('Asia/Kolkata'));}
function hrDate(string $v): string {$d=DateTimeImmutable::createFromFormat('!Y-m-d',$v,new DateTimeZone('Asia/Kolkata'));if(!$d||$d->format('Y-m-d')!==$v)throw new DomainException('Enter a valid date.');return $v;}
// HR is organisation-wide. Legacy branch rows remain stored in their original keys.
function hrRows(PDO $p,string $c,string $bid): array {
 $q=$p->prepare('SELECT id,data FROM docs WHERE collection=?');$q->execute(['hr_'.$c]);$o=[];
 foreach($q as $r){$d=json_decode($r['data'],true)?:[];if(!$d)continue;$d['id']=$d['id']??$r['id'];$o[]=$d;}
 usort($o,function($a,$b){$rank=fn($r)=>($r['branchId']??'')==='hr-global'?0:(($r['branchId']??'')==='main'?1:2);return ($rank($a)<=>$rank($b))?:strcmp($b['updatedAt']??'',$a['updatedAt']??'')?:strcmp($a['branchId']??'',$b['branchId']??'');});
 if(in_array($c,['employees','settings','holidays'],true)){$seen=[];$o=array_values(array_filter($o,function($r)use(&$seen,$c){$key=$c==='employees'?$r['userId']:($c==='holidays'?$r['date']:$r['id']);if(isset($seen[$key]))return false;$seen[$key]=true;return true;}));}
 return $o;
}
function hrUsers(PDO $p): array {$q=$p->query("SELECT id,data FROM docs WHERE collection='spa_users'");$out=[];foreach($q as $r){$u=json_decode($r['data'],true)?:[];if(($u['status']??'Active')!=='Active')continue;$out[]=['id'=>$r['id'],'name'=>$u['name']??$u['userId']??$r['id'],'role'=>$u['role']??'','branchIds'=>branchUserIds($u)];}return $out;}
function hrDefaultEmployee(array $u): array {return ['id'=>'auto-'.sha1($u['id']),'userId'=>$u['id'],'name'=>$u['name']??$u['userId']??$u['id'],'joining'=>hrNow()->format('Y-m-d'),'weeklyOff'=>[0],'status'=>'Active','automatic'=>true];}
function hrEmployees(PDO $p,string $bid): array {$rows=hrRows($p,'employees',$bid);$out=[];foreach(hrUsers($p) as $u){$e=[];foreach($rows as $r)if($r['userId']===$u['id']){$e=$r;break;}if(!$e){$e=hrDefaultEmployee($u);foreach(['attendance','leaves'] as $collection)foreach(hrRows($p,$collection,$bid) as $history)if(($history['userId']??'')===$u['id']){$date=$history['date']??$history['from']??$e['joining'];if($date<$e['joining'])$e['joining']=$date;}}$e['attendanceApplicable']=$e['attendanceApplicable']??true;$e['name']=$u['name'];$e['userType']=($u['role']??'')==='Admin'?'Admin':(($u['role']??'')==='HR'?'HR':'Employee');$out[]=$e;}return $out;}
function hrPut(PDO $p,string $c,string $bid,array $d): array {$d['branchId']=$bid;$d['updatedAt']=hrNow()->format(DATE_ATOM);$q=$p->prepare('INSERT INTO docs VALUES(?,?,?,NOW(3)) ON DUPLICATE KEY UPDATE data=VALUES(data),updated_at=NOW(3)');$q->execute(['hr_'.$c,sha1($bid.'|'.$d['id']),json_encode($d,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)]);return $d;}
function hrFind(array $rows,string $id): array {foreach($rows as $r)if($r['id']===$id)return $r;return [];}
function hrEmployee(PDO $p,string $bid,string $uid): array {foreach(hrEmployees($p,$bid) as $r)if($r['userId']===$uid)return $r;return [];}
function hrWeeklyOffAt(array $emp,string $date): array {$days=$emp['weeklyOff']??[0];$best='';foreach($emp['weeklyOffHistory']??[] as $r)if($r['effectiveFrom']<=$date&&$r['effectiveFrom']>$best){$best=$r['effectiveFrom'];$days=$r['days'];}return $days;}
function hrDays(array $leave,array $emp,array $holidays): array {$o=[];$start=new DateTimeImmutable($leave['from']);$end=new DateTimeImmutable($leave['to']);for($d=$start;$d<=$end;$d=$d->modify('+1 day')){$date=$d->format('Y-m-d');if(in_array((int)$d->format('w'),hrWeeklyOffAt($emp,$date),true))continue;if(array_filter($holidays,fn($h)=>$h['date']===$date))continue;$o[$date]=!empty($leave['halfDay'])?.5:1;}return $o;}
// Balance is calendar-year entitlement plus an explicit opening adjustment for that year.
function hrAvailable(PDO $p,string $bid,array $emp,array $type,int $year,string $exclude='',?array $leaves=null,?array $holidays=null): float {$used=0;foreach(($leaves??hrRows($p,'leaves',$bid)) as $l)if($l['id']!==$exclude&&$l['userId']===$emp['userId']&&$l['typeId']===$type['id']&&$l['status']==='Approved')foreach(($l['dayUnits']??hrDays($l,$emp,$holidays??hrRows($p,'holidays',$bid))) as $date=>$n)if((int)substr($date,0,4)===$year)$used+=$n;return (float)($emp['entitlements'][$type['id']]??$type['days'])+((int)($emp['openingYear']??0)===$year?(float)($emp['opening'][$type['id']]??0):0)-$used;}
function hrGeo(array $g,array $settings,array $policy=[]): array {foreach(['lat','lng','accuracy'] as $k)if(!isset($g[$k])||!is_numeric($g[$k])||!is_finite((float)$g[$k]))throw new DomainException('Allow location access and try again.');$lat=(float)$g['lat'];$lng=(float)$g['lng'];$acc=(float)$g['accuracy'];if(abs($lat)>90||abs($lng)>180||$acc<0)throw new DomainException('Invalid GPS coordinates. Allow location access and try again.');$dist=null;$radius=(float)($settings['radius']??HR_DEFAULT_RADIUS);if(isset($settings['lat'],$settings['lng'])&&$settings['lat']!==''&&$settings['lng']!==''){$a=sin(deg2rad($lat-(float)$settings['lat'])/2)**2+cos(deg2rad($lat))*cos(deg2rad((float)$settings['lat']))*sin(deg2rad($lng-(float)$settings['lng'])/2)**2;$dist=round(6371000*2*asin(sqrt(min(1,$a))));}// Every punch is accepted. It is outside only when even the GPS error cannot bring it within the allowed distance; otherwise it is unclear.
 $far=$dist!==null&&$dist>$radius;$outside=$far&&$dist-$acc>$radius;$result=['lat'=>$lat,'lng'=>$lng,'accuracy'=>$acc,'distance'=>$dist,'outside'=>$outside,'unclear'=>$far&&!$outside];
 $address=hrReverseAddress($lat,$lng,$policy);if($address!==''){$result['address']=$address;$result['shortAddress']=$address;}return $result;}
// Allowed distance in metres for a branch that has no location yet (PKJ, 2 Jan 2027). Saved branches keep their own number.
const HR_DEFAULT_RADIUS=50;
// Attendance location of one branch, kept in HR settings as "location-<branch id>". No coordinates = punches there are not checked.
function hrBranchLocation(array $settings,string $branch): array {return hrFind($settings,'location-'.$branch);}
// Super Admin sets every active branch; a Branch Admin only the assigned ones.
function hrLocationBranches(PDO $p,array $u): array {return array_values(array_filter(branchSortByClients($p,branchRows($p)),fn($b)=>($b['status']??'Active')==='Active'&&(admin($u)||(branchAdmin($u)&&in_array($b['id'],branchUserIds($u),true)))));}
function hrReverseAddress(float $lat,float $lng,array $policy,bool $strict=false): string {
 $key=$policy['locationApiKey']??'';$provider=$policy['locationProvider']??'google';
 if($key===''){if($strict)throw new DomainException('Configure a location API key in HR Settings first.');return '';}
 if(!function_exists('curl_init')){if($strict)throw new DomainException('PHP cURL is not enabled on the hosting server.');return '';}
 $url=$provider==='geoapify'?'https://api.geoapify.com/v1/geocode/reverse?'.http_build_query(['lat'=>$lat,'lon'=>$lng,'apiKey'=>$key,'format'=>'json']):'https://maps.googleapis.com/maps/api/geocode/json?'.http_build_query(['latlng'=>$lat.','.$lng,'key'=>$key]);
 $ch=curl_init($url);curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>6,CURLOPT_FOLLOWLOCATION=>false]);$raw=curl_exec($ch);$status=(int)curl_getinfo($ch,CURLINFO_HTTP_CODE);curl_close($ch);
 if(!is_string($raw)||$status!==200){if($strict)throw new DomainException('Location API request failed (HTTP '.$status.'). Check provider, key, restrictions and quota.');return '';}
 $geo=json_decode($raw,true);$row=$geo['results'][0]??[];$parts=[];
 if($provider==='geoapify'){foreach(['name','housenumber','street','suburb','district','neighbourhood','neighborhood'] as $k){$v=trim((string)($row[$k]??''));if($v!=='')$parts[]=$v;}
  $exclude=array_filter(array_map(fn($k)=>strtolower(trim((string)($row[$k]??''))),['city','state','postcode','country','county']));$parts=array_values(array_filter($parts,fn($v)=>!in_array(strtolower($v),$exclude,true)));
 }elseif(($geo['status']??'')==='OK'){foreach(($row['address_components']??[]) as $component){$types=$component['types']??[];if(array_intersect($types,['locality','administrative_area_level_1','administrative_area_level_2','administrative_area_level_3','postal_code','postal_code_suffix','country']))continue;if(array_intersect($types,['point_of_interest','establishment','premise','subpremise','street_number','route','neighborhood','sublocality','sublocality_level_1','sublocality_level_2','sublocality_level_3','sublocality_level_4','sublocality_level_5'])){$v=trim((string)($component['long_name']??''));if($v!=='')$parts[]=$v;}}}
 $unique=[];foreach($parts as $v){$k=strtolower($v);if(!isset($unique[$k]))$unique[$k]=$v;}$address=implode(', ',array_values($unique));
 if(!is_string($address)||trim($address)===''){if($strict)throw new DomainException('Location API returned no address. Check the API configuration or try another location.');return '';}
 return substr(trim($address),0,500);
}
function hrReportBranch(array $row,array $assignments): string {
 $saved=(string)($row['reportBranchId']??'');if($saved!=='')return $saved;
 $legacy=(string)($row['branchId']??'');if($legacy!==''&&$legacy!=='hr-global')return $legacy;
 $ids=$assignments[$row['userId']??'']??[];return count($ids)===1?$ids[0]:'unassigned';
}
function hrValidateEmployeeDetails(PDO $p,array $u,array $target,array $d,array $other,string $bid): array {
   hrDate((string)($d['joining']??''));
   $d['leaving']=trim((string)($d['leaving']??''));if($d['leaving']==='')unset($d['leaving']);elseif(hrDate($d['leaving'])<$d['joining'])throw new DomainException('Last Working Day cannot be before the Joining Date.');
   $applicable=$d['attendanceApplicable']??$other['attendanceApplicable']??true;
   if(!in_array($applicable,[true,false,'Yes','No'],true))throw new DomainException('Choose Yes or No for Attendance Applicable.');
   $d['attendanceApplicable']=($applicable===true||$applicable==='Yes');
   $d['name']=$target['name']??$target['userId']??$target['id'];$d['status']=$target['status']??'Active';
   $d['userType']=admin($target)?'Admin':(($target['role']??'')==='HR'?'HR':'Employee');
   if(!admin($u)){if(isset($other['salary']))$d['salary']=$other['salary'];else unset($d['salary']);}elseif(isset($d['salary'])&&$d['salary']!==''){if(!is_numeric($d['salary'])||!is_finite((float)$d['salary'])||(float)$d['salary']<0)throw new DomainException('Enter a valid salary.');$d['salary']=round((float)$d['salary'],2);}else unset($d['salary']);
   foreach(['weeklyOffHistory','clHistory'] as $key){$rows=$d[$key]??$other[$key]??[];if(!is_array($rows)||count($rows)>200)throw new DomainException('Invalid schedule history.');$seen=[];$cleanRows=[];foreach($rows as $r){$date=hrDate((string)($r['effectiveFrom']??''));if(isset($seen[$date]))throw new DomainException('Duplicate effective date in schedule.');$seen[$date]=true;if($key==='weeklyOffHistory'){$days=$r['days']??[];if(!is_array($days))throw new DomainException('Invalid weekly off.');foreach($days as $day)if(!is_int($day)||$day<0||$day>6)throw new DomainException('Invalid weekly off.');$cleanRows[]=['effectiveFrom'=>$date,'days'=>array_values(array_unique($days))];}else{$n=$r['opening']??null;if(!is_numeric($n)||!is_finite((float)$n)||$n<0||abs($n*2-round($n*2))>0.00001)throw new DomainException('Opening CL must be a nonnegative multiple of half a day.');$cleanRows[]=['effectiveFrom'=>$date,'opening'=>(float)$n];}}usort($cleanRows,fn($a,$b)=>strcmp($a['effectiveFrom'],$b['effectiveFrom']));$d[$key]=$cleanRows;}

   $d['weeklyOff']=array_values(array_unique(array_map('intval',(array)($d['weeklyOff']??[0]))));foreach($d['weeklyOff'] as $v)if($v<0||$v>6)throw new DomainException('Invalid weekly off.');
   foreach(['entitlements','opening'] as $field){$d[$field]=(array)($d[$field]??[]);foreach($d[$field] as $v)if(!is_numeric($v)||!is_finite((float)$v)||($field==='entitlements'&&(float)$v<0))throw new DomainException('Enter a valid leave balance.');}
   $d['status']=($d['status']??'Active')==='Inactive'?'Inactive':'Active';
   foreach(['scheduledIn','scheduledOut'] as $k){$d[$k]=trim((string)($d[$k]??''));if($d[$k]!==''&&!preg_match('/^([01][0-9]|2[0-3]):[0-5][0-9]$/',$d[$k]))throw new DomainException('Enter valid scheduled times.');}
   if($d['scheduledIn']===''||$d['scheduledOut']===''||$d['scheduledIn']===$d['scheduledOut'])throw new DomainException('In Time and Out Time are required and must differ.');
   $d['designation']=trim((string)($d['designation']??''));
   $d['department']=trim((string)($d['department']??''));
   foreach(['lateGrace','earlyGrace'] as $k){$v=$d[$k]??(hrFind(hrRows($p,'settings',$bid),'policy')[$k]??15);if(!is_numeric($v)||$v<0||$v>180||floor((float)$v)!=(float)$v)throw new DomainException('Grace must be 0–180 whole minutes.');$d[$k]=(int)$v;}
 return $d;
}
function hrUserFormDetails(PDO $p,array $actor,string $id): array {
 if(!admin($actor)&&!branchAdmin($actor))throw new DomainException('Not permitted.');
 $target=$id!==''?findUser($p,$id):null;
 if($id!==''&&(!$target||(!admin($actor)&&(admin($target)||array_diff(branchUserIds($target),branchUserIds($actor))))))throw new DomainException('Not permitted.');
 $d=$target?hrEmployee($p,'hr-global',$id):[];
 if(!$d&&$target){foreach(hrRows($p,'employees','hr-global') as $row)if($row['userId']===$id){$d=$row;break;}}
 if(!$d)$d=['joining'=>hrNow()->format('Y-m-d'),'weeklyOff'=>[0]];
 if(!admin($actor))unset($d['salary']);
 $policy=hrFind(hrRows($p,'settings','hr-global'),'policy');
 return ['employee'=>$d,'today'=>hrNow()->format('Y-m-d'),'defaultIn'=>$policy['defaultIn']??'09:00','defaultOut'=>$policy['defaultOut']??'18:00','salaryAllowed'=>admin($actor)];
}
function hrSaveUserFormDetails(PDO $p,array $actor,string $id,array $target,array $details): void {
 $bid='hr-global';$other=hrEmployee($p,$bid,$id);
 if(!$other)foreach(hrRows($p,'employees',$bid) as $row)if($row['userId']===$id){$other=$row;break;}
 $d=array_merge($other,array_intersect_key($details,array_flip(['attendanceApplicable','joining','leaving','scheduledIn','scheduledOut','salary','weeklyOffHistory','clHistory'])));
 $d['id']=!empty($other['id'])&&empty($other['automatic'])?$other['id']:bin2hex(random_bytes(12));$d['userId']=$id;unset($d['automatic']);
 $target['id']=$id;$d=hrValidateEmployeeDetails($p,$actor,$target,$d,$other,$bid);
 hrPut($p,'employees',$other['branchId']??$bid,$d);
}
function hrHandle(PDO $p,array $u,array $in,string $method): void {
 if($method!=='POST')respond(405,['error'=>'Use POST.']);
 try {
 $bid='hr-global';$manage=admin($u)||branchAdmin($u);$uid=(string)$u['id'];$canDeleteAttendance=admin($u);$op=(string)($in['op']??'state');
 $activeBranch=branchCurrent($p,$u);$canReport=$manage||($u['role']??'')==='HR';$allReports=admin($u)||($canReport&&in_array(DEFAULT_BRANCH,branchUserIds($u),true));$assignments=[];foreach(hrUsers($p) as $person)$assignments[$person['id']]=$person['branchIds'];$recordBranch=fn($r)=>hrReportBranch($r,$assignments);$writeAllowed=fn($r)=>admin($u)||$recordBranch($r)===$activeBranch;$targetAllowed=fn($id)=>admin($u)||in_array($activeBranch,$assignments[$id]??[],true);
 if($op==='userFormDetails'){respond(200,hrUserFormDetails($p,$u,(string)($in['id']??'')));}
 if($op==='incentives'){
  $month=(string)($in['month']??'');if(!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/',$month))throw new DomainException('Choose a valid month.');
  $branchIds=array_column(branchRows($p),'id');$scope=(string)($in['reportBranch']??($allReports?'all':$activeBranch));
  if($scope!==$activeBranch&&(!$allReports||($scope!=='all'&&!in_array($scope,$branchIds,true))))throw new DomainException('You cannot view reports for this branch.');
  $settings=hrIncSettings(hrRows($p,'settings',$bid));
  $rows=hrIncRows($p,$settings,$month,fn($b)=>$scope==='all'||$b===$scope);
  if(!$canReport)$rows=array_values(array_filter($rows,fn($r)=>$r['userId']===$uid));
  respond(200,['month'=>$month,'reportBranch'=>$scope,'rows'=>$rows,'settings'=>$settings,'canEdit'=>admin($u)]);
 }
 if($op==='saveIncentive'){
  if(!admin($u))throw new DomainException('Only Main Admin can change incentive rates.');
  $clean=hrIncClean((array)($in['data']??[]),array_column(branchRows($p),'id'));
  $p->beginTransaction();$rec=hrPut($p,'settings',$bid,$clean);$p->commit();respond(200,['record'=>hrIncSettings([$rec])]);
 }
 if(str_starts_with($op,'salary'))hrSalaryHandle($p,$u,$in,$op);
 if($op==='personalAttendance'){
  $today=hrNow()->format('Y-m-d');$now=hrNow()->format(DATE_ATOM);$emp=hrEmployee($p,$bid,$uid);
  $own=array_values(array_filter(hrRows($p,'attendance',$bid),fn($r)=>empty($r['isDeleted'])&&($r['userId']??'')===$uid));
  $openAll=array_values(array_filter($own,fn($r)=>!empty($r['inAt'])&&empty($r['outAt'])&&empty($r['missedCheckout'])));
  // An open day from before today no longer blocks today: the page offers Punch In, which marks that day as a missed checkout.
  $open=array_values(array_filter($openAll,fn($r)=>($r['date']??'')>=$today));
  $missed=array_values(array_filter($openAll,fn($r)=>($r['date']??'')<$today));usort($missed,fn($a,$b)=>strcmp($b['date']??'',$a['date']??''));
  $todayRows=array_values(array_filter($own,fn($r)=>($r['date']??'')===$today));
  $r=$open[0]??$todayRows[0]??[];$breaks=[];
  foreach($r['breaks']??[] as $b)$breaks[]=['outAt'=>$b['outAt']??null,'inAt'=>$b['inAt']??null];
  respond(200,['today'=>$today,'now'=>$now,'attendanceApplicable'=>($emp['attendanceApplicable']??true),'eligible'=>($emp['attendanceApplicable']??true)&&!empty($emp)&&($emp['status']??'Active')==='Active'&&($emp['joining']??'9999-12-31')<=$today&&(($emp['leaving']??'')===''||$emp['leaving']>=$today),'needsReview'=>count($open)>1,'missedCheckoutDate'=>$missed[0]['date']??null,'activeBranch'=>$activeBranch,'record'=>['date'=>$r['date']??null,'inAt'=>$r['inAt']??null,'outAt'=>$r['outAt']??null,'branchId'=>$r?$recordBranch($r):null,'breaks'=>$breaks,'locationCaptured'=>!empty($r['inLocation'])]]);
 }
 if($op==='state'){
  $branches=array_map(fn($r)=>['id'=>$r['id'],'name'=>$r['name']],array_values(array_filter(branchSortByClients($p,branchRows($p)),fn($r)=>$allReports||$r['id']===$activeBranch)));
  $scope=(string)($in['reportBranch']??($allReports?'all':$activeBranch));
  if($scope!==$activeBranch&&(!$allReports||($scope!=='all'&&!in_array($scope,array_column($branches,'id'),true))))throw new DomainException('You cannot view reports for this branch.');
  $data=[];foreach(['employees','shifts','types','holidays','attendance','leaves','audit','settings'] as $c)$data[$c]=$c==='employees'?hrEmployees($p,$bid):hrRows($p,$c,$bid);
  $data['attendance']=array_values(array_filter($data['attendance'],fn($r)=>empty($r['isDeleted'])));
  $fullLeaves=$data['leaves'];$fullAttendance=$data['attendance'];
  $exempt=array_column(array_filter($data['employees'],fn($e)=>($e['attendanceApplicable']??true)===false),'userId');
  $data['attendance']=array_values(array_filter($data['attendance'],fn($r)=>!in_array($r['userId'],$exempt,true)));
  $ownPunch=['open'=>false,'onBreak'=>false,'done'=>false];foreach($fullAttendance as $r){if($r['userId']!==$uid)continue;if(!empty($r['inAt'])&&empty($r['outAt'])&&empty($r['missedCheckout'])){$ownPunch['open']=true;foreach($r['breaks']??[] as $b)if(empty($b['inAt']))$ownPunch['onBreak']=true;}if($r['date']===hrNow()->format('Y-m-d')&&!empty($r['outAt']))$ownPunch['done']=true;}
  $historyUsers=[];
  foreach(['attendance','leaves','audit'] as $c){$rows=[];foreach($data[$c] as $r){$rb=$recordBranch($r);if(!$canReport&&$r['userId']!==$uid)continue;if($scope!=='all'&&$rb!==$scope)continue;$r['reportBranchId']=$rb;$r['canManage']=$writeAllowed($r);$rows[]=$r;$historyUsers[$r['userId']]=true;}$data[$c]=$rows;}
  $data['employees']=array_values(array_filter($data['employees'],function($e)use($canReport,$uid,$scope,$assignments,$historyUsers){$id=$e['userId'];return ($canReport||$id===$uid)&&($scope==='all'||in_array($scope,$assignments[$id]??[],true)||isset($historyUsers[$id]));}));
  foreach($data['employees'] as &$e){$ids=$assignments[$e['userId']]??[];$e['reportBranchId']=count($ids)===1?$ids[0]:'unassigned';$e['reportBranchIds']=$ids;$e['canManage']=$targetAllowed($e['userId']);if(!admin($u))unset($e['salary']);}unset($e);
  $locations=array_map(function($b)use($data){$l=hrBranchLocation($data['settings'],$b['id']);return ['id'=>$b['id'],'name'=>$b['name']??$b['id'],'lat'=>$l['lat']??'','lng'=>$l['lng']??'','radius'=>($l['lat']??'')===''?HR_DEFAULT_RADIUS:$l['radius']];},hrLocationBranches($p,$u));
  $data['settings']=array_values(array_filter($data['settings'],fn($r)=>!str_starts_with((string)$r['id'],'location')));
  foreach($data['settings'] as &$setting){if(isset($setting['locationApiKey'])){$setting['locationApiConfigured']=$setting['locationApiKey']!=='';unset($setting['locationApiKey']);}}unset($setting);
  $users=$manage?array_values(array_filter(hrUsers($p),fn($person)=>$targetAllowed($person['id'])&&($scope==='all'||in_array($scope,$person['branchIds'],true)))):[];
  $balances=[];foreach(hrEmployees($p,$bid) as $emp)if($emp['userId']===$uid||in_array($emp['userId'],array_column($data['employees'],'userId'),true))foreach($data['types'] as $type)$balances[$emp['userId']][$type['id']]=hrAvailable($p,$bid,$emp,$type,(int)hrNow()->format('Y'),'',$fullLeaves,$data['holidays']);
  respond(200,['data'=>$data,'users'=>$users,'manage'=>$manage,'canReport'=>$canReport,'allReports'=>$allReports,'reportBranch'=>$scope,'activeBranch'=>$activeBranch,'reportBranches'=>$branches,'branchLocations'=>$locations,'ownPunch'=>$ownPunch,'attendanceApplicable'=>!in_array($uid,$exempt,true),'attendanceExemptIds'=>$exempt,'canViewSalary'=>admin($u),'canEditIncentive'=>admin($u),'canDeleteLeave'=>admin($u),'canDecideOwnLeave'=>admin($u),'canDeleteAttendance'=>$canDeleteAttendance,'today'=>hrNow()->format('Y-m-d'),'balances'=>$balances]);
 }
 $p->beginTransaction();branchWriteLock($p,'hr:global');$emp=hrEmployee($p,$bid,$uid);$now=hrNow();$today=$now->format('Y-m-d');$rec=[];
 if($op==='save'){
  if(!$manage)throw new DomainException('Only Main Admin or Branch Admin can manage HR masters.');$c=(string)($in['kind']??'');$d=(array)($in['data']??[]);$id=(string)($d['id']??'');if($id==='')$id=bin2hex(random_bytes(12));if(!preg_match('/^[a-zA-Z0-9_-]{1,90}$/',$id))throw new DomainException('Invalid record.');$old=hrFind(hrRows($p,$c,$bid),$id);$d['id']=$id;
  if(!in_array($c,['employees','shifts','types','holidays','settings'],true))throw new DomainException('Invalid HR master.');
  if($c!=='settings'&&trim((string)($d['name']??''))==='')throw new DomainException('Name is required.');
  if($c==='employees'){
   if(!$targetAllowed((string)($d['userId']??'')))throw new DomainException('You cannot manage employees outside your branch.');$target=findUser($p,(string)($d['userId']??''));if(!$target||($target['status']??'Active')!=='Active')throw new DomainException('Select an active user.');
   $other=hrEmployee($p,$bid,$target['id']);if($other&&empty($other['automatic'])&&$other['id']!==$id)throw new DomainException('This user already has an employee record.');unset($d['automatic']);if($old&&$old['userId']!==$d['userId'])throw new DomainException('The linked user cannot be changed.');
   $d=hrValidateEmployeeDetails($p,$u,$target,$d,$other,$bid);
  }
  if($c==='shifts'){foreach(['start','end'] as $k)if(!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/',(string)($d[$k]??'')))throw new DomainException('Enter valid shift times.');if($d['start']===$d['end'])throw new DomainException('Shift start and end must differ.');$d['grace']=max(0,min(180,(int)($d['grace']??0)));$d['halfHours']=max(1,min(12,(float)($d['halfHours']??4)));}
  if($c==='types'){if(!is_numeric($d['days']??null)||(float)$d['days']<0||(float)$d['days']>366)throw new DomainException('Annual leave must be between 0 and 366 days.');$d['days']=(float)$d['days'];}
  if($c==='holidays'){hrDate((string)($d['date']??''));foreach(hrRows($p,'holidays',$bid) as $h)if($h['id']!==$id&&$h['date']===$d['date'])throw new DomainException('A holiday already exists on this date.');}
  if($c==='settings'&&($d['id']??'')==='policy'){
   $old=hrFind(hrRows($p,'settings',$bid),'policy');$theme=(string)($d['theme']??'pink');if(!in_array($theme,['pink','teal','blue','purple','green','slate','multi','powder-coral','peach-plum','ocean-mint','sage-sand','sky-lavender','rose-champagne','aqua-lemon','apricot-olive','lilac-mint','lavender-rose','butter-lavender','dusty-sage','seafoam-peach','coral-lilac','denim-sand','mint-rose','honey-sky','orchid-aqua','pistachio-lilac','blush-slate','turquoise-sand','mauve-cream','periwinkle-peach','fern-gold'],true))throw new DomainException('Choose a valid HR theme.');
   $clean=['id'=>'policy','theme'=>$theme];foreach(['defaultIn'=>'09:00','defaultOut'=>'18:00'] as $k=>$fallback){$v=(string)($d[$k]??$old[$k]??$fallback);if(!preg_match('/^([01][0-9]|2[0-3]):[0-5][0-9]$/',$v))throw new DomainException('Enter valid default attendance times.');$clean[$k]=$v;}if($clean['defaultIn']===$clean['defaultOut'])throw new DomainException('Default In and Out Time must differ.');foreach(['lateGrace'=>180,'earlyGrace'=>180,'gpsAccuracy'=>1000] as $k=>$max){$v=$d[$k]??($k==='gpsAccuracy'?200:15);if(!is_numeric($v)||!is_finite((float)$v)||$v<($k==='gpsAccuracy'?10:0)||$v>$max||floor((float)$v)!=(float)$v)throw new DomainException('Enter valid attendance settings.');$clean[$k]=(int)$v;}
   $clean['strictRadius']=false;foreach(['clCredit','clLimit'] as $k){$v=$d[$k]??0;if(!is_numeric($v)||!is_finite((float)$v)||$v<0||$v>31)throw new DomainException('CL settings must be between 0 and 31 days.');$clean[$k]=(float)$v;}
   $clean['clEffective']=hrDate((string)($d['clEffective']??$old['clEffective']??$today));$provider=(string)($d['locationProvider']??$old['locationProvider']??'google');if(!in_array($provider,['google','geoapify'],true))throw new DomainException('Choose a valid location API provider.');$clean['locationProvider']=$provider;$clean['locationApiKey']=$provider===($old['locationProvider']??'google')?(string)($old['locationApiKey']??''):'';if(!empty($d['clearLocationApi']))$clean['locationApiKey']='';elseif(trim((string)($d['locationApiKey']??''))!==''){$key=trim((string)$d['locationApiKey']);if(!preg_match('/^[A-Za-z0-9_-]{10,200}$/',$key))throw new DomainException('Enter a valid location API key.');$clean['locationApiKey']=$key;}
   $d=$clean;
  }
  if($c==='settings'&&($d['id']??'')!=='policy'){
   $branch=(string)($d['locationBranchId']??'');if(!in_array($branch,array_column(hrLocationBranches($p,$u),'id'),true))throw new DomainException('You cannot set the location of this branch.');
   $clean=['id'=>'location-'.$branch,'locationBranchId'=>$branch];
   foreach(['lat'=>90,'lng'=>180] as $k=>$max){$v=trim((string)($d[$k]??''));if($v!==''&&(!is_numeric($v)||!is_finite((float)$v)||abs((float)$v)>$max))throw new DomainException('Enter valid branch coordinates.');$clean[$k]=$v===''?'':(float)$v;}
   if(($clean['lat']==='')!==($clean['lng']===''))throw new DomainException('Enter both latitude and longitude.');
   $v=$d['radius']??HR_DEFAULT_RADIUS;if(!is_numeric($v)||floor((float)$v)!=(float)$v||$v<20||$v>10000)throw new DomainException('Allowed distance must be 20 to 10,000 metres.');$clean['radius']=(int)$v;
   $d=$clean;
  }
  $rec=hrPut($p,$c,$bid,$d);
 }elseif($op==='deleteEmployee'){
  if(!$manage)throw new DomainException('Only Main Admin or Branch Admin can delete employees.');
  $id=(string)($in['id']??'');$rec=hrFind(hrRows($p,'employees',$bid),$id);
  if(!$rec||!$targetAllowed($rec['userId']))throw new DomainException('This employee no longer exists in the selected branch.');
  foreach(['attendance','leaves','audit'] as $collection)foreach(hrRows($p,$collection,$bid) as $row)if(($row['userId']??'')===$rec['userId'])throw new DomainException('This employee has attendance or leave history. Set the employee to Inactive instead.');
  $q=$p->prepare('DELETE FROM docs WHERE collection=? AND id=?');$q->execute(['hr_employees',sha1(($rec['branchId']??$bid).'|'.$id)]);
 }elseif($op==='deleteHoliday'){
  if(!$manage)throw new DomainException('Only Main Admin or Branch Admin can delete holidays.');
  $id=(string)($in['id']??'');$rec=hrFind(hrRows($p,'holidays',$bid),$id);
  if(!$rec)throw new DomainException('This holiday no longer exists in the selected branch.');
  $q=$p->prepare('DELETE FROM docs WHERE collection=? AND id=?');$q=$p->prepare('SELECT id,data FROM docs WHERE collection=?');$q->execute(['hr_holidays']);$ids=[];foreach($q as $row){$h=json_decode($row['data'],true)?:[];if(($h['date']??'')===$rec['date'])$ids[]=$row['id'];}$del=$p->prepare('DELETE FROM docs WHERE collection=? AND id=?');foreach($ids as $key)$del->execute(['hr_holidays',$key]);
 }elseif($op==='refreshAddress'){
  if(!$manage)throw new DomainException('Only authorised administrators may refresh attendance addresses.');
  $rec=hrFind(hrRows($p,'attendance',$bid),(string)($in['id']??''));if(!$rec||!empty($rec['isDeleted'])||!$writeAllowed($rec))throw new DomainException('Attendance record not found.');
  $policy=hrFind(hrRows($p,'settings',$bid),'policy');$count=0;
  foreach(['inLocation','outLocation'] as $k){$g=$rec[$k]??null;if(!is_array($g)||!isset($g['lat'],$g['lng'])||!is_numeric($g['lat'])||!is_numeric($g['lng'])||!empty($g['shortAddress']))continue;
   $lat=(float)$g['lat'];$lng=(float)$g['lng'];if(!is_finite($lat)||!is_finite($lng)||abs($lat)>90||abs($lng)>180)continue;
   $rec[$k]['shortAddress']=hrReverseAddress($lat,$lng,$policy,true);$count++;
  }
  if(!$count)throw new DomainException('No unresolved check-in or check-out coordinates found.');
  $rec=hrPut($p,'attendance',$rec['branchId']??$bid,$rec);
 }elseif($op==='punch'){
  if(($emp['attendanceApplicable']??true)===false)throw new DomainException('Attendance is not applicable to this user.');
  if(!$emp||($emp['status']??'Active')!=='Active'||$emp['joining']>$today)throw new DomainException('Ask your Branch Admin to set up your active employee record first.');if(($emp['leaving']??'')!==''&&$emp['leaving']<$today&&($in['type']??'')==='in')throw new DomainException('Your Last Working Day has passed. Ask your Branch Admin if this is wrong.');
  $type=(string)($in['type']??'');if(!in_array($type,['in','out','breakOut','breakIn'],true))throw new DomainException('Choose check in or check out.');$rows=array_values(array_filter(hrRows($p,'attendance',$bid),fn($r)=>empty($r['isDeleted'])));$open=array_values(array_filter($rows,fn($r)=>$r['userId']===$uid&&!empty($r['inAt'])&&empty($r['outAt'])&&empty($r['missedCheckout'])));
  // Checked against the branch chosen at punch-in, also for that day's breaks and punch-out.
  $settings=hrRows($p,'settings',$bid);$loc=hrGeo((array)($in['location']??[]),hrBranchLocation($settings,$type!=='in'&&$open?$recordBranch($open[0]):$activeBranch),hrFind($settings,'policy'));
  if($type==='in'){foreach($open as $old){if(($old['date']??'')>=$today)continue;$old['missedCheckout']=true;foreach($old['breaks']??[] as $bi=>$br)if(!empty($br['outAt'])&&empty($br['inAt'])){$old['breaks'][$bi]['inAt']=$br['outAt'];$old['breaks'][$bi]['autoClosed']=true;}$old['missedCheckoutMarkedAt']=$now->format(DATE_ATOM);hrPut($p,'attendance',$old['branchId']??$bid,$old);}$open=array_values(array_filter($open,fn($r)=>($r['date']??'')>=$today));if($open)throw new DomainException('Check out of your existing attendance first.');$id=bin2hex(random_bytes(12));if(array_filter($rows,fn($r)=>$r['userId']===$uid&&$r['date']===$today))throw new DomainException('Attendance already exists for today.');$shift=hrFind(hrRows($p,'shifts',$bid),(string)($emp['shiftId']??''));$policy=hrFind(hrRows($p,'settings',$bid),'policy');if(empty($emp['scheduledIn'])&&empty($emp['scheduledOut'])&&!$shift){$emp['scheduledIn']=$policy['defaultIn']??'09:00';$emp['scheduledOut']=$policy['defaultOut']??'18:00';}if(!empty($emp['scheduledIn'])&&!empty($emp['scheduledOut']))$shift=['start'=>$emp['scheduledIn'],'end'=>$emp['scheduledOut'],'grace'=>hrFind(hrRows($p,'settings',$bid),'policy')['lateGrace']??15,'earlyGrace'=>hrFind(hrRows($p,'settings',$bid),'policy')['earlyGrace']??15];$late=!empty($shift['start'])&&$now>new DateTimeImmutable($today.' '.$shift['start'].' +'.($shift['grace']??0).' minutes',new DateTimeZone('Asia/Kolkata'));$rec=['id'=>$id,'userId'=>$uid,'date'=>$today,'reportBranchId'=>$activeBranch,'inAt'=>$now->format(DATE_ATOM),'inLocation'=>$loc,'late'=>$late,'shift'=>$shift,'breaks'=>[]];}
  else{if(!$open)throw new DomainException('No open check-in was found.');if(count($open)>1)throw new DomainException('Multiple legacy open attendance records exist. Ask Admin to review them.');$rec=$open[0];if($now->getTimestamp()-strtotime($rec['inAt'])>86400*2)throw new DomainException('Ask Admin to correct your missing checkout.');$breaks=array_values($rec['breaks']??[]);$last=count($breaks)-1;$onBreak=$last>=0&&empty($breaks[$last]['inAt']);
   if($type==='breakOut'){if($onBreak)throw new DomainException('End the current break first.');$breaks[]=['outAt'=>$now->format(DATE_ATOM),'outLocation'=>$loc];$rec['breaks']=$breaks;}
   elseif($type==='breakIn'){if(!$onBreak)throw new DomainException('No open break was found.');$breaks[$last]['inAt']=$now->format(DATE_ATOM);$breaks[$last]['inLocation']=$loc;$rec['breaks']=$breaks;}
   else{if($onBreak)throw new DomainException('End the current break before checkout.');$rec['outAt']=$now->format(DATE_ATOM);$rec['outLocation']=$loc;$seconds=0;foreach($breaks as $b)$seconds+=max(0,strtotime($b['inAt'])-strtotime($b['outAt']));$rec['breakMinutes']=round($seconds/60,2);$rec['hours']=round(max(0,$now->getTimestamp()-strtotime($rec['inAt'])-$seconds)/3600,2);}}
  $rec=hrPut($p,'attendance',$rec['branchId']??$bid,$rec);
 }elseif($op==='leave'){
  if(!$emp||($emp['status']??'Active')!=='Active')throw new DomainException('An active employee record is required.');$from=hrDate((string)($in['from']??''));$to=hrDate((string)($in['to']??''));if($from>$to||substr($from,0,4)!==substr($to,0,4)||((new DateTimeImmutable($to))->diff(new DateTimeImmutable($from))->days)>366)throw new DomainException('Choose dates within one calendar year.');if($from<$emp['joining'])throw new DomainException('Leave cannot precede joining.');$half=!empty($in['halfDay']);if($half&&$from!==$to)throw new DomainException('Half-day leave must be for one day.');$typeId=(string)($in['typeId']??'');$t=hrFind(hrRows($p,'types',$bid),$typeId);if($typeId!==''&&!$t)throw new DomainException('Choose a valid leave type.');if($typeId==='')$half=false;$reason=trim((string)($in['reason']??''));if($reason==='')throw new DomainException('Enter a reason.');$rec=['id'=>bin2hex(random_bytes(12)),'userId'=>$uid,'reportBranchId'=>$activeBranch,'typeId'=>$typeId,'from'=>$from,'to'=>$to,'halfDay'=>$half,'reason'=>$reason,'status'=>'Pending','appliedAt'=>$now->format(DATE_ATOM)];$rec['dayUnits']=hrDays($rec,$emp,hrRows($p,'holidays',$bid));$rec['days']=array_sum($rec['dayUnits']);if(!$rec['days'])throw new DomainException('The selected dates contain only holidays or weekly offs.');foreach(hrRows($p,'leaves',$bid) as $l)if($l['userId']===$uid&&in_array($l['status'],['Pending','Approved'],true)&&$l['from']<=$to&&$l['to']>=$from)throw new DomainException('You already have a leave application overlapping these dates.');if($t&&$rec['days']>hrAvailable($p,$bid,$emp,$t,(int)substr($from,0,4)))throw new DomainException('Insufficient leave balance.');$rec=hrPut($p,'leaves',$bid,$rec);
 }elseif($op==='deleteAttendance'){
  if(!$canDeleteAttendance)throw new DomainException('Only HR Admin can delete attendance.');
  $id=(string)($in['id']??'');$rec=hrFind(hrRows($p,'attendance',$bid),$id);
  if(!$rec||!empty($rec['isDeleted'])||!$writeAllowed($rec))throw new DomainException('Attendance record not found or already deleted.');
  $rec['isDeleted']=true;$rec['deletedBy']=$uid;$rec['deletedAt']=$now->format(DATE_ATOM);
  $rec=hrPut($p,'attendance',$rec['branchId']??$bid,$rec);
 }elseif($op==='deleteLeave'){
  if(!admin($u))throw new DomainException('Only Main Admin can delete leave.');
  $id=(string)($in['id']??'');$rec=hrFind(hrRows($p,'leaves',$bid),$id);if(!$rec)throw new DomainException('Leave record not found.');
  // Retain a separate administrative audit record, excluded from attendance correction history.
  hrPut($p,'leave_deletion_audit',$bid,['id'=>bin2hex(random_bytes(12)),'userId'=>$rec['userId'],'actorId'=>$uid,'deletedAt'=>$now->format(DATE_ATOM),'before'=>$rec]);
  $q=$p->prepare('DELETE FROM docs WHERE collection=? AND id=?');$q->execute(['hr_leaves',sha1(($rec['branchId']??$bid).'|'.$id)]);
 }elseif($op==='decision'){
  $rec=hrFind(hrRows($p,'leaves',$bid),(string)($in['id']??''));if(!$rec||$rec['status']!=='Pending')throw new DomainException('This request is no longer pending.');$status=(string)($in['status']??'');if($status==='Cancelled'){if($rec['userId']!==$uid)throw new DomainException('Only the applicant can cancel their request.');}else{if(!$manage||!$writeAllowed($rec)||($rec['userId']===$uid&&!admin($u)))throw new DomainException('Main Admin or another authorised Branch Admin must decide this request.');if(!in_array($status,['Approved','Rejected'],true))throw new DomainException('Choose approve or reject.');if($status==='Approved'){$e=hrEmployee($p,$bid,$rec['userId']);$t=hrFind(hrRows($p,'types',$bid),$rec['typeId']);$rec['dayUnits']=hrDays($rec,$e,hrRows($p,'holidays',$bid));$rec['days']=array_sum($rec['dayUnits']);if(!$rec['days']||($rec['typeId']!==''&&(!$t||$rec['days']>hrAvailable($p,$bid,$e,$t,(int)substr($rec['from'],0,4),$rec['id']))))throw new DomainException('Leave balance or working days changed. Review the application.');}}$rec['status']=$status;$rec['remarks']=trim((string)($in['remarks']??''));if($status==='Rejected'&&$rec['remarks']==='')throw new DomainException('Enter a rejection reason.');$rec['decidedBy']=$uid;$rec['decidedAt']=$now->format(DATE_ATOM);$rec=hrPut($p,'leaves',$rec['branchId']??$bid,$rec);
 }elseif($op==='correct'){
  if(!$manage)throw new DomainException('Only Main Admin or Branch Admin can correct attendance.');$target=(string)($in['userId']??'');$e=hrEmployee($p,$bid,$target);$date=hrDate((string)($in['date']??''));if(!$e||$date>$today||$date<$e['joining'])throw new DomainException('Choose an employee and an elapsed date after joining.');$reason=trim((string)($in['reason']??''));if($reason==='')throw new DomainException('A correction reason is required.');$active=array_values(array_filter(hrRows($p,'attendance',$bid),fn($r)=>empty($r['isDeleted'])&&($r['userId']??'')===$target&&($r['date']??'')===$date));if(count($active)>1)throw new DomainException('Multiple attendance records exist for this date.');$old=$active[0]??[];if($old?!$writeAllowed($old):!$targetAllowed($target))throw new DomainException('You cannot correct attendance outside your branch.');$id=$old['id']??bin2hex(random_bytes(12));$rec=['id'=>$id,'userId'=>$target,'date'=>$date,'reportBranchId'=>$old?$recordBranch($old):(count($assignments[$target]??[])===1?$assignments[$target][0]:$activeBranch),'corrected'=>true,'correctionReason'=>$reason,'shift'=>hrFind(hrRows($p,'shifts',$bid),(string)($e['shiftId']??'')),'late'=>false];foreach(['inAt','outAt'] as $k){$v=(string)($in[$k]??'');if($v!==''){if(!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/',$v))throw new DomainException('Enter valid attendance times.');hrDate(substr($v,0,10));$dt=new DateTimeImmutable($v,new DateTimeZone('Asia/Kolkata'));if($dt->format('Y-m-d\TH:i')!==$v)throw new DomainException('Enter valid attendance times.');if($dt>$now||($k==='inAt'&&$dt->format('Y-m-d')!==$date))throw new DomainException('Attendance times must be elapsed and check-in must match the date.');$rec[$k]=$dt->format(DATE_ATOM);}}
  if(empty($rec['inAt'])||(!empty($rec['outAt'])&&strtotime($rec['outAt'])<=strtotime($rec['inAt'])))throw new DomainException('Check-out must follow check-in.');if(!empty($rec['outAt'])){$rec['hours']=round((strtotime($rec['outAt'])-strtotime($rec['inAt']))/3600,2);if($rec['hours']>48)throw new DomainException('Attendance cannot exceed 48 hours.');}$rec['breaks']=$old['breaks']??[];$rec['shift']=$old['shift']??$rec['shift'];if(!empty($rec['outAt'])){$seconds=0;foreach($rec['breaks'] as $b){if(empty($b['inAt'])||strtotime($b['outAt'])<strtotime($rec['inAt'])||strtotime($b['inAt'])>strtotime($rec['outAt']))throw new DomainException('Corrected times must include all completed breaks.');$seconds+=max(0,strtotime($b['inAt'])-strtotime($b['outAt']));}$rec['breakMinutes']=round($seconds/60,2);$rec['hours']=round(max(0,strtotime($rec['outAt'])-strtotime($rec['inAt'])-$seconds)/3600,2);}$rec['late']=!empty($rec['shift']['start'])&&strtotime($rec['inAt'])>strtotime($date.' '.$rec['shift']['start'].' +'.($rec['shift']['grace']??0).' minutes Asia/Kolkata');hrPut($p,'audit',$bid,['id'=>bin2hex(random_bytes(12)),'userId'=>$target,'actorId'=>$uid,'date'=>$date,'reportBranchId'=>$rec['reportBranchId'],'reason'=>$reason,'before'=>$old,'after'=>$rec,'at'=>$now->format(DATE_ATOM)]);$rec=hrPut($p,'attendance',$old['branchId']??$bid,$rec);
 }else throw new DomainException('Unknown HR action.');
 $p->commit();if(!admin($u))unset($rec['salary']);if(isset($rec['locationApiKey'])){$rec['locationApiConfigured']=$rec['locationApiKey']!=='';unset($rec['locationApiKey']);}respond(200,['record'=>$rec]);
 }catch(DomainException $e){if($p->inTransaction())$p->rollBack();respond(400,['error'=>$e->getMessage()]);}catch(Throwable $e){if($p->inTransaction())$p->rollBack();error_log('HR: '.$e->getMessage());respond(500,['error'=>'HR could not save this request. Please try again.']);}
}
