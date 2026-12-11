import { useEffect, useState } from 'react';
import AppModal from '../AppModal';

// Admin: pick the space and topic that the selected Community notes move to.
export default function CommunityMoveModal({ open, count, spaces = [], currentSpaceId, currentTopic, onClose, onMove }) {
  const [spaceId, setSpaceId] = useState('');
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const topicsOf = (id) => spaces.find((space) => space.id === id)?.topics || [];

  // Start in this space, on the first topic the notes aren't already in.
  useEffect(() => {
    if (!open) return;
    const topics = topicsOf(currentSpaceId);
    setSpaceId(currentSpaceId);
    setTopic(topics.find((item) => item.title !== currentTopic)?.title || topics[0]?.title || '');
  }, [open, spaces, currentSpaceId, currentTopic]);

  const changeSpace = (id) => {
    setSpaceId(id);
    setTopic(topicsOf(id)[0]?.title || '');
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy || !spaceId || !topic) return;
    setBusy(true);
    const moved = await onMove(spaceId, topic);
    setBusy(false);
    if (moved) onClose();
  };

  const unchanged = spaceId === currentSpaceId && topic === currentTopic;

  return (
    <AppModal open={open} onClose={onClose} labelledBy="community-move-title" busy={busy} onSubmit={submit}>
      <h2 id="community-move-title" className="h5">Move {count} {count === 1 ? 'note' : 'notes'}</h2>
      <p className="small text-muted">The notes stay in Community and keep their owners.</p>
      <label htmlFor="community-move-space" className="form-label small">Space</label>
      <select id="community-move-space" className="form-select mb-3" value={spaceId} onChange={(event) => changeSpace(event.target.value)}>
        {spaces.map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}
      </select>
      <label htmlFor="community-move-topic" className="form-label small">Topic</label>
      <select id="community-move-topic" className="form-select" value={topic} onChange={(event) => setTopic(event.target.value)}>
        {topicsOf(spaceId).map((item) => <option key={item.title} value={item.title}>{item.title}</option>)}
      </select>
      <div className="d-flex justify-content-end gap-2 mt-4">
        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-sm btn-edura" disabled={busy || !topic || unchanged}>{busy ? 'Moving…' : 'Move'}</button>
      </div>
    </AppModal>
  );
}
