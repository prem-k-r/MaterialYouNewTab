import fs from "node:fs";
import path from "node:path";

const distDir = process.argv[2];
if (!distDir || !fs.existsSync(distDir)) {
  console.error("Usage: node minify.mjs <distDir>");
  process.exit(1);
}

/**
 * Strip comments and collapse unnecessary whitespace from JS using a state-machine scanner
 * so strings, template literals, and regex literals (including https://) are never corrupted.
 */
function minifyJs(code) {
  let out = "";
  let i = 0;
  const len = code.length;
  let prevNonWs = "";
  let nextTemplateIsCss = false;

  const isIdentChar = (ch) => /[a-zA-Z0-9_$]/.test(ch);
  const canPrecedeRegex = (ch) =>
    !ch || "(=,[!&|?:;{}~^+-*/%<>".includes(ch) || ch === "\n";

  const readString = (quote) => {
    let str = quote;
    i++;
    while (i < len) {
      const c = code[i];
      str += c;
      if (c === "\\") {
        i++;
        if (i < len) str += code[i];
      } else if (c === quote) {
        i++;
        break;
      }
      i++;
    }
    return str;
  };

  const readTemplate = () => {
    let tpl = "`";
    i++;
    while (i < len) {
      const c = code[i];
      if (c === "\\") {
        tpl += c;
        i++;
        if (i < len) tpl += code[i++];
        continue;
      }
      if (c === "$" && code[i + 1] === "{") {
        tpl += "${";
        i += 2;
        let depth = 1;
        while (i < len && depth > 0) {
          const ec = code[i];
          if (ec === '"' || ec === "'") {
            tpl += readString(ec);
          } else if (ec === "`") {
            tpl += readTemplate();
          } else if (ec === "/" && code[i + 1] === "/") {
            i += 2;
            while (i < len && code[i] !== "\n") i++;
          } else if (ec === "/" && code[i + 1] === "*") {
            i += 2;
            while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i++;
            i += 2;
          } else {
            if (ec === "{") depth++;
            else if (ec === "}") depth--;
            tpl += ec;
            i++;
          }
        }
        continue;
      }
      tpl += c;
      i++;
      if (c === "`") break;
    }
    return tpl;
  };

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // Single-line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && code[i] !== "\n") i++;
      continue;
    }

    // Multi-line comment
    if (ch === "/" && next === "*") {
      const commentStart = i + 2;
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i++;
      const commentRaw = code.slice(commentStart, i);
      const commentText = commentRaw.trim().toLowerCase();
      const commentHasNewline = commentRaw.includes("\n");
      i += 2;
      if (commentText === "css") nextTemplateIsCss = true;
      if (commentHasNewline) {
        if (out.length > 0 && !"{([,;\n".includes(out[out.length - 1])) out += "\n";
      } else if (isIdentChar(out[out.length - 1] ?? "") && isIdentChar(code[i] ?? "")) {
        out += " ";
      }
      continue;
    }

    // String literals
    if (ch === '"' || ch === "'") {
      nextTemplateIsCss = false;
      out += readString(ch);
      prevNonWs = ch;
      continue;
    }

    // Template literals (supports nested ${...} expressions and nested templates)
    if (ch === "`") {
      const tpl = readTemplate();
      if (nextTemplateIsCss && !tpl.includes("${")) {
        out += "`" + minifyCss(tpl.slice(1, -1)) + "`";
      } else {
        out += tpl;
      }
      nextTemplateIsCss = false;
      prevNonWs = "`";
      continue;
    }

    // Regex literal heuristic
    if (ch === "/" && canPrecedeRegex(prevNonWs)) {
      nextTemplateIsCss = false;
      let rx = "/";
      i++;
      let inClass = false;
      while (i < len) {
        const c = code[i];
        rx += c;
        if (c === "\\") {
          i++;
          if (i < len) rx += code[i];
        } else if (c === "[") {
          inClass = true;
        } else if (c === "]") {
          inClass = false;
        } else if (c === "/" && !inClass) {
          i++;
          break;
        } else if (c === "\n") {
          break;
        }
        i++;
      }
      while (i < len && /[a-z]/i.test(code[i])) {
        rx += code[i++];
      }
      out += rx;
      prevNonWs = "/";
      continue;
    }

    // Whitespace collapsing
    if (/\s/.test(ch)) {
      let hasNewline = false;
      while (i < len && /\s/.test(code[i])) {
        if (code[i] === "\n") hasNewline = true;
        i++;
      }
      if (out.length === 0 || i >= len) continue;
      const last = out[out.length - 1];
      const upcoming = code[i];
      if (hasNewline) {
        if (last !== "\n" && !"{([,;".includes(last)) {
          out += "\n";
        }
      } else if (isIdentChar(last) && isIdentChar(upcoming)) {
        out += " ";
      } else if (
        (last === "+" && upcoming === "+") ||
        (last === "-" && upcoming === "-") ||
        (last === "/" && upcoming === "/")
      ) {
        out += " ";
      }
      continue;
    }

    out += ch;
    prevNonWs = ch;
    nextTemplateIsCss = false;
    i++;
  }

  return out.trim() + "\n";
}

/**
 * Strip CSS comments and collapse whitespace while preserving strings/data URIs and calc() spacing.
 */
function minifyCss(code) {
  let out = "";
  let i = 0;
  const len = code.length;

  while (i < len) {
    const ch = code[i];
    if (ch === "/" && code[i + 1] === "*") {
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += quote;
      i++;
      while (i < len) {
        const c = code[i];
        out += c;
        if (c === "\\") {
          i++;
          if (i < len) out += code[i];
        } else if (c === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (/\s/.test(ch)) {
      while (i < len && /\s/.test(code[i])) i++;
      const last = out[out.length - 1];
      const next = code[i];
      if (last && next && !"{}:;,>~".includes(last) && !"{};,>~".includes(next)) {
        out += " ";
      }
      continue;
    }
    if (ch === ";" && code[i + 1] === "}") {
      i++;
      continue;
    }
    out += ch;
    i++;
  }

  return out.trim();
}

/**
 * Minify HTML by running inline <style> and <script> blocks through their
 * respective minifiers before stripping comments and collapsing whitespace,
 * so CSS comments are removed and JS // comments cannot break on collapsed lines.
 */
function minifyHtml(code) {
  const blocks = [];
  const stash = (minified) => {
    const token = `\0__MINIFY_BLOCK_${blocks.length}__\0`;
    blocks.push(minified);
    return token;
  };

  let out = code
    .replace(/<style(\b[^>]*)>([\s\S]*?)<\/style>/gi, (_, attrs, body) =>
      `<style${attrs}>${stash(minifyCss(body))}</style>`
    )
    .replace(/<script(\b(?![^>]*\bsrc=)[^>]*)>([\s\S]*?)<\/script>/gi, (_, attrs, body) =>
      `<script${attrs}>${stash(minifyJs(body).trim())}</script>`
    );

  let previous;
  do {
    previous = out;
    out = out.replace(/<!--[\s\S]*?-->/g, "");
  } while (out !== previous);

  out = out
    .replace(/>\s+</g, "> <")
    .replace(/\s{2,}/g, " ")
    .trim();

  return out.replace(/\0__MINIFY_BLOCK_(\d+)__\0/g, (_, idx) => blocks[Number(idx)]);
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

let beforeBytes = 0;
let afterBytes = 0;

for (const file of walk(distDir)) {
  const ext = path.extname(file).toLowerCase();
  if (![".js", ".css", ".html", ".json"].includes(ext)) continue;

  const raw = fs.readFileSync(file, "utf8");
  beforeBytes += Buffer.byteLength(raw, "utf8");

  let minified = raw;
  if (ext === ".js") minified = minifyJs(raw);
  else if (ext === ".css") minified = minifyCss(raw);
  else if (ext === ".html") minified = minifyHtml(raw);
  else if (ext === ".json") minified = JSON.stringify(JSON.parse(raw));

  fs.writeFileSync(file, minified, "utf8");
  afterBytes += Buffer.byteLength(minified, "utf8");
}

const savedPct = beforeBytes ? (((beforeBytes - afterBytes) / beforeBytes) * 100).toFixed(1) : "0.0";
console.log(
  `Minified ${path.basename(distDir)}: ${(beforeBytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (-${savedPct}%)`
);
