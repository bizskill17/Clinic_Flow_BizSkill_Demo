#!/usr/bin/env bash
# Requires PHP with PDO MySQL/mbstring/fileinfo, Python 3, Node and Playwright.
# CF_TEST_DSN must name an existing disposable clinic_test_ database (root, no password).
set -euo pipefail
: "${CF_TEST_DSN:?Set CF_TEST_DSN to an isolated clinic_test_ database}"
SITE=$(mktemp -d)
export CF_TEST_UPLOADS="$SITE/uploads"
mkdir -p "$SITE/api" "$SITE/sessions" "$CF_TEST_UPLOADS"
cp api/*.php "$SITE/api/"
cp index.html hr.js hr.css select-search.js "$SITE/"
cat > "$SITE/router.php" <<'PHP'
<?php
$path=parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if(preg_match('~^/(?:login|(?:hr|aesthetics|pharmacy|spa|accounts|organization)(?:/[a-z0-9-]+)?)/?$~D', $path)){header('Content-Type: text/html; charset=utf-8');readfile(__DIR__.'/index.html');return true;}
return false;
PHP
php -l api/hr.php
php -l api/salary.php
node --check hr.js
node tests/hr_cl.cjs
php -l api/index.php
php -l api/branches.php
python3 - "$SITE" <<'PY'
import re,sys,subprocess
from pathlib import Path
for i,script in enumerate(re.findall(r'<script(?:\s[^>]*)?>([\s\S]*?)</script>',Path('index.html').read_text())):
 if not script.strip():continue
 p=Path(sys.argv[1])/('script-'+str(i)+'.js');p.write_text(script);subprocess.run(['node','--check',str(p)],check=True)
PY
php -r '
$d=[];foreach(explode(";",substr(getenv("CF_TEST_DSN"),6)) as $part){$kv=explode("=",$part,2);if(count($kv)===2)$d[$kv[0]]=$kv[1];}
if(!str_starts_with($d["dbname"]??"","clinic_test_"))exit(1);
$c=["host"=>($d["host"]??"127.0.0.1").";port=".($d["port"]??3306),"name"=>$d["dbname"],"user"=>"root","pass"=>"","uploads"=>getenv("CF_TEST_UPLOADS")];
file_put_contents($argv[1]."/api/config.php","<?php return ".var_export($c,true).";");' "$SITE"
php tests/seed.php
PHP_CLI_SERVER_WORKERS=4 php -d session.save_path="$SITE/sessions" -S 127.0.0.1:8099 -t "$SITE" "$SITE/router.php" > "$SITE/php.log" 2>&1 &
PHPID=$!
trap 'kill "$PHPID" 2>/dev/null || true; rm -rf "$SITE"' EXIT
python3 - <<'PY'
import socket,time
for _ in range(50):
 try:s=socket.create_connection(('127.0.0.1',8099),1);s.close();break
 except OSError:time.sleep(.1)
else:raise RuntimeError('Test API did not start')
PY
python3 tests/branches_http.py
python3 tests/hr_http.py
python3 tests/missed_checkout_http.py
python3 tests/branch_location_http.py
node tests/branches_browser.cjs
node tests/hr_browser.cjs
node tests/import_browser.cjs
node tests/cheque_browser.cjs
python3 tests/incentive_http.py
python3 tests/salary_http.py
node tests/salary_browser.cjs
node tests/payment_speed_browser.cjs
node tests/table_drag_browser.cjs
node tests/csv_names_browser.cjs
node tests/emi_browser.cjs
node tests/transfers_browser.cjs
node tests/purchase_free_disc_browser.cjs
node tests/row_clear_browser.cjs
node tests/select_search_browser.cjs
node tests/daily_report_browser.cjs
node tests/save_error_browser.cjs
node tests/returns_browser.cjs
node tests/con_fees_browser.cjs
node tests/also_doctor_browser.cjs
node tests/con_followup_browser.cjs
node tests/proc_delete_cancelled_browser.cjs
node tests/dose_optional_browser.cjs
node tests/org_reports_browser.cjs
node tests/accounts_browser.cjs
node tests/action_left_browser.cjs
node tests/appt_bill_browser.cjs
node tests/any_branch_doctor_browser.cjs
node tests/branch_location_browser.cjs
node tests/bank_ledger_browser.cjs
