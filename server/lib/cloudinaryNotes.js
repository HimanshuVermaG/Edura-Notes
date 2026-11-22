import cloudinary from './cloudinary.js';
import { getResourceType } from './cloudinaryResourceType.js';

export { getResourceType };

export function destroyCloudinaryAsset(publicId, resourceType) {
  return cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
}
