import { spawnSync } from "node:child_process";
import * as nodeModule from "node:module";
import path from "node:path";

const MAX_FILES = 500;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const MAX_SOURCE_BYTES = 512 * 1024;
const MAX_SYNTAX_FILES = 80;
const MODULE_EXTENSIONS = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".json", ".css", ".scss", ".sass", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".vue", ".svelte", ".astro"];
const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
const IMPORT_PATTERNS = [
  /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  /@import\s+["']([^"']+)["']/g,
];

function issue(severity, code, title, message, filePath = null, line = null) {
  return { severity, code, title, message, filePath, line };
}

function resolveImport(importer, specifier, filePaths) {
  if (!specifier.startsWith(".")) return true;
  const cleanSpecifier = specifier.split(/[?#]/, 1)[0];
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(importer), cleanSpecifier));
  const candidates = [base];
  if (!path.posix.extname(base)) {
    for (const extension of MODULE_EXTENSIONS) candidates.push(`${base}${extension}`);
    for (const extension of MODULE_EXTENSIONS) candidates.push(path.posix.join(base, `index${extension}`));
  }
  return candidates.some((candidate) => filePaths.has(candidate));
}

function checkJavaScriptSyntax(source, filePath, packageType) {
  const extension = path.posix.extname(filePath).toLowerCase();
  let input = source;
  if (extension === ".ts") {
    if (typeof nodeModule.stripTypeScriptTypes !== "function") {
      return { skipped: true, reason: "The current Node.js runtime cannot strip TypeScript for syntax checking." };
    }
    input = nodeModule.stripTypeScriptTypes(source, { mode: "strip", sourceUrl: filePath });
  }
  if (extension === ".jsx" || extension === ".tsx") {
    return { skipped: true, reason: "JSX syntax parsing is not enabled in the static diagnostics runtime." };
  }
  const args = extension === ".cjs" || (extension === ".js" && packageType === "commonjs")
    ? ["--check"]
    : ["--check", "--input-type=module"];
  const result = spawnSync(process.execPath, args, {
    input,
    encoding: "utf8",
    timeout: 3000,
    maxBuffer: 1024 * 1024,
  });
  if (result.error) {
    return { error: result.error.message };
  }
  if (result.status !== 0) {
    return { error: String(result.stderr || result.stdout || "JavaScript syntax check failed").trim().slice(0, 500) };
  }
  return { ok: true };
}

export function analyzeProject(project, sourceFiles) {
  const diagnostics = [];
  const allFiles = Array.isArray(sourceFiles) ? sourceFiles.filter((file) => file?.kind !== "folder") : [];
  const candidates = allFiles.slice(0, MAX_FILES);
  const files = [];
  let totalBytes = 0;
  let sizeSkipped = 0;
  for (const file of candidates) {
    const bytes = Buffer.byteLength(String(file.content ?? ""), "utf8");
    if (totalBytes + bytes > MAX_TOTAL_BYTES) {
      sizeSkipped += 1;
      continue;
    }
    files.push(file);
    totalBytes += bytes;
  }
  const filePaths = new Set();
  const byPath = new Map();
  let checksRun = 0;
  let syntaxFilesChecked = 0;
  let jsxSkipReported = false;

  if (!files.length) {
    diagnostics.push(issue("error", "PROJECT_EMPTY", "No project files", "Generate or add at least one file before running diagnostics."));
  }
  if (allFiles.length > MAX_FILES) {
    diagnostics.push(issue("warning", "FILE_LIMIT", "Analysis file limit reached", `Only the first ${MAX_FILES} files were analyzed.`));
  }
  if (sizeSkipped > 0) {
    diagnostics.push(issue("warning", "SIZE_LIMIT", "Analysis size limit reached", `${sizeSkipped} file(s) were skipped to keep static analysis within the 8 MB limit.`));
  }

  for (const file of files) {
    const rawPath = String(file.path || "").replaceAll("\\", "/");
    if (!rawPath || rawPath.startsWith("/") || rawPath.split("/").includes("..")) {
      diagnostics.push(issue("error", "INVALID_FILE_PATH", "Unsafe file path", "The file path must be a relative project path without parent-directory segments.", rawPath || null));
      continue;
    }
    const filePath = path.posix.normalize(rawPath);
    if (filePaths.has(filePath)) {
      diagnostics.push(issue("error", "DUPLICATE_FILE_PATH", "Duplicate file path", "More than one saved file uses this path.", filePath));
      continue;
    }
    filePaths.add(filePath);
    byPath.set(filePath, file);
  }

  const packageFile = byPath.get("package.json");
  let packageManifest = null;
  if (packageFile) {
    checksRun += 1;
    try {
      packageManifest = JSON.parse(String(packageFile.content ?? ""));
      if (!packageManifest || typeof packageManifest !== "object" || Array.isArray(packageManifest)) {
        throw new Error("package.json must contain a JSON object.");
      }
      const scripts = packageManifest.scripts && typeof packageManifest.scripts === "object" ? packageManifest.scripts : {};
      if (!scripts.start && !scripts.dev) {
        diagnostics.push(issue("warning", "NO_START_SCRIPT", "No start or dev script", "package.json does not define scripts.start or scripts.dev.", "package.json"));
      }
      if (!scripts.test) {
        diagnostics.push(issue("info", "NO_TEST_SCRIPT", "No automated test script", "package.json does not define scripts.test. Add automated tests when the project is ready."));
      }
      if (!scripts.build && packageManifest.type !== "commonjs") {
        diagnostics.push(issue("info", "NO_BUILD_SCRIPT", "No build script", "package.json does not define scripts.build. This may be expected for a simple or backend-only project."));
      }
      if (packageManifest.main && typeof packageManifest.main === "string" && !filePaths.has(packageManifest.main)) {
        diagnostics.push(issue("warning", "MISSING_MAIN_FILE", "Package entry file is missing", `package.json points to ${packageManifest.main}, but that file was not found.`, "package.json"));
      }
    } catch (error) {
      diagnostics.push(issue("error", "INVALID_PACKAGE_JSON", "Invalid package.json", error.message, "package.json"));
    }
  }

  for (const [filePath, file] of byPath) {
    const content = String(file.content ?? "");
    const extension = path.posix.extname(filePath).toLowerCase();
    const bytes = Buffer.byteLength(content, "utf8");

    if (bytes === 0) {
      diagnostics.push(issue("warning", "EMPTY_FILE", "Empty file", "This file has no content.", filePath));
      continue;
    }
    if (bytes > MAX_SOURCE_BYTES) {
      diagnostics.push(issue("warning", "LARGE_FILE_SKIPPED", "Large file skipped", "This file exceeds the 512 KB per-file analysis limit.", filePath));
      continue;
    }
    if (filePath === ".env" || filePath.endsWith("/.env")) {
      diagnostics.push(issue("warning", "ENV_FILE_IN_PROJECT", "Environment file in project", "Check that this file contains no live credentials before sharing or exporting the project.", filePath));
    }

    if (extension === ".json") {
      checksRun += 1;
      try {
        JSON.parse(content);
      } catch (error) {
        diagnostics.push(issue("error", "INVALID_JSON", "Invalid JSON", error.message, filePath));
      }
    }

    if (SOURCE_EXTENSIONS.has(extension)) {
      if (syntaxFilesChecked >= MAX_SYNTAX_FILES) {
        if (!diagnostics.some((item) => item.code === "SYNTAX_LIMIT")) {
          diagnostics.push(issue("warning", "SYNTAX_LIMIT", "Syntax check limit reached", `Only the first ${MAX_SYNTAX_FILES} source files received a syntax check.`));
        }
      } else {
        syntaxFilesChecked += 1;
        checksRun += 1;
        try {
          const syntax = checkJavaScriptSyntax(content, filePath, packageManifest?.type);
          if (syntax.error) {
            diagnostics.push(issue("error", "SYNTAX_ERROR", "Source syntax error", syntax.error, filePath));
          } else if (syntax.skipped && !jsxSkipReported) {
            jsxSkipReported = true;
            diagnostics.push(issue("info", "SYNTAX_CHECK_SKIPPED", "JSX/TSX syntax check skipped", syntax.reason, filePath));
          }
        } catch (error) {
          diagnostics.push(issue("error", "SYNTAX_ERROR", "Source syntax error", error.message, filePath));
        }
      }
    }

    if (SOURCE_EXTENSIONS.has(extension) || extension === ".css" || extension === ".scss" || extension === ".sass") {
      for (const pattern of IMPORT_PATTERNS) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(content)) !== null) {
          const specifier = match[1];
          if (!resolveImport(filePath, specifier, filePaths)) {
            const line = content.slice(0, match.index).split("\n").length;
            diagnostics.push(issue("error", "MISSING_LOCAL_IMPORT", "Local import not found", `Cannot resolve ${specifier} from this file.`, filePath, line));
          }
        }
      }
    }
  }

  const hasReadme = [...filePaths].some((filePath) => /^readme(?:\.[^/]+)?$/i.test(path.posix.basename(filePath)));
  if (!hasReadme) diagnostics.push(issue("info", "README_MISSING", "README not found", "Add a README with setup and run instructions for the project."));
  if (project?.previewable && !filePaths.has("index.html")) {
    diagnostics.push(issue("warning", "PREVIEW_ENTRY_MISSING", "Preview entry file missing", "The project is marked previewable, but index.html was not found."));
  }
  if (!diagnostics.length) {
    diagnostics.push(issue("info", "NO_STATIC_ISSUES", "No static issues found", "The available checks did not find a problem. This is not a substitute for running the project and its tests."));
  }
  diagnostics.push(issue("info", "SAFE_STATIC_ANALYSIS", "Safe static analysis only", "Generated project code and package scripts are never executed by this diagnostics run."));

  const summary = {
    errors: diagnostics.filter((item) => item.severity === "error").length,
    warnings: diagnostics.filter((item) => item.severity === "warning").length,
    info: diagnostics.filter((item) => item.severity === "info").length,
    filesAnalyzed: files.length,
    checksRun,
  };
  return { summary, diagnostics, generatedAt: new Date().toISOString() };
}
