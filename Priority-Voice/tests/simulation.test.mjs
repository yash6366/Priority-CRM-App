import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync('client/app.js','utf8').replace(/boot\(\);\s*$/,'');
function sandbox(){
 const node={addEventListener(){}};
 const c=vm.createContext({document:{getElementById(){return node},addEventListener(){}},window:{},console,crypto});
 vm.runInContext(src,c);
 return code=>vm.runInContext(code,c);
}
test('legacy seed and multilingual script',()=>{const run=sandbox();assert.equal(run('ws().name'),'Priority Ads Agency');run('outcome(current(),current().leads[0])');assert.equal(run('current().leads[0].state'),'hot');assert.equal(run('current().logs[0].lang'),'Kannada');assert.ok(run('current().logs[0].turns[0].includes("Kavya")'));});
test('skip no consent, retry, opt-out suppression stay in workspace',()=>{const run=sandbox();run('outcome(current(),current().leads[7])');assert.equal(run('current().leads[7].state'),'skip');assert.equal(run('current().logs[0].called'),false);run('outcome(current(),current().leads[4])');assert.equal(run('current().leads[4].state'),'retry');run('outcome(current(),current().leads[4])');assert.equal(run('current().leads[4].state'),'miss');run('outcome(current(),current().leads[5])');run('current().leads.push(sample("Kiran M",0,"hot"));outcome(current(),current().leads.at(-1))');assert.equal(run('current().logs.at(-1).called'),false);run('store.current=1');assert.equal(run('ws().blocked.length'),0);});
test('campaign and agent forms render for seed',()=>{const run=sandbox();assert.match(run('summary()'),/Meta Ads enquiries/);assert.match(run('page="agents";body()'),/Kavya/);assert.match(run('page="people";body()'),/Contact directory/);assert.match(run('page="billing";body()'),/Client billing ledger/);});
