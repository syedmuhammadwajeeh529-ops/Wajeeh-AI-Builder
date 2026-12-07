// Browser preview builder for static web projects. Only HTML/CSS/JS projects that
// run without a server can be previewed — everything else gets run instructions.

function normalise(path) {
  const parts = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function resolveRef(ref, fromPath, map) {
  const clean = String(ref || "").split("?")[0].split("#")[0].trim();
  if (!clean || /^(https?:)?\/\//i.test(clean) || clean.startsWith("data:") || clean.startsWith("mailto:")) {
    return null;
  }
  const base = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/")) : "";
  const target = normalise(clean.startsWith("/") ? clean.slice(1) : `${base ? `${base}/` : ""}${clean}`);
  if (map.has(target)) return target;
  const byName = [...map.keys()].find((key) => key.endsWith(`/${target}`) || key === target);
  return byName ?? null;
}

export function findEntryHtml(files) {
  const paths = files.filter((file) => file.kind !== "folder").map((file) => file.path);
  return (
    paths.find((path) => path === "index.html") ??
    paths.find((path) => path.toLowerCase().endsWith("/index.html")) ??
    paths.find((path) => path.toLowerCase().endsWith(".html")) ??
    null
  );
}

export function buildPreviewHtml(files) {
  const map = new Map(
    files.filter((file) => file.kind !== "folder").map((file) => [file.path, file.content ?? ""]),
  );
  const entry = findEntryHtml(files);
  if (!entry) return null;
  let html = map.get(entry) ?? "";

  html = html.replace(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi, (tag, href) => {
    if (!/stylesheet/i.test(tag)) return tag;
    const resolved = resolveRef(href, entry, map);
    return resolved ? `<style>\n${map.get(resolved)}\n</style>` : tag;
  });

  html = html.replace(/<script\b([^>]*)\ssrc=["']([^"']+)["']([^>]*)><\/script>/gi, (tag, before, src, after) => {
    const resolved = resolveRef(src, entry, map);
    return resolved ? `<script${before}${after}>\n${map.get(resolved)}\n</script>` : tag;
  });

  return html;
}