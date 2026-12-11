import type { ReviewCheckpoint } from "./reviewWorkflow";

export function remainingReviewCalls(recheck: boolean, checkpoint?: ReviewCheckpoint): number {
  if (checkpoint?.finalReport?.trim() || checkpoint?.codeInputReport?.trim()) return 0;
  if (checkpoint?.initialReport?.trim()) return recheck ? 1 : 0;
  return recheck ? 2 : 1;
}
