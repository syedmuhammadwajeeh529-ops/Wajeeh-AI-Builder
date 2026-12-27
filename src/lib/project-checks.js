const EXTERNAL_REFERENCE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function safeProjectPath(value) {
  const path = String(value || "").replace(/\\/g, "/");
  if (!path || path.startsWith("/") || path.split("/").includes("..")) return null;
  return path.split("/").filter((part) => part && part !== ".").join("/");
}

function resolveLocalReference(reference, fromPath, knownPaths) {
  const clean = String(reference || "").split("?")[0].split("#")[0].trim();
  if (!clean || clean.startsWith("#") || EXTERNAL_REFERENCE.test(clean)) return null;
  const base = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/")) : "";
  const parts = clean.startsWith("/") ? [] : base.split("/").filter(Boolean);
  for (const part of clean.replace(/^\//, "").replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  const target = parts.join("/");
  if (knownPaths.has(target)) return target;
  return [...knownPaths].find((path) => path.endsWith(`/${target}`)) ?? null;
}

function checkReferences(content, path, knownPaths, issues) {
  const references = [];
  const htmlReference = /\b(?:src|href)=["']([^"']+)["']/gi;
  const cssReference = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
  let match;
  while ((match = htmlReference.exec(content))) references.push(match[1]);
  while ((match = cssReference.exec(content))) references.push(match[1]);

  for (const reference of new Set(references)) {
    if (!resolveLocalReference(reference, path, knownPaths) &&
        !String(reference).trim().startsWith("#") &&
        !EXTERNAL_REFERENCE.test(String(reference).trim())) {
      issues.push({
        severity: "warning",
        path,
        message: `Local resource not found: ${reference}`,
      });
    }
  }
}

export function runProjectChecks(project, inputFiles) {
  const issues = [];
  const files = Array.isArray(inputFiles) ? inputFiles : [];
  const knownPaths = new Set();
  const sourceFiles = [];

  const add = (severity, message, path = "") => issues.push({ severity, message, path });

  for (const file of files) {
    if (file.kind === "folder") continue;
    const path = safeProjectPath(file.path);
    if (!path) {
      add("error", "File path must be a safe relative path.", String(file.path || ""));
      continue;
    }
    if (knownPaths.has(path)) {
      add("error", "Duplicate file path.", path);
      continue;
    }
    knownPaths.add(path);
    sourceFiles.push({ ...file, path, content: String(file.content ?? "") });
    if (!String(file.content ?? "").trim()) add("warning", "File is empty.", path);
    if (String(file.content ?? "").length > 1_000_000) add("warning", "File exceeds 1 MB; check whether it should be an asset.", path);
  }

  if (!sourceFiles.length) add("error", "This project has no source files to check.");

  const htmlEntry = sourceFiles.find((file) => file.path === "index.html") ??
    sourceFiles.find((file) => file.path.toLowerCase().endsWith("/index.html")) ??
    sourceFiles.find((file) => file.path.toLowerCase().endsWith(".html"));

  const projectType = [project?.app_type, project?.language, project?.stack_label].filter(Boolean).join(" ");
  if (/static|html|website/i.test(projectType) && !htmlEntry) {
    add("error", "No HTML entry file was found. Add an index.html file.");
  }

  if (htmlEntry) {
    checkReferences(htmlEntry.content, htmlEntry.path, knownPaths, issues);
  }
  for (const file of sourceFiles.filter((item) => item.path.toLowerCase().endsWith(".css"))) {
    checkReferences(file.content, file.path, knownPaths, issues);
  }

  const packageFile = sourceFiles.find((file) => file.path === "package.json");
  if (packageFile) {
    try {
      const manifest = JSON.parse(packageFile.content);
      if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("Expected a JSON object.");
      if (!manifest.scripts?.build) add("info", "package.json does not declare a build script.", packageFile.path);
      if (!manifest.scripts?.test) add("info", "package.json does not declare a test script.", packageFile.path);
    } catch (error) {
      add("error", `Invalid package.json: ${error.message}`, packageFile.path);
    }
  }

  const hasReadme = sourceFiles.some((file) => /(^|\/)README\.md$/i.test(file.path));
  if (!hasReadme) add("info", "No README.md was found. Add setup and run instructions.");
  if (!String(project?.run_instructions || "").trim() && !hasReadme) {
    add("warning", "No run instructions are saved with this project.");
  }

  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  const warningCount = issues.filter((issue) => issue.severity === "warning").length;
  const infoCount = issues.filter((issue) => issue.severity === "info").length;
  return {
    passed: errorCount === 0,
    checkedFiles: sourceFiles.length,
    errorCount,
    warningCount,
    infoCount,
    issues,
  };
}
