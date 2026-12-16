<?php
// Staff incentives, worked out from Aesthetics invoices and sessions. Nothing is stored per bill:
// the report is recalculated from live records, so cancelled invoices and sessions drop out on their own.
const HR_INC_ROLES=['Consultant/Doctor','Therapist','Aesthetics','Front Desk','Admin','Branch Admin','Manager','HR','Pharmacy','Housekeeping'];
const HR_INC_KINDS=['con','exec','sale'];

function hrIncDefaults(): array {
 $rates=[];foreach(HR_INC_ROLES as $role)$rates[$role]=['con'=>0,'exec'=>0,'sale'=>3];
 $rates['Consultant/Doctor']=['con'=>75,'exec'=>5,'sale'=>3];
 $rates['Therapist']=['con'=>0,'exec'=>3,'sale'=>3];
 return ['id'=>'incentive','rates'=>$rates,'branchRates'=>[],'both'=>true,'addToSalary'=>false];
}

function hrIncSettings(array $settingsRows): array {
 $d=hrIncDefaults();
 foreach($settingsRows as $r)if(($r['id']??'')==='incentive'){
  foreach(HR_INC_ROLES as $role)foreach(HR_INC_KINDS as $k)if(isset($r['rates'][$role][$k])&&is_numeric($r['rates'][$role][$k]))$d['rates'][$role][$k]=(float)$r['rates'][$role][$k];
  $d['branchRates']=is_array($r['branchRates']??null)?$r['branchRates']:[];
  $d['both']=($r['both']??true)!==false;$d['addToSalary']=!empty($r['addToSalary']);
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
 $out['both']=!empty($in['both']);$out['addToSalary']=!empty($in['addToSalary']);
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
 if(($line['src']??'')==='con')return true;
 $name=(string)($line['name']??'').' '.(string)($procs[$line['procId']??'']['name']??'');
 return stripos($name,'consult')!==false;
}

// Rows of one month: each row is one person's share of one bill line or upfront-billed session.
function hrIncRows(PDO $p,array $settings,string $month,callable $branchOk): array {
 $users=[];foreach(hrIncDocs($p,'spa_users') as $id=>$u)$users[$id]=['name'=>$u['name']??$u['userId']??$id,'role'=>$u['role']??''];
 $inv=hrIncDocs($p,'ae_invoices');$ses=hrIncDocs($p,'ae_sessions');$cons=hrIncDocs($p,'ae_consultations');$procs=hrIncDocs($p,'ae_procedures');
 $billedSes=[];$upfront=[];
 foreach($inv as $v)foreach($v['lines']??[] as $l){
  if(($l['src']??'')==='ses'&&!empty($l['srcId']))$billedSes[$l['srcId']]=true;
  if(($l['src']??'')==='qt'&&!empty($l['quoteLineId'])){$k=($l['quoteId']??'').'|'.$l['quoteLineId'];$upfront[$k]['qty']=($upfront[$k]['qty']??0)+(float)($l['qty']??0);$upfront[$k]['line']=$upfront[$k]['line']??$l;$upfront[$k]['inv']=$upfront[$k]['inv']??$v;}
 }
 $rows=[];
 $add=function(array $base,array $ids,string $kind,string $branch,float $amount) use (&$rows,$users,$settings){
  $ids=array_values(array_unique(array_filter(array_map('strval',$ids))));$n=count($ids);if(!$n||$amount<=0)return;
  foreach($ids as $uid){
   $u=$users[$uid]??['name'=>$uid,'role'=>''];$pct=hrIncRate($settings,$u['role'],$branch,$kind);$share=round($amount/$n,2);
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
   if($src==='qt')$performers=[]; // billed upfront: execution is earned as each session is done
   $base=['date'=>$v['date'],'docNo'=>$v['no']??$v['id'],'client'=>$v['clientName']??'','item'=>$l['name']??''];
   if(hrIncIsConsultation($l,$procs)){$add($base,$performers,'con',$branch,$net);continue;}
   $add($base,$performers,'exec',$branch,$net);
   $ref=(string)($l['referredBy']??'');
   if($ref!==''&&($settings['both']||!in_array($ref,array_map('strval',$performers),true)))$add($base,[$ref],'sale',$branch,$net);
  }
 }
 // Sessions covered by an upfront bill: the first sessions of each quotation item up to the quantity billed upfront.
 $byLine=[];foreach($ses as $s)if(empty($billedSes[$s['id']])&&isset($upfront[($s['quoteId']??'').'|'.($s['quoteLineId']??'')]))$byLine[($s['quoteId']??'').'|'.($s['quoteLineId']??'')][]=$s;
 foreach($byLine as $k=>$list){
  usort($list,fn($a,$b)=>strcmp(($a['date']??'').($a['createdAt']??''),($b['date']??'').($b['createdAt']??'')));
  $u=$upfront[$k];$l=$u['line'];$left=$u['qty'];$unit=(float)($l['rate']??0)*(1-min(100,max(0,(float)($l['discPct']??0)))/100);
  foreach($list as $s){
   if($left<=0.0001)break;$take=!empty($l['perUnit'])?min($left,(float)($s['units']??0)):1;$left-=$take;
   if(substr((string)($s['date']??''),0,7)!==$month)continue;$branch=branchOf($s);if(!$branchOk($branch))continue;
   $add(['date'=>$s['date'],'docNo'=>($s['no']??$s['id']).' (on '.($u['inv']['no']??'').')','client'=>$s['clientName']??'','item'=>$s['procName']??($l['name']??'')],(array)($s['staffIds']??[]),'exec',$branch,round($unit*$take,2));
  }
 }
 usort($rows,fn($a,$b)=>strcmp($a['name'],$b['name'])?:strcmp($a['date'],$b['date'])?:strcmp($a['docNo'],$b['docNo']));
 return $rows;
}
