// Badge shown on the owner's own notes that were contributed to Community.
// communitySpaceId is populated ({ _id, name }) by the notes list route; other
// lists send a bare id, so the space name is optional.
const STATUS = {
  pending: { label: 'In review', tone: 'pending', hint: 'A moderator will review this note before it appears in Community.' },
  approved: { label: 'In Community', tone: 'approved', hint: 'This note is visible to everyone in Community.' },
  rejected: { label: 'Not accepted', tone: 'rejected', hint: "A moderator didn't accept this note for Community. It is still in your files." },
};

export function contributionStatus(note) {
  if (!note?.communitySpaceId) return null;
  const status = STATUS[note.status];
  if (!status) return null;
  const spaceName = typeof note.communitySpaceId === 'object' ? note.communitySpaceId.name : '';
  return {
    ...status,
    text: spaceName ? `${status.label} · ${spaceName}` : status.label,
  };
}
