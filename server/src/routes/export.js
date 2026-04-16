const express = require('express');
const router = express.Router();
const archiver = require('archiver');
const xml2js = require('xml2js');
const { debug, debugError } = require('../utils/logger');
const { splitByPipe, safeParseNumber } = require('../utils/safeSplit');
const { validateCoordinate, validateSkillName } = require('../utils/validation');

// Generate new Freeplane ID
function generateId(existingIds) {
  let id = `ID_${Date.now()}`;
  let attempts = 0;
  while (existingIds.has(id) && attempts < 1000) {
    // Append random suffix to avoid collision within same millisecond
    const suffix = Math.floor(Math.random() * 10000);
    id = `ID_${Date.now()}_${suffix}`;
    attempts++;
  }
  if (attempts >= 1000) {
    throw new Error('Failed to generate unique ID after 1000 attempts');
  }
  return id;
}

// Validate the modified tree before export
function validateTree(rootNode) {
  const errors = [];
  const ids = new Set();

  const validate = (node) => {
    const attrs = node.$ || {};
    
    if (!attrs.TEXT) errors.push('Node missing TEXT attribute');
    if (!attrs.ID) errors.push('Node missing ID attribute');
    if (!attrs.CREATED) errors.push('Node missing CREATED attribute');
    if (!attrs.MODIFIED) errors.push('Node missing MODIFIED attribute');
    
    if (attrs.ID) {
      if (ids.has(attrs.ID)) errors.push(`Duplicate ID: ${attrs.ID}`);
      ids.add(attrs.ID);
    }

    if (node.node) {
      const children = Array.isArray(node.node) ? node.node : [node.node];
      children.forEach(validate);
    }
  };

  validate(rootNode);
  return errors;
}

// Find parent node in xml2js structure by coordinate in TEXT attribute
function findParentByText(rootNode, coord) {
  const search = (node) => {
    if (node.$?.TEXT?.includes(`(${coord})`)) return node;
    if (node.node) {
      const children = Array.isArray(node.node) ? node.node : [node.node];
      for (const child of children) {
        const found = search(child);
        if (found) return found;
      }
    }
    return null;
  };
  return search(rootNode);
}

async function insertNodeIntoTree(rootNode, parentCoord, newNode, timestamp) {
  const parent = findParentByText(rootNode, parentCoord);
  if (!parent) {
    throw new Error(`Parent node with coordinate ${parentCoord} not found in the tree`);
  }

  // Ensure parent has a node array
  if (!parent.node) {
    parent.node = [];
  }

  if (!Array.isArray(parent.node)) {
    parent.node = [parent.node];
  }

  // Update parent's MODIFIED timestamp
  if (parent.$) {
    parent.$.MODIFIED = timestamp.toString();
  }

  // Insert in correct position based on position number
  const posMatch = newNode.$.TEXT.match(/^(\d+):/);
  const newPos = posMatch ? safeParseNumber(posMatch[1], 999) : 999;

  let insertIndex = parent.node.length;
  for (let i = 0; i < parent.node.length; i++) {
    const existingText = parent.node[i].$.TEXT;
    const existingMatch = existingText?.match(/^(\d+):/);
    // Default to Infinity for nodes without a position number — they sort last
    const existingPos = existingMatch ? safeParseNumber(existingMatch[1], Infinity) : Infinity;
    if (newPos < existingPos) {
      insertIndex = i;
      break;
    }
  }

  parent.node.splice(insertIndex, 0, newNode);
  debug('export', `Inserted node "${newNode.$.TEXT}" at index ${insertIndex} under parent ${parentCoord}`);
}

function generateWikiContent(skill) {
  // Handle both array (from form submission) and pipe-separated string (from CSV import)
  const toArray = (val) => {
    if (Array.isArray(val)) return val.filter(Boolean);
    if (typeof val === 'string') return splitByPipe(val);
    return [];
  };

  const objectives = toArray(skill.learning_objectives);
  const objectivesText = objectives.length > 0
    ? objectives.map((o, i) => `${i + 1}. ${o}`).join('\n')
    : '1. [Bloom\'s verb] [what] so that [context]';

  const internalReqs = toArray(skill.internal_requirements);
  const externalReqs = toArray(skill.external_requirements);
  const furtherReading = toArray(skill.further_reading);

  return `# ${skill.coordinate}: ${skill.name}

**Background:**
${skill.description || ''}

**Requirements:**

*Internal:*
${internalReqs.length > 0 ? internalReqs.map(r => `- ${r}`).join('\n') : '- None'}

*External:*
${externalReqs.length > 0 ? externalReqs.map(r => `- ${r}`).join('\n') : '- None'}

**Learning Objectives:**
${objectivesText}

**Further Reading:**
${furtherReading.length > 0 ? furtherReading.map(r => `- ${r}`).join('\n') : '- None'}
`;
}

function generateInstructions(skill, username) {
  return `# HPCCF Skill Update - ${skill.coordinate}

## Files Changed

### 1. skill-tree.mm
- **Action:** Replace the existing \`skill-tree.mm\` in the \`HPC-certification-forum/skill-tree\` repo with this file.
- **What changed:** Added new skill node "${skill.name}" under parent \`${skill.parent_coordinate}\`.

### 2. Wiki File
- **Path:** \`wiki/${skill.path || 'path/to'}/b.txt\`
- **Action:** Add this file to the \`HPC-certification-forum/skill-tree-wiki\` repo at the corresponding path.

## How to Open a PR

1. Fork the \`HPC-certification-forum/skill-tree\` repo
2. Replace \`skill-tree.mm\` with the updated file
3. Commit and push
4. Open a PR with description:
   \`\`\`
   ## Add Skill: ${skill.name} (${skill.coordinate})
   
   - **Type:** ${skill.skill_type || 'leaf'}
   - **Parent:** ${skill.parent_coordinate}
   
   Corresponding wiki PR to be opened against \`skill-tree-wiki\`.
   \`\`\`
5. Fork the \`HPC-certification-forum/skill-tree-wiki\` repo
6. Add the new \`b.txt\` file at the correct path
7. Open a corresponding PR

## Reminder
- All changes require board review and will never be auto-merged.
- This change was prepared by: ${username || 'Anonymous'}
`;
}

function generateBulkInstructions(skills, username, skippedSkills = []) {
  // Only include skills that were actually exported (not skipped)
  const exportedSkills = skills.filter(s => s.coordinate && s.name && s.parent_coordinate);
  const skillList = exportedSkills.map(s => `- ${s.coordinate}: ${s.name}`).join('\n');
  const skippedNote = skippedSkills.length > 0
    ? `\n## Skipped Skills (${skippedSkills.length})\nThe following rows were skipped due to missing required fields:\n${skippedSkills.map(s => `- Row ${s.index}: ${s.reason}`).join('\n')}\n`
    : '';

  return `# HPCCF Bulk Skill Import

## Skills Added (${exportedSkills.length})

${skillList}
${skippedNote}
## Files Changed

### 1. skill-tree.mm
- **Action:** Replace the existing \`skill-tree.mm\` with this file.
- **What changed:** Added ${skills.length} new skill nodes.

### 2. Wiki Files
- **Action:** Add all files under \`wiki/\` to the \`HPC-certification-forum/skill-tree-wiki\` repo.

## How to Open PRs

1. Fork both repos
2. Replace/add files as described above
3. Open PRs with description:
   \`\`\`
   ## Bulk Import: ${skills.length} Skills
   
   This PR adds ${skills.length} new skills to the skill tree.
   
   ${skillList}
   
   Prepared via the HPCCF Skill Tree Editor by ${username || 'Anonymous'}.
   \`\`\`

## Reminder
- All changes require board review.
`;
}

// Export a single skill addition
router.post('/skill', async (req, res) => {
  if (!req.isAuthenticated()) {
    debug('export', 'Unauthorized export attempt');
    return res.status(401).json({ error: 'Authentication required' });
  }

  const { skill, mmXmlContent } = req.body;

  if (!skill || !mmXmlContent) {
    debug('export', 'Missing skill or mmXmlContent in request');
    return res.status(400).json({ error: 'Skill data and MM XML content are required' });
  }

  if (!skill.coordinate || !skill.name || !skill.parent_coordinate) {
    debug('export', 'Missing required fields', { coordinate: skill.coordinate, name: skill.name, parent: skill.parent_coordinate });
    return res.status(400).json({ error: 'coordinate, name, and parent_coordinate are required' });
  }

  // Validate coordinate and skill name
  try {
    validateCoordinate(skill.coordinate);
  } catch (err) {
    return res.status(400).json({ error: `Invalid coordinate: ${err.message}` });
  }

  try {
    validateSkillName(skill.name);
  } catch (err) {
    return res.status(400).json({ error: `Invalid skill name: ${err.message}` });
  }

  debug('export', `Exporting skill ${skill.coordinate}: ${skill.name}`);

  try {
    // Parse existing MM to get structure and style block
    const parser = new xml2js.Parser({ 
      explicitArray: false, 
      mergeAttrs: true,
      tagNameProcessors: [xml2js.processors.stripPrefix]
    });
    
    const mmData = await parser.parseStringPromise(mmXmlContent);
    if (!mmData.map || !mmData.map.node) {
      throw new Error('Invalid MM XML: missing <map> or root <node> element');
    }
    
    // Collect existing IDs
    const existingIds = new Set();
    const collectIds = (node) => {
      if (node.ID) existingIds.add(node.ID);
      if (node.node) {
        const children = Array.isArray(node.node) ? node.node : [node.node];
        children.forEach(collectIds);
      }
    };
    collectIds(mmData.map.node);

    debug('export', `Found ${existingIds.size} existing IDs in MM`);

    // Build the new node XML
    const now = Date.now();
    const wikiPath = (skill.path || skill.coordinate.toLowerCase().replace(/([A-Z]+)([\d.]+)/, (m, b, n) => b.toLowerCase() + '/' + n.replace(/\./g, '/')) + '/b.txt');
    
    const newNode = {
      $: {
        TEXT: `${skill.position || 1}: ${skill.name} (${skill.coordinate})`,
        ID: generateId(existingIds),
        CREATED: now.toString(),
        MODIFIED: now.toString(),
        LINK: wikiPath,
        FOLDED: 'true',
        LOCALIZED_STYLE_REF: 'default'
      }
    };

    existingIds.add(newNode.$.ID);

    // Insert node into the tree
    await insertNodeIntoTree(mmData.map.node, skill.parent_coordinate, newNode, now);

    // Validate the modified tree
    const validationErrors = validateTree(mmData.map.node);
    if (validationErrors.length > 0) {
      debug('export', 'Validation failed', validationErrors);
      return res.status(400).json({ error: 'Validation failed', details: validationErrors });
    }

    // Serialize back to XML
    const builder = new xml2js.Builder({
      xmldec: { version: '1.0', encoding: 'UTF-8' },
      renderOpts: { pretty: true, indent: '  ', newline: '\n' }
    });

    const xmlOutput = builder.buildObject(mmData);
    const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
    const finalXml = header + xmlOutput.replace(/<\?xml[^?]*\?>\s*/, '');

    // Generate wiki file content
    const wikiContent = generateWikiContent(skill);

    // Create ZIP with error handling on the stream
    const archive = archiver('zip', { zlib: { level: 9 } });
    let archiveErrorHandled = false;

    // Handle archive errors — must be registered BEFORE piping
    archive.on('error', (err) => {
      debugError('export', 'Archive stream error', err);
      if (!archiveErrorHandled && !res.headersSent) {
        archiveErrorHandled = true;
        res.status(500).json({ error: `Archive error: ${err.message}` });
      }
    });

    // Check if response already sent
    if (res.headersSent) {
      debugError('export', 'Headers already sent, cannot export');
      return;
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename=hpccf-skill-update-${skill.coordinate}-${Date.now()}.zip`);
    
    archive.pipe(res);

    archive.append(finalXml, { name: 'skill-tree.mm' });
    archive.append(wikiContent, { name: `wiki/${wikiPath}` });
    archive.append(generateInstructions(skill, req.user?.username), { name: 'INSTRUCTIONS.md' });

    archive.on('finish', () => {
      debug('export', `Export complete for skill ${skill.coordinate}`);
    });

    archive.on('warning', (err) => {
      debugError('export', 'Archive warning (non-fatal)', err);
    });

    await archive.finalize();
  } catch (err) {
    debugError('export', `Export failed for skill ${skill?.coordinate}`, err);
    if (!res.headersSent) {
      res.status(500).json({ error: `Export failed: ${err.message}` });
    }
  }
});

// Bulk export for CSV import
router.post('/bulk', async (req, res) => {
  if (!req.isAuthenticated()) {
    debug('export', 'Unauthorized bulk export attempt');
    return res.status(401).json({ error: 'Authentication required' });
  }

  const { skills, mmXmlContent } = req.body;

  if (!skills || !Array.isArray(skills) || !mmXmlContent) {
    debug('export', 'Invalid bulk export request', { skillsCount: skills?.length, hasMmXml: !!mmXmlContent });
    return res.status(400).json({ error: 'Skills array and MM XML content are required' });
  }

  debug('export', `Bulk exporting ${skills.length} skills`);

  try {
    const parser = new xml2js.Parser({ 
      explicitArray: false, 
      mergeAttrs: true,
      tagNameProcessors: [xml2js.processors.stripPrefix]
    });
    
    const mmData = await parser.parseStringPromise(mmXmlContent);
    if (!mmData.map || !mmData.map.node) {
      throw new Error('Invalid MM XML: missing <map> or root <node> element');
    }
    
    const existingIds = new Set();
    const collectIds = (node) => {
      if (node.ID) existingIds.add(node.ID);
      if (node.node) {
        const children = Array.isArray(node.node) ? node.node : [node.node];
        children.forEach(collectIds);
      }
    };
    collectIds(mmData.map.node);

    debug('export', `Found ${existingIds.size} existing IDs, adding ${skills.length} nodes`);

    const now = Date.now();
    const addedPaths = [];
    const skippedSkills = [];

    for (const skill of skills) {
      if (!skill.coordinate || !skill.name || !skill.parent_coordinate) {
        debug('export', `Skipping invalid skill`, { coordinate: skill.coordinate, name: skill.name });
        skippedSkills.push({ index: addedPaths.length + skippedSkills.length, reason: 'missing required field' });
        continue;
      }

      const wikiPath = skill.path || `${skill.coordinate.toLowerCase().replace(/([A-Z]+)([\d.]+)/, (m, b, n) => b.toLowerCase() + '/' + n.replace(/\./g, '/'))}/b.txt`;
      
      const newNode = {
        $: {
          TEXT: `${skill.position || 1}: ${skill.name} (${skill.coordinate})`,
          ID: generateId(existingIds),
          CREATED: now.toString(),
          MODIFIED: now.toString(),
          LINK: wikiPath,
          FOLDED: 'true',
          LOCALIZED_STYLE_REF: 'default'
        }
      };

      existingIds.add(newNode.$.ID);

      await insertNodeIntoTree(mmData.map.node, skill.parent_coordinate, newNode, now);
      addedPaths.push(wikiPath);
    }

    debug('export', `Inserted ${addedPaths.length} nodes into tree`);

    // Validate
    const validationErrors = validateTree(mmData.map.node);
    if (validationErrors.length > 0) {
      debug('export', 'Bulk validation failed', validationErrors);
      return res.status(400).json({ error: 'Validation failed', details: validationErrors });
    }

    const builder = new xml2js.Builder({
      xmldec: { version: '1.0', encoding: 'UTF-8' },
      renderOpts: { pretty: true, indent: '  ', newline: '\n' }
    });

    const xmlOutput = builder.buildObject(mmData);
    const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
    const finalXml = header + xmlOutput.replace(/<\?xml[^?]*\?>\s*/, '');

    const archive = archiver('zip', { zlib: { level: 9 } });
    let archiveErrorHandled = false;

    archive.on('error', (err) => {
      debugError('export', 'Bulk archive stream error', err);
      if (!archiveErrorHandled && !res.headersSent) {
        archiveErrorHandled = true;
        res.status(500).json({ error: `Archive error: ${err.message}` });
      }
    });

    if (res.headersSent) {
      debugError('export', 'Headers already sent in bulk export');
      return;
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename=hpccf-bulk-import-${Date.now()}.zip`);

    archive.pipe(res);

    archive.append(finalXml, { name: 'skill-tree.mm' });

    for (let i = 0; i < skills.length; i++) {
      const skill = skills[i];
      if (!skill.coordinate || !skill.name) continue;
      const wikiPath = skill.path || `${skill.coordinate.toLowerCase().replace(/([A-Z]+)([\d.]+)/, (m, b, n) => b.toLowerCase() + '/' + n.replace(/\./g, '/'))}/b.txt`;
      const wikiContent = generateWikiContent(skill);
      archive.append(wikiContent, { name: `wiki/${wikiPath}` });
    }

    archive.append(generateBulkInstructions(skills, req.user?.username, skippedSkills), { name: 'INSTRUCTIONS.md' });

    archive.on('finish', () => {
      debug('export', `Bulk export complete for ${addedPaths.length} skills, ${skippedSkills.length} skipped`);
    });

    await archive.finalize();
  } catch (err) {
    debugError('export', 'Bulk export failed', err);
    if (!res.headersSent) {
      res.status(500).json({ error: `Bulk export failed: ${err.message}` });
    }
  }
});

module.exports = router;
