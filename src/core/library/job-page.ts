// Pure rules of the job screen: which filter a job belongs to and how to say which chapters it holds.

export type JobFilter = "active" | "done" | "failed" | "all";
export type JobItemFilter = "all" | "failed" | "open";
export const JOBS_PER_PAGE = 50;

/** The filter (besides "all") a job of this status shows under; a cancelled job only shows under "all". */
export function jobGroup(status: string): Exclude<JobFilter, "all"> | null {
  if (status === "cho" || status === "dang-chay" || status === "tam-dung") return "active";
  if (status === "xong") return "done";
  return status === "xong-co-loi" ? "failed" : null;
}

/** `count` chapters, their lowest and highest position, and how many stories they come from. */
export function jobScope(j: { kind: string; count: number; minPos: number | null; maxPos: number | null; stories: number }): string {
  if (j.kind === "video") return j.minPos !== null && j.maxPos !== null ? `Video · chương ${j.minPos}–${j.maxPos}` : "Video";
  if (j.kind === "auto") return `${j.count} chương mới · tự động`;
  if (j.stories === 1 && j.minPos !== null && j.maxPos !== null) {
    if (j.count === 1) return `ch. ${j.minPos}`;
    if (j.maxPos - j.minPos + 1 === j.count) return `ch. ${j.minPos}–${j.maxPos}`;
  }
  return `${j.count} chương đã chọn`;
}
