import Folder from '../models/Folder.js';
import Note from '../models/Note.js';

const initializingByUser = new Map();

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function findOrCreateSystemFolder(userId, systemType, name) {
  let folder = await Folder.findOne({ userId, systemType });
  if (folder) return folder;

  const legacyFolder = await Folder.findOne({
    userId,
    parentId: null,
    systemType: { $exists: false },
    name: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') },
  }).sort({ createdAt: 1 });
  if (legacyFolder) {
    legacyFolder.systemType = systemType;
    legacyFolder.name = name;
    legacyFolder.parentId = null;
    try {
      await legacyFolder.save();
      return legacyFolder;
    } catch (error) {
      if (error?.code !== 11000) throw error;
      folder = await Folder.findOne({ userId, systemType });
      if (folder) return folder;
      throw error;
    }
  }

  try {
    return await Folder.create({
      userId,
      name,
      parentId: null,
      systemType,
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    folder = await Folder.findOne({ userId, systemType });
    if (folder) return folder;
    throw error;
  }
}

async function initializeUserFolderStructure(userId) {
  const rootFolder = await findOrCreateSystemFolder(userId, 'root', 'Root');
  const uncategorizedFolder = await findOrCreateSystemFolder(userId, 'uncategorized', 'Uncategorized');

  rootFolder.name = 'Root';
  rootFolder.parentId = null;
  uncategorizedFolder.name = 'Uncategorized';
  uncategorizedFolder.parentId = null;
  await Promise.all([rootFolder.save(), uncategorizedFolder.save()]);

  await Promise.all([
    Folder.updateMany(
      {
        userId,
        parentId: null,
        systemType: { $nin: ['root', 'uncategorized'] },
      },
      { $set: { parentId: rootFolder._id } },
    ),
    Folder.updateMany(
      {
        userId,
        parentId: uncategorizedFolder._id,
        systemType: { $nin: ['root', 'uncategorized'] },
      },
      { $set: { parentId: rootFolder._id } },
    ),
    // System filing, not a user edit: keep each note's "modified" date.
    Note.updateMany(
      { userId, folderId: null },
      { $set: { folderId: uncategorizedFolder._id } },
      { timestamps: false },
    ),
  ]);

  return { rootFolder, uncategorizedFolder };
}

/** Create system folders and bring legacy root content under them. */
export function ensureUserFolderStructure(userId) {
  const key = String(userId);
  if (initializingByUser.has(key)) return initializingByUser.get(key);

  const initialization = initializeUserFolderStructure(userId);
  initializingByUser.set(key, initialization);
  return initialization.finally(() => {
    if (initializingByUser.get(key) === initialization) initializingByUser.delete(key);
  });
}
