<?php
declare(strict_types=1);

// Legacy records belong to main without rewriting medical or financial history.
const DEFAULT_BRANCH = 'main';
function branchScoped(string $c): bool {
    return in_array($c, ['spa_invoices','spa_receipts','ph_moves','ph_receipts',
        'ae_appointments','ae_consultations','ae_quotations','ae_sessions','ae_invoices',
        'ae_consents','ae_line_events','dept_openings','dept_usage','spa_memberships',
        'spa_redemptions','ph_supplier_payments','spa_mships','exp_expenses',
        'exp_vendor_payments','spa_refunds','wa_log','wa_inbox','emi_settlements'], true);
}
function branchOf(array $d): string { return (string)($d['branchId'] ?? DEFAULT_BRANCH); }
function branchAdmin(array $u): bool { return ($u['role'] ?? '') === 'Branch Admin'; }
/* Accounts > Reports (PKJ, 24 Dec 2026): Super Admin and Accountant see every branch, Branch Admin only the assigned one. */
function accountant(array $u): bool { return ($u['role'] ?? '') === 'Accountant'; }
function reportsUser(array $u): bool { return admin($u) || accountant($u) || branchAdmin($u); }
/* Roles only the Super Admin gives, changes or removes: they reach beyond one branch's department staff. */
const BRANCH_TOP_ROLES = ['Admin','Manager','Branch Admin','Accountant'];
function branchEditors(array $u): bool { return admin($u) || branchAdmin($u); }
function branchUserIds(array $u): array {
    // Only absent assignments use the legacy branch. An explicit empty list grants nothing.
    return array_values(array_unique(array_filter(array_map('strval',
        array_key_exists('branchIds', $u) && is_array($u['branchIds']) ? $u['branchIds'] : [DEFAULT_BRANCH]))));
}
function branchRaw(PDO $p, string $c, string $id): array {
    $q=$p->prepare('SELECT data FROM docs WHERE collection=? AND id=?'); $q->execute([$c,$id]);
    return json_decode((string)($q->fetchColumn() ?: '{}'), true) ?: [];
}
function branchRows(PDO $p): array {
    $q=$p->query("SELECT id,data FROM docs WHERE collection='branches' ORDER BY id"); $out=[];
    foreach ($q as $r) { $d=json_decode($r['data'],true) ?: []; $d['id']=$r['id']; $out[]=$d; }
    return $out;
}
function branchBootstrap(PDO $p): void {
    // INSERT IGNORE is atomic and does not overwrite an existing branch.
    $b=['name'=>'Main Branch','code'=>'MAIN','status'=>'Active','address'=>'','phone'=>'',
        'prefixes'=>[],'createdAt'=>gmdate('c')];
    $q=$p->prepare('INSERT IGNORE INTO docs(collection,id,data,updated_at) VALUES(?,?,?,NOW(3))');
    $q->execute(['branches',DEFAULT_BRANCH,json_encode($b)]);
}
function branchAllowed(PDO $p, array $u, string $id): bool {
    if (!admin($u) && !in_array($id,branchUserIds($u),true)) return false;
    $b=branchRaw($p,'branches',$id);
    return $b && (($b['status'] ?? 'Active') === 'Active' || admin($u));
}
function branchCurrent(PDO $p, array $u): string {
    static $resolved=[];
    $cacheKey=json_encode([$u['id']??'',$u['role']??'',branchUserIds($u),$_SERVER['HTTP_X_CLINIC_BRANCH']??'',$_GET['branchId']??'']);
    if(isset($resolved[$cacheKey]))return $resolved[$cacheKey];
    $id=(string)($_SERVER['HTTP_X_CLINIC_BRANCH'] ?? $_GET['branchId'] ?? '');
    if ($id==='') { $assigned=branchUserIds($u);$id=admin($u)?DEFAULT_BRANCH:($assigned[0]??DEFAULT_BRANCH); }
    if (!branchAllowed($p,$u,$id)) throw new DomainException('You do not have access to this branch.');
    return $resolved[$cacheKey]=$id;
}
function branchCanEdit(array $u, string $c): bool {
    return admin($u) || (branchAdmin($u) && !in_array($c,['spa_business','branches'],true));
}
function branchUserVisible(array $actor, array $target, string $bid): bool {
    if (($actor['id'] ?? '') === ($target['id'] ?? '')) return true;
    if (admin($actor)) return true;
    if (admin($target)) return true;
    /* Doctors and therapists of every branch can be booked in appointments. */
    if (branchDoctor($target)) return true;
    $ids=branchUserIds($target);
    return in_array($bid,$ids,true);
}
/* A doctor or therapist, or another role with "Also a doctor" ticked. */
function branchDoctor(array $u): bool { return in_array($u['role'] ?? '',['Consultant/Doctor','Therapist'],true) || !empty($u['alsoDoctor']); }
/* Appointments and the consultation, session and bill that follow can name a doctor or therapist of any branch (PKJ, 28 Dec 2026).
   The record stays with the branch it is made in. Everyone else must belong to that branch. */
function branchStaffOk(array $staff, string $c, string $bid): bool {
    if (admin($staff) || in_array($bid,branchUserIds($staff),true)) return true;
    return branchDoctor($staff) && in_array($c,['ae_appointments','ae_consultations','ae_sessions','ae_invoices'],true);
}
function branchVisible(PDO $p, array $u, string $c, array $d, ?string $bid=null): bool {
    $bid=$bid ?? branchCurrent($p,$u);
    if ($c==='branches') return admin($u) || branchAllowed($p,$u,(string)($d['id'] ?? ''));
    if ($c==='spa_users') return branchUserVisible($u,$d,$bid);
    return !branchScoped($c) || branchOf($d)===$bid;
}
function branchOpeningFields(string $c): array {
    return ['ph_items'=>['openingQty','openingRate'],'spa_clients'=>['openingBal','obType'],
        'ph_suppliers'=>['openingBal'],'exp_vendors'=>['openingBal']][$c] ?? [];
}
function branchProject(string $c, array $d, string $bid): array {
    foreach (branchOpeningFields($c) as $f) {
        $d[$f]=$d['branchOpenings'][$bid][$f] ?? ($bid===DEFAULT_BRANCH ? ($d[$f] ?? ($f==='obType'?'Receivable':0)) : ($f==='obType'?'Receivable':0));
    }
    unset($d['branchOpenings']);
    if (branchScoped($c)) $d['branchId']=branchOf($d);
    return $d;
}
function branchValidateUser(PDO $p, array $actor, array $d, array $old): void {
    if(!isset($d['branchIds'])||!is_array($d['branchIds'])||count($d['branchIds'])!==1)throw new DomainException('Select exactly one branch for the user.');
    $ids=branchUserIds($d);
    if (count($ids)!==1) throw new DomainException('Select exactly one branch for the user.');
    foreach ($ids as $id) if (!branchRaw($p,'branches',$id)) throw new DomainException('Choose an existing branch.');
    if (!admin($actor)) {
        if (!branchAdmin($actor)) throw new DomainException('Only Admin or Branch Admin can manage users.');
        if (in_array($d['role'] ?? '',BRANCH_TOP_ROLES,true) ||
            in_array($old['role'] ?? '',BRANCH_TOP_ROLES,true) ||
            array_diff($ids,branchUserIds($actor)) || ($old && array_diff(branchUserIds($old),branchUserIds($actor))))
            throw new DomainException('You can manage department users only within your assigned branches.');
    }
    if ($old && admin($old) && (!admin($d)||($d['status'] ?? '')!=='Active')) {
        $others=0;$q=$p->query("SELECT id,data FROM docs WHERE collection='spa_users'");
        foreach($q as $r){$x=json_decode($r['data'],true)?:[];if($r['id']!==($old['id']??'')&&admin($x)&&($x['status']??'Active')==='Active')$others++;}
        if(!$others)throw new DomainException('Keep at least one active Main Admin.');
    }
    $q=$p->query("SELECT id,data FROM docs WHERE collection='spa_users' FOR UPDATE");
    foreach ($q as $r) { $u=json_decode($r['data'],true) ?: [];
        if (($old['id'] ?? '')===$r['id']) continue;
        if (strcasecmp((string)($u['userId'] ?? ''),(string)($d['userId'] ?? ''))===0)
            throw new DomainException('This User ID already exists.');
    }
}
function branchValidateMaster(PDO $p, string $id, array $d, array $old): void {
    if(strlen($id)>60)throw new DomainException('The branch identifier is too long.');
    if(isset($d['prefixes'])&&!is_array($d['prefixes']))throw new DomainException('Enter document prefixes by type.');
    if (trim((string)($d['name'] ?? ''))==='' || !preg_match('/^[A-Z0-9][A-Z0-9_-]{0,15}$/',(string)($d['code'] ?? '')))
        throw new DomainException('Enter a branch name and a unique code (uppercase letters, numbers, hyphen or underscore).');
    if (!in_array($d['status'] ?? 'Active',['Active','Inactive'],true)) throw new DomainException('Choose Active or Inactive.');
    if ($id===DEFAULT_BRANCH && ($d['status'] ?? '')!=='Active') throw new DomainException('The original branch must remain active.');
    foreach (branchRows($p) as $b) if ($b['id']!==$id && (strcasecmp($b['code'],$d['code'])===0 || strcasecmp($b['name'],$d['name'])===0))
        throw new DomainException('A branch with this name or code already exists.');
    if (!empty($d['logo'])) {
        $img=(string)($d['logo']['data'] ?? '');
        if (strlen($img)>3000000 || !preg_match('#^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$#',$img))
            throw new DomainException('Choose a branch logo image under 2 MB.');
    }
    $types=['INV','SPA-INV','RCT','APT','CON','QTN','SES','CNS','PUR','SAL','SRN','EXPIRY','DMG','SPI','AEI','SPU','AEU','MEM','RED','MSP','SPY','EXP','VPY','RFD','STN','STI','STR'];
    $prefixes=[];
    foreach ($types as $type) $prefixes[]=$d['prefixes'][$type] ?? ($d['code'].'-'.$type);
    if (count(array_unique($prefixes))!==count($prefixes)) throw new DomainException('Use a different prefix for each document type.');
    foreach (branchRows($p) as $b) if ($b['id']!==$id) foreach ($types as $type)
        if (in_array($b['prefixes'][$type] ?? ($b['code'].'-'.$type),$prefixes,true)) throw new DomainException('This document prefix is already used by another branch.');
    foreach (($d['prefixes'] ?? []) as $prefix) if (!preg_match('/^[A-Z0-9][A-Z0-9_-]{0,23}$/',(string)$prefix))
        throw new DomainException('Document prefixes must use uppercase letters, numbers, hyphen or underscore.');
}
function branchValidateRefs(PDO $p, string $c, array $d, string $bid): void {
    $refs=['apptId'=>'ae_appointments','conId'=>'ae_consultations','sesId'=>'ae_sessions',
        'quoteId'=>'ae_quotations','memId'=>'spa_memberships','clubId'=>'spa_mships',
        'memSaleId'=>'spa_memberships','clubSaleId'=>'spa_mships','redemptionId'=>'spa_redemptions',
        'saleId'=>'ph_moves','purchaseId'=>'ph_moves','expenseId'=>'exp_expenses','aeInvId'=>'ae_invoices'];
    $walk=function(array $node) use (&$walk,$p,$refs,$c,$bid) {
        foreach ($refs as $key=>$col) if (!empty($node[$key])) {
            $r=branchRaw($p,$col,(string)$node[$key]);
            if (!$r || branchOf($r)!==$bid) throw new DomainException('A linked record belongs to another branch or no longer exists.');
        }
        if (!empty($node['srcId']) && in_array($node['src'] ?? '',['con','ses'],true)) {
            $r=branchRaw($p,$node['src']==='con'?'ae_consultations':'ae_sessions',(string)$node['srcId']);
            if (!$r || branchOf($r)!==$bid) throw new DomainException('The invoice source is outside this branch.');
        }
        foreach (['invoiceId','invId'] as $key) if (!empty($node[$key]) && !str_starts_with((string)$node[$key],'ob:')) {
            $found=false;
            foreach (['spa_invoices','ae_invoices','ph_moves'] as $col) { $r=branchRaw($p,$col,(string)$node[$key]); if ($r) { $found=true; if (branchOf($r)!==$bid) throw new DomainException('The invoice belongs to another branch.'); } }
            if (!$found) throw new DomainException('The linked invoice was not found.');
        }
        foreach (['performedBy','referredBy','witnessId'] as $key) if (!empty($node[$key])) {
            $staff=findUser($p,(string)$node[$key]);
            // Some historical performedBy values are display names, not user IDs.
            if ($staff && !branchStaffOk($staff,$c,$bid)) throw new DomainException('Choose staff assigned to this branch.');
        }
        foreach ($node as $value) if (is_array($value)) $walk($value);
    };
    $walk($d);
    foreach (array_merge((array)($d['staffIds'] ?? []),!empty($d['staffId'])?[$d['staffId']]:[]) as $uid) {
        $staff=findUser($p,(string)$uid);
        if (!$staff || !branchStaffOk($staff,$c,$bid)) throw new DomainException('Choose staff assigned to this branch.');
    }
}
/* A page only loads its own branch's appointments, so a doctor's bookings in other branches are checked here. */
function branchApptSlot(array $a): array {
    $min=static function($t): int { $x=explode(':',(string)$t); return (int)$x[0]*60+(int)($x[1] ?? 0); };
    $from=$min($a['from'] ?? $a['time'] ?? '');
    return [$from,!empty($a['to']) ? $min($a['to']) : $from+(int)($a['duration'] ?? 0)];
}
function branchDoctorFree(PDO $p, string $id, array $d, array $old, string $bid): void {
    $staffOf=static fn(array $a): array => array_map('strval',(array)($a['staffIds'] ?? (empty($a['staffId']) ? [] : [$a['staffId']])));
    $off=static fn(array $a): bool => !empty($a['cancelled']) || in_array($a['status'] ?? '',['Cancelled','No-show'],true);
    if ($off($d) || empty($d['date'])) return;
    [$from,$to]=branchApptSlot($d);
    // Marking a booked visit Arrived or Completed never moves it.
    if ($old && !$off($old) && ($old['date'] ?? '')===$d['date'] && branchApptSlot($old)===[$from,$to] && !array_diff($staffOf($d),$staffOf($old))) return;
    $q=$p->prepare("SELECT id,data FROM docs WHERE collection='ae_appointments' AND data LIKE ?");
    $q->execute(['%'.$d['date'].'%']);
    foreach ($q as $r) {
        $a=json_decode($r['data'],true) ?: [];
        if ($r['id']===$id || branchOf($a)===$bid || ($a['date'] ?? '')!==$d['date'] || $off($a)) continue;
        [$f,$t]=branchApptSlot($a);
        $same=array_values(array_intersect($staffOf($d),$staffOf($a)));
        if (!$same || $from>=$t || $to<=$f) continue;
        $clock=static fn(int $m): string => gmdate('g:i A',$m*60);
        throw new DomainException((findUser($p,$same[0])['name'] ?? 'This doctor').' is already booked from '.$clock($f).' to '.$clock($t)
            .' in '.(branchRaw($p,'branches',branchOf($a))['name'] ?? 'another branch').'. Choose another time.');
    }
}
function branchNumberType(string $c, array $d): string {
    if ($c==='ph_moves') { if (($d['type'] ?? '')==='Transfer Out') return ($d['docKind'] ?? '')==='invoice'?'STI':'STN';
        return ['Purchase'=>'PUR','Return'=>'SRN','Sale'=>'SAL','Expiry'=>'EXPIRY','Damage'=>'DMG','Spa Issue'=>'SPI','Aesthetics Issue'=>'AEI','Transfer In'=>'STR'][$d['type'] ?? ''] ?? ''; }
    if ($c==='dept_usage') return ($d['dept'] ?? '')==='spa'?'SPU':'AEU';
    return ['spa_invoices'=>'SPA-INV','ae_invoices'=>'INV','spa_receipts'=>'RCT','ph_receipts'=>'RCT',
        'ae_appointments'=>'APT','ae_consultations'=>'CON','ae_quotations'=>'QTN','ae_sessions'=>'SES',
        'ae_consents'=>'CNS','spa_memberships'=>'MEM','spa_redemptions'=>'RED','ph_supplier_payments'=>'SPY',
        'spa_mships'=>'MSP','exp_expenses'=>'EXP','exp_vendor_payments'=>'VPY','spa_refunds'=>'RFD','emi_settlements'=>'EMS'][$c] ?? '';
}
function branchAllocateNumber(PDO $p, string $c, array &$d, string $bid): void {
    $type=branchNumberType($c,$d); if ($type==='') return;
    $b=branchRaw($p,'branches',$bid); $prefix=(string)($b['prefixes'][$type] ?? ($b['code'].'-'.$type));
    // One counter per branch AND type. Both create and increment are protected by InnoDB's row lock.
    $id=$bid.'|'.$type;
    $q=$p->prepare('INSERT IGNORE INTO docs(collection,id,data,updated_at) VALUES(?,?,?,NOW(3))');
    $q->execute(['branch_counters',$id,'{"value":0}']);
    $q=$p->prepare("SELECT data FROM docs WHERE collection='branch_counters' AND id=? FOR UPDATE");$q->execute([$id]);
    $n=(int)((json_decode((string)$q->fetchColumn(),true) ?: [])['value'] ?? 0);
    // Include cancelled and legacy records; no previously issued serial is reused.
    $q=$p->prepare('SELECT data FROM docs WHERE collection IN (?,?)');
    $q->execute([$c,$type==='RCT'?($c==='spa_receipts'?'ph_receipts':'spa_receipts'):$c]);
    foreach ($q as $r) { $v=json_decode($r['data'],true) ?: []; if (branchOf($v)===$bid && branchNumberType($c,$v)===$type) $n=max($n,(int)($v['seq'] ?? 0)); }
    $n++;
    $q=$p->prepare("UPDATE docs SET data=?,updated_at=NOW(3) WHERE collection='branch_counters' AND id=?");$q->execute([json_encode(['value'=>$n]),$id]);
    $d['seq']=$n; $d['no']=$prefix.'-'.str_pad((string)$n,4,'0',STR_PAD_LEFT);
}
/* ---- Bank accounts (PKJ, 2 Jan 2027): every payment that is not cash names the clinic's own account it went into or came out of,
   in bankAccountId. The older field `bank` is the bank printed on a cheque. One account can serve several branches. ---- */
const BANK_MODES = ['UPI','Card','Cheque','Bank transfer'];
const BANK_COLS = ['spa_receipts','ph_receipts','spa_refunds','exp_expenses','exp_vendor_payments','ph_supplier_payments','emi_settlements','cash_entries'];
function bankUses(string $c, array $d): bool {
    if ($c==='cash_entries') return ($d['type'] ?? '')==='Bank deposit';
    return in_array($c,BANK_COLS,true) && in_array($d['mode'] ?? '',BANK_MODES,true) && ($c!=='exp_expenses' || !empty($d['paidNow']));
}
function bankAccounts(PDO $p, string $bid, bool $activeOnly=true): array {
    $out=[];
    foreach ($p->query("SELECT id,data FROM docs WHERE collection='bank_accounts'") as $r) {
        $a=json_decode($r['data'],true) ?: [];
        if (in_array($bid,(array)($a['branchIds'] ?? []),true) && (!$activeOnly || ($a['status'] ?? 'Active')==='Active')) $out[$r['id']]=$a;
    }
    return $out;
}
/* The branch's only account is filled in; with two or more the form asks. A branch without accounts is never blocked. */
function bankPick(PDO $p, string $c, array $d, array $old): array {
    if (!in_array($c,BANK_COLS,true)) return $d;
    if (!bankUses($c,$d)) { unset($d['bankAccountId']); return $d; }
    $id=(string)($d['bankAccountId'] ?? '');
    if ($id!=='' && $id===(string)($old['bankAccountId'] ?? '')) return $d;
    $accs=bankAccounts($p,branchOf($d));
    if ($id==='') { if (count($accs)===1) $d['bankAccountId']=(string)array_key_first($accs); else unset($d['bankAccountId']); return $d; }
    if (!isset($accs[$id])) throw new DomainException('Choose a bank account of this branch.');
    return $d;
}
function bankAccountCheck(PDO $p, string $id, array $d): array {
    $d['name']=trim((string)($d['name'] ?? ''));$d['accountNo']=preg_replace('/[\s,-]+/','',(string)($d['accountNo'] ?? ''));$d['ifsc']=strtoupper(trim((string)($d['ifsc'] ?? '')));
    if ($d['name']==='' || mb_strlen($d['name'])>60) throw new DomainException('Enter the bank name.');
    if (!preg_match('/^\d{6,20}$/D',$d['accountNo'])) throw new DomainException('Enter the account number, 6 to 20 digits.');
    if ($d['ifsc']!=='' && !preg_match('/^[A-Z]{4}0[A-Z0-9]{6}$/D',$d['ifsc'])) throw new DomainException('IFSC code should be 11 letters and numbers, for example ABCD0123456.');
    $ids=array_values(array_unique(array_map('strval',(array)($d['branchIds'] ?? []))));
    if (!$ids) throw new DomainException('Choose at least one branch.');
    foreach ($ids as $b) if (!branchRaw($p,'branches',$b)) throw new DomainException('Choose an existing branch.');
    $d['branchIds']=$ids;
    if (!in_array($d['status'] ?? 'Active',['Active','Inactive'],true)) throw new DomainException('Choose Active or Inactive.');
    $date=(string)($d['openingDate'] ?? '');
    if (!is_numeric($d['opening'] ?? 0) || ($date!=='' && !preg_match('/^\d{4}-\d{2}-\d{2}$/D',$date)) || ($date==='' && (float)($d['opening'] ?? 0)!=0.0)) throw new DomainException('Enter the opening balance and its date.');
    foreach ($p->query("SELECT id,data FROM docs WHERE collection='bank_accounts'") as $r)
        if ($r['id']!==$id && (json_decode($r['data'],true)['accountNo'] ?? '')===$d['accountNo']) throw new DomainException('This account number is already added. One account can have several branches: edit it and tick them.');
    return $d;
}
/* What everyone except the Super Admin and the Accountant gets: enough to choose an account, not its number or balance. */
function bankPublic(array $a): array {
    $o=array_intersect_key($a,array_flip(['id','name','branchIds','status']));
    $o['last4']=substr((string)($a['accountNo'] ?? ''),-4);return $o;
}
/* Names or corrects the account of one saved payment. Nothing else on the record changes. */
function bankAssign(PDO $p, array $actor, array $in): array {
    if (!admin($actor) && !accountant($actor)) throw new DomainException('Only Admin or the Accountant can change the bank account.');
    $c=(string)($in['collection'] ?? '');$id=(string)($in['id'] ?? '');$acc=(string)($in['bankAccountId'] ?? '');
    $d=in_array($c,BANK_COLS,true)?branchRaw($p,$c,$id):[];
    if (!$d) throw new DomainException('This payment was not found.');
    $bid=branchOf($d);$p->beginTransaction();
    try {
        branchWriteLock($p,$bid);
        $q=$p->prepare('SELECT data FROM docs WHERE collection=? AND id=? FOR UPDATE');$q->execute([$c,$id]);$d=json_decode((string)($q->fetchColumn() ?: '{}'),true) ?: [];
        if (!$d || !empty($d['cancelled']) || !bankUses($c,$d)) throw new DomainException('This payment has no bank account. Refresh the page.');
        if (!isset(bankAccounts($p,$bid,false)[$acc])) throw new DomainException('Choose a bank account of this branch.');
        $d['bankAccountId']=$acc;$d['updatedAt']=gmdate('Y-m-d\TH:i:s.000\Z');
        $q=$p->prepare('UPDATE docs SET data=?,updated_at=NOW(3) WHERE collection=? AND id=?');$q->execute([json_encode($d,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES),$c,$id]);
        $p->commit();
    } catch (Throwable $e) { if ($p->inTransaction()) $p->rollBack(); throw $e; }
    $d['id']=$id;return $d;
}
function branchPrepareSave(PDO $p, string $c, string $id, array $d, array $old, ?array $actor): array {
    if (!$actor) return $d;
    $bid=branchCurrent($p,$actor);
    if (branchScoped($c)) {
        if ((branchRaw($p,'branches',$bid)['status'] ?? 'Active')!=='Active') throw new DomainException('This branch is inactive.');
        if (($old && branchOf($old)!==$bid) || (isset($d['branchId']) && $d['branchId']!==$bid))
            throw new DomainException('You cannot change or access a record in another branch.');
        $d['branchId']=$bid;
        branchValidateRefs($p,$c,$d,$bid);
        if ($c==='ae_appointments') branchDoctorFree($p,$id,$d,$old,$bid);
        if (!$old) branchAllocateNumber($p,$c,$d,$bid);
        else { if (isset($old['seq'])) $d['seq']=$old['seq']; if (isset($old['no'])) $d['no']=$old['no']; }
    }
    if ($c==='bank_accounts') $d=bankAccountCheck($p,$id,$d);
    $d=bankPick($p,$c,$d,$old);
    if ($c==='cash_entries') cashEntryCheck($p,$actor,$id,$d,$old);
    if ($c==='branches') { if (!admin($actor)) throw new DomainException('Only Main Admin can manage branches.'); branchValidateMaster($p,$id,$d,$old); }
    if ($c==='spa_users') { if ($old) $old['id']=$id; branchValidateUser($p,$actor,$d,$old); $d['branchIds']=branchUserIds($d); }
    $fields=branchOpeningFields($c);
    if ($fields) {
        $map=$old['branchOpenings'] ?? [];
        if (!isset($map[DEFAULT_BRANCH])) foreach ($fields as $f) $map[DEFAULT_BRANCH][$f]=$old[$f] ?? ($f==='obType'?'Receivable':0);
        foreach ($fields as $f) { $map[$bid][$f]=$d[$f] ?? ($f==='obType'?'Receivable':0); $d[$f]=$map[DEFAULT_BRANCH][$f]; }
        $d['branchOpenings']=$map;
    }
    return $d;
}
function branchFileAllowed(PDO $p, array $u, string $id): bool {
    if (admin($u)) return true;
    $meta=branchRaw($p,'file_meta',$id);
    if ($meta && branchAllowed($p,$u,branchOf($meta)) && (($meta['ownerId'] ?? '')===($u['id'] ?? '') || (!isDoc($u)&&manager($u)))) return true;
    // Shared master attachments remain shared; old private files require a visible reference.
    $q=$p->prepare('SELECT collection,id,data FROM docs WHERE data LIKE ?');$q->execute(['%'.$id.'%']);
    foreach ($q as $r) {
        if (!in_array($r['collection'],['ae_consultations','ae_sessions','ae_consents','ae_procedures','exp_expenses','ph_moves'],true)) continue;
        $d=json_decode($r['data'],true) ?: []; $d['id']=$r['id'];
        if (!allowed($u,$r['collection'],'GET') || (isDoc($u)&&in_array($r['collection'],['ph_moves','exp_expenses'],true))) continue;
        if (!branchScoped($r['collection']) || branchAllowed($p,$u,branchOf($d))) {
            if (isDoc($u) && in_array($r['collection'],['ae_consultations','ae_sessions','ae_consents'],true) && !docSees(docScope($p,(string)$u['id']),$r['collection'],$d)) continue;
            return true;
        }
    }
    return false;
}
// Branch dropdowns list the branch with the most clients first (PKJ, 17 Dec 2026). No home branch = main.
function branchSortByClients(PDO $p, array $rows): array {
    $counts=[];foreach($p->query("SELECT COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(data,'$.homeBranchId')),'null'),'') b,COUNT(*) n FROM docs WHERE collection='spa_clients' GROUP BY b") as $r){$k=$r['b']===''?DEFAULT_BRANCH:$r['b'];$counts[$k]=($counts[$k]??0)+(int)$r['n'];}
    usort($rows,fn($x,$y)=>($counts[$y['id']]??0)<=>($counts[$x['id']]??0) ?: strcasecmp((string)($x['name']??''),(string)($y['name']??'')));
    return $rows;
}
function branchContext(PDO $p, array $u): array {
    $rows=array_values(array_filter(branchRows($p),fn($b)=>admin($u)||branchAllowed($p,$u,$b['id'])));
    $rows=branchSortByClients($p,$rows);
    $available=array_column($rows,'id');$id='';
    if(admin($u) && in_array(DEFAULT_BRANCH,$available,true))$id=DEFAULT_BRANCH;
    else foreach(branchUserIds($u) as $assigned)if(in_array($assigned,$available,true)){$id=$assigned;break;}
    if($id==='')$id=$rows[0]['id']??'';
    return ['branches'=>$rows,'defaultBranchId'=>$id];
}
function branchActionGuard(PDO $p, string $action): void {
    $public=['login','logout','me','brand','pay_page','wa_webhook'];
    if (in_array($action,$public,true)) return;
    $u=me($p);
    // Global inbox and account settings have no reliable branch origin. Restrict them to Main Admin.
    if (in_array($action,['wa_reply','wa_read','wa_media','wa_retry','wa_get','wa_save','wa_subscribe','wa_test','pay_qr'],true) && !admin($u))
        respond(403,['error'=>'Only Main Admin can access the shared WhatsApp account.']);
    if (in_array($action,['wa_tick','wa_status','change_password'],true)) return;
    try { branchCurrent($p,$u); } catch (DomainException $e) { respond(403,['error'=>$e->getMessage()]); }
}

// Serialize writes within a branch before locking individual documents. This prevents
// first-write gap-lock races and makes linked counter allocations deterministic.
function branchWriteLock(PDO $p, string $key): void {
    $q=$p->prepare('INSERT IGNORE INTO docs(collection,id,data,updated_at) VALUES(?,?,?,NOW(3))');
    $q->execute(['branch_write_locks',$key,'{}']);
    $q=$p->prepare("SELECT id FROM docs WHERE collection='branch_write_locks' AND id=? FOR UPDATE");$q->execute([$key]);$q->fetchColumn();
}
function branchDeletionGuard(PDO $p, array $u, string $c, string $id): void {
    if ($c==='branches') throw new DomainException('Deactivate a branch instead of deleting its history.');
    if ($c==='spa_users' && $id===($u['id'] ?? '')) throw new DomainException('You cannot delete your own account.');
    if (!branchScoped($c) && !admin($u) && $c!=='spa_users') throw new DomainException('Only Main Admin can delete shared master records.');
    if (in_array($c,['ph_items','spa_clients','ph_suppliers','exp_vendors','ae_procedures','spa_services','spa_users','bank_accounts'],true)) {
        $q=$p->prepare('SELECT collection,id,data FROM docs WHERE data LIKE ?');$q->execute(['%'.str_replace(['\\','%','_'],['\\\\','\\%','\\_'],$id).'%']);
        foreach ($q as $r) {
            if ($r['collection']===$c && $r['id']===$id) continue;
            if (!(branchScoped($r['collection']) || ($c==='bank_accounts' && $r['collection']==='cash_entries')) || !str_contains($r['data'],'"'.$id.'"')) continue;
            /* PKJ 19 Dec 2026: a procedure used only on cancelled records can be deleted; they keep their own name and amount */
            if ($c==='ae_procedures' && !empty(json_decode($r['data'],true)['cancelled'])) continue;
            throw new DomainException('This master is used in branch records. Set its status to Inactive instead.');
        }
    }
}

function branchFileDeletable(PDO $p, array $u, string $id): bool {
    if(admin($u))return true;
    if(!branchAdmin($u)||!branchFileAllowed($p,$u,$id))return false;
    $q=$p->prepare("SELECT data FROM docs WHERE collection='ae_procedures' AND data LIKE ?");$q->execute(['%'.$id.'%']);
    if($q->fetch())return false;
    $m=branchRaw($p,'file_meta',$id);
    return $m && branchOf($m)===branchCurrent($p,$u);
}

// Both single-list reads and the startup bundle use the same authorization path.
function branchReadRecord(PDO $p,array $u,string $c,string $id,array $d,string $bid,?array $scope): ?array {
    $d['id']=$id;
    if(!branchVisible($p,$u,$c,$d,$bid))return null;
    $d=branchProject($c,$d,$bid);
    if($scope!==null&&!docSees($scope,$c,$d))return null;
    if(in_array($c,['exp_expenses','exp_vendor_payments'],true)&&!expVisible($u,$d))return null;
    if($c==='bank_accounts'&&!admin($u)){if(!in_array($bid,(array)($d['branchIds']??[]),true))return null;$d=bankPublic($d);}
    if($c==='spa_users'){
        unset($d['passwordHash'],$d['mustChangePassword']);
        if(!manager($u)||(branchAdmin($u)&&(admin($d)||accountant($d)||array_diff(branchUserIds($d),branchUserIds($u))))){
            /* Keep the person's real branch: doctors, therapists and admins of other branches are
               visible for appointments, and must not look like staff of the current branch. */
            $real=branchUserIds($d);
            $d=array_intersect_key($d,array_flip(['id','name','role','status','signature','conFee','alsoDoctor']));
            $d['branchIds']=$real;$d['assignmentReadOnly']=true;
        }
        if(isset($d['access'])&&!is_array($d['access']))$d['access']=[];
    }
    return $d;
}
function branchStartupData(PDO $p,array $u,array $cols,string $bid): array {
    // The shared inbox is loaded only when opened/polled, rather than delaying every screen.
    $readable=array_values(array_filter($cols,fn($c)=>$c!=='wa_inbox'&&allowed($u,$c,'GET')));
    $out=[];foreach($readable as $c)$out[$c]=['records'=>[],'maxSeq'=>0];
    $scope=isDoc($u)?docScope($p,(string)$u['id']):null;
    $private=['ae_appointments','ae_consultations','ae_quotations','ae_sessions','ae_consents','ae_line_events'];
    $q=$p->prepare('SELECT collection,id,data FROM docs WHERE collection IN ('.implode(',',array_fill(0,count($readable),'?')).') ORDER BY updated_at ASC');$q->execute($readable);
    foreach($q as $row){
        $c=$row['collection'];$d=json_decode($row['data'],true);if(!is_array($d))continue;
        $d['id']=$row['id'];
        if(branchVisible($p,$u,$c,$d,$bid))$out[$c]['maxSeq']=max($out[$c]['maxSeq'],(int)($d['seq']??0));
        $record=branchReadRecord($p,$u,$c,$row['id'],$d,$bid,in_array($c,$private,true)?$scope:null);
        if($record!==null)$out[$c]['records'][]=$record;
    }
    return ['branchId'=>$bid,'collections'=>$out];
}

/* Everything the Organization dashboard and Accounts > Reports calculate from. The Super Admin gets all records.
   Accountant and Branch Admin get only their branches, without medical notes.
   Admin-only expenses (e.g. salaries) are included, so that expenses and cash match the Super Admin's (PKJ, 24 Dec 2026). */
function branchReportData(PDO $p,array $u,array $cols): array {
    $full=admin($u);
    $rows=array_values(array_filter(branchRows($p),fn($b)=>$full||accountant($u)||branchAllowed($p,$u,$b['id'])));
    $ids=array_map('strval',array_column($rows,'id'));$skip=['spa_users','wa_log','wa_inbox'];
    if(!$full)$skip=array_merge($skip,['branches','ae_consents']);
    $visit=['id','no','seq','date','branchId','cancelled','status','createdAt','clientId','clientName'];
    $keep=['spa_clients'=>['id','name','createdAt','openingBal','obType','branchOpenings'],
        'ae_consultations'=>array_merge($visit,['doctor','staffIds','apptId']),
        'ae_appointments'=>array_merge($visit,['quoteId','quoteLineId']),
        'ae_sessions'=>array_merge($visit,['quoteId','quoteLineId','apptId','procId','procName','units'])];
    $staff=[];$own=[];$all=[];
    foreach($p->query("SELECT id,data FROM docs WHERE collection='spa_users'") as $r){
        $d=json_decode($r['data'],true)?:[];
        $mine=(bool)array_intersect(branchUserIds($d),$ids);if($mine)$own[$r['id']]=true;
        /* admins and doctors of other branches can be on this branch's bills: their names, not their targets */
        if($full||$mine||admin($d)||branchDoctor($d))$staff[$r['id']]=['id'=>$r['id'],'name'=>$d['name']??'','role'=>$d['role']??'','status'=>$d['status']??'Active','branchIds'=>branchUserIds($d)];
    }
    foreach($p->query('SELECT collection,id,data FROM docs ORDER BY updated_at ASC') as $r){
        $c=$r['collection'];if(!in_array($c,$cols,true)||in_array($c,$skip,true))continue;
        $d=json_decode($r['data'],true)?:[];$d['id']=$r['id'];
        if(!$full){
            if((branchScoped($c)||$c==='cash_entries')&&!in_array(branchOf($d),$ids,true))continue;
            /* a Branch Admin gets the own branch's entries of an account, not its balance; the start date says from when they count */
            if($c==='bank_accounts'&&!accountant($u)){
                if(!array_intersect((array)($d['branchIds']??[]),$ids))continue;
                $d=bankPublic($d)+['openingDate'=>(string)($d['openingDate']??'')];$d['branchIds']=array_values(array_intersect($d['branchIds'],$ids));
            }
            if($c==='sales_targets'){
                $d['branches']=(object)array_intersect_key((array)($d['branches']??[]),array_flip($ids));
                $d['staff']=(object)array_intersect_key((array)($d['staff']??[]),$own);
            }
            /* opening balances and opening stock of other branches; the plain fields are the main branch's */
            if($fields=branchOpeningFields($c)){
                if(isset($d['branchOpenings']))$d['branchOpenings']=(object)array_intersect_key((array)$d['branchOpenings'],array_flip($ids));
                if(!in_array(DEFAULT_BRANCH,$ids,true))foreach($fields as $f)unset($d[$f]);
            }
            if(isset($keep[$c]))$d=array_intersect_key($d,array_flip($keep[$c]));
        }
        $all[$c][]=$d;
    }
    return ['branches'=>branchSortByClients($p,$rows),'collections'=>$all,'staff'=>array_values($staff)];
}
/* Opening cash, cash added and bank deposits of the cash book. Super Admin and Accountant: everything, any branch.
   Branch Admin: bank deposits of the own branch, dated today (PKJ, 24 Dec 2026). */
function cashEntryCheck(PDO $p,array $actor,string $id,array $d,array $old): void {
    $type=(string)($d['type']??'');$bid=(string)($d['branchId']??'');$date=(string)($d['date']??'');
    if(!in_array($type,['Opening cash','Cash added','Bank deposit'],true)||($type==='Opening cash')!==($id==='open-'.$bid))throw new DomainException('Choose a valid type of cash entry.');
    if($bid===''||!branchRaw($p,'branches',$bid))throw new DomainException('Choose an existing branch.');
    if(!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$date)||!is_numeric($d['amount']??null)||(float)$d['amount']<0)throw new DomainException('Enter the date and the amount.');
    if($old&&(($old['type']??'')!==$type||(string)($old['branchId']??'')!==$bid))throw new DomainException('The branch and type of a cash entry can’t be changed.');
    if(admin($actor)||accountant($actor))return;
    if($type!=='Bank deposit'||!branchAllowed($p,$actor,$bid))throw new DomainException('You can enter bank deposits of your own branch only.');
    if($date!==($old['date']??'')&&$date<(new DateTime('now',new DateTimeZone('Asia/Kolkata')))->format('Y-m-d'))throw new DomainException('Only Admin can enter a back date. Please use today’s date.');
}
