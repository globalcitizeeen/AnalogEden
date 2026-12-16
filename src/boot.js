// Serialized into the page by the build. Keep this function self-contained.
export async function loadAssets(data, textures) {
  function decode(src) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(src);
    const raw = atob(src);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  // Start decoding the images while the meshes decompress.
  for (const url of Object.values(textures)) new Image().src = url;
  await Promise.all(
    Object.entries(data).map(async ([key, src]) => {
      const stream = new Blob([decode(src)])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      textures[key] = await new Response(stream).arrayBuffer();
    }),
  );
  window.TNT = textures;
}
