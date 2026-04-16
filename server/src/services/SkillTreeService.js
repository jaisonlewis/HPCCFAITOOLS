const fs = require('fs').promises;
const path = require('path');
const xml2js = require('xml2js');
const { exec } = require('child_process');
const { promisify } = require('util');
const { pool } = require('../db/pool');
const { debug, debugError } = require('../utils/logger');
const { getCacheService } = require('../utils/cache');
const execAsync = promisify(exec);

// Concurrency limit for parallel file operations
const FILE_CONCURRENCY_LIMIT = parseInt(process.env.FILE_CONCURRENCY_LIMIT) || 10;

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

class SkillTreeService {
  constructor(options = {}) {
    this.tree = null;
    this.coordinateIndex = {};
    this.nameIndex = {};
    this.lastRefreshed = null;
    this.skillTreeRepo = options.skillTreeRepo || process.env.GITHUB_SKILL_TREE_REPO || 'HPC-certification-forum/skill-tree';
    this.wikiRepo = options.wikiRepo || process.env.GITHUB_SKILL_TREE_WIKI_REPO || 'HPC-certification-forum/skill-tree-wiki';
    this.githubToken = options.githubToken || process.env.GITHUB_TOKEN || null;
    this.cache = getCacheService();

    // Use environment variables for repo paths with defaults
    this.skillTreePath = process.env.SKILL_TREE_REPO_PATH || path.join(__dirname, '../../../repos/skill-tree');
    this.wikiRepoPath = process.env.SKILL_TREE_WIKI_REPO_PATH || path.join(__dirname, '../../../repos/skill-tree-wiki');
    this._directMmPath = null; // Always use repo-based approach
  }

  async initialize() {
    debug('SkillTreeService', 'Initializing...');

    try {
      // First, clone/update both repos
      await this.ensureRepoCloned(this.skillTreePath, this.skillTreeRepo);
      await this.ensureWikiRepoCloned();

      // Then parse the skill tree
      const mmPath = path.join(this.skillTreePath, 'skill-tree.mm');
      await this.parseSkillTree(mmPath);

      // Load wiki content for RAG service
      debug('SkillTreeService', 'Loading wiki content for all skills...');
      const wikiStats = await this.loadAllWikiContent();
      debug('SkillTreeService', `Wiki content loaded: ${wikiStats.loaded} found, ${wikiStats.missing} missing`);

      debug('SkillTreeService', `Initialized with ${Object.keys(this.coordinateIndex).length} skills`);
      return this.tree;
    } catch (err) {
      debugError('SkillTreeService', 'Failed to initialize skill tree service', err);
      throw new Error(`Failed to initialize skill tree: ${err.message}. Ensure both repos are accessible and contain valid data.`);
    }
  }

    

  async ensureRepoCloned(localPath, repoUrl) {
    const gitUrl = this.githubToken
      ? `https://${this.githubToken}@github.com/${repoUrl}.git`
      : `https://github.com/${repoUrl}.git`;

    // Configurable git operation timeouts
    const gitPullTimeout = parseInt(process.env.GIT_PULL_TIMEOUT_MS) || 30000;
    const gitCloneTimeout = parseInt(process.env.GIT_CLONE_TIMEOUT_MS) || 60000;

    // Check if already a git repo
    const gitDir = path.join(localPath, '.git');
    try {
      await fs.access(gitDir);
      debug('SkillTreeService', `Repo exists at ${localPath}, pulling latest`);
      await execAsync(`git -C "${localPath}" pull`, { timeout: gitPullTimeout });
      return;
    } catch {
      // Not a repo, clone it
      debug('SkillTreeService', `Cloning ${repoUrl} to ${localPath}`);
      await execAsync(`git clone --depth 1 "${gitUrl}" "${localPath}"`, { timeout: gitCloneTimeout });
    }
  }

  async ensureWikiRepoCloned() {
    const gitUrl = this.githubToken
      ? `https://${this.githubToken}@github.com/${this.wikiRepo}.git`
      : `https://github.com/${this.wikiRepo}.git`;

    // Check if wiki repo already exists
    const wikiGitDir = path.join(this.wikiRepoPath, '.git');
    try {
      await fs.access(wikiGitDir);
      debug('SkillTreeService', `Wiki repo exists at ${this.wikiRepoPath}, pulling latest`);
      const gitPullTimeout = parseInt(process.env.GIT_PULL_TIMEOUT_MS) || 30000;
      await execAsync(`git -C "${this.wikiRepoPath}" pull`, { timeout: gitPullTimeout });
      return;
    } catch {
      // Wiki repo doesn't exist, clone it
      debug('SkillTreeService', `Cloning wiki repo ${this.wikiRepo} to ${this.wikiRepoPath}`);
      const gitCloneTimeout = parseInt(process.env.GIT_CLONE_TIMEOUT_MS) || 60000;
      
      // Ensure parent directory exists
      const wikiDirParent = path.dirname(this.wikiRepoPath);
      try {
        await fs.access(wikiDirParent);
      } catch {
        await fs.mkdir(wikiDirParent, { recursive: true });
        debug('SkillTreeService', `Created wiki parent directory: ${wikiDirParent}`);
      }
      
      await execAsync(`git clone --depth 1 "${gitUrl}" "${this.wikiRepoPath}"`, { timeout: gitCloneTimeout });
      debug('SkillTreeService', `Successfully cloned wiki repo to ${this.wikiRepoPath}`);
    }
  }

  async pullLatest() {
    debug('SkillTreeService', 'Pulling latest changes from GitHub');
    const gitPullTimeout = parseInt(process.env.GIT_PULL_TIMEOUT_MS) || 30000;
    
    try {
      if (this.skillTreePath) {
        await execAsync(`git -C "${this.skillTreePath}" pull`, { timeout: gitPullTimeout });
        debug('SkillTreeService', 'Pulled skill-tree repo');
      }
      if (this.wikiRepoPath) {
        await execAsync(`git -C "${this.wikiRepoPath}" pull`, { timeout: gitPullTimeout });
        debug('SkillTreeService', 'Pulled wiki repo');
      }
    } catch (err) {
      debugError('SkillTreeService', 'Failed to pull from GitHub', err);
      throw new Error(`Git pull failed: ${err.message}`);
    }
  }

  async parseSkillTree(mmFilePath) {
    debug('SkillTreeService', `Parsing skill tree from ${mmFilePath}`);
    const startTime = Date.now();

    const xmlContent = await fs.readFile(mmFilePath, 'utf-8');
    const parser = new xml2js.Parser({ 
      explicitArray: false, 
      mergeAttrs: true,
      tagNameProcessors: [xml2js.processors.stripPrefix]
    });
    
    const result = await parser.parseStringPromise(xmlContent);
    
    const mapNode = result.map;
    if (!mapNode || !mapNode.node) {
      throw new Error('Invalid skill-tree.mm: missing root <map> or <node> element');
    }

    const rootNode = mapNode.node;
    this.tree = this.parseNode(rootNode, null, 0);
    this.buildIndexes();
    this.lastRefreshed = new Date();

    const parseTime = Date.now() - startTime;
    debug('SkillTreeService', `Parsed ${Object.keys(this.coordinateIndex).length} skills in ${parseTime}ms`);
    return this.tree;
  }

  parseNode(xmlNode, parentCoord, depth) {
    if (!xmlNode || !xmlNode.TEXT) {
      return null;
    }

    const text = xmlNode.TEXT;
    const link = xmlNode.LINK || null;
    const id = xmlNode.ID || null;

    if (!id) {
      debug('SkillTreeService', `Node missing ID attribute, TEXT="${text.substring(0, 50)}"`, { depth });
    }
    
    // Parse coordinate from TEXT: "position: Name (K1.2.1)" or root categories
    const coordMatch = text.match(/\(([A-Z]+[\d.]*)\)$/);
    const coord = coordMatch ? coordMatch[1] : (depth === 0 ? 'root' : null);
    
    // Parse name from TEXT
    const nameMatch = text.match(/^\d+:\s+(.+?)\s*\(/);
    const name = nameMatch ? nameMatch[1].trim() : (depth === 0 ? text : text);

    // Determine branch
    const branch = coord ? (coord.match(/^([A-Z]+)/)?.[1] || '') : '';

    // Build path from coordinate
    const wikiPath = coord && coord !== 'root' 
      ? this.coordToPath(coord) 
      : null;

    const node = {
      id,
      coordinate: coord,
      name,
      displayText: text,
      path: wikiPath ? `${wikiPath}/b.txt` : null,
      link,
      children: [],
      isLeaf: false,
      depth,
      parentCoord: parentCoord,
      branch,
      wikiContent: null,
      folded: xmlNode.FOLDED === 'true' || depth > 0,
      style: xmlNode.LOCALIZED_STYLE_REF || null
    };

    // Parse children (nested <node> elements)
    const childNodes = xmlNode.node;
    if (childNodes) {
      const childrenArray = Array.isArray(childNodes) ? childNodes : [childNodes];
      node.children = childrenArray
        .map(child => this.parseNode(child, coord, depth + 1))
        .filter(Boolean);
    }

    node.isLeaf = node.children.length === 0;

    return node;
  }

  coordToPath(coord) {
    const parts = coord.match(/^([A-Z]+)(.+)$/);
    if (!parts) return null;
    const branch = parts[1].toLowerCase();
    const nums = parts[2].split('.').filter(Boolean);
    return [branch, ...nums].join('/');
  }

  pathToCoord(filePath) {
    const parts = filePath.replace(/\/b\.txt$/, '').split('/');
    if (parts.length < 2) return null;
    const branch = parts[0].toUpperCase();
    const nums = parts.slice(1).join('.');
    return `${branch}${nums}`;
  }

  buildIndexes() {
    this.coordinateIndex = {};
    this.nameIndex = {};

    const traverse = (node) => {
      if (node.coordinate && node.coordinate !== 'root') {
        this.coordinateIndex[node.coordinate] = node;
        
        const normalizedName = node.name.toLowerCase().replace(/[^\w\s]/g, '').trim();
        if (!this.nameIndex[normalizedName]) {
          this.nameIndex[normalizedName] = [];
        }
        this.nameIndex[normalizedName].push(node);
      }
      node.children.forEach(traverse);
    };

    traverse(this.tree);
  }

  getNodeByCoordinate(coord) {
    return this.coordinateIndex[coord] || null;
  }

  findNodesByName(name) {
    const normalizedName = name.toLowerCase().replace(/[^\w\s]/g, '').trim();
    if (this.nameIndex[normalizedName]) {
      return this.nameIndex[normalizedName];
    }
    // Substring match for partial searches
    const results = [];
    const seen = new Set();
    for (const [key, nodes] of Object.entries(this.nameIndex)) {
      if (key.includes(normalizedName) && nodes.length > 0) {
        for (const node of nodes) {
          if (!seen.has(node.coordinate)) {
            seen.add(node.coordinate);
            results.push(node);
          }
        }
      }
    }
    return results;
  }

  getTree() {
    return this.tree;
  }

  getFlatList() {
    const list = [];
    const traverse = (node) => {
      if (node.coordinate && node.coordinate !== 'root') {
        list.push({
          coordinate: node.coordinate,
          name: node.name,
          branch: node.branch || node.coordinate.match(/^([A-Z]+)/)?.[1] || '',
          isLeaf: node.isLeaf,
          parentCoord: node.parentCoord,
          path: node.path
        });
      }
      node.children.forEach(traverse);
    };
    traverse(this.tree);
    return list;
  }

async loadWikiContentForNode(node) {
    if (!node.path) {
      return null;
    }

    // Try multiple possible locations for the wiki file
    const possiblePaths = [
      // Main skill-tree repo (k/1/b.txt format)
      path.join(this.skillTreePath, node.path),
      // Fallback paths
      path.join(__dirname, '../../../repos/skill-tree', node.path),
      path.join(this.skillTreePath, node.path.replace('/b.txt', '/b.txt')),
    ];

    for (const filePath of possiblePaths) {
      try {
        await fs.access(filePath);
        const content = await fs.readFile(filePath, 'utf-8');
        node.wikiContent = this.parseWikiContent(content);
        debug('SkillTreeService', `Loaded wiki content for ${node.coordinate} from ${filePath}`);
        return node.wikiContent;
      } catch {
        // File not found at this path, try next
        continue;
      }
    }

    debug('SkillTreeService', `Wiki file not found for ${node.coordinate} (looked for ${node.path})`);
    return null;
}

  async loadAllWikiContent() {
    debug('SkillTreeService', 'Loading wiki content for all skills...');
    let loaded = 0;
    let missing = 0;

    // Collect all nodes first to avoid deep recursion
    const nodes = [];
    const collectNodes = (node) => {
      if (node.coordinate && node.coordinate !== 'root') {
        nodes.push(node);
      }
      for (const child of node.children) {
        collectNodes(child);
      }
    };
    collectNodes(this.tree);

    // Use concurrency limiting for file operations
    const { limit } = createConcurrencyLimit(FILE_CONCURRENCY_LIMIT);
    const tasks = nodes.map(node => 
      limit(async () => {
        const content = await this.loadWikiContentForNode(node);
        if (content) {
          loaded++;
        } else {
          missing++;
        }
      })
    );

    await Promise.all(tasks);

    debug('SkillTreeService', `Wiki content loaded: ${loaded} found, ${missing} missing`);
    return { loaded, missing };
  }

  parseWikiContent(content) {
    if (!content) {
      return null;
    }

    const lines = content.split('\n');
    
    // Parse header
    const headerMatch = lines[0]?.match(/^#\s+(.+?)\s*$/);
    const title = headerMatch ? headerMatch[1] : '';
    const coordMatch = title.match(/^([A-Z]+[\d.]+):\s+(.+)$/);
    const coordinate = coordMatch ? coordMatch[1] : '';
    const name = coordMatch ? coordMatch[2] : title;

    // Parse sections — handle flexible ordering with multiple format support
    const sections = {
      background: '',
      requirementsInternal: [],
      requirementsExternal: [],
      learningObjectives: [],
      furtherReading: []
    };

    let currentSection = 'background';
    let sectionContent = [];
    let afterHeader = true;

    const flushSection = () => {
      if (currentSection && sectionContent.length) {
        this._saveSection(sections, currentSection, sectionContent);
      }
      sectionContent = [];
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();

      // Detect section headers - support multiple formats
      if (line.match(/^##\s+Learning\s+(Outcomes|Objectives):?\s*$/i)) {
        flushSection();
        currentSection = 'learningObjectives';
        afterHeader = false;
      } else if (line.startsWith('**Learning Objectives:**')) {
        flushSection();
        currentSection = 'learningObjectives';
        afterHeader = false;
      } else if (line.startsWith('**Background:**')) {
        flushSection();
        currentSection = 'background';
        afterHeader = false;
      } else if (line.startsWith('**Requirements:**')) {
        flushSection();
        currentSection = 'requirements';
        afterHeader = false;
      } else if (line.startsWith('*Internal:*')) {
        flushSection();
        currentSection = 'requirementsInternal';
        afterHeader = false;
      } else if (line.startsWith('*External:*')) {
        flushSection();
        currentSection = 'requirementsExternal';
        afterHeader = false;
      } else if (line.startsWith('**Further Reading:**')) {
        flushSection();
        currentSection = 'furtherReading';
        afterHeader = false;
      } else if (line.match(/^##\s+/) && currentSection !== 'background') {
        // Stop processing at new section headers (except background collection)
        break;
      } else if (currentSection) {
        // Collect content for current section
        if (line || sectionContent.length > 0) {
          sectionContent.push(line);
        }
      }
    }

    // Flush last section
    flushSection();

    // Post-process: if we collected background content but it's empty,
    // use the content after the title header until the first section
    if (!sections.background && afterHeader) {
      const backgroundLines = [];
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (line.match(/^##+/) || line.startsWith('**') || line.startsWith('*')) {
          break;
        }
        if (line.trim() || backgroundLines.length > 0) {
          backgroundLines.push(line.trim());
        }
      }
      sections.background = backgroundLines.join(' ').trim();
    }

    return {
      coordinate,
      name,
      title,
      ...sections,
      rawContent: content
    };
  }

_saveSection(sections, section, content) {
    const text = content.join('\n').trim();
    if (!text) return;

    switch (section) {
      case 'background':
        sections.background = text;
        break;
      case 'requirementsInternal':
        sections.requirementsInternal = text
          .split('\n')
          .filter(l => l.trim().startsWith('-') || l.trim().startsWith('*'))
          .map(l => l.replace(/^[-*]\s*/, '').trim());
        break;
      case 'requirementsExternal':
        sections.requirementsExternal = text
          .split('\n')
          .filter(l => l.trim().startsWith('-') || l.trim().startsWith('*'))
          .map(l => l.replace(/^[-*]\s*/, '').trim());
        break;
      case 'learningObjectives':
        // Support both numbered (1.) and bulleted (*) formats
        sections.learningObjectives = text
          .split('\n')
          .filter(l => l.trim().match(/^(\d+\.|[*])|\s*\*/))
          .map(l => l.replace(/^(\d+\.|[*])\s*/, '').trim());
        break;
      case 'furtherReading':
        sections.furtherReading = text
          .split('\n')
          .filter(l => l.trim().startsWith('-') || l.trim().startsWith('*'))
          .map(l => l.replace(/^[-*]\s*/, '').trim());
        break;
    }
  }

  async refresh() {
    debug('SkillTreeService', 'Refreshing skill tree from source...');
    try {
      // Pull latest from GitHub
      await this.pullLatest();
      
      // Re-parse
      const mmPath = path.join(this.skillTreePath, 'skill-tree.mm');
      await this.parseSkillTree(mmPath);
      
      // Reload wiki content
      await this.loadAllWikiContent();
      
      // Invalidate cache
      this.cache.invalidateSkillTree();
      
      debug('SkillTreeService', 'Refresh complete');
      return { lastRefreshed: this.lastRefreshed, skillCount: Object.keys(this.coordinateIndex).length };
    } catch (err) {
      debugError('SkillTreeService', 'Refresh failed', err);
      throw err;
    }
  }

  getLastRefreshed() {
    return this.lastRefreshed;
  }

  getNextCoordinate(parentCoord) {
    if (!parentCoord || typeof parentCoord !== 'string') {
      debug('SkillTreeService', 'Invalid parent coordinate provided');
      return null;
    }

    const parent = this.getNodeByCoordinate(parentCoord);
    if (!parent) {
      debug('SkillTreeService', `Parent coordinate ${parentCoord} not found`);
      return null;
    }

    const branch = parent.branch || parentCoord.match(/^([A-Z]+)/)?.[1] || '';
    
    // Find max existing child number with null safety
    let maxNum = 0;
    const prefix = parentCoord + '.';
    
    try {
      Object.keys(this.coordinateIndex || {}).forEach(coord => {
        if (!coord || typeof coord !== 'string') return;
        
        const node = this.coordinateIndex[coord];
        if (!node) return;
        
        if (node.parentCoord === parentCoord) {
          // Extract the trailing number after the parent prefix
          let childNumStr;
          if (coord.startsWith(prefix)) {
            childNumStr = coord.slice(prefix.length);
          } else if (coord.startsWith(parentCoord) && coord.length > parentCoord.length) {
            childNumStr = coord.slice(parentCoord.length);
          } else {
            return; // Not a direct child
          }
          const childNum = parseInt(childNumStr, 10);
          if (!isNaN(childNum) && childNum > maxNum) maxNum = childNum;
        }
      });
    } catch (err) {
      debugError('SkillTreeService', 'Error while finding next coordinate', err);
      return null;
    }

    const nextNum = maxNum + 1;
    
    // Safe access to parent property with fallback
    const parentDepth = parent?.depth ?? 0;
    
    if (parentCoord === branch || parentDepth === 1) {
      return `${branch}${nextNum}`;
    } else {
      return `${parentCoord}.${nextNum}`;
    }
  }

  getSiblings(coord) {
    const node = this.getNodeByCoordinate(coord);
    if (!node) {
      debug('SkillTreeService', `Node ${coord} not found for siblings`);
      return [];
    }
    if (!node.parentCoord) return [];
    
    const parent = this.getNodeByCoordinate(node.parentCoord);
    if (!parent) return [];
    
    return parent.children
      .filter(c => c.coordinate !== coord)
      .map(c => ({ coordinate: c.coordinate, name: c.name }));
  }

}

module.exports = { SkillTreeService };
