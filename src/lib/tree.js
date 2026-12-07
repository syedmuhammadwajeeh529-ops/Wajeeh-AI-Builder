export function buildFileTree(files) {
  const root = { name: "", path: "", kind: "folder", children: [] };
  const dirs = new Map([["", root]]);

  const ensureDir = (path) => {
    if (dirs.has(path)) return dirs.get(path);
    const index = path.lastIndexOf("/");
    const parent = ensureDir(index === -1 ? "" : path.slice(0, index));
    const node = { name: index === -1 ? path : path.slice(index + 1), path, kind: "folder", children: [] };
    parent.children.push(node);
    dirs.set(path, node);
    return node;
  };

  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (file.kind === "folder") {
      ensureDir(file.path);
      continue;
    }
    const index = file.path.lastIndexOf("/");
    const parent = ensureDir(index === -1 ? "" : file.path.slice(0, index));
    if (dirs.has(file.path)) continue;
    parent.children.push({
      name: index === -1 ? file.path : file.path.slice(index + 1),
      path: file.path,
      kind: "file",
      language: file.language,
      children: [],
    });
  }

  const sortNode = (node) => {
    node.children.sort((a, b) =>
      a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1,
    );
    node.children.forEach(sortNode);
  };
  sortNode(root);
  return root;
}

export function parentPath(path) {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

export function baseName(path) {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}