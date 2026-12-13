# gamedev.pl

Build and improve browser games on [gamedev.pl](https://www.gamedev.pl) with Claude.

Claude writes the game's code; gamedev.pl checks it, builds it and shows the result in
Studio, where you play it. The plugin connects Claude to the gamedev.pl MCP server and adds
a skill, [`gamedevpl`](./skills/gamedevpl/SKILL.md), that explains how a build round works
before you connect.

> **Building needs an approved creator account.** gamedev.pl is in closed beta. Anyone can
> install the plugin and see its tools, but tool calls are refused until your account is
> approved. Request access with **Join the waitlist** at
> [gamedev.pl](https://www.gamedev.pl) (it asks for a Google or Apple sign-in); approval is
> manual and confirmed by email.

## What you can do with it

- **Start a new game** from a description, and have Claude build it and iterate until the
  automated checks pass.
- **Improve a game you already have**: Claude reads its current sources before changing
  them.
- **Fix what the checks flagged**: read the result, patch the sources and send a new build.
- **See the result**: the checks' screenshots and gameplay video, and a live status card
  for the round.

## How it works

- Every build goes to an automated gate on gamedev.pl: typecheck, smoke test, build,
  screenshots and a gameplay video. Nothing needs to be downloaded or installed on your
  side.
- While iterating, builds go to a private preview. Publishing is never the default: it has
  to be requested explicitly, and a game is reviewed before it is public.
- Sharing an unpublished draft's play link happens only when you ask for it, and the link
  can be made private again.
- Claude can offer two visual directions for the next round as a decision card in Studio.
  Claude draws those frames itself from the game's real screenshot, and they are labelled
  as AI-made.

## Install

In Claude Code:

```
/plugin marketplace add gamedevpl/www.gamedev.pl
/plugin install gamedev-pl@gamedev-pl
```

In claude.ai: **Settings → Plugins → Add → Add marketplace**, then
`gamedevpl/www.gamedev.pl`.

**Then approve the `gamedevpl` connector.** Installing a plugin does not connect its server
on its own: Claude asks you to approve each MCP server a plugin declares, so a plugin can
never attach a remote server without you knowing. Sign in with your gamedev.pl account when
asked.

## Links

- Site: <https://www.gamedev.pl>
- Documentation: <https://www.gamedev.pl/mcp>
- Support: <https://www.gamedev.pl/contact>
- Privacy policy: <https://www.gamedev.pl/privacy>
- Terms: <https://www.gamedev.pl/terms>
- Source: <https://github.com/gamedevpl/www.gamedev.pl> (GPL-3.0-only)
- The same server in the official MCP Registry: `pl.gamedev/creator`
