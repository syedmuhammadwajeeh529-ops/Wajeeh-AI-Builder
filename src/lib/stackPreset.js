export const STACK_PRESETS = [
  {
    key: "html",
    label: "HTML + CSS + JavaScript",
    language: "HTML / CSS / JavaScript",
    framework: "Vanilla",
    frontend: "HTML, CSS, JavaScript",
    backend: "None (static)",
    database: "None",
    styling: "CSS",
    appType: "Static website",
    tags: ["HTML", "CSS", "JavaScript"],
    note: "Runs in the browser preview.",
  },
  {
    key: "react-node",
    label: "React + Node.js + Express",
    language: "JavaScript",
    framework: "React, Express",
    frontend: "React",
    backend: "Node.js + Express",
    database: "SQLite",
    styling: "Tailwind CSS",
    appType: "Full-stack web app",
    tags: ["React", "Node.js", "Express"],
    note: "Frontend and REST API in one repo.",
  },
  {
    key: "flask",
    label: "Python + Flask",
    language: "Python",
    framework: "Flask",
    frontend: "Jinja templates",
    backend: "Flask",
    database: "SQLite",
    styling: "CSS",
    appType: "Web application",
    tags: ["Python", "Flask"],
    note: "Server-rendered Python web app.",
  },
  {
    key: "fastapi",
    label: "Python + FastAPI",
    language: "Python",
    framework: "FastAPI",
    frontend: "None (API)",
    backend: "FastAPI",
    database: "PostgreSQL",
    styling: "—",
    appType: "REST API",
    tags: ["Python", "FastAPI"],
    note: "Typed API with automatic docs.",
  },
  {
    key: "django",
    label: "Python + Django",
    language: "Python",
    framework: "Django",
    frontend: "Django templates",
    backend: "Django",
    database: "PostgreSQL",
    styling: "CSS",
    appType: "Web application",
    tags: ["Python", "Django"],
    note: "Batteries-included Python app.",
  },
  {
    key: "tkinter",
    label: "Python + Tkinter",
    language: "Python",
    framework: "Tkinter",
    frontend: "Tkinter desktop UI",
    backend: "Python",
    database: "SQLite",
    styling: "Tkinter widgets",
    appType: "Desktop application",
    tags: ["Python", "Tkinter"],
    note: "Desktop app — run locally.",
  },
  {
    key: "spring",
    label: "Java + Spring Boot",
    language: "Java",
    framework: "Spring Boot",
    frontend: "None (API)",
    backend: "Spring Boot",
    database: "PostgreSQL",
    styling: "—",
    appType: "REST API",
    tags: ["Java", "Spring Boot"],
    note: "Maven project with REST controllers.",
  },
  {
    key: "dotnet",
    label: "C# + .NET",
    language: "C#",
    framework: "ASP.NET Core",
    frontend: "Razor pages",
    backend: "ASP.NET Core",
    database: "SQL Server",
    styling: "CSS",
    appType: "Web application",
    tags: ["C#", ".NET"],
    note: "Runs with the .NET SDK.",
  },
  {
    key: "laravel",
    label: "PHP + Laravel",
    language: "PHP",
    framework: "Laravel",
    frontend: "Blade templates",
    backend: "Laravel",
    database: "MySQL",
    styling: "CSS",
    appType: "Web application",
    tags: ["PHP", "Laravel"],
    note: "Composer project with Blade views.",
  },
  {
    key: "flutter",
    label: "Flutter + Dart",
    language: "Dart",
    framework: "Flutter",
    frontend: "Flutter widgets",
    backend: "None",
    database: "SQLite",
    styling: "Flutter themes",
    appType: "Mobile application",
    tags: ["Flutter", "Dart"],
    note: "Mobile app — run with the Flutter SDK.",
  },
  {
    key: "react-native",
    label: "React Native + Expo",
    language: "JavaScript",
    framework: "React Native",
    frontend: "React Native",
    backend: "None",
    database: "AsyncStorage",
    styling: "StyleSheet",
    appType: "Mobile application",
    tags: ["React Native", "Expo"],
    note: "Expo mobile app — run on a device.",
  },
];

export const CUSTOM_STACK_FIELDS = [
  { key: "language", label: "Programming language", placeholder: "e.g. Go, Rust, Kotlin, TypeScript" },
  { key: "framework", label: "Framework", placeholder: "e.g. Gin, Actix, Spring Boot" },
  { key: "frontend", label: "Frontend", placeholder: "e.g. Svelte, HTML + CSS, Vue" },
  { key: "backend", label: "Backend", placeholder: "e.g. FastAPI, Express, .NET minimal API" },
  { key: "database", label: "Database", placeholder: "e.g. PostgreSQL, MongoDB, SQLite" },
  { key: "auth_system", label: "Authentication", placeholder: "e.g. JWT, sessions, OAuth 2.0, none" },
  { key: "styling", label: "Styling", placeholder: "e.g. Tailwind CSS, Bootstrap, plain CSS" },
];

export const APP_TYPES = [
  "Web application",
  "Static website",
  "REST API",
  "Full-stack web app",
  "Desktop application",
  "Mobile application",
  "CLI tool",
  "Game",
  "Other",
];

export const DEPLOYMENT_OPTIONS = [
  "No preference",
  "Docker container",
  "Vercel / Netlify",
  "VPS / Linux server",
  "Cloud (AWS / GCP / Azure)",
  "Mobile app store",
  "Local only",
];

export const PRESET_BY_KEY = Object.fromEntries(STACK_PRESETS.map((preset) => [preset.key, preset]));

export function presetToProjectFields(presetKey) {
  const preset = PRESET_BY_KEY[presetKey];
  if (!preset) return null;
  return {
    stack_mode: "preset",
    stack_label: preset.label,
    tech_tags: preset.tags,
    app_type: preset.appType,
    language: preset.language,
    framework: preset.framework,
    frontend: preset.frontend,
    backend: preset.backend,
    database: preset.database,
    styling: preset.styling,
  };
}

// A compact, explicit stack brief handed to the AI provider. Empty fields are
// omitted so the engine knows what the developer actually asked for.
export function stackBrief(project) {
  const lines = [];
  const add = (label, value) => {
    if (value && String(value).trim()) lines.push(`${label}: ${String(value).trim()}`);
  };
  add("Declared stack", project.stack_label);
  add("Application type", project.app_type);
  add("Programming language", project.language);
  add("Framework", project.framework);
  add("Frontend", project.frontend);
  add("Backend", project.backend);
  add("Database", project.database);
  add("Authentication", project.auth_system);
  add("Styling", project.styling);
  add("Deployment preference", project.deployment);
  if (project.custom_stack && project.custom_stack.trim()) {
    lines.push(`Custom architecture notes: ${project.custom_stack.trim()}`);
  }
  if (!lines.length) {
    lines.push("No stack was specified. Choose the most appropriate stack for the brief and state the choice in assumptions.");
  }
  return lines.join("\n");
}