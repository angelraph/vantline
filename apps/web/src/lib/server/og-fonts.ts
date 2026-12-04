/**
 * The site's display font (Saira) for share images. Google Fonts serves TrueType to a client that
 * does not ask for woff2, which is what the image renderer reads. If the fetch fails the card still
 * renders, in the default font.
 */
type Font = { name: string; data: ArrayBuffer; weight: 700 | 800; style: "normal" | "italic" };
let cache: Promise<Font[]> | null = null;

async function load(weight: 700 | 800, italic: boolean): Promise<Font> {
  const css = await fetch(`https://fonts.googleapis.com/css2?family=Saira:ital,wght@${italic ? 1 : 0},${weight}&display=swap`, { signal: AbortSignal.timeout(4000) }).then((r) => r.text());
  const url = /src: url\((.+?)\) format\('(?:truetype|opentype)'\)/.exec(css)?.[1];
  if (!url) throw new Error("no TrueType font in the response");
  const data = await fetch(url, { signal: AbortSignal.timeout(4000) }).then((r) => r.arrayBuffer());
  return { name: "Saira", data, weight, style: italic ? "italic" : "normal" };
}

export function ogFonts(): Promise<Font[]> {
  cache ??= Promise.all([load(700, false), load(800, true)]).catch(() => ((cache = null), []));
  return cache;
}
