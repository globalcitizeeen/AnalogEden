// Spotify links identify releases. Preview audio comes from the iTunes catalog.
export const spotifyRef = (s) => {
  const m =
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{22})|spotify:(track|album|playlist|episode|show|artist):([A-Za-z0-9]{22})/.exec(
      s || "",
    );
  return m ? { kind: m[1] || m[3], id: m[2] || m[4] } : null;
};
export const plain = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/\s+[-–]\s+.*$/, "")
    .replace(/\s*[([].*$/, "")
    .trim();
// A failed catalog request gets one retry before the UI reports an error.
export const itunes = async (q) => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`https://itunes.apple.com/${q}`, {
        signal: AbortSignal.timeout(6500),
      });
      if (r.ok) return (await r.json()).results || [];
      if (i >= 1) throw new Error(r.status);
    } catch (e) {
      if (i >= 1) throw e;
    }
    await new Promise((res) => setTimeout(res, 700 * (i + 1)));
  }
};
export const itunesSong = (r) => ({
  id: "it" + r.trackId,
  title: r.trackName,
  user: { name: r.artistName },
  artwork: r.artworkUrl100
    ? { "150x150": r.artworkUrl100.replace(/\/\d+x\d+bb\./, "/150x150bb.") }
    : null,
  duration: 30,
  preview: r.previewUrl,
  url: r.trackViewUrl,
});

export async function spotifyMetadata(ref) {
  const r = await fetch(
    "https://open.spotify.com/oembed?url=" +
      encodeURIComponent("https://open.spotify.com/" + ref.kind + "/" + ref.id),
    { signal: AbortSignal.timeout(9000) },
  );
  if (!r.ok) throw Error();
  const o = await r.json();
  if (!o.title) throw Error();
  return o;
}
