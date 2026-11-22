import { useState, useMemo, useRef, useEffect } from 'react';
import { buildFolderTree, getFolderPath, normalizeFolderId } from '../utils/folderTree';

const FolderIcon = () => (
  <span className="folder-icon" aria-hidden>
    <svg width="16" height="14" viewBox="0 0 16 14" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M1 2a1 1 0 0 1 1-1h3.586a1 1 0 0 1 .707.293L7.414 2H14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2z" />
    </svg>
  </span>
);

function FolderTreeSelect({
  folders = [],
  value = '',
  onChange,
  id,
  className = '',
  size = '',
  labelId,
  disabled = false,
  excludeFolderIds = [],
  emptyLabel = 'Uncategorized',
  emptyValue = '',
  uncategorizedFolderId = '',
  hideRootFolder = false,
  inline = false,
}) {
  const [open, setOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const containerRef = useRef(null);

  const folderTree = useMemo(() => buildFolderTree(folders), [folders]);
  const duplicateNames = useMemo(() => {
    const counts = new Map();
    folders.forEach((folder) => {
      const name = String(folder.name || '').trim().toLocaleLowerCase();
      if (name) counts.set(name, (counts.get(name) || 0) + 1);
    });
    return counts;
  }, [folders]);
  const excludedIds = useMemo(
    () => new Set([
      ...excludeFolderIds.map(normalizeFolderId),
      normalizeFolderId(uncategorizedFolderId),
    ].filter(Boolean)),
    [excludeFolderIds, uncategorizedFolderId],
  );
  const effectiveValue = normalizeFolderId(value)
    || normalizeFolderId(emptyValue)
    || normalizeFolderId(uncategorizedFolderId);
  const effectiveEmptyValue = normalizeFolderId(emptyValue)
    || normalizeFolderId(uncategorizedFolderId)
    || '';
  const displayLabel = (effectiveValue === normalizeFolderId(uncategorizedFolderId) && uncategorizedFolderId)
    || (effectiveEmptyValue && effectiveValue === effectiveEmptyValue)
    ? emptyLabel
    : effectiveValue
      ? (getFolderPath(folders, effectiveValue).map((folder) => folder.name).join(' / ') || 'Folder')
      : emptyLabel;

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const handleToggleExpand = (folderId) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleSelect = (folderId) => {
    onChange(folderId || effectiveEmptyValue);
    setOpen(false);
  };

  function renderTree(nodes, depth = 0) {
    return nodes.flatMap((node) => {
      const f = node.folder;
      const folderId = normalizeFolderId(f._id ?? f.id);
      if (excludedIds.has(folderId)) return [];
      if (hideRootFolder && f.systemType === 'root') return renderTree(node.children || [], depth);
      const folderPath = getFolderPath(folders, folderId).map((folder) => folder.name).join(' / ');
      const displayName = (duplicateNames.get(String(f.name || '').trim().toLocaleLowerCase()) || 0) > 1
        ? folderPath
        : f.name;
      const visibleChildren = (node.children || []).filter((child) => !excludedIds.has(normalizeFolderId(child.folder?._id ?? child.folder?.id)));
      const hasChildren = visibleChildren.length > 0;
      const isExpanded = expandedIds.has(f._id);
      return (
        <li
          key={f._id}
          className={`folder-tree-select-item folder-depth-nested ${effectiveValue === folderId ? 'selected' : ''}`}
        >
          <div className="folder-tree-select-row" style={{ paddingInlineStart: `${0.75 + depth * 0.75}rem` }}>
            {hasChildren ? (
              <button
                type="button"
                className={`folder-chevron ${isExpanded ? 'folder-chevron-down' : 'folder-chevron-right'}`}
                onClick={(e) => { e.stopPropagation(); handleToggleExpand(f._id); }}
                aria-label={isExpanded ? 'Collapse' : 'Expand'}
              >
                {isExpanded ? '▼' : '▶'}
              </button>
            ) : (
              <span className="folder-chevron folder-chevron-placeholder" />
            )}
            <FolderIcon />
            <button
              type="button"
              className="folder-tree-select-label"
              title={folderPath}
              aria-label={folderPath}
              onClick={() => handleSelect(f._id)}
            >
              {displayName}
            </button>
          </div>
          {hasChildren && isExpanded && (
            <ul className="folder-list folder-list-nested">
              {renderTree(visibleChildren, depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }

  return (
    <div className={`folder-tree-select ${className}`} ref={containerRef}>
      <button
        type="button"
        id={id}
        className={`form-select form-select-sm folder-tree-select-trigger ${size}`.trim()}
        onClick={() => !disabled && !inline && setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={inline || open}
        aria-labelledby={labelId}
        aria-label="Select folder"
      >
        <span className="folder-tree-select-trigger-text">{displayLabel}</span>
        <span className="folder-tree-select-chevron" aria-hidden>{open ? '▲' : '▼'}</span>
      </button>
      {(inline || open) && (
        <div className={`folder-tree-select-dropdown ${inline ? 'folder-tree-select-dropdown-inline' : ''}`} role="listbox">
          <button
            type="button"
            className={`folder-tree-select-option ${effectiveValue === effectiveEmptyValue ? 'selected' : ''}`}
            onClick={() => handleSelect('')}
          >
            <FolderIcon />
            <span>{emptyLabel}</span>
          </button>
          <ul className="folder-list folder-tree-select-list">
            {renderTree(folderTree)}
          </ul>
        </div>
      )}
    </div>
  );
}

export default FolderTreeSelect;
