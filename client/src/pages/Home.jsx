import { Link } from 'react-router-dom';
import { Calculator, FolderOpen, Users } from 'lucide-react';
import Layout from '../components/Layout';
import { useSeo } from '../utils/seo';

const FEATURES = [
  {
    icon: FolderOpen,
    title: 'Your notes, in folders',
    text: 'Upload PDFs and images or link files from Google Drive. Sort them into folders, keep them private, or make a note public with one setting.',
  },
  {
    icon: Users,
    title: 'Community spaces',
    text: 'Join subject spaces like GATE CSE, browse notes by topic, bookmark the useful ones, and contribute your own for review.',
  },
  {
    icon: Calculator,
    title: 'Score Calculator',
    text: 'Upload your UGC NET response sheet and the answer key to see your score, section by section.',
  },
];

export default function Home() {
  useSeo({
    title: 'Organize, share and find study notes',
    description: 'Store your study notes in folders, share them with a link, and find notes from others in subject-based Community spaces.',
    canonicalPath: '/',
  });

  return (
    <Layout>
      <section className="home-hero">
        <h1 className="home-hero-title">Organize, share and find study notes</h1>
        <p className="home-hero-text">
          Keep your PDFs and Drive files in one place, share the ones you want, and learn from notes the Community has already collected.
        </p>
        <div className="home-hero-actions">
          <Link to="/signup" className="btn btn-edura btn-lg">Create free account</Link>
          <Link to="/community" className="btn btn-outline-primary btn-lg">Browse Community</Link>
        </div>
      </section>

      <section className="row g-3 home-features" aria-label="Features">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <div className="col-md-4" key={title}>
            <div className="edura-card home-feature h-100">
              <span className="home-feature-icon" aria-hidden="true"><Icon size={22} /></span>
              <h2 className="home-feature-title">{title}</h2>
              <p className="home-feature-text">{text}</p>
            </div>
          </div>
        ))}
      </section>
    </Layout>
  );
}
