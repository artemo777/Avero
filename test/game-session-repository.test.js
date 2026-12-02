import test from "node:test";
import assert from "node:assert/strict";
import { createGameSession, getActiveGameSession, completeGameSession, expireGameSessions, claimGameSession, settleGameSessionReward } from "../src/db/game-session-repository.js";

function fakePrisma(){
 const calls=[];
 const gameSession={
  create:async(args)=>{calls.push(["create",args]);return args.data;},
  findFirst:async(args)=>{calls.push(["findFirst",args]);return {id:args.where.id};},
  updateMany:async(args)=>{calls.push(["updateMany",args]);return {count:1};}
 };
 const prisma={calls,gameSession,$transaction:async(fn)=>fn(prisma)};
 return prisma;
}
test("creation supersedes existing active sessions of same game",async()=>{
 const p=fakePrisma(),now=new Date("2026-01-01T00:00:00Z");
 const s=await createGameSession(p,"g","u","fishing",{stage:1},{now,expiresInMs:5000});
 assert.equal(s.guildId,"g");assert.equal(s.userId,"u");assert.equal(s.gameId,"fishing");assert.equal(s.expiresAt.getTime(),now.getTime()+5000);
 assert.equal(p.calls[0][0],"updateMany");assert.equal(p.calls[0][1].where.status,"active");assert.ok(p.calls[0][1].where.expiresAt.lte);
 assert.equal(p.calls[1][0],"updateMany");assert.equal(p.calls[1][1].where.gameId,"fishing");
 assert.equal(p.calls[2][0],"create");
 await assert.rejects(()=>createGameSession(p,"g","u","Bad Game",{}),TypeError);
});
test("lookup is scoped to owner and expiry",async()=>{
 const p=fakePrisma();const now=new Date();
 await getActiveGameSession(p,"g","u","s",now);
 const q=p.calls[0][1].where;assert.equal(q.guildId,"g");assert.equal(q.userId,"u");assert.equal(q.status,"active");assert.ok(q.expiresAt.gt);
});
test("claim is an atomic conditional transition",async()=>{
 const p=fakePrisma(),now=new Date();
 const result=await claimGameSession(p,"g","u","s",{now});
 assert.equal(result.count,1);const q=p.calls[0][1].where;
 assert.equal(q.status,"active");assert.equal(q.userId,"u");assert.equal(q.id,"s");assert.ok(q.expiresAt.gt);
 assert.equal(p.calls[0][1].data.status,"claimed");
});
test("completion and expiry operate on eligible active sessions",async()=>{
 const p=fakePrisma(),now=new Date();
 await completeGameSession(p,"g","u","s",{now});
 assert.equal(p.calls[0][1].where.status,"active");assert.equal(p.calls[0][1].where.userId,"u");assert.equal(p.calls[0][1].data.status,"completed");
 await expireGameSessions(p,now);
 assert.equal(p.calls[1][1].where.status,"active");assert.equal(p.calls[1][1].where.expiresAt.lte,now);
});

function fixture({ sessionClaim = 1, accountClaim = 1 } = {}) {
 const calls=[];
 const tx={
  currencyAccount:{
   upsert:async(args)=>calls.push(["upsert",args]),
   updateMany:async(args)=>{calls.push(["accountUpdate",args]);return {count:accountClaim};},
   findUnique:async(args)=>({balance:42,...args.where})
  },
  gameSession:{updateMany:async(args)=>{calls.push(["sessionUpdate",args]);return {count:sessionClaim};}},
  currencyTransaction:{create:async(args)=>calls.push(["ledger",args])}
 };
 return {calls,prisma:{$transaction:async(fn)=>fn(tx)}};
}
test("settlement atomically claims session, cooldown and ledger reward",async()=>{
 const f=fixture(),now=new Date("2026-11-19T12:00:00Z");
 const result=await settleGameSessionReward(f.prisma,"g","u","s",25,{type:"fishing_reward",now});
 assert.equal(result.awarded,true);assert.equal(result.amount,25);
 assert.equal(f.calls.filter(x=>x[0]==="sessionUpdate").length,1);
 assert.equal(f.calls[2][1].data.balance.increment,25);
 assert.equal(f.calls[3][1].data.amount,25);assert.equal(f.calls[3][1].data.type,"fishing_reward");
});
test("settlement rejects a session that cannot be claimed",async()=>{
 const f=fixture({sessionClaim:0});
 const result=await settleGameSessionReward(f.prisma,"g","u","s",25);
 assert.deepEqual(result,{awarded:false,reason:"session_unavailable"});
 assert.equal(f.calls.some(x=>x[0]==="ledger"),false);
 assert.equal(f.calls.some(x=>x[0]==="accountUpdate"),false);
});
test("cooldown denial doesn't produce a ledger reward",async()=>{
 const f=fixture({accountClaim:0});
 const result=await settleGameSessionReward(f.prisma,"g","u","s",25);
 assert.deepEqual(result,{awarded:false,reason:"cooldown"});
 assert.equal(f.calls.some(x=>x[0]==="ledger"),false);
 const resets=f.calls.filter(x=>x[0]==="sessionUpdate");
 assert.equal(resets.length,2);assert.equal(resets[1][1].data.status,"active");
});
test("invalid reward amount/type/cooldown are rejected",async()=>{
 const f=fixture();
 await assert.rejects(()=>settleGameSessionReward(f.prisma,"g","u","s",0),TypeError);
 await assert.rejects(()=>settleGameSessionReward(f.prisma,"g","u","s",1,{type:"Bad Type"}),TypeError);
 await assert.rejects(()=>settleGameSessionReward(f.prisma,"g","u","s",1,{cooldownMs:0}),TypeError);
 await assert.rejects(()=>settleGameSessionReward(f.prisma,"g","u","s",1,{now:new Date("2026-11-19T12:00:00Z"),cooldownMs:Number.MAX_SAFE_INTEGER}),TypeError);
});

test("settlement writes account and ledger to the global wallet scope",async()=>{
 const f=fixture(),now=new Date("2026-11-19T12:00:00Z");
 await settleGameSessionReward(f.prisma,"server-a","member","session-a",10,{now});
 await settleGameSessionReward(f.prisma,"server-b","member","session-b",10,{now});
 const upserts=f.calls.filter(x=>x[0]==="upsert");
 const updates=f.calls.filter(x=>x[0]==="accountUpdate");
 const ledgers=f.calls.filter(x=>x[0]==="ledger");
 assert.equal(upserts.length,2);assert.equal(updates.length,2);assert.equal(ledgers.length,2);
 for(const call of [...upserts,...updates,...ledgers]){
  const args=call[1];
  const key=call[0]==="upsert"?(args.where?.guildId_userId??args.create):call[0]==="ledger"?args.data:args.where;
  assert.equal(key.guildId,"__avero_global__");assert.equal(key.userId,"member");
 }
 const sessionCalls=f.calls.filter(x=>x[0]==="sessionUpdate");
 assert.equal(sessionCalls[0][1].where.guildId,"server-a");
 assert.equal(sessionCalls[1][1].where.guildId,"server-b");
});

test("creation expires stale sessions across scopes before replacing same-game sessions",async()=>{
 const p=fakePrisma(),now=new Date("2026-11-19T12:00:00Z");
 await createGameSession(p,"guild-x","user-x","mining",{},{now});
 const cleanup=p.calls[0][1],replacement=p.calls[1][1];
 assert.deepEqual(cleanup.where,{status:"active",expiresAt:{lte:now}});
 assert.deepEqual(cleanup.data,{status:"expired"});
 assert.deepEqual(replacement.where,{guildId:"guild-x",userId:"user-x",gameId:"mining",status:"active"});
 assert.deepEqual(replacement.data,{status:"superseded"});
});
test("session creation rejects invalid expiry duration",async()=>{
 const p=fakePrisma();
 await assert.rejects(()=>createGameSession(p,"g","u","game",{}, {expiresInMs:0}),TypeError);
 await assert.rejects(()=>createGameSession(p,"g","u","game",{}, {expiresInMs:-1}),TypeError);
 await assert.rejects(()=>createGameSession(p,"g","u","game",{}, {expiresInMs:1.5}),TypeError);
 await assert.rejects(()=>createGameSession(p,"g","u","game",{}, {now:new Date("2026-11-19T12:00:00Z"),expiresInMs:Number.MAX_SAFE_INTEGER}),TypeError);
});


test("creation fallback cleans stale and same-game sessions without transaction support",async()=>{
 const calls=[];const p={gameSession:{updateMany:async(args)=>{calls.push(["updateMany",args]);return {count:1};},create:async(args)=>{calls.push(["create",args]);return args.data;}}};
 const now=new Date("2026-11-19T12:00:00Z");
 await createGameSession(p,"guild-y","user-y","mining",{},{now});
 assert.deepEqual(calls[0][1].where,{status:"active",expiresAt:{lte:now}});
 assert.deepEqual(calls[1][1].where,{guildId:"guild-y",userId:"user-y",gameId:"mining",status:"active"});
 assert.equal(calls[2][0],"create");
});

test("settlement applies cooldown cutoff at the exact boundary",async()=>{
 const f=fixture(),now=new Date("2026-11-19T12:00:00Z");
 await settleGameSessionReward(f.prisma,"g","u","s",5,{now,cooldownMs:60000});
 const update=f.calls.find(x=>x[0]==="accountUpdate")[1];
 assert.deepEqual(update.where.OR,[{lastGameRewardAt:null},{lastGameRewardAt:{lte:new Date("2026-11-19T11:59:00Z")}}]);
 assert.equal(update.data.lastGameRewardAt,now);
});

test("reward settlement records activity alongside reward atomically",async()=>{
 const f=fixture(),now=new Date("2026-11-19T12:00:00Z");
 await settleGameSessionReward(f.prisma,"guild","user","session",8,{type:"pick3_reward",activityType:"pick3_play",now});
 const ledger=f.calls.filter(x=>x[0]==="ledger").map(x=>x[1].data);
 assert.deepEqual(ledger.map(x=>({amount:x.amount,type:x.type,guildId:x.guildId})),[
  {amount:8,type:"pick3_reward",guildId:"__avero_global__"},
  {amount:0,type:"pick3_play",guildId:"__avero_global__"}
 ]);
});
test("completion records activity only when the session transitions",async()=>{
 const calls=[];
 const tx={gameSession:{updateMany:async(args)=>{calls.push(["session",args]);return {count:1};}},currencyTransaction:{create:async(args)=>calls.push(["ledger",args])}};
 const prisma={$transaction:async(fn)=>fn(tx)};
 const now=new Date("2026-11-19T12:00:00Z");
 const result=await completeGameSession(prisma,"guild","user","session",{now,activityType:"mine_play"});
 assert.equal(result.count,1);assert.equal(calls.length,2);
 assert.deepEqual(calls[1][1].data,{guildId:"__avero_global__",userId:"user",amount:0,type:"mine_play",createdAt:now});
 tx.gameSession.updateMany=async()=>({count:0});
 const rejected=await completeGameSession(prisma,"guild","user","session",{now,activityType:"mine_play"});
 assert.equal(rejected.count,0);assert.equal(calls.length,2);
});

test("session creation acquires a transaction advisory lock for its owner/game",async()=>{
 const calls=[];
 const p={gameSession:{updateMany:async(args)=>calls.push(["updateMany",args]),create:async(args)=>{calls.push(["create",args]);return args.data;}},
  $transaction:async(fn)=>fn({$queryRaw:async(strings,...values)=>{calls.push(["lock",strings.join("?"),values]);return [];},gameSession:{updateMany:async(args)=>calls.push(["updateMany",args]),create:async(args)=>{calls.push(["create",args]);return args.data;}}})};
 await createGameSession(p,"guild","user","mining",{},{now:new Date("2026-11-20T12:00:00Z")});
 assert.equal(calls[0][0],"lock");
 assert.deepEqual(calls[0][2],[JSON.stringify(["guild","user","mining"])]);
 assert.equal(calls.filter(x=>x[0]==="updateMany").length,2);
 assert.equal(calls.at(-1)[0],"create");
});

test("SQLite mode skips PostgreSQL advisory SQL while serializing session creation locally",async()=>{
 const previous=process.env.AVERO_DB_PROVIDER;
 process.env.AVERO_DB_PROVIDER="sqlite";
 const calls=[];
 const p={$transaction:async(fn)=>fn({
  $queryRaw:async()=>{throw new Error("PostgreSQL-only SQL must not run in SQLite mode");},
  gameSession:{
   updateMany:async(args)=>{calls.push(["updateMany",args]);return {count:1};},
   create:async(args)=>{calls.push(["create",args]);return args.data;}
  }
 })};
 try {
  await createGameSession(p,"guild","user","mining",{},{now:new Date("2026-11-20T12:00:00Z")});
  assert.equal(calls.filter((entry)=>entry[0]==="updateMany").length,2);
  assert.equal(calls.at(-1)[0],"create");
 } finally {
  if(previous===undefined) delete process.env.AVERO_DB_PROVIDER;
  else process.env.AVERO_DB_PROVIDER=previous;
 }
});

test("concurrent same-game session creation is serialized within one bot process",async()=>{
 let active=0,maximum=0;
 const p={$transaction:async(fn)=>fn({
  gameSession:{
   updateMany:async()=>{active++;maximum=Math.max(maximum,active);await new Promise((resolve)=>setTimeout(resolve,5));active--;return {count:1};},
   create:async(args)=>args.data
  }
 })};
 await Promise.all([
  createGameSession(p,"guild-lock","user-lock","mining",{first:true}),
  createGameSession(p,"guild-lock","user-lock","mining",{second:true})
 ]);
 assert.equal(maximum,1);
});
