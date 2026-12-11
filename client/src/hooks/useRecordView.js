import { useEffect, useRef } from 'react';
import { api } from '../api/client';

// Records one view when a public note is opened. The server counts each viewer
// at most once a day and ignores the owner, so this can fire on every open.
export default function useRecordView(noteId, ready = true) {
  const sentFor = useRef(null);
  useEffect(() => {
    if (!noteId || !ready || sentFor.current === noteId) return;
    sentFor.current = noteId;
    api(`/public/notes/${noteId}/view`, { method: 'POST' }).catch(() => {});
  }, [noteId, ready]);
}
