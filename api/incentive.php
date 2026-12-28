<?php
// Staff incentives, worked out from Aesthetics invoices and sessions. Nothing is stored per bill:
// the report is recalculated from live records, so cancelled invoices and sessions drop out on their own.
const HR_INC_ROLES=['Consultant/Doctor','Therapist','Aesthetics','Front Desk','Admin','Branch Admin','Manager','HR','Pharmacy','Housekeeping','Accountant'];
const HR_INC_KINDS=['con','exec','sale'];

function hrIncDefaults(): array {
 $rates=[];foreach(HR_INC_ROLES as $role)$rates[$role]=['con'=>0,'exec'=>0,'sale'=>3];
 $rates['Consultant/Doctor']=['con'=>75,'exec'=>5,'sale'=>3];
 $rates['Therapist']=['con'=>0,'exec'=>3,'sale'=>3];
 return ['id'=>'incentive','rates'=>$rates,'branchRates'=>[],'both'=>true];
}

function hrIncSettings(array $settingsRows): array {
 $d=hrIncDefaults();
 foreach($settingsRows as $r)if(($r['id']??'')==='incentive'){
  foreach(HR_INC_ROLES as $role)foreach(HR_INC_KINDS as $k)if(isset($r['rates'][$role][$k])&&is_numeric($r['rates'][$role][$k]))$d['rates'][$role][$k]=(float)$r['rates'][$role][$k];
  $d['branchRates']=is_array($r['branchRates']??null)?$r['branchRates']:[];
  $d['both']=($r['both']??true)!==false;
  if(isset($r['updatedAt']))$d['updatedAt']=$r['updatedAt'];
 }
 return $d;
}

function hrIncPct($v): ?float {
 if($v===null||$v==='')return null;
 if(!is_numeric($v)||!is_finite((float)$v)||(float)$v<0||(float)$v>100)throw new DomainException('Incentive percentages must be between 0 and 100.');
 return round((float)$v,2);
}

function hrIncClean(array $in,array $branchIds): array {
 $out=hrIncDefaults();
 foreach(HR_INC_ROLES as $role)foreach(HR_INC_KINDS as $k){$v=hrIncPct($in['rates'][$role][$k]??null);if($v!==null)$out['rates'][$role][$k]=$v;}
 foreach((array)($in['branchRates']??[]) as $bid=>$roles){
  if(!in_array((string)$bid,$branchIds,true))throw new DomainException('Choose a valid branch for incentive rates.');
  foreach((array)$roles as $role=>$kinds){
   if(!in_array($role,HR_INC_ROLES,true))throw new DomainException('Choose a valid role for incentive rates.');
   foreach(HR_INC_KINDS as $k){$v=hrIncPct($kinds[$k]??null);if($v!==null)$out['branchRates'][(string)$bid][$role][$k]=$v;}
  }
 }
 $out['both']=!empty($in['both']);
 return $out;
}

function hrIncRate(array $s,string $role,string $branch,string $kind): float {
 if(isset($s['branchRates'][$branch][$role][$kind]))return (float)$s['branchRates'][$branch][$role][$kind];
 return (float)($s['rates'][$role][$kind]??($kind==='sale'?3:0));
}

function hrIncDocs(PDO $p,string $c): array {
 $q=$p->prepare('SELECT id,data FROM docs WHERE collection=?');$q->execute([$c]);$o=[];
 foreach($q as $r){$d=json_decode($r['data'],true)?:[];if(!$d||!empty($d['cancelled']))continue;$d['id']=(string)$r['id'];$o[$d['id']]=$d;}
 return $o;
}

function hrIncIsConsultation(array $line,array $procs): bool {
 if(($line['src']??'')==='con'||($line['apptType']??'')==='Consultation')return true;
 $name=(string)($line['name']??'').' '.(string)($procs[$line['procId']??'']['name']??'');
 return stripos($name,'consult')!==false;
}

// Rows of one month: each row is one person's share of one bill line or upfront-billed session.
function hrIncRows(PDO $p,array $settings,string $month,callable $branchOk): array {
 $users=[];foreach(hrIncDocs($p,'spa_users') as $id=>$u)$users[$id]=['name'=>$u['name']??$u['userId']??$id,'role'=>$u['role']??'','rateRole'=>!empty($u['alsoDoctor'])&&!in_array($u['role']??'',['Consultant/Doctor','Therapist'],true)?'Consultant/Doctor':($u['role']??'')]; /* "Also a doctor" earns the doctor rates */
 $inv=hrIncDocs($p,'ae_invoices');$ses=hrIncDocs($p,'ae_sessions');$cons=hrIncDocs($p,'ae_consultations');$procs=hrIncDocs($p,'ae_procedures');
 $appts=hrIncDocs($p,'ae_appointments');$conBy=[];foreach($cons as $x)if(!empty($x['apptId']))$conBy[(string)$x['apptId']]=$x;
 $billedSes=[];$upfront=[];
 foreach($inv as $v)foreach($v['lines']??[] as $l){
  // A per-unit session can be partly prepaid and partly billed by visit, so keep the billed units.
  if(($l['src']??'')==='ses'&&!empty($l['srcId']))$billedSes[$l['srcId']]=!empty($l['perUnit'])?(is_float($billedSes[$l['srcId']]??null)?$billedSes[$l['srcId']]:0.0)+(float)($l['qty']??0):true;
  // Each upfront bill keeps its own quantity and price; sessions use them up in invoice order.
  if(($l['src']??'')==='qt'&&!empty($l['quoteLineId']))$upfront[($l['quoteId']??'').'|'.$l['quoteLineId']][]=['left'=>(float)($l['qty']??0),'line'=>$l,'inv'=>$v];
 }
 $rows=[];
 $add=function(array $base,array $ids,string $kind,string $branch,float $amount) use (&$rows,$users,$settings){
  $ids=array_values(array_unique(array_filter(array_map('strval',$ids))));$n=count($ids);if(!$n||$amount<=0)return;
  foreach($ids as $uid){
   $u=$users[$uid]??['name'=>$uid,'role'=>'','rateRole'=>''];$pct=hrIncRate($settings,$u['rateRole'],$branch,$kind);$share=round($amount/$n,2);
   if($pct<=0)continue;
   $rows[]=$base+['userId'=>$uid,'name'=>$u['name'],'role'=>$u['role'],'type'=>['con'=>'Consultation','exec'=>'Execution','sale'=>'Sale'][$kind],'branchId'=>$branch,'base'=>round($amount,2),'sharedWith'=>$n,'share'=>$share,'pct'=>$pct,'incentive'=>round($share*$pct/100,2)];
  }
 };
 foreach($inv as $v){
  if(substr((string)($v['date']??''),0,7)!==$month)continue;$branch=branchOf($v);if(!$branchOk($branch))continue;
  foreach($v['lines']??[] as $l){
   $net=isset($l['net'])?(float)$l['net']:round((float)($l['qty']??0)*(float)($l['rate']??0)*(1-min(100,max(0,(float)($l['discPct']??0)))/100),2);
   $src=(string)($l['src']??'');$performers=[];
   if(!empty($l['performedBy']))$performers=[(string)$l['performedBy']];
   elseif($src==='con')$performers=(array)($cons[$l['srcId']??'']['staffIds']??[]);
   elseif($src==='ses')$performers=(array)($ses[$l['srcId']??'']['staffIds']??[]);
   elseif($src==='appt'){ // billed at booking: earned once the visit has taken place
    $ap=$appts[$l['apptId']??'']??[];$seen=$conBy[$l['apptId']??'']??null;
    $performers=$seen?(array)($seen['staffIds']??[]):(($ap['status']??'')==='Completed'?(array)($ap['staffIds']??[]):[]);
   }
   if($src==='qt')$performers=[]; // billed upfront: execution is earned as each session is done
   $base=['date'=>$v['date'],'docNo'=>$v['no']??$v['id'],'client'=>$v['clientName']??'','item'=>$l['name']??''];
   if(hrIncIsConsultation($l,$procs)){$add($base,$performers,'con',$branch,$net);continue;}
   $add($base,$performers,'exec',$branch,$net);
   $ref=(string)($l['referredBy']??'');
   if($ref!==''&&($settings['both']||!in_array($ref,array_map('strval',$performers),true)))$add($base,[$ref],'sale',$branch,$net);
  }
 }
 // Sessions covered by an upfront bill: the first sessions of each quotation item up to the quantity billed upfront.
 $byLine=[];foreach($ses as $s)if(($billedSes[$s['id']]??null)!==true&&isset($upfront[($s['quoteId']??'').'|'.($s['quoteLineId']??'')]))$byLine[($s['quoteId']??'').'|'.($s['quoteLineId']??'')][]=$s;
 foreach($byLine as $k=>$list){
  usort($list,fn($a,$b)=>strcmp(($a['date']??'').($a['createdAt']??''),($b['date']??'').($b['createdAt']??'')));
  $chunks=$upfront[$k];usort($chunks,fn($a,$b)=>strcmp(($a['inv']['date']??'').($a['inv']['no']??''),($b['inv']['date']??'').($b['inv']['no']??'')));$c=0;
  foreach($list as $s){
   $need=!empty($chunks[0]['line']['perUnit'])?max(0,(float)($s['units']??0)-(float)($billedSes[$s['id']]??0)):1.0;
   while($need>0.0001&&$c<count($chunks)){
    $ch=&$chunks[$c];if($ch['left']<=0.0001){$c++;unset($ch);continue;}
    $take=min($need,$ch['left']);$ch['left']-=$take;$need-=$take;$l=$ch['line'];$inv=$ch['inv'];unset($ch);
    if(substr((string)($s['date']??''),0,7)!==$month)continue;$branch=branchOf($s);if(!$branchOk($branch))continue;
    $unit=(float)($l['rate']??0)*(1-min(100,max(0,(float)($l['discPct']??0)))/100);
    $add(['date'=>$s['date'],'docNo'=>($s['no']??$s['id']).' (on '.($inv['no']??'').')','client'=>$s['clientName']??'','item'=>$s['procName']??($l['name']??'')],(array)($s['staffIds']??[]),'exec',$branch,round($unit*$take,2));
   }
   if($c>=count($chunks))break;
  }
 }
 usort($rows,fn($a,$b)=>strcmp($a['name'],$b['name'])?:strcmp($a['date'],$b['date'])?:strcmp($a['docNo'],$b['docNo']));
 return $rows;
}
