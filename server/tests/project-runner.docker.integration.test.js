import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { runProjectBuildTests } from "../diagnostics/run-project.js";

const docker = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], { encoding: "utf8", timeout: 5000 });
const dockerAvailable = docker.status === 0;

test("runs a minimal Node project inside the real isolated Docker runner", { skip: !dockerAvailable }, async () => {
  const files = [
    {
      path: "package.json",
      kind: "file",
      content: JSON.stringify({
        name: "sandbox-fixture",
        version: "1.0.0",
        private: true,
        scripts: {
          build: "node -e \"console.log('sandbox build passed')\"",
          test: "node -e \"console.log('sandbox tests passed')\"",
        },
      }),
    },
    {
      path: "package-lock.json",
      kind: "file",
      content: JSON.stringify({
        name: "sandbox-fixture",
        version: "1.0.0",
        lockfileVersion: 3,
        requires: true,
        packages: { "": { name: "sandbox-fixture", version: "1.0.0" } },
      }),
    },
    { path: "src/index.js", kind: "file", content: "export const safe = true;" },
  ];
  let result;\n  try {\n    result = await runProjectBuildTests(files);\n  } catch (error) {\n    assert.fail(`${error.message}\\n${error.logs || error.output || "No sandbox output"}`);\n  }
  assert.equal(result.status, "passed");
  assert.deepEqual(result.stages.map((stage) => stage.status), ["passed", "passed", "passed"]);
  assert.match(result.logs, /sandbox build passed/);
  assert.match(result.logs, /sandbox tests passed/);
});
