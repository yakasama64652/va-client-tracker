/* Server-side proxy for the music search feature (search-a-song, play
   audio via a hidden YouTube player) shared by index.html's sidebar
   #musicCard AND VADashboard.html's music bell panel. The browser never
   sees YOUTUBE_API_KEY (a Vercel env var, server-only); it only ever
   sends the search text and its existing sign-in session token, and
   gets back the handful of fields the player needs. Gated so a stranger
   who finds this URL can't burn through the API's daily quota on an app
   they were never signed into — but the two callers carry two entirely
   different, incompatible token formats (index.html's Google-sign-in
   session token vs. VA Dashboard's own `va|<email>` HMAC token), so this
   tries both verifiers and accepts whichever one resolves an email,
   rather than picking just one caller to support.

   videoCategoryId=10 (Music) and safeSearch=strict narrow results toward
   what this feature is actually for — searching for a random show/movie
   clip isn't the use case — though YouTube's category tagging isn't
   perfect, so this is a bias, not a hard filter.

   POST body `{ credentialHash, url }` (in place of `q`): resolves a
   pasted YouTube link. A link with a `list=` playlist id (a pure
   .../playlist?list=... link, or a .../watch?v=...&list=... link to one
   video inside a playlist — either way treated as "load the playlist")
   returns `{ok:true, results}` — same shape search returns, via
   playlistItems.list, first 50 items only (no pagination; a sidebar
   widget has no reason to page through a 200-song playlist) and skipping
   deleted/private entries. A plain video link (watch/youtu.be/shorts, no
   `list=`) returns `{ok:true, track}` (singular) via YouTube's public
   oEmbed endpoint instead — no YOUTUBE_API_KEY, no quota cost, since this
   already knows the exact video and isn't searching for anything. */
const { verifyToken, verifyVaToken } = require('./_session');

// Covers youtube.com/watch?v=, m./music. subdomains, youtu.be/, and
// youtube.com/shorts/ — each followed by the 11-character video id,
// ignoring whatever else (playlist, timestamp, …) trails after it.
function extractVideoId(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
function extractPlaylistId(url) {
  const m = String(url || '').match(/[?&]list=([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { credentialHash, q, url } = req.body || {};
  const email = (await verifyToken(credentialHash)) || (await verifyVaToken(credentialHash));
  if (!email) { res.status(403).json({ error: 'Invalid credential.' }); return; }

  if (typeof url === 'string' && url.trim()) {
    const playlistId = extractPlaylistId(url);
    if (playlistId) {
      const apiKey = process.env.YOUTUBE_API_KEY;
      if (!apiKey) { res.status(500).json({ ok: false, error: 'YOUTUBE_API_KEY is not configured yet on the server.' }); return; }
      try {
        const params = new URLSearchParams({ part: 'snippet', playlistId, maxResults: '50', key: apiKey });
        const r = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?${params.toString()}`);
        const data = await r.json();
        if (!r.ok) {
          res.status(200).json({ ok: false, error: (data.error && data.error.message) || "Couldn't load that playlist." });
          return;
        }
        const results = (data.items || [])
          .filter(it => it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId
            && it.snippet.title !== 'Private video' && it.snippet.title !== 'Deleted video')
          .map(it => ({
            videoId: it.snippet.resourceId.videoId,
            title: it.snippet.title,
            // videoOwnerChannelTitle (the video's own uploader) when present —
            // snippet.channelTitle here is the PLAYLIST's owner, not the video's.
            channel: it.snippet.videoOwnerChannelTitle || it.snippet.channelTitle || '',
            thumbnail: (it.snippet.thumbnails && (it.snippet.thumbnails.medium || it.snippet.thumbnails.default) || {}).url || ''
          }));
        if (!results.length) { res.status(200).json({ ok: false, error: "That playlist is empty or isn't public." }); return; }
        res.status(200).json({ ok: true, results });
      } catch (e) {
        console.error('youtube-search resolvePlaylist failed', e);
        res.status(200).json({ ok: false, error: 'Could not reach YouTube right now.' });
      }
      return;
    }

    const videoId = extractVideoId(url);
    if (!videoId) { res.status(400).json({ ok: false, error: "That doesn't look like a YouTube link." }); return; }
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`);
      if (!r.ok) {
        res.status(200).json({ ok: false, error: "Couldn't find that video — check the link and try again." });
        return;
      }
      const data = await r.json();
      res.status(200).json({ ok: true, track: {
        videoId,
        title: data.title || 'Untitled',
        channel: data.author_name || '',
        thumbnail: data.thumbnail_url || ''
      } });
    } catch (e) {
      console.error('youtube-search resolveLink failed', e);
      res.status(200).json({ ok: false, error: 'Could not reach YouTube right now.' });
    }
    return;
  }

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'YOUTUBE_API_KEY is not configured yet on the server.' });
    return;
  }

  const query = String(q || '').trim().slice(0, 100);
  if (!query) { res.status(400).json({ error: 'Missing search query.' }); return; }

  try {
    const params = new URLSearchParams({
      part: 'snippet', type: 'video', maxResults: '15',
      videoCategoryId: '10', safeSearch: 'strict', q: query, key: apiKey
    });
    const r = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
    const data = await r.json();
    if (!r.ok) {
      console.error('youtube-search failed', data);
      res.status(200).json({ ok: false, error: (data.error && data.error.message) || 'YouTube search failed right now.' });
      return;
    }
    const results = (data.items || [])
      .filter(it => it.id && it.id.videoId && it.snippet)
      .map(it => ({
        videoId: it.id.videoId,
        title: it.snippet.title,
        channel: it.snippet.channelTitle,
        thumbnail: (it.snippet.thumbnails && (it.snippet.thumbnails.medium || it.snippet.thumbnails.default) || {}).url || ''
      }));
    res.status(200).json({ ok: true, results });
  } catch (e) {
    console.error('youtube-search failed', e);
    res.status(200).json({ ok: false, error: 'Could not reach YouTube right now.' });
  }
};
