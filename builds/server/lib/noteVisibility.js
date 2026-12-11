/**
 * Shared MongoDB filters for note visibility.
 *
 * Owner-public and admin-listed are independent grants. Community visibility
 * requires an approved contribution, and a trashed note is never visible
 * through these normal read paths.
 */
function andNoteFilters(...filters) {
  const clauses = filters
    .filter((filter) => filter && Object.keys(filter).length > 0)
    .flatMap((filter) => Array.isArray(filter.$and) ? filter.$and : [filter]);

  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0];
  return { $and: clauses };
}

const publicGrantFilter = () => ({
  $or: [
    { isPublic: true },
    { listedOnExplore: true },
    { communitySpaceId: { $ne: null }, status: 'approved' },
  ],
});

export function activeNoteFilter(constraints = {}) {
  return andNoteFilters({ deletedAt: null }, constraints);
}

export function publicNoteFilter(constraints = {}) {
  return andNoteFilters(activeNoteFilter(), publicGrantFilter(), constraints);
}

export function approvedCommunityNoteFilter(constraints = {}) {
  return andNoteFilters(
    activeNoteFilter(),
    { communitySpaceId: { $ne: null }, status: 'approved' },
    constraints,
  );
}

export function ownerOrPublicNoteFilter(ownerId, constraints = {}) {
  return andNoteFilters(
    activeNoteFilter(),
    {
      $or: [
        { userId: ownerId },
        ...publicGrantFilter().$or,
      ],
    },
    constraints,
  );
}

// What other people may see of a note (lean doc): never where its file really lives (Drive link,
// Cloudinary URL or storage name), only whether it's a Drive note. They get the file through /file.
export function toPublicNote(note) {
  if (!note) return note;
  const { driveLink, fileUrl, fileName, ...rest } = note;
  return { ...rest, isDrive: Boolean(driveLink) };
}
