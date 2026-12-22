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
