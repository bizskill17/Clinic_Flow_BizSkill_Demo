<?php
// CLI-only fixtures. Refuse to run against a non-test database.
if(PHP_SAPI!=='cli') { http_response_code(404); exit; }
$dsn=getenv('CF_TEST_DSN')?:'';
if(!str_contains($dsn,'dbname=clinic_test_'))throw new RuntimeException('Use a dedicated clinic_test_ database.');
$p=new PDO($dsn,'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$p->exec('DROP TABLE IF EXISTS docs');
$p->exec('CREATE TABLE docs(collection VARCHAR(64) NOT NULL,id VARCHAR(100) NOT NULL,data LONGTEXT NOT NULL,updated_at DATETIME(3) NOT NULL,PRIMARY KEY(collection,id),KEY updated_at(updated_at)) ENGINE=InnoDB');
$q=$p->prepare('INSERT INTO docs VALUES(?,?,?,NOW(3))');
function fixture(string $c,string $id,array $d):void{global $q;$q->execute([$c,$id,json_encode($d)]);}
foreach(['admin'=>'Admin','branchadmin'=>'Branch Admin','pharmacy'=>'Pharmacy','northpharmacy'=>'Pharmacy','multipha'=>'Pharmacy','doctor'=>'Consultant/Doctor','manager'=>'Manager','northaes'=>'Aesthetics'] as $id=>$role){
 $d=['name'=>$id,'userId'=>$id,'email'=>$id.'@example.test','passwordHash'=>password_hash('ClinicTest-Only-123',PASSWORD_DEFAULT),'role'=>$role,'status'=>'Active'];
 if(in_array($id,['northpharmacy','northaes'],true))$d['branchIds']=['north'];
 if($id==='multipha')$d['branchIds']=['main','north'];
 fixture('spa_users',$id,$d);
}
fixture('spa_business','profile',['name'=>'Test Clinic','address'=>'Company address']);
fixture('spa_clients','client1',['name'=>'Test Client','phone'=>'9000000001','openingBal'=>200,'obType'=>'Receivable']);
fixture('ph_items','item1',['name'=>'Test Medicine','unit'=>'Box','hsn'=>'3004','openingQty'=>20,'openingRate'=>10,'reorder'=>5,'status'=>'Active']);
fixture('ph_suppliers','supplier1',['name'=>'Test Supplier','openingBal'=>500]);
fixture('exp_vendors','vendor1',['name'=>'Test Vendor','openingBal'=>300]);
fixture('ae_invoices','legacy-invoice',['no'=>'INV-0007','seq'=>7,'date'=>'2026-11-27','clientId'=>'client1','clientName'=>'Test Client','total'=>100,'lines'=>[]]);
fixture('ae_consultations','legacy-con',['no'=>'CON-0001','seq'=>1,'date'=>'2026-11-27','clientId'=>'client1','staffIds'=>['doctor'],'status'=>'Complete']);
fixture('ae_appointments','legacy-appt',['no'=>'APT-0001','seq'=>1,'clientId'=>'client1','staffIds'=>['doctor'],'status'=>'Booked','date'=>'2026-12-02']);
fixture('dept_openings','spa_item1',['dept'=>'spa','itemId'=>'item1','qty'=>4]);

$dir=getenv('CF_TEST_UPLOADS')?:'/tmp/clinic-runtime/test-uploads';if(!is_dir($dir))mkdir($dir,0700,true);
foreach(['a'=>['main','branchadmin'],'b'=>['north','northpharmacy'],'c'=>['main','branchadmin']] as $letter=>$meta){
 $id=str_repeat($letter,32);file_put_contents($dir.'/'.$id.'.pdf','%PDF-1.4 test');
 fixture('file_meta',$id,['branchId'=>$meta[0],'ownerId'=>$meta[1]]);
}
fixture('ae_procedures','shared-procedure',['name'=>'Shared procedure','eduPdfs'=>[['id'=>str_repeat('c',32)]]]);

fixture('ph_moves','file-purchase',['type'=>'Purchase','branchId'=>'main','billFile'=>['id'=>str_repeat('a',32)],'lines'=>[]]);
