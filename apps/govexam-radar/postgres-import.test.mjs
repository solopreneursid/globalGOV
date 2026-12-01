import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { importD1Snapshot,sourceIdentityHighWater } from "./postgres-import.mjs";

function fixture() {
  const sourceDb = new DatabaseSync(":memory:");
  sourceDb.exec(`
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      handle TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_post_at INTEGER NOT NULL DEFAULT 0,
      last_reply_at INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO members VALUES
      ('m-1','alpha','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',100,0,0),
      ('m-2','beta','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',200,10,20);
  `);
  return sourceDb;
}

function mockPool() {
  const tables = new Map([["members", []]]);
  const columns = [
    ["id", "text"], ["handle", "text"], ["token_hash", "character"],
    ["created_at", "bigint"], ["last_post_at", "bigint"], ["last_reply_at", "bigint"]
  ].map(([column_name, data_type], index) => ({ column_name, data_type, ordinal_position: index + 1 }));
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql === "SELECT current_database() AS name") return { rows: [{ name: "globalgov" }] };
      if (sql.startsWith("SELECT column_name")) return { rows: columns };
      if (sql.startsWith("SELECT COUNT(*)")) {
        const table = sql.match(/FROM "([^"]+)"/)[1];
        return { rows: [{ count: String(tables.get(table)?.length ?? 0) }] };
      }
      if (sql.startsWith('INSERT INTO "members"')) {
        const match = sql.match(/^INSERT INTO "members" \(([^)]+)\) VALUES /);
        const names = match[1].split(",").map(x => x.replaceAll('"', ""));
        const width = names.length;
        for (let offset = 0; offset < values.length; offset += width) {
          const row = Object.fromEntries(names.map((name, index) => [name, values[offset + index]]));
          tables.get("members").push(row);
        }
        return { rowCount: values.length / width, rows: [] };
      }
      if (sql.startsWith('SELECT "id","handle"')) {
        return { rows: tables.get("members").slice().sort((a, b) => a.id.localeCompare(b.id)) };
      }
      if (sql.startsWith("INSERT INTO data_migration_runs")) return { rowCount: 1, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() {}
  };
  return { options: { database: "globalgov" }, calls, tables, async connect() { return client; } };
}

test("D1 import plan validates schema, row counts and checksums without writing", async () => {
  const sourceDb = fixture();
  const pool = mockPool();
  try {
    const result = await importD1Snapshot({ sourceDb, pool, tables: ["members"] });
    assert.equal(result.state, "planned");
    assert.equal(result.totalRows, 2);
    assert.equal(result.targetEmpty, true);
    assert.equal(result.schemaCompatible, true);
    assert.equal(result.writesPerformed, false);
    assert.equal(pool.tables.get("members").length, 0);
  } finally {
    sourceDb.close();
  }
});

test("D1 import requires explicit database confirmation and verifies every imported row", async () => {
  const sourceDb = fixture();
  const pool = mockPool();
  try {
    await assert.rejects(importD1Snapshot({
      sourceDb, pool, mode: "apply", tables: ["members"]
    }), /write_confirmation_required/);
    const result = await importD1Snapshot({
      sourceDb, pool, mode: "apply", tables: ["members"],
      allowWrite: true, confirmDatabase: "globalgov", expectedDatabase: "globalgov"
    });
    assert.equal(result.state, "verified");
    assert.equal(result.writesPerformed, true);
    assert.equal(pool.tables.get("members").length, 2);
    assert.ok(pool.calls.some(call => call.sql === "COMMIT"));
  } finally {
    sourceDb.close();
  }
});

test("D1 import refuses non-empty targets and table allowlist expansion", async () => {
  const sourceDb = fixture();
  const pool = mockPool();
  pool.tables.get("members").push({ id: "existing" });
  try {
    await assert.rejects(importD1Snapshot({
      sourceDb, pool, tables: ["members"]
    }), /target_table_not_empty/);
    await assert.rejects(importD1Snapshot({
      sourceDb, pool, tables: ["members", "arbitrary_table"]
    }), /allowlist_violation/);
  } finally {
    sourceDb.close();
  }
});

test("connected database must match the explicit target before any write",async()=>{const sourceDb=fixture(),pool=mockPool();const original=pool.connect;pool.connect=async()=>{const client=await original();const query=client.query.bind(client);client.query=async(sql,values)=>sql==="SELECT current_database() AS name"?{rows:[{name:"wrong_database"}]}:query(sql,values);return client;};try{await assert.rejects(importD1Snapshot({sourceDb,pool,tables:["members"],mode:"apply",allowWrite:true,expectedDatabase:"globalgov",confirmDatabase:"globalgov"}),/connected_database_mismatch/);assert.equal(pool.tables.get("members").length,0);assert.ok(!pool.calls.some(c=>c.sql==="BEGIN"));}finally{sourceDb.close();}});
test("integer values survive the SQLite to PostgreSQL conversion without floating point rounding",async()=>{const sourceDb=fixture(),pool=mockPool();sourceDb.exec("UPDATE members SET created_at=9007199254740993 WHERE id='m-1'");try{const r=await importD1Snapshot({sourceDb,pool,tables:["members"],mode:"apply",allowWrite:true,expectedDatabase:"globalgov",confirmDatabase:"globalgov"});assert.equal(r.state,"verified");assert.equal(pool.tables.get("members")[0].created_at,"9007199254740993");}finally{sourceDb.close();}});

test("deleted AUTOINCREMENT high-water marks and empty sequences are preserved",()=>{const db=new DatabaseSync(":memory:");try{db.exec("CREATE TABLE portal_history(id INTEGER PRIMARY KEY AUTOINCREMENT); CREATE TABLE notice_revisions(id INTEGER PRIMARY KEY AUTOINCREMENT); INSERT INTO portal_history VALUES(100); DELETE FROM portal_history; INSERT INTO portal_history VALUES(5);");assert.deepEqual(sourceIdentityHighWater(db,"portal_history"),{value:"100",isCalled:true});assert.deepEqual(sourceIdentityHighWater(db,"notice_revisions"),{value:"1",isCalled:false});assert.throws(()=>sourceIdentityHighWater(db,"members"),/identity_table_invalid/);}finally{db.close();}});
