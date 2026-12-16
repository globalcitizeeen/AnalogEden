# Analog eden

An interactive cassette player in a sunlit garden, by [Ari Lara](https://arilara.xyz).

[![A red cassette player and a small amber glass on a stone pedestal surrounded by sunlit leaves](assets/garden.webp)](https://arilara.xyz/analog-eden)

**[Enter the garden ↗](https://arilara.xyz/analog-eden)**

Choose a song you know well. Switch the tape from **New** to **Stretched** and listen for the pitch drifting on sustained notes. Rewind and the same worn spots return.

## Try it

- Tap **Listen** to search for a song or album, paste a Spotify link, or choose an audio file from your device.
- Open the cassette icon to switch between **New**, **Used**, **Worn** and **Stretched**. The three color swatches repaint the player.
- Drag to orbit the player. Pinch or use the scroll wheel to move closer. Try the keys on top of the recorder.

Use a phone, tablet or computer with a modern browser that supports WebGL 2, Web Audio and `DecompressionStream`. The controls follow the browser's language preference in English, Spanish, Portuguese, Chinese, French and German. Some browsers wait for the first interaction before playing the garden ambience.

## Run locally

Install Node.js 22 or later and npm. From the project root, run

```sh
npm ci
npm run check
```

Open **`dist/index.html`** in your browser. The build includes the scene, fonts, mechanical sounds and garden ambience. It needs no API keys or local server. After editing, run `npm run build` to rebuild or `npm test` to run the tests alone.

Catalog search uses Apple's iTunes Search API. Spotify links supply metadata for a search. Online playback uses available previews, which can vary by region and may not match the exact recording. To play a full track, choose a local file. Selected audio stays on your device.

## Explore the source

| Path | What to look for |
| --- | --- |
| [src/scene](src/scene) | Three.js geometry, moving foliage, light, optics and the camera |
| [src/audio](src/audio) | Tape wear, the recorder mechanism and the independent garden ambience |
| [src/ui](src/ui) | Controls, translations and styles |
| [src/catalog.js](src/catalog.js) | Music search and link parsing |
| [src/app.js](src/app.js) | How the player, camera and interface work together |
| [tests](tests) | Repeatable checks for the garden, cassette and music catalog |

Read the [architecture notes](docs/architecture.md) for the loading sequence, asset formats and a manual test on touch and desktop devices.

## Credits and license

Design and development by **Ari Lara**. The [Personal Study License](LICENSE) allows local use and private changes for personal, noncommercial study. Please ask before republishing, hosting or using the work commercially. [Third-party credits and licenses](docs/credits.md) apply separately.
