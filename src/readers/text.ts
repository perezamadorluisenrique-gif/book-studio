// The words a beta reader sees: the readers' copy and the page that opens it on a phone. A copy carries its own
// words, in the book's language when there is one of these.

import { READER_LOCALES, SENDING } from "./text-locales";

export const READER_EN = {
  // In the copy, before its program runs (an iPhone preview never runs it).
  phoneTitle: "On a phone or tablet? Three steps to read and comment:",
  phone1: "Save this file on your device (Share, then “Save to Files”).",
  phone2: "Open {page}",
  phone3: "Tap “Choose the book” and pick the file you saved.",
  // Reading.
  hint: "Tap a sentence to comment on it.",
  hintKeys: "With the keyboard: Tab into the text, the arrow keys to move by sentence, Enter to comment, Ctrl+Enter to save.",
  chapters: "Chapters",
  go: "Go to…",
  look: "Text",
  smaller: "Smaller text",
  larger: "Larger text",
  night: "Dark page",
  // Commenting.
  comment: "Your comment",
  placeholder: "What did you think here?",
  love: "Loved it",
  confusing: "Confusing",
  slow: "Slow",
  typo: "Typo",
  save: "Save",
  cancel: "Cancel",
  remove: "Delete",
  discard: "Discard what you wrote here?",
  notKept: "This browser won’t keep your comments if you close this page. Send them before you leave, or open the book at {page}",
  // The end and sending.
  end: "You’ve reached the end",
  endOf: "That’s as far as this copy goes",
  questions: "{author} would like to know",
  send: "Send comments",
  sendTitle: "Send your comments",
  sendAsk: "Your name, so {author} knows who is talking",
  sendWhat: "Your comments go in one small file that you send to {author} the way you got the book. It also says which chapters you finished. Nothing is uploaded anywhere.",
  share: "Share the file",
  download: "Save the file",
  copyText: "Copy as text",
  close: "Close",
  needName: "Write your name first.",
  empty: "You haven’t commented on anything yet. Tap a sentence to start.",
  saved: "Saved in your downloads as “{file}”. Now attach it to a message to {author}.",
  shared: "Done. If you comment on more, send it again: the new file replaces the old one.",
  copied: "Copied. Paste it into a message to {author}.",
  noCopy: "Couldn’t copy. Save the file instead.",
  file: "comments",
  heading: "Comments on “{title}” by {name}",
  keep: "Keep the lines below: Book Studio reads them",
  madeWith: "Made with Book Studio",
  // The page that opens a copy.
  openTitle: "Read and comment on a book",
  openIntro: "An author sent you a copy of their book to comment on. Choose the file you saved and start reading. The book stays on this device: it isn’t uploaded.",
  choose: "Choose the book",
  kept: "Books on this device",
  commentCount: "Comments: {n}",
  earlier: "This is a new copy of the book. Your comments on the earlier one are still here.",
  openEarlier: "Open the earlier copy",
  weekly: "Send your comments every few days: this browser may clear them if you don’t open this page for a week.",
  forget: "Remove",
  forgetAsk: "Remove “{title}” and your comments on it from this device?",
  badFile: "This isn’t a readers’ copy. Choose the .html file the author sent you.",
  back: "Other book",
} as const;

export type ReaderWords = Record<keyof typeof READER_EN, string>;

/** The words in a language ("es-MX" takes "es"), and which language they turned out to be in. */
export function readerWords(lang: string): { lang: string; words: ReaderWords } {
  const l = lang.toLowerCase();
  const id = l.startsWith("pt") ? "pt-BR" : l.split("-")[0];
  const found = READER_LOCALES[id];
  return found ? { lang: id, words: found } : { lang: "en", words: READER_EN };
}

/** The name of the copy's file and the message to send with it, in the language readerWords() found. */
export function sending(lang: string): { file: string; message: string } {
  return SENDING[lang] ?? SENDING.en;
}
