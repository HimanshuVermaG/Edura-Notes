import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { useSeo } from '../utils/seo';

export default function NotFound() {
  const { isAuthenticated } = useAuth();
  useSeo({ title: 'Page not found', noindex: true });

  return (
    <Layout>
      <section className="not-found-page">
        <p className="not-found-code" aria-hidden="true">404</p>
        <h1 className="edura-section-title">Page not found</h1>
        <p className="not-found-text">The link may be broken, or the page may have been moved or deleted.</p>
        <div className="not-found-actions">
          <Link to="/" className="btn btn-edura">Go to home</Link>
          {isAuthenticated
            ? <Link to="/dashboard" className="btn btn-outline-primary">My Files</Link>
            : <Link to="/signin" className="btn btn-outline-primary">Sign in</Link>}
          <Link to="/community" className="btn btn-outline-primary">Community</Link>
          <Link to="/help" className="btn btn-outline-primary">Help</Link>
        </div>
      </section>
    </Layout>
  );
}
