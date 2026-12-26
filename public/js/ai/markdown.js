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

export function renderMarkdown(node, text) {
  node.classList.add("ai-md");
  node.innerHTML = md.render(text).trim();
  return node;
}
