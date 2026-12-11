import { lazy } from 'react';
import { Routes, Route, Navigate, useSearchParams } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import AdminRoute from './components/AdminRoute';
import { useAuth } from './context/AuthContext';
import Community from './pages/Community';
import ScoreCalculator from './pages/ScoreCalculator';
import Dashboard from './pages/Dashboard';
import AdminLogin from './pages/AdminLogin';
import EditNote from './pages/EditNote';
import FullScreenPdfView from './pages/FullScreenPdfView';
import PublicProfile from './pages/PublicProfile';
import PublicNoteView from './pages/PublicNoteView';
// Admin pages load on demand (AdminRoute shows a spinner meanwhile), keeping
// the chart library out of the script every visitor downloads.
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'));
const AdminUserDetail = lazy(() => import('./pages/admin/AdminUserDetail'));
const AdminNoteView = lazy(() => import('./pages/admin/AdminNoteView'));
import SignIn from './pages/SignIn';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import { Help, Privacy, Terms } from './pages/InfoPages';

// Manage was merged into My Files; keep old links and bookmarks working.
function ManageRedirect() {
  const [params] = useSearchParams();
  const next = new URLSearchParams();
  if (params.get('folderId')) next.set('folderId', params.get('folderId'));
  else if (params.get('view') === 'all') next.set('view', 'all');
  else next.set('upload', '1');
  return <Navigate to={`/dashboard?${next.toString()}`} replace />;
}

function DashboardRedirect() {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : <Home />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/signup" element={<Navigate to="/signin" replace state={{ mode: 'signup' }} />} />
      <Route path="/signin" element={<SignIn />} />
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/admin" element={<AdminRoute />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboard />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="users/:userId" element={<AdminUserDetail />} />
        <Route path="view/note/:noteId" element={<AdminNoteView />} />
      </Route>
      <Route path="/profile/:userId" element={<PublicProfile />} />
      <Route path="/view/note/:id" element={<PublicNoteView />} />
      <Route path="/community" element={<Community />} />
      <Route path="/score-calculator" element={<ScoreCalculator />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/help" element={<Help />} />
      <Route path="/explore" element={<Navigate to="/community" replace />} />
      <Route path="/home" element={<Navigate to="/dashboard" replace />} />
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route path="/manage" element={<ManageRedirect />} />
      <Route path="/notes/new" element={<Navigate to="/dashboard?upload=1" replace />} />
      <Route
        path="/notes/:id/view"
        element={
          <ProtectedRoute>
            <FullScreenPdfView />
          </ProtectedRoute>
        }
      />
      <Route
        path="/notes/:id/edit"
        element={
          <ProtectedRoute>
            <EditNote />
          </ProtectedRoute>
        }
      />

      <Route path="/" element={<DashboardRedirect />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
