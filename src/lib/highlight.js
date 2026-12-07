const KEYWORDS = {
  python: "def class return if elif else for while import from as try except finally with lambda yield pass break continue raise global nonlocal assert del async await in is not and or None True False self".split(" "),
  javascript: "const let var function return if else for while do switch case break continue class extends new this super import export default async await try catch finally throw typeof instanceof delete void yield of in null undefined true false static get set".split(" "),
  typescript: "const let var function return if else for while do switch case break continue class extends implements interface type enum new this super import export default async await try catch finally throw typeof instanceof delete void yield of in null undefined true false static get set readonly public private protected as namespace declare satisfies".split(" "),
  java: "public private protected class interface extends implements static final void int long double float boolean char String new return if else for while do switch case break continue try catch finally throw throws import package this super null true false abstract synchronized volatile record".split(" "),
  csharp: "using namespace public private protected internal class interface struct enum static void int string bool double float decimal var new return if else for foreach while do switch case break continue try catch finally throw this base null true false async await record readonly override virtual".split(" "),
  php: "function class public private protected static return if else elseif foreach for while do switch case break continue echo print new use namespace extends implements try catch finally throw this null true false array".split(" "),
  dart: "class extends implements mixin final const var void int double String bool dynamic Future async await return if else for while do switch case break continue try catch finally throw new this super null true false import export library required override".split(" "),
  go: "package import func var const type struct interface map chan go defer return if else for range switch case break continue nil true false string int bool error make len".split(" "),
  rust: "fn let mut pub struct enum impl trait use mod return if else match for while loop in as const static ref self Self Some None Ok Err true false async await move where crate".split(" "),
  ruby: "def class module end do if elsif else unless while until for in return yield require attr_accessor self nil true false puts begin rescue ensure".split(" "),
  kotlin: "fun val var class object interface return if else when for while do try catch finally throw import package null true false data sealed override open private public internal companion".split(" "),
  swift: "func let var class struct enum protocol extension import return if else guard for while switch case break continue try catch throw nil true false self init some any".split(" "),
  sql: "select from where insert into values update set delete create table alter drop join left right inner outer on group by order limit offset and or not null primary key foreign references index distinct as".split(" "),
  bash: "if then else fi for do done while case esac function echo export cd sudo npm pip python node git docker run".split(" "),
  json: ["true", "false", "null"],
  yaml: ["true", "false", "null"],
  groovy: "def class if else for while return new import package void true false".split(" "),
};

const escapeHtml = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function tokenize(code, pattern, classify) {
  let out = "";
  let last = 0;
  let match;
  while ((match = pattern.exec(code)) !== null) {
    out += escapeHtml(code.slice(last, match.index));
    const cls = classify(match);
    out += cls ? `<span class="${cls}">${escapeHtml(match[0])}</span>` : escapeHtml(match[0]);
    last = match.index + match[0].length;
  }
  out += escapeHtml(code.slice(last));
  return out;
}

function highlightCode(code, language) {
  const keywords = KEYWORDS[language] ?? [];
  if (!keywords.length) return escapeHtml(code);
  const pattern = new RegExp(
    `(\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*|#[^\\n]*)` +
      `|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)` +
      `|\\b(\\d+(?:\\.\\d+)?)\\b` +
      `|\\b(${keywords.map(escapeRegExp).join("|")})\\b`,
    "g",
  );
  return tokenize(code, pattern, (match) => {
    if (match[1]) return "tok-comment";
    if (match[2]) return "tok-string";
    if (match[3]) return "tok-number";
    return "tok-keyword";
  });
}

function highlightMarkup(code) {
  const pattern = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>/g;
  let out = "";
  let last = 0;
  let match;
  while ((match = pattern.exec(code)) !== null) {
    out += escapeHtml(code.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("<!--")) {
      out += `<span class="tok-comment">${escapeHtml(token)}</span>`;
    } else {
      const parts = token.match(/^<(\/?)([a-zA-Z][\w:-]*)([\s\S]*?)(\/?)>$/);
      if (!parts) {
        out += escapeHtml(token);
      } else {
        const [, closing, name, rest, selfClose] = parts;
        const attrs = escapeHtml(rest).replace(
          /([\w:-]+)(\s*=\s*)("[^"]*"|'[^']*')/g,
          (_m, attr, eq, val) =>
            `<span class="tok-attr">${attr}</span><span class="tok-punct">${eq}</span><span class="tok-string">${val}</span>`,
        );
        out +=
          `<span class="tok-punct">&lt;${closing}</span>` +
          `<span class="tok-tag">${name}</span>` +
          attrs +
          `<span class="tok-punct">${selfClose ? "/&gt;" : "&gt;"}</span>`;
      }
    }
    last = match.index + token.length;
  }
  out += escapeHtml(code.slice(last));
  return out;
}

function highlightCss(code) {
  const pattern = /\/\*[\s\S]*?\*\/|"[^"]*"|'[^']*'|([.#][\w-]+)|([\w-]+)(?=\s*:)|(#[0-9a-fA-F]{3,8})|(\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms)?\b)/g;
  return tokenize(code, pattern, (match) => {
    if (match[0].startsWith("/*") || match[0].startsWith('"') || match[0].startsWith("'")) return "tok-comment";
    if (match[1]) return "tok-tag";
    if (match[2]) return "tok-attr";
    if (match[3] || match[4]) return "tok-number";
    return null;
  });
}

export function highlight(code = "", language = "plaintext") {
  if (!code) return "";
  // Very large files stay readable without spending a frame tokenising them.
  if (code.length > 160000) return escapeHtml(code);
  try {
    if (language === "html" || language === "xml") return highlightMarkup(code);
    if (language === "css") return highlightCss(code);
    return highlightCode(code, language);
  } catch {
    return escapeHtml(code);
  }
}