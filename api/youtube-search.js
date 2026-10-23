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
   perfect, so this is a bias, not a hard filter. */
const { verifyToken, verifyVaToken } = require('./_session');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'YOUTUBE_API_KEY is not configured yet on the server.' });
    return;
  }

  const { credentialHash, q } = req.body || {};
  const email = (await verifyToken(credentialHash)) || (await verifyVaToken(credentialHash));
  if (!email) { res.status(403).json({ error: 'Invalid credential.' }); return; }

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
