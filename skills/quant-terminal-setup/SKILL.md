---
name: quant-terminal-setup
description: Install, start, stop, update or troubleshoot Quant Terminal Browser. Use for its Python or Node.js proxy, static hosting and GitHub Pages, MOEX connectivity, SQLite candles, local and cloud AI connections, OAuth, CORS or browser WebGPU setup. Use the project's development docs for writing indicators or strategies.
---

# Quant Terminal Browser setup

Respond in the user's language. Distinguish requests for instructions, diagnosis and actual changes. Keep an existing working installation, browser origin and launch options unless the user asks to change them.

## Locate the installation

Find the project root containing `public/index.html`, `public/js/app.js` and a `package.json` named `quant-terminal-browser`. Check the current directory and its `quant-terminal-browser/` child. A repository copy of this skill lives two levels below the root. An installed copy can be elsewhere. A published site may contain only the contents of `public/`.

Use paths relative to this skill for references and the diagnostic helper. Run terminal commands from the **project root**. Use the checkout's README, proxy/README, public/HowTo and actual launcher flags when versions differ. The sibling `quant-terminal` server edition has different startup and storage behavior.

## Choose the relevant procedure

- [Installation and updates](references/installation.md) covers a fresh checkout, uv, Node.js, static hosting, GitHub Pages, backups and updating without overwriting local work.
- [Proxy and MOEX](references/proxy.md) covers foreground and background processes, port changes, certificates, news and candle caching.
- [AI connections](references/ai-models.md) covers the selected provider, Local LLM, OAuth, direct CORS and WebGPU.
- [Troubleshooting](references/troubleshooting.md) covers evidence to collect before changing a running installation.

For an unspecified local install, prefer the existing Python launcher with MOEX on 4175. For a request to simply open the public version use https://alex-shur.github.io/quant-terminal-browser/ . A static deployment needs only `public/`. Keep proxy code, credentials, data and logs outside its web root.

## Verify the requested outcome

When Python 3.10+ is available, run the read-only helper from the project root, adjusting the path if the skill was installed separately.

```sh
python3 skills/quant-terminal-setup/scripts/check_terminal.py --root .
python3 skills/quant-terminal-setup/scripts/check_terminal.py --root . --port 4175 --expect python --markets
```

The first command checks the checkout. The second also requests the local page and JS entry point. Use the actual port. Omit `--markets` for AI-only or static hosting. For Node.js use `--expect node`. Use `--expect static --path /quant-terminal-browser/` for a local mirror of a Pages subpath. On Windows use `py -3` if available. An installed uv environment can supply `proxy/.venv/bin/python` or `proxy\.venv\Scripts\python.exe`. No Python installation is required solely for diagnostics. Equivalent manual checks are in troubleshooting.

Confirm the specific feature the user requested when possible. A working HTTP server does not establish that quotes, authentication or inference work. Report the exact address, what changed, verification results and any remaining user-only steps. For a started process include how to stop it. Do not send private prompts, credentials or backups to test a connection.
