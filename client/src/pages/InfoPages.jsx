import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { useSeo, SITE_NAME } from '../utils/seo';

const CONTACT_EMAIL = 'noteshandling@gmail.com';
const LAST_UPDATED = 'December 11, 2026';

function Contact() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

function InfoPage({ title, description, path, children }) {
  useSeo({ title, description, canonicalPath: path });
  return (
    <Layout>
      <article className="info-page">
        <h1 className="edura-section-title">{title}</h1>
        {children}
      </article>
    </Layout>
  );
}

export function Privacy() {
  return (
    <InfoPage title="Privacy Policy" path="/privacy" description={`What ${SITE_NAME} stores about you, who can see it, and how to delete it.`}>
      <p className="info-page-updated">Last updated: {LAST_UPDATED}</p>

      <h2>What we store</h2>
      <ul>
        <li><strong>Your account:</strong> name and email. If you sign up with a password, we store only a hashed version of it. If you sign in with Google, we store your Google account ID, name, email and profile picture.</li>
        <li><strong>Your notes:</strong> files you upload (PDFs and images, kept with our file host Cloudinary), Google Drive links you add (the file itself stays in your Drive), and each note&apos;s title, description and folder.</li>
        <li><strong>Community activity:</strong> notes you contribute and spaces you join.</li>
        <li><strong>Note views:</strong> when someone opens a public or Community note, we add one to its view count (at most once a day per person), which also adds to the owner&apos;s total views shown on their profile. For visitors who aren&apos;t signed in we keep a one-way hash of their IP address and browser for 2 days, only to avoid counting the same visit twice; it can&apos;t be turned back into the IP address. We don&apos;t record who viewed a note.</li>
        <li><strong>Usage analytics:</strong> the site loads Google Tag Manager, which can load Google analytics tools. These may set cookies and record pages visited, device and browser type.</li>
      </ul>

      <h2>What stays in your browser</h2>
      <p>
        Your browser keeps your sign-in session, theme, view settings, bookmarks, joined spaces, a cache of files you have opened so they load faster, and any notes you choose to <strong>Save offline</strong>. Signing out removes the cached and offline files.
        Bookmarks are saved only in that browser. Clearing the site&apos;s data in your browser removes all of this.
      </p>

      <h2>Who can see your notes</h2>
      <ul>
        <li>New notes are <strong>private</strong>: only you can open them.</li>
        <li>A <strong>public</strong> note can be opened by anyone with its link and appears on your public profile, together with your name and picture.</li>
        <li>A note you <strong>contribute to Community</strong> is shown to everyone once a moderator approves it. Comments in Community are visible to other users.</li>
        <li>Site admins can view accounts and notes to run and moderate the site.</li>
      </ul>

      <h2>Who we share data with</h2>
      <p>
        We don&apos;t sell your personal data. We share it only with the services that run the site:
        our hosting and database providers, Cloudinary for uploaded files, and Google for sign-in, Drive files and analytics.
      </p>

      <h2>Deleting your data</h2>
      <p>
        You can delete any note at any time. Deleted notes go to Trash and are permanently removed after 30 days, or straight away if you empty Trash.
        To delete your whole account and everything in it, email us at <Contact /> from the address on your account.
      </p>

      <h2>Contact</h2>
      <p>Questions about your data: <Contact />.</p>
    </InfoPage>
  );
}

export function Terms() {
  return (
    <InfoPage title="Terms of Use" path="/terms" description={`The rules for using ${SITE_NAME}.`}>
      <p className="info-page-updated">Last updated: {LAST_UPDATED}</p>

      <h2>Using the site</h2>
      <p>{SITE_NAME} is free to use. You are responsible for what happens under your account, so keep your password safe.</p>

      <h2>Your content</h2>
      <p>
        You keep ownership of the notes you upload. By uploading, you let us store them and show them to the people you choose:
        only you, anyone with the link, or Community.
      </p>
      <p>Only upload content you own or have permission to share. Do not upload:</p>
      <ul>
        <li>copyrighted books, paid course material or other people&apos;s work without permission;</li>
        <li>anything illegal, hateful, sexual or harassing;</li>
        <li>malware, or files meant to harm other users;</li>
        <li>other people&apos;s personal information.</li>
      </ul>

      <h2>Moderation</h2>
      <p>Community contributions are reviewed before they appear. Admins may remove content or close accounts that break these terms.</p>

      <h2>Limits</h2>
      <p>
        Each account has 50 MB of storage by default, and each file can be up to 10 MB.
        Accepted files are PDF, JPEG, PNG, GIF and WebP. Google Drive links don&apos;t count toward your storage.
      </p>

      <h2>Score Calculator</h2>
      <p>Scores are estimates from the files you upload. Your official result is the one published by the exam authority.</p>

      <h2>No warranty</h2>
      <p>
        The site is provided &quot;as is&quot;. Keep your own copies of important files. As far as the law allows,
        we are not liable for lost data or for problems caused by using the site.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms. If you keep using the site after an update, the new terms apply.</p>

      <h2>Contact</h2>
      <p>Questions, or a report that content infringes your rights: <Contact />.</p>
    </InfoPage>
  );
}

const FAQ = [
  {
    q: 'How do I upload a note?',
    a: <>In <Link to="/dashboard">My Files</Link>, press <strong>Upload</strong> (or drag files onto the page), choose a file or paste a Google Drive link, add a title, pick a folder, and press Upload file. You can choose several files, or a whole folder with <strong>Upload a folder instead</strong>; a panel in the corner shows each upload's progress, and you can keep using the site meanwhile.</>,
  },
  {
    q: "Why won't my Google Drive file open?",
    a: <>In Google Drive, open the file&apos;s Share settings and set General access to <strong>Anyone with the link</strong>. Files shared only with specific people can&apos;t be shown here.</>,
  },
  {
    q: 'Can I add a whole Google Drive folder?',
    a: <>Yes. Share the folder in Drive with <strong>Anyone with the link</strong>, press <strong>Upload</strong>, choose <strong>Google Drive link</strong> and paste the folder&apos;s link. Its PDFs and images are listed, including those in sub-folders, and are added as notes in the same folder structure. Google Docs, Sheets and Slides can&apos;t be added; download them as PDF first. The files stay in your Drive and don&apos;t use your storage.</>,
  },
  {
    q: 'How much can I store?',
    a: <>50 MB per account by default, up to 10 MB per file. PDF, JPEG, PNG, GIF and WebP files are accepted. Drive links don&apos;t use your storage.</>,
  },
  {
    q: 'How do I share a note?',
    a: <>Edit the note and set <strong>Visibility</strong> to <strong>Public</strong>. Then open it from your public profile and use the Share button. Private notes can&apos;t be opened by others.</>,
  },
  {
    q: 'How do I add a note to Community?',
    a: <>Open a space in <Link to="/community">Community</Link>, and press <strong>Contribute</strong> (this also joins the space). Pick one of your notes and a topic. A moderator reviews it before it appears.</>,
  },
  {
    q: 'How do I find notes in Community?',
    a: <>Type at least two letters in the search box on the <Link to="/community">Community</Link> page to search every space by note title and description, or use the search box inside a space to search just that space.</>,
  },
  {
    q: 'What are the numbers on my profile?',
    a: <>Your profile shows how many of your notes are in Community, how many times your public and Community notes were viewed in total, and your most viewed notes. Each person counts once a day per note, and your own views don&apos;t count.</>,
  },
  {
    q: 'Can I read notes without internet?',
    a: <>Yes. Bookmark a note, open <strong>Bookmarks</strong> in My Files and press the cloud button next to it. The note is saved on this device and opens even without a connection. Signing out removes saved copies.</>,
  },
  {
    q: 'Where are my bookmarks?',
    a: <>Press the star on any note to bookmark it, then find it under <strong>Bookmarks</strong> in My Files. Bookmarks are saved in the browser you used.</>,
  },
  {
    q: 'I deleted a note by mistake.',
    a: <>Right after deleting, press <strong>Undo</strong> in the message at the bottom of the screen. Later, open <strong>Trash</strong> in My Files and restore it. Notes stay in Trash for 30 days.</>,
  },
  {
    q: 'What is the Score Calculator?',
    a: <>Upload your UGC NET response sheet (from NTA) and the answer key on the <Link to="/score-calculator">Score Calculator</Link> page to see an estimated score.</>,
  },
];

export function Help() {
  return (
    <InfoPage title="Help" path="/help" description={`Answers to common questions about ${SITE_NAME}.`}>
      {FAQ.map(({ q, a }) => (
        <section key={q}>
          <h2>{q}</h2>
          <p>{a}</p>
        </section>
      ))}
      <h2>Still stuck?</h2>
      <p>Email <Contact /> and tell us what you tried.</p>
    </InfoPage>
  );
}
