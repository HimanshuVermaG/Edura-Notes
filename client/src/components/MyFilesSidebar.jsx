import { Link } from 'react-router-dom';
import { Clock3, HardDrive, Star, Trash2, Upload } from 'lucide-react';
import WorkspaceSidebar from './WorkspaceSidebar';
import { formatBytes, getStoragePercent } from '../utils/storage';

const links = [
  { id: 'recent', label: 'Recent', to: '/dashboard?view=recent', icon: Clock3 },
  { id: 'bookmarks', label: 'Bookmarks', to: '/dashboard?view=bookmarks', icon: Star },
  { id: 'trash', label: 'Trash', to: '/dashboard?view=trash', icon: Trash2 },
];

export default function MyFilesSidebar({
  currentView = 'files',
  currentFolderId = null,
  managePath = '/manage',
  usedBytes = null,
  limitBytes = null,
  unmeasuredCount = 0,
  storageUnavailable = false,
  onNavigateView,
}) {
  const storageReady = usedBytes != null && limitBytes != null;
  const percent = storageReady ? getStoragePercent(usedBytes, limitBytes) : 0;

  return (
    <WorkspaceSidebar className="myfiles-sidebar" ariaLabel="My Files and Community navigation" footer={(
      <>
        <section className="myfiles-storage" aria-label="Storage usage">
          <div className="myfiles-storage-heading">
            <HardDrive size={19} strokeWidth={1.9} aria-hidden="true" />
            <span>Storage</span>
          </div>
          {storageReady ? (
            <>
              <div
                className="myfiles-storage-progress"
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin="0"
                aria-valuemax="100"
                aria-label={`Storage used: ${formatBytes(usedBytes)} of ${formatBytes(limitBytes)}`}
              >
                <span style={{ width: `${percent}%` }} />
              </div>
              <p className="myfiles-storage-copy myfiles-storage-usage">
                {formatBytes(usedBytes)} of {formatBytes(limitBytes)} used
              </p>
              <p className="myfiles-storage-copy myfiles-storage-note">App storage only; Drive links are excluded.</p>
              {unmeasuredCount > 0 && (
                <p className="myfiles-storage-copy" role="status">
                  {unmeasuredCount} file size{unmeasuredCount === 1 ? '' : 's'} unavailable
                </p>
              )}
            </>
          ) : (
            <p className="myfiles-storage-copy">{storageUnavailable ? 'Storage unavailable' : 'Loading storage…'}</p>
          )}
        </section>

        <Link
          to={managePath || (currentFolderId ? `/manage?folderId=${encodeURIComponent(currentFolderId)}` : '/manage')}
          className={`myfiles-upload-link ${currentView === 'manage' ? 'selected' : ''}`}
          aria-current={currentView === 'manage' ? 'page' : undefined}
        >
          <Upload size={18} strokeWidth={2} aria-hidden="true" />
          <span>Upload</span>
        </Link>
      </>
    )}>
      <nav className="workspace-sidebar-nav workspace-sidebar-feature-nav myfiles-sidebar-nav" aria-label="My Files views">
        {links.map(({ id, label, to, icon: Icon }) => {
          const selected = currentView === id;
          return (
            <Link
              key={id}
              to={to}
              className={`workspace-sidebar-link ${selected ? 'selected' : ''}`}
              aria-current={selected ? 'page' : undefined}
              title={label}
              onClick={() => onNavigateView?.(id)}
            >
              <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </WorkspaceSidebar>
  );
}
