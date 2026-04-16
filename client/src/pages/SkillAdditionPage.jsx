import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { handleError, logInfo } from '../utils/logger';
import TreeBrowser from '../components/TreeBrowser';

function SkillAdditionPage() {
  const [tree, setTree] = useState(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [skillForm, setSkillForm] = useState({
    coordinate: '',
    name: '',
    skill_type: 'leaf',
    parent_coordinate: '',
    description: '',
    learning_objectives: [''],
    internal_requirements: [],
    external_requirements: [],
    further_reading: []
  });
  const [preview, setPreview] = useState('');
  const [duplicateCheck, setDuplicateCheck] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState(null);
  const [errors, setErrors] = useState([]);
  const [success, setSuccess] = useState(null);
  const [treeLoadError, setTreeLoadError] = useState(null);
  // Internal context for AI (separate from form state)
  const [parentContext, setParentContext] = useState({ description: '', siblings: [] });

  useEffect(() => {
    loadTree();
  }, []);

  async function loadTree() {
    try {
      setTreeLoadError(null);
      const { data } = await api.getSkillTree();
      setTree(data.tree);
      setTreeLoadError(null);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to load skill tree';
      const processedError = handleError('SkillAddition', err, { context: 'load tree' });
      setTreeLoadError(msg);
      setErrors(prev => [...prev, `Failed to load skill tree: ${msg}`]);
    }
  }

  // Update preview whenever form changes
  useEffect(() => {
    generatePreview();
  }, [skillForm]);

  function generatePreview() {
    const { coordinate, name, description, learning_objectives, internal_requirements, external_requirements, further_reading } = skillForm;
    const timestamp = Date.now();
    
    const objectivesText = learning_objectives.filter(Boolean).map((o, i) => `${i + 1}. ${o}`).join('\n') || '1. [Bloom\'s verb] [what] so that [context]';
    const internalText = (internal_requirements || []).length > 0 
      ? (internal_requirements || []).map(r => `- ${r}`).join('\n') 
      : '- None';
    const externalText = (external_requirements || []).length > 0 
      ? (external_requirements || []).map(r => `- ${r}`).join('\n') 
      : '- None';
    const readingText = (further_reading || []).length > 0 
      ? (further_reading || []).map(r => `- ${r}`).join('\n') 
      : '- None';

    const wikiPath = coordinate.toLowerCase().replace(/([A-Z]+)([\d.]+)/, (m, b, n) => b.toLowerCase() + '/' + n.replace(/\./g, '/')) + '/b.txt';

    setPreview(`# ${coordinate || 'K1.2.X'}: ${name || 'Skill Name'}

**Background:**
${description || '(not yet provided)'}

**Requirements:**

*Internal:*
${internalText}

*External:*
${externalText}

**Learning Objectives:**
${objectivesText}

**Further Reading:**
${readingText}

---

.mm node:
<node TEXT="1: ${name || 'Skill Name'} (${coordinate || 'K1.2.X'})"
      ID="ID_${timestamp}"
      CREATED="${timestamp}"
      MODIFIED="${timestamp}"
      LINK="${wikiPath}"
      FOLDED="true"
      LOCALIZED_STYLE_REF="default"/>`);
  }

  function updateField(field, value) {
    setSkillForm(prev => ({ ...prev, [field]: value }));
  }

  function updateObjective(index, value) {
    const objectives = [...skillForm.learning_objectives];
    objectives[index] = value;
    setSkillForm(prev => ({ ...prev, learning_objectives: objectives }));
  }

  function addObjective() {
    setSkillForm(prev => ({
      ...prev,
      learning_objectives: [...prev.learning_objectives, '']
    }));
  }

  function removeObjective(index) {
    setSkillForm(prev => ({
      ...prev,
      learning_objectives: prev.learning_objectives.filter((_, i) => i !== index)
    }));
  }

  async function handleTreeSelect(node) {
    setSkillForm(prev => ({
      ...prev,
      parent_coordinate: node.coordinate,
    }));
    setParentContext({ description: node.displayText || '', siblings: [] });

    try {
      const { data: siblingsResp } = await api.getSiblings(node.coordinate);
      setParentContext(prev => ({
        ...prev,
        siblings: (siblingsResp.siblings || []).map(s => ({ ...s }))
      }));
    } catch (err) {
      handleError('SkillAddition', err, { context: 'fetch siblings (non-critical)' });
    }
  }

  async function runDuplicateCheck() {
    if (!skillForm.coordinate || !skillForm.name) {
      setErrors(['Coordinate and name are required for duplicate check']);
      return;
    }

    setLoading(true);
    setErrors([]);
    try {
      const { data } = await api.checkDuplicate({
        coordinate: skillForm.coordinate,
        name: skillForm.name,
        description: skillForm.description
      });
      setDuplicateCheck(data);
    } catch (err) {
      const msg = err.response?.data?.error || 'Duplicate check failed';
      handleError('SkillAddition', err, { context: 'duplicate check' });
      setErrors([msg]);
    } finally {
      setLoading(false);
    }
  }

async function rewriteBlooms() {
    const objectives = skillForm.learning_objectives.filter(Boolean);
    
    if (objectives.length === 0) {
      setErrors(['Add some learning objectives first']);
      return;
    }

    setAiLoading(true);
    setErrors([]);
    try {
      const { data } = await api.rewriteBlooms({
        objectives,
        skillName: skillForm.name,
        coordinate: skillForm.coordinate
      });
      setAiSuggestion({ type: 'blooms', original: objectives, rewritten: data.rewritten });
    } catch (err) {
      const msg = err.response?.data?.error || 'AI rewrite failed';
      handleError('SkillAddition', err, { context: 'bloom rewrite' });
      setErrors([msg]);
    } finally {
      setAiLoading(false);
    }
  }

  async function rewriteSingleObjective(index) {
    const objective = skillForm.learning_objectives[index];
    if (!objective || !objective.trim()) {
      return;
    }

    setAiLoading(true);
    setErrors([]);
    setAiSuggestion({ type: 'blooms', targetIndex: index, original: [objective], rewritten: [] });
    
    try {
      const { data } = await api.rewriteBlooms({
        objectives: [objective],
        skillName: skillForm.name,
        coordinate: skillForm.coordinate
      });
      
      // Update the specific objective with the rewritten version
      if (data.rewritten && data.rewritten.length > 0) {
        setSkillForm(prev => ({
          ...prev,
          learning_objectives: prev.learning_objectives.map((obj, i) => 
            i === index ? data.rewritten[0] : obj
          )
        }));
      }
      setAiSuggestion(null);
    } catch (err) {
      const msg = err.response?.data?.error || 'AI rewrite failed';
      handleError('SkillAddition', err, { context: 'single bloom rewrite' });
      setErrors([msg]);
      setAiSuggestion(null);
    } finally {
      setAiLoading(false);
    }
  }

  async function aiMagicSkillNaming() {
    if (!skillForm.name || !skillForm.name.trim()) {
      setErrors(['Please enter a skill name first']);
      return;
    }

    setAiLoading(true);
    setErrors([]);
    setAiSuggestion({ type: 'skillNaming' });
    
    try {
      const { data } = await api.aiMagicSkillNaming({
        name: skillForm.name,
        parentCoordinate: skillForm.parent_coordinate,
        existingTree: tree
      });
      
      // Auto-accept all suggestions
      setSkillForm(prev => ({
        ...prev,
        coordinate: data.suggestedCoordinate || prev.coordinate,
        name: data.suggestedName || prev.name,
        description: data.suggestedDescription || prev.description,
        learning_objectives: data.suggestedObjectives || prev.learning_objectives
      }));
      
      setAiSuggestion(null);
      setSuccess([`✨ AI Magic applied! Coordinated: ${data.suggestedCoordinate || prev.coordinate}, Renamed: ${data.suggestedName || prev.name}, Added ${data.suggestedObjectives?.length || 0} objectives`]);
    } catch (err) {
      const msg = err.response?.data?.error || 'AI magic failed';
      handleError('SkillAddition', err, { context: 'AI magic skill naming' });
      setErrors([msg]);
      setAiSuggestion(null);
    } finally {
      setAiLoading(false);
    }
  }

  async function proposeObjectives() {
    if (!skillForm.name || !skillForm.coordinate) {
      setErrors(['Skill name and coordinate are required']);
      return;
    }

    setAiLoading(true);
    setErrors([]);
    try {
      const { data } = await api.proposeObjectives({
        name: skillForm.name,
        coordinate: skillForm.coordinate,
        parentDescription: parentContext.description || '',
        siblings: parentContext.siblings || []
      });
      setSkillForm(prev => ({
        ...prev,
        learning_objectives: data.objectives
      }));
    } catch (err) {
      const msg = err.response?.data?.error || 'AI proposal failed';
      handleError('SkillAddition', err, { context: 'propose objectives' });
      setErrors([msg]);
    } finally {
      setAiLoading(false);
    }
  }

  function acceptAiSuggestion() {
    if (aiSuggestion?.type === 'blooms') {
      setSkillForm(prev => ({
        ...prev,
        learning_objectives: aiSuggestion.rewritten
      }));
      setAiSuggestion(null);
    }
  }

  function rejectAiSuggestion() {
    setAiSuggestion(null);
  }

  async function handleExport() {
    if (!skillForm.coordinate || !skillForm.name) {
      setErrors(['Coordinate and name are required']);
      return;
    }

    setLoading(true);
    setErrors([]);
    setSuccess(null);
    try {
      let rawXml = '';
      try {
        const { data: xmlData } = await api.getRawXml();
        rawXml = xmlData.rawXml || '';
      } catch (xmlErr) {
        handleError('SkillAddition', xmlErr, { context: 'fetch raw XML' });
      }
      
      if (!rawXml) {
        setErrors(['Cannot export: skill tree XML file is not accessible on the server.']);
        setLoading(false);
        return;
      }

      const response = await api.exportSkill({
        skill: skillForm,
        mmXmlContent: rawXml
      });

      const blob = new Blob([response.data], { type: 'application/zip' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hpccf-skill-update-${skillForm.coordinate}-${Date.now()}.zip`;
      a.click();
      window.URL.revokeObjectURL(url);
      setSuccess('Export successful! ZIP downloaded.');
    } catch (err) {
      const msg = err.response?.data?.error || 'Export failed';
      handleError('SkillAddition', err, { context: 'export skill' });
      setErrors([msg]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h2 style={{ marginBottom: '1rem' }}>Add / Edit Skill</h2>

      {treeLoadError && (
        <div className="alert alert-error">
          ⚠️ Skill tree failed to load: {treeLoadError}. Some features may not work.
        </div>
      )}

      {errors.length > 0 && (
        <div className="alert alert-error">
          {errors.map((e, i) => <div key={i}>{e}</div>)}
        </div>
      )}

      {success && (
        <div className="alert alert-success">{success}</div>
      )}

      {duplicateCheck && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h3 style={{ fontSize: '0.9rem', marginBottom: '0.5rem' }}>Duplicate Check Results</h3>
          {duplicateCheck.coordinateExists && (
            <div className="alert alert-error">
              ⚠️ Coordinate {duplicateCheck.existingCoordinate?.coordinate} already exists as 
              "{duplicateCheck.existingCoordinate?.name}"
            </div>
          )}
          {duplicateCheck.nameSimilarity?.length > 0 && (
            <div className="alert alert-warning">
              Similar names found: {duplicateCheck.nameSimilarity.map(n => n.name).join(', ')}
            </div>
          )}
          {duplicateCheck.semanticOverlap?.length > 0 && (
            <div className="alert alert-info">
              Possible semantic overlap: {duplicateCheck.semanticOverlap.map(s => 
                `${s.coordinate}: ${s.name} (${(s.similarity * 100).toFixed(0)}%)`
              ).join(', ')}
            </div>
          )}
          {!duplicateCheck.coordinateExists && duplicateCheck.nameSimilarity?.length === 0 && (
            <div className="alert alert-success">✅ No duplicates found. Coordinate and name appear available.</div>
          )}
        </div>
      )}

      {aiSuggestion && !aiSuggestion.targetIndex && aiSuggestion.type === 'blooms' && (
        <div className="card" style={{ marginBottom: '1rem', border: '1px solid var(--accent-blue)' }}>
          <h3 style={{ fontSize: '0.9rem', marginBottom: '0.5rem' }}>✨ AI Suggestion</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', fontSize: '0.85rem' }}>
            <div>
              <strong style={{ color: 'var(--text-secondary)' }}>Original</strong>
              <ul style={{ marginTop: '0.5rem', paddingLeft: '1.2rem' }}>
                {aiSuggestion.original.map((o, i) => <li key={i}>{o}</li>)}
              </ul>
            </div>
            <div>
              <strong style={{ color: 'var(--accent-blue)' }}>Suggested</strong>
              <ul style={{ marginTop: '0.5rem', paddingLeft: '1.2rem' }}>
                {aiSuggestion.rewritten.map((o, i) => <li key={i}>{o}</li>)}
              </ul>
            </div>
          </div>
          <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
            <button className="btn btn-primary" onClick={acceptAiSuggestion}>Accept</button>
            <button className="btn btn-secondary" onClick={rejectAiSuggestion}>Reject</button>
          </div>
        </div>
      )}

      <div className="split-pane">
        {/* Left panel - Form */}
        <div className="card">
          <h3 style={{ marginBottom: '1rem', fontSize: '1rem' }}>Skill Form</h3>

          <div style={{ marginBottom: '1rem' }}>
            <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.25rem', display: 'block' }}>
              Search Tree
            </label>
            <input
              type="text"
              className="form-control"
              placeholder="Filter by name or coordinate..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              style={{ marginBottom: '0.5rem' }}
            />
            <div style={{ maxHeight: '200px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <TreeBrowser 
                tree={tree} 
                onSelect={handleTreeSelect} 
                selectedCoord={skillForm.parent_coordinate}
                filter={searchFilter}
              />
            </div>
            {skillForm.parent_coordinate && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                Parent: <strong>{skillForm.parent_coordinate}</strong>
              </div>
            )}
          </div>

          <div className="form-group">
            <label>Coordinate</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. K1.2.3"
              value={skillForm.coordinate}
              onChange={(e) => updateField('coordinate', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label>
              Skill Name
              <button
                className="btn btn-secondary"
                style={{ float: 'right', padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                onClick={aiMagicSkillNaming}
                disabled={aiLoading || !skillForm.name}
                title="AI will suggest proper formatting, coordinate, description and objectives"
              >
                {aiLoading && aiSuggestion?.type !== 'skillNaming' ? <span className="spinner" /> : '🪄'} AI Magic
              </button>
            </label>
            <input
              type="text"
              className="form-control"
              placeholder="Short, accurate name"
              value={skillForm.name}
              onChange={(e) => updateField('name', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label>Skill Type</label>
            <select
              className="form-control"
              value={skillForm.skill_type}
              onChange={(e) => updateField('skill_type', e.target.value)}
            >
              <option value="leaf">Leaf Skill</option>
              <option value="overview">Overview Node</option>
            </select>
          </div>

          <div className="form-group">
            <label>Background / Description</label>
            <textarea
              className="form-control"
              placeholder="Describe this skill..."
              value={skillForm.description}
              onChange={(e) => updateField('description', e.target.value)}
              rows={4}
            />
          </div>

          <div className="form-group">
            <label>
              Learning Objectives
              <button
                className="btn btn-secondary"
                style={{ float: 'right', padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                onClick={addObjective}
              >
                + Add
              </button>
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <button
                className="btn btn-secondary"
                style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                onClick={proposeObjectives}
                disabled={aiLoading || !skillForm.name}
              >
                {aiLoading && !aiSuggestion ? <span className="spinner" /> : '🤖'} Propose Objectives
              </button>
            </div>
{skillForm.learning_objectives.map((obj, i) => (
               <div key={i} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.4rem', alignItems: 'center' }}>
                 <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', paddingTop: '0.5rem', minWidth: '20px' }}>{i + 1}.</span>
                 <input
                   type="text"
                   className="form-control"
                   placeholder="[Bloom's verb] [what] so that [context]"
                   value={obj}
                   onChange={(e) => updateObjective(i, e.target.value)}
                   style={{ flex: 1 }}
                 />
                 {obj && (
                   <button
                     className="btn btn-secondary"
                     style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                     onClick={() => rewriteSingleObjective(i)}
                     disabled={aiLoading}
                     title="Rewrite this objective to Bloom's format"
                   >
                     {aiLoading && aiSuggestion?.type === 'blooms' && aiSuggestion?.targetIndex === i ? <span className="spinner" /> : '✨'}
                   </button>
                 )}
                 {skillForm.learning_objectives.length > 1 && (
                   <button
                     className="btn btn-secondary"
                     style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', color: 'var(--accent-red)' }}
                     onClick={() => removeObjective(i)}
                   >
                     ×
                   </button>
                 )}
               </div>
             ))}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
            <button
              className="btn btn-secondary"
              onClick={runDuplicateCheck}
              disabled={loading || !skillForm.coordinate || !skillForm.name}
            >
              {loading ? <span className="spinner" /> : '🔍'} Check Duplicates
            </button>
            <button
              className="btn btn-primary"
              onClick={handleExport}
              disabled={loading}
              style={{ marginLeft: 'auto' }}
            >
              {loading ? <span className="spinner" /> : '📦'} Export for PR
            </button>
          </div>
        </div>

        {/* Right panel - Preview */}
        <div>
          <div className="card" style={{ marginBottom: '1rem' }}>
            <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>Live Preview — b.txt</h3>
          </div>
          <div className="preview-panel">
            {preview}
          </div>
        </div>
      </div>
    </div>
  );
}

export default SkillAdditionPage;
