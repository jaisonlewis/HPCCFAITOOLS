const express = require('express');
const router = express.Router();
const fs = require('fs').promises;
const path = require('path');
const { debug, debugError } = require('../utils/logger');

// Resolve the skill-tree.mm file path from the service
function getMmFilePath() {
  if (global.skillTreeService?._directMmPath) {
    return global.skillTreeService._directMmPath;
  }
  if (global.skillTreeService?.skillTreePath) {
    return path.join(global.skillTreeService.skillTreePath, 'skill-tree.mm');
  }
  // Env var fallback
  if (process.env.SKILL_TREE_PATH) {
    return process.env.SKILL_TREE_PATH;
  }
  // Fallback: go up from server/src/routes to project root
  return path.join(__dirname, '../../../..', 'skill-tree.mm');
}

// Get full skill tree
router.get('/tree', (req, res) => {
  try {
    if (!global.skillTreeService) {
      debugError('skilltree', 'Skill tree service not initialized');
      return res.status(503).json({ error: 'Skill tree service not initialized' });
    }
    const tree = global.skillTreeService.getTree();
    if (!tree) {
      debugError('skilltree', 'Skill tree is null');
      return res.status(503).json({ error: 'Skill tree not loaded' });
    }
    debug('skilltree', 'Returning full skill tree');
    res.json({ tree, lastRefreshed: global.skillTreeService.getLastRefreshed() });
  } catch (err) {
    debugError('skilltree', 'Error returning skill tree', err);
    res.status(500).json({ error: err.message });
  }
});

// Get flat skill list
router.get('/skills', (req, res) => {
  try {
    if (!global.skillTreeService) {
      debugError('skilltree', 'Skill tree service not initialized for skills list');
      return res.status(503).json({ error: 'Skill tree service not initialized' });
    }
    const skills = global.skillTreeService.getFlatList();
    if (!skills) {
      return res.status(503).json({ error: 'Skills list not available' });
    }
    res.json({ skills });
  } catch (err) {
    debugError('skilltree', 'Error returning skills list', err);
    res.status(500).json({ error: err.message });
  }
});

// Get skill by coordinate
router.get('/skill/:coordinate', (req, res) => {
  try {
    const { coordinate } = req.params;
    
    if (!global.skillTreeService) {
      return res.status(503).json({ error: 'Skill tree service not initialized' });
    }
    
    const skill = global.skillTreeService.getNodeByCoordinate(coordinate);
    if (!skill) {
      debug('skilltree', `Skill ${coordinate} not found`);
      return res.status(404).json({ error: `Skill ${coordinate} not found` });
    }
    res.json({ skill });
  } catch (err) {
    debugError('skilltree', `Error fetching skill ${req.params.coordinate}`, err);
    res.status(500).json({ error: err.message });
  }
});

// Get next available coordinate under parent
router.get('/next-coordinate/:parentCoord', (req, res) => {
  try {
    const { parentCoord } = req.params;
    
    if (!global.skillTreeService) {
      return res.status(503).json({ error: 'Skill tree service not initialized' });
    }
    
    const nextCoord = global.skillTreeService.getNextCoordinate(parentCoord);
    if (!nextCoord) {
      debug('skilltree', `No next coordinate available for parent ${parentCoord}`);
      return res.status(400).json({ error: `Parent coordinate ${parentCoord} not found or invalid` });
    }
    res.json({ nextCoordinate: nextCoord });
  } catch (err) {
    debugError('skilltree', `Error getting next coordinate for ${req.params.parentCoord}`, err);
    res.status(500).json({ error: err.message });
  }
});

// Search skills by name
router.get('/search', (req, res) => {
  try {
    const { q } = req.query;
    if (!q) {
      return res.status(400).json({ error: 'Query parameter q is required' });
    }
    
    if (!global.skillTreeService) {
      return res.status(503).json({ error: 'Skill tree service not initialized' });
    }
    
    const results = global.skillTreeService.findNodesByName(q);
    debug('skilltree', `Search for "${q}" returned ${results.length} results`);
    res.json({ results });
  } catch (err) {
    debugError('skilltree', 'Search error', err);
    res.status(500).json({ error: err.message });
  }
});

// Get siblings for a coordinate
router.get('/siblings/:coordinate', (req, res) => {
  try {
    const { coordinate } = req.params;
    
    if (!global.skillTreeService) {
      return res.status(503).json({ error: 'Skill tree service not initialized' });
    }
    
    const siblings = global.skillTreeService.getSiblings(coordinate);
    res.json({ siblings });
  } catch (err) {
    debugError('skilltree', `Error getting siblings for ${req.params.coordinate}`, err);
    res.status(500).json({ error: err.message });
  }
});

// Get raw skill-tree.mm XML content
router.get('/raw-xml', async (req, res) => {
  try {
    const filePath = getMmFilePath();
    debug('skilltree', `Serving raw XML from ${filePath}`);

    const content = await fs.readFile(filePath, 'utf-8');
    res.json({ rawXml: content });
  } catch (err) {
    debugError('skilltree', 'Failed to read raw XML', err);
    res.status(500).json({ error: 'Failed to read skill tree file' });
  }
});

module.exports = router;
