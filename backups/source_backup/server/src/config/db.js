import mysql from "mysql2/promise";
import { config } from "./env.js";

let activePool = null;

export function createMysqlPool(databaseUrl = config.databaseUrl) {
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not configured in server/.env. (e.g. mysql://root:password@localhost:3306/apm_db)"
    );
  }

  const url = new URL(databaseUrl.replace(/^mysql:\/\//, "http://"));
  const user = decodeURIComponent(url.username || "root");
  const password = decodeURIComponent(url.password || "");
  const host = url.hostname || "localhost";
  const port = Number(url.port || 3306);
  const database = url.pathname.replace(/^\//, "") || "apm_db";

  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";

  return mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true,
    dateStrings: true,
    multipleStatements: true,
    ...(isLocal ? { allowPublicKeyRetrieval: true } : { ssl: { rejectUnauthorized: false } }),
  });
}

export function getPool() {
  if (!activePool) {
    activePool = createMysqlPool();
  }
  return activePool;
}

/**
 * Converts PostgreSQL positional parameters ($1, $2, ...) and params array
 * into MySQL ? placeholders and corresponding mapped params array.
 * If $1 is repeated (e.g. `col1 = $1 OR col2 = $1`), maps both to ? and duplicates the param.
 */
function translatePgToMysql(rawSql, rawParams = []) {
  let cleanSql = rawSql.replace(/::(int|text|date)/gi, "");
  
  // Find all $N occurrences in order
  const matches = [...cleanSql.matchAll(/\$(\d+)/g)];
  if (matches.length === 0) {
    return { sql: cleanSql, params: rawParams };
  }

  const newParams = [];
  for (const match of matches) {
    const paramIndex = parseInt(match[1], 10) - 1;
    newParams.push(rawParams[paramIndex]);
  }

  const transformedSql = cleanSql.replace(/\$\d+/g, "?");
  return { sql: transformedSql, params: newParams };
}

/**
 * Universal query runner with PostgreSQL compatibility:
 * - Rewrites $1, $2, ... placeholders to ? correctly mapping duplicate indices
 * - Handles RETURNING clauses by executing the query and fetching the inserted/updated row(s)
 * - Returns { rows, rowCount, insertId }
 */
export async function query(sqlText, params = []) {
  const pool = getPool();
  return executeWithReturning(pool, sqlText, params);
}

export async function withTransaction(fn) {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const clientWrapper = {
      async query(sqlText, params = []) {
        return executeWithReturning(conn, sqlText, params);
      },
    };

    const result = await fn(clientWrapper);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

async function executeWithReturning(executor, rawSql, rawParams = []) {
  const returningMatch = rawSql.match(/\s+RETURNING\s+([\s\S]+)$/i);

  if (returningMatch) {
    const cleanSql = rawSql.replace(/\s+RETURNING\s+[\s\S]+$/i, "");
    const { sql: mysqlSql, params: mysqlParams } = translatePgToMysql(cleanSql, rawParams);

    const [result] = await executor.query(mysqlSql, mysqlParams);

    // If it was an INSERT with an auto_increment id
    if (result && result.insertId) {
      const targetTable = extractTableName(cleanSql);
      const [rows] = await executor.query(`SELECT * FROM \`${targetTable}\` WHERE id = ?`, [result.insertId]);
      return {
        rows: rows || [],
        rowCount: rows ? rows.length : 1,
        insertId: result.insertId,
      };
    }

    // If it was an UPDATE with RETURNING
    if (/^\s*UPDATE/i.test(cleanSql)) {
      const targetTable = extractTableName(cleanSql);
      const lastParam = mysqlParams[mysqlParams.length - 1];
      const [rows] = await executor.query(`SELECT * FROM \`${targetTable}\` WHERE id = ?`, [lastParam]);
      return {
        rows: rows || [],
        rowCount: rows ? rows.length : (result?.affectedRows || 0),
        insertId: null,
      };
    }

    return {
      rows: [],
      rowCount: result?.affectedRows || 0,
      insertId: null,
    };
  }

  // Normal SELECT / UPDATE / DELETE without RETURNING
  const { sql: mysqlSql, params: mysqlParams } = translatePgToMysql(rawSql, rawParams);
  const [results] = await executor.query(mysqlSql, mysqlParams);

  if (Array.isArray(results)) {
    return {
      rows: results,
      rowCount: results.length,
      insertId: null,
    };
  }

  return {
    rows: [],
    rowCount: results?.affectedRows || 0,
    insertId: results?.insertId || null,
  };
}

function extractTableName(sql) {
  const insertMatch = sql.match(/INSERT\s+INTO\s+([a-zA-Z0-9_]+)/i);
  if (insertMatch) return insertMatch[1];
  const updateMatch = sql.match(/UPDATE\s+([a-zA-Z0-9_]+)/i);
  if (updateMatch) return updateMatch[1];
  return "users";
}
