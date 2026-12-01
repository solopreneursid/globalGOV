// One-time, explicit D1 SQL export -> PostgreSQL importer.
// Default mode is plan-only. It never contacts Cloudflare and never mutates source exports.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, lstat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openD1Export, verifySqlExport } from "./d1-export-backup.mjs";
import { decodeBackupKey } from "./encrypted-backup.mjs";
import { createPostgresPoolFromEnv } from "./postgres-d1.mjs";

export const REQUIRED_IMPORT_TABLES = Object.freeze([
  "members",
  "official_job_notices",
  "source_ingest_runs",
  "source_feed_cursors",
  "portal_status",
  "portal_history",
  "notice_revisions",
  "posts",
  "replies",
  "votes",
  "reports",
  "moderation_actions"
]);

export const UK_IMPORT_TABLES = Object.freeze(["official_job_notices","uk_mirror_runs","uk_mirror_state","uk_withdrawal_checks"]);
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_EXPORT_BYTES = 64 * 1024 * 1024;
const hash = value => createHash("sha256").update(value).digest("hex");

async function privateBackup(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 ||
      info.size < 64 || info.size > MAX_EXPORT_BYTES + 64) {
    throw new Error("encrypted_d1_backup_must_be_private_regular_file");
  }
  return readFile(path);
}

function restoreVerifiedSqlite(sql) {
  const directoryPromise = mkdtemp(join(tmpdir(), "globalgov-import-"));
  return directoryPromise.then(async directory => {
    const path = join(directory, "source.sqlite");
    try {
      execFileSync("sqlite3", ["-safe", "-batch", "-bail", "-init", "/dev/null", path], {
        input: sql,
        timeout: 60000,
        maxBuffer: 1024 * 1024,
        stdio: ["pipe", "pipe", "pipe"],
        env: { PATH: process.env.PATH || "/usr/bin:/bin", HOME: directory, LANG: "C" },
        cwd: directory
      });
      return { directory, path, db: new DatabaseSync(path, { readOnly: true }) };
    } catch {
      await rm(directory, { recursive: true, force: true });
      throw new Error("verified_sqlite_restore_failed");
    }
  });
}

function canonical(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return "base64:" + Buffer.from(value).toString("base64");
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("non_finite_migration_value");
    return String(value);
  }
  return String(value);
}

function rowDigest(rows, columns) {
  const digest = createHash("sha256");
  // SQLite and PostgreSQL may order text differently (locale, Unicode, case).
  // Hash the same canonical row multiset in a database-independent byte order.
  const encoded = rows.map(row => Buffer.from(JSON.stringify(columns.map(column => canonical(row[column]))), "utf8"));
  encoded.sort(Buffer.compare);
  for (const row of encoded) {
    digest.update(row);
    digest.update("\n");
  }
  return digest.digest("hex");
}

function compatibleType(sqliteType, postgresType) {
  const source = String(sqliteType || "").toUpperCase();
  const target = String(postgresType || "").toLowerCase();
  if (/INT/.test(source)) return ["smallint", "integer", "bigint"].includes(target);
  if (/CHAR|CLOB|TEXT/.test(source)) return ["text", "character varying", "character"].includes(target);
  if (/BLOB/.test(source)) return target === "bytea";
  if (/REAL|FLOA|DOUB/.test(source)) return ["real", "double precision", "numeric"].includes(target);
  if (/NUM|DEC/.test(source)) return ["numeric", "real", "double precision", "integer", "bigint"].includes(target);
  return false;
}

function quoteIdentifier(value) {
  if (!IDENTIFIER.test(value)) throw new Error("migration_identifier_invalid");
  return '"' + value + '"';
}

async function inspectTable(sourceDb, client, table, targetSchema) {
  const sourceColumns = sourceDb.prepare("PRAGMA table_info(" + quoteIdentifier(table) + ")").all();
  if (!sourceColumns.length) throw new Error("source_table_missing:" + table);
  const targetResult = await client.query(
    "SELECT column_name,data_type,udt_name,ordinal_position FROM information_schema.columns WHERE table_schema='" + targetSchema + "' AND table_name=$1 ORDER BY ordinal_position",
    [table]
  );
  const targetColumns = targetResult.rows;
  if (!targetColumns.length) throw new Error("target_table_missing:" + table);
  const sourceNames = sourceColumns.map(column => column.name);
  const targetNames = targetColumns.map(column => column.column_name);
  if (JSON.stringify(sourceNames) !== JSON.stringify(targetNames)) {
    throw new Error("schema_column_mismatch:" + table);
  }
  for (let index = 0; index < sourceColumns.length; index += 1) {
    if (!compatibleType(sourceColumns[index].type, targetColumns[index].data_type)) {
      throw new Error("schema_type_mismatch:" + table + "." + sourceColumns[index].name);
    }
  }
  const primary = sourceColumns.filter(column => Number(column.pk) > 0)
    .sort((a, b) => Number(a.pk) - Number(b.pk)).map(column => column.name);
  if (!primary.length) throw new Error("source_primary_key_missing:" + table);
  return { sourceColumns, targetColumns, columns: sourceNames, primary };
}

function targetName(table, schema) { return schema === "public" ? quoteIdentifier(table) : quoteIdentifier(schema) + "." + quoteIdentifier(table); }

async function countTarget(client, table, schema) {
  const result = await client.query("SELECT COUNT(*)::bigint AS count FROM " + targetName(table, schema));
  return Number(result.rows[0].count);
}

async function loadSourceRows(sourceDb, table, primary) {
  const order = primary.map(quoteIdentifier).join(",");
  const statement = sourceDb.prepare("SELECT * FROM " + quoteIdentifier(table) + " ORDER BY " + order);
  statement.setReadBigInts(true);
  return statement.all();
}

function toPgValue(value) {
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return Buffer.from(value);
  return value;
}

async function insertRows(client, table, columns, rows, schema) {
  const names = columns.map(quoteIdentifier).join(",");
  const batchSize = Math.max(1, Math.min(500, Math.floor(60000 / columns.length)));
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize);
    const values = [];
    const tuples = batch.map(row => {
      const placeholders = columns.map(column => {
        values.push(toPgValue(row[column]));
        return "$" + values.length;
      });
      return "(" + placeholders.join(",") + ")";
    });
    await client.query(
      "INSERT INTO " + targetName(table, schema) + " (" + names + ") VALUES " + tuples.join(","),
      values
    );
  }
}

async function targetRows(client, table, columns, primary, schema) {
  const select = columns.map(quoteIdentifier).join(",");
  const order = primary.map(quoteIdentifier).join(",");
  const result = await client.query(
    "SELECT " + select + " FROM " + targetName(table, schema) + " ORDER BY " + order
  );
  return result.rows;
}

// SQLite AUTOINCREMENT may have a high-water mark above the largest surviving
// row. Preserve it rather than reusing IDs of previously deleted audit rows.
export function sourceIdentityHighWater(sourceDb,table){
 if(!["portal_history","notice_revisions"].includes(table))throw Error("identity_table_invalid");
 const stmt=sourceDb.prepare("SELECT MAX(id) AS maximum FROM "+quoteIdentifier(table));stmt.setReadBigInts(true);
 const maximum=stmt.get().maximum??0n;
 const exists=sourceDb.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sqlite_sequence'").get();
 let sequence=0n;
 if(exists){const q=sourceDb.prepare("SELECT seq FROM sqlite_sequence WHERE name=?");q.setReadBigInts(true);const rows=q.all(table);if(rows.length>1)throw Error("identity_source_sequence_duplicate");if(rows.length){sequence=rows[0].seq;if(typeof sequence!=="bigint"||sequence<0n)throw Error("identity_source_sequence_invalid");}}
 if(typeof maximum!=="bigint"||maximum<0n)throw Error("identity_source_maximum_invalid");
 const high=maximum>sequence?maximum:sequence;if(high>=9223372036854775807n)throw Error("identity_source_sequence_exhausted");
 return {value:(high||1n).toString(),isCalled:high>0n};
}

export async function importD1Snapshot({
  sourceDb, pool, mode = "plan", confirmDatabase = "", expectedDatabase = "",
  allowWrite = false, sourceId = "canonical-cloudflare-d1", sourceSha256 = null,
  tables = REQUIRED_IMPORT_TABLES, profile = "primary", now = Date.now()
} = {}) {
  if (!sourceDb || !pool || typeof pool.connect !== "function" ||
      !["plan", "apply"].includes(mode) || !Array.isArray(tables) || !tables.length) {
    throw new Error("d1_import_inputs_invalid");
  }
  if (mode === "apply" &&
      (allowWrite !== true || !expectedDatabase || confirmDatabase !== expectedDatabase)) {
    throw new Error("d1_import_write_confirmation_required");
  }
  if (mode === "apply" && pool.options?.database && pool.options.database !== expectedDatabase) {
    throw new Error("d1_import_target_database_mismatch");
  }
  if (!["primary","uk"].includes(profile)) throw new Error("invalid_d1_import_profile");
  const targetSchema = profile === "uk" ? "uk_archive" : "public";
  const allowedTables = profile === "uk" ? UK_IMPORT_TABLES : REQUIRED_IMPORT_TABLES;
  if ((profile === "uk" && (tables.length !== UK_IMPORT_TABLES.length || tables.some((t,i)=>t!==UK_IMPORT_TABLES[i]))) || tables.some(table => !allowedTables.includes(table)) ||
      new Set(tables).size !== tables.length) {
    throw new Error("d1_import_table_allowlist_violation");
  }

  const client = await pool.connect();
  const startedAt = now;
  const counts = {};
  const checksums = {};
  const schema = {};
  let transaction = false;
  try {
    if (mode === "apply") {
      const identity = await client.query("SELECT current_database() AS name");
      if (identity.rows?.[0]?.name !== expectedDatabase) throw new Error("d1_import_connected_database_mismatch");
    }
    for (const table of tables) {
      schema[table] = await inspectTable(sourceDb, client, table, targetSchema);
      const rows = await loadSourceRows(sourceDb, table, schema[table].primary);
      counts[table] = rows.length;
      checksums[table] = rowDigest(rows, schema[table].columns);
      const targetCount = await countTarget(client, table, targetSchema);
      if (targetCount !== 0) throw new Error("target_table_not_empty:" + table);
    }

    if (mode === "plan") {
      return {
        mode,
        state: "planned",
        sourceId,
        sourceSha256,
        tableCount: tables.length,
        totalRows: Object.values(counts).reduce((sum, count) => sum + count, 0),
        counts,
        checksums,
        targetEmpty: true,
        schemaCompatible: true,
        writesPerformed: false
      };
    }

    await client.query("BEGIN");
    transaction = true;
    for (const table of tables) {
      await client.query("LOCK TABLE " + targetName(table, targetSchema) + " IN ACCESS EXCLUSIVE MODE");
      if (await countTarget(client, table, targetSchema) !== 0) throw new Error("target_table_not_empty:" + table);
    }

    for (const table of tables) {
      const rows = await loadSourceRows(sourceDb, table, schema[table].primary);
      await insertRows(client, table, schema[table].columns, rows, targetSchema);
      const imported = await targetRows(client, table, schema[table].columns, schema[table].primary, targetSchema);
      if (imported.length !== rows.length || rowDigest(imported, schema[table].columns) !== checksums[table]) {
        throw new Error("row_checksum_mismatch:" + table);
      }
    }

    const identitySequences={};
    for (const table of profile === "primary" ? ["portal_history", "notice_revisions"].filter(t => tables.includes(t)) : []) {
      const expected=sourceIdentityHighWater(sourceDb,table);
      const result=await client.query("SELECT setval(pg_get_serial_sequence($1,'id'),$2::bigint,$3::boolean)::text AS value",["public."+table,expected.value,expected.isCalled]);
      if(result.rows?.[0]?.value!==expected.value)throw Error("identity_sequence_sync_failed:"+table);
      identitySequences[table]=expected;
    }

    const migrationId = "d1-import-" + startedAt + "-" + sourceId;
    await client.query(
      `INSERT INTO data_migration_runs
       (id,source_id,started_at,finished_at,state,source_sha256,table_counts,row_checksums,details)
       VALUES ($1,$2,$3,$4,'verified',$5,$6::jsonb,$7::jsonb,$8::jsonb)`,
      [migrationId, sourceId, startedAt, Date.now(), sourceSha256,
        JSON.stringify(counts), JSON.stringify(checksums),
        JSON.stringify({ mode: "verified_import", targetDatabase: expectedDatabase, identitySequences })]
    );
    await client.query("COMMIT");
    transaction = false;
    return {
      mode,
      state: "verified",
      sourceId,
      sourceSha256,
      tableCount: tables.length,
      totalRows: Object.values(counts).reduce((sum, count) => sum + count, 0),
      counts,
      checksums,
      targetEmpty: true,
      schemaCompatible: true,
      writesPerformed: true,
      identitySequences
    };
  } catch (error) {
    if (transaction) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function importEncryptedD1Backup({
  backupPath, key, pool, mode = "plan", confirmDatabase = "", expectedDatabase = "",
  allowWrite = false, profile = "primary", sourceId = profile === "uk" ? "uk-isolated-cloudflare-d1" : "canonical-cloudflare-d1", now = Date.now()
} = {}) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("d1_import_key_invalid");
  const envelope = await privateBackup(backupPath);
  const sourceSha256 = hash(envelope);
  const sql = openD1Export(envelope, key);
  try {
    const verification = await verifySqlExport(sql, profile);
    const restored = await restoreVerifiedSqlite(sql);
    try {
      return {
        ...await importD1Snapshot({
          sourceDb: restored.db, pool, mode, confirmDatabase, expectedDatabase,
          allowWrite, sourceId, sourceSha256, profile, tables: profile === "uk" ? UK_IMPORT_TABLES : REQUIRED_IMPORT_TABLES, now
        }),
        sourceIntegrity: verification.integrity,
        sourceCounts: verification.counts
      };
    } finally {
      restored.db.close();
      await rm(restored.directory, { recursive: true, force: true });
    }
  } finally {
    sql.fill(0);
    envelope.fill(0);
  }
}

async function main() {
  const [action, backupPath, ...extra] = process.argv.slice(2);
  const profile = action?.endsWith("-uk") ? "uk" : "primary";
  const mode = profile === "uk" ? action.slice(0,-3) : action;
  if (extra.length || !["plan", "apply"].includes(mode) || !backupPath) {
    throw new Error("usage: postgres-import.mjs plan|plan-uk PRIVATE_D1_BACKUP.enc | apply|apply-uk PRIVATE_D1_BACKUP.enc");
  }
  const expectedDatabase = process.env.PGDATABASE || "";
  const confirmDatabase = process.env.GLOBALGOV_IMPORT_CONFIRM_DATABASE || "";
  const allowWrite = process.env.GLOBALGOV_IMPORT_ALLOW_WRITE === "true";
  const key = decodeBackupKey(process.env.GLOBALGOV_BACKUP_KEY_HEX);
  const pool = await createPostgresPoolFromEnv();
  try {
    const result = await importEncryptedD1Backup({
      backupPath, key, pool, mode, confirmDatabase, expectedDatabase, allowWrite, profile
    });
    console.log(JSON.stringify(result));
  } finally {
    key.fill(0);
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(JSON.stringify({ event: "postgres_import_failed", error: String(error?.message || error) }));
    process.exitCode = 1;
  });
}
