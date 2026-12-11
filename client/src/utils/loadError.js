// Turns a failed api() call into text for a page's error state. api() sets
// err.status from the HTTP reply; a missing status means fetch itself failed.
export function loadErrorMessage(err, notFoundText = 'Not found.') {
  if (err?.status === 404) return notFoundText;
  if (!err?.status) return "Can't reach the server. Check your connection and try again.";
  return err.message || 'Something went wrong. Try again.';
}
