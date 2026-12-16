# How Analog eden works

## From poster to live scene

1. [The build script](../scripts/build.mjs) reads a fixed list of assets. It bundles JavaScript with esbuild, compresses the binary data with gzip and fills the placeholders in [the HTML template](../src/index.html). The resulting file is self-contained. Edit the sources and rebuild instead of editing the output.
2. [Ambience](../src/audio/ambience.js) starts independently of rendering. If autoplay is blocked, it retries on interaction. The poster and 3D player always start red, including when the browser restores a page from history.
3. [The loader](../src/boot.js) starts image decoding and inflates the binary assets into array buffers. It exposes the asset map as `window.TNT` before the application bundle runs. Keep this function self-contained because the build serializes it into the page.
4. [The app](../src/app.js) creates the scene and waits for the player and textures before retiring the poster. The `data-phase` attribute on the body drives the transition from the garden to the player. Camera movement, color transitions and the garden clock share a render loop.

## Scene and assets

The files in [assets](../assets) are runtime exports. Editing a material or a shader only requires a rebuild. Changing the topology requires matching the format expected by its loader.

| File | Reader and layout |
| --- | --- |
| `models/player.glb` | Three.js GLTFLoader in `app.js`. Preserve node names when replacing moving parts. |
| `models/garden.bin` | `reader` in `scene/garden.js`. Each mesh starts with two unsigned 32-bit counts, then float32 vertex positions and uint32 indices. Animated meshes add three normalized int16 displacement fields. Keep the mesh order in sync with the reader. |
| `models/glass.bin` | `amberGeometry` in `scene/amber.js`. Two uint32 counts precede float32 positions, float32 normals and uint16 indices. |
| `textures/*.hdr` | RGBE lighting environments for the garden and amber glass. |
| `textures/*.webp` | Surface detail, projected lighting and vegetation. The filenames match keys in the build script. |

The wind in [breeze.js](../src/scene/breeze.js) gives leaf bases and tips separate responses to the same gust. [Paint](../src/scene/paint.js) samples the current color gradient when a second color interrupts a sweep. Both effects can be checked without a GPU in [garden.test.js](../tests/garden.test.js).

## Sound and search

[The deck](../src/audio/tape.js) models changes in speed, saturation, high-frequency loss and hiss. Each recording and tape segment produces a repeatable wear pattern. The audio clock schedules changes independently of frame rate. [Mechanical sounds](../src/audio/mechanics.js) respond to the transport. The garden loop has a separate gain path, targeting 12% at rest and 6% during playback.

[Catalog helpers](../src/catalog.js) parse links and normalize search results. A Spotify track or album link is sent to Spotify oEmbed for identification. Searches go to Apple's catalog. The app discards late responses if the query changes. Local playback uses browser object URLs. The tape setting persists locally. The selected color lasts only for the current visit.

## Manual checks after a change

- Open a fresh build at desktop and phone widths. Watch the poster transition to the scene. Try dragging and zooming before selecting a track.
- Choose a local recording, switch through the four tape conditions and rewind. Check the title, reel motion, key sounds and ambience level.
- Switch to blue or yellow. Reload and check that the poster, player and selected swatch are red while the tape setting is preserved. Change colors twice during a sweep. Enable reduced motion and check that the next change is immediate.
- Try a catalog search and a Spotify album link online. Disconnect and confirm a local file still plays.

The automated tests use Node's built-in test runner. They do not require credentials, a browser or a live music service.
