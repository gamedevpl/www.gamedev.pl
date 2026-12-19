# gamedev.pl plugin for ChatGPT (OpenAI Platform package)

The package uploaded with **Create draft from ZIP** on the plugin's page in the OpenAI
Platform dashboard. It follows the portable plugin format: `plugin.json` at the root with the
OpenAI settings under `extensions["com.openai"]`, `mcp.json`, `skills/` and `assets/`.

| File                | Holds                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------- |
| `plugin.json`       | Listing text, developer, URLs, icons, the 5 positive and 3 negative review test cases |
| `mcp.json`          | The one remote MCP server; OAuth is configured on the existing app, not here          |
| `assets/logo.png`   | 512×512 icon, used as `logo` and `composerIcon`                                       |
| `skills/gamedevpl/` | Not stored here: the build copies `skills/gamedevpl/SKILL.md` from the repo root      |

## Build

```bash
node listings/mcp/chatgpt-plugin/build.mjs --demo-url https://<link-to-the-demo-recording>
```

`--demo-url` is optional: without it the ZIP has no demo link, to be added on a later
upload. The ZIP lands in `listings/mcp/chatgpt-plugin/dist/` (ignored by git). The build
refuses a non-https demo link, a field over its length limit, or a test-case count other
than 5 + 3.

## Not in the ZIP

- **Reviewer account.** Test credentials go into the dashboard under
  _Metadata & skills → Review information → Review details_; the ZIP must not carry them.
- **Annotation justifications.** No longer requested: the tools' hints are read from the
  server. `../chatgpt-apps-connector/tool-annotations.md` stays as the record of why each is set.
- **Widget CSP.** The status card's CSP is served by the MCP server (`mcp-ui.ts`), not the ZIP.

## Recording the demo

A reviewer-accessible video of the plugin working in ChatGPT, signed in as the reviewer
account. A few minutes is enough:

1. Connect the plugin and sign in to gamedev.pl when ChatGPT asks.
2. "List my games on gamedev.pl." The list appears.
3. "Make a game on gamedev.pl about an acrobat jumping between rooftops." Let it write the
   files and send a preview build.
4. Open the game in Studio and play it for a few seconds.
5. "Did the last build of my gamedev.pl game pass? Show me the screenshots."

Upload it as an unlisted video and pass the link to `--demo-url`.
