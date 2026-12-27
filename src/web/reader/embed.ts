// What a readers' copy runs when it is opened as a file.
import type { CopyData } from "../../readers/copy";
import { startReader } from "./reader";

const book = document.getElementById("book");
const data = document.getElementById("bs-copy")?.textContent;
if (book && data) {
  document.getElementById("nojs")?.remove();
  startReader(book, JSON.parse(data) as CopyData);
}
