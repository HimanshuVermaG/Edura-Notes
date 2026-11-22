import { NavLink } from 'react-router-dom';
import { FolderOpen, Users } from 'lucide-react';

export default function WorkspaceSidebar({ children, footer, className = '', ariaLabel = 'Workspace navigation' }) {
  return (
    <aside className={`categories-sidebar workspace-sidebar ${className}`.trim()} aria-label={ariaLabel}>
      <nav className="workspace-sidebar-nav" aria-label="Workspaces">
        <NavLink
          to="/dashboard"
          end
          className={({ isActive }) => `workspace-sidebar-link ${isActive ? 'selected' : ''}`}
          aria-label="My Files"
        >
          <FolderOpen size={19} strokeWidth={1.9} aria-hidden="true" />
          <span>My Files</span>
        </NavLink>
        <NavLink
          to="/community"
          end
          className={({ isActive }) => `workspace-sidebar-link ${isActive ? 'selected' : ''}`}
        >
          <Users size={19} strokeWidth={1.9} aria-hidden="true" />
          <span>Community</span>
        </NavLink>
      </nav>

      <div className="workspace-sidebar-divider" aria-hidden="true" />
      <div className="workspace-sidebar-content">{children}</div>
      {footer && <div className="workspace-sidebar-footer">{footer}</div>}
    </aside>
  );
}
