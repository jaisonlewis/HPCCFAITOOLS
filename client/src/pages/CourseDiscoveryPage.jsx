import React, { useState } from 'react';
import api from '../api';
import { handleError } from '../utils/logger';

function CourseDiscoveryPage() {
  const [learningGoal, setLearningGoal] = useState('');
  const [searchType, setSearchType] = useState('text'); // 'text' or 'skill'
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [courseSkills, setCourseSkills] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [errors, setErrors] = useState([]);

  async function searchCourses() {
    if (!learningGoal || learningGoal.length < 10) {
      setErrors(['Please enter at least 10 characters describing what you want to learn']);
      return;
    }

    setSearching(true);
    setResults(null);
    setSelectedCourse(null);
    setCourseSkills(null);
    setErrors([]);

    try {
      const { data } = await api.searchCourses({ learningGoal, searchType });
      console.log('Course search response:', data);
      setResults(data);
    } catch (err) {
      console.error('Course search error:', err);
      let msg = err.response?.data?.error || err.message || 'Course search failed';
      if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
        msg = 'Search timed out. The AI is processing your request - please try again.';
      }
      handleError('CourseDiscovery', err, { context: 'search courses' });
      setErrors([msg]);
    } finally {
      setSearching(false);
    }
  }

  async function analyzeCourseSkills(course) {
    setSelectedCourse(course);
    setAnalyzing(true);
    setCourseSkills(null);
    setErrors([]);

    try {
      const { data } = await api.analyzeCourseForSkills({
        courseTitle: course.title,
        courseDescription: course.description,
        learningGoal
      });
      setCourseSkills(data);
    } catch (err) {
      const msg = err.response?.data?.error || 'Skill analysis failed';
      handleError('CourseDiscovery', err, { context: 'analyze course skills' });
      setErrors([msg]);
    } finally {
      setAnalyzing(false);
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
      <h2 style={{ marginBottom: '1rem' }}>Course Discovery & Skill Matching</h2>

      {errors.length > 0 && (
        <div className="alert alert-error" style={{ marginBottom: '1rem' }}>
          {errors.map((e, i) => <div key={i}>{e}</div>)}
        </div>
      )}

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>What do you want to learn?</h3>

        <div className="form-group" style={{ marginBottom: '1rem' }}>
          <label>Search Method</label>
          <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                type="radio"
                value="text"
                checked={searchType === 'text'}
                onChange={(e) => setSearchType(e.target.value)}
              />
              <span>Describe in plain text</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                type="radio"
                value="skill"
                checked={searchType === 'skill'}
                onChange={(e) => setSearchType(e.target.value)}
              />
              <span>By HPCCF skill</span>
            </label>
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: '1rem' }}>
          <label>
            {searchType === 'text' 
              ? 'Describe what you want to learn (e.g., "I want to learn how to optimize GPU kernels")' 
              : 'Enter HPCCF skill name (e.g., "GPU kernel optimization")'}
          </label>
          <input
            type="text"
            className="form-control"
            placeholder={searchType === 'text'
              ? "I want to learn..."
              : "HPCCF skill name..."}
            value={learningGoal}
            onChange={(e) => setLearningGoal(e.target.value)}
            onKeyPress={(e) => e.key === 'Enter' && searchCourses()}
          />
        </div>

        <button
          className="btn btn-primary"
          onClick={searchCourses}
          disabled={searching || learningGoal.length < 10}
          style={{ width: '100%' }}
        >
          {searching ? <><span className="spinner" /> Searching...</> : '🔍 Find Courses'}
        </button>
      </div>

      {/* Search Results */}
      {results && results.courses && results.courses.length > 0 && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>
            Found {results.courses.length} Courses
            {results.topics && <span className="chip chip-blue" style={{ marginLeft: '0.5rem' }}>
              {results.topics.length} Topics Identified
            </span>}
          </h3>

          <div style={{ maxHeight: '600px', overflowY: 'auto' }}>
            {results.courses.map((course, i) => (
              <div
                key={i}
                className="card"
                style={{
                  marginBottom: '1rem',
                  padding: '1rem',
                  border: selectedCourse?.id === course.id ? '2px solid var(--accent-blue)' : undefined,
                  cursor: 'pointer'
                }}
                onClick={() => analyzeCourseSkills(course)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                  <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
                    {course.title}
                  </h4>
                  <a
                    href={course.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    style={{ fontSize: '0.8rem', color: 'var(--accent-blue)' }}
                  >
                    View Details ↗
                  </a>
                </div>

                {course.description && (
                  <div
                    dangerouslySetInnerHTML={{ __html: course.description.substring(0, 250) + (course.description.length > 250 ? '...' : '') }}
                    style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}
                  />
                )}

                {/* Organizer Information */}
                {course.organizer && (
                  <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    <strong>🏛️ Organized by:</strong> {course.organizer.name}
                    {course.organizer.affiliation && course.organizer.affiliation !== 'Unknown' && (
                      <> ({course.organizer.affiliation})</>
                    )}
                  </div>
                )}

                {/* HPCCF Skills */}
                {course.skills && course.skills.length > 0 && (
                  <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                      🎯 {course.skillCount} HPCCF Skills Covered:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}>
                      {course.skills.map((skill, j) => (
                        <span key={j} className={`chip ${getConfidenceChipClass(skill.confidence)}`} style={{ fontSize: '0.75rem' }}>
                          {skill.coordinate}: {skill.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* No Skills Message */}
                {course.skills && course.skills.length === 0 && (
                  <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                    🎯 Course description doesn't directly match specific HPCCF skills
                  </div>
                )}

                {/* Course Level - estimate based on skills */}
                {course.skills && course.skills.length > 0 && (
                  <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    <strong>📊 Difficulty:</strong> {
                      course.skills.length >= 6 ? 'Advanced' :
                      course.skills.length >= 3 ? 'Intermediate' : 'Beginner'
                    }
                  </div>
                )}

                {course.matchScore && (
                  <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    Match Score: <strong>{Math.round(course.matchScore * 100)}%</strong>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {results && results.courses && results.courses.length === 0 && (
        <div className="alert alert-warning">
          No courses found matching your learning goal. Try rephrasing your request or use more general terms.
        </div>
      )}

      {/* Course Skills Analysis */}
      {selectedCourse && analyzing && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span className="spinner" />
            <h3 style={{ margin: 0, fontSize: '1rem' }}>Analyzing Skills for "{selectedCourse.title}"</h3>
          </div>
        </div>
      )}

      {courseSkills && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <h3 style={{ marginBottom: '1rem', fontSize: '1rem' }}>
            Skills Addressed in "{selectedCourse.title}"
            {courseSkills.matchedSkills && (
              <span className="chip chip-blue" style={{ marginLeft: '0.5rem' }}>
                {courseSkills.matchedSkills.length} Skills
              </span>
            )}
          </h3>

          {courseSkills.matchedSkills && courseSkills.matchedSkills.length > 0 ? (
            <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
              {courseSkills.matchedSkills.map((skill, i) => (
                <div
                  key={i}
                  className="card"
                  style={{
                    marginBottom: '0.5rem',
                    padding: '0.75rem',
                    borderLeft: '4px solid var(--accent-blue)'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                    <span className="chip chip-blue" style={{ fontSize: '0.8rem' }}>
                      {skill.coordinate || 'N/A'}
                    </span>
                    <span style={{ flex: 1, fontWeight: 500, fontSize: '0.9rem' }}>
                      {skill.name}
                    </span>
                    <span className={`chip ${getConfidenceChipClass(skill.confidence)}`}>
                      {skill.confidence}
                    </span>
                  </div>

                  {skill.evidence && (
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem', fontStyle: 'italic' }}>
                      "{skill.evidence.substring(0, 150)}{skill.evidence.length > 150 ? '...' : ''}"
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="alert alert-warning">
              No specific HPCCF skills were identified for this course, but it may still cover valuable HPC topics.
            </div>
          )}

          {courseSkills.coverageSummary && (
            <div style={{ marginTop: '1rem', padding: '1rem', backgroundColor: 'var(--accent-blue-light)', borderRadius: '6px' }}>
              <strong style={{ fontSize: '0.9rem' }}>Coverage Summary:</strong>
              <div style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>
                {courseSkills.coverageSummary}
              </div>
            </div>
          )}

          {courseSkills.recommendations && courseSkills.recommendations.length > 0 && (
            <div style={{ marginTop: '1rem' }}>
              <strong style={{ fontSize: '0.9rem' }}>Recommended Learning Path:</strong>
              <ul style={{ fontSize: '0.85rem', marginTop: '0.25rem', paddingLeft: '1.5rem' }}>
                {courseSkills.recommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Instructions */}
      {!results && (
        <div className="card" style={{ backgroundColor: 'var(--accent-blue-light)', border: 'none' }}>
          <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.9rem' }}>How it works:</h4>
          <ol style={{ fontSize: '0.85rem', margin: 0, paddingLeft: '1.5rem', lineHeight: '1.5' }}>
            <li>Describe what you want to learn or enter a specific HPCCF skill</li>
            <li>AI searches through HPC training courses to find relevant matches</li>
            <li>Click on a course to see which HPCCF skills it covers</li>
            <li>Get personalized learning path recommendations</li>
          </ol>
        </div>
      )}
    </div>
  );
}

export default CourseDiscoveryPage;