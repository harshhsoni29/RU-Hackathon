/**
 * Default type for Full Houseflies.
 * Faces live in tokens.css.
 */

const DEFAULT_TYPE = 'default';

const FAMILIES = Object.freeze({
  display: '"Dela Gothic One", "Arial Black", sans-serif',
  accent: '"Bodoni Moda", Didot, "Bodoni 72", serif',
  text: '"Barlow", "Segoe UI", sans-serif',
  numeral: '"Barlow", "Segoe UI", sans-serif',
  serif: '"Source Serif 4", Georgia, serif',
  code: '"Code Zero", ui-monospace, Menlo, monospace',
});

async function loadFaces() {
  if (!document.fonts?.load) return;
  await Promise.all([
    document.fonts.load('400 64px "Dela Gothic One"'),
    document.fonts.load('italic 800 42px "Bodoni Moda"'),
    document.fonts.load('400 16px "Barlow"'),
    document.fonts.load('700 16px "Barlow"'),
    document.fonts.load('400 16px "Source Serif 4"'),
    document.fonts.load('italic 400 16px "Source Serif 4"'),
  ]);
}

/** Call once at boot. Applies the default faces. */
export async function mountType() {
  document.documentElement.setAttribute('data-type', DEFAULT_TYPE);
  try {
    await loadFaces();
  } catch {
    /* fallbacks in the stacks still paint */
  }
  return { name: DEFAULT_TYPE, families: FAMILIES };
}
