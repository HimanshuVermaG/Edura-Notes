// What the public viewer's Share button sends to navigator.share or copies.
export function noteShareData(note, origin) {
  return {
    title: note.title,
    text: note.title,
    url: `${origin}/view/note/${encodeURIComponent(note._id)}`,
  };
}
