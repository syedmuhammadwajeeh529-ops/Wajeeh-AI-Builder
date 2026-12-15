/**
 * Split a MySQL migration into statements without treating semicolons inside
 * strings or SQL comments as statement boundaries.
 */
export function splitSqlStatements(source) {
  const statements = [];
  let current = "";
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];

    if (lineComment) {
      current += char;
      if (char === "\n") lineComment = false;
      continue;
    }

    if (blockComment) {
      current += char;
      if (char === "*" && next === "/") {
        current += next;
        index += 1;
        blockComment = false;
      }
      continue;
    }

    if (quote) {
      current += char;
      if (char === "\\" && index + 1 < source.length) {
        current += source[index + 1];
        index += 1;
      } else if (char === quote) {
        if (next === quote) {
          current += next;
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if ((char === "-" && next === "-" && (index + 2 === source.length || /[\s\x00-\x1f]/.test(source[index + 2]))) || char === "#") {
      current += char;
      if (char === "-") {
        current += next;
        index += 1;
      }
      lineComment = true;
      continue;
    }

    if (char === "/" && next === "*") {
      current += char + next;
      index += 1;
      blockComment = true;
      continue;
    }

    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      current += char;
      continue;
    }

    if (char === ";") {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  if (quote) throw new Error("Unterminated quoted value in SQL migration.");
  if (blockComment) throw new Error("Unterminated block comment in SQL migration.");
  if (current.trim()) statements.push(current.trim());
  return statements;
}
