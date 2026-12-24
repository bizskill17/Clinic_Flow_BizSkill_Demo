<?php
// Salary slips (HR > Salary Slips, Main Admin only). A draft is worked out live from attendance, casual leave and
// incentives, with the same rules as the Monthly Sheet in hr.js. Finalising stores a locked copy of the figures.
declare(strict_types=1);
const HR_SAL_EARN=['bonus'=>'Bonus','otherEarn'=>'Other earning'];
const HR_SAL_DED=['advance'=>'Advance recovery','pf'=>'PF','esi'=>'ESI','pt'=>'Professional tax','tds'=>'TDS','otherDed'=>'Other deduction'];
const HR_SAL_MODES=['Cash','UPI','Cheque','Bank transfer'];

function hrSalMonth($v): string {$v=(string)$v;if(!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/D',$v))throw new DomainException('Choose a valid month.');return $v;}
function hrSalMonthEnd(string $month): string {return (new DateTimeImmutable($month.'-01'))->format('Y-m-t');}
function hrSalMonthName(string $month): string {return (new DateTimeImmutable($month.'-01'))->format('F Y');}
function hrSalNextMonth(string $month): string {return (new DateTimeImmutable($month.'-01'))->modify('+1 month')->format('Y-m');}
function hrSalSlipId(string $uid,string $month): string {return 'sal-'.$month.'-'.sha1($uid);}

// Everything the calculation reads, loaded once per request.
function hrSalContext(PDO $p): array {
 $bid='hr-global';$c=['today'=>hrNow()->format('Y-m-d'),'attendance'=>[],'leaves'=>[],'pending'=>[],'holidays'=>[],'casual'=>[],'branches'=>[],'people'=>[],'incentives'=>[]];
 foreach(hrRows($p,'attendance',$bid) as $r)if(empty($r['isDeleted'])&&!isset($c['attendance'][$r['userId']][$r['date']]))$c['attendance'][$r['userId']][$r['date']]=$r;
 foreach(hrRows($p,'leaves',$bid) as $l){if(($l['status']??'')==='Approved')$c['leaves'][$l['userId']][]=$l;elseif(($l['status']??'')==='Pending')$c['pending'][$l['userId']][]=$l;}
 foreach(hrRows($p,'holidays',$bid) as $h)$c['holidays'][$h['date']]=true;
 foreach(hrRows($p,'types',$bid) as $t)if(preg_match('/^(?:CL|Casual(?: Leave)?)$/iD',trim((string)($t['name']??''))))$c['casual'][$t['id']]=true;
 $c['policy']=hrFind(hrRows($p,'settings',$bid),'policy');
 foreach(branchRows($p) as $b)$c['branches'][$b['id']]=$b;
 foreach(hrEmployees($p,$bid) as $e)$c['people'][$e['userId']]=$e;
 // Someone made inactive after leaving still needs a last slip, as long as a Last Working Day is set.
 $rows=[];foreach(hrRows($p,'employees',$bid) as $e)$rows[$e['userId']]=$e;
 foreach($p->query("SELECT id,data FROM docs WHERE collection='spa_users'") as $r){
  $u=json_decode($r['data'],true)?:[];$id=(string)$r['id'];
  if(!isset($c['people'][$id])){if(empty($rows[$id]['leaving']))continue;$c['people'][$id]=$rows[$id];$c['people'][$id]['attendanceApplicable']=$rows[$id]['attendanceApplicable']??true;}
  $ids=array_values(array_filter(branchUserIds($u),fn($b)=>isset($c['branches'][$b])));
  $c['people'][$id]=array_merge($c['people'][$id],['name'=>$u['name']??$u['userId']??$id,'role'=>($u['role']??'')==='Admin'?'Super Admin':($u['role']??''),'branchIds'=>$ids?:[DEFAULT_BRANCH]]);
 }
 return $c;
}
function hrSalIncentives(PDO $p,array &$c,string $month): array {
 if(!isset($c['incentives'][$month])){$sum=[];foreach(hrIncRows($p,hrIncSettings(hrRows($p,'settings','hr-global')),$month,fn($b)=>true) as $r)$sum[$r['userId']]=round(($sum[$r['userId']]??0)+$r['incentive'],2);$c['incentives'][$month]=$sum;}
 return $c['incentives'][$month];
}
// Port of clLedger() in hr.js: casual leave used in one month, after opening balance, credits and the monthly limit.
function hrSalClUsed(array $c,array $emp,string $target): float {
 $history=$emp['clHistory']??[];usort($history,fn($a,$b)=>strcmp($a['effectiveFrom'],$b['effectiveFrom']));$policy=$c['policy'];
 if(!$history||empty($policy['clEffective']))return 0.0;
 $thisMonth=substr($c['today'],0,7);$last=min($target,$thisMonth);$balance=0.0;$applied=null;$result=0.0;
 $credit=max(0,(float)($policy['clCredit']??0));$limit=max(0,(float)($policy['clLimit']??0));$leaving=(string)($emp['leaving']??'');
 for($m=substr($history[0]['effectiveFrom'],0,7);$m<=$last;$m=hrSalNextMonth($m)){
  $end=$m===$thisMonth?$c['today']:$m.'-31';$schedule=null;foreach($history as $h)if($h['effectiveFrom']<=$end)$schedule=$h;
  if(!$schedule)continue;
  $start=max($m.'-01',$emp['joining'],$policy['clEffective'],$schedule['effectiveFrom']);if($start>$end)continue;
  if($applied!==$schedule['effectiveFrom']){$balance=(float)$schedule['opening'];$applied=$schedule['effectiveFrom'];}
  $approved=0.0;
  foreach($c['leaves'][$emp['userId']]??[] as $l){
   if(($l['typeId']??'')!==''&&!isset($c['casual'][$l['typeId']]))continue; // the leave form has no type: blank uses the casual balance
   foreach($l['dayUnits']??[] as $date=>$units)if($date>=$start&&$date<=$end&&($leaving===''||$date<=$leaving)&&(empty($c['attendance'][$emp['userId']][$date]['inAt'])||!empty($l['halfDay'])))$approved+=(float)$units;
  }
  $used=min(max(0,$balance+$credit),$limit,$approved);$balance=max(0,$balance+$credit-$used);if($m===$target)$result=(float)$used;
 }
 return $result;
}
// Days of one month, with the same day rules as dayData() and monthlySummary() in hr.js.
function hrSalDays(array $c,array $emp,string $month): array {
 $end=hrSalMonthEnd($month);$n=(int)substr($end,8);$leaving=(string)($emp['leaving']??'');
 $x=['present'=>0.0,'holiday'=>0.0,'weeklyOff'=>0.0,'leave'=>0.0,'clUsed'=>0.0,'absent'=>0.0,'late'=>0,'monthDays'=>$n,'payable'=>0.0,'missing'=>[],'attendance'=>($emp['attendanceApplicable']??true)!==false];
 for($i=1;$i<=$n;$i++){
  $date=$month.'-'.str_pad((string)$i,2,'0',STR_PAD_LEFT);if($date<$emp['joining']||($leaving!==''&&$date>$leaving))continue;
  if(!$x['attendance']){$x['payable']++;continue;}
  if($date>$c['today'])continue;
  $a=$c['attendance'][$emp['userId']][$date]??null;$leave=null;foreach($c['leaves'][$emp['userId']]??[] as $l)if(!empty($l['dayUnits'][$date])){$leave=$l;break;}
  if($a){
   if(!empty($a['late']))$x['late']++;if(empty($a['outAt'])&&$date<$c['today'])$x['missing'][]=$date;
   if($leave&&!empty($leave['halfDay'])){$x['present']+=.5;$x['leave']+=.5;}else $x['present']++; // a missing punch-out is still a paid day (PKJ, 24 Dec 2026)
  }elseif(isset($c['holidays'][$date]))$x['holiday']++;
  elseif(in_array((int)(new DateTimeImmutable($date))->format('w'),hrWeeklyOffAt($emp,$date),true))$x['weeklyOff']++;
  elseif($leave){if(!empty($leave['halfDay'])){$x['leave']+=.5;$x['absent']+=.5;}else $x['leave']++;}
  else $x['absent']++;
 }
 if($x['attendance']){$x['clUsed']=hrSalClUsed($c,$emp,$month);$x['payable']=$x['present']+$x['holiday']+$x['weeklyOff']+$x['clUsed'];}
 return $x;
}
function hrSalPay(float $gross,array $days): float {return floor($gross/$days['monthDays']*$days['payable']+0.5);}
function hrSalAmount($v,string $label): float {if($v===null||$v==='')return 0.0;if(!is_numeric($v)||!is_finite((float)$v)||(float)$v<0||(float)$v>99999999)throw new DomainException('Enter a valid amount for '.$label.'.');return round((float)$v,2);}
// Figures of one slip: earnings, deductions and net pay.
function hrSalFigures(float $gross,array $days,float $incentive,array $slip): array {
 $extras=$slip['extras']??[];$earn=[['label'=>'Salary','amount'=>hrSalPay($gross,$days)]];if($incentive>0)$earn[]=['label'=>'Incentive','amount'=>$incentive];$ded=[];
 foreach(HR_SAL_EARN as $k=>$label)if(($extras[$k]??0)>0)$earn[]=['label'=>$k==='otherEarn'&&($extras['otherEarnLabel']??'')!==''?$extras['otherEarnLabel']:$label,'amount'=>(float)$extras[$k]];
 foreach(HR_SAL_DED as $k=>$label)if(($extras[$k]??0)>0)$ded[]=['label'=>$k==='otherDed'&&($extras['otherDedLabel']??'')!==''?$extras['otherDedLabel']:$label,'amount'=>(float)$extras[$k]];
 foreach($slip['adjustments']??[] as $a){$line=['label'=>'Adjustment for '.hrSalMonthName($a['month']),'amount'=>abs((float)$a['amount'])];if($a['amount']>0)$earn[]=$line;elseif($a['amount']<0)$ded[]=$line;}
 $te=round(array_sum(array_column($earn,'amount')),2);$td=round(array_sum(array_column($ded,'amount')),2);
 return ['gross'=>$gross,'days'=>$days,'incentive'=>$incentive,'earnings'=>$earn,'deductions'=>$ded,'totalEarnings'=>$te,'totalDeductions'=>$td,'net'=>round($te-$td,2)];
}
function hrSalLive(PDO $p,array &$c,array $emp,string $month,array $slip): array {return hrSalFigures((float)($emp['salary']??0),hrSalDays($c,$emp,$month),(float)(hrSalIncentives($p,$c,$month)[$emp['userId']]??0),$slip);}
function hrSalLocked(array $slip): bool {return in_array($slip['status']??'',['Final','Paid'],true);}
// Pay still to be corrected on a locked slip after its attendance changed: at the salary on the slip, less what later slips already adjust.
function hrSalDifference(array $c,array $slip,array $all): float {
 $emp=$c['people'][$slip['userId']]??null;if(!$emp)return 0.0;
 $diff=hrSalPay((float)$slip['figures']['gross'],hrSalDays($c,$emp,$slip['month']))-hrSalPay((float)$slip['figures']['gross'],$slip['figures']['days']);
 foreach($all as $s)foreach($s['adjustments']??[] as $a)if($a['slipId']===$slip['id'])$diff-=(float)$a['amount'];
 return round($diff,2);
}
function hrSalRow(PDO $p,array &$c,string $uid,string $month,array $slip,array $all): array {
 $emp=$c['people'][$uid]??[];$locked=hrSalLocked($slip);$month=$slip['month']??$month;
 $row=['userId'=>$uid,'month'=>$month,'id'=>$slip['id']??'','status'=>$slip['status']??'','no'=>$slip['no']??'','history'=>$slip['history']??[],'extras'=>(object)($slip['extras']??[]),'adjustments'=>$slip['adjustments']??[],'payment'=>$slip['payment']??null,
  'salarySet'=>isset($emp['salary']),'missing'=>[],'pendingLeave'=>0,'difference'=>0,'figures'=>null];
 if($locked){$row+=$slip['person'];$row['figures']=$slip['figures'];$row['difference']=hrSalDifference($c,$slip,$all);return $row;}
 $branch=$emp['branchIds'][0]??DEFAULT_BRANCH;
 $row+=['name'=>$emp['name']??$uid,'role'=>$emp['role']??'','joining'=>$emp['joining']??'','leaving'=>$emp['leaving']??'','branchId'=>$branch,'branchName'=>$c['branches'][$branch]['name']??$branch];
 if($emp){$row['figures']=hrSalLive($p,$c,$emp,$month,$slip);$row['missing']=$row['figures']['days']['missing'];foreach($c['pending'][$uid]??[] as $l)if($l['from']<=hrSalMonthEnd($month)&&$l['to']>=$month.'-01')$row['pendingLeave']++;}
 return $row;
}
function hrSalNumber(PDO $p,array $c,string $branch): string {
 $b=$c['branches'][$branch]??[];$id=$branch.'|SAL';
 $p->prepare('INSERT IGNORE INTO docs(collection,id,data,updated_at) VALUES(?,?,?,NOW(3))')->execute(['branch_counters',$id,'{"value":0}']);
 $q=$p->prepare("SELECT data FROM docs WHERE collection='branch_counters' AND id=? FOR UPDATE");$q->execute([$id]);
 $n=(int)((json_decode((string)$q->fetchColumn(),true)?:[])['value']??0)+1;
 $p->prepare("UPDATE docs SET data=?,updated_at=NOW(3) WHERE collection='branch_counters' AND id=?")->execute([json_encode(['value'=>$n]),$id]);
 return ($b['code']??'MAIN').'-SAL-'.str_pad((string)$n,4,'0',STR_PAD_LEFT);
}
// True when the person worked for at least one day of the month.
function hrSalEmployed(array $emp,string $month): bool {return $emp['joining']<=hrSalMonthEnd($month)&&(empty($emp['leaving'])||$emp['leaving']>=$month.'-01');}

function hrSalaryHandle(PDO $p,array $u,array $in,string $op): void {
 if(!admin($u))throw new DomainException('Only Main Admin can work with salary slips.');
 $bid='hr-global';
 if($op==='salaryList'){
  $month=hrSalMonth($in['month']??'');$scope=(string)($in['reportBranch']??'all');$c=hrSalContext($p);
  if($month>substr($c['today'],0,7))throw new DomainException('Salary slips cannot be made for a future month.');
  if($scope!=='all'&&!isset($c['branches'][$scope]))throw new DomainException('Choose a valid branch.');
  $all=hrRows($p,'salary',$bid);$slips=[];foreach($all as $s)if($s['month']===$month)$slips[$s['userId']]=$s;
  $rows=[];foreach(array_unique(array_merge(array_map('strval',array_keys($c['people'])),array_map('strval',array_keys($slips)))) as $uid){
   $slip=$slips[$uid]??[];if(!$slip&&!hrSalEmployed($c['people'][$uid],$month))continue;
   $row=hrSalRow($p,$c,$uid,$month,$slip,$all);if($scope==='all'||$row['branchId']===$scope)$rows[]=$row;
  }
  usort($rows,fn($a,$b)=>strcasecmp($a['name'],$b['name'])?:strcmp($a['userId'],$b['userId']));
  respond(200,['month'=>$month,'reportBranch'=>$scope,'monthOver'=>$c['today']>=hrSalMonthEnd($month),'rows'=>$rows]);
 }
 $p->beginTransaction();branchWriteLock($p,'hr:global');$c=hrSalContext($p);$all=hrRows($p,'salary',$bid);$now=hrNow()->format(DATE_ATOM);
 $log=fn(array $s,string $action,string $reason='')=>array_merge($s['history']??[],[array_filter(['at'=>$now,'by'=>$u['name']??$u['id'],'action'=>$action,'reason'=>$reason,'net'=>$s['figures']['net']??null],fn($v)=>$v!==''&&$v!==null)]);
 $done=[];
 if($op==='salaryCreate'){
  $month=hrSalMonth($in['month']??'');if($month>substr($c['today'],0,7))throw new DomainException('Salary slips cannot be made for a future month.');
  $ids=$in['userIds']??[];if(!is_array($ids)||!$ids||count($ids)>1000)throw new DomainException('Choose whose slip to create.');
  foreach(array_unique(array_map('strval',$ids)) as $uid){
   $emp=$c['people'][$uid]??null;if(!$emp||!hrSalEmployed($emp,$month))throw new DomainException('This user did not work in the selected month.');
   if(!isset($emp['salary']))throw new DomainException('Set a salary for '.$emp['name'].' first.');
   if(hrFind($all,hrSalSlipId($uid,$month)))continue;
   $s=['id'=>hrSalSlipId($uid,$month),'userId'=>$uid,'month'=>$month,'status'=>'Draft','extras'=>[],'adjustments'=>[],'createdAt'=>$now];$s['history']=$log($s,'Created');$done[]=hrPut($p,'salary',$bid,$s);
  }
 }elseif($op==='salaryFinalise'){
  $items=$in['items']??[];if(!is_array($items)||!$items||count($items)>1000)throw new DomainException('Choose a slip to finalise.');
  foreach($items as $item){
   $s=hrFind($all,(string)($item['id']??''));if(!$s||$s['status']!=='Draft')throw new DomainException('This slip is no longer a draft. Refresh the page.');
   $emp=$c['people'][$s['userId']]??null;if(!$emp)throw new DomainException('This user no longer exists.');$name=$emp['name'];
   if(!isset($emp['salary']))throw new DomainException('Set a salary for '.$name.' first.');
   $last=min(hrSalMonthEnd($s['month']),($emp['leaving']??'')?:'9999-12-31');if($c['today']<$last)throw new DomainException('The slip for '.$name.' can be finalised from '.(new DateTimeImmutable($last))->format('d/m/Y').'.');
   $f=hrSalLive($p,$c,$emp,$s['month'],$s);
   if(!is_numeric($item['net']??null)||abs((float)$item['net']-$f['net'])>0.004)throw new DomainException('The figures for '.$name.' have changed. Refresh the page and check them again.');
   if($f['net']<0)throw new DomainException('Deductions for '.$name.' are more than the earnings.');
   $row=hrSalRow($p,$c,$s['userId'],$s['month'],$s,$all);$s['person']=array_intersect_key($row,array_flip(['name','role','joining','leaving','branchId','branchName']));
   $s['figures']=$f;$s['status']='Final';$s['finalisedAt']=$now;if(empty($s['no']))$s['no']=hrSalNumber($p,$c,$s['person']['branchId']);
   $s['history']=$log($s,'Finalised');$done[]=hrPut($p,'salary',$bid,$s);
  }
 }else{
  $s=hrFind($all,(string)($in['id']??''));if(!$s)throw new DomainException('Salary slip not found.');$status=$s['status'];
  $reason=mb_substr(trim((string)($in['reason']??'')),0,300);
  if($op==='salaryExtras'){
   if($status!=='Draft')throw new DomainException('This slip is locked. Reopen it to make changes.');$d=(array)($in['data']??[]);$x=[];
   foreach(HR_SAL_EARN+HR_SAL_DED as $k=>$label){$v=hrSalAmount($d[$k]??'',$label);if($v>0)$x[$k]=$v;}
   foreach(['otherEarnLabel','otherDedLabel','note'] as $k){$v=mb_substr(trim((string)($d[$k]??'')),0,$k==='note'?300:60);if($v!=='')$x[$k]=$v;}
   $s['extras']=$x;$drop=(array)($in['removeAdjustments']??[]);$s['adjustments']=array_values(array_filter($s['adjustments']??[],fn($a)=>!in_array($a['slipId'],$drop,true)));
   $s=hrPut($p,'salary',$bid,$s);
  }elseif($op==='salaryDelete'){
   if($status!=='Draft'||!empty($s['no']))throw new DomainException('Only a draft that was never finalised can be deleted.');
   $p->prepare('DELETE FROM docs WHERE collection=? AND id=?')->execute(['hr_salary',sha1($bid.'|'.$s['id'])]);
  }elseif($op==='salaryReopen'){
   if($status!=='Final')throw new DomainException($status==='Paid'?'This slip is already paid. Add the difference to the next slip instead.':'This slip is not finalised.');
   if($reason==='')throw new DomainException('Enter a reason for reopening.');
   foreach($all as $o)foreach($o['adjustments']??[] as $a)if($a['slipId']===$s['id'])throw new DomainException('The '.hrSalMonthName($o['month']).' slip already adjusts this one. Remove that adjustment first.');
   $s['history']=$log($s,'Reopened',$reason);$s['status']='Draft';unset($s['figures'],$s['person'],$s['finalisedAt']);$s=hrPut($p,'salary',$bid,$s);
  }elseif($op==='salaryPay'){
   if($status!=='Final')throw new DomainException('Only a finalised, unpaid slip can be marked as paid.');
   $date=hrDate((string)($in['date']??''));$mode=(string)($in['mode']??'');
   if($date>$c['today']||$date<$s['month'].'-01')throw new DomainException('Enter a payment date from '.hrSalMonthName($s['month']).' up to today.');
   if(!in_array($mode,HR_SAL_MODES,true))throw new DomainException('Choose a payment mode.');
   $s['payment']=['date'=>$date,'mode'=>$mode,'reference'=>mb_substr(trim((string)($in['reference']??'')),0,100)];$s['status']='Paid';$s['history']=$log($s,'Marked as paid');$s=hrPut($p,'salary',$bid,$s);
  }elseif($op==='salaryUnpay'){
   if($status!=='Paid')throw new DomainException('This slip is not marked as paid.');if($reason==='')throw new DomainException('Enter a reason.');
   $s['history']=$log($s,'Payment removed',$reason);$s['status']='Final';unset($s['payment']);$s=hrPut($p,'salary',$bid,$s);
  }elseif($op==='salaryCarry'){
   if($status!=='Paid')throw new DomainException('Only a paid slip carries a difference. Reopen this slip instead.');
   $diff=hrSalDifference($c,$s,$all);if(abs($diff)<0.005)throw new DomainException('There is no difference to add.');
   $emp=$c['people'][$s['userId']];$month=hrSalNextMonth($s['month']);$next=null;
   // The next slip that is not locked yet; a draft is created when there is none.
   while($month<=substr($c['today'],0,7)&&($next=hrFind($all,hrSalSlipId($s['userId'],$month)))&&hrSalLocked($next))$month=hrSalNextMonth($month);
   if($month>substr($c['today'],0,7))throw new DomainException('Next month\'s slip cannot be made yet. Add the difference from '.hrSalMonthName($month).'.');
   if(!hrSalEmployed($emp,$month))throw new DomainException($emp['name'].' has no later salary slip to add this to.');
   if(!$next){if(!isset($emp['salary']))throw new DomainException('Set a salary for '.$emp['name'].' first.');$next=['id'=>hrSalSlipId($s['userId'],$month),'userId'=>$s['userId'],'month'=>$month,'status'=>'Draft','extras'=>[],'adjustments'=>[],'createdAt'=>$now];$next['history']=$log($next,'Created');}
   $adj=[];foreach($next['adjustments']??[] as $a)$adj[$a['slipId']]=$a;
   $total=round((float)($adj[$s['id']]['amount']??0)+$diff,2);if(abs($total)<0.005)unset($adj[$s['id']]);else $adj[$s['id']]=['slipId'=>$s['id'],'month'=>$s['month'],'amount'=>$total];
   $next['adjustments']=array_values($adj);hrPut($p,'salary',$bid,$next);
   $s['history']=$log($s,'Difference of '.number_format($diff,2).' added to '.hrSalMonthName($month));$s=hrPut($p,'salary',$bid,$s);$p->commit();respond(200,['record'=>$s,'addedTo'=>hrSalMonthName($month)]);
  }else throw new DomainException('Unknown HR action.');
  $done[]=$s;
 }
 $p->commit();respond(200,['records'=>$done]);
}
