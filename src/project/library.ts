// All the books of a browser in one file: every project with its pictures, its saved versions and the app's
// settings. Unlike the one-book zip (Markdown notes), nothing is rewritten, so what comes back is what was saved.
// It is also how books travel to a new web address (the browser keeps them per address).

import JSZip from "jszip";
import type { Project, ProjectAsset } from "./model";
import type { Snapshot } from "./snapshots";

export const LIBRARY_FILE = "book-studio-library.json";

export interface Library {
  projects: Project[];
  snapshots: Snapshot[];
  /** The app's settings (language, per-book preview choices, dates of the last copies). */
  prefs: Record<string, unknown>;
}

/** Settings that belong to this browser and never travel in a copy: the Pro key, and the id the shop counts as one device. */
const OF_THIS_BROWSER = ["license", "installId", "proSeen", "proEnded", "proRelease", "proTried"];
const shareable = (prefs: Record<string, unknown>) => Object.fromEntries(Object.entries(prefs).filter(([k]) => !OF_THIS_BROWSER.includes(k)));

type StoredAsset = Omit<ProjectAsset, "data"> & { file: string };
type StoredProject = Omit<Project, "assets"> & { assets: StoredAsset[] };

export async function exportLibrary(lib: Library): Promise<Uint8Array> {
  const zip = new JSZip();
  const projects: StoredProject[] = lib.projects.map((p, i) => ({
    ...p,
    assets: p.assets.map(({ data, ...a }, j) => {
      const file = `assets/${i}/${j}`;
      zip.file(file, data);
      return { ...a, file };
    }),
  }));
  zip.file(LIBRARY_FILE, JSON.stringify({ format: 1, projects, snapshots: lib.snapshots, prefs: shareable(lib.prefs) }));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

/** The books in a file made by `exportLibrary`, or null when the zip is something else. */
export async function readLibrary(data: Uint8Array | ArrayBuffer | Blob): Promise<Library | null> {
  const zip = await JSZip.loadAsync(data);
  const manifest = zip.file(LIBRARY_FILE);
  if (!manifest) return null;
  const raw = JSON.parse(await manifest.async("string")) as { format?: number; projects?: StoredProject[]; snapshots?: Snapshot[]; prefs?: Record<string, unknown> };
  if (raw.format !== 1 || !Array.isArray(raw.projects)) throw new Error("lib.newer");
  const projects: Project[] = [];
  for (const p of raw.projects) {
    // Everything is checked before anything is saved: a half-made record could break the list of books.
    const object = (v: unknown) => typeof v === "object" && v !== null;
    if (typeof p.id !== "string" || typeof p.name !== "string" || typeof p.updatedAt !== "number" || !object(p.meta) || !object(p.settings) || !Array.isArray(p.chapters) || !Array.isArray(p.sections) || !Array.isArray(p.assets)) throw new Error("lib.damaged");
    const assets: ProjectAsset[] = [];
    for (const { file, ...a } of p.assets) {
      const entry = zip.file(file);
      if (!entry) throw new Error("lib.damaged");
      assets.push({ ...a, data: await entry.async("uint8array") });
    }
    projects.push({ ...p, assets });
  }
  return { projects, snapshots: raw.snapshots ?? [], prefs: shareable(raw.prefs ?? {}) };
}

/** A project as text, to tell whether two copies of a book are the same (the time of the last change aside). */
function fingerprint(p: Project): string {
  const { updatedAt: _at, assets, id: _id, onboarding: _step, ...rest } = p;
  return JSON.stringify([rest, assets.map((a) => [a.name, a.data.length])]);
}

/**
 * What to save so that nothing already here is lost: a book that is new is added as it is, one that is already
 * here unchanged is skipped, and one that differs from the book here is added next to it under a new name.
 */
export function planRestore(existing: Project[], lib: Library, newId: () => string, copyName: (name: string) => string): Library {
  const have = new Map(existing.map((p) => [p.id, p]));
  const projects: Project[] = [];
  const snapshots: Snapshot[] = [];
  for (const p of lib.projects) {
    const here = have.get(p.id);
    const versions = lib.snapshots.filter((s) => s.projectId === p.id);
    if (!here) {
      projects.push(p);
      snapshots.push(...versions);
      continue;
    }
    // Restoring the same file twice must not pile up copies.
    if (fingerprint(here) === fingerprint(p)) {
      // Same book: its saved versions may still be missing here (saving one that exists changes nothing).
      snapshots.push(...versions);
      continue;
    }
    if (existing.some((q) => fingerprint(q) === fingerprint({ ...p, name: copyName(p.name) }) || fingerprint(q) === fingerprint(p))) continue;
    const id = newId();
    projects.push({ ...p, id, name: copyName(p.name) });
    snapshots.push(...versions.map((s) => ({ ...s, id: newId(), projectId: id })));
  }
  return { projects, snapshots, prefs: lib.prefs };
}
