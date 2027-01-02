<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store');
if(($_GET['attendance']??'')==='1')define('CLINIC_ATTENDANCE_ONLY',true);
session_name(defined('CLINIC_ATTENDANCE_ONLY')?'clinic_attendance_session':'clinic_flow_session'); session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax']); session_start();
function respond(int $s,array $b):void{http_response_code($s);echo json_encode($b,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);exit;}
function body():array{$x=json_decode((string)file_get_contents('php://input'),true);return is_array($x)?$x:[];}
function clean(array $u):array{unset($u['passwordHash']);return $u;}
$cf=__DIR__.'/config.php';if(!is_file($cf))respond(503,['error'=>'Database configuration is missing.']);
try{$cfg=require $cf;$pdo=new PDO('mysql:host='.$cfg['host'].';dbname='.$cfg['name'].';charset=utf8mb4',$cfg['user'],$cfg['pass'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_PERSISTENT=>true]);$pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');$pdo->exec('CREATE TABLE IF NOT EXISTS docs (collection VARCHAR(64) NOT NULL,id VARCHAR(100) NOT NULL,data LONGTEXT NOT NULL,updated_at DATETIME(3) NOT NULL,PRIMARY KEY(collection,id),KEY updated_at(updated_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');}catch(Throwable $e){error_log($e->getMessage());respond(500,['error'=>'Database connection failed.']);}
require_once __DIR__.'/branches.php';
branchBootstrap($pdo);
$cols=['branches','spa_clients','spa_services','spa_invoices','spa_receipts','spa_categories','spa_cities','spa_states','spa_users','spa_business','ph_items','ph_item_categories','ph_suppliers','ph_moves','ph_receipts','ae_proc_categories','ae_procedures','ae_appointments','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','ae_line_events','dept_openings','dept_usage','spa_mem_plans','spa_memberships','spa_redemptions','ph_supplier_payments','spa_mship_plans','spa_mships','wa_log','wa_inbox','exp_categories','exp_vendors','exp_expenses','exp_vendor_payments','spa_refunds','emi_lenders','emi_plans','emi_settlements','sales_targets','cash_entries','bank_accounts'];$method=$_SERVER['REQUEST_METHOD']??'GET';$in=$method==='GET'?[]:body();$action=$method==='GET'?($_GET['action']??'collection'):($in['action']??'collection');
function findUser(PDO $p,string $key):?array{$q=$p->prepare('SELECT id,data FROM docs WHERE collection=?');$q->execute(['spa_users']);foreach($q as $r){$u=json_decode($r['data'],true);if(is_array($u)&&((string)$r['id']===$key||strcasecmp((string)($u['userId']??''),$key)===0)){$u['id']=$r['id'];return $u;}}return null;}
function me(PDO $p):array{$id=$_SESSION['user_id']??'';$last=(int)($_SESSION['last_seen']??0);if(!$id||time()-$last>28800){session_unset();session_destroy();respond(401,['error'=>'Session expired.']);}$u=findUser($p,(string)$id);if(!$u||($u['status']??'Active')!=='Active'){session_unset();session_destroy();respond(403,['error'=>'Account is inactive.']);}$_SESSION['last_seen']=time();return $u;}
function admin(array $u):bool{return($u['role']??'')==='Admin';}function manager(array $u):bool{return in_array(($u['role']??''),['Admin','Manager','Branch Admin'],true);}function roleDept(array $u):string{return['Spa'=>'spa','Aesthetics'=>'aes','Therapist'=>'aes','Front Desk'=>'aes','Consultant/Doctor'=>'aes','Pharmacy'=>'pha'][$u['role']??'']??'';}function isDoc(array $u):bool{return in_array(($u['role']??''),['Consultant/Doctor','Therapist'],true);} /* Therapist has the same access as Consultant/Doctor */
function allowed(array $u,string $c,string $method):bool{if($c==='bank_accounts')return admin($u)||($method==='GET'&&(manager($u)||(roleDept($u)!==''&&!isDoc($u)))); /* others only to choose one on a payment: bankPublic() */if(in_array($c,['sales_targets','cash_entries'],true))return admin($u)||($c==='cash_entries'&&(($method!=='GET'&&accountant($u))||($method==='POST'&&branchAdmin($u)))); /* others read them through branch_dashboard, limited to their branches */if(accountant($u))return $method==='GET'&&in_array($c,['branches','spa_business'],true); /* Accounts > Reports only */if($c==='branches')return $method==='GET'||admin($u);if($c==='wa_inbox')return admin($u)&&$method==='GET';if($c==='spa_users'&&$method!=='GET')return admin($u)||branchAdmin($u);if(manager($u))return true;if(($u['role']??'')==='Housekeeping')return false; /* HR self-service only (served by hr.php) */if($c==='spa_refunds')return $method==='GET';if(isDoc($u)){if(in_array($c,['spa_clients','spa_cities','spa_states'],true))return $method!=='DELETE';if(in_array($c,['spa_invoices','spa_receipts','ph_moves','ph_receipts','ae_invoices'],true))return $method==='GET'; /* read-only: the app needs them to check full payment before sessions */if($c==='ph_items')return $method==='GET'||$method==='POST'; /* POST only adds: editing existing records is Admin-only in save() */if(in_array($c,['spa_users','spa_business','ae_proc_categories','ae_procedures'],true))return $method==='GET';return in_array($c,['ae_appointments','ae_consultations','ae_quotations','ae_sessions','ae_consents','ae_line_events'],true)&&$method!=='DELETE';}if($c==='wa_log')return $method==='GET';if($c==='wa_inbox')return false;if(in_array($c,['exp_categories','exp_vendors','exp_expenses','exp_vendor_payments'],true))return $method!=='DELETE';if(in_array($c,['emi_lenders','emi_plans','emi_settlements'],true))return $method==='GET'&&roleDept($u)!=='';if($c==='spa_receipts'&&($u['role']??'')==='Front Desk')return $method==='GET'; /* Front Desk reads receipts for EMI dues (PKJ, 18 Dec 2026) *//* EMI masters and lender settlements: managers write, department staff read */$d=roleDept($u);if(!$d)return false;if(in_array($c,['spa_clients','spa_cities','spa_states','spa_business'],true))return $method==='GET'||$c!=='spa_business';if($c==='spa_users')return $method==='GET';if($c==='ph_items'&&$d==='spa')return $method==='GET';if($d==='spa')return in_array($c,['spa_services','spa_invoices','spa_receipts','spa_categories','dept_openings','dept_usage','spa_mem_plans','spa_memberships','spa_redemptions','spa_mship_plans','spa_mships'],true);if($d==='aes')return in_array($c,['ae_proc_categories','ae_procedures','ae_appointments','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','ae_line_events','dept_openings','dept_usage','ph_items'],true);if($d==='pha')return in_array($c,['ph_items','ph_item_categories','ph_suppliers','ph_moves','ph_receipts','spa_receipts','ph_supplier_payments'],true);return false;}
/* Actor-aware writes share the same locked check for forms and bulk imports. */
function save(PDO $p,string $c,string $id,array $d,bool $cancelling=false,?array $actor=null,int $attempt=0):array{
 $input=$d;$own=!$p->inTransaction();if($own)$p->beginTransaction();$related=[];
 try{
  if($actor!==null)branchWriteLock($p,branchScoped($c)?branchCurrent($p,$actor):'shared:'.$c);
  $q=$p->prepare('SELECT data FROM docs WHERE collection=? AND id=? FOR UPDATE');$q->execute([$c,$id]);$stored=$q->fetchColumn();$old=$stored===false?[]:(json_decode((string)$stored,true)?:[]);
  $attendanceDetails=null;if($c==='spa_users'&&array_key_exists('attendanceDetails',$d)){if(!$actor||!is_array($d['attendanceDetails']))throw new DomainException('Invalid attendance details.');$attendanceDetails=$d['attendanceDetails'];unset($d['attendanceDetails']);}
  $d=branchPrepareSave($p,$c,$id,$d,$old,$actor);
  if($actor!==null&&$c==='emi_settlements'&&$stored===false){emiCheckSettlement($p,$id,$d);$related=array_merge($related,emiBookCost($p,$actor,$id,$d));}
  if($c==='spa_users'&&!array_key_exists('conFee',$d)&&array_key_exists('conFee',$old))$d['conFee']=$old['conFee']; /* the Users form and import don't carry the consultation fee: keep it */
  if($c==='spa_users'&&!array_key_exists('alsoDoctor',$d)&&array_key_exists('alsoDoctor',$old))$d['alsoDoctor']=$old['alsoDoctor']; /* the Users import doesn't carry "Also a doctor": keep it */
  if($c==='spa_users'&&$actor!==null){$phone=trim((string)($d['phone']??''));if($phone!==''&&!preg_match('/^[0-9]{10}$/D',$phone))throw new DomainException('Enter a valid 10-digit phone number, or leave it blank.');$d['phone']=$phone;}
  if($actor!==null&&$stored===false&&$c==='ae_appointments'&&isDoc($actor))throw new DomainException('Doctors can view appointments only.');if($actor!==null&&$c==='ae_line_events'&&in_array((string)($d['action']??''),['qtclose','qtreopen','stop','unstop'],true)&&!manager($actor))throw new DomainException('Only Admin or Manager can close or stop a treatment.');if($actor!==null&&$c==='ae_consultations')$d['createdById']=$stored===false?(string)($actor['id']??''):(string)($old['createdById']??'');if($actor!==null&&$stored!==false&&!branchCanEdit($actor,$c)&&!($c==='cash_entries'&&accountant($actor))&&!($c==='ae_consultations'&&!$cancelling&&empty($old['cancelled'])&&empty($d['cancelled'])&&($old['status']??'')==='In progress'&&($old['createdById']??'')!==''&&(string)$old['createdById']===(string)($actor['id']??''))&&!($c==='ae_consultations'&&isDoc($actor)&&!$cancelling&&empty($old['cancelled'])&&empty($d['cancelled'])&&in_array((string)($actor['id']??''),array_map('strval',(array)($old['staffIds']??[])),true)&&in_array((string)($actor['id']??''),array_map('strval',(array)($d['staffIds']??[])),true)))throw new DomainException('Only Admin can edit existing records, including bulk imports.');
  if($actor!==null&&$stored===false&&!admin($actor)&&!($c==='cash_entries'&&accountant($actor))&&is_string($d['date']??null)&&preg_match('/^\d{4}-\d{2}-\d{2}$/',$d['date'])&&$d['date']<(new DateTime('now',new DateTimeZone('Asia/Kolkata')))->format('Y-m-d'))throw new DomainException('Only Admin can enter a back date. Please use today’s date.');
  if($actor!==null&&!$cancelling&&$c==='ae_invoices')apptBillCheck($p,$id,$d);
  if(!$cancelling&&(!empty($old['cancelled'])||!empty($d['cancelled'])))throw new RuntimeException('Cancelled vouchers cannot be edited. Use the cancellation action for active vouchers.');
  $q=$p->prepare('INSERT INTO docs(collection,id,data,updated_at)VALUES(?,?,?,NOW(3)) ON DUPLICATE KEY UPDATE data=VALUES(data),updated_at=NOW(3)');$q->execute([$c,$id,json_encode($d,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)]);
  if($attendanceDetails!==null){require_once __DIR__.'/hr.php';branchWriteLock($p,'hr:global');hrSaveUserFormDetails($p,$actor,$id,$d,$attendanceDetails);}
  // Completing a linked appointment is a server-derived effect of a saved consultation/session.
  // Staff never receive permission to edit the appointment directly.
  if($actor!==null&&in_array($c,['ae_consultations','ae_sessions'],true)&&!empty($d['apptId'])&&!($c==='ae_consultations'&&($d['status']??'')==='In progress')){
   $apptId=(string)$d['apptId'];$q=$p->prepare('SELECT data FROM docs WHERE collection=? AND id=? FOR UPDATE');$q->execute(['ae_appointments',$apptId]);$value=$q->fetchColumn();$appt=$value===false?null:json_decode((string)$value,true);
   if(!$appt||branchOf($appt)!==branchCurrent($p,$actor)||!empty($appt['cancelled'])||($appt['status']??'')==='Cancelled'||($appt['clientId']??'')!==($d['clientId']??''))throw new RuntimeException('Choose an active appointment for this client.');
   if(($appt['status']??'')!=='Completed'){$appt['status']='Completed';$appt['updatedAt']=$d['updatedAt']??gmdate('Y-m-d\TH:i:s.000\Z');save($p,'ae_appointments',$apptId,$appt);}
   $appt['id']=$apptId;$related[]=['collection'=>'ae_appointments','record'=>$appt];
  }
  if($own)$p->commit();return $related;
 }catch(Throwable $e){if($own&&$p->inTransaction())$p->rollBack();if($own&&$attempt<3&&$e instanceof PDOException&&in_array((int)($e->errorInfo[1]??0),[1020,1205,1213],true)){usleep(random_int(10000,50000));return save($p,$c,$id,$input,$cancelling,$actor,$attempt+1);}throw $e;}
}
/* The appointments a bill covers: billed directly (apptId on the line) or through the consultation recorded for them. */
function apptsOnBill(array $inv,array $conAppt):array{
 $o=[];foreach((array)($inv['lines']??[]) as $l){
  if(!empty($l['apptId']))$o[(string)$l['apptId']]=true;
  elseif(($l['src']??'')==='con'&&($a=(string)($conAppt[$l['srcId']??'']??''))!=='')$o[$a]=true;}
 return $o;
}
/* An appointment can be on one active bill only, for the same client. */
function apptBillCheck(PDO $p,string $id,array $d):void{
 if(!array_filter((array)($d['lines']??[]),static fn($l)=>!empty($l['apptId'])||($l['src']??'')==='con'))return;
 $conAppt=[];foreach($p->query("SELECT id,data FROM docs WHERE collection='ae_consultations'") as $r)$conAppt[$r['id']]=(string)((json_decode($r['data'],true)?:[])['apptId']??'');
 $mine=apptsOnBill($d,$conAppt);if(!$mine)return;
 foreach((array)($d['lines']??[]) as $l)if(!empty($l['apptId'])){$a=branchRaw($p,'ae_appointments',(string)$l['apptId']);
  if(!empty($a['cancelled'])||($a['status']??'')==='Cancelled')throw new DomainException('Appointment '.($a['no']??'').' is cancelled. Remove it from this invoice.');
  if(($a['clientId']??'')!==($d['clientId']??''))throw new DomainException('Appointment '.($a['no']??'').' belongs to another client.');}
 foreach($p->query("SELECT id,data FROM docs WHERE collection='ae_invoices'")->fetchAll(PDO::FETCH_ASSOC) as $row){if($row['id']===$id)continue;$v=json_decode($row['data'],true)?:[];if(!empty($v['cancelled'])||branchOf($v)!==branchOf($d))continue;
  foreach(array_intersect_key(apptsOnBill($v,$conAppt),$mine) as $aid=>$_)throw new DomainException('Appointment '.(branchRaw($p,'ae_appointments',(string)$aid)['no']??'').' is already billed on '.($v['no']??'another invoice').'.');}
}
/* A lender settlement may only take this branch's active EMI receipts that no other settlement has taken. */
function emiCheckSettlement(PDO $p,string $id,array $d):void{
 $ids=array_values(array_unique(array_map('strval',(array)($d['receiptIds']??[]))));if(!$ids)throw new DomainException('Choose at least one EMI payment.');
 if(!((float)($d['received']??0)>0))throw new DomainException('Enter the amount received.');
 $q=$p->prepare('SELECT data FROM docs WHERE collection=? AND id=?');$fin=0.0;$bid=branchOf($d);
 foreach($ids as $rid){$q->execute(['spa_receipts',$rid]);$r=json_decode((string)($q->fetchColumn()?:'{}'),true)?:[];
  if(!$r||!empty($r['cancelled'])||($r['mode']??'')!=='EMI / Finance'||branchOf($r)!==$bid||(string)($r['emi']['lenderId']??'')!==(string)($d['lenderId']??''))throw new DomainException('One of the EMI payments is not available. Refresh the page and try again.');
  $fin+=(float)($r['amount']??0);}
 if((float)$d['received']>$fin+0.004)throw new DomainException('The amount received can’t be more than the financed amount.');
 $q=$p->prepare("SELECT id,data FROM docs WHERE collection='emi_settlements'");$q->execute();
 foreach($q as $row){if($row['id']===$id)continue;$s=json_decode($row['data'],true)?:[];if(!empty($s['cancelled']))continue;if(array_intersect($ids,array_map('strval',(array)($s['receiptIds']??[]))))throw new DomainException('One of these EMI payments is already settled in '.($s['no']??'another settlement').'. Refresh the page.');}
}
/* The finance cost (financed minus received) is booked as an expense in the same transaction as its settlement. */
function emiBookCost(PDO $p,array $actor,string $id,array &$d):array{
 $cost=round((float)($d['financed']??0)-(float)($d['received']??0),2);$d['costExpenseId']='';if($cost<=0.004)return [];
 $name='EMI subvention (finance cost)';$cat=null;$q=$p->prepare("SELECT id,data FROM docs WHERE collection='exp_categories'");$q->execute();
 foreach($q as $row){$x=json_decode($row['data'],true)?:[];if(strcasecmp(trim((string)($x['name']??'')),$name)===0){$x['id']=$row['id'];$cat=$x;break;}}
 $now=gmdate('Y-m-d\TH:i:s.000\Z');$out=[];
 if(!$cat){$cat=['name'=>$name,'adminOnly'=>false,'status'=>'Active','createdAt'=>$now,'updatedAt'=>$now];$cid='xc'.bin2hex(random_bytes(8));save($p,'exp_categories',$cid,$cat,false,$actor);$cat['id']=$cid;$out[]=['collection'=>'exp_categories','record'=>$cat];}
 $g=(float)($d['gstPct']??0);$gst=$g>0?round($cost*$g/(100+$g),2):0.0;$lender=(string)($d['lenderName']??'the lender');
 $dept=in_array((string)($d['costDept']??''),['Spa','Aesthetics','Pharmacy','Common'],true)?(string)$d['costDept']:'Aesthetics';
 $eid='ex'.bin2hex(random_bytes(8));
 $e=['date'=>(string)($d['date']??''),'dept'=>$dept,'catId'=>$cat['id'],'catName'=>$cat['name'],'adminOnly'=>!empty($cat['adminOnly']),'vendorId'=>'','vendorName'=>'','payee'=>$lender,'billNo'=>(string)($d['no']??''),
  'amount'=>round($cost-$gst,2),'gst'=>$g,'tax'=>$gst,'total'=>$cost,'paidNow'=>true,'mode'=>'Other','reference'=>'Kept by '.$lender,'bank'=>'','billFile'=>null,
  'note'=>'EMI subvention kept by '.$lender.' in settlement '.($d['no']??''),'emiSettleId'=>$id,'createdAt'=>$now,'updatedAt'=>$now,'createdBy'=>(string)($actor['name']??'')];
 save($p,'exp_expenses',$eid,$e,false,$actor);$d['costExpenseId']=$eid;
 $e=branchProject('exp_expenses',branchRaw($p,'exp_expenses',$eid),branchCurrent($p,$actor));$e['id']=$eid;$out[]=['collection'=>'exp_expenses','record'=>$e];
 return $out;
}
if(defined('CLINIC_ATTENDANCE_ONLY')){require_once __DIR__.'/attendance_google.php';attendanceDispatch($pdo,$cfg,$action,$in,$method);respond(403,['error'=>'Attendance access only.']);}
if($action==='hr'){require_once __DIR__.'/hr.php';hrHandle($pdo,me($pdo),$in,$method);}
if($action==='bootstrap'){
 $u=me($pdo);try{$bid=branchCurrent($pdo,$u);}catch(DomainException $e){respond(403,['error'=>$e->getMessage()]);}
 session_write_close();
 respond(200,branchStartupData($pdo,$u,$cols,$bid));
}
if($action==='branch_context'){respond(200,branchContext($pdo,me($pdo)));}
if($action==='branch_dashboard'){
 $u=me($pdo);if(!reportsUser($u))respond(403,['error'=>'Not permitted for your role.']);session_write_close();
 respond(200,branchReportData($pdo,$u,$cols));
}
branchActionGuard($pdo,$action);
if($action==='bank_assign'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);try{respond(200,['ok'=>true,'record'=>bankAssign($pdo,me($pdo),$in)]);}catch(DomainException $e){respond(403,['error'=>$e->getMessage()]);}}
if($action==='ph_transfer'){require_once __DIR__.'/transfers.php';trHandle($pdo,me($pdo),$in);}
if($action==='pay_page'&&isset($_GET['qr'])){$qi=(string)(waDoc($pdo,'pay_qr','main')['img']??'');if(!preg_match('#^data:image/(png|jpeg|webp);base64,(.+)$#',$qi,$m)){http_response_code(404);header('Content-Type: text/plain');echo 'No QR image.';exit;}
  $ext=$m[1]==='jpeg'?'jpg':$m[1];header('Content-Type: image/'.$m[1]);header('Content-Disposition: attachment; filename="Veda-QR.'.$ext.'"');header('X-Robots-Tag: noindex');echo base64_decode($m[2]);exit;}
if($action==='pay_page'){header('Content-Type: text/html; charset=utf-8');header('X-Robots-Tag: noindex');payPage($pdo);exit;}
if($action==='brand'){$q=$pdo->prepare('SELECT id,data FROM docs WHERE collection=? AND id IN (?,?)');$q->execute(['spa_business','profile','logo']);$n='';$l='';foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if($r['id']==='profile')$n=(string)($d['name']??'');if($r['id']==='logo')$l=(string)($d['data']??'');}respond(200,['name'=>$n,'logo'=>$l]);}
if($action==='login'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=findUser($pdo,trim((string)($in['userId']??'')));if(!$u||($u['status']??'Active')!=='Active'||empty($u['passwordHash'])||!password_verify((string)($in['password']??''),(string)$u['passwordHash']))respond(401,['error'=>'Invalid User ID or password.']);session_regenerate_id(true);$_SESSION['user_id']=$u['id'];$_SESSION['last_seen']=time();respond(200,['user'=>clean($u)]);}
if($action==='logout'){session_unset();session_destroy();respond(200,['ok'=>true]);}
if($action==='me'){respond(200,['user'=>clean(me($pdo))]);}
if($action==='change_password'){$u=me($pdo);$next=(string)($in['newPassword']??'');if(strlen($next)<8||!password_verify((string)($in['oldPassword']??''),(string)($u['passwordHash']??'')))respond(400,['error'=>'Password change failed.']);$u['passwordHash']=password_hash($next,PASSWORD_DEFAULT);$u['mustChangePassword']=false;save($pdo,'spa_users',$u['id'],$u);respond(200,['ok'=>true]);}
if($action==='reset_password'){$actor=me($pdo);$target=findUser($pdo,(string)($in['userId']??''));$next=(string)($in['newPassword']??'');if(!admin($actor)||!$target||strlen($next)<8)respond(403,['error'=>'Not permitted.']);if(!admin($actor)&&($target['role']??'')==='Admin')respond(403,['error'=>'Managers cannot modify Admin accounts.']);$target['passwordHash']=password_hash($next,PASSWORD_DEFAULT);$target['mustChangePassword']=true;save($pdo,'spa_users',$target['id'],$target);respond(200,['ok'=>true]);}
/* ---- files (photos, consent PDFs, educational PDFs): stored privately, only logged-in users can read them ---- */
if($method==='POST'&&isset($_POST['action']))$action=(string)$_POST['action'];
function fileDir(array $cfg):string{$d=rtrim((string)($cfg['uploads']??dirname(__DIR__).'/uploads'),'/');if(!is_dir($d)&&!@mkdir($d,0750,true))respond(500,['error'=>'Upload folder could not be created.']);$h=$d.'/.htaccess';if(!is_file($h))@file_put_contents($h,"<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");if(!is_file($d.'/index.html'))@file_put_contents($d.'/index.html','');return $d;}
function fileExt():array{return['application/pdf'=>'pdf','image/jpeg'=>'jpg','image/png'=>'png'];}
function fileFind(string $dir,string $id):?array{if(!preg_match('/^[a-f0-9]{32}$/',$id))return null;foreach(fileExt() as $mime=>$ext){$f=$dir.'/'.$id.'.'.$ext;if(is_file($f))return[$f,$mime];}return null;}
if($action==='file'){$u=me($pdo);if(!branchFileAllowed($pdo,$u,(string)($_GET['id']??'')))respond(403,['error'=>'This file is outside your assigned branches.']);$hit=fileFind(fileDir($cfg),(string)($_GET['id']??''));if(!$hit){http_response_code(404);header('Content-Type: text/plain');echo 'Not found';exit;}header_remove('Content-Type');header('Content-Type: '.$hit[1]);header('Content-Length: '.filesize($hit[0]));header('Content-Disposition: inline');header('X-Content-Type-Options: nosniff');header('Cache-Control: private, no-store');readfile($hit[0]);exit;}
if($action==='file_upload'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!manager($u)&&!in_array(roleDept($u),['spa','aes','pha'],true))respond(403,['error'=>'Not permitted for your role.']);$f=$_FILES['file']??null;if(!$f||($f['error']??1)!==UPLOAD_ERR_OK)respond(400,['error'=>'Upload failed. The file may be too large.']);if($f['size']>15*1024*1024)respond(400,['error'=>'The file must be 15 MB or smaller.']);$mime=(new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);$ext=fileExt()[$mime]??null;if(!$ext)respond(400,['error'=>'Only PDF, JPG or PNG files are allowed.']);$id=bin2hex(random_bytes(16));if(!move_uploaded_file($f['tmp_name'],fileDir($cfg).'/'.$id.'.'.$ext))respond(500,['error'=>'Could not save the file.']);save($pdo,'file_meta',$id,['branchId'=>branchCurrent($pdo,$u),'ownerId'=>$u['id'],'createdAt'=>gmdate('c')]);respond(200,['id'=>$id,'type'=>$mime]);}
if($action==='file_delete'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!branchFileDeletable($pdo,$u,(string)($in['id']??'')))respond(403,['error'=>'Not permitted for this file.']);$hit=fileFind(fileDir($cfg),(string)($in['id']??''));if($hit)@unlink($hit[0]);respond(200,['ok'=>true]);}
/* ---- WhatsApp (Meta Cloud API): settings are kept server-side; the access token never goes back to the browser ---- */
function waGroups():array{return['invoice','quotation','receipt','prescription','education','birthday'];}
function waDefaults():array{return['invoice'=>'invoice','quotation'=>'quotation','receipt'=>'receipt','prescription'=>'prescription','education'=>'education','birthday'=>'birthday'];}
function waCfg(PDO $p):array{$q=$p->prepare('SELECT data FROM docs WHERE collection=? AND id=?');$q->execute(['wa_config','main']);$r=$q->fetch();$d=$r?(json_decode($r['data'],true)?:[]):[];$d+=['phoneId'=>'','wabaId'=>'','token'=>'','on'=>[],'tpl'=>[],'lang'=>'en','cronKey'=>'','verifyToken'=>'','appSecret'=>'','testMode'=>false,'testNumber'=>'','upiId'=>'','upiName'=>''];foreach(waGroups() as $g){if(!isset($d['on'][$g]))$d['on'][$g]=false;if(empty($d['tpl'][$g])||$d['tpl'][$g]==='veda_'.$g)$d['tpl'][$g]=waDefaults()[$g];}return $d;}
function waPublic(array $c,bool $full):array{$o=['configured'=>$c['phoneId']!==''&&$c['token']!=='','on'=>$c['on'],'testMode'=>!empty($c['testMode']),'testNumber'=>!empty($c['testMode'])?(string)$c['testNumber']:''];if($full){$o+=['phoneId'=>$c['phoneId'],'wabaId'=>$c['wabaId'],'tokenMasked'=>$c['token']!==''?str_repeat('•',8).substr($c['token'],-4):'','tpl'=>$c['tpl'],'lang'=>$c['lang'],'verifyToken'=>$c['verifyToken'],'appSecretSet'=>$c['appSecret']!=='','testNumber'=>(string)$c['testNumber'],'upiId'=>(string)$c['upiId'],'upiName'=>(string)$c['upiName']];}return $o;}
/* test mode: every client message goes to the saved test number instead */
function waTest(array $c):string{return !empty($c['testMode'])?waPhone((string)$c['testNumber']):'';}
function waPhone(string $s):string{$d=preg_replace('/\D/','',$s);if(strlen($d)===11&&$d[0]==='0')$d=substr($d,1);if(strlen($d)===10)$d='91'.$d;return $d;}
function waHttp(string $url,string $token,$body,bool $multipart=false):array{
  if(!function_exists('curl_init'))return[0,['error'=>['message'=>'The server is missing the PHP curl extension.']]];
  $h=curl_init($url);$hdr=['Authorization: Bearer '.$token];
  if($multipart)$hdr[]='Expect:';else $hdr[]='Content-Type: application/json';
  curl_setopt_array($h,[CURLOPT_POST=>true,CURLOPT_HTTPHEADER=>$hdr,CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>45,CURLOPT_CONNECTTIMEOUT=>15]);
  curl_setopt($h,CURLOPT_POSTFIELDS,$multipart?$body:json_encode($body,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES));
  $raw=curl_exec($h);$code=(int)curl_getinfo($h,CURLINFO_HTTP_CODE);$err=curl_error($h);curl_close($h);
  if($raw===false)return[0,['error'=>['message'=>'Could not reach Meta: '.$err]]];
  return[$code,json_decode((string)$raw,true)?:[]];
}
function waErr(array $r):string{$e=$r['error']??[];$m=(string)($e['error_user_msg']??$e['message']??'Unknown error from Meta.');if(!empty($e['error_data']['details']))$m.=' — '.$e['error_data']['details'];return mb_substr($m,0,300);}
function waLog(PDO $p,array $rec):array{$id='wl'.bin2hex(random_bytes(8));$rec['at']=gmdate('c');save($p,'wa_log',$id,$rec);$rec['id']=$id;return $rec;}
function waLogged(PDO $p,string $kind,string $key):bool{$q=$p->prepare("SELECT data FROM docs WHERE collection='wa_log' AND data LIKE ?");$q->execute(['%'.str_replace(['\\','%','_'],['\\\\','\\%','\\_'],substr(json_encode($key,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES),1,-1)).'%']);foreach($q as $r){$d=json_decode($r['data'],true);if(($d['kind']??'')===$kind&&($d['dedupe']??'')===$key&&in_array(($d['status']??''),['sent','delivered','read'],true))return true;}return false;}
function waDoc(PDO $p,string $c,string $id):array{$q=$p->prepare('SELECT data FROM docs WHERE collection=? AND id=?');$q->execute([$c,$id]);$r=$q->fetch();return $r?(json_decode($r['data'],true)?:[]):[];}
/* send one template message; $file = [path, filename] for a PDF header, or null */
function waSendTpl(PDO $p,array $cfg,string $group,string $to,array $params,?array $file):array{
  $base=rtrim((string)($GLOBALS['cfg']['waBase']??'https://graph.facebook.com/v25.0'),'/').'/'.rawurlencode($cfg['phoneId']);$comps=[];
  if($file){[$code,$r]=waHttp($base.'/media',$cfg['token'],['messaging_product'=>'whatsapp','type'=>'application/pdf','file'=>new CURLFile($file[0],'application/pdf',$file[1])],true);
    if($code<200||$code>=300||empty($r['id']))return['ok'=>false,'error'=>'PDF upload failed: '.waErr($r)];
    $comps[]=['type'=>'header','parameters'=>[['type'=>'document','document'=>['id'=>$r['id'],'filename'=>$file[1]]]]];}
  if($params)$comps[]=['type'=>'body','parameters'=>array_map(function($t){return['type'=>'text','text'=>mb_substr(preg_replace('/\s+/',' ',(string)$t),0,900)];},$params)];
  $tpl=['name'=>$cfg['tpl'][$group],'language'=>['code'=>$cfg['lang']?:'en']];if($comps)$tpl['components']=$comps;
  [$code,$r]=waHttp($base.'/messages',$cfg['token'],['messaging_product'=>'whatsapp','to'=>$to,'type'=>'template','template'=>$tpl]);
  if($code>=200&&$code<300&&!empty($r['messages'][0]['id']))return['ok'=>true,'waId'=>$r['messages'][0]['id'],'payload'=>$tpl];
  return['ok'=>false,'error'=>waErr($r),'payload'=>$tpl,'code'=>(int)($r['error']['code']??0)];
}
/* public "Pay now" page: your UPI QR code and UPI ID */
function payPage(PDO $pdo):void{
  $h=function($x){return htmlspecialchars((string)$x,ENT_QUOTES,'UTF-8');};
  $q=$pdo->prepare('SELECT id,data FROM docs WHERE collection=? AND id IN (?,?)');$q->execute(['spa_business','profile','logo']);$bn='';$logo='';
  foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if($r['id']==='profile')$bn=(string)($d['name']??'');if($r['id']==='logo')$logo=(string)($d['data']??'');}
  if(strpos($logo,'data:image/')!==0)$logo='';$bn=$bn?:'Veda Associates';
  $c=waCfg($pdo);$upi=trim((string)$c['upiId']);$pn=trim((string)$c['upiName'])?:$bn;
  $qi=(string)(waDoc($pdo,'pay_qr','main')['img']??'');if(!preg_match('#^data:image/(png|jpeg|webp);base64,#',$qi))$qi='';
  $link=$upi!==''?'upi://pay?'.http_build_query(['pa'=>$upi,'pn'=>$pn,'cu'=>'INR'],'','&',PHP_QUERY_RFC3986):'';
  echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Pay · '.$h($bn).'</title>'
   .'<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px 16px;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1d2a24;background:linear-gradient(160deg,#eef4f0 0%,#dfeae3 55%,#e9efe6 100%)}'
   .'.card{width:100%;max-width:400px;background:#fff;border-radius:20px;box-shadow:0 10px 40px rgba(30,60,45,.12);padding:28px 24px;text-align:center}'
   .'.brand{display:flex;flex-direction:column;align-items:center;gap:8px;margin-bottom:6px}.brand img{width:auto;height:auto;max-width:200px;max-height:90px;object-fit:contain}.brand b{font-size:19px}'
   .'.muted{color:#5d6b64;font-size:14px}.qimg{display:block;width:100%;max-width:300px;margin:14px auto 4px;border-radius:12px}.qr{margin:16px auto 4px;width:220px;height:220px}.qr svg{width:220px;height:220px}'
   .'.upi{display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap;margin:12px 0 18px}.upi code{background:#eef3ef;padding:4px 10px;border-radius:6px;font-size:15px}'
   .'button.cp{font:inherit;font-size:13px;border:1px solid #cfd9d3;background:#fff;border-radius:8px;padding:4px 12px;cursor:pointer}'
   .'.pay{display:block;background:#1f6f4a;color:#fff;text-decoration:none;font-weight:600;font-size:17px;padding:14px;border-radius:12px}'
   .'.note{font-size:14px;background:#eef3ef;border-radius:12px;padding:12px;margin-top:18px}</style></head><body><main class="card">'
   .'<div class="brand">'.($logo!==''?'<img src="'.$h($logo).'" alt="">':'').'<b>'.$h($bn).'</b></div>';
  if($link===''&&$qi===''){echo '<p class="muted">Online payment is not available right now. Please contact us on WhatsApp.</p>';}
  else{
    echo ($qi!==''?'<img class="qimg" src="'.$h($qi).'" alt="UPI QR code">':'<div class="qr" id="qr" data-l="'.$h($link).'"></div>');
    if($link!=='')echo '<div class="upi"><span class="muted">UPI ID</span><code id="upi">'.$h($upi).'</code><button class="cp" type="button" onclick="var b=this;navigator.clipboard&&navigator.clipboard.writeText(document.getElementById(\'upi\').textContent).then(function(){b.textContent=\'Copied\'})">Copy</button></div>'
     ;
    if($qi!=='')echo '<a class="pay" href="pay.php?qr=1" download="Veda-QR.png">Save QR Image</a>';
    echo '<p class="note">After paying, please send the <b>payment screenshot</b> to us on WhatsApp. Our team will confirm it.</p>';
    if($qi===''&&$link!=='')echo '<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script><script>try{var e=document.getElementById("qr"),q=qrcode(0,"M");q.addData(e.getAttribute("data-l"));q.make();e.innerHTML=q.createSvgTag({cellSize:5,margin:2,scalable:true})}catch(x){}</script>';
  }
  echo '</main></body></html>';}
/* a one-page sample PDF for template tests */
function waSamplePdf(string $text):string{
  $t=preg_replace('/[^\x20-\x7E]/','',$text);$t=str_replace(['\\','(',')'],['\\\\','\\(','\\)'],$t);
  $stream="BT /F1 18 Tf 72 760 Td ($t) Tj 0 -28 Td /F1 12 Tf (This is a test document from the clinic system.) Tj ET";
  $objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>","<< /Length ".strlen($stream)." >>\nstream\n".$stream."\nendstream","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  $pdf="%PDF-1.4\n";$off=[];foreach($objs as $i=>$o){$off[]=strlen($pdf);$pdf.=($i+1)." 0 obj\n".$o."\nendobj\n";}
  $x=strlen($pdf);$pdf.="xref\n0 ".(count($objs)+1)."\n0000000000 65535 f \n";foreach($off as $o)$pdf.=sprintf("%010d 00000 n \n",$o);
  return $pdf."trailer\n<< /Size ".(count($objs)+1)." /Root 1 0 R >>\nstartxref\n".$x."\n%%EOF\n";
}
/* Meta webhook: delivery/read/failed statuses and STOP replies. Public URL, checked with the verify token (and app secret if saved). */
if(($_GET['action']??'')==='wa_webhook'){
  $c=waCfg($pdo);
  if($method==='GET'){$okv=($_GET['hub_mode']??'')==='subscribe'&&$c['verifyToken']!==''&&hash_equals($c['verifyToken'],(string)($_GET['hub_verify_token']??''));save($pdo,'wa_runs','hook-verify',['at'=>gmdate('c'),'ok'=>$okv]);if($okv){header('Content-Type: text/plain');echo (string)($_GET['hub_challenge']??'');exit;}http_response_code(403);echo 'Forbidden';exit;}
  $raw=(string)file_get_contents('php://input');
  if($c['appSecret']!==''){$sig=(string)($_SERVER['HTTP_X_HUB_SIGNATURE_256']??'');if(!hash_equals('sha256='.hash_hmac('sha256',$raw,$c['appSecret']),$sig)){save($pdo,'wa_runs','hook-last',['at'=>gmdate('c'),'state'=>'rejected','note'=>'App secret does not match']);http_response_code(403);exit;}}
  $j=json_decode($raw,true)?:[];
  $ns=0;$nm=0;foreach(($j['entry']??[]) as $en)foreach(($en['changes']??[]) as $ch){$ns+=count($ch['value']['statuses']??[]);$nm+=count($ch['value']['messages']??[]);}
  save($pdo,'wa_runs','hook-last',['at'=>gmdate('c'),'state'=>'ok','statuses'=>$ns,'messages'=>$nm,'field'=>(string)($j['entry'][0]['changes'][0]['field']??''),'waba'=>(string)($j['entry'][0]['id']??'')]);
  foreach(($j['entry']??[]) as $en)foreach(($en['changes']??[]) as $ch){$v=$ch['value']??[];
    foreach(($v['statuses']??[]) as $st){$wid=(string)($st['id']??'');if($wid==='')continue;
      $q=$pdo->prepare("SELECT id,data FROM docs WHERE collection='wa_log' AND data LIKE ?");$q->execute(['%'.$wid.'%']);
      foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if(($d['waId']??'')!==$wid)continue;
        $new=(string)($st['status']??'');$rank=['sent'=>1,'delivered'=>2,'read'=>3,'failed'=>4];
        if(($rank[$new]??0)>=($rank[$d['status']??'sent']??0)||$new==='failed'){$d['status']=$new;$d[$new.'At']=gmdate('c');
          if($new==='failed'){$e=$st['errors'][0]??[];$d['error']=mb_substr(trim('(#'.($e['code']??'').') '.($e['title']??'').' '.($e['error_data']['details']??$e['message']??'')),0,300);
            $n=(int)($d['retries']??0);if((int)($e['code']??0)===130429&&!empty($d['payload'])&&$n<3){$d['retryAt']=gmdate('c',time()+[300,1200,3600][$n]);}else{unset($d['retryAt']);}}
          save($pdo,'wa_log',$r['id'],$d);}}}
    $names=[];foreach(($v['contacts']??[]) as $ct)$names[(string)($ct['wa_id']??'')]=(string)($ct['profile']['name']??'');
    foreach(($v['messages']??[]) as $m){waInboxStore($pdo,$m,$names);}
    foreach(($v['messages']??[]) as $m){$txt=strtolower(trim((string)($m['text']['body']??$m['button']['text']??'')));
      if(in_array($txt,['stop','unsubscribe','stop messages'],true)){$from=substr(preg_replace('/\D/','',(string)($m['from']??'')),-10);
        $q=$pdo->prepare("SELECT id,data FROM docs WHERE collection='spa_clients'");$q->execute();
        foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if($from!==''&&substr(preg_replace('/\D/','',(string)($d['phone']??'')),-10)===$from){$d['waOff']=true;save($pdo,'spa_clients',$r['id'],$d);}}}}
  }
  respond(200,['ok'=>true]);
}
/* ---- WhatsApp inbox: incoming client messages and staff replies (Admin and Manager) ---- */
function waLast10(string $p):string{return substr(preg_replace('/\D/','',$p),-10);}
function waClientByPhone(PDO $pdo,string $p):array{$l=waLast10($p);if($l==='')return[];$q=$pdo->prepare("SELECT id,data FROM docs WHERE collection='spa_clients' AND data LIKE ?");$q->execute(['%'.$l.'%']);foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if(waLast10((string)($d['phone']??''))===$l)return['id'=>$r['id'],'name'=>(string)($d['name']??'')];}return[];}
function waInboxStore(PDO $pdo,array $m,array $names):void{
  $id=(string)($m['id']??'');if($id==='')return;$from=(string)($m['from']??'');$t=(string)($m['type']??'text');
  $text=(string)($m['text']['body']??$m['button']['text']??$m['interactive']['button_reply']['title']??$m['interactive']['list_reply']['title']??$m['reaction']['emoji']??'');
  $media=$m[$t]??[];$cap=is_array($media)?(string)($media['caption']??''):'';
  if($t==='location'){$text='📍 '.trim(($m['location']['name']??'').' '.($m['location']['address']??'')).' ('.($m['location']['latitude']??'').', '.($m['location']['longitude']??'').')';}
  $cl=waClientByPhone($pdo,$from);
  save($pdo,'wa_inbox','in_'.preg_replace('/[^A-Za-z0-9_.=-]/','',$id),['dir'=>'in','waId'=>$id,'from'=>$from,'last10'=>waLast10($from),'profileName'=>$names[$from]??'','clientId'=>$cl['id']??'','clientName'=>$cl['name']??'',
    'type'=>$t,'text'=>$text?:$cap,'caption'=>$cap,'mediaId'=>is_array($media)?(string)($media['id']??''):'','mime'=>is_array($media)?(string)($media['mime_type']??''):'','filename'=>is_array($media)?(string)($media['filename']??''):'',
    'at'=>gmdate('c',(int)($m['timestamp']??time())),'read'=>false]);
}
function waGet(string $url,string $token):array{if(!function_exists('curl_init'))return[0,'',''];$h=curl_init($url);curl_setopt_array($h,[CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$token],CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>60,CURLOPT_FOLLOWLOCATION=>true,CURLOPT_USERAGENT=>'clinic-system']);$raw=curl_exec($h);$code=(int)curl_getinfo($h,CURLINFO_HTTP_CODE);$type=(string)curl_getinfo($h,CURLINFO_CONTENT_TYPE);curl_close($h);return[$code,(string)$raw,$type];}
function waBase(array $c):string{return rtrim((string)($GLOBALS['cfg']['waBase']??'https://graph.facebook.com/v25.0'),'/');}
if($action==='wa_reply'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!manager($u))respond(403,['error'=>'Only Admin or Manager can reply.']);$c=waCfg($pdo);
  if($c['phoneId']===''||$c['token']==='')respond(400,['error'=>'WhatsApp is not set up yet.']);
  $l10=waLast10((string)($in['to']??''));$text=trim((string)($in['text']??''));if($l10===''||$text==='')respond(400,['error'=>'Type a message.']);
  $q=$pdo->prepare("SELECT data FROM docs WHERE collection='wa_inbox' AND data LIKE ?");$q->execute(['%"last10":"'.$l10.'"%']);$last=0;$to='';
  foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if(($d['dir']??'')==='in'){$ts=strtotime((string)($d['at']??''))?:0;if($ts>$last){$last=$ts;$to=(string)$d['from'];}}}
  if(!$last||time()-$last>86400)respond(400,['error'=>'The 24-hour reply window has closed. WhatsApp only allows an approved template now.']);
  [$code,$r]=waHttp(waBase($c).'/'.rawurlencode($c['phoneId']).'/messages',$c['token'],['messaging_product'=>'whatsapp','recipient_type'=>'individual','to'=>$to,'type'=>'text','text'=>['preview_url'=>false,'body'=>mb_substr($text,0,4000)]]);
  $ok=$code>=200&&$code<300&&!empty($r['messages'][0]['id']);$wid=$ok?(string)$r['messages'][0]['id']:'';
  $cl=waClientByPhone($pdo,$to);$id='out_'.($wid!==''?preg_replace('/[^A-Za-z0-9_.=-]/','',$wid):bin2hex(random_bytes(8)));
  $rec=['dir'=>'out','waId'=>$wid,'from'=>$to,'last10'=>$l10,'clientId'=>$cl['id']??'','clientName'=>$cl['name']??'','type'=>'text','text'=>$text,'at'=>gmdate('c'),'read'=>true,'by'=>$u['name']??'','status'=>$ok?'sent':'failed','error'=>$ok?'':waErr($r)];
  save($pdo,'wa_inbox',$id,$rec);$rec['id']=$id;
  if(!$ok)respond(400,['error'=>$rec['error'],'rec'=>$rec]);respond(200,['ok'=>true,'rec'=>$rec]);}
if($action==='wa_read'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!manager($u))respond(403,['error'=>'Not permitted.']);$c=waCfg($pdo);$l10=waLast10((string)($in['to']??''));if($l10==='')respond(400,['error'=>'Missing number.']);
  $q=$pdo->prepare("SELECT id,data FROM docs WHERE collection='wa_inbox' AND data LIKE ?");$q->execute(['%"last10":"'.$l10.'"%']);$latest='';$lt='';
  foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if(($d['dir']??'')==='in'&&empty($d['read'])){$d['read']=true;save($pdo,'wa_inbox',$r['id'],$d);if(($d['at']??'')>$lt){$lt=$d['at'];$latest=(string)$d['waId'];}}}
  if($latest!==''&&$c['token']!==''&&$c['phoneId']!=='')waHttp(waBase($c).'/'.rawurlencode($c['phoneId']).'/messages',$c['token'],['messaging_product'=>'whatsapp','status'=>'read','message_id'=>$latest]);
  respond(200,['ok'=>true]);}
if($action==='wa_media'){$u=me($pdo);if(!manager($u)){http_response_code(403);exit;}$c=waCfg($pdo);$id=(string)($_GET['id']??'');$d=waDoc($pdo,'wa_inbox',$id);if(empty($d['mediaId'])){http_response_code(404);echo 'Not found';exit;}
  $dir=fileDir($cfg);$key=hash('sha256',$d['mediaId']);$exts=['image/jpeg'=>'jpg','image/png'=>'png','image/webp'=>'webp','application/pdf'=>'pdf','audio/ogg'=>'ogg','audio/mpeg'=>'mp3','video/mp4'=>'mp4'];$mime=strtok((string)($d['mime']??''),';');$ext=$exts[$mime]??'bin';$path=$dir.'/wa_'.$key.'.'.$ext;
  if(!is_file($path)){[$code,$raw]=waGet(waBase($c).'/'.rawurlencode($d['mediaId']),$c['token']);$meta=json_decode($raw,true)?:[];if(empty($meta['url'])){http_response_code(404);echo 'This file is no longer available from WhatsApp.';exit;}[$c2,$bin]=waGet((string)$meta['url'],$c['token']);if($c2<200||$c2>=300||$bin===''){http_response_code(502);echo 'Could not download the file.';exit;}file_put_contents($path,$bin);}
  header_remove('Content-Type');header('Content-Type: '.($mime?:'application/octet-stream'));header('Content-Length: '.filesize($path));header('Content-Disposition: inline; filename="'.preg_replace('/[^A-Za-z0-9._ -]/','',(string)($d['filename']??'')?:('whatsapp.'.$ext)).'"');header('X-Content-Type-Options: nosniff');readfile($path);exit;}
/* link the app to the WhatsApp account so Meta sends delivery reports and incoming messages */
if($action==='wa_subscribe'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!admin($u))respond(403,['error'=>'Only Admin can do this.']);$c=waCfg($pdo);if($c['wabaId']===''||$c['token']==='')respond(400,['error'=>'Save the WhatsApp Business Account ID and the token first.']);
  [$code,$r]=waHttp(waBase($c).'/'.rawurlencode($c['wabaId']).'/subscribed_apps',$c['token'],[]);if(!($code>=200&&$code<300&&!empty($r['success'])))respond(400,['error'=>waErr($r)]);
  [$c2,$raw2]=waGet(waBase($c).'/'.rawurlencode($c['wabaId']).'/subscribed_apps',$c['token']);$l=json_decode($raw2,true)?:[];$apps=[];foreach(($l['data']??[]) as $x){$d=$x['whatsapp_business_api_data']??$x;$apps[]=['id'=>(string)($d['id']??''),'name'=>(string)($d['name']??'')];}
  respond(200,['ok'=>true,'apps'=>$apps]);}
if($action==='pay_qr'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!admin($u))respond(403,['error'=>'Only Admin can change this.']);$img=(string)($in['img']??'');
  if($img!==''&&(!preg_match('#^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$#',$img)||strlen($img)>2000000))respond(400,['error'=>'Choose a PNG or JPG image under 1.5 MB.']);
  save($pdo,'pay_qr','main',['img'=>$img,'at'=>gmdate('c'),'by'=>$u['name']??'']);respond(200,['ok'=>true,'qrImg'=>$img]);}
if($action==='wa_status'){$u=me($pdo);session_write_close();if(admin($u))waDaily($pdo);respond(200,waPublic(waCfg($pdo),false));}
if($action==='wa_tick'){$u=me($pdo);session_write_close();respond(200,admin($u)?waRetryDue($pdo,false):['sent'=>0,'failed'=>0,'left'=>0]);}
if($action==='wa_retry'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!manager($u))respond(403,['error'=>'Only Admin or Manager can retry messages.']);$r=waRetryDue($pdo,true);$c=waCfg($pdo);if(!empty($c['on']['birthday'])){$b=waBirthdays($pdo,$c);$r['sent']+=$b['sent'];$r['failed']+=$b['failed'];}respond(200,$r);}
if($action==='wa_get'){$u=me($pdo);if(!admin($u))respond(403,['error'=>'Only Admin can open WhatsApp settings.']);respond(200,waPublic(waCfg($pdo),true)+['lastRun'=>waLastRun($pdo),'lastHook'=>(string)(waDoc($pdo,'wa_runs','hook-last')['at']??''),'hook'=>waDoc($pdo,'wa_runs','hook-last')?:null,'verify'=>waDoc($pdo,'wa_runs','hook-verify')?:null,'qrImg'=>(string)(waDoc($pdo,'pay_qr','main')['img']??'')]);}
if($action==='wa_save'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!admin($u))respond(403,['error'=>'Only Admin can change WhatsApp settings.']);$c=waCfg($pdo);
  foreach(['phoneId','wabaId'] as $k)if(isset($in[$k]))$c[$k]=preg_replace('/\D/','',(string)$in[$k]);
  if(isset($in['token'])&&trim((string)$in['token'])!=='')$c['token']=trim((string)$in['token']);
  if(!empty($in['clearToken']))$c['token']='';
  if($c['verifyToken']==='')$c['verifyToken']=bin2hex(random_bytes(12));
  if(!empty($in['clearSecret']))$c['appSecret']='';
  if(isset($in['appSecret'])&&trim((string)$in['appSecret'])!=='')$c['appSecret']=preg_replace('/[^a-f0-9]/i','',(string)$in['appSecret']);
  if(isset($in['upiId']))$c['upiId']=mb_substr(preg_replace('/[^A-Za-z0-9.\-_@]/','',(string)$in['upiId']),0,80);
  if(isset($in['upiName']))$c['upiName']=mb_substr(trim(preg_replace('/\s+/',' ',(string)$in['upiName'])),0,60);
  if(isset($in['testNumber']))$c['testNumber']=preg_replace('/\D/','',(string)$in['testNumber']);
  if(isset($in['testMode'])){$c['testMode']=(bool)$in['testMode'];if($c['testMode']&&strlen(waPhone($c['testNumber']))<11)respond(400,['error'=>'Enter a valid test mobile number to turn on test mode.']);}
  if(isset($in['lang']))$c['lang']=preg_replace('/[^A-Za-z_]/','',(string)$in['lang'])?:'en';
  foreach(waGroups() as $g){if(isset($in['on'][$g]))$c['on'][$g]=(bool)$in['on'][$g];if(isset($in['tpl'][$g])){$t=preg_replace('/[^a-z0-9_]/','',strtolower((string)$in['tpl'][$g]));$c['tpl'][$g]=$t?:waDefaults()[$g];}}
  save($pdo,'wa_config','main',$c);respond(200,waPublic($c,true)+['lastRun'=>waLastRun($pdo)]);}
if($action==='wa_test'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);if(!admin($u))respond(403,['error'=>'Only Admin can send a test.']);$c=waCfg($pdo);if($c['phoneId']===''||$c['token']==='')respond(400,['error'=>'Save the Phone number ID and Access token first.']);$to=waPhone((string)($in['to']??''));if(strlen($to)<11)respond(400,['error'=>'Enter a valid mobile number.']);
  $which=(string)($in['tpl']??'hello_world');
  if(in_array($which,waGroups(),true)){$biz=waDoc($pdo,'spa_business','profile');$bn=(string)($biz['name']??'us');$amt="\u{20B9}1,000.00";$today=(new DateTime('now',new DateTimeZone('Asia/Kolkata')))->format('d M Y');
    $P=['invoice'=>['Test',$bn,'INV-TEST',$amt],'quotation'=>['Test',$bn,'QTN-TEST',$amt],'receipt'=>['Test',$amt,'RCT-TEST',$bn],'prescription'=>['Test',$bn,$today],'education'=>['Test','Sample procedure',$bn],'birthday'=>['Test',$bn]];
    $file=null;$tmp=null;if($which!=='birthday'){$tmp=tempnam(sys_get_temp_dir(),'wat');file_put_contents($tmp,waSamplePdf('Test '.ucfirst($which).' - '.$bn));$file=[$tmp,'TEST-'.strtoupper($which).'.pdf'];}
    $r=waSendTpl($pdo,$c,$which,$to,$P[$which],$file);if($tmp)@unlink($tmp);}
  else{$tc=$c;$tc['tpl']['test']='hello_world';$tc['lang']='en_US';$r=waSendTpl($pdo,$tc,'test',$to,[],null);}
  waLog($pdo,['kind'=>'test','group'=>'test','to'=>$to,'clientName'=>'Test message','status'=>$r['ok']?'sent':'failed','error'=>$r['error']??'','waId'=>$r['waId']??'','by'=>$u['name']??'']);
  if(!$r['ok'])respond(400,['error'=>$r['error']]);respond(200,['ok'=>true]);}
if($action==='wa_send'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);$c=waCfg($pdo);$group=(string)($in['group']??'');if(!in_array($group,waGroups(),true))respond(400,['error'=>'Unknown message type.']);
  $bid=branchCurrent($pdo,$u);$sourceCols=['inv'=>'spa_invoices','aeinv'=>'ae_invoices','phsale'=>'ph_moves','quote'=>'ae_quotations','receipt'=>'spa_receipts','conrx'=>'ae_consultations','sesrx'=>'ae_sessions','edu'=>'ae_sessions'];
  $sourceCol=$sourceCols[(string)($in['kind']??'')]??'';$sourceId=(string)($in['docId']??'');$source=$sourceCol?branchRaw($pdo,$sourceCol,$sourceId):[];
  if(!$source&&$sourceCol==='spa_receipts'){$sourceCol='ph_receipts';$source=branchRaw($pdo,$sourceCol,$sourceId);}
  if(!$source||!allowed($u,$sourceCol,'GET')||branchOf($source)!==$bid)respond(403,['error'=>'The message source is outside this branch.']);
  if(isDoc($u)){ $source['id']=$sourceId;if(!docSees(docScope($pdo,(string)$u['id']),$sourceCol,$source))respond(403,['error'=>'Not permitted for this record.']); }
  if(!empty($in['fileId'])&&!branchFileAllowed($pdo,$u,(string)$in['fileId']))respond(403,['error'=>'Not permitted for this file.']);
  $manual=!empty($in['manual']);$base=['branchId'=>$bid]+['kind'=>(string)($in['kind']??$group),'group'=>$group,'docId'=>(string)($in['docId']??''),'docNo'=>(string)($in['docNo']??''),'clientId'=>(string)($in['clientId']??''),'clientName'=>(string)($in['clientName']??''),'dedupe'=>(string)($in['dedupe']??''),'manual'=>$manual,'by'=>$u['name']??''];
  if($c['phoneId']===''||$c['token']==='')respond(200,['skipped'=>'WhatsApp is not set up yet.']);
  if(!$manual&&empty($c['on'][$group]))respond(200,['skipped'=>'Automatic sending is off for this message.']);
  $cl=$base['clientId']!==''?waDoc($pdo,'spa_clients',$base['clientId']):[];
  if(!empty($cl['waOff']))respond(200,['skipped'=>'The client has WhatsApp messages turned off.']);
  $to=waPhone((string)($in['to']??($cl['phone']??'')));$tn=waTest($c);
  if($tn!==''){$base['test']=true;$base['origTo']=$to;$to=$tn;if($base['dedupe']!=='')$base['dedupe']='test:'.$base['dedupe'];}
  if(strlen($to)<11){$l=waLog($pdo,$base+['to'=>$to,'status'=>'failed','error'=>'No valid mobile number for the client.']);respond(200,['ok'=>false,'error'=>$l['error'],'log'=>$l]);}
  if(!$manual&&$base['dedupe']!==''&&waLogged($pdo,$base['kind'],$base['dedupe']))respond(200,['skipped'=>'Already sent before.']);
  $file=null;$tmp=null;
  if(!empty($in['pdf'])){$bin=base64_decode((string)$in['pdf'],true);if($bin===false||strlen($bin)>15*1024*1024||substr($bin,0,4)!=='%PDF')respond(400,['error'=>'The PDF could not be read.']);$tmp=tempnam(sys_get_temp_dir(),'wa');file_put_contents($tmp,$bin);$file=[$tmp,preg_replace('/[^A-Za-z0-9._ -]/','',(string)($in['filename']??'document.pdf'))?:'document.pdf'];}
  elseif(!empty($in['fileId'])){$hit=fileFind(fileDir($cfg),(string)$in['fileId']);if(!$hit||$hit[1]!=='application/pdf'){$l=waLog($pdo,$base+['to'=>$to,'status'=>'failed','error'=>'The PDF file was not found on the server.']);respond(200,['ok'=>false,'error'=>$l['error'],'log'=>$l]);}$file=[$hit[0],preg_replace('/[^A-Za-z0-9._ -]/','',(string)($in['filename']??'document.pdf'))?:'document.pdf'];}
  $params=array_values(array_map('strval',is_array($in['params']??null)?$in['params']:[]));
  $r=waSendTpl($pdo,$c,$group,$to,$params,$file);if($tmp)@unlink($tmp);
  $l=waLog($pdo,$base+['to'=>$to,'status'=>$r['ok']?'sent':'failed','error'=>$r['error']??'','waId'=>$r['waId']??'','payload'=>$r['payload']??null]+(!$r['ok']&&($r['code']??0)===130429?['retries'=>0,'retryAt'=>gmdate('c',time()+300)]:[]));
  respond(200,['ok'=>$r['ok'],'error'=>$r['error']??'','log'=>$l,'test'=>$tn!=='']);}
/* Messages Meta refused with #130429 ("too many messages") are sent again later from their saved payload, one every 2.5 s.
   Runs at most every 2 minutes; $all = the Retry failed button (failed messages of the last 3 days, retried now). */
function waRetryDue(PDO $pdo,bool $all=false):array{
  $c=waCfg($pdo);if($c['phoneId']===''||$c['token']==='')return['sent'=>0,'failed'=>0,'left'=>0];
  if(!$all){$lk=waDoc($pdo,'wa_runs','retry-tick');if(!empty($lk['at'])&&time()-strtotime((string)$lk['at'])<110)return['sent'=>0,'failed'=>0,'left'=>0];save($pdo,'wa_runs','retry-tick',['at'=>gmdate('c')]);}
  $q=$pdo->prepare("SELECT id,data FROM docs WHERE collection='wa_log' AND data LIKE ?");$q->execute([$all?'%"status":"failed"%':'%"retryAt"%']);
  $due=[];$now=time();$from=$now-3*86400;
  foreach($q->fetchAll() as $r){$d=json_decode($r['data'],true)?:[];if(($d['status']??'')!=='failed'||empty($d['payload'])||empty($d['to']))continue;
    if($all){if(strtotime((string)($d['at']??''))<$from)continue;}elseif(empty($d['retryAt'])||strtotime((string)$d['retryAt'])>$now)continue;
    $due[]=[$r['id'],$d];}
  usort($due,function($a,$b){return strcmp((string)($a[1]['at']??''),(string)($b[1]['at']??''));});
  $max=$all?40:6;$sent=0;$failed=0;@set_time_limit(180);ignore_user_abort(true);
  $base=rtrim((string)($GLOBALS['cfg']['waBase']??'https://graph.facebook.com/v25.0'),'/').'/'.rawurlencode($c['phoneId']);
  foreach(array_slice($due,0,$max) as $i=>[$id,$d]){if($i)usleep(2500000);
    [$code,$r]=waHttp($base.'/messages',$c['token'],['messaging_product'=>'whatsapp','to'=>$d['to'],'type'=>'template','template'=>$d['payload']]);
    $n=(int)($d['retries']??0)+1;$d['retries']=$n;$d['retriedAt']=gmdate('c');
    if($code>=200&&$code<300&&!empty($r['messages'][0]['id'])){$d['status']='sent';$d['waId']=$r['messages'][0]['id'];$d['error']='';unset($d['retryAt']);$sent++;}
    else{$d['error']=waErr($r);if((int)($r['error']['code']??0)===130429&&$n<3)$d['retryAt']=gmdate('c',time()+[300,1200,3600][$n]??3600);else unset($d['retryAt']);$failed++;}
    save($pdo,'wa_log',$id,$d);}
  return['sent'=>$sent,'failed'=>$failed,'left'=>max(0,count($due)-$max)];
}
/* daily job (Hostinger cron): birthday wishes. Called with the secret cron key. */
/* birthday wishes for today (IST); safe to call many times: each client gets one wish per year */
function waBirthdays(PDO $pdo,array $c):array{
  $now=new DateTime('now',new DateTimeZone('Asia/Kolkata'));$md=$now->format('m-d');$yr=$now->format('Y');
  $biz=waDoc($pdo,'spa_business','profile');$bname=(string)($biz['name']??'');$sent=0;$failed=0;
  $q=$pdo->prepare("SELECT id,data FROM docs WHERE collection='spa_clients'");$q->execute();$rows=$q->fetchAll();
  foreach($rows as $row){$cl=json_decode($row['data'],true)?:[];$dob=(string)($cl['dob']??'');if(strlen($dob)<10||substr($dob,5,5)!==$md||!empty($cl['waOff']))continue;
    $to=waPhone((string)($cl['phone']??''));$tn=waTest($c);$orig=$to;if($tn!==''){$to=$tn;}if(strlen($to)<11)continue;$dk=($tn!==''?'test:':'').$row['id'].'|'.$yr;if(waLogged($pdo,'birthday',$dk))continue;
    $first=trim(explode(' ',trim((string)($cl['name']??'')))[0]??'');$r=waSendTpl($pdo,$c,'birthday',$to,[$first?:'there',$bname?:'us'],null);
    waLog($pdo,['kind'=>'birthday','group'=>'birthday','clientId'=>$row['id'],'clientName'=>(string)($cl['name']??''),'to'=>$to,'dedupe'=>$dk,'status'=>$r['ok']?'sent':'failed','error'=>$r['error']??'','waId'=>$r['waId']??'','payload'=>$r['payload']??null,'by'=>'Automatic (daily)']+(!$r['ok']&&($r['code']??0)===130429?['retries'=>0,'retryAt'=>gmdate('c',time()+300)]:[])+($tn!==''?['test'=>true,'origTo'=>$orig]:[]));
    $r['ok']?$sent++:$failed++;usleep(2500000);}
  return['sent'=>$sent,'failed'=>$failed];
}
/* runs once a day, the first time the system is used after 9:00 AM IST (no cron needed) */
function waDaily(PDO $pdo):void{
  $c=waCfg($pdo);if($c['phoneId']===''||$c['token']===''||empty($c['on']['birthday']))return;
  $now=new DateTime('now',new DateTimeZone('Asia/Kolkata'));if((int)$now->format('G')<9)return;
  $id='bday-'.$now->format('Y-m-d').(waTest($c)!==''?'-test':'');
  try{$q=$pdo->prepare('INSERT INTO docs(collection,id,data,updated_at)VALUES(?,?,?,CURRENT_TIMESTAMP)');$q->execute(['wa_runs',$id,json_encode(['state'=>'running','at'=>gmdate('c')])]);}catch(Throwable $e){return;}
  @set_time_limit(300);ignore_user_abort(true);$r=waBirthdays($pdo,$c);
  save($pdo,'wa_runs',$id,['state'=>'done','at'=>gmdate('c'),'sent'=>$r['sent'],'failed'=>$r['failed']]);
}
function waLastRun(PDO $pdo):?array{$q=$pdo->prepare("SELECT id,data FROM docs WHERE collection='wa_runs' AND id LIKE 'bday-%' ORDER BY id DESC LIMIT 1");$q->execute();$r=$q->fetch();if(!$r)return null;$d=json_decode($r['data'],true)?:[];$d['day']=substr($r['id'],5);return $d;}
/* ---- expenses: department staff see their own department; Admin-only categories (e.g. Salaries) are for Admin only ---- */
/* Consultant/Doctor: only appointments, consultations and sessions they are on, and the quotations, consents and tracker notes that belong to them */
function docScope(PDO $p,string $uid):array{
  $bid=branchCurrent($p,me($p));
  $rows=function(string $c)use($p,$bid){$q=$p->prepare('SELECT id,data FROM docs WHERE collection=?');$q->execute([$c]);$o=[];foreach($q as $r){$d=json_decode($r['data'],true);if(is_array($d)&&branchOf($d)===$bid){$d['id']=$r['id'];$o[]=$d;}}return $o;};
  $mine=function(array $d)use($uid){return in_array($uid,array_map('strval',(array)($d['staffIds']??(isset($d['staffId'])?[$d['staffId']]:[]))),true);};
  $ap=[];$cn=[];$se=[];$qt=[];
  foreach($rows('ae_appointments') as $d)if($mine($d)){$ap[$d['id']]=1;if(!empty($d['quoteId']))$qt[(string)$d['quoteId']]=1;}
  foreach($rows('ae_consultations') as $d)if($mine($d))$cn[$d['id']]=1;
  foreach($rows('ae_sessions') as $d)if($mine($d)){$se[$d['id']]=1;if(!empty($d['quoteId']))$qt[(string)$d['quoteId']]=1;}
  foreach($rows('ae_quotations') as $d)if(isset($cn[(string)($d['conId']??'')]))$qt[$d['id']]=1;
  return['uid'=>$uid,'ap'=>$ap,'cn'=>$cn,'se'=>$se,'qt'=>$qt];}
function docSees(array $s,string $c,array $d):bool{
  $id=(string)($d['id']??'');
  if($c==='ae_appointments')return true; /* all appointments: a doctor may consult on another doctor's appointment; the app lists only their own */
  if($c==='ae_consultations')return isset($s['cn'][$id]);
  if($c==='ae_sessions')return isset($s['se'][$id])||isset($s['qt'][(string)($d['quoteId']??'')]);
  if($c==='ae_quotations')return isset($s['qt'][$id]);
  if($c==='ae_consents'||$c==='ae_line_events')return isset($s['qt'][(string)($d['quoteId']??'')])||($c==='ae_line_events'&&isset($s['cn'][(string)($d['conId']??'')]));
  return true;}
function expVisible(array $u,array $d):bool{if(admin($u))return true;if(!empty($d['adminOnly']))return false;if(manager($u))return true;$n=['spa'=>'Spa','aes'=>'Aesthetics','pha'=>'Pharmacy'][roleDept($u)]??'';return $n!==''&&($d['dept']??'')===$n;}
/* Cancellation is atomic, with a snapshot check against concurrent payments/stock use. */
if($action==='cancel_voucher'){
 if($method!=='POST')respond(405,['error'=>'Method not allowed.']);
 $actor=me($pdo);if(!branchEditors($actor))respond(403,['error'=>'Only Admin or Branch Admin can cancel vouchers.']);
 $voucherCols=['spa_invoices','spa_receipts','ph_receipts','ph_moves','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','dept_usage','spa_memberships','spa_redemptions','ph_supplier_payments','spa_mships','exp_expenses','exp_vendor_payments','ae_appointments','emi_settlements'];
 $c=(string)($in['collection']??'');$id=(string)($in['id']??'');$reason=trim((string)($in['reason']??''));
 if(!in_array($c,$voucherCols,true)||$id===''||$reason===''||strlen($reason)>1200)respond(400,['error'=>'Choose a voucher and enter a cancellation reason.']);
 $snapshot=$in['snapshot']??[];$all=[];
 $pdo->beginTransaction();
 try{
  branchWriteLock($pdo,branchCurrent($pdo,$actor));
  foreach(array_merge($voucherCols,['ph_items','dept_openings']) as $col){
   $loose=$col==='emi_settlements'&&!isset($snapshot[$col]); /* pages opened before EMI existed send no settlements */
   if(!$loose&&(!isset($snapshot[$col])||!is_array($snapshot[$col])))throw new RuntimeException('Refresh the page before cancelling.');
   $q=$pdo->prepare('SELECT id,data FROM docs WHERE collection=? ORDER BY id FOR UPDATE');$q->execute([$col]);$actual=[];$visible=[];
   foreach($q as $row){$d=json_decode($row['data'],true)?:[];if(!branchVisible($pdo,$actor,$col,$d))continue;$d=branchProject($col,$d,branchCurrent($pdo,$actor));unset($d['id']);$actual[$row['id']]=$d;if(!in_array($col,['exp_expenses','exp_vendor_payments'],true)||expVisible($actor,$d))$visible[$row['id']]=$d;}
   $expected=[];foreach(($loose?[]:$snapshot[$col]) as $d){$key=(string)($d['id']??'');unset($d['id']);$expected[$key]=$d;}
   if(!$loose&&$visible!=$expected)throw new RuntimeException('Transactions changed. Refresh the page and try cancelling again.');
   $all[$col]=$actual;
  }
  $doc=$all[$c][$id]??null;if(!$doc||!empty($doc['cancelled']))throw new RuntimeException('Voucher was already cancelled or is unavailable.');
  if(in_array($c,['exp_expenses','exp_vendor_payments'],true)&&!expVisible($actor,$doc))throw new RuntimeException('Voucher is not available to your account.');
  $active=static function(string $col)use(&$all):array{return array_filter($all[$col]??[],static fn($r)=>empty($r['cancelled']));};
  if($c==='spa_receipts')foreach($active('emi_settlements') as $r)if(in_array($id,(array)($r['receiptIds']??[]),true))throw new RuntimeException('The lender has settled this EMI payment in '.($r['no']??'a settlement').'. Cancel that settlement first.');
  if($c==='exp_expenses'&&!empty($doc['emiSettleId'])&&isset($active('emi_settlements')[$doc['emiSettleId']]))throw new RuntimeException('This finance cost belongs to an EMI settlement. Cancel the settlement instead.');
  if($c==='spa_invoices'&&((!empty($doc['memSaleId'])&&isset($active('spa_memberships')[$doc['memSaleId']]))||(!empty($doc['clubSaleId'])&&isset($active('spa_mships')[$doc['clubSaleId']]))))throw new RuntimeException('Cancel the linked package or membership first.');
  if($c==='spa_memberships')foreach($active('spa_redemptions') as $r)if(($r['memId']??'')===$id)throw new RuntimeException('Cancel package redemptions first.');
  if($c==='spa_mships')foreach($active('spa_invoices') as $r)foreach(($r['items']??[]) as $it)if(($it['clubId']??'')===$id)throw new RuntimeException('Cancel invoices using this membership first.');
  if($c==='spa_redemptions'&&!empty($doc['invoiceId'])&&isset($active('spa_invoices')[$doc['invoiceId']]))throw new RuntimeException('Cancel the linked tax invoice first.');
  if(in_array($c,['ae_consultations','ae_sessions'],true))foreach($active('ae_invoices') as $r)foreach(($r['lines']??[]) as $l)if(($l['src']??'')===($c==='ae_consultations'?'con':'ses')&&($l['srcId']??'')===$id)throw new RuntimeException('Cancel the linked invoice first.');
  $refs=['ae_appointments'=>['apptId'],'ae_consultations'=>['conId'],'ae_quotations'=>['quoteId'],'ae_sessions'=>['sesId'],'ae_consents'=>['consentId'],'spa_redemptions'=>['redId','redemptionId']];
  /* a bill holding nothing but this appointment is cancelled with it; its payment stays as the client's advance */
  $ownBill='';if($c==='ae_appointments')foreach($active('ae_invoices') as $key=>$r)if(!empty($r['lines'])&&!array_filter($r['lines'],static fn($l)=>($l['apptId']??'')!==$id)){$ownBill=(string)$key;break;}
  foreach(($refs[$c]??[]) as $ref)foreach($voucherCols as $col)foreach($active($col) as $key=>$r){if(($col===$c&&(string)$key===$id)||($col==='ae_invoices'&&(string)$key===$ownBill))continue;$linked=($r[$ref]??'')===$id;foreach(array_merge($r['items']??[],$r['lines']??[]) as $it)$linked=$linked||($it[$ref]??'')===$id;if($linked)throw new RuntimeException('Cancel linked voucher '.($r['no']??$key).' first.');}
  if($c==='ae_consents')foreach($active('ae_sessions') as $r)if(($r['quoteId']??'')===($doc['quoteId']??'')&&($r['quoteLineId']??'')===($doc['quoteLineId']??''))throw new RuntimeException('Cancel related sessions first.');
  if($c==='ph_moves'&&($doc['type']??'')==='Transfer Out'&&($doc['status']??'')==='Accepted')throw new RuntimeException(($doc['toBranchName']??'The other branch').' has received this transfer as '.($doc['receivedNo']??'an entry').'. Cancel that entry there first.');
  if($c==='ph_moves'){
   if(($doc['type']??'')==='Sale')foreach($active('ph_moves') as $r)if(($r['type']??'')==='Return'&&($r['saleId']??'')===$id)throw new RuntimeException('Cancel linked sales returns first.');
   $stock=static function(?string $exclude)use(&$all,$active):array{
    $b=['ph'=>[],'spa'=>[],'aes'=>[]];$add=static function(string $d,string $it,float $q)use(&$b):void{$b[$d][$it]=($b[$d][$it]??0)+$q;};
    foreach(($all['ph_items']??[]) as $it=>$r)$add('ph',(string)$it,(float)($r['openingQty']??0));
    foreach(($all['dept_openings']??[]) as $r)if(in_array(($r['dept']??''),['spa','aes'],true))$add($r['dept'],(string)($r['itemId']??''),(float)($r['qty']??0));
    foreach($active('ph_moves') as $key=>$r){if((string)$key===$exclude)continue;$type=$r['type']??'';foreach(($r['lines']??[]) as $l){$it=(string)($l['itemId']??'');$qty=(float)($l['qty']??0);$add('ph',$it,in_array($type,['Purchase','Return','Transfer In'],true)?$qty:-$qty);$dept=['Spa Issue'=>'spa','Aesthetics Issue'=>'aes'][$type]??'';if($dept!=='')$add($dept,$it,$qty*max(1,round((float)($all['ph_items'][$it]['secQty']??1))));}}
    foreach($active('dept_usage') as $r)if(in_array(($r['dept']??''),['spa','aes'],true))foreach(($r['lines']??[]) as $l)$add($r['dept'],(string)($l['itemId']??''),-(float)($l['qty']??0));
    foreach(['ae_sessions','ae_consultations'] as $col)foreach($active($col) as $r)foreach(($r['consumables']??[]) as $l)$add('aes',(string)($l['itemId']??''),-(float)($l['qty']??0));
    foreach(['spa_invoices','spa_redemptions'] as $col)foreach($active($col) as $r)foreach(($r['items']??[]) as $it)foreach(($it['consumables']??[]) as $l)$add('spa',(string)($l['itemId']??''),-(float)($l['qty']??0));
    return $b;
   };
   $before=$stock(null);$after=$stock($id);foreach($after as $dept=>$items)foreach($items as $it=>$qty)if($qty<min(0,$before[$dept][$it]??0)-0.00001)throw new RuntimeException('Stock from this voucher has been used. Cancel related issues or consumption first.');
  }

  $targets=[[$c,$id]];if($ownBill!=='')$targets[]=['ae_invoices',$ownBill];
  if($c==='emi_settlements'&&!empty($doc['costExpenseId'])){$eid=(string)$doc['costExpenseId'];if(isset($all['exp_expenses'][$eid])&&empty($all['exp_expenses'][$eid]['cancelled']))$targets[]=['exp_expenses',$eid];}
  if(in_array($c,['spa_memberships','spa_mships'],true)&&!empty($doc['invoiceId'])){$iid=(string)$doc['invoiceId'];if(isset($all['spa_invoices'][$iid])&&empty($all['spa_invoices'][$iid]['cancelled']))$targets[]=['spa_invoices',$iid];}
  $stamp=gmdate('Y-m-d\TH:i:s.000\Z');$records=[];
  if($c==='ph_moves'&&!empty($doc['transferId'])){require_once __DIR__.'/transfers.php';trReopen($pdo,$doc,$stamp);}
  foreach($targets as [$col,$key]){$d=$all[$col][$key];$d['cancelled']=true;$d['cancelReason']=$reason;$d['cancelledAt']=$stamp;$d['cancelledBy']=$actor['name']??'';$d['updatedAt']=$stamp;save($pdo,$col,$key,$d,true);$d['id']=$key;$records[]=['collection'=>$col,'record'=>$d];}
  $pdo->commit();respond(200,['ok'=>true,'records'=>$records]);
 }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();respond(409,['error'=>$e->getMessage()]);}
}

/* ---- restore a cancelled voucher (Admin). Cancelling only marks the record, so restoring clears the mark after safety checks. ---- */
if($action==='restore_voucher'){
 if($method!=='POST')respond(405,['error'=>'Method not allowed.']);
 $actor=me($pdo);if(!branchEditors($actor))respond(403,['error'=>'Only Admin or Branch Admin can restore vouchers.']);
 $voucherCols=['spa_invoices','spa_receipts','ph_receipts','ph_moves','ae_consultations','ae_quotations','ae_sessions','ae_invoices','ae_consents','dept_usage','spa_memberships','spa_redemptions','ph_supplier_payments','spa_mships','exp_expenses','exp_vendor_payments','ae_appointments','emi_settlements'];
 $c=(string)($in['collection']??'');$id=(string)($in['id']??'');$reason=trim((string)($in['reason']??''));
 if(!in_array($c,$voucherCols,true)||$id===''||$reason===''||strlen($reason)>300)respond(400,['error'=>'Choose a voucher and enter a reason.']);
 $pdo->beginTransaction();
 try{
  branchWriteLock($pdo,branchCurrent($pdo,$actor));
  $load=static function(string $col)use($pdo,$actor):array{$q=$pdo->prepare('SELECT id,data FROM docs WHERE collection=? ORDER BY id FOR UPDATE');$q->execute([$col]);$o=[];foreach($q as $r){$d=json_decode($r['data'],true)?:[];if(branchVisible($pdo,$actor,$col,$d))$o[$r['id']]=branchProject($col,$d,branchCurrent($pdo,$actor));}return $o;};
  $all=[];foreach($voucherCols as $col)$all[$col]=$load($col);
  $active=static function(string $col)use(&$all):array{return array_filter($all[$col]??[],static fn($r)=>empty($r['cancelled']));};
  $doc=$all[$c][$id]??null;if(!$doc||empty($doc['cancelled']))throw new RuntimeException('This voucher is not cancelled.');
  if($c==='emi_settlements'||($c==='exp_expenses'&&!empty($doc['emiSettleId'])))throw new RuntimeException('An EMI settlement can’t be restored. Record the settlement again in EMI / Finance.');
  if($c==='ph_moves'&&(($doc['type']??'')==='Transfer Out'||!empty($doc['transferId'])))throw new RuntimeException('A stock transfer can’t be restored. Send the stock again from Stock Transfers.');
  if(in_array($c,['exp_expenses','exp_vendor_payments'],true)&&!expVisible($actor,$doc))throw new RuntimeException('Voucher is not available to your account.');
  $no=(string)($doc['no']??'');
  if($no!=='')foreach($active($c) as $k=>$r)if((string)$k!==$id&&(string)($r['no']??'')===$no)throw new RuntimeException($no.' is now used by another entry. Enter it again as a new entry instead.');
  /* things it points to must still be active */
  $parents=['quoteId'=>'ae_quotations','conId'=>'ae_consultations','sesId'=>'ae_sessions','apptId'=>'ae_appointments','memId'=>'spa_memberships','invoiceId'=>'spa_invoices','saleId'=>'ph_moves'];
  foreach($parents as $f=>$pc){$v=(string)($doc[$f]??'');if($v===''||$pc===$c)continue;if($c==='spa_memberships'&&$f==='invoiceId')continue;if($c==='spa_mships'&&$f==='invoiceId')continue;
   if(isset($all[$pc][$v])&&!empty($all[$pc][$v]['cancelled']))throw new RuntimeException('It belongs to '.($all[$pc][$v]['no']??'a record').', which is cancelled. Restore that first.');}
  foreach(array_merge($doc['lines']??[],$doc['items']??[]) as $l){
   $src=(string)($l['src']??'');$sid=(string)($l['srcId']??'');
   if($c==='ae_invoices'&&!empty($l['apptId'])&&(!empty($all['ae_appointments'][$l['apptId']]['cancelled'])||($all['ae_appointments'][$l['apptId']]['status']??'')==='Cancelled'))throw new RuntimeException('Its appointment '.($all['ae_appointments'][$l['apptId']]['no']??'').' is cancelled. Restore that first.');
   if($c==='ae_invoices'&&in_array($src,['ses','con'],true)&&$sid!==''){$pc=$src==='ses'?'ae_sessions':'ae_consultations';
     if(isset($all[$pc][$sid])&&!empty($all[$pc][$sid]['cancelled']))throw new RuntimeException('A '.($src==='ses'?'session':'consultation').' on this bill ('.($all[$pc][$sid]['no']??'').') is cancelled. Restore it first.');
     foreach($active('ae_invoices') as $k=>$r)foreach(($r['lines']??[]) as $x)if(($x['src']??'')===$src&&(string)($x['srcId']??'')===$sid)throw new RuntimeException(($all[$pc][$sid]['no']??'An item on this bill').' is already billed on '.($r['no']??$k).'. Restoring would bill it twice.');}
   if($c==='ae_invoices'&&$src==='qt'&&!empty($l['quoteId'])&&isset($all['ae_quotations'][$l['quoteId']])&&!empty($all['ae_quotations'][$l['quoteId']]['cancelled']))throw new RuntimeException('Its quotation is cancelled. Restore that first.');}
  if($c==='ae_invoices')apptBillCheck($pdo,$id,$doc);
  /* the same visit or appointment must not be in use by another active entry */
  if(in_array($c,['ae_sessions','ae_consultations'],true)&&!empty($doc['apptId']))foreach($active($c) as $k=>$r)if((string)$k!==$id&&(string)($r['apptId']??'')===(string)$doc['apptId'])throw new RuntimeException('Its appointment is already used by '.($r['no']??$k).'. Restoring would count the visit twice.');
  if($c==='spa_invoices'&&((!empty($doc['memSaleId'])&&!empty($all['spa_memberships'][$doc['memSaleId']]['cancelled']))||(!empty($doc['clubSaleId'])&&!empty($all['spa_mships'][$doc['clubSaleId']]['cancelled']))))throw new RuntimeException('Restore the package or membership instead; its invoice comes back with it.');
  $targets=[[$c,$id]];
  if(in_array($c,['spa_memberships','spa_mships'],true)&&!empty($doc['invoiceId'])){$iid=(string)$doc['invoiceId'];if(!empty($all['spa_invoices'][$iid]['cancelled'])&&($all['spa_invoices'][$iid]['cancelledAt']??'')===($doc['cancelledAt']??''))$targets[]=['spa_invoices',$iid];}
  $stamp=gmdate('Y-m-d\TH:i:s.000\Z');$records=[];
  foreach($targets as [$col,$key]){$d=$all[$col][$key];
   $h=is_array($d['cancelHistory']??null)?$d['cancelHistory']:[];$h[]=['cancelledAt'=>$d['cancelledAt']??'','cancelledBy'=>$d['cancelledBy']??'','cancelReason'=>$d['cancelReason']??'','restoredAt'=>$stamp,'restoredBy'=>$actor['name']??'','restoreReason'=>$reason];
   unset($d['cancelled'],$d['cancelReason'],$d['cancelledAt'],$d['cancelledBy']);$d['cancelHistory']=$h;$d['restoredAt']=$stamp;$d['restoredBy']=$actor['name']??'';$d['restoreReason']=$reason;$d['updatedAt']=$stamp;
   save($pdo,$col,$key,$d,true);$d['id']=$key;$records[]=['collection'=>$col,'record'=>$d];}
  $pdo->commit();respond(200,['ok'=>true,'records'=>$records]);
 }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();respond(409,['error'=>$e->getMessage()]);}
}

/* ---- bulk save (imports): up to 1000 records of one collection in one transaction ---- */
if($action==='bulk'){if($method!=='POST')respond(405,['error'=>'Method not allowed.']);$u=me($pdo);$c=(string)($in['collection']??'');if(!in_array($c,$cols,true))respond(400,['error'=>'Unknown collection.']);if(in_array($c,['branches','spa_users','spa_business'],true))respond(400,['error'=>'This list can’t be bulk saved.']);if(!allowed($u,$c,'POST'))respond(403,['error'=>'Not permitted for your role.']);$recs=$in['records']??null;if(!is_array($recs)||count($recs)>1000)respond(400,['error'=>'Invalid records.']);$pdo->beginTransaction();try{foreach($recs as $r){$id=(string)($r['id']??'');$d=$r['data']??null;if($id===''||strlen($id)>100||!is_array($d))throw new Exception('bad record');save($pdo,$c,$id,$d,false,$u);}$pdo->commit();}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();error_log($e->getMessage());respond($e instanceof DomainException?403:400,['error'=>$e instanceof DomainException?$e->getMessage():'Import failed: a record was invalid.']);}$saved=[];foreach($recs as $r){$v=branchProject($c,branchRaw($pdo,$c,(string)$r['id']),branchCurrent($pdo,$u));$v['id']=$r['id'];$saved[]=$v;}respond(200,['ok'=>true,'count'=>count($recs),'records'=>$saved]);}
$user=me($pdo);$c=$method==='GET'?($_GET['collection']??''):($in['collection']??'');if(!is_string($c)||!in_array($c,$cols,true))respond(400,['error'=>'Unknown collection.']);if(!allowed($user,$c,$method))respond(403,['error'=>'Not permitted for your role.']);
if($method==='GET'){
 $bid=branchCurrent($pdo,$user);$scope=isDoc($user)&&in_array($c,['ae_appointments','ae_consultations','ae_quotations','ae_sessions','ae_consents','ae_line_events'],true)?docScope($pdo,(string)$user['id']):null;
 session_write_close();$q=$pdo->prepare('SELECT id,data FROM docs WHERE collection=? ORDER BY updated_at ASC');$q->execute([$c]);$out=[];$mx=0;
 foreach($q as $r){$d=json_decode($r['data'],true);if(!is_array($d))continue;$d['id']=$r['id'];if(branchVisible($pdo,$user,$c,$d,$bid))$mx=max($mx,(int)($d['seq']??0));$record=branchReadRecord($pdo,$user,$c,$r['id'],$d,$bid,$scope);if($record!==null)$out[]=$record;}
 respond(200,['records'=>$out,'maxSeq'=>$mx]);
}
if($method==='POST'){$id=(string)($in['id']??'');$d=$in['data']??null;if($id===''||!is_array($d))respond(400,['error'=>'Invalid record.']);if(($c==='exp_expenses'||$c==='exp_vendor_payments')&&!expVisible($user,$d))respond(403,['error'=>'You can only record expenses for your own department.']);if($c==='exp_categories'&&!empty($d['adminOnly'])&&!admin($user))respond(403,['error'=>'Only Admin can manage Admin-only categories.']);if($c==='spa_business'&&!admin($user))respond(403,['error'=>'Only Admin can change Business Details.']);if($c==='spa_users'){if(!manager($user))respond(403,['error'=>'Not permitted.']);unset($d['defaultBranchId']);$old=findUser($pdo,$id);$role=(string)($d['role']??($old['role']??''));if(!in_array($role,['Admin','Branch Admin','Manager','HR','Aesthetics','Therapist','Front Desk','Housekeeping','Consultant/Doctor','Spa','Pharmacy','Accountant'],true))respond(400,['error'=>'Choose a valid role.']);if(!admin($user)&&(($old['role']??'')==='Admin'||$role==='Admin'))respond(403,['error'=>'Managers cannot modify Admin accounts.']);$pass=(string)($d['password']??'');unset($d['password']);if($pass!==''){if(strlen($pass)<8)respond(400,['error'=>'Password must be at least 8 characters.']);$d['passwordHash']=password_hash($pass,PASSWORD_DEFAULT);$d['mustChangePassword']=$old?true:!empty($d['mustChangePassword']);}elseif($old&&isset($old['passwordHash']))$d['passwordHash']=$old['passwordHash'];else respond(400,['error'=>'Password is required for a new user.']);if(!isset($d['mustChangePassword']))$d['mustChangePassword']=$old['mustChangePassword']??false;}try{$related=save($pdo,$c,$id,$d,false,$user);}catch(DomainException $e){respond(403,['error'=>$e->getMessage()]);}catch(RuntimeException $e){respond(409,['error'=>$e->getMessage()]);}$res=branchProject($c,branchRaw($pdo,$c,$id),branchCurrent($pdo,$user));unset($res['passwordHash'],$res['mustChangePassword']);$res['id']=$id;respond(200,['ok'=>true,'record'=>$res,'related'=>$related]);}
if($method==='DELETE'){$cashDel=$c==='cash_entries'&&accountant($user);if(!$cashDel&&!branchCanEdit($user,$c))respond(403,['error'=>'Only Admin can delete records.']);$id=(string)($in['id']??'');try{if(!$cashDel)branchDeletionGuard($pdo,$user,$c,$id);}catch(DomainException $e){respond(403,['error'=>$e->getMessage()]);}$target=$c==='spa_users'?findUser($pdo,$id):null;if($target&&!admin($user)&&($target['role']??'')==='Admin')respond(403,['error'=>'Managers cannot modify Admin accounts.']);$pdo->beginTransaction();branchWriteLock($pdo,branchScoped($c)?branchCurrent($pdo,$user):'shared:'.$c);$check=$pdo->prepare('SELECT data FROM docs WHERE collection=? AND id=? FOR UPDATE');$check->execute([$c,$id]);$existing=json_decode((string)($check->fetchColumn()?:'{}'),true)?:[];$existing['id']=$id;if($c==='branches'||!branchVisible($pdo,$user,$c,$existing)||($c==='spa_users'&&!admin($user)&&(in_array($existing['role']??'',BRANCH_TOP_ROLES,true)||array_diff(branchUserIds($existing),branchUserIds($user))))){$pdo->rollBack();respond(403,['error'=>'This record cannot be deleted from this branch.']);}if(!empty($existing['cancelled'])){$pdo->rollBack();respond(409,['error'=>'Cancelled vouchers must be retained.']);}$q=$pdo->prepare('DELETE FROM docs WHERE collection=? AND id=?');$q->execute([$c,$id]);$pdo->commit();respond(200,['ok'=>true]);}respond(405,['error'=>'Method not allowed.']);


