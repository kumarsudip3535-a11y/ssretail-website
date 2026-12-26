// Short answers to customer questions with Google Gemini (free tier key in GEMINI_API_KEY).
export async function askGemini(env, about, question) {
  if (!env.GEMINI_API_KEY) return '';
  const model = env.GEMINI_MODEL || 'gemini-flash-latest';
  const system = `You are the WhatsApp assistant of this business:\n${about}\n\nRules: reply in the customer's language (Hindi, English or Hinglish), in 1-6 short sentences (a short bullet list is fine for prices or services), friendly and professional. Only use the facts above. Never invent prices, timings or promises that are not in the facts above; if unsure, say the team will call them shortly. Do not ask for payment or personal documents.`;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: String(question).slice(0, 1500) }] }],
        generationConfig: { maxOutputTokens: 350, temperature: 0.4 }
      })
    });
    if (!res.ok) { console.error('gemini', res.status, (await res.text()).slice(0, 200)); return ''; }
    const data = await res.json();
    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    return parts.map((p) => p.text || '').join('').trim();
  } catch (e) { console.error('gemini failed', e); return ''; }
}
