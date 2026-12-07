# Budujemy razem z tatą · local voice preview

From the website root, build the shared packages and launch the preview with the standalone HTML from a managed checkout of `budujemy-razem-z-tata` at preview version `v20261207T110821164Z-fcb7d4f592b9`.

```sh
npm run build:packages
npx tsx apps/api/scripts/build-voice-preview/server.ts /path/to/dist/games/budujemy-razem-z-tata/index.html
```

Open <http://127.0.0.1:4189>, start the game and describe a small construction in Polish, including colours or materials. Try **Zbuduj most**, then **Zbuduj wysoką czerwono-białą latarnię morską z żółtym światłem**. For one block of the original project, say **Tato, dołóż następny klocek**. Enable voice, press **Mów** and grant permission to try spoken input. Use fictional commands in the adult preview.

Claude Haiku (`claude-haiku-5-5`) designs each structure as filled boxes on a 13 × 10 × 13 grid. The server validates coordinates and materials and sends at most 512 distinct blocks. Later boxes can colour earlier blocks. The game checks every cell against its bounds, existing blocks and the current blueprint before placing the whole structure and moving the camera. Placement can fail when space runs out. The model sees only the utterance. This preview supports static voxel geometry.

The local server reads its Anthropic API key from `CLAUDE_API_KEY`, with the platform aliases `SEED_ANTHROPIC_API_KEY` and `ANTHROPIC_API_KEY` also supported, allows 48 interpretation requests per launch and handles one at a time. The host submits the final text only.

Run the browser smoke against the running preview with a local Chrome executable. It sends synthetic commands to Anthropic, simulates recognition events and checks the active blueprint, block counts and distinct geometries for two constructions.

```sh
node apps/api/scripts/build-voice-preview/smoke.mjs "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
```
