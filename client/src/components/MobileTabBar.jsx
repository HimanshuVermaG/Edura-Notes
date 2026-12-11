import { Link, NavLink } from 'react-router-dom';
import { Calculator, FolderOpen, House, LogIn, Plus, Users } from 'lucide-react';
import AccountMenu from './AccountMenu';

// Bottom navigation on phones and tablets (CSS shows it below 992px, where the navbar collapses).
export default function MobileTabBar({ isAuthenticated, uploadPath, accountMenuProps }) {
  const tab = ({ isActive }) => `mobile-tab${isActive ? ' active' : ''}`;
  return (
    <nav className="mobile-tab-bar" aria-label="Main">
      {isAuthenticated ? (
        <>
          <NavLink to="/dashboard" className={tab}><FolderOpen size={22} aria-hidden="true" /><span>My Files</span></NavLink>
          <NavLink to="/community" className={tab}><Users size={22} aria-hidden="true" /><span>Community</span></NavLink>
          <Link to={uploadPath} className="mobile-tab mobile-tab-primary"><Plus size={24} aria-hidden="true" /><span>Upload</span></Link>
          <AccountMenu {...accountMenuProps} variant="sheet" />
        </>
      ) : (
        <>
          <NavLink to="/" end className={tab}><House size={22} aria-hidden="true" /><span>Home</span></NavLink>
          <NavLink to="/community" className={tab}><Users size={22} aria-hidden="true" /><span>Community</span></NavLink>
          <NavLink to="/score-calculator" className={tab}><Calculator size={22} aria-hidden="true" /><span>Score Calc</span></NavLink>
          <NavLink to="/signin" className={tab}><LogIn size={22} aria-hidden="true" /><span>Sign in</span></NavLink>
        </>
      )}
    </nav>
  );
}
