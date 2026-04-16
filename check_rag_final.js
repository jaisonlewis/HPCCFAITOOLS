require('dotenv').config();
const { pool } = require('./src/db/pool');

async function checkFinalRAG() {
  try {
    console.log('=== Final RAG Database Check ===\n');
    
    const countResult = await pool.query('SELECT COUNT(*) as total FROM skill_embeddings');
    console.log('Total skills in RAG:', countResult.rows[0].total);
    
    const k1Result = await pool.query(`
      SELECT coordinate, name, LEFT(doc_text, 300) as preview 
      FROM skill_embeddings 
      WHERE coordinate = 'K1'
    `);
    
    if (k1Result.rows.length > 0) {
      console.log('\nK1 entry:');
      console.log('Coordinate:', k1Result.rows[0].coordinate);
      console.log('Name:', k1Result.rows[0].name);
      console.log('Preview:', k1Result.rows[0].preview);
    }
    
    const sampleResult = await pool.query(`
      SELECT coordinate, name, 
             CASE 
               WHEN doc_text LIKE '%Learning Objectives:%' THEN 'YES'
               ELSE 'NO'
             END as has_objectives,
             CASE 
               WHEN doc_text LIKE '%Description:%' AND doc_text NOT LIKE '%Description: N/A%' THEN 'YES'
               ELSE 'NO'
             END as has_real_description
      FROM skill_embeddings 
      ORDER BY RANDOM() 
      LIMIT 3
    `);
    
    console.log('\nSample entries:');
    sampleResult.rows.forEach(row => {
      console.log(`${row.coordinate} - ${row.name}`);
      console.log(`  Has Learning Objectives: ${row.has_objectives}`);
      console.log(`  Has Real Description: ${row.has_real_description}`);
    });
    
    console.log('\n=== RAG content rebuild complete ===');
    
  } catch (error) {
    console.error('Error:', error.message);
  } finally {
    await pool.end();
  }
}

checkFinalRAG();
