import React from 'react';

export default function GateHomepageSkeleton() {
  return (
    <div className="community-page-content" aria-hidden="true">
      <div className="drive-files-header community-page-header">
        <div className="edura-skeleton edura-skeleton-text mb-2" style={{ width: '120px' }} />
        <div className="edura-skeleton edura-skeleton-text mb-3" style={{ width: '230px', height: '34px' }} />
        <div className="edura-skeleton edura-skeleton-text mb-4" style={{ width: 'min(100%, 420px)' }} />
        <div className="edura-skeleton rounded" style={{ height: '42px', width: 'min(100%, 540px)' }} />
      </div>
      <div className="community-contributors-section">
        <div className="edura-skeleton edura-skeleton-text mb-3" style={{ width: '190px' }} />
        <div className="community-contributors-strip">
          {[1, 2, 3].map((item) => <div key={item} className="edura-skeleton rounded" style={{ height: '58px', width: '220px' }} />)}
        </div>
      </div>
      <div className="drive-file-table-wrap community-table-wrap">
        <table className="drive-file-table community-table community-space-table">
          <thead><tr><th>Space</th><th>Category</th><th>Members</th><th>Notes</th><th>Membership</th></tr></thead>
          <tbody>
            {[1, 2, 3, 4, 5].map((item) => (
              <tr key={item}>
                <td><div className="edura-skeleton edura-skeleton-text" style={{ width: '75%' }} /></td>
                <td><div className="edura-skeleton rounded" style={{ width: '70px', height: '20px' }} /></td>
                <td><div className="edura-skeleton rounded" style={{ width: '40px', height: '18px' }} /></td>
                <td><div className="edura-skeleton rounded" style={{ width: '40px', height: '18px' }} /></td>
                <td><div className="edura-skeleton rounded" style={{ width: '72px', height: '30px' }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="visually-hidden" role="status">Loading Community spaces…</span>
    </div>
  );
}
