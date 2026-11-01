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
const one='anon_00000000-0000-4000-8000-000000000001', two='anon_00000000-0000-4000-8000-000000000002', three='anon_00000000-0000-4000-8000-000000000003';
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
 const env={game_server_db:dbApi,GAME_STATE:{getByName:()=>({getState:async()=>({status:'WAITING'}),closeDeviceAssignments:async assignments=>closed.push(...assignments),closeDeviceSockets:async()=>{}})}};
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
test('a superseding Staff revocation during D1-to-DO recovery clears stale switch and old connection',async()=>{
 const f=fixture();try {
  await f.manager.claimTeamLocked(one,request('A'));
  f.failSwitch();
  await assert.rejects(f.manager.claimTeamLocked(two,request('A',true,one,1)),/injected storage failure/);
  f.db.prepare("UPDATE managed_devices SET revoked_at='superseded' WHERE client_id=?").run(two);
  await f.manager.recoverPendingClaim();
  assert.equal(f.values.has('pending_anonymous_claim'),false);
  assert.equal(f.values.get('switch:switch-1').devices.length,0);
  assert.deepEqual(f.closed,[{clientId:one,assignmentVersion:1,switchId:'switch-1'}]);
 }finally{f.db.close();}
});
test('legacy Staff revocation cannot interleave after recovery reads the D1 claim',async()=>{
 const f=fixture();try {
  await f.manager.claimTeamLocked(one,request('A'));
  f.failSwitch();
  await assert.rejects(f.manager.claimTeamLocked(two,request('A',true,one,1)),/injected storage failure/);
  const storage=f.manager.ctx.storage, original=storage.transaction;
  let enter,release; const entered=new Promise(r=>enter=r), hold=new Promise(r=>release=r); let paused=false;
  storage.transaction=async fn=>{if(!paused){paused=true;enter();await hold;}return original(fn);};
  const recovery=f.manager.getSessionManagement();
  await entered;
  const revoke=f.manager.revokeLegacyArDevice(two);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.db.prepare('SELECT revoked_at FROM managed_devices WHERE client_id=?').get(two).revoked_at,null);
  release();await recovery;assert.equal(await revoke,true);
  assert.ok(f.db.prepare('SELECT revoked_at FROM managed_devices WHERE client_id=?').get(two).revoked_at);
  assert.equal(f.values.has('pending_anonymous_claim'),false);
  assert.equal(f.values.get('switch:switch-1').devices.some(d=>d.clientId===two && d.assigned),false);
 }finally{f.db.close();}
});
test('a D1 write bypassing the manager during recovery reproduces the stale-switch hazard',async()=>{
 const f=fixture();try {
  await f.manager.claimTeamLocked(one,request('A'));
  f.failSwitch();
  await assert.rejects(f.manager.claimTeamLocked(two,request('A',true,one,1)),/injected storage failure/);
  const storage=f.manager.ctx.storage, original=storage.transaction;
  let entered=false;
  storage.transaction=async fn=>{
   if(!entered){entered=true;f.db.prepare("UPDATE managed_devices SET revoked_at='race' WHERE client_id=?").run(two);}
   return original(fn);
  };
  await f.manager.recoverPendingClaim();
  assert.ok(f.db.prepare('SELECT revoked_at FROM managed_devices WHERE client_id=?').get(two).revoked_at);
  assert.equal(f.values.get('switch:switch-1').devices.some(d=>d.clientId===two && d.assigned),true,
   'shows why every Staff writer must use the manager lock');
 }finally{f.db.close();}
});
test('legacy Staff registration waits for recovery and leaves its replacement authoritative',async()=>{
 const f=fixture();try {
  await f.manager.claimTeamLocked(one,request('A'));
  f.failSwitch();
  await assert.rejects(f.manager.claimTeamLocked(two,request('A',true,one,1)),/injected storage failure/);
  const storage=f.manager.ctx.storage, original=storage.transaction;
  let enter,release; const entered=new Promise(r=>enter=r), hold=new Promise(r=>release=r); let paused=false;
  storage.transaction=async fn=>{if(!paused){paused=true;enter();await hold;}return original(fn);};
  const recovery=f.manager.getSessionManagement(); await entered;
  const registration=f.manager.registerLegacyArDevice('legacy-new','A');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.db.prepare('SELECT client_id FROM managed_devices WHERE client_id=?').get('legacy-new'),undefined);
  release();await recovery;const result=await registration;
  assert.ok(result.credential);assert.deepEqual(result.revokedClientIds,[two]);
  assert.ok(f.db.prepare('SELECT revoked_at FROM managed_devices WHERE client_id=?').get(two).revoked_at);
  assert.equal(f.values.get('switch:switch-1').devices.some(d=>d.clientId===two && d.assigned),false);
 }finally{f.db.close();}
});
test('GameState reads and QR reports never wait for the DeviceManager switch lock',async()=>{
 const f=fixture();try {
  f.manager.switchLock=new Promise(()=>{});
  const deadline=()=>new Promise((_,reject)=>setTimeout(()=>reject(Error('cyclic lock wait')),1000));
  const current=await Promise.race([f.manager.getSwitch('current'),deadline()]);assert.equal(current.switchId,'switch-1');
  f.values.set('pending_anonymous_claim',{});
  assert.equal(await Promise.race([f.manager.getSwitch('current'),deadline()]),null);
  assert.equal(await Promise.race([f.manager.updateCurrentDevice({clientId:one,sessionId:'session-1',teamId:'A',switchId:'switch-1',assignmentVersion:1},x=>x),deadline()]),false);
 }finally{f.db.close();}
});
test('an old management socket cannot claim after waiting behind a newer assignment',async()=>{
 const f=fixture();try {
  let unlock;f.manager.switchLock=new Promise(resolve=>{unlock=resolve;});
  const attachment={clientId:one,anonymous:true,credentialHash:'a'.repeat(64),assignmentVersion:0};
  const socket={readyState:1,deserializeAttachment:()=>attachment,serializeAttachment(){},send(){},close(){this.readyState=3;}};
  const pending=f.manager.handleTeamClaim(socket,attachment,request('A'));
  socket.readyState=3;unlock();await pending;
  assert.equal(f.db.prepare('SELECT client_id FROM managed_devices WHERE client_id=?').get(one),undefined);
 }finally{f.db.close();}
});
test('a queued claim with an older socket assignment generation is ignored',async()=>{
 const f=fixture();try {
  let unlock;f.manager.switchLock=new Promise(resolve=>{unlock=resolve;});
  const captured={clientId:one,anonymous:true,credentialHash:'a'.repeat(64),assignmentVersion:0};
  let current=captured;
  const socket={readyState:1,deserializeAttachment:()=>current,serializeAttachment(v){current=v;},send(){},close(){this.readyState=3;}};
  const pending=f.manager.handleTeamClaim(socket,captured,request('A'));
  current={...current,assignmentVersion:1};unlock();await pending;
  assert.equal(f.db.prepare('SELECT client_id FROM managed_devices WHERE client_id=?').get(one),undefined);
 }finally{f.db.close();}
});
test('concurrent anonymous HELLOs for one ID leave only the newer management socket live',async()=>{
 const f=fixture();try {
  const sockets=[];f.manager.ctx.getWebSockets=()=>sockets;
  function makeSocket(){const s={readyState:1,attachment:{clientId:null,helloDeadline:Date.now()+10000},deserializeAttachment(){return this.attachment;},serializeAttachment(v){this.attachment=v;},send(){},close(){this.readyState=3;}};sockets.push(s);return s;}
  const a=makeSocket(),b=makeSocket();
  const hello={requestId:crypto.randomUUID(),type:'CLIENT_HELLO',payload:{role:'AR',clientId:one,clientVersion:'test',deviceToken:''}};
  await Promise.all([f.manager.handleHello(a,hello),f.manager.handleHello(b,hello)]);
  assert.equal(sockets.filter(socket=>socket.readyState===1).length,1);
 }finally{f.db.close();}
});
test('an unrelated team reconnecting during interrupted claim keeps its game connection after recovery',async()=>{
 const f=fixture();try {
  await f.manager.claimTeamLocked(one,request('A'));
  await f.manager.claimTeamLocked(two,request('B'));
  f.failSwitch();
  await assert.rejects(f.manager.claimTeamLocked(three,request('A',true,one,1)),/injected storage failure/);
  await f.manager.gameConnectionOpened({clientId:two,sessionId:'session-1',teamId:'B',switchId:'switch-1',assignmentVersion:1,connectionId:'b-reconnected'});
  await f.manager.recoverPendingClaim();
  const teamB=f.values.get('switch:switch-1').devices.find(device=>device.teamId==='B');
  assert.equal(teamB.gameConnection.connectionId,'b-reconnected');
 }finally{f.db.close();}
});
test('if a pending claim aborts, matching old-owner OPEN/CLOSE notices survive',async()=>{
 const f=fixture();try {
  await f.manager.claimTeamLocked(one,request('A'));
  f.values.set('pending_anonymous_claim',{teamId:'A',clientId:two,prior:null,victim:null});
  const notice={clientId:one,sessionId:'session-1',teamId:'A',switchId:'switch-1',assignmentVersion:1,connectionId:'a-reconnected'};
  await f.manager.gameConnectionOpened(notice);
  assert.equal(f.values.get('switch:switch-1').devices[0].gameConnection.connectionId,'a-reconnected');
  assert.equal((await f.manager.authorizeQrIssue(notice)).ok,false,'QR must wait for stable claim');
  await f.manager.gameConnectionClosed(notice);
  assert.equal(f.values.get('switch:switch-1').devices[0].gameConnection,null);
  f.values.delete('pending_anonymous_claim');
 }finally{f.db.close();}
});
