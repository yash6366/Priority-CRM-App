export function outline(text) {
  const lines = text
    .split(/\n|(?<=[.?!।])\s+/u)
    .map((t) => t.trim())
    .filter(Boolean);
  const take = (pattern) =>
    lines.find((v) => pattern.test(v))?.slice(0, 400) || "";
  return {
    summary: lines.slice(0, 2).join(" ").slice(0, 500),
    need: take(/need|require|want|looking for|ಬೇಕು|ಬೇಕಾಗಿದೆ|चाहिए/i),
    budget: take(/₹|\bINR\b|\bRs\.?\s*\d|budget|ಬಜೆಟ್|रुपये/i),
    objection: take(
      /expensive|partner|costly|concern|too much|not sure|doubt|clarity|ಜಾಸ್ತಿ|ಪಾರ್ಟ್ನರ್|महंगा/i,
    ),
    commitment: take(
      /will send|will share|’ll share|'ll share|ಕಳಿಸ್ತೀ|send it/i,
    ),
    timing: take(/tomorrow|next week|ನಾಳೆ|ಸಂಜೆ|\d\s*(pm|am)|कल/i),
    nextStep: take(
      /please (send|call)|call (me|back)|follow up|call ಮಾಡಿ|send me/i,
    ).slice(0, 140),
  };
}
