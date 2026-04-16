import React, { useState, useEffect } from 'react';
import api from '../api';
import { handleError } from '../utils/logger';
import TreeBrowser from '../components/TreeBrowser';

function CourseMappingPage() {
  const [tree, setTree] = useState(null);
  const [courseContent, setCourseContent] = useState('');
  const [courseName, setCourseName] = useState('');
  const [analysing, setAnalysing] = useState(false);
  const [results, setResults] = useState(null);
  const [selectedSkill, setSelectedSkill] = useState(null);
  const [errors, setErrors] = useState([]);
  const [treeLoadError, setTreeLoadError] = useState(null);

  useEffect(() => {
    loadTree();
  }, []);

  async function loadTree() {
    try {
      setTreeLoadError(null);
      const { data } = await api.getSkillTree();
      setTree(data.tree);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to load skill tree';
      handleError('CourseMapping', err, { context: 'load tree' });
      setTreeLoadError(msg);
    }
  }

  async function analyseCourse() {
    if (!courseContent || courseContent.length < 50) {
      setErrors(['Please enter at least 50 characters of course content']);
      return;
    }

    setAnalysing(true);
    setResults(null);
    setErrors([]);

    try {
      const { data } = await api.analyseCourse({ courseContent, courseName });
      setResults(data);
    } catch (err) {
      const msg = err.response?.data?.error || 'Analysis failed';
      handleError('CourseMapping', err, { context: 'analyse course' });
      setErrors([msg]);
    } finally {
      setAnalysing(false);
    }
  }

  function getConfidenceChipClass(confidence) {
    switch ((confidence || '').toLowerCase()) {
      case 'high': return 'chip-green';
      case 'medium': return 'chip-yellow';
      case 'low': return 'chip-red';
      default: return 'chip-blue';
    }
  }

  return (
    <div>
      <h2 style={{ marginBottom: '1rem' }}>Map a Course to HPCCF Skills</h2>

      {treeLoadError && (
        <div className="alert alert-warning">
          ⚠️ Skill tree failed to load: {treeLoadError}. Course analysis may be incomplete.
        </div>
      )}

      {errors.length > 0 && (
        <div className="alert alert-error">
          {errors.map((e, i) => <div key={i}>{e}</div>)}
        </div>
      )}

      <div className="three-col">
        {/* Column 1 - Course Input */}
        <div className="card">
          <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>Course Input</h3>
          
          <div className="form-group">
            <label>Course Name (optional)</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Introduction to HPC"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label>Course Content</label>
            <textarea
              className="form-control"
              placeholder="Paste your course description, syllabus, or learning outcomes here..."
              value={courseContent}
              onChange={(e) => setCourseContent(e.target.value)}
              rows={15}
              style={{ minHeight: '300px' }}
            />
          </div>

          <button
            className="btn btn-primary"
            onClick={analyseCourse}
            disabled={analysing || courseContent.length < 50}
            style={{ width: '100%' }}
          >
            {analysing ? <><span className="spinner" /> Analysing...</> : '🔍 Analyse Course'}
          </button>
        </div>

        {/* Column 2 - Mapped Skills */}
        <div className="card">
          <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>
            Skills Found in Your Course
            {results && (
              <span className="chip chip-blue" style={{ marginLeft: '0.5rem' }}>
                {results.matchedSkills?.length || 0}
              </span>
            )}
          </h3>

          {!results && (
            <div style={{ color: 'var(--text-secondary)', padding: '2rem', textAlign: 'center' }}>
              Enter course content and click "Analyse Course" to see mapped skills.
            </div>
          )}

          {results && results.matchedSkills?.length === 0 && (
            <div className="alert alert-warning">
              No skills were matched. Your course content may cover topics outside the skill tree.
            </div>
          )}

          {results && results.matchedSkills?.length > 0 && (
            <div style={{ maxHeight: 'calc(100vh - 250px)', overflowY: 'auto' }}>
              {(results.matchedSkills || []).map((skill, i) => (
                <div
                  key={i}
                  className="card"
                  style={{
                    marginBottom: '0.5rem',
                    cursor: 'pointer',
                    border: selectedSkill?.coordinate === skill.coordinate 
                      ? '1px solid var(--accent-blue)' 
                      : undefined,
                    padding: '0.75rem'
                  }}
                  onClick={() => setSelectedSkill(skill)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span className="chip chip-blue">{skill.coordinate || 'N/A'}</span>
                    <span style={{ flex: 1, fontSize: '0.85rem' }}>{skill.name || 'Unknown'}</span>
                    <span className={`chip ${getConfidenceChipClass(skill.confidence)}`}>
                      {skill.confidence}
                    </span>
                  </div>
                  {skill.evidence && typeof skill.evidence === 'string' && skill.evidence.length > 0 && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.4rem', fontStyle: 'italic' }}>
                      Evidence: "{skill.evidence.substring(0, 100)}{skill.evidence.length > 100 ? '...' : ''}"
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Gaps section */}
          {results && results.gaps?.length > 0 && (
            <div style={{ marginTop: '1.5rem' }}>
              <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>
                Skills Missing from Skill Tree
                <span className="chip chip-yellow" style={{ marginLeft: '0.5rem' }}>
                  {results.gaps.length}
                </span>
              </h3>
              {results.gaps.map((gap, i) => (
                <div
                  key={i}
                  className="card"
                  style={{ marginBottom: '0.5rem', padding: '0.75rem' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem' }}>
                    <span className="chip chip-yellow">NEW SKILL</span>
                    <span style={{ fontWeight: 500 }}>{gap.proposed_name || 'Unnamed'}</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Suggested parent: <strong>{gap.suggested_parent_coordinate || 'N/A'}</strong>
                  </div>
                  {gap.rationale && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                      {gap.rationale}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 3 - Skill Detail */}
        <div className="card">
          <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>Skill Detail</h3>

          {!selectedSkill && (
            <div style={{ color: 'var(--text-secondary)', padding: '2rem', textAlign: 'center' }}>
              Click a skill card to see details.
            </div>
          )}

          {selectedSkill && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
                <span className="chip chip-blue" style={{ fontSize: '0.85rem' }}>{selectedSkill.coordinate}</span>
                <span style={{ fontWeight: 600, fontSize: '1.1rem' }}>{selectedSkill.name || 'Unknown'}</span>
              </div>

              {selectedSkill.evidence && typeof selectedSkill.evidence === 'string' && selectedSkill.evidence.length > 0 && (
                <div style={{ marginBottom: '1rem' }}>
                  <strong style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Match Evidence:</strong>
                  <div style={{ fontSize: '0.85rem', marginTop: '0.25rem', fontStyle: 'italic' }}>
                    "{selectedSkill.evidence}"
                  </div>
                </div>
              )}

              <div style={{ marginTop: '1rem' }}>
                <strong style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Skill Tree Location:</strong>
                <div style={{ maxHeight: '300px', overflowY: 'auto', marginTop: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
                  <TreeBrowser
                    tree={tree}
                    selectedCoord={selectedSkill.coordinate}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default CourseMappingPage;
