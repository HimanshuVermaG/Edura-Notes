import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import useDarkMode from '../../hooks/useDarkMode';

export default function AdminLayout({ children }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [dark, setDark] = useDarkMode();

  const handleLogout = () => {
    signOut();
    navigate('/admin/login');
  };

  return (
    <div className="admin-panel">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-brand">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>
          Admin
        </div>
        <nav className="admin-sidebar-nav">
          <NavLink to="/admin/dashboard" end className="admin-sidebar-link">Dashboard</NavLink>
          <NavLink to="/admin/users" className="admin-sidebar-link">Users</NavLink>
        </nav>
        <div className="admin-sidebar-footer">
          <button type="button" className="btn btn-sm btn-outline-light w-100" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <span className="admin-topbar-title">Admin Panel</span>
          <div className="d-flex align-items-center gap-3">
            <button
              type="button"
              className="edura-dark-toggle"
              onClick={() => setDark((d) => !d)}
              title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle dark mode"
            >
              {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            </button>
            <span className="admin-topbar-user">{user?.name || user?.email}</span>
          </div>
        </header>
        <main className="admin-content">
          {children}
        </main>
      </div>
    </div>
  );
}
