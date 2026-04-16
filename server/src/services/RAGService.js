const crypto = require('crypto');
const { pool } = require('../db/pool');
const { AIService } = require('./AIService');
const { debug, debugError } = require('../utils/logger');

// Concurrency limit for parallel operations
const CONCURRENCY_LIMIT = parseInt(process.env.CONCURRENCY_LIMIT) || 5;

// Simple concurrency limiter for CommonJS environment
function createConcurrencyLimit(concurrency) {
  let running = 0;
  const queue = [];

  const limit = async (fn) => {
    return new Promise((resolve, reject) => {
      const run = async () => {
        try {
          const result = await fn();
          resolve(result);
        } catch (error) {
          reject(error);
        } finally {
          running--;
          if (queue.length > 0) {
            const next = queue.shift();
            next.run();
          }
        }
      };

      if (running < concurrency) {
        running++;
        run();
      } else {
        queue.push({ run });
      }
    });
  };

  return { limit };
}

class RAGService {
  constructor() {
    this.aiService = new AIService();
    this.initialized = false;
    this.skillTreeService = null;
  }

  async initialize(skillTreeService) {
    debug('RAGService', 'Initializing RAG service...');
    this.skillTreeService = skillTreeService;

    // Load wiki content into the tree first
    try {
      const wikiStats = await skillTreeService.loadAllWikiContent();
      debug('RAGService', 'Wiki content loaded', wikiStats);
    } catch (err) {
      debugError('RAGService', 'Failed to load wiki content, continuing with names only', err);
    }

    // Build embedding documents from the skill tree
    await this.indexAllSkills(skillTreeService);
    this.initialized = true;
    debug('RAGService', 'RAG service initialized');
  }

  buildEmbeddingText(skill) {
    const branch = skill.coordinate?.match(/^([A-Z]+)/)?.[1] || '';
    const parent = this.skillTreeService?.getNodeByCoordinate(skill.parentCoord);
    
    let text = `[${skill.coordinate}] ${skill.name}\n`;
    text += `Branch: ${branch} — HPC ${branch === 'K' ? 'Knowledge' : branch === 'USE' ? 'Use' : branch === 'SD' ? 'Software Dev' : branch === 'PE' ? 'Performance Engineering' : branch === 'ADM' ? 'Administration' : branch === 'BDA' ? 'Big Data Analytics' : branch}\n`;
    if (parent) {
      text += `Parent: ${parent.coordinate} — ${parent.name}\n`;
    }
    text += `Type: ${skill.isLeaf ? 'Leaf Skill' : 'Overview Node'}\n\n`;

    if (skill.wikiContent) {
      text += `Description: ${skill.wikiContent.background || 'N/A'}\n\n`;
      
      if (skill.wikiContent.learningObjectives?.length) {
        text += `Learning Objectives:\n`;
        skill.wikiContent.learningObjectives.forEach((obj, i) => {
          text += `${i + 1}. ${obj}\n`;
        });
        text += '\n';
      }

      if (skill.wikiContent.requirementsInternal?.length) {
        text += `Requirements (Internal): ${skill.wikiContent.requirementsInternal.join(', ')}\n`;
      }

      if (skill.wikiContent.requirementsExternal?.length) {
        text += `Requirements (External): ${skill.wikiContent.requirementsExternal.join(', ')}\n`;
      }
    } else {
      text += `Description: ${skill.displayText || skill.name}\n`;
    }

    return text.trim();
  }

  async indexAllSkills(skillTreeService) {
    const tree = skillTreeService.getTree();
    if (!tree) {
      debugError('RAGService', 'Cannot index skills: skill tree is null');
      throw new Error('Skill tree not loaded');
    }

    const allSkills = [];
    const collectSkills = (node) => {
      if (node.coordinate && node.coordinate !== 'root') {
        allSkills.push(node);
      }
      if (node.children && Array.isArray(node.children)) {
        node.children.forEach(collectSkills);
      }
    };
    collectSkills(tree);

    debug('RAGService', `Indexing ${allSkills.length} skills`);
    let indexed = 0;
    let skipped = 0;
    let failed = 0;

    // Batch processing: check existing hashes in bulk
    const allCoordinates = allSkills.map(s => s.coordinate);
    const existingHashes = new Map();
    if (allCoordinates.length > 0) {
      const existingResult = await pool.query(
        'SELECT coordinate, content_hash FROM skill_embeddings WHERE coordinate = ANY($1)',
        [allCoordinates]
      );
      existingResult.rows.forEach(row => {
        existingHashes.set(row.coordinate, row.content_hash);
      });
    }

    // Build batch insert data
    const batchData = [];
    const batchSize = 100;
    
    for (const skill of allSkills) {
      try {
        const docText = this.buildEmbeddingText(skill);
        const contentHash = crypto.createHash('sha256').update(docText).digest('hex');

        // Check if already indexed with same hash
        if (existingHashes.get(skill.coordinate) === contentHash) {
          skipped++;
          continue;
        }

        batchData.push({
          coordinate: skill.coordinate,
          name: skill.name,
          branch: skill.branch || skill.coordinate.match(/^([A-Z]+)/)?.[1] || '',
          isLeaf: skill.isLeaf,
          parentCoord: skill.parentCoord,
          docText,
          contentHash
        });

        // Process batch when size limit reached
        if (batchData.length >= batchSize) {
          await this.insertSkillBatch(batchData);
          indexed += batchData.length;
          batchData.length = 0;
        }
      } catch (err) {
        debugError('RAGService', `Failed to index skill ${skill.coordinate}`, err);
        failed++;
      }
    }

    // Process remaining batch
    if (batchData.length > 0) {
      try {
        await this.insertSkillBatch(batchData);
        indexed += batchData.length;
      } catch (err) {
        debugError('RAGService', 'Failed to process final batch', err);
        failed += batchData.length;
      }
    }

    debug('RAGService', `Index complete: ${indexed} indexed, ${skipped} unchanged, ${failed} failed`);
    return { indexed, skipped, failed };
  }

  async insertSkillBatch(batchData) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      for (const data of batchData) {
        await client.query(
          `INSERT INTO skill_embeddings (coordinate, name, branch, is_leaf, parent_coord, doc_text, content_hash, indexed_at, embedding_model, embedding)
           VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, $8, NULL)
           ON CONFLICT (coordinate) DO UPDATE SET 
             name = EXCLUDED.name, branch = EXCLUDED.branch, is_leaf = EXCLUDED.is_leaf, 
             parent_coord = EXCLUDED.parent_coord, doc_text = EXCLUDED.doc_text, 
             content_hash = EXCLUDED.content_hash, indexed_at = CURRENT_TIMESTAMP, 
             embedding_model = EXCLUDED.embedding_model`,
          [
            data.coordinate,
            data.name,
            data.branch,
            data.isLeaf,
            data.parentCoord,
            data.docText,
            data.contentHash,
            'pending'
          ]
        );
      }
      
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async generateEmbeddingForSkill(skill, userConfig) {
    if (!userConfig?.apiKey) {
      debug('RAGService', `Cannot generate embedding for ${skill.coordinate}: no API key configured`);
      return false;
    }

    const docText = this.buildEmbeddingText(skill);
    const contentHash = crypto.createHash('sha256').update(docText).digest('hex');

    try {
      const embeddings = await this.aiService.embed(docText, userConfig);
      const embedding = embeddings[0];

      if (!embedding || embedding.length === 0) {
        debugError('RAGService', `Empty embedding returned for ${skill.coordinate}`);
        return false;
      }

      await pool.query(
        `INSERT INTO skill_embeddings (coordinate, name, branch, is_leaf, parent_coord, doc_text, content_hash, indexed_at, embedding_model, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, $8, $9)
         ON CONFLICT (coordinate) DO UPDATE SET 
           name = EXCLUDED.name, branch = EXCLUDED.branch, is_leaf = EXCLUDED.is_leaf, 
           parent_coord = EXCLUDED.parent_coord, doc_text = EXCLUDED.doc_text, 
           content_hash = EXCLUDED.content_hash, indexed_at = CURRENT_TIMESTAMP, 
           embedding_model = EXCLUDED.embedding_model, embedding = EXCLUDED.embedding`,
        [
          skill.coordinate,
          skill.name,
          skill.branch || skill.coordinate.match(/^([A-Z]+)/)?.[1] || '',
          skill.isLeaf,
          skill.parentCoord,
          docText,
          contentHash,
          userConfig.embeddingModel || 'e5-mistral-7b-instruct',
          embedding
        ]
      );

      debug('RAGService', `Generated embedding for ${skill.coordinate} using ${userConfig.embeddingModel}`);
      return true;
    } catch (err) {
      debugError('RAGService', `Failed to embed skill ${skill.coordinate}`, err);
      return false;
    }
  }

  async generateAllEmbeddings(userConfig) {
    debug('RAGService', 'Generating embeddings for all skills...');
    const tree = this.skillTreeService?.getTree();
    if (!tree) {
      throw new Error('Skill tree not loaded');
    }

    const allSkills = [];
    const collectSkills = (node) => {
      if (node.coordinate && node.coordinate !== 'root') {
        allSkills.push(node);
      }
      if (node.children && Array.isArray(node.children)) {
        node.children.forEach(collectSkills);
      }
    };
    collectSkills(tree);

    let success = 0;
    let failed = 0;
    
    // Use concurrency limiting to prevent memory overload
    const { limit } = createConcurrencyLimit(CONCURRENCY_LIMIT);
    const tasks = allSkills.map(skill => 
      limit(async () => {
        const ok = await this.generateEmbeddingForSkill(skill, userConfig);
        if (ok) success++;
        else failed++;
      })
    );

    await Promise.all(tasks);

    debug('RAGService', `Embeddings complete: ${success} success, ${failed} failed`);
    return { success, failed };
  }

  async retrieve(query, topK = 15, filters = {}) {
    const { branch = null } = filters;

    // Note: Vector search requires a pre-computed embedding.
    // Since retrieve() receives a query string (not an embedding), it uses keyword search.
    // To use vector search, call vectorSearch() directly with a pre-computed embedding.
    debug('RAGService', `Using keyword search for "${query.substring(0, 50)}"`);
    const keywords = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    
    if (keywords.length === 0) {
      return [];
    }

    const conditions = keywords.map((_, i) => `LOWER(doc_text) LIKE $${i + 1}`);
    const params = keywords.map(k => `%${k}%`);
    
    let sql = `SELECT coordinate, name, branch, is_leaf, parent_coord, doc_text,
               COUNT(*) AS match_count
               FROM skill_embeddings 
               WHERE ${conditions.join(' OR ')}`;
    
    if (branch) {
      sql += ' AND branch = $' + (params.length + 1);
      params.push(branch);
    }

    sql += ' GROUP BY coordinate, name, branch, is_leaf, parent_coord, doc_text';
    sql += ' ORDER BY match_count DESC, indexed_at DESC LIMIT $' + (params.length + 1);
    params.push(topK);

    const result = await pool.query(sql, params);
    
    // Calculate a relevance score based on keyword match count
    return result.rows.map(row => {
      let matchCount = parseInt(row.match_count, 10);
      // Normalize to a 0-1 range: 1 keyword = 0.3, 2 = 0.5, 3+ = 0.7+
      const similarity = Math.min(0.3 + (matchCount - 1) * 0.2, 0.95);
      return {
        coordinate: row.coordinate,
        name: row.name,
        branch: row.branch,
        is_leaf: row.is_leaf,
        parent_coord: row.parent_coord,
        doc_text: row.doc_text,
        similarity
      };
    });
  }

  async checkEmbeddingsExist() {
    try {
      const result = await pool.query(
        'SELECT COUNT(*) as cnt FROM skill_embeddings WHERE embedding IS NOT NULL'
      );
      return parseInt(result.rows[0].cnt, 10) > 0;
    } catch (err) {
      debugError('RAGService', 'checkEmbeddingsExist query failed', err);
      return false;
    }
  }

  async vectorSearch(queryEmbed, topK = 15, branch = null) {
    if (!Array.isArray(queryEmbed) || queryEmbed.length === 0) {
      throw new Error('vectorSearch requires a pre-computed embedding array');
    }

    const params = [queryEmbed];
    let sql = `SELECT coordinate, name, branch, is_leaf, parent_coord, doc_text,
                      1 - (embedding <=> $1::vector) AS similarity
               FROM skill_embeddings
               WHERE embedding IS NOT NULL`;

    if (branch) {
      sql += ' AND branch = $2';
      sql += ` ORDER BY embedding <=> $1::vector LIMIT $3`;
      params.push(branch);
      params.push(topK);
    } else {
      sql += ` ORDER BY embedding <=> $1::vector LIMIT $2`;
      params.push(topK);
    }

    const result = await pool.query(sql, params);
    return result.rows;
  }
}

module.exports = { RAGService };
