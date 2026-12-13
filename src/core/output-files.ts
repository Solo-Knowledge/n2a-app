// Writes the main file (.mp3) + .srt pair so that a new main file is never left next to an old srt (spec 1b, 3.5).
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

const stem = (output: string) => join(dirname(output), basename(output, extname(output)));

/** The .srt beside the main file: same stem, lowercase extension. */
export const srtPath = (output: string) => `${stem(output)}.srt`;
/** `<stem>.part<ext>`: the main file while it is written, with the extension of `output`. */
export const partMainPath = (output: string) => `${stem(output)}.part${extname(output)}`;
export const partSrtPath = (output: string) => `${stem(output)}.part.srt`;

const rmQuiet = (p: string) => rm(p, { force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});

/**
 * 1. write <name>.part.srt  2. `encode` writes <name>.part<ext> (the extension of `output`)  3. delete the old .srt
 * 4. rename .part<ext> → <ext>  5. rename part.srt → .srt.
 * `onStep(n)` runs before step n (tests inject failures). Leftover .part files are removed.
 */
export async function publishPair(
  output: string,
  srt: string,
  encode: (partMain: string) => Promise<void>,
  onStep?: (step: number) => void | Promise<void>,
): Promise<void> {
  const pMain = partMainPath(output);
  const pSrt = partSrtPath(output);
  const final = srtPath(output);
  await mkdir(dirname(output), { recursive: true });
  await Promise.all([rmQuiet(pMain), rmQuiet(pSrt)]);
  try {
    await onStep?.(1);
    await writeFile(pSrt, srt, "utf8");
    await onStep?.(2);
    await encode(pMain);
    await onStep?.(3);
    await rm(final, { force: true });
    await onStep?.(4);
    await rename(pMain, output);
    await onStep?.(5);
    await rename(pSrt, final);
  } catch (e) {
    await Promise.all([rmQuiet(pMain), rmQuiet(pSrt)]);
    throw e;
  }
}
