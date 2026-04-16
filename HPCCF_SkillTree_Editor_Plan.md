# HPCCF Skill Tree Editor — Phased Development Plan

**Project:** Web-based agentic IDE for maintaining the HPC Certification Forum Skill Tree  
**Stack:** Open Code (Agentic IDE)  
**Output Format:** Exported files for manual GitHub PR — no direct commits  
**Auth:** GitHub OAuth  

---

## Understanding the Data Structures

Before any development begins, the tool must deeply understand the two artefacts it manipulates.

### 1. The Mind Map — `skill-tree.mm`

This is a Freeplane XML file. Every node follows this pattern:

```xml
<node TEXT="2: Hardware Architectures (K1.2)"
      ID="ID_651285526"
      CREATED="1495116930681"
      MODIFIED="1744723764037"
      LINK="k/1/2/b.txt">
  <node TEXT="1: Processing Elements (K1.2.1)" LINK="k/1/2/1/b.txt"/>
</node>
```

Key rules the tool must know:
- `TEXT` = display label, format: `<position>: <Name> (<Coordinate>)`
- `LINK` = relative path to the markdown file in the wiki repo, always `b.txt`
- `ID` = unique Freeplane node ID, generated from timestamp in milliseconds
- Coordinates like `K1.2.1` map directly to directory paths: `k/1/2/1/b.txt`
- The root categories are: `K` (Knowledge), `USE` (Use), `SD` (Software Dev), `PE` (Performance Engineering), `ADM` (Administration), `BDA` (Big Data Analytics)
- Parent nodes are branch/overview nodes; terminal nodes without children are leaf skills

### 2. The Wiki — `skill-tree-wiki` repo

The wiki is a **separate GitHub repository** (`HPC-certification-forum/skill-tree-wiki`). Each skill maps to a `b.txt` markdown file at the path matching its coordinate. For example, skill `K1.2` lives at `k/1/2/b.txt`.

**Leaf node `b.txt` structure (mandatory sections in bold):**

```markdown
# <Coordinate>: <Skill Name>

**Background:**
<short description of the skill>

**Requirements:**

*Internal:*
- [K1.1: System Architectures](link)

*External:*
- Basic programming knowledge

**Learning Objectives:**
1. [Bloom's verb] [object] so that [rationale/context]
2. ...

**Further Reading:**
- optional links
```

**Overview/Branch node `b.txt`** has the same sections but its description must contain links to all child leaf nodes.

Compulsory sections for leaf nodes: Header, Background/Description, Learning Objectives  
Optional but expected: Requirements (internal + external), Further Reading  
Learning Objectives **must** use Bloom's Taxonomy action verbs and follow the format:  
`[Bloom's verb] [what] so that [why/context]`

---

## Phase 0 — Project Setup & Repository Parsing Engine

**Goal:** Establish the core infrastructure that all tools depend on.

### 0.1 Tech Stack Decisions

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React + Vite | Modern, component-friendly, good for the split-pane UI |
| Backend | Node.js + Express (or Next.js fullstack) | GitHub API, file manipulation, AI proxy |
| Auth | GitHub OAuth 2.0 (via `passport-github2` or NextAuth) | User identity, scoped write access |
| AI Proxy | Server-side proxy endpoint | API keys never exposed to browser |
| Storage | PostgreSQL or SQLite | User profiles, saved API keys (encrypted), session data |
| Deployment | Docker Compose | Single deployable unit for the community |

### 0.2 GitHub OAuth Integration

- Users log in with their GitHub identity
- Store GitHub username, avatar, and OAuth token (encrypted at rest)
- The token will be used later for creating PRs on the user's behalf
- Session management with refresh token handling

### 0.3 Skill Tree Parser (Core Engine)

This is the most critical piece — a shared library used by all three tools.

**Parser responsibilities:**
- Clone/fetch both repos (`skill-tree` and `skill-tree-wiki`) on demand or on a scheduled refresh (e.g. every hour)
- Parse `skill-tree.mm` XML into a structured in-memory tree:
  ```
  SkillNode {
    id: string           // Freeplane ID
    coordinate: string   // e.g. "K1.2.1"
    name: string         // e.g. "Processing Elements"
    displayText: string  // e.g. "1: Processing Elements (K1.2.1)"
    path: string         // e.g. "k/1/2/1/b.txt"
    children: SkillNode[]
    isLeaf: boolean
    wikiContent?: WikiPage
  }
  ```
- Parse each `b.txt` from the wiki repo into structured `WikiPage` objects with all sections
- Build a flat index: `{ coordinate → SkillNode }` and `{ name.toLowerCase() → SkillNode[] }` for duplicate detection
- Expose this tree as an API endpoint consumed by all frontend tools

**Duplicate detection index** — built at parse time:
- Index by exact coordinate
- Index by normalised skill name (lowercase, stripped punctuation)
- Index by semantic embedding — built at index time, queried at runtime via the RAG pipeline (see 0.4)

### 0.4 AI Provider Abstraction Layer

All AI calls go through a unified backend service that abstracts the provider. The **SAIA backend is the primary and recommended provider** for both completions and embeddings. Other OpenAI-compatible providers are supported as a fallback.

```
AIService.complete(prompt, userConfig) → response
AIService.embed(texts, userConfig)    → float[][]
```

`userConfig` contains:
- `provider`: `"saia"` | `"openai"` | `"custom"`
- `apiKey`: encrypted, retrieved from user profile
- `endpoint`: base URL — SAIA default: `https://chat-ai.academiccloud.de/v1`
- `model`: completion model (SAIA recommended: `llama-3.3-70b-instruct`)
- `embeddingModel`: embedding model (SAIA: `e5-mistral-7b-instruct`)

**SAIA specifics:** Both `/v1/chat/completions` and `/v1/embeddings` are OpenAI-compatible, so the same client code handles all calls. Only the base URL and model names change per provider.

**Embedding fallback:** If a non-SAIA provider does not offer an embeddings endpoint, the server falls back to `all-MiniLM-L6-v2` running locally via `@xenova/transformers`. This ensures the RAG pipeline always functions regardless of provider choice, though SAIA's `e5-mistral-7b-instruct` will give significantly better retrieval quality.

---

### 0.4a RAG Pipeline — SAIA LLM + Local Vector Store

The skill tree and wiki are embedded using SAIA's embeddings endpoint and stored in a local vector store on the server. At query time the tool retrieves the most semantically relevant skills and injects them into SAIA's LLM as context. No third-party RAG service is used — the tool owns the full pipeline.

**Why RAG over full-context injection:**
- The skill tree has hundreds of skills and will grow — passing all of it in every prompt is expensive and hits context window limits
- Semantic retrieval finds relevant skills even when exact keywords don't match (e.g. "memory bandwidth" correctly retrieves `PE4: Tuning`)
- Keeps prompt sizes small and embedding costs low

#### Embedding Model

**Primary:** SAIA `e5-mistral-7b-instruct` via `https://chat-ai.academiccloud.de/v1/embeddings`

```json
POST https://chat-ai.academiccloud.de/v1/embeddings
Authorization: Bearer <saia_api_key>

{
  "input": "[K1.2.1] Processing Elements\nDescription: ...\nLearning Objectives: ...",
  "model": "e5-mistral-7b-instruct",
  "encoding_format": "float"
}
```

This model produces 4096-dimensional vectors and is optimised for retrieval tasks. All skill documents and all query texts must be embedded with the same model — mixing models breaks cosine similarity.

#### Local Vector Store

Use **pgvector** (PostgreSQL extension) since the project already runs PostgreSQL for user profiles. No additional service is needed.

```sql
-- Enable extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Skill embeddings table
CREATE TABLE skill_embeddings (
  coordinate     TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  branch         TEXT NOT NULL,
  is_leaf        BOOLEAN NOT NULL,
  parent_coord   TEXT,
  doc_text       TEXT NOT NULL,       -- full text that was embedded
  embedding      vector(4096),        -- matches e5-mistral-7b-instruct output
  content_hash   TEXT NOT NULL,       -- SHA-256 of doc_text, used for diff detection
  indexed_at     TIMESTAMP NOT NULL,
  embedding_model TEXT NOT NULL       -- record which model was used
);

-- Index for fast cosine similarity search
CREATE INDEX ON skill_embeddings
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

Each skill is stored as one row. The `content_hash` column is the key to efficient incremental updates — if the hash of a skill's `b.txt` hasn't changed, it doesn't need to be re-embedded.

**What gets embedded per skill:**

```
[K1.2.1] Processing Elements
Branch: K — HPC Knowledge
Parent: K1.2 — Hardware Architectures
Type: Leaf Skill

Description: <background text>

Learning Objectives:
1. <objective>
2. <objective>

Requirements (Internal): <list>
Requirements (External): <list>
```

Combining all meaningful fields into a single string before embedding produces significantly richer and more accurate retrieval than embedding the name alone.

#### GitHub Webhook — Automatic Self-Updating Index

The vector store must stay in sync with the `skill-tree` and `skill-tree-wiki` GitHub repositories. This is handled by a **GitHub webhook** that fires every time a commit is pushed to the `master` branch of either repo.

**Setup (one-time, done by the tool administrator):**

In each repo's GitHub settings, add a webhook:
- **Payload URL:** `https://<tool-domain>/api/webhooks/github`
- **Content type:** `application/json`
- **Secret:** a shared secret stored in the tool's environment config
- **Events:** `push` only

**Webhook handler logic (server-side):**

```
POST /api/webhooks/github

1. Verify HMAC-SHA256 signature using the shared secret
   → reject with 401 if invalid

2. Parse the push payload — extract list of changed files:
   modified[], added[], removed[]

3. Determine which skills are affected:
   - Any changed b.txt file → re-embed that skill
   - skill-tree.mm changed → re-parse the full tree structure,
     update the coordinate index, then re-embed any node whose
     TEXT or LINK changed

4. For each affected skill:
   a. Fetch the new b.txt content from the repo (via GitHub API)
   b. Build the combined embedding text
   c. Compute SHA-256 hash
   d. Compare against content_hash in skill_embeddings
   e. If changed: call SAIA /v1/embeddings → upsert the row
   f. If removed: DELETE the row

5. Update the in-memory skill tree cache to match

6. Log the update event with timestamp and count of skills re-indexed
```

This means the vector store is updated **within seconds** of a PR being merged into the HPCCF repos, with no manual intervention and no scheduled polling needed.

**Webhook verification** is mandatory — all incoming requests must have a valid `X-Hub-Signature-256` header computed with the shared secret. Unsigned requests are rejected immediately.

**Fallback polling:** In case the webhook is unavailable or misconfigured, a background job also polls both repos every 60 minutes and runs the same diff-and-update logic. This acts as a safety net but is not the primary mechanism.

**Admin dashboard indicator:** The settings page shows the last time each repo's index was successfully updated, and whether the update was triggered by a webhook or a poll. A red warning appears if the index is more than 2 hours behind the latest commit.

#### Retrieval at Query Time

```
RAGService.retrieve(query, topK, filters?) → SkillDocument[]
```

1. Embed the query using SAIA `e5-mistral-7b-instruct`
2. Run cosine similarity search against `skill_embeddings` using pgvector
3. Apply optional metadata filters (e.g. `branch = 'K'` to narrow to Knowledge subtree)
4. Return the top-K results with similarity scores
5. Pass the retrieved skill documents as context in the SAIA LLM prompt

```sql
-- Example: retrieve top 15 most similar skills to a query embedding
SELECT coordinate, name, doc_text,
       1 - (embedding <=> $1::vector) AS similarity
FROM skill_embeddings
WHERE branch = $2          -- optional filter
ORDER BY embedding <=> $1::vector
LIMIT 15;
```

#### Hybrid Retrieval — Vector Search + Structured Index

| Task | Method |
|---|---|
| Find skills semantically similar to a course topic | pgvector cosine similarity |
| Does coordinate K1.2.3 already exist? | Structured coordinate index (exact lookup) |
| Is there a skill with this exact name? | Structured index (normalised string match) |
| Are there skills covering a similar concept? | pgvector cosine similarity |
| Validate that parent K1.2 exists | Structured coordinate index |
| Fetch few-shot learning objective examples | pgvector retrieval → extract objectives from results |

#### RAG Usage Per Tool

*Tool 1 — Skill Addition:*
- "Propose Learning Objectives": retrieve top 5 nearest skills → pass their objectives as few-shot examples in the SAIA prompt
- Duplicate detection: cosine similarity against all existing embeddings; flag anything above threshold

*Tool 2 — Course Mapping:*
- Retrieve top 15 nearest skills per course topic → SAIA LLM decides which are genuine matches vs false positives
- Gap analysis: topics where no retrieved skill scores above 0.75 are flagged as candidates for new skills

*Tool 3 — CSV Bulk Import:*
- Per row: retrieve top 5 nearest skills → SAIA LLM checks for semantic overlap → surfaces conflicts in the review table

**Similarity threshold guidance (tunable in admin settings):**
- Score ≥ 0.90 → likely duplicate, block and warn
- Score 0.75–0.89 → possible overlap, warn and ask user to review
- Score < 0.75 → no significant overlap, proceed

---

### 0.5 User Settings Page

A dedicated settings/profile page where users:
- See their GitHub identity
- Configure their AI provider (dropdown: SAIA / OpenAI / Custom)
- Enter API key (stored encrypted in DB, never returned to frontend in plaintext)
- Enter custom endpoint URL and model name
- Test their connection with a "Verify" button

---

## Phase 1 — Skill Addition Tool (Page 1)

**Goal:** Let a user add a new skill to both the `.mm` file and the wiki, with AI assistance for learning outcomes.

### 1.1 UI Layout

Split into two panels:

**Left panel — Skill Form:**
- Skill coordinate (e.g. `K1.2.3`) — typed or selected from a tree browser
- Skill name (short, accurate label)
- Skill type: Leaf Skill or Overview Node
- Parent node (auto-filled from coordinate, validated against tree)
- Background/Description (textarea)
- Requirements — Internal (multi-select from existing skills via search) + External (free text)
- Learning Objectives (dynamic list, each item is one objective)
- Further Reading (optional links)

**Right panel — Live Preview:**
- Shows the generated `b.txt` markdown in real time as the user types
- Shows how the node would appear in the `.mm` tree (indented text representation)

### 1.2 Coordinate / Tree Browser

- An interactive collapsible tree viewer (rendered from the parsed skill tree)
- User can click a node to select it as the parent
- The coordinate field auto-populates based on position (next available number)
- The system checks: does this coordinate already exist? → warn user immediately
- Visual indicator: green = available, red = already taken

### 1.3 AI Feature — "Rewrite to Bloom's Taxonomy"

**Button:** `✨ Rewrite to Bloom's`

- Takes the user's free-text learning objectives
- Sends to AI with a prompt that includes:
  - The HPCCF Bloom's format: `[Bloom's verb] [what] so that [context]`
  - A set of example objectives pulled from existing skills in the wiki (few-shot examples)
  - Instruction to cover all six Bloom's levels where appropriate (Remember, Understand, Apply, Analyse, Evaluate, Create)
- Returns a rewritten list
- Displayed as a diff (original vs suggested) so users can accept/reject each item individually

**Prompt engineering note:** The system prompt must include 3–5 real examples extracted from the wiki at runtime so the model matches the house style.

### 1.4 AI Feature — "Propose Learning Objectives"

**Button:** `🤖 Propose Objectives`

- Requires: coordinate + skill name to be filled in
- AI receives:
  - The skill name and coordinate
  - The parent node's description and its sibling skills (context from wiki)
  - Instruction to generate 4–8 Bloom's-formatted learning objectives covering basic to advanced understanding
  - Hard constraint: objectives must be universal (site/centre/computer independent)
- Returns proposed objectives; user edits before accepting

### 1.5 Duplicate Detection (Pre-Submit)

Before allowing export, the system runs:
1. **Exact coordinate check** — is this coordinate already in the tree?
2. **Name similarity check** — is there a skill with the same or very similar name under the same parent?
3. **AI semantic check** — send the proposed skill description + name to the AI and ask: "Does any of the following existing skills already cover this content?" (passes nearby skills as context)

If a duplicate or near-duplicate is found, the user sees a warning with a link to the existing skill. They can choose to proceed (if genuinely different) or cancel and instead amend the existing skill.

### 1.6 Export

On "Export for PR" button:
- Generate the modified `skill-tree.mm` with the new `<node>` inserted at the correct position, with a new unique Freeplane ID (timestamp-based), and LINK pointing to the new `b.txt` path
- Generate the new `b.txt` file at the correct path
- Package both into a ZIP download: `hpccf-skill-update-<coordinate>-<timestamp>.zip`
- ZIP contains:
  - `skill-tree.mm` (full updated file)
  - `wiki/<path>/b.txt` (new wiki file)
  - `INSTRUCTIONS.md` — explains exactly which files to replace and how to open a PR

---

## Phase 2 — Course Mapping Tool (Page 2)

**Goal:** Let educators paste courseware and have the AI identify which HPCCF skills are taught, flag gaps, and suggest additions.

### 2.1 UI Layout

Three-column layout:

**Column 1 — Course Input:**
- Large textarea: "Paste your course description, syllabus, or learning outcomes here"
- Optional: upload a `.txt`, `.md`, or `.pdf` file
- "Analyse Course" button

**Column 2 — Mapped Skills:**
- Scrollable list of skills identified as present in the course
- Each skill shows: coordinate, name, match confidence (High / Medium / Low)
- Clicking a skill opens its full wiki entry in Column 3

**Column 3 — Skill Detail / Add Skill Panel:**
- Default: shows selected skill's full wiki content
- When a "missing skill" is clicked: becomes the Skill Addition mini-form (pre-filled)

### 2.2 AI Analysis Workflow

When "Analyse Course" is pressed:

**Step 1 — Skill Tree Context Injection**  
The full skill tree (coordinates + names + brief descriptions) is passed to the AI as structured context. For large trees, only the names and coordinates are passed first; full descriptions are fetched on demand.

**Step 2 — Matching Pass**  
Prompt: "Given the following HPC skill tree, identify which skills are covered by this course content. Return a JSON list of: `{coordinate, name, confidence, evidence}` where evidence is a short quote from the course that justifies the match."

**Step 3 — Gap Analysis Pass**  
Prompt: "Now identify any topics in the course that are NOT covered by any existing skill in the tree. For each gap, propose: `{proposed_name, proposed_parent_coordinate, rationale}`."

**Step 4 — Deduplication Check on Proposed Skills**  
For each AI-proposed new skill, the system automatically checks the duplicate index before showing it to the user.

### 2.3 Results Display

**"Skills Found in Your Course" section:**
- Grouped by root branch (K, USE, SD, PE, etc.)
- Each skill is a clickable card: coordinate badge + name + confidence chip + evidence snippet

**"Skills Missing from Skill Tree" section:**
- Each proposed skill shown as: suggested name + suggested parent + rationale
- Chip label: "NEW SKILL" in amber
- Clickable: opens the right panel pre-filled with the suggestion ready to export

**"Amendment Suggestions" section:**
- Where the course covers a topic that partially matches an existing skill but the learning outcomes are incomplete
- Shows: existing skill coordinate + what's missing + suggested additional learning objective
- Chip label: "AMEND SKILL" in blue
- Clickable: opens the right panel in "amend mode" — loads the existing `b.txt` and adds the new objective

### 2.4 Output

- "Download Skill Report" — exports a clean Markdown or PDF report listing all mapped skills (useful for EU training project tagging and HPCCF compatibility documentation)
- Format: `Course: [name] | Skills covered: [list with coordinates]`

---

## Phase 3 — CSV Bulk Import Tool (Page 3)

**Goal:** Let users submit multiple new skills at once via a structured CSV, with AI review before export.

### 3.1 CSV Template

A downloadable template is provided. Fixed columns (the AI does NOT guess columns — the template must be used):

| Column | Required | Notes |
|---|---|---|
| `coordinate` | Yes | e.g. `K1.2.3` |
| `name` | Yes | Short skill name |
| `skill_type` | Yes | `leaf` or `overview` |
| `parent_coordinate` | Yes | Coordinate of the parent node |
| `description` | Yes | Background text |
| `learning_objectives` | Yes | Pipe-separated list: `obj1 | obj2 | obj3` |
| `internal_requirements` | No | Pipe-separated coordinates |
| `external_requirements` | No | Pipe-separated plain text |
| `further_reading` | No | Pipe-separated URLs |

A "Download CSV Template" button is always visible on this page.

### 3.2 Upload & Parse

- User uploads the completed CSV
- Frontend validates column headers match template exactly — if not, shows a clear error before any AI processing
- Each row is parsed into a `SkillDraft` object

### 3.3 AI Review Agent

For each row the AI agent checks:

1. **Coordinate validity** — does the parent coordinate exist in the current tree?
2. **Coordinate conflict** — does this exact coordinate already exist?
3. **Name duplicate** — is there a skill with the same or similar name in the same branch?
4. **Learning objectives format** — are they Bloom's compliant?
5. **Internal requirements validity** — do all referenced coordinates exist?
6. **Scope check** — does this skill overlap with an existing skill's learning objectives?

### 3.4 Review Interface

After AI analysis, the CSV is displayed as an **editable table** in the browser:

- Each row gets a status indicator:
  - 🟢 **Ready** — no issues
  - 🟡 **Warning** — minor issue, user should review (e.g. learning objectives not fully Bloom's compliant)
  - 🔴 **Conflict** — must be resolved before export (e.g. duplicate coordinate, invalid parent)
- Clicking a row expands it to show the full issue description and allows inline editing of any field
- The AI's specific concern is shown in plain language, e.g.: "Skill K1.2.3 already exists as 'Hardware Networks'. Consider amending that skill instead, or choose a different coordinate."
- Users can edit directly in the table and re-run validation on individual rows
- A "Re-validate All" button re-runs the full AI review on the current state

### 3.5 Export

- "Export Ready Skills" — exports only the 🟢 green rows
- "Export All (with warnings)" — exports green + yellow rows
- Red rows are always excluded until resolved
- Export produces a ZIP with:
  - Updated `skill-tree.mm`
  - All new `b.txt` files at correct paths
  - `INSTRUCTIONS.md`

---

## Phase 4 — Polish, Integration & Non-Functional Requirements

### 4.1 Navigation

Three tools accessible from a top navigation bar:
- **Add / Edit Skill** (Tool 1)
- **Map a Course** (Tool 2)
- **Bulk Import (CSV)** (Tool 3)
- **Settings** (AI provider + profile)

### 4.2 Skill Tree Browser (Shared Component)

A reusable collapsible tree component used across all three tools:
- Lazy-loads children on expand
- Search/filter by name or coordinate
- Colour-coded by root branch
- Clicking any node shows its wiki content in a side panel
- Used in Tool 1 for parent selection, Tool 2 for skill mapping results, Tool 3 for conflict navigation

### 4.3 PR Workflow Guidance

Every export ZIP includes a `INSTRUCTIONS.md` that covers:
1. Which files have changed and where they go in each repo
2. How to open a PR against `HPC-certification-forum/skill-tree`
3. How to open a corresponding PR against `HPC-certification-forum/skill-tree-wiki`
4. Reminder that all changes require board review and will never be auto-merged
5. Attribution: the user's GitHub identity (from login) should be credited in the PR description

**Optional Phase 4 enhancement:** A "Open PR for me" button that uses the user's stored GitHub OAuth token to open a draft PR directly from the tool, pre-filled with a description, the changed files, and the user's identity. This aligns with the GitHub login strategy and removes the manual upload step while still requiring board approval.

### 4.4 Skill Tree Freshness

- The tool fetches the latest `skill-tree.mm` and wiki on first load of each session
- A cache is maintained server-side, refreshed every 60 minutes
- A "Refresh Skill Tree" button lets users force a pull of the latest state
- If the tool detects the cached tree is stale (older than 2 hours), a banner warns the user

### 4.5 Security & Privacy

- API keys are stored encrypted in the database (AES-256)
- API keys are never returned to the browser in plaintext after initial save
- All AI requests are proxied through the backend — the browser never calls AI APIs directly
- GitHub OAuth tokens are stored server-side only
- Users can delete their account and all stored data at any time

---

## Freeplane `.mm` Compatibility Requirements

This section is a hard technical constraint that governs every part of the tool that touches the `.mm` file. The exported file must open correctly in Freeplane without any manual repair.

### File Header

The file must begin with exactly:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<map version="freeplane 1.X.X">
```

The tool must read the `version` attribute from the existing file and write it back unchanged. It must never silently upgrade or downgrade the version string, as Freeplane uses this to detect format compatibility.

### Node ID Generation

Every `<node>` element requires a globally unique `ID` attribute. The HPCCF tree uses the format `ID_<integer>` where the integer is a Unix timestamp in **milliseconds** at the time of creation. The tool must:

- Read all existing IDs from the file at parse time and store them in a set
- Generate new IDs using `Date.now()` in milliseconds (e.g. `ID_1713000000000`)
- After generating, check against the existing ID set — retry with `+1` increment if a collision occurs (extremely unlikely but must be safe)
- Never reuse an ID that already exists anywhere in the file

### Required Attributes on Every New Node

| Attribute | Type | Value Rule |
|---|---|---|
| `TEXT` | string | Display label, format: `<position>: <Name> (<Coordinate>)` |
| `ID` | string | `ID_` + millisecond timestamp, globally unique |
| `CREATED` | integer | Unix milliseconds at export time |
| `MODIFIED` | integer | Unix milliseconds at export time (same as CREATED for new nodes) |
| `LINK` | string | Relative path to wiki file, e.g. `k/1/2/3/b.txt` |

Optional but should be included to match existing tree conventions:

| Attribute | Value |
|---|---|
| `FOLDED` | `"true"` — new nodes should be folded (collapsed) by default so they don't expand the whole map on open |
| `LOCALIZED_STYLE_REF` | `"default"` — matches the styling of all other leaf nodes in the tree |
| `POSITION` | `"bottom_or_right"` — only required on direct children of the root node |

### Parent Node `MODIFIED` Timestamp

When a new child node is inserted under a parent, the parent's `MODIFIED` attribute must be updated to the current timestamp in milliseconds. This is how Freeplane tracks which parts of the map have changed and is required for correct version history display.

### Node Insertion Position

Nodes in the `.mm` file are ordered by their position number (the `<n>:` prefix in `TEXT`). When inserting a new node, the tool must:

1. Parse the sibling nodes of the intended parent
2. Identify the correct insertion point based on the new node's position number
3. Insert the XML element at that position — not appended to the end

This ensures the tree remains sorted as Freeplane and contributors expect it.

### Preserving the Root Node and Styles Block

The root `<node TEXT="Skill Tree">` element contains a large `<hook NAME="MapStyle">` block with all colour and style definitions for the map. This block must be:

- Read from the original file verbatim
- Written back to the output file unchanged
- Never regenerated, reformatted, or trimmed

Modifying this block even slightly will break the visual styling of the entire map when opened in Freeplane.

### Encoding and Special Characters

- File encoding must be `UTF-8`
- All text values that may contain `<`, `>`, `&`, `"`, or `'` must be properly XML-escaped
- Skill names or descriptions are never embedded as raw text inside node `TEXT` attributes if they contain special characters — they must be escaped (e.g. `&amp;`, `&lt;`)
- The tool must not introduce any Windows-style `\r\n` line endings — Freeplane on Linux/Mac will handle `\n` cleanly

### Validation Before Export

Before the ZIP is generated, the tool must run a validation pass on the modified `.mm` file:

1. **XML well-formedness check** — parse the output XML and confirm no parse errors
2. **Unique ID check** — scan all `ID` attributes and confirm no duplicates
3. **LINK path check** — confirm every `LINK` attribute value has a corresponding `b.txt` file either already in the wiki repo or in the set of new files being exported
4. **Schema sanity check** — confirm required attributes (`TEXT`, `ID`, `CREATED`, `MODIFIED`) are present on every `<node>` element

If any check fails, the export is blocked and the user is shown a clear error. This prevents corrupted files from entering the repo.

### Testing Strategy

The tool's `.mm` output must be tested by:
- Opening the exported file directly in Freeplane and verifying the new node appears in the correct position, with the correct link, and that clicking the link opens the correct wiki page
- Confirming the existing tree style and colours are unchanged
- Confirming the file can be re-imported by the tool itself (round-trip stability)

A set of automated tests using known good `.mm` files from the HPCCF repo should be part of the Phase 0 development work, run on every build.

---

## Phase Summary

| Phase | Deliverable | Depends On |
|---|---|---|
| 0 | Repo parser, AI abstraction, RAG pipeline + vector store, GitHub auth, user settings | Nothing |
| 1 | Skill Addition Tool with Bloom's AI features + export (RAG used for few-shot examples + duplicate detection) | Phase 0 |
| 2 | Course Mapping Tool with gap analysis + skill linking (RAG is the core retrieval engine) | Phase 0, Phase 1 (mini-form reuse) |
| 3 | CSV Bulk Import with AI review table (RAG used for per-row duplicate/overlap checking) | Phase 0, Phase 1 (export logic reuse) |
| 4 | Polish, shared tree browser, PR guidance, optional PR automation | Phases 1–3 |

---

## Key Technical Risks & Mitigations

| Risk | Mitigation |
|---|---|
| `.mm` file format changes between versions | Pin to a specific schema version; validate parsed output against known good nodes |
| AI proposes invalid coordinates | Always validate AI output against the live tree index before displaying to user |
| Large skill tree slowing AI context window | RAG retrieves only top-N relevant skills per query — full tree never enters the prompt |
| RAG retrieval missing relevant skills (low recall) | Tune similarity threshold; hybrid retrieval (vector + keyword); manual tree browse as fallback |
| Embedding model mismatch after re-index | Store embedding model name per row in `skill_embeddings`; if model changes, trigger full re-index automatically |
| GitHub webhook delivery fails or is delayed | 60-minute polling fallback ensures index catches up; admin dashboard shows index lag |
| Webhook receives forged payload | HMAC-SHA256 signature verification on every incoming request; unsigned requests rejected with 401 |
| SAIA embeddings endpoint down during re-index | Retry with exponential backoff; partial updates are safe since each skill row is updated independently |
| Users submitting skills that clash with in-flight PRs not yet merged | Banner noting the index reflects merged state only, not open PRs |
| Non-SAIA provider lacking embeddings endpoint | Automatic fallback to local `all-MiniLM-L6-v2`; banner informs user that retrieval quality is reduced |

---

*Plan version 1.0 — based on HPCCF skill-tree repo structure, skill-tree-wiki markdown format, SAIA OpenAI-compatible API, and requirements gathered April 2026.*
