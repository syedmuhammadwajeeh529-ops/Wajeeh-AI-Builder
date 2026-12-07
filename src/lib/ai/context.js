// Picks which existing files the assistant gets to see, so it edits precisely
// instead of rewriting a file it has never read.
const MAX_FILE_CHARS = 24000;
const TOTAL_BUDGET = 120000;

export function selectFileContext({ files, request, activePath }) {
  const text = String(request ?? "").toLowerCase();
  const entries = (files ?? []).filter((file) => file.kind !== "folder" && file.path);

  const mentioned = (file) => {
    const name = file.path.split("/").pop().toLowerCase();
    return text.includes(file.path.toLowerCase()) || (name.length > 3 && text.includes(name));
  };

  // Open file first, then files the request names, then the smallest ones.
  const priority = (file) => (file.path === activePath ? 0 : mentioned(file) ? 1 : 2);
  const ordered = [...entries].sort(
    (a, b) => priority(a) - priority(b) || (a.content ?? "").length - (b.content ?? "").length,
  );

  const included = [];
  const skipped = [];
  let used = 0;

  for (const file of ordered) {
    const content = typeof file.content === "string" ? file.content : "";
    if (!content.trim()) {
      included.push({ path: file.path, language: file.language, content: "" });
      continue;
    }
    if (content.length > MAX_FILE_CHARS || used + content.length > TOTAL_BUDGET) {
      skipped.push({ path: file.path });
      continue;
    }
    used += content.length;
    included.push({ path: file.path, language: file.language, content });
  }

  return { included, skipped };
}