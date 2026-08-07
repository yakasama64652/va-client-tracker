/* Serverless proxy for the floating "LAVA Assistant" widget in index.html.
   Keeps the Gemini API key server-side (as a Vercel environment variable)
   instead of exposing it in the browser. Uses a Gemini "Flash" model on
   purpose — that tier has a genuinely free quota (no billing account
   required), unlike the Pro-tier models. If GEMINI_API_KEY has no billing
   attached in Google Cloud, requests beyond the free quota simply fail
   with an error instead of ever charging anyone.
   One-time setup (see chat instructions): create a free key at
   https://aistudio.google.com/apikey, then add it as GEMINI_API_KEY in
   Vercel's Project Settings > Environment Variables and redeploy. */
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not configured yet on the server.' });
    return;
  }
  const history = Array.isArray(req.body && req.body.history) ? req.body.history : [];
  if (!history.length) {
    res.status(400).json({ error: 'No message provided.' });
    return;
  }

  const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
  const contents = history.slice(-20).map(m => ({
    role: m && m.role === 'user' ? 'user' : 'model',
    parts: [{ text: String((m && m.text) || '').slice(0, 8000) }]
  }));

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          systemInstruction: {
            parts: [{ text: 'You are the LAVA Assistant, a friendly, concise helper embedded in LAVA Automation\'s internal VA tracker tool. Keep answers short and to the point unless asked for detail.' }]
          }
        })
      }
    );
    const data = await r.json();
    if (!r.ok) {
      const message = (data && data.error && data.error.message) || ('Gemini API error (' + r.status + ')');
      res.status(r.status).json({ error: message });
      return;
    }
    const reply = (data && data.candidates && data.candidates[0] && data.candidates[0].content &&
      data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text) || '(no response)';
    res.status(200).json({ reply });
  } catch (e) {
    res.status(500).json({ error: 'Failed to reach the Gemini API.' });
  }
};
