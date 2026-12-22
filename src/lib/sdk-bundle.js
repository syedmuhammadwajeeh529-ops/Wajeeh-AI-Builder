// Bundle the SDK as a local package without changing the project's stack.
export function withSdkBundle(entries, project, sdkSource, sdkManifest) {
  const files = entries.map((entry) => ({ ...entry }));
  const prefix = "vendor/wajeeh-sdk";
  const sdkFiles = [
    { path: prefix + "/index.js", content: sdkSource },
    { path: prefix + "/package.json", content: sdkManifest },
  ];
  for (const sdk of sdkFiles) {
    const existing = files.find((file) => file.path === sdk.path);
    if (existing && existing.content !== sdk.content) {
      throw new Error("SDK bundle path conflicts with an existing file: " + sdk.path);
    }
    if (!existing) files.push(sdk);
  }
  const nodeStack = /\b(node(?:\.js)?|react|vue|svelte|next(?:\.js)?|express|angular|vite)\b/i.test(
    [project?.language, project?.framework, project?.frontend, project?.backend].filter(Boolean).join(" ")
  );
  if (nodeStack) {
    const manifest = files.find((file) => file.path === "package.json");
    if (manifest) {
      let data;
      try { data = JSON.parse(manifest.content); } catch { throw new Error("Invalid package.json; cannot attach SDK dependency."); }
      data.dependencies = { ...data.dependencies, "@wajeehcodes/sdk": "file:./vendor/wajeeh-sdk" };
      manifest.content = JSON.stringify(data, null, 2) + "\n";
    }
  }
  return files;
}
