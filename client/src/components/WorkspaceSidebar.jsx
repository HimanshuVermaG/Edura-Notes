// My Files and Community are in the top navbar (desktop) and the bottom tab bar (phones and tablets),
// so the sidebar holds only the current workspace's own views.
export default function WorkspaceSidebar({ children, footer, className = '', ariaLabel = 'Workspace navigation' }) {
  return (
    <aside className={`categories-sidebar workspace-sidebar ${className}`.trim()} aria-label={ariaLabel}>
      <div className="workspace-sidebar-content">{children}</div>
      {footer && <div className="workspace-sidebar-footer">{footer}</div>}
    </aside>
  );
}
