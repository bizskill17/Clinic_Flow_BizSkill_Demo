<?php
// CLI-only fixtures for tests/incentive_http.py (March 2025, so other tests are not affected).
if(PHP_SAPI!=='cli') { http_response_code(404); exit; }
$dsn=getenv('CF_TEST_DSN')?:'';
if(!str_contains($dsn,'dbname=clinic_test_'))throw new RuntimeException('Use a dedicated clinic_test_ database.');
$p=new PDO($dsn,'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$q=$p->prepare('REPLACE INTO docs VALUES(?,?,?,NOW(3))');
$f=fn(string $c,string $id,array $d)=>$q->execute([$c,$id,json_encode($d)]);
$f('spa_users','inctherapist',['name'=>'inctherapist','userId'=>'inctherapist','email'=>'inctherapist@example.test','passwordHash'=>password_hash('ClinicTest-Only-123',PASSWORD_DEFAULT),'role'=>'Therapist','status'=>'Active']);
$f('ae_procedures','inc-con',['name'=>'CONSULTATION-700','price'=>700,'gst'=>0]);
$f('ae_consultations','inc-con1',['no'=>'CON-9001','date'=>'2025-03-05','branchId'=>'main','clientId'=>'client1','staffIds'=>['doctor']]);
$f('ae_sessions','inc-ses1',['no'=>'SES-9001','date'=>'2025-03-10','branchId'=>'main','clientName'=>'Test Client','staffIds'=>['inctherapist'],'quoteId'=>'inc-q1','quoteLineId'=>'L1']);
// Upfront: 2 sessions billed on INV-9001, then 3 sessions done (the 3rd is not covered).
$f('ae_sessions','inc-ses2',['no'=>'SES-9002','date'=>'2025-03-12','createdAt'=>'2025-03-12T10:00:00Z','branchId'=>'main','clientName'=>'Test Client','procName'=>'Laser','staffIds'=>['doctor','inctherapist'],'quoteId'=>'inc-q2','quoteLineId'=>'L2']);
$f('ae_sessions','inc-ses3',['no'=>'SES-9003','date'=>'2025-03-20','createdAt'=>'2025-03-20T10:00:00Z','branchId'=>'main','clientName'=>'Test Client','procName'=>'Laser','staffIds'=>['inctherapist'],'quoteId'=>'inc-q2','quoteLineId'=>'L2']);
$f('ae_sessions','inc-ses4',['no'=>'SES-9004','date'=>'2025-03-25','createdAt'=>'2025-03-25T10:00:00Z','branchId'=>'main','clientName'=>'Test Client','procName'=>'Laser','staffIds'=>['inctherapist'],'quoteId'=>'inc-q2','quoteLineId'=>'L2']);
$f('ae_sessions','inc-ses5',['no'=>'SES-9005','date'=>'2025-03-26','branchId'=>'main','cancelled'=>true,'staffIds'=>['inctherapist'],'quoteId'=>'inc-q2','quoteLineId'=>'L2']);
$f('ae_invoices','inc-inv1',['no'=>'INV-9001','date'=>'2025-03-15','branchId'=>'main','clientName'=>'Test Client','lines'=>[
 ['src'=>'con','srcId'=>'inc-con1','procId'=>'inc-con','name'=>'CONSULTATION-700','qty'=>1,'rate'=>700,'net'=>700,'referredBy'=>'pharmacy'],
 ['src'=>'ses','srcId'=>'inc-ses1','name'=>'Hydrafacial','qty'=>1,'rate'=>5000,'discPct'=>10,'net'=>4500,'referredBy'=>'pharmacy'],
 ['src'=>'manual','name'=>'Peel','qty'=>1,'rate'=>1000,'net'=>1000,'performedBy'=>'doctor','referredBy'=>'doctor'],
 ['src'=>'qt','quoteId'=>'inc-q2','quoteLineId'=>'L2','name'=>'Laser','qty'=>2,'rate'=>2000,'discPct'=>10,'net'=>3600,'performedBy'=>'doctor'],
]]);
$f('ae_invoices','inc-inv2',['no'=>'INV-9002','date'=>'2025-03-16','branchId'=>'main','cancelled'=>true,'lines'=>[['src'=>'manual','name'=>'Peel','net'=>10000,'performedBy'=>'doctor']]]);
$f('ae_invoices','inc-inv3',['no'=>'INV-9003','date'=>'2025-03-15','branchId'=>'north','lines'=>[['src'=>'manual','name'=>'Peel','net'=>2000,'performedBy'=>'doctor']]]);
