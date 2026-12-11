// Placeholder rows shown while a file table loads, so the layout doesn't jump.
export default function TableSkeleton({ headers, rows = 5, label = 'Loading…', className = '' }) {
  return (
    <div className="drive-file-table-wrap">
      <span className="visually-hidden" role="status">{label}</span>
      <table className={`drive-file-table ${className}`} aria-hidden="true">
        <thead>
          <tr>{headers.map((header, i) => <th key={i} scope="col">{header}</th>)}</tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row}>
              {headers.map((_, col) => (
                <td key={col}>
                  <div className="edura-skeleton edura-skeleton-text mb-0" style={{ width: col === 0 ? '70%' : '55%' }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
