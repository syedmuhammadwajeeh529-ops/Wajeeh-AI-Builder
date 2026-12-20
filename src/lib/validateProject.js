const normalisePath = (value) => {
  let clean = String(value || "").split(String.fromCharCode(92)).join("/").trim();
  while (clean.startsWith("./")) clean = clean.slice(2);
  while (clean.startsWith("/")) clean = clean.slice(1);
  return clean;
};

export function validateGeneratedProject({ plan, files }) {
  const checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });
  const paths = (Array.isArray(files) ? files : []).filter((file) => file?.kind !== "folder").map((file) => normalisePath(file.path));
  const pathSet = new Set(paths);
  const duplicatePaths = paths.filter((path, index) => paths.indexOf(path) !== index);
  const plannedPaths = (plan?.files ?? []).map((file) => normalisePath(file.path));
  const missingPaths = plannedPaths.filter((path) => !pathSet.has(path));

  add(
    "planned-files",
    "All planned files generated",
    missingPaths.length ? "failed" : "passed",
    missingPaths.length ? `Missing: ${missingPaths.slice(0, 8).join(", ")}` : `${plannedPaths.length} planned files are present.`,
  );
  add(
    "unique-paths",
    "Unique project file paths",
    duplicatePaths.length ? "failed" : "passed",
    duplicatePaths.length ? `Duplicate paths: ${[...new Set(duplicatePaths)].slice(0, 5).join(", ")}` : "No duplicate paths were found.",
  );

  const emptyFiles = (files ?? []).filter((file) => file?.kind !== "folder" && !String(file?.content ?? "").trim());
  add(
    "non-empty-files",
    "Generated files contain content",
    emptyFiles.length ? "warning" : "passed",
    emptyFiles.length ? `${emptyFiles.length} file(s) are empty.` : "No empty generated files were found.",
  );

  const readme = [...pathSet].some((path) => path.toLowerCase() === "readme.md" || path.toLowerCase().endsWith("/readme.md"));
  add("readme", "Project documentation", readme ? "passed" : "warning", readme ? "README.md is included." : "README.md is missing.");

  const stack = plan?.resolved_stack ?? {};
  const language = String(stack.language || "").toLowerCase();
  const framework = String(stack.framework || "").toLowerCase();
  const appType = String(stack.app_type || "").toLowerCase();
  let manifests = [];
  if (language.includes("python")) manifests = ["requirements.txt", "pyproject.toml", "pipfile"];
  else if (language.includes("java") && !language.includes("javascript")) manifests = ["pom.xml", "build.gradle", "build.gradle.kts"];
  else if (language.includes("c#") || language.includes("csharp")) manifests = [".csproj", ".sln"];
  else if (language.includes("dart")) manifests = ["pubspec.yaml"];
  else if (language.includes("go")) manifests = ["go.mod"];
  else if (language.includes("rust")) manifests = ["cargo.toml"];
  else if (language.includes("php")) manifests = ["composer.json"];
  else if (language.includes("kotlin")) manifests = ["build.gradle.kts", "build.gradle", "settings.gradle.kts", "settings.gradle"];
  else if (language.includes("swift")) manifests = ["package.swift", ".pbxproj"];
  else if (language.includes("ruby")) manifests = ["gemfile"];
  else if (language.includes("c++") || language.includes("cpp")) manifests = ["cmakelists.txt", "makefile"];
  else if (
    (language.includes("javascript") || language.includes("typescript")) &&
    !appType.includes("static website") &&
    !(appType.includes("game") && (framework.includes("canvas") || framework.includes("vanilla")))
  ) manifests = ["package.json"];

  if (manifests.length) {
    const manifestFound = [...pathSet].some((path) => manifests.some((name) => path.toLowerCase() === name || path.toLowerCase().endsWith(`/${name}`) || (name.startsWith(".") && path.toLowerCase().endsWith(name))));
    add(
      "dependency-manifest",
      "Dependency manifest",
      manifestFound ? "passed" : "failed",
      manifestFound ? "A manifest for the selected stack is present." : `Expected one of: ${manifests.join(", ")}.`,
    );
  } else {
    add("dependency-manifest", "Dependency manifest", "passed", "No package manifest is required for this selected stack.");
  }

  const runInstructions = String(plan?.run_instructions || "").trim();
  add(
    "run-instructions",
    "Run instructions",
    runInstructions ? "passed" : "warning",
    runInstructions ? "The plan includes local run/build instructions." : "Run instructions are missing.",
  );

  if (plan?.previewable) {
    const hasRootIndex = pathSet.has("index.html");
    add(
      "static-preview-entry",
      "Static preview entry point",
      hasRootIndex ? "passed" : "failed",
      hasRootIndex ? "The root index.html entry point is present." : "The plan marked this project previewable but index.html is missing.",
    );
  }

  const failed = checks.filter((check) => check.status === "failed");
  const warnings = checks.filter((check) => check.status === "warning");
  return {
    passed: failed.length === 0,
    checked_at: new Date().toISOString(),
    summary: failed.length ? `${failed.length} check(s) failed; ${warnings.length} warning(s).` : `Structural checks passed with ${warnings.length} warning(s).`,
    checks,
  };
}
