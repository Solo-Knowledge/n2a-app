// Writes the .mp4 + .srt pair so that a new mp4 is never left next to an old srt (spec 1b, 3.5).
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

const stem = (output: string) => join(dirname(output), basename(output, extname(output)));

/** The .srt beside the mp4: same stem, lowercase extension. */
export const srtPath = (output: string) => `${stem(output)}.srt`;
export const partMp4Path = (output: string) => `${stem(output)}.part.mp4`;
export const partSrtPath = (output: string) => `${stem(output)}.part.srt`;

const rmQuiet = (p: string) => rm(p, { force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});

/**
 * 1. write <name>.part.srt  2. `encode` writes <name>.part.mp4  3. delete the old .srt
 * 4. rename part.mp4 → .mp4  5. rename part.srt → .srt.
 * `onStep(n)` runs before step n (tests inject failures). Leftover .part files are removed.
 */
export async function publishPair(
  output: string,
  srt: string,
  encode: (partMp4: string) => Promise<void>,
  onStep?: (step: number) => void | Promise<void>,
): Promise<void> {
  const pMp4 = partMp4Path(output);
  const pSrt = partSrtPath(output);
  const final = srtPath(output);
  await mkdir(dirname(output), { recursive: true });
  await Promise.all([rmQuiet(pMp4), rmQuiet(pSrt)]);
  try {
    await onStep?.(1);
    await writeFile(pSrt, srt, "utf8");
    await onStep?.(2);
    await encode(pMp4);
    await onStep?.(3);
    await rm(final, { force: true });
    await onStep?.(4);
    await rename(pMp4, output);
    await onStep?.(5);
    await rename(pSrt, final);
  } catch (e) {
    await Promise.all([rmQuiet(pMp4), rmQuiet(pSrt)]);
    throw e;
  }
}
