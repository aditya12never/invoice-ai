export type BatchOutcome<TItem, TResult> =
  | { item: TItem; success: true; result: TResult }
  | { item: TItem; success: false; error: string };

/** Process items in order and retain each outcome when another item fails. */
export async function processIndependently<TItem, TResult>(
  items: TItem[],
  processOne: (item: TItem) => Promise<TResult>
): Promise<BatchOutcome<TItem, TResult>[]> {
  const outcomes: BatchOutcome<TItem, TResult>[] = [];

  for (const item of items) {
    try {
      outcomes.push({ item, success: true, result: await processOne(item) });
    } catch (error) {
      outcomes.push({
        item,
        success: false,
        error: error instanceof Error ? error.message : "This file could not be processed.",
      });
    }
  }

  return outcomes;
}
