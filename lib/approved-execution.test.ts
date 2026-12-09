import assert from "node:assert/strict";
import test from "node:test";
import { planApprovedWorkers } from "./approved-execution";
const cases = Array.from({length:40}, (_,index)=>({id:`CI-${String(index+1).padStart(3,"0")}`,title:`Assertion ${index+1}`}));

test("approved checks retain exact IDs and assertions once across bounded independent workers",()=>{
 const workers=planApprovedWorkers({kind:"change-impact",sourceId:"impact",tests:cases},3,false);
 assert.ok(workers.length <= 3);
 const assigned=workers.flatMap(worker=>worker.testCases);
 assert.deepEqual(assigned.map(item=>item.id),cases.map(item=>item.id));
 assert.deepEqual(assigned.map(item=>item.title),cases.map(item=>`[${item.id}] ${item.title}`));
 assert.ok(assigned.every(item=>item.status==="pending"));
});
test("a supplied account is isolated to one owning worker; narrow plans do not force staffing",()=>{
 assert.equal(planApprovedWorkers({kind:"change-impact",sourceId:"impact",tests:cases},8,true).length,1);
 assert.equal(planApprovedWorkers({kind:"change-impact",sourceId:"impact",tests:cases.slice(0,2)},8,false).length,1);
 assert.equal(planApprovedWorkers({kind:"change-impact",sourceId:"impact",tests:cases},1,false).length,1);
});
test("invalid or duplicate fixed plans fail rather than silently losing selected assertions",()=>{
 for(const value of [[],[cases[0],cases[0]],[{id:"invalid/id",title:"Assertion"}],[{id:"CI-001",title:" "}],Array.from({length:41},(_,index)=>({id:`CI-${String(index+1).padStart(3,"0")}`,title:"Assertion"}))]) assert.throws(()=>planApprovedWorkers({kind:"change-impact",sourceId:"impact",tests:value},4,false),/invalid/);
});

test("regression assertions use stable suite IDs without introducing impact-specific identities",()=>{
 const definitions=[{id:"RS-012345abcdef",title:"Checkout rejects expired discounts"}];
 const workers=planApprovedWorkers({kind:"regression-suite",sourceId:"suite",tests:definitions},4,false);
 assert.equal(workers[0].testCases[0].id,definitions[0].id);
 assert.equal(workers[0].testCases[0].title,`[${definitions[0].id}] ${definitions[0].title}`);
});

test("discovered scenarios validate the reviewed identity and assertion without replanning", () => {
 const definitions = [{ id: "SC-012345abcdef", title: "The selected tab remains selected after reload" }];
 const workers = planApprovedWorkers({ kind: "scenario-discovery", sourceId: "discovery", tests: definitions }, 4, true);
 assert.equal(workers.length, 1);
 assert.equal(workers[0].testCases[0].id, definitions[0].id);
 assert.equal(workers[0].testCases[0].title, `[${definitions[0].id}] ${definitions[0].title}`);
 assert.equal(workers[0].testCases[0].status, "pending");
});
