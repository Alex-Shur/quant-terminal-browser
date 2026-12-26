import "../../vendor/markdown-it.min.js";

// Messages are untrusted. Render Markdown without allowing HTML, remote
// images, or links to local files and application routes.
const md = globalThis.markdownit({ html: false, breaks: true, linkify: false });
export const helpLink = /^#howto-(ru|en)-(\d{1,5})$/;
md.validateLink = (href) => {
  if (helpLink.test(href)) return true;
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    const url = new URL(href);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
};
md.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  if (helpLink.test(tokens[index].attrGet("href"))) return renderer.renderToken(tokens, index, options);
  tokens[index].attrSet("target", "_blank");
  tokens[index].attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options);
};
md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index].content);

// Keep the unfinished tail small. Only top-level token boundaries can split a
// document without cutting a list, quote, table or fenced block in half.
const previews = new WeakMap();
const splitAt = 4096;
const blockSize = 1800;

function sections(text) {
  const env = {};
  const tokens = md.parse(text, env);
  const starts = [0];
  for (const match of text.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length);
  const result = [];
  let from = 0, offset = 0;
  function flush(to) {
    const html = md.renderer.render(tokens.slice(from, to), md.options, env).trim();
    result.push({ offset, html });
    from = to;
  }
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.level !== 0 || !token.map || token.nesting < 0) continue;
    const start = starts[token.map[0]];
    if (start - offset < blockSize) continue;
    flush(i);
    offset = start;
  }
  flush(tokens.length);
  return result;
}

// Measure before allowing the browser to skip offscreen layout. Estimated
// heights would move the scrollbar and shift the reader's position.
const unmeasured = new Set();
function measure(parts) {
  if (!parts.length || !globalThis.CSS?.supports("content-visibility", "auto")) return;
  if (!unmeasured.size) requestAnimationFrame(() => {
    const sizes = [];
    for (const part of unmeasured) {
      if (part.isConnected) sizes.push([part, part.getBoundingClientRect().height]);
    }
    unmeasured.clear();
    for (const [part, height] of sizes)
      if (height) part.style.setProperty("--md-height", height + "px");
  });
  for (const part of parts) unmeasured.add(part);
}

export function watchMarkdownWidth(stream) {
  if (!globalThis.ResizeObserver) return;
  let width;
  new ResizeObserver(([entry]) => {
    if (!entry.contentRect.width || width === entry.contentRect.width) return;
    width = entry.contentRect.width;
    const parts = stream.querySelectorAll(".ai-md-part");
    for (const part of parts) part.style.removeProperty("--md-height");
    measure(parts);
  }).observe(stream);
}

export function renderMarkdown(node, text, decorate) {
  node.classList.add("ai-md");
  const streaming = node.classList.contains("ai-streaming");
  const prev = previews.get(node);
  if (text.length < splitAt) {
    previews.delete(node);
    node.innerHTML = md.render(text).trim();
    if (!streaming) decorate?.(node);
    return node;
  }
  // Reparse the whole document once on completion to resolve forward
  // references. Identical sections keep their DOM and horizontal scroll.
  const resume = streaming && prev && text.startsWith(prev.text);
  const start = resume ? prev.offset : 0;
  const first = resume ? prev.parts.length - 1 : 0;
  const parts = resume ? prev.parts.slice(0, first) : [];
  const changed = [];
  if (!prev) node.replaceChildren();
  for (const {offset, html} of sections(text.slice(start))) {
    const before = prev?.parts[parts.length];
    let part = before?.part;
    if (!part || before.html !== html) {
      part = document.createElement("div");
      part.className = "ai-md-part";
      part.innerHTML = html;
      decorate?.(part);
      if (before) before.part.replaceWith(part);
      else node.append(part);
      changed.push(part);
    }
    parts.push({offset:start + offset, html, part});
  }
  for (const extra of prev?.parts.slice(parts.length) ?? []) extra.part.remove();
  if (streaming) previews.set(node,{text,parts,offset:parts.at(-1).offset});
  else previews.delete(node);
  measure(changed);
  return node;
}
