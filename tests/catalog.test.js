import test from "node:test";
import assert from "node:assert/strict";
import { spotifyRef, itunesSong } from "../src/catalog.js";

test("localized links and track URIs resolve to the same recording", () => {
  const id = "0123456789ABCDEFGHIJKL";
  const url = "https://open.spotify.com/intl-es/track/" + id + "?si=example";
  assert.deepEqual(spotifyRef(url), { kind: "track", id });
  assert.deepEqual(spotifyRef("spotify:track:" + id), spotifyRef(url));
  assert.deepEqual(spotifyRef("spotify:album:" + id), { kind: "album", id });
  assert.equal(spotifyRef("https://example.org/album/" + id), null);
});

test("the player gets separate track and artist fields and a preview URL", () => {
  const result = itunesSong({
    trackId: 7,
    trackName: "Test",
    artistName: "Artist",
    previewUrl: "https://example.org/preview",
  });
  assert.equal(result.title, "Test");
  assert.equal(result.user.name, "Artist");
  assert.equal(result.preview, "https://example.org/preview");
  assert.equal(result.artwork, null);
});
