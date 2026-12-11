import { Suspense } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import AdminLayout from './admin/AdminLayout';

function Spinner() {
  return (
    <div className="d-flex align-items-center justify-content-center min-vh-100">
      <div className="spinner-border text-primary" role="status">
        <span className="visually-hidden">Loading...</span>
      </div>
    </div>
  );
}

export default function AdminRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <Spinner />;
  }
  if (!user) {
    return <Navigate to="/admin/login" state={{ from: location }} replace />;
  }
  if (user.role !== 'admin') {
    return <Navigate to="/home" replace />;
  }
  // Admin pages are lazy-loaded (see App.jsx): show the spinner while one downloads.
  const page = <Suspense fallback={<Spinner />}><Outlet /></Suspense>;
  const isNoteView = /^\/admin\/view\/note\/[^/]+$/.test(location.pathname);
  if (isNoteView) {
    return page;
  }
  return (
    <AdminLayout>
      {page}
    </AdminLayout>
  );
}
