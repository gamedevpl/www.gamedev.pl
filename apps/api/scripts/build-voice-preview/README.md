# Budujemy razem z tatą · local voice preview

From the website root, build the shared packages and launch the preview with the standalone HTML from a managed checkout of `budujemy-razem-z-tata` at preview version `v20261207T101117245Z-d5d79a017b42`.

```sh
npm run build:packages
npx tsx apps/api/scripts/build-voice-preview/server.ts /path/to/dist/games/budujemy-razem-z-tata/index.html
```

Open <http://127.0.0.1:4189>, start the game and type **Tato, dołóż następny klocek**. The project counter should decrease by one. **Nie dokładaj klocka** should leave it unchanged. **Zbuduj zamek z klocków** places the castle on the map and centres the camera on it. The active blueprint stays available. To try Polish speech recognition, enable voice, press **Mów** and grant the browser permission. Use fictional commands for this adult preview.

The server uses the platform's Vertex credentials and model configuration. Each launch allows up to 48 interpretation requests total with one outstanding request. Audio stays with the browser's speech service. The host submits the final text only. The preview adapter maps an accepted action to the game's Dad builds or Build castle control, using the current project state. The public player has no route to this server.

Run the browser smoke against the running preview with a local Chrome executable. It sends synthetic commands to Vertex, simulates recognition events and checks the active blueprint counter and the number of blocks placed for the castle.

```sh
node apps/api/scripts/build-voice-preview/smoke.mjs "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
```
