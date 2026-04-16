# HPCCF Skill Tree - AI System Prompts Documentation

## Overview
This document contains all the LLM system prompts used in the HPCCF Skill Tree application for various AI functionalities.

## AI Configuration
- **Default Provider**: SAIA (German academic cloud)
- **Endpoint**: `https://chat-ai.academiccloud.de/v1`
- **Default Model**: `llama-3.3-70b-instruct`
- **Embedding Model**: `e5-mistral-7b-instruct`
- **Temperature**: 0.7
- **Max Tokens**: 2048

---

## System Prompts

### 1. General AI Assistant Prompt

**Location**: `server/src/services/AIService.js`
**Methods**: `complete()`, `completeText()`

**Prompt**:
```javascript
{
  role: 'system',
  content: 'You are an expert assistant for the HPC Certification Forum Skill Tree project.'
}
```

**Usage**:
- General AI interactions
- Basic text completion
- Foundational prompt for most AI operations

**Features**:
- Sets context as HPC domain expert
- Provides consistent persona across all AI interactions
- Lightweight, allows for more specific instruction in user messages

---

### 2. Bloom's Taxonomy Rewrite Prompt

**Location**: `server/src/routes/ai.js` (rewrite-blooms endpoint)
**Purpose**: Rewrite learning objectives to follow Bloom's Taxonomy format
**Cache TTL**: 1 hour

**Full Prompt**:
```
You are helping rewrite learning objectives for an HPC skill tree to follow Bloom's Taxonomy format.

SKILL: {skillName} ({coordinate})

CURRENT OBJECTIVES (to be rewritten):
{numbered list of objectives}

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
1. Describe the von Neumann architecture so that you can explain how data and instructions flow through a system.
2. Identify different levels of the memory hierarchy so that you can reason about cache performance.
3. Analyse the trade-offs between different parallel programming models so that you can choose the right approach for a given problem.
4. Evaluate the performance of a sorting algorithm so that you can justify your choice for a specific workload.
5. Design a data pipeline for processing large datasets so that you can meet throughput requirements.

RULES:
1. Each objective must start with a Bloom's verb
2. Must include "so that" to provide context/rationale
3. Must be universal (not site/computer specific)
4. Cover a range from basic (Remember/Understand) to advanced (Analyse/Evaluate/Create)
5. Return ONLY a JSON array of strings. No explanation, no markdown.
```

**Key Components**:
- **Skill context**: Skill name and coordinate
- **Bloom's taxonomy reference**: Complete verb list by level
- **Format rules**: `[verb] [action] so that [context]`
- **Examples**: 5 concrete HPC-domain examples
- **Constraints**: Universality, JSON-only output, no markdown

**Output Format**:
```json
["verb action so that context", "verb action so that context", ...]
```

**Validation**: 
- Objectives must start with valid Bloom's verbs
- Must include "so that" clause
- Must be array of strings
- Length: 4-8 objectives expected

---

### 3. Objective Generation Prompt

**Location**: `server/src/routes/ai.js` (propose-objectives endpoint)
**Purpose**: Generate new learning objectives for skills being created
**Cache TTL**: 1 hour

**Full Prompt**:
```
You are proposing learning objectives for a new skill in the HPC Certification Forum skill tree.

SKILL: {name}
COORDINATE: {coordinate}

{context information - parent description and sibling skills}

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

Return ONLY a JSON array of strings. No explanation, no markdown.
```

**Key Components**:
- **Skill identification**: Name and coordinate
- **Context awareness**: Parent node description and sibling skills
- **Progressive difficulty**: Foundation to advanced objectives
- **Bloom's taxonomy integration**: Complete verb guidance

**Dynamic Elements**:
- `parentDescription`: Information about the parent skill
- `siblings`: List of related skills at same level
- `skillName`, `coordinate`: Specific skill being created

**Output Format**:
```json
["objective 1", "objective 2", ...]
```

**Validation**:
- Array of 4-8 objectives
- Each objective must start with Bloom's verb
- Must follow `[verb] [action] so that [context]` format
- Objectives should be progressive in difficulty

---

### 4. Course Matching Prompt

**Location**: `server/src/routes/ai.js` (analyse-course endpoint)
**Purpose**: Match course content to relevant HPC skills

**Full Prompt**:
```
Given the following HPC skill tree, identify which skills are covered by this course content. Return a JSON list of: {coordinate, name, confidence ("high"|"medium"|"low"), evidence} where evidence is a short quote from the course that justifies the match.

SKILL TREE:
{skill tree context - all skills listed as "coordinate: name"}

COURSE CONTENT:
{full course text}

Return ONLY a JSON array. No explanation, no markdown.
```

**Key Components**:
- **Skill tree reference**: All available skills with coordinates
- **Course content analysis**: Full text of course materials
- **Confidence scoring**: High/Medium/Low confidence levels
- **Evidence extraction**: Specific quotes supporting matches

**Output Format**:
```json
[
  {
    "coordinate": "K1.2",
    "name": "Memory Hierarchy",
    "confidence": "high",
    "evidence": "The course discusses cache levels L1 through L3..."
  },
  ...
]
```

**Confidence Levels**:
- **High**: Direct mention with clear explanation
- **Medium**: Related content with reasonable connection
- **Low**: Tangential or brief mention

**Response Handling**:
- Graceful degradation if parsing fails (empty array)
- Raw response preserved for debugging
- Supports partial success with some parsed results

---

### 5. Gap Analysis Prompt

**Location**: `server/src/routes/ai.js` (analyse-course endpoint, step 2)
**Purpose**: Identify topics in courses not covered by existing skills

**Full Prompt**:
```
Given the following HPC skill tree and course content, identify topics in the course that are NOT covered by any existing skill. For each gap, propose: {proposed_name, suggested_parent_coordinate, rationale}.

SKILL TREE:
{skill tree context}

COURSE CONTENT:
{full course text}

Return ONLY a JSON array. No explanation, no markdown.
```

**Key Components**:
- **Gap identification**: Topics not matching existing skills
- **Proposed skill naming**: Suggested names for new skills
- **Parent coordinate assignment**: Where to place in tree
- **Rationale provided**: Justification for each proposal

**Output Format**:
```json
[
  {
    "proposed_name": "Advanced GPU Programming",
    "suggested_parent_coordinate": "SD2.3",
    "rationale": "Course covers CUDA programming and GPU optimization..."
  },
  ...
]
```

**Context Integration**:
- Uses full skill tree for coordinate reference
- Analyzes course content for unique HPC topics
- Suggests appropriate placement in existing tree structure

**Error Handling**:
- Returns empty array if parsing fails
- Preserves raw responses for debugging
- Continues with remaining analysis even if one part fails

---

### 6. Connection Test Prompt

**Location**: `server/src/routes/ai.js` (test-connection endpoint)
**Purpose**: Validate AI API connectivity (admin only)

**Prompt**:
```
Reply with exactly: CONNECTION_TEST_SUCCESS
```

**Features**:
- Ultra-simple validation prompt
- Used for connectivity testing
- Expected response: `"CONNECTION_TEST_SUCCESS"`
- Timeout: 10 tokens max, 60 seconds total

**Usage**:
- Admin AI settings page
- Connection validation before switching providers
- API endpoint and model testing

---

## Prompt Engineering Best Practices

### Common Patterns

1. **JSON-Only Output**
   - All prompts require JSON-only responses
   - No markdown formatting
   - No explanatory text outside JSON structure

2. **Domain Specificity**
   - HPC domain context in all prompts
   - Bloom's taxonomy expertise emphasized
   - Skill tree structure awareness

3. **Format Enforcement**
   - Strict output format specifications
   - Example-driven instructions
   - Rule-based formatting requirements

4. **Error Resilience**
   - Graceful degradation patterns
   - Multiple parsing strategies
   - Raw response preservation for debugging

### Dynamic Prompt Elements

The following elements are dynamically inserted into prompts:

**Bloom's Rewrite Prompt:**
- `skillName`: Name of the skill being updated
- `coordinate`: Skill coordinate (e.g., "K1.2.3")
- `objectives`: Array of current learning objectives to rewrite

**Objective Generation Prompt:**
- `name`: New skill name
- `coordinate`: New skill coordinate  
- `parentDescription`: Description of parent node
- `siblings`: Related sibling skills

**Course Analysis Prompts:**
- `skillTreeContext`: All existing skills formatted as "coordinate: name"
- `courseContent`: Full text of course materials

---

## API Temperature and Parameters

### Consistent Settings
- **Temperature**: 0.7 (balanced creativity and coherence)
- **Max Tokens**: 2048 (sufficient for most responses)
- **Timeout**: 60 seconds (SAIA API)

### Model-Specific Considerations
- Using `llama-3.3-70b-instruct` for instruction following
- Temperature 0.7 ensures consistent formatting while allowing creativity
- 2048 tokens typically sufficient for 4-8 objectives or course analysis

---

## Response Parsing Strategies

### JSON Extraction Patterns

The application uses multiple regex patterns to extract JSON from AI responses:

1. **Markdown code blocks**: ````json ... ```` pattern
2. **Direct JSON arrays**: `[...]` pattern
3. **Fallback**: Attempt to parse entire response as JSON

### Error Handling

```javascript
try {
  const jsonMatch = result.match(/```json\s*\n?([\s\S]*?)\n?\s*```/) || 
                  result.match(/\[[\s\S]*\]/);
  const jsonStr = jsonMatch ? jsonMatch[1] || jsonMatch[0] : result;
  const parsed = JSON.parse(jsonStr);
  // ... validation
} catch (parseErr) {
  // Return error with raw response for debugging
}
```

### Validation Logic

- **Type checking**: Must be array format
- **Field validation**: Checks for known field names (objectives, results, data)
- **Content validation**: Ensures strings, not objects

---

## Caching Strategy

### Cache Key Generation
```javascript
generateAiCacheKey(prompt, config) {
  const configKey = JSON.stringify({
    provider: config.provider,
    model: config.model,
    endpoint: config.endpoint
  });
  const data = `${prompt}:${configKey}`;
  return `ai:v1:${crypto.createHash('sha256').update(data).digest('hex').substring(0, 16)}`;
}
```

### Cache TTL
- **General Responses**: 1 hour
- **Bloom's Rewrite**: 1 hour (same content will produce same result)
- **Objective Proposals**: 1 hour (dependent on skill context)
- **Course Analysis**: Default TTL (variable content)

---

## Integration Points

### Frontend Integration
- **Bloom's Rewrites**: `/api/ai/rewrite-blooms` (POST)
- **Objective Generation**: `/api/ai/propose-objectives` (POST)  
- **Course Analysis**: `/api/ai/analyse-course` (POST)
- **Connection Test**: `/api/test-connection` (POST)

### Admin Integration
- **Connection Testing**: Via admin settings page
- **Token Management**: Encrypted storage of API keys
- **Provider Configuration**: Endpoint and model selection

### Background Processes
- **Auto-refresh**: Skill tree synchronization
- **Updates triggered by**: Webhooks, admin actions, scheduled jobs

---

## Customization and Extension

### Adding New Prompts

To add a new AI prompt:

1. **Create new endpoint** in `server/src/routes/ai.js`
2. **Add system prompt** either in `AIService.js` or inline
3. **Implement caching** using `cacheService.generateAiCacheKey()`
4. **Add validation** for expected output format
5. **Add error handling** with graceful degradation

### Modifying Existing Prompts

**Key Considerations:**
- Maintain JSON-only output format
- Preserve HPC domain context
- Keep bloom taxonomy verb list up-to-date
- Ensure examples remain relevant and accurate
- Test with actual AI responses for format compliance

---

## Testing and Validation

### Manual Testing Process

1. **Format Validation**: Verify JSON structure
2. **Content Quality**: Check HPC domain accuracy
3. **Bloom's Compliance**: Validate verb usage
4. **Edge Cases**: Test with empty, malformed, or extreme inputs

### Automated Testing

```javascript
// Example test structure
describe('AI Prompt Validation', () => {
  test('Bloom rewrite produces valid JSON', async () => {
    const response = await aiService.rewriteObjectives(testObjectives);
    expect(Array.isArray(response.rewritten)).toBe(true);
    expect(response.rewritten.length).toBeGreaterThan(0);
  });
});
```

---

## Performance Considerations

### Response Time Management
- **Target**: AI responses under 10 seconds
- **Timeout**: 60 seconds maximum
- **Retry**: No automatic retries (user-driven)

### Cost Optimization
- **Caching**: 1-hour TTL reduces API calls
- **Batch Processing**: Course analysis sends multiple requests efficiently
- **Token Usage**: Concise prompts minimize token consumption

---

## Security Considerations

### Rate Limiting
- **AI endpoints**: 30 requests per 15 minutes
- **Course Analysis**: Counted with general API limits
- **Connection Testing**: Weighted same as regular requests

### Input Validation
- **Content Sanitization**: Removes malicious patterns
- **Length Limits**: Prevents abuse (500KB max for course content)
- **Format Enforcement**: Strict output validation

### API Key Security
- **Encryption**: Encrypted storage in database
- **Access Control**: Admin-only for configuration
- **Rotation**: Token age tracking and warnings

---

## Future Enhancements

### Potential Additions
- **Few-Shot Examples**: More specific HPC domain examples
- **Multi-Lingual Support**: International skill tree content
- **Adaptive Prompts**: Dynamic adjustment based on user feedback
- **Domain Expansion**: Adding more HPC specializations

### Monitoring Metrics
- **Prompt Success Rate**: JSON parsing success rate
- **Response Quality**: User feedback on AI suggestions
- **Cache Hit Rate**: Effectiveness of caching strategy
- **Error Patterns**: Common AI response issues

---

## FAQs

### Q: Why do prompts need to be JSON-only?
A: JSON-only responses enable reliable programmatic processing, easier error handling, and consistent data structures for the frontend.

### Q: How are prompts tested for effectiveness?
A: Prompts are tested with real HPC skill tree content, validated against Bloom's taxonomy rules, and monitored for format compliance.

### Q: Can prompts be customized for different AI providers?
A: Yes, prompts are provider-agnostic and should work with any OpenAI-compatible API. Adjustments may be needed for specific model behaviors.

### Q: How often are prompts updated?
A: Prompts should be reviewed quarterly for accuracy and updated to reflect changes in HPC curriculum, Bloom's taxonomy, or AI model capabilities.

---

## Document Maintenance

### Version History
- **v1.0**: Initial prompt documentation
- **Last Updated**: 2026-04-15
- **Maintainer**: HPCCF Development Team

### Update Process
1. Review prompt effectiveness metrics
2. Test with latest AI model versions
3. Update documentation with any changes
4. Communicate modifications to development team

---

## Related Documentation

- [API Documentation](./API.md)
- [Configuration Guide](./CONFIGURATION.md)
- [Deployment Guide](./DEPLOYMENT.md)
- [Troubleshooting Guide](./TROUBLESHOOTING.md)