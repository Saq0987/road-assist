/* ============================================
   RoadAssist — config/database.js
   Sequelize + MySQL2 connection
   ============================================ */

const { Sequelize } = require('sequelize');
const mysql2 = require('mysql2');
const mysql = require('mysql2/promise');

function getValidatedDbPass() {
  const dbPass = process.env.DB_PASS;
  if (!dbPass) {
    throw new Error('DB_PASS is required. Set it in `backend/.env` or hosting environment variables.');
  }
  if (dbPass === 'yourpassword') {
    throw new Error(
      'DB_PASS is still set to the example placeholder "yourpassword". Update it with the real MySQL password.'
    );
  }
  return dbPass;
}

const useSsl = process.env.DB_SSL === 'true' || process.env.DB_SSL === '1';
const sslOptions = useSsl
  ? {
      ssl: {
        minVersion: 'TLSv1.2',
        rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false'
      }
    }
  : {};

const sequelize = new Sequelize(
  process.env.DB_NAME || 'roadassist_db',
  process.env.DB_USER || 'root',
  process.env.DB_PASS || '',
  {
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
    dialect: 'mysql',
    dialectModule: mysql2,
    dialectOptions: sslOptions,
    logging: process.env.NODE_ENV === 'development' ? console.log : false,
    pool: { max: 5, min: 0, acquire: 20000, idle: 10000 },
    define: { timestamps: true, underscored: true, paranoid: true }
  }
);

async function ensureDatabaseExists() {
  const dbName = process.env.DB_NAME || 'roadassist_db';
  const host = process.env.DB_HOST || 'localhost';
  const port = process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306;
  const user = process.env.DB_USER || 'root';
  const password = getValidatedDbPass();

  const escapedDbName = String(dbName).replace(/`/g, '``');
  const conn = await mysql.createConnection({
    host,
    port,
    user,
    password,
    ...sslOptions
  });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${escapedDbName}\``);
  } finally {
    await conn.end();
  }
}

async function connectDB() {
  getValidatedDbPass();
  try {
    await sequelize.authenticate();
    console.log('✅ MySQL connected via Sequelize');
  } catch (err) {
    const code = err?.original?.code || err?.parent?.code || err?.code;
    if (code === 'ER_BAD_DB_ERROR') {
      console.warn('⚠️ MySQL database missing; attempting CREATE DATABASE...');
      await ensureDatabaseExists();
      await sequelize.authenticate();
      console.log('✅ MySQL connected (after DB creation) via Sequelize');
      return;
    }
    console.error('❌ DB connection failed:', err.message);
    throw err;
  }
}

module.exports = { sequelize, connectDB };
