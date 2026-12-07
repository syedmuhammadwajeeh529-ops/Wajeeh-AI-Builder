const EXTENSIONS = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  java: "java",
  cs: "csharp",
  php: "php",
  rb: "ruby",
  go: "go",
  rs: "rust",
  dart: "dart",
  kt: "kotlin",
  swift: "swift",
  html: "html",
  htm: "html",
  xml: "xml",
  csproj: "xml",
  svg: "xml",
  css: "css",
  scss: "css",
  sass: "css",
  json: "json",
  md: "markdown",
  yml: "yaml",
  yaml: "yaml",
  sql: "sql",
  sh: "bash",
  bash: "bash",
  toml: "toml",
  ini: "plaintext",
  env: "plaintext",
  txt: "plaintext",
  lock: "plaintext",
  gradle: "groovy",
};

export const LANGUAGE_LABELS = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  python: "Python",
  java: "Java",
  csharp: "C#",
  php: "PHP",
  ruby: "Ruby",
  go: "Go",
  rust: "Rust",
  dart: "Dart",
  kotlin: "Kotlin",
  swift: "Swift",
  html: "HTML",
  xml: "XML",
  css: "CSS",
  json: "JSON",
  markdown: "Markdown",
  yaml: "YAML",
  sql: "SQL",
  bash: "Shell",
  toml: "TOML",
  groovy: "Groovy",
  plaintext: "Plain text",
};

export function detectLanguage(path = "") {
  const clean = path.split("?")[0];
  const name = clean.split("/").pop() ?? "";
  if (name.toLowerCase() === "dockerfile") return "plaintext";
  if (name.toLowerCase() === "makefile") return "bash";
  if (name.startsWith(".env")) return "plaintext";
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  return EXTENSIONS[ext] ?? "plaintext";
}

export function languageLabel(language) {
  return LANGUAGE_LABELS[language] ?? "Plain text";
}