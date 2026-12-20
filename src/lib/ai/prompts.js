// Prompt + JSON-schema definitions for every AI operation. Kept separate from the
// provider adapters so a different engine can reuse the exact same contracts.

export const PLANNER_SYSTEM =
  "You are the architecture engine of a universal software generator. You design complete, runnable websites, applications, APIs, mobile and desktop software, and playable games. The user's requested technology stack is a hard constraint: you never substitute another language, framework or database for it, and you never default to React. Games must be real playable games, never marketing pages or static mockups.";

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    project_name: { type: "string" },
    resolved_stack: {
      type: "object",
      properties: {
        stack_label: { type: "string" }, app_type: { type: "string" }, language: { type: "string" },
        framework: { type: "string" }, frontend: { type: "string" }, backend: { type: "string" },
        database: { type: "string" }, auth_system: { type: "string" }, styling: { type: "string" }, deployment: { type: "string" },
      },
      required: ["stack_label", "app_type", "language", "framework", "frontend", "backend", "database", "auth_system", "styling", "deployment"],
    },
    architecture: { type: "string" },
    assumptions: { type: "string" },
    incompatibilities: { type: "string" },
    previewable: { type: "boolean" },
    run_instructions: { type: "string" },
    tech_tags: { type: "array", items: { type: "string" } },
    files: {
      type: "array",
      maxItems: 250,
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          language: { type: "string" },
          purpose: { type: "string" },
        },
        // language and purpose are hints; the planner defaults them when absent.
        required: ["path"],
      },
    },
  },
  required: ["project_name", "resolved_stack", "architecture", "files", "run_instructions", "tech_tags", "previewable"],
};

export const FILES_SCHEMA = {
  type: "object",
  properties: {
    files: {
      type: "array",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
        },
        required: ["path", "content"],
      },
    },
  },
  required: ["files"],
};

export const MODIFY_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          action: { type: "string", enum: ["create", "update", "delete"] },
          content: { type: "string" },
        },
        required: ["path", "action"],
      },
    },
  },
  required: ["reply", "changes"],
};

export function buildPlanPrompt({ idea, name, stack }) {
  return `Design a complete software project.

BRIEF
"""
${idea}
"""

REQUESTED STACK (hard constraint — do not replace it)
${stack}

${name ? `The developer named the project "${name}". Use that name unless the brief clearly implies another.` : ""}

TASK
1. Understand the brief and the requested stack.
2. Resolve a complete structured stack and return it in "resolved_stack" using every schema field. Preserve every explicitly supplied technology as a hard constraint. If the user supplied no technology for a field, choose a compatible option and explain important choices in assumptions.
3. Design the architecture: modules, data flow, storage, auth, and how the pieces talk to each other.
4. Plan every file the project needs to run.

RULES
- NEVER swap the requested language or framework for another one (never turn a Python, Java, PHP, C#, Flutter or plain HTML project into React).
- If two requested technologies genuinely cannot work together, keep the primary language/framework and describe the conflict plus the smallest workable adjustment in "incompatibilities". Leave it empty when everything is compatible.
- If the brief is silent on something important, decide sensibly and list the decision in "assumptions".
- If the project needs persistent data and the developer did not choose a database, use MySQL as the default platform-provided database. Do not silently select PostgreSQL or SQLite in automatic mode.
- Plan every file required for a complete, runnable implementation. There is no fixed minimum or maximum file count. Include the entry point, source modules, dependency manifest (requirements.txt, package.json, pom.xml, *.csproj, composer.json, pubspec.yaml…), configuration, README.md, and any required tests, database schema/migrations, assets metadata, or deployment files. Keep the project appropriately scoped: do not omit necessary files to hit a target count, and do not create filler files.
- Use real relative paths with forward slashes and correct extensions (e.g. src/main.py, app/routes.py, templates/index.html, styles/main.css).
- Include frontend and backend files when the project has both, and schema/migration files when it uses a database.
- For games, design a real playable core loop with controls, rules, game state, feedback, scoring/progression and clear win/lose or session-end conditions as appropriate. Never replace requested gameplay with a promotional landing page or a non-interactive mockup. Choose a suitable 2D/3D engine based on the genre and explicit constraints.
- For native mobile and desktop apps, include the correct native project structure, manifests, entry point and exact SDK-based run/build instructions. Do not claim a browser iframe is a native preview.
- For server-backed apps and APIs, include the server entry point, environment configuration, database schema/migrations and instructions to start the backend.
- Never include lockfiles, node_modules, .git files or binary assets.
- previewable must be true ONLY for a static web project whose index.html runs in a browser with no server or build step.
- run_instructions: exact numbered shell commands to install dependencies and start the project on this stack.
- architecture: 120-200 words.
- tech_tags: 2 to 4 short tags naming the stack.
- Return only the JSON object described by the schema.`;
}

export function buildFilesPrompt({ projectName, stack, architecture, allPaths, batch }) {
  const list = batch.map((file) => `- ${file.path}${file.language ? ` (${file.language})` : ""}${file.purpose ? ` — ${file.purpose}` : ""}`).join("\n");
  return `Write the complete source files for a generated project.

PROJECT: ${projectName || "Untitled project"}
STACK (hard constraint): ${stack}

ARCHITECTURE
${architecture || "Not provided."}

FULL PLANNED FILE LIST
${allPaths.join("\n")}

WRITE THESE FILES NOW, IN FULL
${list}

RULES
- Return complete, working file contents for every file listed above. No placeholders, no "// rest of the code", no "...", no omitted sections.
- Follow the requested stack exactly: correct language syntax, framework conventions and file extensions.
- For a game, implement the actual playable mechanics and interaction loop described by the plan. Do not produce a landing page in place of gameplay, and do not leave core controls or game state as placeholders.
- For native mobile and desktop projects, generate the real platform project files and configuration, not a web page that merely imitates an app.
- Keep everything internally consistent: imports point at files in the planned list, function and route names match across files, the frontend calls the backend routes that actually exist.
- Include the validation, error handling and configuration a real project needs.
- Never generate a real .env, .env.local or other secret-bearing file. Use .env.example with placeholder values and read real credentials from runtime environment variables.
- If a value must be supplied by the developer (a secret, a connection string), read it from an environment variable and document it in the file.
- Return only the JSON object described by the schema.`;
}

export function buildModifyPrompt({ projectName, stack, architecture, fileTree, request }) {
  const tree = fileTree.map((file) => `- ${file.path}${file.language ? ` (${file.language})` : ""}`).join("\n");
  const shown = fileTree.filter((file) => typeof file.content === "string" && file.content.trim().length > 0);
  const contents = shown.map((file) => `<file path="${file.path}">\n${file.content}\n</file>`).join("\n\n");
  return `You are the build engine of an existing generated project. The developer talks to you in plain language and you turn each message into the exact file changes that make it true — adding files, changing files and removing files.

PROJECT: ${projectName}
STACK (hard constraint — never migrate unless the request explicitly asks for it): ${stack}

ARCHITECTURE
${architecture || "Not provided."}

PROJECT FILES
${tree}

CURRENT CONTENTS — the files you may rewrite precisely
${contents || "(no file contents were provided)"}

REQUEST
"""
${request}
"""

RULES
- ADD: create every new file with complete content, and update the files that must know about it (manifest, imports, routes, configuration, README).
- REMOVE: return action "delete" for every file that must disappear, and update every file that still references it.
- CHANGE: rewrite only the files the request affects and keep the rest of each file exactly as it is.
- "content" is always the COMPLETE new file. Never return a diff, a patch or "... unchanged ...". For delete, leave content empty.
- Use exact existing paths for update and delete. New files follow the project's folders and naming conventions.
- Keep the project's stack. Only convert to another framework if the developer explicitly asks for a conversion.
- Never invent the content of a file whose current content is not shown above. You may still delete it; if a needed change depends on it, explain that in reply instead of guessing.
- If the project already does what was asked, return an empty changes array and say so in reply.
- "reply": 1-3 sentences naming what you added, changed and removed.
- Return only the JSON object described by the schema.`;
}