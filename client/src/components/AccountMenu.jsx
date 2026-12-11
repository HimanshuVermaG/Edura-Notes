import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, CircleHelp, Eraser, LogOut, Moon, Pencil, Sun, UserRound } from 'lucide-react';
import { clearSiteCache } from '../api/client';
import { getInitials } from '../utils/avatar';

function Avatar({ user }) {
  return user?.picture
    ? <img src={user.picture} alt="" className="nav-user-avatar rounded-circle" width={32} height={32} />
    : <span className="nav-user-initials rounded-circle" aria-hidden>{getInitials(user?.name)}</span>;
}

// Account button + panel (disclosure pattern: Tab moves through items, Escape closes).
// variant "dropdown" sits in the desktop header; "sheet" is the phone tab-bar Account tab.
export default function AccountMenu({ user, dark, onToggleDark, onEditProfile, onSignOut, variant = 'dropdown' }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!wrapRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  const run = (action) => () => {
    close();
    action?.();
  };

  const clearCache = () => {
    if (!window.confirm("Clear cached notes on this device? Notes saved for offline use will be removed. Your files online aren't affected.")) return;
    close();
    clearSiteCache();
  };

  return (
    <div ref={wrapRef} className={`account-menu account-menu-${variant}`}>
      <button
        ref={buttonRef}
        type="button"
        className={variant === 'sheet' ? 'mobile-tab' : 'nav-profile-button'}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={variant === 'sheet' ? undefined : 'Account menu'}
        onClick={() => setOpen((value) => !value)}
      >
        {variant === 'sheet' ? <><UserRound size={22} aria-hidden="true" /><span>Account</span></> : <Avatar user={user} />}
      </button>
      {open && (
        <div id={panelId} className="account-menu-panel">
          <div className="account-menu-user">
            <Avatar user={user} />
            <div className="min-w-0">
              <strong>{user?.name || 'Your account'}</strong>
              {user?.email && <small>{user.email}</small>}
            </div>
          </div>
          <ul className="account-menu-list">
            <li><button type="button" onClick={run(onEditProfile)}><Pencil size={16} aria-hidden="true" /> Edit profile</button></li>
            {user?._id && <li><Link to={`/profile/${user._id}`} onClick={close}><UserRound size={16} aria-hidden="true" /> My profile</Link></li>}
            {/* The desktop header has its own Score Calculator link; phones and tablets only have this sheet. */}
            {variant === 'sheet' && <li><Link to="/score-calculator" onClick={close}><Calculator size={16} aria-hidden="true" /> Score Calculator</Link></li>}
            <li><Link to="/help" onClick={close}><CircleHelp size={16} aria-hidden="true" /> Help</Link></li>
            <li>
              <button type="button" aria-pressed={dark} onClick={onToggleDark}>
                {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />} Dark mode
                <span className="account-menu-switch" aria-hidden="true">{dark ? 'On' : 'Off'}</span>
              </button>
            </li>
            <li><button type="button" onClick={clearCache}><Eraser size={16} aria-hidden="true" /> Clear cache</button></li>
            <li><button type="button" className="account-menu-danger" onClick={run(onSignOut)}><LogOut size={16} aria-hidden="true" /> Sign out</button></li>
          </ul>
        </div>
      )}
    </div>
  );
}
