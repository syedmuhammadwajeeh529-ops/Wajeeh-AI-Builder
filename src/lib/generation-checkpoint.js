// Only complete, nonempty files in the approved plan count as saved progress.
export function checkpointFiles(planFiles, savedFiles) {
  const paths = new Set(planFiles.map((file) => file.path));
  const byPath = new Map();
  for (const file of savedFiles) {
    if (file.kind === "file" && paths.has(file.path) &&
        typeof file.content === "string" && file.content.trim()) {
      byPath.set(file.path, file);
    }
  }
  return [...byPath.values()];
}

export function pendingCheckpointFiles(planFiles, savedFiles) {
  const completed = new Set(checkpointFiles(planFiles, savedFiles).map((file) => file.path));
  return planFiles.filter((file) => !completed.has(file.path));
}


// Split a newly completed batch into updates and inserts so a retry after a
// partial database write cannot create duplicate ProjectFile records.
export function checkpointBatchOperations(batchFiles, savedFiles) {
  const byPath = new Map(savedFiles.filter((file) => file.kind === "file" && file.path).map((file) => [file.path, file]));
  const updates = [];
  const creates = [];
  for (const file of batchFiles) {
    const existing = byPath.get(file.path);
    if (existing) updates.push({ id: existing.id, file });
    else creates.push(file);
  }
  return { updates, creates };
}
