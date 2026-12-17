<?php
declare(strict_types=1);
// Loaded exclusively by the attendance-specific dispatcher in index.php.
if (!defined('CLINIC_ATTENDANCE_ONLY')) { http_response_code(404); exit; }
const ATTENDANCE_REDIRECT = 'https://system.theillumisclinic.com/api/index.php?attendance=1&action=google_callback';
const ATTENDANCE_HOME = '/attendance/';
function attendanceOAuthConfig(array $cfg): array {
    return [
        'id'=>(string)(getenv('ATTENDANCE_GOOGLE_CLIENT_ID') ?: ($cfg['attendance_google_client_id'] ?? '')),
        'secret'=>(string)(getenv('ATTENDANCE_GOOGLE_CLIENT_SECRET') ?: ($cfg['attendance_google_client_secret'] ?? ''))
    ];
}
function attendanceRedirect(string $error=''): void {
    if ($error!=='') $_SESSION['attendance_error']=$error;
    header('Location: '.ATTENDANCE_HOME, true, 303); exit;
}
function attendanceGoogleRequest(string $url, array $headers=[], ?array $post=null): array {
    $ch=curl_init($url);
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>8,CURLOPT_TIMEOUT=>20,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_HTTPHEADER=>$headers,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2]);
    if($post!==null){curl_setopt($ch,CURLOPT_POST,true);curl_setopt($ch,CURLOPT_POSTFIELDS,http_build_query($post,'','&',PHP_QUERY_RFC3986));}
    $body=curl_exec($ch);$code=curl_getinfo($ch,CURLINFO_HTTP_CODE);curl_close($ch);
    $result=is_string($body)?json_decode($body,true):null;
    if($code!==200||!is_array($result))throw new RuntimeException('Google sign-in could not be verified. Please try again.');
    return $result;
}
function attendanceBranches(PDO $p,array $u): array {
    $rows=array_values(array_filter(branchSortByClients($p,branchRows($p)),fn($b)=>in_array($b['id'],branchUserIds($u),true)&&branchAllowed($p,$u,$b['id'])&&($b['status']??'Active')==='Active'));
    $branches=array_map(fn($b)=>['id'=>$b['id'],'name'=>$b['name']??$b['id']],$rows);
    $ids=array_column($branches,'id');$default='';
    foreach(branchUserIds($u) as $id)if(in_array($id,$ids,true)){$default=$id;break;}
    return ['branches'=>$branches,'defaultBranchId'=>$default];
}
function attendanceUser(PDO $p): array {
    $u=me($p);
    $link=branchRaw($p,'hr_google_identity',(string)$u['id']);
    if(empty($_SESSION['google_sub'])||!hash_equals((string)($link['sub']??''),(string)$_SESSION['google_sub'])||
       strcasecmp(trim((string)($u['email']??'')),(string)($link['email']??''))!==0){
        session_unset();session_destroy();respond(401,['error'=>'Sign in with your registered Google account.']);
    }
    return $u;
}
function attendanceGoogleLink(PDO $p,array $info): array {
    $email=strtolower(trim((string)($info['email']??'')));$sub=(string)($info['sub']??'');
    if(($info['email_verified']??false)!==true||!filter_var($email,FILTER_VALIDATE_EMAIL)||$sub===''||strlen($sub)>255)
        throw new DomainException('Google could not verify your email address.');
    // Initial linking requires a Google-authoritative address, not a third-party mailbox.
    if(!str_ends_with($email,'@gmail.com')&&empty($info['hd']))
        throw new DomainException('Use a registered Gmail or Google Workspace account.');
    $p->beginTransaction();
    try{
        branchWriteLock($p,'hr:google-identity');
        $matches=[];$q=$p->query("SELECT id,data FROM docs WHERE collection='spa_users'");
        foreach($q as $r){$u=json_decode($r['data'],true)?:[];if(strcasecmp(trim((string)($u['email']??'')),$email)===0){$u['id']=$r['id'];$matches[]=$u;}}
        if(count($matches)!==1||($matches[0]['status']??'Active')!=='Active')throw new DomainException('This Google email is not uniquely registered to an active employee. Contact your administrator.');
        $u=$matches[0];$id=(string)$u['id'];$old=branchRaw($p,'hr_google_identity',$id);
        if($old&&!hash_equals((string)($old['sub']??''),$sub))throw new DomainException('A different Google account is already linked. Contact your administrator.');
        $q=$p->query("SELECT id,data FROM docs WHERE collection='hr_google_identity'");
        foreach($q as $r){$link=json_decode($r['data'],true)?:[];if($r['id']!==$id&&hash_equals((string)($link['sub']??''),$sub))throw new DomainException('This Google account is already linked to another employee.');}
        if(!attendanceBranches($p,$u)['branches'])throw new DomainException('No active branch is assigned. Contact your administrator.');
        $q=$p->prepare('INSERT INTO docs(collection,id,data,updated_at) VALUES(?,?,?,NOW(3)) ON DUPLICATE KEY UPDATE data=VALUES(data),updated_at=NOW(3)');
        $q->execute(['hr_google_identity',$id,json_encode(['sub'=>$sub,'email'=>$email],JSON_THROW_ON_ERROR)]);
        $p->commit();return $u;
    }catch(Throwable $e){if($p->inTransaction())$p->rollBack();throw $e;}
}
function attendanceDispatch(PDO $p,array $cfg,string $action,array $in,string $method): void {
    $config=attendanceOAuthConfig($cfg);
    if($action==='google_start'){
        if($method!=='GET')respond(405,['error'=>'Method not allowed.']);
        if(!$config['id']||!$config['secret'])attendanceRedirect('Google Sign-In is not configured yet. Contact your administrator.');
        $state=bin2hex(random_bytes(32));$verifier=bin2hex(random_bytes(32));
        $_SESSION['google_oauth']=['state'=>$state,'verifier'=>$verifier,'created'=>time()];
        $challenge=rtrim(strtr(base64_encode(hash('sha256',$verifier,true)),'+/','-_'),'=');
        $query=http_build_query(['client_id'=>$config['id'],'redirect_uri'=>ATTENDANCE_REDIRECT,'response_type'=>'code','scope'=>'openid email','state'=>$state,'code_challenge'=>$challenge,'code_challenge_method'=>'S256','prompt'=>'select_account'],'','&',PHP_QUERY_RFC3986);
        header('Location: https://accounts.google.com/o/oauth2/v2/auth?'.$query,true,303);exit;
    }
    if($action==='google_callback'){
        if($method!=='GET')respond(405,['error'=>'Method not allowed.']);
        $pending=$_SESSION['google_oauth']??[];unset($_SESSION['google_oauth']);
        $received=$_GET['state']??'';
        if(!is_string($received)||empty($pending['state'])||!hash_equals($pending['state'],$received)||time()-(int)($pending['created']??0)>600)attendanceRedirect('Google sign-in expired. Please try again.');
        if(isset($_GET['error'])||!is_string($_GET['code']??null)||!$config['id']||!$config['secret'])attendanceRedirect('Google sign-in was not completed.');
        try{
            $token=attendanceGoogleRequest('https://oauth2.googleapis.com/token',['Content-Type: application/x-www-form-urlencoded'],['code'=>$_GET['code'],'client_id'=>$config['id'],'client_secret'=>$config['secret'],'redirect_uri'=>ATTENDANCE_REDIRECT,'grant_type'=>'authorization_code','code_verifier'=>$pending['verifier']]);
            $access=(string)($token['access_token']??'');
            if($access===''||preg_match('/[\r\n]/',$access))throw new RuntimeException('Google sign-in could not be verified.');
            $info=attendanceGoogleRequest('https://openidconnect.googleapis.com/v1/userinfo',['Authorization: Bearer '.$access]);
            $u=attendanceGoogleLink($p,$info);
            session_regenerate_id(true);$_SESSION=['user_id'=>$u['id'],'last_seen'=>time(),'google_sub'=>(string)$info['sub']];
            attendanceRedirect();
        }catch(DomainException $e){attendanceRedirect($e->getMessage());}
        catch(Throwable $e){error_log('Attendance Google authentication failed: '.get_class($e));attendanceRedirect('Google sign-in could not be verified. Please try again.');}
    }
    if($method!=='POST')respond(405,['error'=>'Use POST.']);
    if($action==='google_status'){
        $error=(string)($_SESSION['attendance_error']??'');unset($_SESSION['attendance_error']);
        respond(200,['configured'=>$config['id']!==''&&$config['secret']!=='','error'=>$error]);
    }
    if($action==='logout'){session_unset();session_destroy();respond(200,['ok'=>true]);}
    if(!in_array($action,['me','branch_context','hr'],true))respond(403,['error'=>'Attendance access only.']);
    $u=attendanceUser($p);
    if($action==='me')respond(200,['user'=>['id'=>$u['id'],'name'=>$u['name']??$u['userId']??'Employee']]);
    $branches=attendanceBranches($p,$u);
    if($action==='branch_context')respond(200,$branches);
    if(!in_array($in['op']??'',['personalAttendance','punch'],true))respond(403,['error'=>'Personal attendance access only.']);
    $branch=(string)($_SERVER['HTTP_X_CLINIC_BRANCH']??'');
    if(!in_array($branch,array_column($branches['branches'],'id'),true))respond(403,['error'=>'Select an assigned active branch.']);
    require_once __DIR__.'/hr.php';hrHandle($p,$u,$in,$method);
}
