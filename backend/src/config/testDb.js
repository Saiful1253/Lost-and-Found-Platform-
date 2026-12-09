const { query, pool } = require('./db');

async function testConnection() {
  console.log('--- Testing PostgreSQL Connection ---');
  try {
    const timeRes = await query('SELECT NOW() as current_time, current_database() as db_name;');
    console.log(` Connected successfully to database: ${timeRes.rows[0].db_name}`);
    console.log(` Server timestamp: ${timeRes.rows[0].current_time}`);

    const tablesRes = await query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);

    console.log(`\n Found ${tablesRes.rowCount} tables in database:`);
    tablesRes.rows.forEach((r, idx) => {
      console.log(`  ${idx + 1}. ${r.table_name}`);
    });

    const userCount = await query('SELECT count(*) as count FROM users;');
    console.log(`\n Total seeded users: ${userCount.rows[0].count}`);

  } catch (error) {
    console.error(' Database Connection Failed:', error.message);
  } finally {
    await pool.end();
  }
}

testConnection();
