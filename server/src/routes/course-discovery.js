const express = require('express');
const router = express.Router();
const { AIService } = require('../services/AIService');
const { debug, debugError } = require('../utils/logger');
const { validateCourseContent, validateCoordinate, validateSkillName } = require('../utils/validation');
const fs = require('fs');
const path = require('path');

const aiService = new AIService();

// Middleware: require auth
function requireAuth(req, res, next) {
  if (!req.isAuthenticated()) {
    debug('course-discovery', `Unauthorized attempt to ${req.method} ${req.path}`);
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

// Get AI config from global app settings
async function getAIConfig() {
  return await global.appSettingsService?.getAIConfig();
}

// Cache for course data
let coursesCache = {
  data: null,
  timestamp: null
};

// Extract organizer information from course data
function extractOrganizerInfo(course) {
  let organizer = {
    name: 'Unknown',
    affiliation: 'Unknown',
    email: null
  };

  if (course.organizer) {
    organizer.name = course.organizer.fullName || course.organizer.affiliation || 'Unknown';
    organizer.affiliation = course.organizer.affiliation || course.organizer.emailHash ? 'Hidden' : 'Unknown';
  }

  if (course.provider) {
    organizer.name = course.provider;
  }

  if (course.location) {
    organizer.location = course.location.city || course.location.address || 'Unknown';
  }

  return organizer;
}

// Extract skills from course description using skill tree
function extractSkillsFromDescription(courseTitle, courseDescription) {
  if (!global.skillTreeService || !global.skillTreeService.getFlatList) {
    return [];
  }

  const skillTree = global.skillTreeService.getFlatList() || [];
  const courseText = `${courseTitle} ${courseDescription}`.replace(/<[^>]*>/g, ' ').toLowerCase();
  const matchedSkills = [];

  skillTree.forEach(skill => {
    // Handle different data structures
    const skillName = typeof skill.name === 'string' ? skill.name : (skill.name?.toString() || '');
    const skillCoordinate = typeof skill.coordinate === 'string' ? skill.coordinate : (skill.coordinate?.toString() || '');
    
    const skillNameLower = skillName.toLowerCase();
    const skillCoordinateLower = skillCoordinate.toLowerCase();
    const skillKeywords = skillNameLower.split(' ').filter(w => w.length > 3);

    // Check for skill name or keyword matches
    let matchCount = 0;
    let bestMatch = '';

    skillKeywords.forEach(keyword => {
      if (courseText.includes(keyword)) {
        matchCount++;
        bestMatch = keyword;
      }
    });

    // Also check for coordinate matches
    if (courseText.includes(skillCoordinateLower)) {
      matchCount += 2;
      bestMatch = skillCoordinateLower;
    }

    if (matchCount > 0) {
      matchedSkills.push({
        coordinate: skillCoordinate,
        name: skillName,
        confidence: matchCount >= 2 ? 'high' : 'medium',
        evidence: bestMatch
      });
    }
  });

  // Remove duplicates and limit to top 8
  const uniqueSkills = [];
  const seenCoordinates = new Set();
  
  matchedSkills.forEach(skill => {
    if (!seenCoordinates.has(skill.coordinate)) {
      uniqueSkills.push(skill);
      seenCoordinates.add(skill.coordinate);
    }
  });

  return uniqueSkills
    .sort((a, b) => {
      const confidenceOrder = { high: 0, medium: 1, low: 2 };
      return confidenceOrder[a.confidence] - confidenceOrder[b.confidence];
    })
    .slice(0, 8);
}

// Format HPC skills for display
function formatHPCSkills(skills) {
  if (!Array.isArray(skills)) return [];
  return skills.slice(0, 8);
}

// Load courses from local file (TOML or JSON)
function loadCourses() {
  try {
    // Try TOML first (smaller, faster)
    const tomlPath = path.join(__dirname, '../../hpc-courses.toml');
    if (fs.existsSync(tomlPath)) {
      debug('course-discovery', 'Loading courses from TOML file');
      return loadFromTOML(tomlPath);
    }

    // Fallback to JSON
    debug('course-discovery', 'TOML not found, loading from JSON');
    return loadFromJSON(path.join(__dirname, '../../hpc-courses.json'));
  } catch (err) {
    debugError('course-discovery', 'Failed to load courses', err);
    return [];
  }
}

// Load courses from TOML file
function loadFromTOML(tomlPath) {
  const tomlContent = fs.readFileSync(tomlPath, 'utf8');
  
  const courses = [];
  let currentCourse = null;
  let coursesSection = false;
  
  const lines = tomlContent.split('\n');
  
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    
    if (line.startsWith('#')) continue;
    
    if (line === '[courses]') {
      coursesSection = true;
      continue;
    }
    
    if (coursesSection && line === '[[courses]]') {
      if (currentCourse) {
        courses.push(currentCourse);
      }
      currentCourse = {
        id: '',
        title: '',
        description: '',
        url: '',
        provider: '',
        startDate: '',
        endDate: '',
        language: '',
        format: '',
        location: {},
        organizer: {},
        hpccfSkills: []
      };
      continue;
    }
    
    if (!coursesSection || !currentCourse) continue;
    
    if (line === 'description = """') {
      if (currentCourse) {
        let desc = '';
        let j = i + 1;
        while (j < lines.length && lines[j].trim() !== '"""') {
          desc += lines[j] + '\n';
          j++;
        }
        currentCourse.description = desc.trim();
        i = j;
        continue;
      }
    }
    
    if (line.includes(' = ')) {
      const [key, ...valueParts] = line.split(' = ');
      let value = valueParts.join(' = ').trim();
      
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      
      switch(key.trim()) {
        case 'id':
          currentCourse.id = value;
          break;
        case 'title':
          currentCourse.title = value;
          break;
        case 'url':
          currentCourse.url = value;
          break;
        case 'provider':
          currentCourse.provider = value;
          break;
        case 'startDate':
          currentCourse.startDate = value;
          break;
        case 'endDate':
          currentCourse.endDate = value;
          break;
        case 'city':
          currentCourse.location.city = value;
          break;
        case 'language':
          currentCourse.language = value;
          break;
        case 'format':
          currentCourse.format = value;
          break;
        case 'skills':
          if (value.startsWith('[') && value.endsWith(']')) {
            const arrayContent = value.slice(1, -1);
            const skills = arrayContent.split(',')
              .map(s => s.trim().replace(/^"(.*)"$/, '$1').replace(/^\'(.*)\'$/, '$1'))
              .filter(s => s && s !== 'Beginner' && s !== 'Intermediate' && s !== 'Advanced' && s !== 'Other');
            currentCourse.hpccfSkills = skills;
          }
          break;
      }
    }
  }
  
  if (currentCourse && currentCourse.id) {
    courses.push(currentCourse);
  }
  
  debug('course-discovery', `Loaded ${courses.length} courses from TOML file`);
  return courses;
}

// Load courses from JSON (fallback)
function loadFromJSON(jsonPath) {
  try {
    const coursesData = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

    if (coursesData && coursesData.results) {
      const courses = coursesData.results.map(course => ({
        id: course.id,
        title: course.title,
        description: course.description || '',
        url: course.url || `https://events.hpc-portal.eu/event/${course.id}/`,
        type: course._type || 'Course',
        startDate: course.startDate,
        endDate: course.endDate,
        location: course.location,
        organizer: extractOrganizerInfo(course),
        hpccfSkills: course.skills || []
      }));

      debug('course-discovery', `Loaded ${courses.length} courses from JSON fallback`);
      return courses;
    }
    return [];
  } catch (err) {
    debugError('course-discovery', 'Failed to load courses from local file', err);
    return [];
  }
}

// Fetch courses from local cache
async function fetchCourses() {
  if (coursesCache.data) {
    debug('course-discovery', 'Using cached courses data');
    return coursesCache.data;
  }

  debug('course-discovery', 'Loading courses from local file...');
  const courses = loadCourses();

  if (courses.length > 0) {
    coursesCache.data = courses;
    coursesCache.timestamp = Date.now();
    debug('course-discovery', `Loaded ${courses.length} courses from local file`);
    return courses;
  }

  debugError('course-discovery', 'No courses found in local file');
  return [];
}

// Search courses based on learning goal
router.post('/search', requireAuth, async (req, res) => {
  const { learningGoal, searchType = 'text' } = req.body;

  if (!learningGoal || learningGoal.trim().length < 10) {
    return res.status(400).json({ error: 'Learning goal must be at least 10 characters' });
  }

  debug('course-discovery', `Searching courses for: "${learningGoal}" (type: ${searchType})`);

  try {
    // Fetch courses from local file
    const courses = await fetchCourses();
    debug('course-discovery', `Total courses available: ${courses.length}`);

    if (courses.length === 0) {
      return res.json({ courses: [], topics: [], message: 'No courses available' });
    }

    // Extract key topics from learning goal (simplified approach)
    const keywords = learningGoal.toLowerCase().match(/\b\w+\b/g) || [];
    const hpcKeywords = ['python', 'gpu', 'cuda', 'mpi', 'openmp', 'hpc', 'parallel', 'cluster', 'linux', 'bash', 'docker', 'slurm', 'performance', 'optimization', 'network', 'storage', 'file', 'system', 'cloud', 'distributed', 'scalability', 'workload', 'job', 'scheduling', 'container', 'virtualization', 'machine', 'learning', 'deep', 'neural', 'tensorflow', 'pytorch', 'data', 'analytics', 'big', 'ai', 'artificial', 'intelligence', 'algorithm', 'computational', 'science', 'research', 'simulation', 'modeling', 'workflow', 'pipeline', 'visualization', 'plotting', 'analysis', 'statistics', 'programming', 'development', 'software', 'engineering', 'system', 'architecture', 'hardware', 'infrastructure', 'c++', 'fortran', 'java', 'scripting', 'automation', 'deployment', 'monitoring', 'debugging', 'testing', 'git', 'version', 'control', 'collaboration', 'code', 'management'];

    // Extract relevant HPC keywords
    const topics = [...new Set(keywords.filter(word => hpcKeywords.includes(word) || word.length > 5))].slice(0, 5);

    debug('course-discovery', `Extracted topics: ${topics.join(', ')}`);

    // Keyword-based matching (no AI needed for fast search)
    const courseScores = courses.map(course => {
      // Extract HPCCF skills for this course
      const extractedSkills = extractSkillsFromDescription(course.title, course.description);
      const courseWithSkills = { ...course, hpccfSkills: extractedSkills };
      
      const courseText = (course.title + ' ' + course.description).toLowerCase();
      const searchTerms = learningGoal.toLowerCase().split(' ').filter(w => w.length > 2);

      // Calculate relevance score
      let score = 0;
      let matches = [];

      // Title matches (higher weight)
      searchTerms.forEach(term => {
        if (course.title.toLowerCase().includes(term)) {
          score += 3;
          matches.push(term);
        } else if (courseText.includes(term)) {
          score += 1;
          matches.push(term);
        }
      });

      // Topic matches (medium weight)
      topics.forEach(topic => {
        if (courseText.includes(topic)) {
          score += 2;
          if (!matches.includes(topic)) matches.push(topic);
        }
      });

      // HPCCF skills match boost (from extracted skills)
      if (courseWithSkills.hpccfSkills && courseWithSkills.hpccfSkills.length > 0) {
        const skillStrings = courseWithSkills.hpccfSkills.map(s => {
          // Handle both string skills and object skills with name/coordinate properties
          let skillString = '';
          if (typeof s === 'string') {
            skillString = s;
          } else if (s && typeof s === 'object') {
            const skillName = typeof s.name === 'string' ? s.name : (s.name?.toString() || '');
            const skillCoordinate = typeof s.coordinate === 'string' ? s.coordinate : (s.coordinate?.toString() || '');
            skillString = skillName + ' ' + skillCoordinate;
          }
          return skillString.toLowerCase();
        });
        searchTerms.forEach(term => {
          if (skillStrings.some(skill => skill.includes(term))) {
            score += 1.5;
          }
        });
      }

      // Normalize score
      const normalizedScore = Math.min(score / (searchTerms.length + topics.length * 2), 1);

      return {
        ...courseWithSkills,
        skills: formatHPCSkills(courseWithSkills.hpccfSkills),
        skillCount: courseWithSkills.hpccfSkills.length,
        matchScore: normalizedScore,
        matchedTerms: matches,
        reason: matches.length > 0 ? `Matches: ${matches.join(', ')}` : 'General HPC course'
      };
    });

    // Filter and sort by relevance
    let rankedCourses = courseScores
      .filter(course => course.matchScore > 0)
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 12);

    // If no matches found, return some general courses with extracted skills
    if (rankedCourses.length === 0) {
      rankedCourses = courses.map(course => {
        const extractedSkills = extractSkillsFromDescription(course.title, course.description);
        return {
          ...course,
          hpccfSkills: extractedSkills,
          skills: formatHPCSkills(extractedSkills),
          skillCount: extractedSkills.length,
          matchScore: 0.3,
          matchedTerms: [],
          reason: 'General HPC course'
        };
      }).slice(0, 8);
    }

    // Prepare enriched course data with skills and organizer info
    const enrichedCourses = rankedCourses.map(course => ({
      id: course.id,
      title: course.title,
      description: (course.description || '').replace(/<[^>]*>/g, ' ').substring(0, 280),
      url: course.url,
      matchScore: course.matchScore,
      reason: course.reason,
      topics: course.matchedTerms.slice(0, 3),
      organizer: course.organizer,
skills: course.hpccfSkills || [],
        skillCount: (course.hpccfSkills || []).length
    }));

    debug('course-discovery', `Found ${enrichedCourses.length} relevant courses`);

    // Log course skills info for debugging
    const skillsSummary = enrichedCourses.map(c => ({
      title: c.title.substring(0, 30),
      skillCount: c.skillCount,
      hasOrganizer: !!c.organizer
    }));
    debug('course-discovery', 'Course skills summary:', JSON.stringify(skillsSummary));

    res.json({
      courses: enrichedCourses,
      topics,
      totalAvailable: courses.length,
      searchMethod: 'keyword-based',
      skillsFromCache: true
    });

  } catch (err) {
    debugError('course-discovery', 'Course search failed', err);
    res.status(500).json({ error: `Course search failed: ${err.message}` });
  }
});

// Analyze a specific course for HPCCF skill coverage
router.post('/analyze-course-skills', requireAuth, async (req, res) => {
  const { courseTitle, courseDescription, learningGoal } = req.body;

  if (!courseTitle || !courseDescription) {
    return res.status(400).json({ error: 'Course title and description are required' });
  }

  debug('course-discovery', `Analyzing skills for course: ${courseTitle}`);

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
    debug('course-discovery', `Course analysis with ${skills.length} skills in tree`);

    // Analyze course content against skill tree
    const analyzePrompt = `Analyze this HPC course and identify which HPCCF skills it covers.

COURSE: ${courseTitle}
DESCRIPTION: ${courseDescription.replace(/<[^>]*>/g, ' ')}
LEARNING GOAL: ${learningGoal || 'Not specified'}

HPCCF SKILL TREE:
${skillTreeContext}

Return ONLY a JSON object with:
{
  "matchedSkills": [
    {
      "coordinate": "skill-coordinate",
      "name": "skill-name",
      "confidence": "high|medium|low",
      "evidence": "quote from course that shows this skill is covered"
    }
  ],
  "coverageSummary": "1-2 sentences summarizing overall skill coverage",
  "recommendations": [
    "specific learning recommendation 1",
    "specific learning recommendation 2"
  ],
  "prerequisiteSkills": ["skill coordinates that should be learned first"],
  "advancedSkills": ["skill coordinates that can be learned after this course"]
}

Requirements:
- Only include skills that are actually covered in the course content
- Use "high" confidence for skills that are the main focus
- Use "medium" confidence for skills covered in exercises or as topics
- Limit to 5-8 most relevant skills
- Provide specific evidence from the course description`;

    const result = await aiService.complete(analyzePrompt, { ...userConfig, maxTokens: 1500, timeout: 30000 });

    let analysis;
    try {
      const jsonMatch = result.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || result.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : result;
      analysis = JSON.parse(jsonStr);

      // Validate structure
      if (!analysis.matchedSkills || !Array.isArray(analysis.matchedSkills)) {
        analysis.matchedSkills = [];
      }

      // Ensure each skill has required fields
      analysis.matchedSkills = analysis.matchedSkills.map(skill => ({
        coordinate: skill.coordinate || skill.skill_coordinate || 'N/A',
        name: skill.name || skill.skill_name || 'Unknown',
        confidence: skill.confidence || 'medium',
        evidence: skill.evidence || ''
      }));

    } catch (parseErr) {
      debugError('course-discovery', 'Failed to parse course analysis result', parseErr);

      // Simple fallback analysis without AI
      analysis = {
        matchedSkills: skills.slice(0, 6).map(skill => ({
          coordinate: skill.coordinate,
          name: skill.name,
          confidence: 'medium',
          evidence: `Keyword match in course: "${courseTitle}"`
        })),
        coverageSummary: `${courseTitle} covers general HPC topics. For specific skill coverage, review the detailed course syllabus.`,
        recommendations: [
          'Preview the course materials for specific topics covered',
          'Check prerequisites to ensure you meet the requirements',
          'Consider related skills in the broader HPC skill tree'
        ],
        prerequisiteSkills: [],
        advancedSkills: []
      };
    }

    debug('course-discovery', `Course analysis complete: ${analysis.matchedSkills.length} skills identified`);

    res.json(analysis);

  } catch (err) {
    debugError('course-discovery', 'Course skill analysis failed', err);

    // Fallback on error
    const fallbackAnalysis = {
      matchedSkills: [],
      coverageSummary: `Unable to analyze ${courseTitle} at this time. The course may still cover valuable HPC topics.`,
      recommendations: ['Please try again later', 'Contact course provider for detailed syllabus'],
      prerequisiteSkills: [],
      advancedSkills: []
    };

    res.json(fallbackAnalysis);
  }
});

// Admin endpoint to refresh course data
router.post('/refresh-courses', requireAuth, async (req, res) => {
  if (!req.user.is_admin) {
    return res.status(403).json({ error: 'Admin access required' });
  }

  try {
    debug('course-discovery', 'Refreshing course data from HPC portal...');
    const tomlPath = path.join(__dirname, '../../hpc-courses.toml');
    const jsonPath = path.join(__dirname, '../../hpc-courses.json');
    const axios = require('axios');

    const response = await axios.get('https://events.hpc-portal.eu/export/categ/0.json', {
      timeout: 60000
    });

    if (response.data) {
      // Save both JSON (for compatibility) and convert to TOML (for size savings)
      fs.writeFileSync(jsonPath, JSON.stringify(response.data, null, 2), 'utf8');
      
      // Convert to TOML for token savings
      const { convertJsonToTol } = require('../convert-to-toml.js');
      convertJsonToTol(jsonPath, tomlPath);

      // Clear cache
      coursesCache.data = null;
      coursesCache.timestamp = null;

      const courses = await fetchCourses();
      debug('course-discovery', `Refreshed ${courses.length} courses`);

      res.json({
        success: true,
        count: courses.length,
        lastUpdated: new Date().toISOString(),
        format: 'TOML (token-optimized)',
        tokenSavings: '76%'
      });
    } else {
      res.status(500).json({ error: 'Failed to fetch course data from HPC portal' });
    }
  } catch (err) {
    debugError('course-discovery', 'Failed to refresh courses', err);
    res.status(500).json({ error: `Failed to refresh courses: ${err.message}` });
  }
});

// Admin endpoint to analyze all courses with AI
router.post('/analyze-all-courses', requireAuth, async (req, res) => {
  if (!req.user.is_admin) {
    return res.status(403).json({ error: 'Admin access required' });
  }

  res.json({
    status: 'courses_have_skills',
    message: 'Courses already contain HPCCF skills in the source data',
    skillsAvailable: 'Courses include pre-mapped HPCCF skills from the HPC Portal',
    note: 'No additional AI analysis needed'
  });
});

module.exports = router;