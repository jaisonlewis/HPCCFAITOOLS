const express = require('express');
const router = express.Router();
const { AIService } = require('../services/AIService');
const { getCacheService } = require('../utils/cache');
const { splitByPipe, getFirstWord } = require('../utils/safeSplit');
const { debug, debugError } = require('../utils/logger');
const { validateCourseContent, validateCoordinate, validateSkillName } = require('../utils/validation');

const cacheService = getCacheService();

const aiService = new AIService();

// Get AI config from global app settings
async function getAIConfig() {
  return await global.appSettingsService?.getAIConfig();
}

// Middleware: require auth
function requireAuth(req, res, next) {
  if (!req.isAuthenticated()) {
    debug('ai', `Unauthorized attempt to ${req.method} ${req.path}`);
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

// Rewrite learning objectives to Bloom's taxonomy
router.post('/rewrite-blooms', requireAuth, async (req, res) => {
  const { objectives, skillName, coordinate } = req.body;

  if (!objectives || !Array.isArray(objectives) || objectives.length === 0) {
    return res.status(400).json({ error: 'Objectives array is required' });
  }

  // Validate coordinate and skill name if provided
  if (coordinate) {
    try {
      validateCoordinate(coordinate);
    } catch (err) {
      return res.status(400).json({ error: `Invalid coordinate: ${err.message}` });
    }
  }

  if (skillName) {
    try {
      validateSkillName(skillName);
    } catch (err) {
      return res.status(400).json({ error: `Invalid skill name: ${err.message}` });
    }
  }

  debug('ai', `Rewriting ${objectives.length} objectives for ${coordinate}: ${skillName}`);

  try {
    const userConfig = await getAIConfig();
    if (!userConfig?.apiKey) {
      return res.status(400).json({ error: 'AI API key not configured. Please set it in Settings.' });
    }

    // Check cache first
    const cacheKey = cacheService.generateAiCacheKey(
      `rewrite-blooms:${JSON.stringify(objectives)}:${skillName}:${coordinate}`,
      userConfig
    );
    const cachedResult = cacheService.getAi(cacheKey);
    if (cachedResult) {
      debug('ai', `Bloom rewrite cache hit for ${coordinate}`);
      return res.json(cachedResult);
    }

    const exampleObjectives = [
      'Describe the von Neumann architecture so that you can explain how data and instructions flow through a system.',
      'Identify different levels of the memory hierarchy so that you can reason about cache performance.',
      'Analyse the trade-offs between different parallel programming models so that you can choose the right approach for a given problem.',
      'Evaluate the performance of a sorting algorithm so that you can justify your choice for a specific workload.',
      'Design a data pipeline for processing large datasets so that you can meet throughput requirements.'
    ];

    const prompt = `You are helping rewrite learning objectives for an HPC skill tree to follow Bloom's Taxonomy format.

SKILL: ${skillName || 'Unknown'} (${coordinate || 'N/A'})

CURRENT OBJECTIVES (to be rewritten):
${objectives.map((o, i) => `${i + 1}. ${o}`).join('\n')}

REQUIRED FORMAT:
Each objective must follow: [Bloom's verb] [what] so that [why/context]

Bloom's verbs by level:
- Remember: Define, List, Recall, Identify, Name, State
- Understand: Describe, Explain, Summarise, Classify, Compare, Interpret
- Apply: Use, Implement, Execute, Solve, Demonstrate, Calculate
- Analyse: Analyse, Compare, Contrast, Differentiate, Distinguish, Examine
- Evaluate: Evaluate, Justify, Critique, Argue, Assess, Recommend
- Create: Design, Construct, Develop, Formulate, Generate, Propose

EXAMPLES OF GOOD OBJECTIVES:
${exampleObjectives.map((o, i) => `${i + 1}. ${o}`).join('\n')}

CRITICAL RULES:
1. Return EXACTLY ${objectives.length} rewritten objectives - one for each input objective
2. Map each input objective to exactly one rewritten objective (maintain the same quantity)
3. Do NOT split, combine, or change the number of objectives
4. Each rewritten objective must be a single, complete sentence
5. Each objective must start with a Bloom's verb
6. Must include "so that" to provide context/rationale
7. Must be universal (not site/computer specific)
8. Return ONLY a JSON array of strings. No explanation, no markdown.`;

const result = await aiService.complete(prompt, userConfig);
    
    let rewrittenObjectives;
    try {
      const jsonMatch = result.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || result.match(/\[[\s\S]*\]/);
      const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : result;
      
      const parsed = JSON.parse(jsonStr);
      
      if (!Array.isArray(parsed)) {
        if (typeof parsed === 'object' && parsed !== null) {
          if (Array.isArray(parsed.objectives)) {
            rewrittenObjectives = parsed.objectives;
          } else if (Array.isArray(parsed.results)) {
            rewrittenObjectives = parsed.results;
          } else if (Array.isArray(parsed.data)) {
            rewrittenObjectives = parsed.data;
          } else {
            throw new Error('AI response does not contain an array in known fields');
          }
        } else {
          throw new Error('AI response is not an object with array data');
        }
      } else {
        rewrittenObjectives = parsed;
      }
    } catch (parseErr) {
      debugError('ai', 'Failed to parse AI response for Bloom rewrite', parseErr);
      return res.status(502).json({ 
        error: 'AI returned invalid JSON', 
        raw: result.substring(0, 500) 
      });
    }
    
    debug('ai', `Bloom rewrite successful: ${rewrittenObjectives.length} objectives`);
    
    // Cache the result
    const response = { original: objectives, rewritten: rewrittenObjectives };
    cacheService.setAi(cacheKey, response);
    
    res.json(response);
  } catch (err) {
    debugError('ai', 'Bloom rewrite failed', err);
    res.status(500).json({ error: `AI rewrite failed: ${err.message}` });
  }
});

// Propose learning objectives for a new skill
router.post('/propose-objectives', requireAuth, async (req, res) => {
  const { coordinate, name, parentDescription, siblings } = req.body;

  if (!name || !coordinate) {
    return res.status(400).json({ error: 'Skill name and coordinate are required' });
  }

  // Validate coordinate and skill name
  try {
    validateCoordinate(coordinate);
  } catch (err) {
    return res.status(400).json({ error: `Invalid coordinate: ${err.message}` });
  }

  try {
    validateSkillName(name);
  } catch (err) {
    return res.status(400).json({ error: `Invalid skill name: ${err.message}` });
  }

  debug('ai', `Proposing objectives for ${coordinate}: ${name}`);

  try {
    const userConfig = await getAIConfig();
    if (!userConfig?.apiKey) {
      return res.status(400).json({ error: 'AI API key not configured. Please set it in Settings.' });
    }

    const contextParts = [];
    if (parentDescription) {
      contextParts.push(`Parent node description: ${parentDescription}`);
    }
    if (siblings?.length) {
      contextParts.push(`Sibling skills: ${siblings.map(s => `${s.coordinate}: ${s.name}`).join(', ')}`);
    }

    const prompt = `You are proposing learning objectives for a new skill in the HPC Certification Forum skill tree.

SKILL: ${name}
COORDINATE: ${coordinate}

${contextParts.length ? 'CONTEXT:\n' + contextParts.join('\n') : ''}

Generate 4-8 learning objectives that cover this skill. The objectives should:

1. Follow the format: [Bloom's verb] [what] so that [why/context]
2. Be universal (not site/computer specific)
3. Cover a range from basic understanding to advanced application
4. Use appropriate Bloom's taxonomy verbs:
   - Remember: Define, List, Recall, Identify, Name, State
   - Understand: Describe, Explain, Summarise, Classify, Compare, Interpret
   - Apply: Use, Implement, Execute, Solve, Demonstrate, Calculate
   - Analyse: Analyse, Compare, Contrast, Differentiate, Distinguish, Examine
   - Evaluate: Evaluate, Justify, Critique, Argue, Assess, Recommend
   - Create: Design, Construct, Develop, Formulate, Generate, Propose
5. Start with foundational knowledge and progress to deeper understanding

Return ONLY a JSON array of strings. No explanation, no markdown.`;

    const result = await aiService.complete(prompt, userConfig);

    let proposedObjectives;
    try {
      const jsonMatch = result.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || result.match(/\[[\s\S]*\]/);
      const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : result;
      proposedObjectives = JSON.parse(jsonStr);
      if (!Array.isArray(proposedObjectives)) {
        throw new Error('AI response is not an array');
      }
    } catch (parseErr) {
      debugError('ai', 'Failed to parse AI response for propose objectives', parseErr);
      return res.status(502).json({ error: 'AI returned invalid JSON', raw: result.substring(0, 500) });
    }

    debug('ai', `Proposed ${proposedObjectives.length} objectives for ${coordinate}`);
    res.json({ objectives: proposedObjectives });
  } catch (err) {
    debugError('ai', 'Propose objectives failed', err);
    res.status(500).json({ error: `AI proposal failed: ${err.message}` });
  }
});

// AI Magic: Intelligent skill naming and completion
router.post('/magic-skill-naming', requireAuth, async (req, res) => {
  const { name, parentCoordinate, existingTree } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Skill name is required' });
  }

  debug('ai', `AI Magic for skill: ${name} (parent: ${parentCoordinate || 'none'})`);

  try {
    const userConfig = await getAIConfig();
    if (!userConfig?.apiKey) {
      return res.status(400).json({ error: 'AI API key not configured. Please set it in Settings.' });
    }

    // Check cache first
    const cacheKey = cacheService.generateAiCacheKey(
      `magic-skill-naming:${name}:${parentCoordinate}:${JSON.stringify(existingTree)}`,
      userConfig
    );
    const cachedResult = cacheService.getAi(cacheKey);
    if (cachedResult) {
      debug('ai', `AI Magic cache hit for ${name}`);
      return res.json(cachedResult);
    }

    // Analyze the skill tree structure for coordinate suggestions
    let contextParts = [];
    if (existingTree) {
      const findParentInfo = (node, targetCoord) => {
        if (node.coordinate === targetCoord) {
          return node;
        }
        if (node.children) {
          for (const child of node.children) {
            const found = findParentInfo(child, targetCoord);
            if (found) return found;
          }
        }
        return null;
      };

      const parentNode = parentCoordinate ? findParentInfo(existingTree, parentCoordinate) : null;
      if (parentNode) {
        contextParts.push(`Parent skill: ${parentNode.coordinate} - ${parentNode.name}`);
        if (parentNode.branch && parentNode.branch !== parentNode.coordinate) {
          contextParts.push(`Parent branch: ${parentNode.branch}`);
        }
      }
    }

    // Child skills info from parent for coordinate generation
    let childSkillsInfo = [];
    if (parentCoordinate && existingTree) {
      const findParentAndChildren = (node, targetCoord) => {
        if (node.coordinate === targetCoord) {
          return node;
        }
        if (node.children) {
          for (const child of node.children) {
            const found = findParentAndChildren(child, targetCoord);
            if (found) return found;
          }
        }
        return null;
      };

      const parentNode = findParentAndChildren(existingTree, parentCoordinate);
      if (parentNode && parentNode.children) {
        childSkillsInfo = parentNode.children.map(child => ({
          coordinate: child.coordinate,
          name: child.name
        }));
        if (childSkillsInfo.length > 0) {
          contextParts.push(`Existing siblings: ${childSkillsInfo.map(s => `${s.coordinate}: ${s.name}`).join(', ')}`);
        }
      }
    }

    const prompt = `You are an expert in HPC (High Performance Computing) skill tree organization and educational curriculum design.

TASK: Analyze the given skill name and provide intelligent suggestions for the HPCCF skill tree.

USER INPUT SKILL: "${name}"
PARENT: ${parentCoordinate || 'Not specified'}

${contextParts.length ? 'CURRENT TREE CONTEXT:\n' + contextParts.join('\n') : ''}

ANALYSIS REQUIRED:

1. SUGGESTED NAME: Improve the skill name to be more specific, accurate, and consistent with HPC terminology while keeping the original intent.

2. SUGGESTED COORDINATE: 
    - If parent coordinate is provided, determine the next available coordinate as a decimal suffix (e.g., if parent is K1 and children are K1.1, K1.2, then suggest K1.3)
    - If no parent is provided, suggest an appropriate coordinate based on skill content and HPC branch structure
    - Branch codes: K (Knowledge), USE (Use), SD (Software Development), PE (Performance Engineering), ADM (Administration), BDA (Big Data Analytics), AI (Artificial Intelligence)
    - IMPORTANT: No period after the branch code! Always use format: BRANCHnumber.number (e.g., K3.4, SD3.4, USE2.1, PE1.5, ADM2.3, BDA4.2, AI3.1)
    - Use existing knowledge of HPC skill tree structure

3. SUGGESTED DESCRIPTION: Write a clear, concise 3-4 sentence description explaining:
   - What this skill covers
   - Why it's important in HPC context
   - Practical applications or considerations

4. SUGGESTED LEARNING OBJECTIVES: Generate 4-6 learning objectives following this format:
   [Bloom's verb] [what] so that [context/why]

Bloom's verbs: Define, List, Recall, Identify, Name, State (Remember) | Describe, Explain, Summarise, Classify, Compare, Interpret (Understand) | Use, Implement, Execute, Solve, Demonstrate, Calculate (Apply) | Analyse, Compare, Contrast, Differentiate, Distinguish, Examine (Analyse) | Evaluate, Justify, Critique, Argue, Assess, Recommend (Evaluate) | Design, Construct, Develop, Formulate, Generate, Propose (Create)

GUIDELINES:
- Keep objectives technical but accessible
- Focus on practical HPC applications
- Ensure objectives build from basic understanding to advanced application
- Make objectives universal (not system-specific)
- Each objective must start with a Bloom's verb
- Each objective must include "so that" for context

RETURN FORMAT (JSON ONLY):
{
  "suggestedName": "improved skill name",
  "suggestedCoordinate": "BRANCHnumber.number",
  "suggestedDescription": "clear description",
  "suggestedObjectives": ["objective 1", "objective 2", "objective 3", "objective 4", "objective 5"]
}

CRITICAL: suggestedCoordinate must NOT have a period after the branch code. Examples: K3.4, SD3.4, USE2.1, PE1.5. NEVER: K.3.4, SD.3.4, USE.2.1`;

    const result = await aiService.complete(prompt, userConfig);

    let magicResult;
    try {
      const jsonMatch = result.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || result.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : result;
      magicResult = JSON.parse(jsonStr);
      
      // Validate required fields
      if (!magicResult.suggestedName || !magicResult.suggestedCoordinate || !magicResult.suggestedObjectives) {
        throw new Error('AI response missing required fields');
      }
      
      // Ensure objectives is an array
      if (!Array.isArray(magicResult.suggestedObjectives)) {
        magicResult.suggestedObjectives = [];
      }
    } catch (parseErr) {
      debugError('ai', 'Failed to parse AI response for AI Magic', parseErr);
      return res.status(502).json({ 
        error: 'AI returned invalid JSON', 
        raw: result.substring(0, 500) 
      });
    }
    
    debug('ai', `AI Magic successful for ${name}: ${magicResult.suggestedCoordinate} - ${magicResult.suggestedName}`);
    
    // Cache the result
    const response = { ...magicResult };
    cacheService.setAi(cacheKey, response);
    
    res.json(response);
  } catch (err) {
    debugError('ai', 'AI Magic failed', err);
    res.status(500).json({ error: `AI magic failed: ${err.message}` });
  }
});

// Duplicate detection check
router.post('/check-duplicate', requireAuth, async (req, res) => {
  const { coordinate, name, description } = req.body;

  // Validate coordinate and name if provided
  if (coordinate) {
    try {
      validateCoordinate(coordinate);
    } catch (err) {
      return res.status(400).json({ error: `Invalid coordinate: ${err.message}` });
    }
  }

  if (name) {
    try {
      validateSkillName(name);
    } catch (err) {
      return res.status(400).json({ error: `Invalid skill name: ${err.message}` });
    }
  }

  debug('ai', `Duplicate check for ${coordinate}: ${name}`);

  try {
    const checks = {
      coordinateExists: false,
      nameSimilarity: [],
      semanticOverlap: []
    };

    // 1. Exact coordinate check
    if (global.skillTreeService) {
      const existingCoord = global.skillTreeService.getNodeByCoordinate(coordinate);
      if (existingCoord) {
        checks.coordinateExists = true;
        checks.existingCoordinate = { coordinate: existingCoord.coordinate, name: existingCoord.name };
      }

      // 2. Name similarity check
      const nameMatches = global.skillTreeService.findNodesByName(name);
      checks.nameSimilarity = nameMatches.map(n => ({
        coordinate: n.coordinate,
        name: n.name,
        match: 'exact'
      }));

      // 3. Semantic overlap check via RAG
      if (description && global.ragService) {
        try {
          const semanticResults = await global.ragService.retrieve(
            `${name} ${description}`,
            5
          );
          checks.semanticOverlap = semanticResults
            .filter(r => r.similarity >= 0.5)
            .map(r => ({
              coordinate: r.coordinate,
              name: r.name,
              similarity: r.similarity
            }));
          debug('ai', `Semantic check found ${checks.semanticOverlap.length} overlaps`);
        } catch (err) {
          debugError('ai', 'Semantic overlap check failed', err);
          // Don't fail the whole request if semantic check fails
        }
      }
    }

    debug('ai', `Duplicate check complete: coord_exists=${checks.coordinateExists}, name_matches=${checks.nameSimilarity.length}, semantic=${checks.semanticOverlap.length}`);
    res.json(checks);
  } catch (err) {
    debugError('ai', 'Duplicate check failed', err);
    res.status(500).json({ error: `Duplicate check failed: ${err.message}` });
  }
});

// AI test connection (admin only)
router.post('/test-connection', requireAuth, async (req, res) => {
  if (!req.user.is_admin) {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const { endpoint, apiKey, model } = req.body;

  debug('ai', 'Testing AI connection', { endpoint, model });

  try {
    const testService = new AIService();
    const success = await testService.testConnection({
      endpoint: endpoint || 'https://chat-ai.academiccloud.de/v1',
      apiKey,
      model: model || 'llama-3.3-70b-instruct'
    });

    debug('ai', `Connection test result: ${success ? 'SUCCESS' : 'FAILED'}`);
    res.json({ success });
  } catch (err) {
    debugError('ai', 'Connection test error', err);
    res.json({ success: false, error: err.message });
  }
});

// Course analysis
router.post('/analyse-course', requireAuth, async (req, res) => {
  const { courseContent } = req.body;

  try {
    validateCourseContent(courseContent);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  debug('ai', `Analysing course content (${courseContent.length} chars)`);

  try {
    const userConfig = await getAIConfig();
    if (!userConfig?.apiKey) {
      return res.status(400).json({ error: 'AI API key not configured. Please set it in Settings.' });
    }

    // Get skill tree context
    if (!global.skillTreeService) {
      return res.status(503).json({ error: 'Skill tree service not available' });
    }

    const skills = global.skillTreeService.getFlatList() || [];
    const skillTreeContext = skills.map(s => `${s.coordinate}: ${s.name}`).join('\n');
    debug('ai', `Course analysis with ${skills.length} skills in tree`);

    // Step 1: Matching pass
    const matchingPrompt = `Given the following HPC skill tree, identify which HPC technical skills are covered by this course content. Return a JSON list of: {coordinate, name, confidence ("high"|"medium"|"low"), evidence} where evidence is a short quote from the course that justifies the match.

IMPORTANT:
- Focus on HPC technical skills (parallel computing, GPU programming, distributed systems, cluster management, performance optimization, HPC software, etc.)
- Ignore mentions of certificates, credentials, administration, logistics, or institutional information
- Only include skills where the course actually teaches or explains the technical concept
- Use "high" confidence for core topics, "medium" for peripheral mentions

SKILL TREE:
${skillTreeContext}

COURSE CONTENT:
${courseContent}

Return ONLY a JSON array. No explanation, no markdown.`;

    const matchingResult = await aiService.completeText(matchingPrompt, userConfig);
    let matchedSkills;
    try {
      const jsonMatch = matchingResult.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || matchingResult.match(/\[[\s\S]*\]/);
      const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : matchingResult;
      matchedSkills = JSON.parse(jsonStr);
      if (!Array.isArray(matchedSkills)) throw new Error('Not an array');
    } catch {
      debugError('ai', 'Failed to parse matching pass result');
      matchedSkills = [];
    }

    debug('ai', `Matching pass: ${matchedSkills.length} skills found`);

    // Step 2: Gap analysis
    const gapPrompt = `Given the following HPC skill tree and course content, identify HPC-technical topics in the course that are NOT covered by any existing skill. For each gap, propose: {proposed_name, suggested_parent_coordinate, rationale}.

IMPORTANT CONSTRAINTS:
- ONLY propose gaps for HPC technical skills (parallel computing, GPU programming, distributed systems, cluster management, performance optimization, HPC software, etc.)
- REJECT topics like: certificates, administration, logistics, prerequisites, learning outcomes, course credentials, enrollment, scheduling, or institutional policies
- Focus on technical HPC computing concepts (e.g., MPI, CUDA, OpenMP, containers, job scheduling, performance tuning, parallel algorithms)
- If no HPC technical gaps exist, return an empty array

SKILL TREE:
${skillTreeContext}

COURSE CONTENT:
${courseContent}

Return ONLY a JSON array. No explanation, no markdown.`;

    const gapResult = await aiService.completeText(gapPrompt, userConfig);
    let gaps;
    try {
      const jsonMatch = gapResult.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || gapResult.match(/\[[\s\S]*\]/);
      const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : gapResult;
      gaps = JSON.parse(jsonStr);
      if (!Array.isArray(gaps)) throw new Error('Not an array');
    } catch {
      debugError('ai', 'Failed to parse gap analysis result');
      gaps = [];
    }

    // Filter out non-technical gaps as safety measure
    const nonTechnicalKeywords = [
      'certificate', 'certification', 'credential', 'diploma', 'administration',
      'enrollment', 'registration', 'logistics', 'scheduling', 'prerequisite',
      'learning outcome', 'assessment', 'evaluation', 'grade', 'course credit',
      'academic', 'institution', 'institutional', 'policy', 'admin'
    ];

    const filteredGaps = gaps.filter(gap => {
      const name = gap.proposed_name?.toLowerCase() || '';
      const rationale = gap.rationale?.toLowerCase() || '';
      const combinedText = name + ' ' + rationale;
      
      // Reject if contains non-technical keywords
      const hasNonTechnical = nonTechnicalKeywords.some(keyword => 
        combinedText.includes(keyword)
      );
      
      return !hasNonTechnical;
    });

    debug('ai', `Gap analysis: ${filteredGaps.length} HPC technical gaps identified (filtered ${gaps.length - filteredGaps.length} non-technical)`);

    res.json({
      matchedSkills,
      gaps: filteredGaps,
      rawMatching: matchingResult,
      rawGapAnalysis: gapResult
    });
  } catch (err) {
    debugError('ai', 'Course analysis failed', err);
    res.status(500).json({ error: `Course analysis failed: ${err.message}` });
  }
});

// CSV row validation
router.post('/validate-csv-row', requireAuth, async (req, res) => {
  const row = req.body;

  try {
    const issues = [];

    // 1. Coordinate validity
    if (global.skillTreeService) {
      const parent = global.skillTreeService.getNodeByCoordinate(row.parent_coordinate);
      if (!parent) {
        issues.push({ type: 'error', message: `Parent coordinate ${row.parent_coordinate} does not exist in the tree.` });
      }

      // 2. Coordinate conflict
      const existingCoord = global.skillTreeService.getNodeByCoordinate(row.coordinate);
      if (existingCoord) {
        issues.push({ type: 'error', message: `Coordinate ${row.coordinate} already exists as "${existingCoord.name}". Consider amending that skill instead.` });
      }

      // 3. Name duplicate
      const nameMatches = global.skillTreeService.findNodesByName(row.name);
      if (nameMatches.length > 0) {
        issues.push({ type: 'warning', message: `Similar skill names found: ${nameMatches.map(n => `${n.coordinate}: ${n.name}`).join(', ')}.` });
      }
    }

    // 4. Bloom's compliance check
    const bloomVerbs = [
      'define', 'list', 'recall', 'identify', 'name', 'state',
      'describe', 'explain', 'summarise', 'summarize', 'classify', 'compare', 'interpret',
      'use', 'implement', 'execute', 'solve', 'demonstrate', 'calculate',
      'analyse', 'analyze', 'contrast', 'differentiate', 'distinguish', 'examine',
      'evaluate', 'justify', 'critique', 'argue', 'assess', 'recommend',
      'design', 'construct', 'develop', 'formulate', 'generate', 'propose'
    ];
    
    const objectives = splitByPipe(row.learning_objectives || '');
    objectives.forEach((obj, i) => {
      const firstWord = getFirstWord(obj).toLowerCase();
      if (!bloomVerbs.includes(firstWord)) {
        issues.push({ type: 'warning', message: `Objective ${i + 1} may not start with a Bloom's verb: "${obj.substring(0, 50)}${obj.length > 50 ? '...' : ''}"` });
      }
      if (!obj.toLowerCase().includes('so that')) {
        issues.push({ type: 'warning', message: `Objective ${i + 1} is missing "so that" clause: "${obj.substring(0, 50)}${obj.length > 50 ? '...' : ''}"` });
      }
    });

    // 5. Internal requirements validity
    if (global.skillTreeService) {
      const internalRefs = splitByPipe(row.internal_requirements || '');
      for (const ref of internalRefs) {
        const refNode = global.skillTreeService.getNodeByCoordinate(ref);
        if (!refNode) {
          issues.push({ type: 'error', message: `Internal requirement coordinate ${ref} does not exist.` });
        }
      }

      // 6. Semantic overlap check
      if (row.description && global.ragService) {
        try {
          const semanticResults = await global.ragService.retrieve(
            `${row.name} ${row.description}`,
            3
          );
          for (const r of semanticResults) {
            if (r.similarity > 0.70) {
              issues.push({ 
                type: r.similarity > 0.85 ? 'error' : 'warning', 
                message: `Possible overlap with ${r.coordinate}: ${r.name} (similarity: ${(r.similarity * 100).toFixed(0)}%)` 
              });
            }
          }
        } catch (err) {
          debugError('ai', 'Semantic overlap check in CSV validation failed', err);
        }
      }
    }

    // Determine status
    const hasErrors = issues.some(i => i.type === 'error');
    const hasWarnings = issues.some(i => i.type === 'warning');
    
    let level = 'ready';
    if (hasErrors) level = 'conflict';
    else if (hasWarnings) level = 'warning';

    debug('ai', `CSV row validation for ${row.coordinate}: ${level} (${issues.length} issues)`);
    res.json({ level, messages: issues });
  } catch (err) {
    debugError('ai', 'CSV row validation failed', err);
    res.status(500).json({ error: `Validation failed: ${err.message}` });
  }
});

module.exports = router;
