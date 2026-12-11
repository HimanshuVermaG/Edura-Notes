import { useEffect, useState } from 'react';

// Shared by the main site and the admin panel; main.jsx applies the saved
// theme before the first render so pages without a toggle still honor it.
export default function useDarkMode() {
  const [dark, setDark] = useState(() => localStorage.getItem('edura-theme') === 'dark');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('edura-theme', dark ? 'dark' : 'light');
  }, [dark]);
  return [dark, setDark];
}
