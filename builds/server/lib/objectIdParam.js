import mongoose from 'mongoose';

// Router param handler: a malformed id can match no record, so answer 404
// before Mongoose throws a CastError that routes would report as a 500.
export function rejectInvalidObjectId(req, res, next, value) {
  if (mongoose.Types.ObjectId.isValid(value)) return next();
  res.status(404).json({ message: 'Not found' });
}
