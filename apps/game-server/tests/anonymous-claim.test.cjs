const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { fakeD1, migratedDatabase } = require('./support/fake-d1.cjs');
const originalLoad = Module._load;
Module._load = function(id, ...args) {
  if (id === 'cloudflare:workers') return { DurableObject: class { constructor(ctx, env) { this.ctx=ctx;this.env=env; } } };
  return originalLoad.call(this,id,...args);
};
let DeviceManager;
try { ({DeviceManager}=require('../src/durable-objects/device-manager.ts')); } finally { Module._load=originalLoad; }
const one='anon_00000000-0000-4000-8000-000000000001', two='anon_00000000-0000-4000-8000-000000000002';
const request=(teamId,takeover=false,expectedOccupantId=null,expectedAssignmentVersion=null,requestId=crypto.randomUUID())=>({
  requestId, type:'AR_TEAM_CLAIM_REQUESTED',payload:{teamId,takeover,expectedOccupantId,expectedAssignmentVersion}
});
function fixture() {
 const db=migratedDatabase();
 db.exec("INSERT INTO game_sessions VALUES ('session-1', NULL, NULL, '2099-01-01T00:00:00Z', 'now', 'now');");
 db.exec("INSERT INTO session_teams VALUES ('session-1','A','now'),('session-1','B','now');");
 const values=new Map([['current_switch_id','switch-1'],['switch:switch-1',{switchId:'switch-1',requestId:'old',requestHash:'old',targetSessionId:'session-1',createdAt:'now',devices:[],completedAt:'now',replacedAt:null}]]);
 let failSwitch=false;
 const storage={get:async k=>structuredClone(values.get(k)),put:async(k,v)=>{if(failSwitch && k==='switch:switch-1'){failSwitch=false;throw Error('injected storage failure');} if(typeof k==='object')for(const [a,b] of Object.entries(k))values.set(a,structuredClone(b));else values.set(k,structuredClone(v));},delete:async k=>values.delete(k)};
 storage.transaction=async fn=>fn(storage);
 const closed=[]; const dbApi=fakeD1(db);
 const env={game_server_db:dbApi,GAME_STATE:{getByName:()=>({getState:async()=>({status:'WAITING'}),closeDeviceAssignments:async assignments=>closed.push(...assignments)})}};
 const manager=new DeviceManager({storage,getWebSockets:()=>[]},env);
 return { db,dbApi,manager,values,closed,failSwitch:()=>{failSwitch=true;} };
}
test('claim collision, explicit takeover and delayed recovery preserve assignments and idempotency',async()=>{
 const f=fixture();try {
  const a=await f.manager.claimTeamLocked(one,request('A'));assert.equal(a.payload.status,'CLAIMED');assert.equal(a.payload.assignmentVersion,1);
  const b=await f.manager.claimTeamLocked(two,request('A'));assert.equal(b.payload.status,'TEAM_IN_USE');assert.equal(b.payload.occupantId,one);
  const takeover=request('A',true,one,1);f.failSwitch();
  await assert.rejects(f.manager.claimTeamLocked(two,takeover),/injected storage failure/);
  assert.ok(f.values.has('pending_anonymous_claim'));
  const retried=await f.manager.claimTeamLocked(two,takeover);assert.equal(retried.payload.status,'CLAIMED');
  assert.equal(f.values.has('pending_anonymous_claim'),false);
  assert.equal(f.values.get('switch:switch-1').devices[0].clientId,two);
  assert.deepEqual(f.closed,[{clientId:one,assignmentVersion:1,switchId:'switch-1'}]);
  const again=await f.manager.claimTeamLocked(two,takeover);assert.equal(again.payload.status,'CLAIMED');assert.equal(again.payload.assignmentVersion,1);
  const reused=await f.manager.claimTeamLocked(two,request('B',false,null,null,takeover.requestId));assert.equal(reused.payload.status,'STALE');
 } finally {f.db.close();}
});
test('CAS must not revoke a device which Staff moved after the takeover confirmation',async()=>{
 const f=fixture();try {
  await f.manager.claimTeamLocked(one,request('A'));
  const oldBatch=f.dbApi.batch;let raced=false;
  f.dbApi.batch=async statements=>{if(!raced){raced=true;f.db.prepare("UPDATE managed_devices SET team_slot='B', assigned_team_id='B', assignment_version=assignment_version+1 WHERE client_id=?").run(one);}return oldBatch(statements);};
  const result=await f.manager.claimTeamLocked(two,request('A',true,one,1));assert.equal(result.payload.status,'STALE');
  const row=f.db.prepare('SELECT team_slot,revoked_at FROM managed_devices WHERE client_id=?').get(one);
  assert.equal(row.team_slot,'B');assert.equal(row.revoked_at,null);
  assert.equal(f.db.prepare('SELECT client_id FROM managed_devices WHERE client_id=?').get(two),undefined);
 }finally{f.db.close();}
});
test('a device can reserve a team before a session and retry without incrementing the version',async()=>{
 const f=fixture();try {
  f.values.delete('current_switch_id');
  const req=request('A');
  const first=await f.manager.claimTeamLocked(one,req);
  assert.equal(first.payload.status,'CLAIMED');assert.equal(first.payload.sessionId,null);assert.equal(first.payload.assignmentVersion,1);
  const again=await f.manager.claimTeamLocked(one,req);
  assert.equal(again.payload.status,'CLAIMED');assert.equal(again.payload.assignmentVersion,1);
  const row=f.db.prepare('SELECT assigned_session_id,team_slot FROM managed_devices WHERE client_id=?').get(one);
  assert.equal(row.assigned_session_id,null);assert.equal(row.team_slot,'A');
 }finally{f.db.close();}
});
