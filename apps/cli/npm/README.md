# gamedevpl

Build browser games on [gamedev.pl](https://www.gamedev.pl) from your terminal, with the
coding agent you already use.

```bash
npx gamedevpl
```

This opens the browser workspace for the games you make. Or install it:

```bash
npm install -g gamedevpl
gamedevpl login
gamedevpl checkout <slug>
gamedevpl help
```

Needs Node 22.5 or newer. Creating games is in closed beta: the calls need an approved
creator account, which you request on [gamedev.pl](https://www.gamedev.pl).

The package is one bundled script with no dependencies and no install scripts. Every npm
version carries the same script as the matching
[GitHub release](https://github.com/gamedevpl/www.gamedev.pl/releases).

- [Guide](https://github.com/gamedevpl/www.gamedev.pl/blob/master/apps/cli/README.md)
- [Changelog](https://github.com/gamedevpl/www.gamedev.pl/blob/master/apps/cli/CHANGELOG.md)

GPL-3.0
