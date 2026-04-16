import React, { useState, useMemo } from 'react';

const BRANCH_COLORS = {
  K: '#58a6ff',
  USE: '#3fb950',
  SD: '#d29922',
  PE: '#f85149',
  ADM: '#bc8cff',
  BDA: '#f778ba'
};

function TreeBrowser({ tree, onSelect, selectedCoord, filter }) {
  const [expanded, setExpanded] = useState(new Set(['root']));

  const filteredTree = useMemo(() => {
    if (!tree || !filter) return tree;
    const lowerFilter = filter.toLowerCase();
    
    const filterNode = (node) => {
      if (!node) return null;
      const nameMatch = node.name?.toLowerCase().includes(lowerFilter);
      const coordMatch = node.coordinate?.toLowerCase().includes(lowerFilter);
      
      if (node.children) {
        const filteredChildren = node.children
          .map(filterNode)
          .filter(Boolean);
        
        if (nameMatch || coordMatch || filteredChildren.length > 0) {
          return { ...node, children: filteredChildren };
        }
      } else if (nameMatch || coordMatch) {
        return node;
      }
      return null;
    };
    
    return filterNode(tree);
  }, [tree, filter]);

  if (!tree) {
    return <div style={{ color: 'var(--text-secondary)', padding: '1rem' }}>Loading tree...</div>;
  }

  if (filter && !filteredTree) {
    return <div style={{ color: 'var(--text-secondary)', padding: '1rem' }}>No skills match &ldquo;{filter}&rdquo;</div>;
  }

  const toggle = (id) => {
    const next = new Set(expanded);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setExpanded(next);
  };

  const renderNode = (node, depth) => {
    if (!node) return null;
    
    const nodeId = node.id || node.coordinate || `node-${depth}-${node.name || 'unnamed'}`;
    const isExpanded = expanded.has(nodeId);
    const isSelected = selectedCoord === node.coordinate;
    const branch = node.coordinate?.match(/^([A-Z]+)/)?.[1];
    const branchColor = BRANCH_COLORS[branch] || 'var(--text-secondary)';
    const hasChildren = node.children && node.children.length > 0;

    return (
      <div key={nodeId} className="tree-node" style={{ paddingLeft: depth > 0 ? `${depth * 16}px` : 0 }}>
        <div
          className={`tree-node-header ${isSelected ? 'selected' : ''}`}
          onClick={() => {
            if (hasChildren) toggle(nodeId);
            if (onSelect && node.coordinate !== 'root') {
              onSelect(node);
            }
          }}
        >
          <span className="tree-toggle">
            {hasChildren ? (isExpanded ? '▼' : '▶') : '•'}
          </span>
          <span className={`tree-icon tree-${depth === 0 ? 'root' : hasChildren ? 'branch' : 'leaf'}`} 
                style={{ background: branchColor }} />
          <span style={{ color: branchColor, fontWeight: depth === 0 ? 600 : 400 }}>
            {node.coordinate !== 'root' ? node.coordinate : ''} {node.name || '(unnamed)'}
          </span>
          {node.isLeaf && (
            <span className="chip chip-green" style={{ marginLeft: 'auto', fontSize: '0.65rem' }}>leaf</span>
          )}
        </div>
        {isExpanded && hasChildren && (
          <div>
            {node.children.map(child => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ padding: '0.5rem' }}>
      {renderNode(filteredTree, 0)}
    </div>
  );
}

export default TreeBrowser;
