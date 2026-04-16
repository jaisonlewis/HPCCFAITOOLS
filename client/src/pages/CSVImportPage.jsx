import React, { useState, useEffect } from 'react';
import api from '../api';
import { handleError } from '../utils/logger';

const CSV_HEADERS = ['coordinate', 'name', 'skill_type', 'parent_coordinate', 'description', 'learning_objectives', 'internal_requirements', 'external_requirements', 'further_reading'];
const REQUIRED_HEADERS = ['coordinate', 'name', 'skill_type', 'parent_coordinate', 'description', 'learning_objectives'];

const CSV_TEMPLATE = CSV_HEADERS.join(',') + '\nK1.2.3,Example Skill,leaf,K1.2,Description of the skill,Define something so that you can understand it | Analyse something so that you can evaluate it,K1.1 | K1.2,Basic programming knowledge,https://example.com';

// Proper CSV parser that handles quoted fields with commas and multi-line content
function parseCsvText(text) {
  const lines = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        current += '"';
        i++; // skip escaped quote
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && nextChar === '\n') i++; // skip \r\n
        lines.push(current);
        current = '';
      } else {
        current += char;
      }
    }
  }
  if (current.trim().length > 0) {
    lines.push(current);
  }
  return lines;
}

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const nextChar = line[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
  }
  result.push(current.trim());
  return result;
}

function CSVImportPage() {
  const [csvRows, setCsvRows] = useState([]);
  const [validationResults, setValidationResults] = useState({});
  const [validating, setValidating] = useState(false);
  const [errors, setErrors] = useState([]);
  const [expandedRow, setExpandedRow] = useState(null);

  function downloadTemplate() {
    const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hpccf-skill-import-template.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  }

  function parseCsv(text) {
    const lines = parseCsvText(text).filter(l => l.trim().length > 0);
    if (lines.length < 2) {
      setErrors(['CSV must have a header row and at least one data row']);
      return [];
    }

    const headers = parseCsvLine(lines[0]);
    
    for (const rh of REQUIRED_HEADERS) {
      if (!headers.includes(rh)) {
        setErrors([`Missing required column: "${rh}". Found columns: ${headers.join(', ')}`]);
        return [];
      }
    }

    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const values = parseCsvLine(lines[i]);
      const row = {
        _rowId: `row-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 8)}`
      };
      headers.forEach((h, j) => {
        row[h] = values[j] || '';
      });
      rows.push(row);
    }

    return rows;
  }

  async function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrors([]);
    setExpandedRow(null);

    const reader = new FileReader();
    
    reader.onerror = () => {
      handleError('CSVImport', new Error('Failed to read file'), { context: 'file reading' });
      setErrors(['Failed to read the uploaded file. Please try again.']);
    };

    reader.onload = async (event) => {
      try {
        const text = event.target.result;
        const rows = parseCsv(text);
        if (rows.length > 0) {
          setCsvRows(rows);
          setValidationResults({});
          await validateAll(rows);
        }
      } catch (err) {
        handleError('CSVImport', err, { context: 'process CSV file' });
        setErrors([`Error processing file: ${err.message}`]);
      }
    };

    reader.readAsText(file);
  }

  async function validateAll(rows) {
    setValidating(true);
    const results = {};

    for (const row of rows) {
      try {
        const { data } = await api.validateCsvRow(row);
        results[row._rowId] = data;
      } catch (err) {
        results[row._rowId] = { level: 'conflict', messages: [{ type: 'error', message: err.response?.data?.error || err.message || 'Validation failed' }] };
      }
    }

    setValidationResults(results);
    setValidating(false);
  }

  function updateRow(rowId, field, value) {
    const newRows = csvRows.map(r => r._rowId === rowId ? { ...r, [field]: value } : r);
    setCsvRows(newRows);
  }

  function removeRow(rowId) {
    setCsvRows(csvRows.filter(r => r._rowId !== rowId));
    setValidationResults(prev => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    if (expandedRow === rowId) setExpandedRow(null);
  }

  function getReadyRows() {
    return csvRows.filter(row => {
      const result = validationResults[row._rowId];
      return result && result.level !== 'conflict';
    });
  }

  function getStatusIcon(level) {
    switch (level) {
      case 'ready': return '🟢';
      case 'warning': return '🟡';
      case 'conflict': return '🔴';
      default: return '⚪';
    }
  }

  async function handleExport(includeWarnings) {
    setErrors([]);
    const rowsToExport = csvRows.filter(row => {
      const result = validationResults[row._rowId];
      if (!result) return false;
      if (includeWarnings) {
        return result.level !== 'conflict';
      }
      return result.level === 'ready';
    });

    if (rowsToExport.length === 0) {
      setErrors(['No rows ready for export. Resolve all conflicts first.']);
      return;
    }

    try {
      let rawXml = '';
      try {
        const { data: xmlData } = await api.getRawXml();
        rawXml = xmlData.rawXml || '';
      } catch (xmlErr) {
        handleError('CSVImport', xmlErr, { context: 'fetch raw XML' });
      }

      if (!rawXml) {
        setErrors(['Cannot export: skill tree XML file is not accessible on the server.']);
        return;
      }

      const response = await api.exportBulk({
        skills: rowsToExport,
        mmXmlContent: rawXml
      });

      const blob = new Blob([response.data], { type: 'application/zip' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hpccf-bulk-import-${Date.now()}.zip`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      const msg = err.response?.data?.error || 'Export failed';
      handleError('CSVImport', err, { context: 'export bulk' });
      setErrors([msg]);
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h2>Bulk Import (CSV)</h2>
        <button className="btn btn-secondary" onClick={downloadTemplate}>
          📄 Download CSV Template
        </button>
      </div>

      {errors.length > 0 && (
        <div className="alert alert-error">
          {errors.map((e, i) => <div key={i}>{e}</div>)}
        </div>
      )}

      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>Upload CSV</h3>
        <input
          type="file"
          accept=".csv"
          onChange={handleFileUpload}
          style={{ marginBottom: '0.5rem' }}
        />
        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          Required columns: {REQUIRED_HEADERS.join(', ')}. 
          Optional: internal_requirements, external_requirements, further_reading (all pipe-separated).
        </div>
      </div>

      {csvRows.length > 0 && (
        <div>
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary"
              onClick={() => validateAll(csvRows)}
              disabled={validating}
            >
              {validating ? <><span className="spinner" /> Validating...</> : '🔄 Re-validate All'}
            </button>
            <button
              className="btn btn-primary"
              onClick={() => handleExport(false)}
              disabled={validating || getReadyRows().length === 0}
            >
              📦 Export Ready Skills ({getReadyRows().length})
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => handleExport(true)}
              disabled={validating}
            >
              📦 Export All with Warnings
            </button>
          </div>

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th style={{ width: '40px' }}></th>
                  <th>Coordinate</th>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Parent</th>
                  <th>Description</th>
                  <th>Objectives</th>
                  <th>Status</th>
                  <th style={{ width: '40px' }}></th>
                </tr>
              </thead>
              <tbody>
                {csvRows.map((row) => {
                  const result = validationResults[row._rowId];
                  const isExpanded = expandedRow === row._rowId;
                  return (
                    <React.Fragment key={row._rowId}>
                      <tr
                        style={{ cursor: 'pointer' }}
                        onClick={() => setExpandedRow(isExpanded ? null : row._rowId)}
                      >
                        <td>{result ? getStatusIcon(result.level) : '⚪'}</td>
                        <td><code>{row.coordinate || ''}</code></td>
                        <td>{row.name || ''}</td>
                        <td><span className={`chip ${row.skill_type === 'leaf' ? 'chip-green' : 'chip-blue'}`}>{row.skill_type || ''}</span></td>
                        <td><code>{row.parent_coordinate || ''}</code></td>
                        <td style={{ maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.description ? `${row.description.substring(0, 60)}...` : ''}
                        </td>
                        <td>{(row.learning_objectives || '').split('|').filter(Boolean).length}</td>
                        <td>
                          {result ? (
                            <span className={`chip ${
                              result.level === 'ready' ? 'chip-green' :
                              result.level === 'warning' ? 'chip-yellow' : 'chip-red'
                            }`}>
                              {result.level.toUpperCase()}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>pending</span>
                          )}
                        </td>
                        <td>
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '0.15rem 0.4rem', fontSize: '0.7rem', color: 'var(--accent-red)' }}
                            onClick={(e) => { e.stopPropagation(); removeRow(row._rowId); }}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                      {isExpanded && result && (
                        <tr>
                          <td colSpan={9} style={{ padding: '1rem', background: 'var(--bg-tertiary)' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                              <div>
                                <h4 style={{ fontSize: '0.85rem', marginBottom: '0.5rem' }}>Edit Row</h4>
                                <div className="form-group">
                                  <label>Coordinate</label>
                                  <input
                                    className="form-control"
                                    value={row.coordinate || ''}
                                    onChange={(e) => updateRow(row._rowId, 'coordinate', e.target.value)}
                                  />
                                </div>
                                <div className="form-group">
                                  <label>Name</label>
                                  <input
                                    className="form-control"
                                    value={row.name || ''}
                                    onChange={(e) => updateRow(row._rowId, 'name', e.target.value)}
                                  />
                                </div>
                                <div className="form-group">
                                  <label>Description</label>
                                  <textarea
                                    className="form-control"
                                    value={row.description || ''}
                                    onChange={(e) => updateRow(row._rowId, 'description', e.target.value)}
                                    rows={3}
                                  />
                                </div>
                                <div className="form-group">
                                  <label>Learning Objectives (pipe-separated)</label>
                                  <textarea
                                    className="form-control"
                                    value={row.learning_objectives || ''}
                                    onChange={(e) => updateRow(row._rowId, 'learning_objectives', e.target.value)}
                                    rows={3}
                                  />
                                </div>
                              </div>

                              <div>
                                <h4 style={{ fontSize: '0.85rem', marginBottom: '0.5rem' }}>Validation Issues</h4>
                                {result.messages?.length > 0 ? (
                                  result.messages.map((msg, j) => (
                                    <div key={j} className={`alert ${
                                      msg.type === 'error' ? 'alert-error' : 'alert-warning'
                                    }`} style={{ fontSize: '0.8rem', padding: '0.5rem' }}>
                                      {msg.type === 'error' ? '🔴' : '🟡'} {msg.message}
                                    </div>
                                  ))
                                ) : (
                                  <div className="alert alert-success" style={{ fontSize: '0.8rem' }}>
                                    ✅ No issues found
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default CSVImportPage;
