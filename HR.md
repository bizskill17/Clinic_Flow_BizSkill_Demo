# HR

Open HR from All departments. The header branch selector controls every HR view and operation.

## Initial setup

1. Employee Code, Shift and Reporting Manager are not required in employee setup. New employees can check in without a shift; late status is not calculated without a shift. Existing shift history is retained.
2. Add Leave Types and their annual entitlement. Entitlements reset each calendar year; opening adjustments can be entered per employee and year.
3. Add Employees, linking existing branch-assigned user accounts. Choose joining date and weekly offs. An account can have an employee profile in each assigned branch.
4. Configure Branch Location with latitude, longitude and radius. GPS is still captured when the branch location is not configured; distance/radius checks begin after configuration.
5. Add Holidays. Select one or multiple authorised branches in the holiday form.

## Access and workflow

Employees see their own attendance, leave, leave balance and monthly sheet. Main Admin and Branch Admin manage HR within authorised branches. Manager and department roles retain employee self-service only. Reporting manager is an employee detail; approval permission belongs to Main Admin and Branch Admin. An applicant cannot approve their own leave.

Check In/Out captures browser location and accuracy at the action, not continuous tracking. HTTPS and browser location permission are required. Accuracy worse than 200 metres is rejected. Outside-radius records are accepted and flagged. Server time in Asia/Kolkata is authoritative. One attendance record per employee, branch and day is allowed; overnight checkouts remain on the check-in date. Missing checkouts older than 48 hours need an Admin correction.

Leave supports full/half days, overlap prevention, approval/rejection remarks and applicant cancellation while pending. Holidays and weekly offs do not consume leave. Only approved leave reduces balance; approval rechecks available entitlement and working days. Approved day units are retained as the approval snapshot.

Monthly Sheet uses saved attendance and approved leave. Future dates and dates before joining are blank. Missing checkout is `?`; it is not silently counted as a full present day. Full-day attendance and leave conflicts are labelled for review. Exports are UTF-8 CSV files compatible with Excel. Corrections require a reason and retain before/after records, actor and time in history. GPS is not fabricated for manual corrections.

HR data uses private `hr_*` collections in the existing `docs` table with branch-qualified keys. No manual SQL migration is required. Generic collection endpoints cannot read or write these collections; dedicated HR actions enforce scope, identity, approval and validation. All HR writes are transactional.

Run `tests/run.sh` against a disposable `clinic_test_*` database for existing branch tests plus HR API and browser coverage.
