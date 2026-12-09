import assert from "node:assert/strict";
import test from "node:test";
import { impactRequest } from "./impact-http";

const endpoint="https://qascade.example/api/change-impact/one/run";
test("impact mutations reject cross-origin and malformed/non-object payloads",async()=>{
 await assert.rejects(()=>impactRequest(new Request(endpoint,{method:"POST",headers:{origin:"https://attacker.example"},body:"{}"})),/Cross-origin/);
 for(const body of ["not json","null","[]","42"])await assert.rejects(()=>impactRequest(new Request(endpoint,{method:"POST",body})),/JSON|object/);
});
test("multipart impact payloads retain approved ids and exact fixture bytes",async()=>{
 const data=new FormData();data.set("payload",JSON.stringify({selectedIds:["CI-001"],compare:true}));data.append("fixtures",new File(["expected report\n"],"report.txt"));
 const result=await impactRequest(new Request(endpoint,{method:"POST",body:data}));
 assert.deepEqual(result.input,{selectedIds:["CI-001"],compare:true});
 assert.equal(result.fixtures[0].name,"report.txt");
 assert.equal(result.fixtures[0].data.toString(),"expected report\n");
});
test("fixture count, hidden names and size limits fail rather than dropping files",async()=>{
 const requests:FormData[]=[];
 const tooMany=new FormData();tooMany.set("payload","{}");for(let index=0;index<6;index++)tooMany.append("fixtures",new File(["x"],`${index}.txt`));requests.push(tooMany);
 const hidden=new FormData();hidden.set("payload","{}");hidden.append("fixtures",new File(["x"],".secret"));requests.push(hidden);
 const oversized=new FormData();oversized.set("payload","{}");oversized.append("fixtures",new File([new Uint8Array(10*1024*1024+1)],"large.txt"));requests.push(oversized);
 for(const data of requests)await assert.rejects(()=>impactRequest(new Request(endpoint,{method:"POST",body:data})),/at most|plain file/);
});
