
require("dotenv").config();

const mode = process.env.DB_MODE || "local";

const sql =
  mode === "local"
    ? require("mssql/msnodesqlv8")
    : require("mssql");

let config;

if (mode === "local") {
  config = {
    server: process.env.DB_SERVER || "localhost\\SQLEXPRESS",
    database: process.env.DB_NAME || "restaurant_saas",
    driver: "ODBC Driver 18 for SQL Server",
    options: {
      trustedConnection: true,
      trustServerCertificate: true,
      encrypt: false
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000
    }
  };
} else {
  config = {
    server: process.env.DB_SERVER,
    port: Number(process.env.DB_PORT || 1433),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    options: {
      encrypt: true,
      trustServerCertificate: false
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000
    }
  };
}

let poolPromise;

async function getPool() {
  if (!poolPromise) {
    const pool = new sql.ConnectionPool(config);

    poolPromise = pool.connect().catch((error) => {
      poolPromise = null;
      throw error;
    });
  }

  return poolPromise;
}

module.exports = { sql, getPool };
