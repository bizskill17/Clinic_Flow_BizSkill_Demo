# HR

Open HR from All departments. The header branch selector controls every HR view and operation.

## Initial setup

1. Employee Code, Shift and Reporting Manager are not required in employee setup. New employees can check in without a shift; late status is not calculated without a shift. Existing shift history is retained.
2. Add Leave Types and their annual entitlement. Entitlements reset each calendar year; opening adjustments can be entered per employee and year.
3. Add Employees, linking existing branch-assigned user accounts. Choose joining date and weekly offs. An account can have an employee profile in each assigned branch.
4. In Settings > Branch Location, set each branch's latitude, longitude and allowed distance (200 metres by default). GPS is captured on every punch; a branch with no location set is not checked.
5. Add Holidays. Select one or multiple authorised branches in the holiday form.

## Access and workflow

Employees see their own attendance, leave, leave balance and monthly sheet. Main Admin and Branch Admin manage HR within authorised branches. Manager and department roles retain employee self-service only. Reporting manager is an employee detail; approval permission belongs to Main Admin and Branch Admin. An applicant cannot approve their own leave.

Check In/Out captures browser location and accuracy at the action, not continuous tracking. HTTPS and browser location permission are required. Every punch is accepted. It is compared with the location of the branch chosen at punch-in and marked At branch, Outside branch (with the distance) or Not checked. When the GPS error is too large to tell, it is marked Not checked (weak GPS). Server time in Asia/Kolkata is authoritative. One attendance record per employee, branch and day is allowed; overnight checkouts remain on the check-in date. Missing checkouts older than 48 hours need an Admin correction.

Leave supports full/half days, overlap prevention, approval/rejection remarks and applicant cancellation while pending. Holidays and weekly offs do not consume leave. Only approved leave reduces balance; approval rechecks available entitlement and working days. Approved day units are retained as the approval snapshot.

Monthly Sheet uses saved attendance and approved leave. Future dates and dates before joining are blank. Missing checkout is `?`; it is not silently counted as a full present day. Full-day attendance and leave conflicts are labelled for review. Exports are UTF-8 CSV files compatible with Excel. Corrections require a reason and retain before/after records, actor and time in history. GPS is not fabricated for manual corrections.

HR data uses private `hr_*` collections in the existing `docs` table with branch-qualified keys. No manual SQL migration is required. Generic collection endpoints cannot read or write these collections; dedicated HR actions enforce scope, identity, approval and validation. All HR writes are transactional.

Run `tests/run.sh` against a disposable `clinic_test_*` database for existing branch tests plus HR API and browser coverage.


## Approved HR upgrade roadmap (11/12/2026)

Status: approved for implementation; the checklist below describes target behavior, not released features.

### Phase 1 — Employees and permissions
- [ ] Retain existing Clinic Flow user ID/password authentication; no Google login or WordPress dependency.
- [ ] Keep branch selection, existing user accounts, employee IDs and historical records.
- [ ] Add designation master, existing department association, employee-specific scheduled in/out times, effective-dated weekly offs, monthly salary, CL opening balance and effective date.
- [ ] Add branch-scoped HR permission; HR cannot manage administrator accounts. Restrict salary data to authorised administrators on the server, not just in UI.

### Phase 2 — Attendance and breaks
- [ ] Add Punch In, Break Out, Break In and Punch Out with multiple breaks and server-side state validation. Prevent duplicate punches, overlapping breaks and checkout with open break.
- [ ] Capture GPS at each employee punch; retain existing accuracy and radius validation, outside-radius flag and IST server timestamps.
- [ ] Calculate net working minutes as elapsed time less completed breaks; show live duration, break detail and missing punches.
- [ ] Add configurable late/early thresholds and mandatory reasons when exceeded.
- [ ] Retain overnight duty, manual admin corrections and before/after audit records. Correct breaks without fabricating GPS.
- [ ] Add current-date HR punches for authorised non-admin employees, record actor and source, prevent historical editing by HR.

### Phase 3 — Leave and holidays
- [ ] Simplified leave form: from/to dates, reason and optional private PDF/image attachment (2 MB maximum); no separate leave type selection required.
- [ ] Pending approval, approve/reject, mandatory rejection remarks, applicant cancellation while pending; final decisions immutable and no self-approval for any role.
- [ ] Preserve branch holiday calendars, multi-branch holiday entry and effective-dated weekly off history; exclude nonworking days from leave units.

### Phase 4 — CL and monthly salary summary
- [ ] Replace new annual entitlement workflow with effective-dated monthly CL credits and monthly utilisation limit, opening balance, carry-forward and consistent usage ledger.
- [ ] Preserve legacy leave records and approved day-unit snapshots. Define migration cutover and reconcile balances before enabling salary calculations; do not silently convert historical annual entitlement to monthly credit.
- [ ] Calculate attendance and CL by elapsed eligible dates only, excluding dates before joining; count each date once. Flag missing checkout and attendance/leave conflicts for review.
- [ ] Report opening CL, credit, used, closing balance, present, absent, leave, holiday, weekly off, late, net hours and payable days. Apply eligible CL to approved leave and absence consistently within balance and monthly cap.
- [ ] Gross attendance-based salary = monthly salary / calendar days in month × payable days. No statutory payroll implied. Do not finalise unresolved attendance or future dates.

### Phase 5 — Screens, exports and verification
- [ ] Navigation: Dashboard; Attendance (Punch Attendance, Daily Attendance, Monthly Attendance Sheet); Leave (Apply Leave, Pending Leave Approval, Leave Records); Masters (Employees, Designations, Holidays, Branch Location); Settings (General, Attendance, Leave).
- [ ] Daily register: date range, employee, department, designation, status, punch times, breaks, net hours, remarks and location details.
- [ ] Monthly date-wise grid and summary; Excel/PDF exports, with salary visibility enforced for administrators.
- [ ] Update hr.js, hr.css, api/hr.php, index.html, HR documentation and API/browser tests.
- [ ] Test branch isolation, role restrictions, duplicate/concurrent punches, overnight attendance, multiple breaks, corrections, GPS failures, leave overlaps, self-approval, CL carry-forward and caps, joining dates, future dates, salary rounding, legacy records and mobile layout before release.

### Implementation progress

First functional increment: employee department/designation and scheduled timings, per-employee grace settings, multiple GPS break punches, net working duration, break details, no self-approval and mandatory rejection remarks. Existing login and branch scope retained. Remaining roadmap items are pending; full API/browser regression not yet executed.

## Incentives (16/12/2026)

Incentives are worked out live from Aesthetics invoices by `api/incentive.php`; nothing is stored per bill, so a cancelled invoice or session simply drops out of the report.

- Every Aesthetics invoice line has **Performed by** and **Referred by**. Consultation and session lines fall back to the staff recorded on the consultation or session when Performed by is left blank; several recorded staff share the line equally.
- **Consultation** lines (source consultation, or an item name containing "consultation") earn only the consultation rate, paid to whoever performed it (Doctor default 75%).
- Other lines: the performer earns the **Execution** rate (Doctor 5%, Therapist 3%), the person in Referred by earns the **Sale** rate (3% for every role by default). A setting decides whether the same person can earn both.
- Treatments **billed upfront** on a quotation earn Execution as each covered session is done, in that session's month, for the staff on the session.
- All rates are a flat % of the line amount before GST, after discount. Rates are per role, with optional per-branch overrides; a role with 0% gets nothing.
- HR › Incentives shows the monthly summary and bill lines with branch and staff filters and Excel export. Employees see only their own incentive. HR › Settings › Incentive Settings is Main Admin only; its "Add incentive to the Monthly Sheet" option adds Incentive and Total Payable columns to the Monthly Sheet for Main Admin.
- Client refunds are not linked to bill lines, so they do not change incentives.

## Salary slips (24/12/2026)

HR › Salary Slips (Main Admin only) turns the month into one slip per user. `api/salary.php` calculates and stores them in the `hr_salary` collection, which the generic record API cannot read.

- Everyone with a salary has a **draft** for each month automatically; it is stored only when extras are saved or it is finalised. A draft is recalculated from live attendance, casual leave, salary and incentives. Only the extras (bonus, advance, PF, ESI, professional tax, TDS, other) are stored.
- **Finalise** stores a locked copy and gives a number per branch (`CODE-SAL-0001`). It is allowed from the last day of the month, or from the user's Last Working Day.
- If attendance is changed later, the slip shows the difference at the salary printed on it. An unpaid slip can be **reopened** with a reason; for a paid slip the difference is **added to the next open slip**.
- The day rules exist twice and must stay the same: `hrSalDays()`/`hrSalClUsed()` in `api/salary.php` and `dayData()`/`monthlySummary()`/`clLedger()` in `hr.js`.
- A day with a punch-in but no punch-out is a paid day. A day worked during approved leave counts as present.
- Leave applied without a leave type (the form has none) uses the casual leave balance.
- Users with Attendance Applicable = No get every day of the month between Joining Date and Last Working Day.
- Marking a slip as paid does not create an expense.
