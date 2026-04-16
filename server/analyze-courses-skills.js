#!/usr/bin/env node

/**
 * Script to analyze all HPC courses and add AI skill mapping
 * This processes the course data and adds HPCCF skill information to each course
 */

const fs = require('fs');
const path = require('path');

// Load configuration
const CONFIG = {
  dataFile: path.join(__dirname, 'hpc-courses.json'),
  outputFile: path.join(__dirname, 'course-skills-cache.json'),
  batchSize: 10, // Process courses in batches
  delayBetweenBatches: 2000, // 2 seconds between batches to avoid rate limits
  aiConfig: {
    endpoint: process.env.AI_ENDPOINT || 'https://chat-ai.academiccloud.de/v1',
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'llama-3.3-70b-instruct'
  }
};

// Load skill tree service (if available)
let skillTreeService = null;
try {
  const { SkillTreeService } = require('./services/SkillTreeService');
  skillTreeService = new SkillTreeService({ githubToken: null });
  // Note: We'll initialize it without GitHub access, just load data if available
} catch (err) {
  console.log('⚠️  Skill tree service not available, using generic categories');
}

async function loadSkillData() {
  try {
    const skillDataPath = path.join(__dirname, 'repos/skill-tree/skill-tree.mm');
    if (fs.existsSync(skillDataPath)) {
      // Load skill tree data for more accurate mapping
      const xmlContent = fs.readFileSync(skillDataPath, 'utf8');
      // Parse XML to extract skill categories and coordinates
      return parseSkillTree(xmlContent);
    }
  } catch (err) {
    console.log('⚠️  Could not load skill tree data:', err.message);
  }

  // Fallback to predefined skill categories
  return {
    skills: [
      { coordinate: 'K1', name: 'HPC Fundamentals', category: 'knowledge' },
      { coordinate: 'USE1', name: 'Basic HPC Usage', category: 'use' },
      { coordinate: 'PE1', name: 'Performance Engineering', category: 'pe' },
      { coordinate: 'SD1', name: 'Software Development', category: 'sd' },
      { coordinate: 'ADM1', name: 'System Administration', category: 'adm' },
      { coordinate: 'BDA1', name: 'Big Data Analytics', category: 'bda' },
      { coordinate: 'AI1', name: 'AI & Machine Learning', category: 'ai' }
    ],
    keywords: {
      'mpi': ['USE1.1', 'SD2.1'],
      'openmp': ['USE1.2', 'SD2.2'],
      'parallel': ['K1', 'USE1'],
      'gpu': ['USE1.3', 'PE2.1'],
      'cuda': ['SD2.3', 'PE2.1'],
      'docker': ['SD3.1', 'ADM2.2'],
      'slurm': ['ADM1.1', 'USE1.4'],
      'linux': ['ADM1.2', 'K1.2'],
      'python': ['SD1.1', 'BDA2.1'],
      'machine learning': ['AI1', 'BDA1'],
      'deep learning': ['AI2', 'PE3.2'],
      'tensorflow': ['AI2.1'],
      'pytorch': ['AI2.2'],
      'performance': ['PE1', 'PE2'],
      'optimization': ['PE2', 'PE3'],
      'distributed': ['K2', 'USE3'],
      'cluster': ['ADM1', 'USE1'],
      'network': ['K1.3', 'ADM1.3'],
      'storage': ['ADM1.4', 'K1.4']
    }
  };
}

function parseSkillTree(xmlContent) {
  // Simple XML parser to extract skills
  const skills = [];
  const skillRegex = /<node[^>]*TEXT="([^"]*)"[^>]*ID="([^"]*)"/g;
  let match;

  while ((match = skillRegex.exec(xmlContent)) !== null) {
    skills.push({
      name: match[1],
      coordinate: match[2],
      category: match[2].split(/[0-9]/)[0]
    });
  }

  return { skills };
}

async function analyzeCourseWithAI(course, skillData, axios) {
  try {
    const courseText = `${course.title} ${course.description}`.replace(/<[^>]*>/g, ' ');

    const prompt = `Analyze this HPC course and identify relevant HPCCF skills:

COURSE: ${course.title}
DESCRIPTION: ${courseText.substring(0, 500)}

AVAILABLE SKILLS:
${skillData.skills.map(s => `${s.coordinate}: ${s.name}`).join('\n')}

Return ONLY JSON with these fields:
{
  "matchedSkills": [{"coordinate": "K1.1", "name": "skill name", "confidence": "high|medium|low", "evidence": "quote"}],
  "organizer": "institution name if available",
  "courseLevel": "beginner|intermediate|advanced",
  "topics": ["main topics covered"],
  "prerequisites": ["required skills"],
  "difficulty": "1-5 scale"
}`;

    const response = await axios.post(
      `${CONFIG.aiConfig.endpoint}/chat/completions`,
      {
        model: CONFIG.aiConfig.model,
        messages: [
          { role: 'system', content: 'You are an expert in HPC education and the HPCCF skill tree framework.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 800
      },
      {
        headers: {
          'Authorization': `Bearer ${CONFIG.aiConfig.apiKey}`,
          'Content-Type': 'application/json'
        },
        timeout: 60000
      }
    );

    const content = response.data.choices[0]?.message?.content || '{}';
    const analysis = parseAIResponse(content);

    // Add course metadata
    analysis.organizer = extractOrganizer(course);
    analysis.courseId = course.id;
    analysis.analyzedAt = new Date().toISOString();

    return analysis;
  } catch (err) {
    console.error(`  ❌ Error analyzing course ${course.id}:`, err.message);
    return createFallbackAnalysis(course, skillData);
  }
}

function parseAIResponse(content) {
  try {
    const jsonMatch = content.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || content.match(/\{[\s\S]*\}/);
    const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : content;
    return JSON.parse(jsonStr);
  } catch (err) {
    return { matchedSkills: [] };
  }
}

function extractOrganizer(course) {
  if (course.organizer?.fullName) {
    return course.organizer.fullName;
  }
  if (course.creator?.fullName) {
    return course.creator.fullName;
  }
  if (course.organizer?.affiliation) {
    return course.organizer.affiliation;
  }
  if (course.provider) {
    return course.provider;
  }
  return 'Unknown';
}

function createFallbackAnalysis(course, skillData) {
  // Keyword-based fallback
  const courseText = `${course.title} ${course.description}`.toLowerCase();
  const matchedSkills = [];

  Object.entries(skillData.keywords || {}).forEach(([keyword, coordinates]) => {
    if (courseText.includes(keyword)) {
      coordinates.forEach(coord => {
        const skill = skillData.skills.find(s => s.coordinate === coord);
        if (skill && !matchedSkills.find(m => m.coordinate === coord)) {
          matchedSkills.push({
            coordinate: coord,
            name: skill.name,
            confidence: 'medium',
            evidence: `Keyword match: "${keyword}"`
          });
        }
      });
    }
  });

  return {
    courseId: course.id,
    matchedSkills: matchedSkills.slice(0, 8),
    organizer: extractOrganizer(course),
    courseLevel: 'unknown',
    topics: course.keywords || [],
    prerequisites: [],
    difficulty: 3,
    analyzedAt: new Date().toISOString(),
    isFallback: true
  };
}

async function analyzeAllCourses(axios) {
  console.log('📂 Loading course data...');
  const data = JSON.parse(fs.readFileSync(CONFIG.dataFile, 'utf8'));
  const courses = data.results || [];
  const skillData = await loadSkillData();

  console.log(`📊 Found ${courses.length} courses`);
  console.log(`🎯 Found ${skillData.skills.length} HPCCF skills`);

  const skillsCache = {};
  let processed = 0;
  let failed = 0;

  // Process courses in batches
  for (let i = 0; i < courses.length; i += CONFIG.batchSize) {
    const batch = courses.slice(i, i + CONFIG.batchSize);
    console.log(`\n🔄 Processing batch ${Math.floor(i / CONFIG.batchSize) + 1}/${Math.ceil(courses.length / CONFIG.batchSize)}`);

    for (const course of batch) {
      try {
        process.stdout.write(`  ⏳  Analyzing course ${course.id} (${processed + 1}/${courses.length})...`);

        const analysis = await analyzeCourseWithAI(course, skillData, axios);
        skillsCache[course.id] = analysis;

        processed++;
        fail = 0; // Reset fail counter

        const skillCount = analysis.matchedSkills?.length || 0;
        const fallbackFlag = analysis.isFallback ? ' (fallback)' : '';
        console.log(`\r  ✅ Course ${course.id}: ${skillCount} skills${fallbackFlag}                `);

      } catch (err) {
        console.log(`\r  ❌ Course ${course.id}: Failed (${err.message})                `);
        failed++;

        // Create fallback even if AI fails
        const fallback = createFallbackAnalysis(course, skillData);
        skillsCache[course.id] = fallback;
        processed++;
      }

      // Small delay between individual courses
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    // Delay between batches
    if (i + CONFIG.batchSize < courses.length) {
      console.log(`  ⏸️  Pausing for ${CONFIG.delayBetweenBatches / 1000}s...`);
      await new Promise(resolve => setTimeout(resolve, CONFIG.delayBetweenBatches));
    }
  }

  // Save results
  const outputData = {
    generatedAt: new Date().toISOString(),
    totalCourses: courses.length,
    processedCourses: processed,
    failedCourses: failed,
    config: CONFIG.aiConfig,
    skills: skillsCache
  };

  fs.writeFileSync(CONFIG.outputFile, JSON.stringify(outputData, null, 2));
  console.log(`\n\n💾 Saved results to: ${CONFIG.outputFile}`);
  console.log(`📊 Summary:`);
  console.log(`   Total courses: ${courses.length}`);
  console.log(`   Processed: ${processed}`);
  console.log(`   Failed: ${failed}`);
  console.log(`   Success rate: ${((processed - failed) / processed * 100).toFixed(1)}%`);
}

async function main() {
  console.log('🚀 HPC Course Skill Analysis Tool');
  console.log(`📅 Started at: ${new Date().toLocaleString()}`);
  console.log('');

  // Check AI configuration
  if (!CONFIG.aiConfig.apiKey) {
    console.warn('⚠️  AI_API_KEY not set - will use keyword-based fallback');
    console.warn('   Set AI_API_KEY environment variable for AI-powered analysis');
  }

  try {
    const axios = require('axios');
    await analyzeAllCourses(axios);

    console.log('');
    console.log('✅ Course analysis completed successfully!');
    console.log('');
    console.log('📝 Usage:');
    console.log('   Skills cache is now available for instant course lookups');
    console.log('   Restart the backend server to load the new skills data');
    console.log('');

  } catch (err) {
    console.error('\n❌ Fatal error:', err.message);
    console.error('Make sure the backend server has access to the AI API configuration');
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { analyzeAllCourses };