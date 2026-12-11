import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Globe, Link as LinkIcon, NotebookPen, Upload } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useEffect, useState } from 'react';
import useDarkMode from '../hooks/useDarkMode';
import useOnlineStatus from '../hooks/useOnlineStatus';
import AccountMenu from './AccountMenu';
import MobileTabBar from './MobileTabBar';

function useScrollTop() {
  const [show, setShow] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      setShow(window.scrollY > 300);
      setScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return { show, scrolled };
}

// Sun icon
function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="5"/>
      <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
      <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
    </svg>
  );
}

// Moon icon
function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>
    </svg>
  );
}

// Arrow up icon for scroll-to-top
function ArrowUpIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="18 15 12 9 6 15"/>
    </svg>
  );
}

export default function Layout({ children }) {
  const { isAuthenticated, user, signOut } = useAuth();
  const navigate = useNavigate();
  const [dark, setDark] = useDarkMode();
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const { show: showScrollTop, scrolled } = useScrollTop();
  const location = useLocation();
  const online = useOnlineStatus();

  const handleSignOut = () => {
    signOut();
    navigate('/');
  };

  // Upload opens the dialog on My Files, in the folder already open there.
  const openFolderId = location.pathname === '/dashboard' ? new URLSearchParams(location.search).get('folderId') : null;
  const uploadPath = `/dashboard?upload=1${openFolderId ? `&folderId=${encodeURIComponent(openFolderId)}` : ''}`;
  const accountMenuProps = {
    user,
    dark,
    onToggleDark: () => setDark((value) => !value),
    onEditProfile: () => setProfileModalOpen(true),
    onSignOut: handleSignOut,
  };

  return (
    <div className="d-flex flex-column min-vh-100 has-mobile-tab-bar">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className={`edura-header${scrolled ? ' scrolled' : ''}`}>
        <nav className="navbar navbar-expand-lg navbar-light container">
          <Link className="navbar-brand d-flex align-items-center gap-2" to="/">
            <span className="navbar-brand-icon" aria-hidden>
              <NotebookPen size={28} strokeWidth={2} />
            </span>
            Notes Handling
          </Link>
          <button
            type="button"
            className="edura-dark-toggle ms-auto me-3 d-lg-none"
            onClick={() => setDark((value) => !value)}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label="Toggle dark mode"
          >
            {dark ? <SunIcon /> : <MoonIcon />}
          </button>
          <button
            className="navbar-toggler"
            type="button"
            data-bs-toggle="collapse"
            data-bs-target="#nav"
            aria-controls="nav"
            aria-expanded="false"
            aria-label="Toggle navigation"
          >
            <span className="navbar-toggler-icon" />
          </button>
          <div className="collapse navbar-collapse" id="nav">
            <ul className="navbar-nav ms-auto align-items-lg-center gap-2">
              {isAuthenticated ? (
                <>
                  {/* Below lg the bottom tab bar has My Files, Community and Upload, so the collapsed menu skips them. */}
                  <li className="nav-item d-none d-lg-block">
                    <NavLink className="nav-link" to="/dashboard">
                      My Files
                    </NavLink>
                  </li>
                  <li className="nav-item d-none d-lg-block">
                    <NavLink className="nav-link" to="/community">
                      Community
                    </NavLink>
                  </li>
                  <li className="nav-item">
                    <NavLink className="nav-link" to="/score-calculator">
                      Score Calculator
                    </NavLink>
                  </li>
                  {/* Below lg the collapsed menu lists the account items; at lg they live in AccountMenu. */}
                  {user?._id && (
                    <li className="nav-item d-lg-none">
                      <NavLink className="nav-link" to={`/profile/${user._id}`}>My profile</NavLink>
                    </li>
                  )}
                  <li className="nav-item d-lg-none">
                    <button type="button" className="btn btn-link nav-link p-0 text-start" onClick={() => setProfileModalOpen(true)}>Edit profile</button>
                  </li>
                  <li className="nav-item d-lg-none">
                    <NavLink className="nav-link" to="/help">Help</NavLink>
                  </li>
                  <li className="nav-item d-none d-lg-block">
                    <Link className="btn btn-edura btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-1" to={uploadPath}>
                      <Upload size={16} aria-hidden="true" /> Upload
                    </Link>
                  </li>
                  <li className="nav-item d-none d-lg-flex align-items-center">
                    <AccountMenu {...accountMenuProps} />
                  </li>
                  <li className="nav-item d-lg-none pb-2">
                    <button type="button" className="btn btn-outline-secondary btn-sm w-100" onClick={handleSignOut}>Sign out</button>
                  </li>
                </>
              ) : (
                <>
                  {/* Below lg the bottom tab bar has Community, Score Calc and Sign in. */}
                  <li className="nav-item d-none d-lg-block">
                    <NavLink className="nav-link" to="/community">
                      Community
                    </NavLink>
                  </li>
                  <li className="nav-item d-none d-lg-block">
                    <NavLink className="nav-link" to="/score-calculator">
                      Score Calculator
                    </NavLink>
                  </li>
                  <li className="nav-item d-none d-lg-flex align-items-center gap-1 py-2 py-lg-0 pt-lg-0 mt-lg-0">
                    <button
                      type="button"
                      className="edura-dark-toggle"
                      onClick={() => setDark((value) => !value)}
                      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                      aria-label="Toggle dark mode"
                    >
                      {dark ? <SunIcon /> : <MoonIcon />}
                    </button>
                  </li>
                  <li className="nav-item d-none d-lg-block">
                    <Link className="btn btn-edura btn-sm w-100" to="/signin">
                      Sign In
                    </Link>
                  </li>
                  <li className="nav-item py-2 py-lg-0 ms-lg-2">
                    <Link className="btn btn-edura btn-sm w-100" to="/signin" state={{ mode: 'signup' }}>
                      Sign Up
                    </Link>
                  </li>
                </>
              )}
            </ul>
          </div>
        </nav>
      </header>

      {!online && (
        <div className="offline-bar" role="status">
          You&apos;re offline.{isAuthenticated && <> <Link to="/dashboard?view=bookmarks">Notes saved on this device</Link> still open.</>}
        </div>
      )}
      <main id="main-content" tabIndex={-1} className="flex-grow-1 container py-4 edura-page-fade">{children}</main>

      <footer className="edura-footer">
        <div className="container">
          <div className="row g-4">
            <div className="col-md-4">
              <h6>Notes Handling</h6>
              <p className="small mb-0">Securely store, organize, and share your academic and professional documents with Notes Handling.</p>
            </div>
            <div className="col-6 col-md-3 ms-md-auto">
              <h6>Quick Links</h6>
              <ul className="list-unstyled small">
                <li><Link to="/community">Community</Link></li>
                <li><Link to="/score-calculator">Score Calculator</Link></li>
                {isAuthenticated ? (
                  <>
                    <li><Link to="/dashboard">My Files</Link></li>
                    {user?._id && <li><Link to={`/profile/${user._id}`}>My profile</Link></li>}
                  </>
                ) : (
                  <li><Link to="/signin">Sign In</Link></li>
                )}
              </ul>
            </div>
            <div className="col-6 col-md-3">
              <h6>Help &amp; Legal</h6>
              <ul className="list-unstyled small">
                <li><Link to="/help">Help</Link></li>
                <li><Link to="/privacy">Privacy Policy</Link></li>
                <li><Link to="/terms">Terms of Use</Link></li>
              </ul>
            </div>
          </div>
          <div className="copyright small mt-3">
            <NotebookPen size={16} aria-hidden="true" style={{ color: '#fff', opacity: 0.7 }} />
            © {new Date().getFullYear()} Notes Handling. All rights reserved.
          </div>
        </div>
      </footer>

      {/* Scroll to top button */}
      <button
        type="button"
        className={`edura-scroll-top${showScrollTop ? ' visible' : ''}`}
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        aria-label="Scroll to top"
      >
        <ArrowUpIcon />
      </button>

      <MobileTabBar isAuthenticated={isAuthenticated} uploadPath={uploadPath} accountMenuProps={accountMenuProps} />

      {/* Profile Modal */}
      <EditProfileModal isOpen={profileModalOpen} onClose={() => setProfileModalOpen(false)} user={user} />
    </div>
  );
}

function EditProfileModal({ isOpen, onClose, user }) {
  const { setToken } = useAuth();
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [socials, setSocials] = useState({ github: '', linkedin: '', twitter: '', website: '' });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen && user) {
      setName(user.name || '');
      setBio(user.bio || '');
      setSocials({
        github: user.socialLinks?.github || '',
        linkedin: user.socialLinks?.linkedin || '',
        twitter: user.socialLinks?.twitter || '',
        website: user.socialLinks?.website || ''
      });
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, bio, socialLinks: socials }),
        headers: { 'Content-Type': 'application/json' }
      });
      setToken(localStorage.getItem('notes_token') || localStorage.getItem('token'), res.user);
      onClose();
    } catch (err) {
      alert(err.message || 'Failed to update profile');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="modal fade show d-block" style={{ backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1060 }}>
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content edura-card border-0">
            <div className="modal-header border-0 pb-0">
              <h5 className="modal-title fw-bold">Edit Profile</h5>
              <button type="button" className="btn-close" onClick={onClose} aria-label="Close" />
            </div>
            <div className="modal-body">
              <form onSubmit={handleSubmit} id="profile-form">
                <div className="mb-3">
                  <label className="form-label small fw-bold">Name</label>
                  <input type="text" className="form-control" value={name} onChange={e => setName(e.target.value)} required />
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-bold">Bio</label>
                  <textarea className="form-control" rows={3} value={bio} onChange={e => setBio(e.target.value)} placeholder="Tell us about yourself..."></textarea>
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-bold">GitHub URL</label>
                  <div className="input-group">
                    <span className="input-group-text"><LinkIcon size={16} /></span>
                    <input type="url" className="form-control" value={socials.github} onChange={e => setSocials(s => ({ ...s, github: e.target.value }))} placeholder="https://github.com/..." />
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-bold">LinkedIn URL</label>
                  <div className="input-group">
                    <span className="input-group-text"><LinkIcon size={16} /></span>
                    <input type="url" className="form-control" value={socials.linkedin} onChange={e => setSocials(s => ({ ...s, linkedin: e.target.value }))} placeholder="https://linkedin.com/in/..." />
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-bold">Twitter URL</label>
                  <div className="input-group">
                    <span className="input-group-text"><LinkIcon size={16} /></span>
                    <input type="url" className="form-control" value={socials.twitter} onChange={e => setSocials(s => ({ ...s, twitter: e.target.value }))} placeholder="https://twitter.com/..." />
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-bold">Personal Website</label>
                  <div className="input-group">
                    <span className="input-group-text"><Globe size={16} /></span>
                    <input type="url" className="form-control" value={socials.website} onChange={e => setSocials(s => ({ ...s, website: e.target.value }))} placeholder="https://..." />
                  </div>
                </div>
              </form>
            </div>
            <div className="modal-footer border-0 pt-0">
              <button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
              <button type="submit" form="profile-form" className="btn btn-edura" disabled={loading}>
                {loading ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
