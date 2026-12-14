// Command-line parsing for `book-studio`, kept apart from the build so tests can call it.

export interface CliOptions {
  command: "build" | "help" | "version";
  dir: string;
  out: string;
  manifest?: string;
  theme?: string;
  trim?: string;
  paper?: "white" | "cream" | "color";
  formats: ("pdf" | "epub")[];
  check: boolean;
  strict: boolean;
}

export const USAGE = `book-studio: turn a folder of Markdown notes into a KDP print PDF and an EPUB 3.

Usage:
  book-studio build <folder> [options]

Options:
  --out <dir>        where to write the files (default: dist)
  --manifest <file>  the note that lists the chapters (default: the first note with "book: true")
  --format <list>    pdf, epub or pdf,epub (default: both)
  --theme <name>     override the book's style
  --trim <id>        override the trim size, for example 6x9
  --paper <kind>     white, cream or color
  --no-check         skip the KDP check of the PDF
  --strict           fail on warnings too
  -h, --help         show this help
  -v, --version      show the version

The folder uses the same format as the Book Studio web app: one note with
"book: true" in its frontmatter that links the chapters, plus the chapter notes
and images. Everything runs on your machine; nothing is uploaded.`;

export function parseArgs(argv: string[]): CliOptions | { error: string } {
  const o: CliOptions = { command: "help", dir: "", out: "dist", formats: ["pdf", "epub"], check: true, strict: false };
  const rest = [...argv];
  const value = (flag: string): string | { error: string } => {
    const v = rest.shift();
    return v === undefined || v.startsWith("--") ? { error: `${flag} needs a value.` } : v;
  };
  if (rest[0] === "build") {
    o.command = "build";
    rest.shift();
  }
  while (rest.length) {
    const a = rest.shift() as string;
    if (a === "-h" || a === "--help") return { ...o, command: "help" };
    if (a === "-v" || a === "--version") return { ...o, command: "version" };
    if (a === "--no-check") o.check = false;
    else if (a === "--strict") o.strict = true;
    else if (["--out", "--manifest", "--theme", "--trim", "--paper", "--format"].includes(a)) {
      const v = value(a);
      if (typeof v !== "string") return v;
      if (a === "--out") o.out = v;
      else if (a === "--manifest") o.manifest = v;
      else if (a === "--theme") o.theme = v;
      else if (a === "--trim") o.trim = v;
      else if (a === "--paper") {
        if (!["white", "cream", "color"].includes(v)) return { error: `--paper must be white, cream or color, not "${v}".` };
        o.paper = v as CliOptions["paper"];
      } else {
        const list = v.split(",").map((s) => s.trim());
        if (!list.length || list.some((f) => f !== "pdf" && f !== "epub")) return { error: `--format takes pdf, epub or pdf,epub, not "${v}".` };
        o.formats = [...new Set(list)] as CliOptions["formats"];
      }
    } else if (a.startsWith("-")) return { error: `Unknown option ${a}. Try --help.` };
    else if (!o.dir) o.dir = a;
    else return { error: `Unexpected argument "${a}". Give one folder.` };
  }
  if (o.command === "help" && (o.dir || argv.length)) o.command = "build";
  if (o.command === "build" && !o.dir) return { error: "Give the folder of your book: book-studio build <folder>." };
  return o;
}
