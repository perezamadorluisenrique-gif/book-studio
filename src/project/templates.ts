// Ready-to-write book templates for the web app's "New book" form. Each one is a small, honest skeleton: the
// right size and style for the kind of book, the usual front and back matter, and chapters that say what goes
// where. Only free styles and sizes are used (a test checks it). The Starter Book stays in starter.ts.

import type { ProjectDraft } from "./starter";
import { starterBook } from "./starter";

export type TemplateId = "starter" | "novel" | "memoir" | "nonfiction" | "poetry" | "workbook";

export const TEMPLATE_IDS: readonly TemplateId[] = ["starter", "novel", "memoir", "nonfiction", "poetry", "workbook"];

export const isTemplateId = (v: unknown): v is TemplateId => typeof v === "string" && (TEMPLATE_IDS as readonly string[]).includes(v);

type Pair = [en: string, es: string];

interface Spec {
  settings: Record<string, string>;
  dedication: Pair;
  epigraph?: [text: Pair, source: Pair];
  front: { title: Pair; body: Pair }[];
  body: { title: Pair; body: Pair }[];
  back: { title: Pair; body: Pair }[];
}

const AUTHOR: Pair = ["Your Name", "Tu nombre"];
const ABOUT: Pair = ["About the author", "Sobre el autor"];
const ABOUT_BODY: Pair = ["A short bio, written in the third person.", "Una biografía breve, escrita en tercera persona."];
const THANKS: Pair = ["Acknowledgments", "Agradecimientos"];
const THANKS_BODY: Pair = ["Thank the people who helped. Keep it short.", "Da las gracias a quien te ayudó. Que sea breve."];

const SPECS: Record<Exclude<TemplateId, "starter">, Spec> = {
  novel: {
    settings: { theme: "classic", trim: "6x9", "chapter-start": "recto", "running-heads": "author-title", "scene-break": "* * *" },
    dedication: ["For the one who read the first draft.", "Para quien leyó el primer borrador."],
    epigraph: [["A line that sets the mood of the book.", "Una línea que marca el tono del libro."], ["Author of the line", "Autor de la línea"]],
    front: [],
    body: [
      {
        title: ["Chapter One", "Capítulo uno"],
        body: [
          "Open with a person who wants something. Write a blank line between paragraphs.\n\n* * *\n\nThree asterisks alone on a line make a scene break.",
          "Empieza con una persona que quiere algo. Deja una línea en blanco entre párrafos.\n\n* * *\n\nTres asteriscos solos en una línea hacen un cambio de escena.",
        ],
      },
      { title: ["Chapter Two", "Capítulo dos"], body: ["Raise the stakes.", "Sube lo que está en juego."] },
      { title: ["Chapter Three", "Capítulo tres"], body: ["Turn the story.", "Da un giro a la historia."] },
    ],
    back: [
      { title: THANKS, body: THANKS_BODY },
      { title: ABOUT, body: ABOUT_BODY },
    ],
  },
  memoir: {
    settings: { theme: "memoir", trim: "5.5x8.5", "chapter-start": "recto", "running-heads": "author-title", "scene-break": "* * *" },
    dedication: ["For the people in these pages.", "Para las personas de estas páginas."],
    front: [
      {
        title: ["Author's note", "Nota de la autora o del autor"],
        body: [
          "Say what is true here: names changed, scenes rebuilt from memory, what you could not check.",
          "Di qué es verdad aquí: nombres cambiados, escenas reconstruidas de memoria, lo que no pudiste comprobar.",
        ],
      },
    ],
    body: [
      { title: ["The beginning", "El principio"], body: ["Start in a scene, not in a summary.", "Empieza en una escena, no en un resumen."] },
      { title: ["The turn", "El giro"], body: ["The moment everything changed.", "El momento en que todo cambió."] },
      { title: ["What I know now", "Lo que sé ahora"], body: ["Close with what you understand today.", "Cierra con lo que entiendes hoy."] },
    ],
    back: [
      { title: THANKS, body: THANKS_BODY },
      { title: ABOUT, body: ABOUT_BODY },
    ],
  },
  nonfiction: {
    settings: { theme: "nonfiction", trim: "6x9", "chapter-start": "recto", "running-heads": "author-title" },
    dedication: ["For my readers.", "Para mis lectores."],
    front: [
      {
        title: ["Introduction", "Introducción"],
        body: [
          "Promise the reader one clear result, say who the book is for and how to use it.",
          "Promete al lector un resultado claro, di para quién es el libro y cómo usarlo.",
        ],
      },
    ],
    body: [
      { title: ["The problem", "El problema"], body: ["## Why it matters\n\nExplain the problem.\n\n## What most people try\n\nName the common approaches.", "## Por qué importa\n\nExplica el problema.\n\n## Lo que casi todos intentan\n\nNombra los enfoques habituales."] },
      { title: ["The method", "El método"], body: ["## Step one\n\nTeach it with one example.\n\n## Step two\n\nBuild on it.", "## Paso uno\n\nEnséñalo con un ejemplo.\n\n## Paso dos\n\nConstruye sobre él."] },
      { title: ["Putting it to work", "Ponerlo en práctica"], body: ["End each chapter with something the reader can do today.", "Termina cada capítulo con algo que el lector pueda hacer hoy."] },
    ],
    back: [
      { title: ["Conclusion", "Conclusión"], body: ["Say what changed and what comes next.", "Di qué cambió y qué viene después."] },
      { title: ["Glossary", "Glosario"], body: ["**Term**: its meaning in one sentence.", "**Término**: su significado en una frase."] },
      { title: ABOUT, body: ABOUT_BODY },
    ],
  },
  poetry: {
    settings: { theme: "minimal", trim: "5x8", "chapter-start": "recto", "running-heads": "none" },
    dedication: ["For you.", "Para ti."],
    front: [],
    body: [
      {
        title: ["First poem", "Primer poema"],
        body: [
          "A line break inside a poem keeps its line.  \nEnd a line with two spaces to break it.  \nA blank line starts a new stanza.\n\nLike this one.",
          "Un salto de línea dentro de un poema conserva su línea.  \nTermina la línea con dos espacios para cortarla.  \nUna línea en blanco empieza otra estrofa.\n\nComo esta.",
        ],
      },
      { title: ["Second poem", "Segundo poema"], body: ["Write here.", "Escribe aquí."] },
      { title: ["Third poem", "Tercer poema"], body: ["Write here.", "Escribe aquí."] },
    ],
    back: [
      { title: ["Notes", "Notas"], body: ["Where a poem first appeared, or what it answers.", "Dónde apareció un poema por primera vez, o a qué responde."] },
      { title: ABOUT, body: ABOUT_BODY },
    ],
  },
  workbook: {
    settings: { theme: "textbook", trim: "8.5x11", "chapter-start": "any", "running-heads": "author-title" },
    dedication: ["For the learners.", "Para quienes aprenden."],
    front: [
      {
        title: ["How to use this book", "Cómo usar este libro"],
        body: [
          "Say what the reader needs, how long each unit takes and how to check their own answers.",
          "Di qué necesita el lector, cuánto dura cada unidad y cómo comprobar sus respuestas.",
        ],
      },
    ],
    body: [
      {
        title: ["Unit 1", "Unidad 1"],
        body: [
          "## Goals\n\n- What you will be able to do\n\n## Exercises\n\n1. First exercise\n2. Second exercise\n\n## Check yourself\n\nA short summary of the unit.",
          "## Objetivos\n\n- Lo que podrás hacer\n\n## Ejercicios\n\n1. Primer ejercicio\n2. Segundo ejercicio\n\n## Compruébalo\n\nUn breve resumen de la unidad.",
        ],
      },
      { title: ["Unit 2", "Unidad 2"], body: ["## Goals\n\n## Exercises", "## Objetivos\n\n## Ejercicios"] },
    ],
    back: [
      { title: ["Answers", "Respuestas"], body: ["Answers to the exercises, unit by unit.", "Respuestas a los ejercicios, unidad por unidad."] },
      { title: ABOUT, body: ABOUT_BODY },
    ],
  },
};

/** A template as project data, in English or Spanish (any other language gets English text). */
export function templateBook(id: TemplateId, language = "en"): ProjectDraft {
  if (id === "starter") return starterBook();
  const i = language === "es" ? 1 : 0;
  const spec = SPECS[id];
  const meta: Record<string, string> = {
    title: "",
    author: AUTHOR[i],
    language: i === 1 ? "es" : "en",
    dedication: spec.dedication[i],
  };
  if (spec.epigraph) {
    meta.epigraph = spec.epigraph[0][i];
    meta["epigraph-source"] = spec.epigraph[1][i];
  }
  const chapters: ProjectDraft["chapters"] = [];
  const sections: ProjectDraft["sections"] = [];
  const add = (kind: "front" | "body" | "back", list: Spec["front"]) => {
    if (!list.length) return;
    const ids = list.map((c, n) => {
      const cid = `${kind[0]}${n + 1}`;
      chapters.push({ id: cid, title: c.title[i], body: c.body[i] });
      return cid;
    });
    sections.push({ kind, chapterIds: ids });
  };
  add("front", spec.front);
  add("body", spec.body);
  add("back", spec.back);
  return { meta, settings: { ...spec.settings }, sections, chapters, assets: [] };
}
