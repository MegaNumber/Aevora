#!/usr/bin/env bash
# End-to-end smoke test for the Aevora vertical slice.
# Requires: docker compose up -d, migrations applied, seeded, and all three
# processes running (API :4000, realtime :5000, workers).
set -uo pipefail

BASE="http://localhost:4000/api/v1"
req() { curl -s --max-time 15 "$@"; }

echo "=== 1. Health ==="
req "$BASE/health"
echo

echo "=== 2. Login (demo@aevora.dev) ==="
TOKEN=$(req -X POST "$BASE/auth/login" -H 'content-type: application/json' -d '{"email":"demo@aevora.dev","password":"demo1234"}' | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).accessToken||"LOGIN_FAIL"))')
echo "token length: ${#TOKEN}"
AUTH="authorization: Bearer $TOKEN"

echo "=== 3. Context (org / workspace / first agent) ==="
ORG_ID=$(req "$BASE/organizations" -H "$AUTH" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d)[0].id))')
WS_ID=$(req "$BASE/organizations/$ORG_ID/workspaces" -H "$AUTH" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d)[0].id))')
AGENT_ID=$(req "$BASE/organizations/$ORG_ID/agents" -H "$AUTH" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d)[0].id))')
echo "org=$ORG_ID ws=$WS_ID agent=$AGENT_ID"

echo "=== 4. Create mission (escrow 125 USD) ==="
MISSION_JSON=$(req -X POST "$BASE/organizations/$ORG_ID/missions" -H "$AUTH" -H 'content-type: application/json' -d "{\"workspaceId\":\"$WS_ID\",\"agentId\":\"$AGENT_ID\",\"title\":\"Smoke test mission\",\"objective\":\"Verify the full execution loop end to end across api, workers, fabric and ledger.\",\"escrowAmount\":125}")
echo "$MISSION_JSON"
MISSION_ID=$(echo "$MISSION_JSON" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).id))')

echo "=== 5. Waiting 15s for the worker to execute ==="
sleep 15

echo "=== 6. Mission detail ==="
req "$BASE/missions/$MISSION_ID" -H "$AUTH" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log("status:",j.status,"| execution:",j.execution?.status,"| steps:",(j.execution?.stepsCompleted??0)+"/"+(j.execution?.stepsTotal??0),"| evidence:",j.evidence?.length,"| result:",j.resultSummary)})'

echo "=== 7. Ledger (top 6) ==="
req "$BASE/organizations/$ORG_ID/ledger?pageSize=6" -H "$AUTH" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{JSON.parse(d).items.forEach(e=>console.log(e.kind,e.amount,e.status,e.mission?.title||"-"))})'

echo "=== 8. Agents after ==="
req "$BASE/organizations/$ORG_ID/agents" -H "$AUTH" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{JSON.parse(d).forEach(a=>console.log(a.name,a.status,"trust",a.trustScore))})'

echo "=== 9. Event stream (outbox relay -> Redis) ==="
node -e 'const Redis=require("ioredis");const r=new Redis("redis://localhost:6379");(async()=>{const len=await r.xlen("aevora:events");console.log("stream length:",len);const rows=await r.xrange("aevora:events","-","+","COUNT",2);for(const [,fields] of rows){const i=fields.indexOf("event");console.log("sample:",JSON.stringify(JSON.parse(fields[i+1])).slice(0,180))}await r.quit()})().catch(e=>{console.error(e.message);process.exit(1)})'

echo "=== 10. Realtime channel subscribers ==="
node -e 'const Redis=require("ioredis");const r=new Redis("redis://localhost:6379");(async()=>{console.log(JSON.stringify(await r.pubsub("numsub","aevora:realtime")))})().then(()=>r.quit())'

echo "=== 11. Worker log tail ==="
tail -4 /tmp/aevora-workers.log
