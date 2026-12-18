<?php
declare(strict_types=1);
/*
 * Pharmacy stock transfers between branches (PKJ, 18 Dec 2026).
 * The sending branch saves a "Transfer Out" store entry (its stock goes down at once).
 *  - Same GSTIN on both branches: a stock transfer note (STN) at cost, no GST.
 *  - Different GSTINs: a tax invoice (STI) with IGST between states, CGST + SGST within a state.
 * The receiving branch accepts it: a same-GSTIN transfer adds a "Transfer In" entry (STR);
 * a tax invoice becomes a Purchase from the sending branch (a supplier record linked to it),
 * so its GST is in the purchase and the amount is payable to the sending branch.
 * A branch effectively uses its own GSTIN, or the Business Details GSTIN when it has none.
 */
const TR_OUT='Transfer Out';
const TR_IN='Transfer In';

function trToday(): string { return (new DateTime('now',new DateTimeZone('Asia/Kolkata')))->format('Y-m-d'); }
function trBizGstin(PDO $p): string { return strtoupper(trim((string)(branchRaw($p,'spa_business','profile')['gstin'] ?? ''))); }
function trBranch(PDO $p, string $id, ?string $biz=null): array {
    $b=branchRaw($p,'branches',$id); if(!$b) return [];
    $own=strtoupper(trim((string)($b['gstin'] ?? '')));
    $g=$own!==''?$own:($biz ?? trBizGstin($p));
    return ['id'=>$id,'name'=>(string)($b['name'] ?? ''),'code'=>(string)($b['code'] ?? ''),'status'=>(string)($b['status'] ?? 'Active'),
        'gstin'=>$g,'stateCode'=>preg_match('/^\d{2}/',$g)?substr($g,0,2):'','state'=>(string)($b['state'] ?? ''),
        'address'=>(string)($b['address'] ?? ''),'city'=>(string)($b['city'] ?? ''),'pin'=>(string)($b['pin'] ?? '')];
}
/* note = same GSTIN, no GST; invoice = different GSTINs (IGST when the state codes differ) */
function trKind(array $from, array $to): array {
    if($from['gstin']===$to['gstin']) return ['kind'=>'note','igst'=>false];
    foreach([$from,$to] as $b) if(!preg_match('/^\d{2}[0-9A-Z]{13}$/',$b['gstin']))
        throw new DomainException('Add a valid GSTIN for '.$b['name'].' in Branches before sending a tax invoice to another GSTIN.');
    return ['kind'=>'invoice','igst'=>$from['stateCode']!==$to['stateCode']];
}
function trRows(PDO $p, string $c, bool $lock=false): array {
    $q=$p->prepare('SELECT id,data FROM docs WHERE collection=? ORDER BY id'.($lock?' FOR UPDATE':''));$q->execute([$c]);$o=[];
    foreach($q as $r){$d=json_decode($r['data'],true);if(is_array($d))$o[$r['id']]=$d;}
    return $o;
}
/* quantity in stock for each item at a branch: opening + in - out over active store entries */
function trStock(PDO $p, string $bid): array {
    $s=[];
    foreach(trRows($p,'ph_items') as $id=>$it){$it=branchProject('ph_items',$it,$bid);$s[$id]=(float)($it['openingQty'] ?? 0);}
    foreach(trRows($p,'ph_moves') as $m){
        if(!empty($m['cancelled'])||branchOf($m)!==$bid) continue;
        $in=in_array($m['type'] ?? '',['Purchase','Return',TR_IN],true);
        foreach(($m['lines'] ?? []) as $l){$it=(string)($l['itemId'] ?? '');$s[$it]=($s[$it] ?? 0)+($in?1:-1)*(float)($l['qty'] ?? 0);}
    }
    return $s;
}
function trOut(array $d, string $id): array { $d['id']=$id; return $d; }
function trLockBranches(PDO $p, array $ids): void { $ids=array_values(array_unique($ids)); sort($ids); foreach($ids as $b) branchWriteLock($p,$b); }

function trHandle(PDO $pdo, array $u, array $in): void {
    $op=(string)($in['op'] ?? '');
    if(!allowed($u,'ph_moves','GET')||isDoc($u)) respond(403,['error'=>'Not permitted for your role.']);
    $bid=branchCurrent($pdo,$u); $biz=trBizGstin($pdo);
    if($op==='context'){
        $here=trBranch($pdo,$bid,$biz); $list=[];
        foreach(branchRows($pdo) as $b){ if(($b['status'] ?? 'Active')!=='Active') continue; $x=trBranch($pdo,$b['id'],$biz); $x['same']=$x['gstin']===$here['gstin']; $x['igst']=!$x['same']&&$x['stateCode']!==$here['stateCode']; $list[]=$x; }
        $incoming=[];$outgoing=[];
        foreach(trRows($pdo,'ph_moves') as $id=>$m){
            if(($m['type'] ?? '')!==TR_OUT) continue;
            if(($m['toBranchId'] ?? '')===$bid) $incoming[]=trOut($m,(string)$id);
            if(branchOf($m)===$bid) $outgoing[]=trOut($m,(string)$id);
        }
        respond(200,['branch'=>$here,'branches'=>branchSortByClients($pdo,$list),'incoming'=>$incoming,'outgoing'=>$outgoing]);
    }
    if(!allowed($u,'ph_moves','POST')) respond(403,['error'=>'Not permitted for your role.']);
    $pdo->beginTransaction();
    try{
        if($op==='send'){
            $d=is_array($in['data'] ?? null)?$in['data']:[];
            $to=(string)($d['toBranchId'] ?? '');
            if($to===''||$to===$bid) throw new DomainException('Choose the branch the stock goes to.');
            $from=trBranch($pdo,$bid,$biz); $dest=trBranch($pdo,$to,$biz);
            if(!$dest||$dest['status']!=='Active') throw new DomainException('Choose an active branch to send the stock to.');
            $k=trKind($from,$dest);
            trLockBranches($pdo,[$bid]);
            $items=trRows($pdo,'ph_items'); $stock=trStock($pdo,$bid); $lines=[]; $need=[];
            foreach((array)($d['lines'] ?? []) as $l){
                $it=(string)($l['itemId'] ?? ''); $qty=(float)($l['qty'] ?? 0); $rate=round((float)($l['rate'] ?? 0),2);
                if($it===''&&$qty==0) continue;
                if(!isset($items[$it])) throw new DomainException('Choose an item for every line.');
                if(!($qty>0)) throw new DomainException('Enter a quantity for '.($items[$it]['name'] ?? 'each item').'.');
                if($rate<0) throw new DomainException('The rate can’t be negative.');
                if($k['kind']==='invoice'&&!($rate>0)) throw new DomainException('Enter the transfer rate for '.($items[$it]['name'] ?? 'each item').'.');
                $need[$it]=($need[$it] ?? 0)+$qty;
                $gst=$k['kind']==='invoice'?(float)($items[$it]['gst'] ?? 0):0.0;
                $taxable=round($qty*$rate,2); $tax=round($taxable*$gst/100,2);
                $lines[]=['itemId'=>$it,'name'=>(string)($items[$it]['name'] ?? ''),'hsn'=>(string)($items[$it]['hsn'] ?? ''),'batch'=>'ALL','qty'=>$qty,'rate'=>$rate,
                    'mrp'=>round(max(0,(float)($l['mrp'] ?? 0)),2),'gst'=>$gst,'taxable'=>$taxable,'tax'=>$tax,'total'=>round($taxable+$tax,2)];
            }
            if(!$lines) throw new DomainException('Add at least one item.');
            foreach($need as $it=>$q) if($q>($stock[$it] ?? 0)+0.00001) throw new DomainException('Only '.round($stock[$it] ?? 0,3).' of '.($items[$it]['name'] ?? 'an item').' is in stock here.');
            $taxable=round(array_sum(array_column($lines,'taxable')),2); $tax=round(array_sum(array_column($lines,'tax')),2);
            $cg=$k['igst']?0.0:round($tax/2,2);
            $now=gmdate('Y-m-d\TH:i:s.000\Z'); $id='tr'.bin2hex(random_bytes(8));
            $doc=['type'=>TR_OUT,'kind'=>'transfer','docKind'=>$k['kind'],'igst'=>$k['igst'],'date'=>(string)($d['date'] ?? trToday()),
                'fromBranchName'=>$from['name'],'fromGstin'=>$from['gstin'],'toBranchId'=>$to,'toBranchName'=>$dest['name'],'toGstin'=>$dest['gstin'],
                'lines'=>$lines,'subtotal'=>$taxable,'discount'=>0,'taxable'=>$taxable,'tax'=>$tax,
                'cgst'=>$cg,'sgst'=>$k['igst']?0.0:round($tax-$cg,2),'igstAmt'=>$k['igst']?$tax:0.0,'roundOff'=>0,'total'=>round($taxable+$tax,2),
                'note'=>mb_substr(trim((string)($d['note'] ?? '')),0,300),'status'=>'In transit','createdAt'=>$now,'updatedAt'=>$now,'createdBy'=>(string)($u['name'] ?? '')];
            if(!preg_match('/^\d{4}-\d{2}-\d{2}$/',$doc['date'])) throw new DomainException('Enter a valid date.');
            save($pdo,'ph_moves',$id,$doc,false,$u);
            $pdo->commit();
            respond(200,['ok'=>true,'record'=>trOut(branchProject('ph_moves',branchRaw($pdo,'ph_moves',$id),$bid),$id)]);
        }
        if($op==='accept'||$op==='reject'){
            $id=(string)($in['id'] ?? '');
            $t=branchRaw($pdo,'ph_moves',$id);
            if(!$t||($t['type'] ?? '')!==TR_OUT||($t['toBranchId'] ?? '')!==$bid) throw new DomainException('This transfer is not addressed to this branch.');
            trLockBranches($pdo,[$bid,branchOf($t)]);
            $t=branchRaw($pdo,'ph_moves',$id);
            if(!empty($t['cancelled'])||($t['status'] ?? '')!=='In transit') throw new DomainException('This transfer is no longer waiting to be received. Refresh the page.');
            $now=gmdate('Y-m-d\TH:i:s.000\Z'); $records=[];
            if($op==='reject'){
                $why=trim((string)($in['reason'] ?? ''));
                if($why===''||mb_strlen($why)>300) throw new DomainException('Enter a reason of up to 300 characters.');
                $t['status']='Rejected';$t['cancelled']=true;$t['cancelReason']='Not accepted by '.(trBranch($pdo,$bid,$biz)['name'] ?? 'the branch').': '.$why;
                $t['cancelledAt']=$now;$t['cancelledBy']=(string)($u['name'] ?? '');$t['rejectedAt']=$now;$t['rejectedBy']=(string)($u['name'] ?? '');$t['updatedAt']=$now;
                save($pdo,'ph_moves',$id,$t,true);
                $pdo->commit(); respond(200,['ok'=>true,'transfer'=>trOut($t,$id),'records'=>[]]);
            }
            $fromId=branchOf($t); $from=trBranch($pdo,$fromId,$biz);
            $lines=[];
            foreach(($t['lines'] ?? []) as $l) $lines[]=['itemId'=>$l['itemId'],'name'=>$l['name'],'hsn'=>$l['hsn'] ?? '','batch'=>'ALL','qty'=>$l['qty'],'rate'=>$l['rate'],'mrp'=>$l['mrp'] ?? 0,'gst'=>$l['gst'] ?? 0,'discPct'=>0,'disc'=>0,'taxable'=>$l['taxable'],'tax'=>$l['tax'],'total'=>$l['total']];
            $mv=['date'=>trToday(),'lines'=>$lines,'subtotal'=>$t['taxable'],'discount'=>0,'taxable'=>$t['taxable'],'tax'=>$t['tax'],'roundOff'=>0,'total'=>$t['total'],
                'transferId'=>$id,'transferNo'=>(string)($t['no'] ?? ''),'transferDate'=>(string)($t['date'] ?? ''),'fromBranchId'=>$fromId,'fromBranchName'=>(string)($t['fromBranchName'] ?? $from['name']),
                'igst'=>!empty($t['igst']),'cgst'=>$t['cgst'] ?? 0,'sgst'=>$t['sgst'] ?? 0,'igstAmt'=>$t['igstAmt'] ?? 0,'createdAt'=>$now,'updatedAt'=>$now,'createdBy'=>(string)($u['name'] ?? '')];
            if(($t['docKind'] ?? '')==='invoice'){
                if(!allowed($u,'ph_suppliers','POST')) throw new DomainException('Not permitted for your role.');
                $sup=null;
                foreach(trRows($pdo,'ph_suppliers',true) as $sid=>$s) if(($s['branchLinkId'] ?? '')===$fromId){$sup=trOut($s,(string)$sid);break;}
                if(!$sup){
                    $sid='su'.bin2hex(random_bytes(8));
                    $s=['name'=>$from['name'].' (branch)','contact'=>'','phone'=>'','email'=>'','gstin'=>(string)($t['fromGstin'] ?? $from['gstin']),'openingBal'=>0,'status'=>'Active','branchLinkId'=>$fromId,'createdAt'=>$now,'updatedAt'=>$now];
                    foreach(trRows($pdo,'ph_suppliers') as $x) if(strcasecmp(trim((string)($x['name'] ?? '')),$s['name'])===0) $s['name']=$from['name'].' ('.$from['code'].' branch)';
                    save($pdo,'ph_suppliers',$sid,$s,false,$u);
                    $sup=trOut(branchProject('ph_suppliers',branchRaw($pdo,'ph_suppliers',$sid),$bid),$sid);
                    $records[]=['collection'=>'ph_suppliers','record'=>$sup];
                }
                $mv=['type'=>'Purchase','kind'=>'in','supplierId'=>$sup['id'],'supplierName'=>$sup['name'],'supplierBillNo'=>(string)($t['no'] ?? ''),'billFile'=>null]+$mv;
            } else $mv=['type'=>TR_IN,'kind'=>'transfer']+$mv;
            $mid='pm'.bin2hex(random_bytes(8));
            save($pdo,'ph_moves',$mid,$mv,false,$u);
            $mv=trOut(branchProject('ph_moves',branchRaw($pdo,'ph_moves',$mid),$bid),$mid);
            $records[]=['collection'=>'ph_moves','record'=>$mv];
            $t['status']='Accepted';$t['receivedMoveId']=$mid;$t['receivedNo']=(string)($mv['no'] ?? '');$t['receivedType']=$mv['type'];$t['acceptedAt']=$now;$t['acceptedBy']=(string)($u['name'] ?? '');$t['updatedAt']=$now;
            save($pdo,'ph_moves',$id,$t,true);
            $pdo->commit(); respond(200,['ok'=>true,'transfer'=>trOut($t,$id),'records'=>$records]);
        }
        throw new DomainException('Unknown request.');
    }catch(Throwable $e){
        if($pdo->inTransaction())$pdo->rollBack();
        if($e instanceof DomainException||$e instanceof RuntimeException) respond(409,['error'=>$e->getMessage()]);
        error_log($e->getMessage()); respond(500,['error'=>'The transfer could not be saved.']);
    }
}
/* Cancelling the receiving branch's entry puts the transfer back "In transit", so the receiving branch can accept or refuse it again. */
function trReopen(PDO $p, array $doc, string $stamp): void {
    $tid=(string)($doc['transferId'] ?? ''); if($tid==='') return;
    $t=branchRaw($p,'ph_moves',$tid); if(!$t||!empty($t['cancelled'])) return;
    branchWriteLock($p,branchOf($t));
    $t['status']='In transit'; foreach(['receivedMoveId','receivedNo','receivedType','acceptedAt','acceptedBy'] as $k) unset($t[$k]); $t['updatedAt']=$stamp;
    save($p,'ph_moves',$tid,$t,true);
}
