const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('hr.js', 'utf8');
const ledger = source.slice(source.indexOf('function clLedger('), source.indexOf('function monthlySummary(){'));
const state = {today: '2026-12-11'};
const policy = {clEffective: '2026-10-01', clCredit: 1, clLimit: 2};
const employee = {userId: 'u', joining: '2026-10-01', clHistory: [{effectiveFrom: '2026-10-01', opening: 2}]};
const leaves = [{userId: 'u', status: 'Approved', typeId: 'casual', dayUnits: {
  '2026-10-05': 1, '2026-11-03': 1, '2026-11-04': 1, '2026-12-05': 1
}}];
const attendance = [];
const context = {state, find: () => policy, list: key => ({types: [{id: 'casual', name: 'Casual Leave'}], leaves, attendance})[key]};
vm.createContext(context);
vm.runInContext(ledger + 'this.calculate = clLedger', context);
const calculate = month => JSON.parse(JSON.stringify(context.calculate(employee, month)));

assert.deepEqual(calculate('2026-12'), {opening: 1, credit: 1, used: 1, pending: 1, uncovered: 0});
assert.equal(calculate('2026-11').used, 2);
assert.equal(context.calculate({...employee, clHistory: []}, '2026-12'), null);
attendance.push({userId: 'u', date: '2026-12-05', inAt: 'x', outAt: 'y'});
assert.equal(calculate('2026-12').used, 0);
attendance.pop();
policy.clLimit = .5;
assert.equal(calculate('2026-10').used, .5);
policy.clLimit = 2;
policy.clEffective = '2026-12-01';
assert.equal(context.calculate(employee, '2026-11'), null);
assert.equal(calculate('2026-12').opening, 2);
leaves.push({userId: 'u', status: 'Approved', typeId: '', dayUnits: {'2026-12-09': 1}}, {userId: 'u', status: 'Approved', typeId: 'sick', dayUnits: {'2026-12-10': 1}});
assert.equal(calculate('2026-12').used, 2);
employee.leaving = '2026-12-08';
assert.equal(calculate('2026-12').used, 1);
console.log('CL ledger checks passed');
