// Business words the speech recogniser should listen for, with how people say them in Kannada.
//
// These never replace what a customer said. When a sentence sounds close to one of them, the voice engine compares
// both versions with the sound itself (voice-engine/vocabulary.py), and the agent asks "did you say …?".
// kind: service and place can fill a CRM field after the customer says yes; other words only help understanding.
const list = (kind, text) => text.trim().split("\n").map((line) => {
  const [name, spoken] = line.split("=").map((x) => x.trim());
  return { kind, name, say: spoken.split("/").map((x) => x.trim()) };
});
export const VOCABULARY = [
  ...list("business", `
    Priority Ads Agency = ಪ್ರಿಯಾರಿಟಿ ಆಡ್ಸ್ ಏಜೆನ್ಸಿ / ಪ್ರಯಾರಿಟಿ ಆಡ್ಸ್ ಏಜೆನ್ಸಿ`),
  ...list("service", `
    Facebook Ads = ಫೇಸ್ಬುಕ್ ಆಡ್ಸ್
    Instagram Ads = ಇನ್ಸ್ಟಾಗ್ರಾಮ್ ಆಡ್ಸ್ / ಇನ್ಸ್ಟಾಗ್ರಾಮ್ ಆ್ಯಡ್ಸ್
    Meta Ads = ಮೆಟಾ ಆಡ್ಸ್
    Google Ads = ಗೂಗಲ್ ಆಡ್ಸ್
    YouTube Ads = ಯೂಟ್ಯೂಬ್ ಆಡ್ಸ್
    Website development = ವೆಬ್ಸೈಟ್ ಡೆವಲಪ್ಮೆಂಟ್
    Website design = ವೆಬ್ಸೈಟ್ ಡಿಸೈನ್
    CRM = ಸಿ ಆರ್ ಎಂ
    ERP = ಇ ಆರ್ ಪಿ / ಈ ಆರ್ ಪಿ
    Lead generation = ಲೀಡ್ ಜನರೇಷನ್
    SEO = ಎಸ್ ಇ ಓ / ಎಸ್ ಇ ಒ
    Digital marketing = ಡಿಜಿಟಲ್ ಮಾರ್ಕೆಟಿಂಗ್
    Social media marketing = ಸೋಶಿಯಲ್ ಮೀಡಿಯಾ ಮಾರ್ಕೆಟಿಂಗ್
    Logo design = ಲೋಗೋ ಡಿಸೈನ್`),
  ...list("place", `
    Jayanagar = ಜಯನಗರ
    Vijayanagar = ವಿಜಯನಗರ
    Rajajinagar = ರಾಜಾಜಿನಗರ
    JP Nagar = ಜೆ ಪಿ ನಗರ
    Indiranagar = ಇಂದಿರಾನಗರ
    Malleshwaram = ಮಲ್ಲೇಶ್ವರ / ಮಲ್ಲೇಶ್ವರಂ
    Koramangala = ಕೋರಮಂಗಲ
    Yelahanka = ಯಲಹಂಕ
    Hebbal = ಹೆಬ್ಬಾಳ / ಹೆಬ್ಬಾಳ್
    Whitefield = ವೈಟ್ಫೀಲ್ಡ್
    Marathahalli = ಮಾರತಹಳ್ಳಿ / ಮಾರತ್ ಹಳ್ಳಿ / ಮಾರಥಳ್ಳಿ
    Electronic City = ಎಲೆಕ್ಟ್ರಾನಿಕ್ ಸಿಟಿ
    Banashankari = ಬನಶಂಕರಿ
    Basavanagudi = ಬಸವನಗುಡಿ
    BTM Layout = ಬಿ ಟಿ ಎಂ ಲೇಔಟ್
    HSR Layout = ಎಚ್ ಎಸ್ ಆರ್ ಲೇಔಟ್
    Bommanahalli = ಬೊಮ್ಮನಹಳ್ಳಿ
    Kengeri = ಕೆಂಗೇರಿ
    Yeshwanthpur = ಯಶವಂತಪುರ
    Peenya = ಪೀಣ್ಯ
    RT Nagar = ಆರ್ ಟಿ ನಗರ
    KR Puram = ಕೆ ಆರ್ ಪುರಂ / ಕೆ ಆರ್ ಪುರ
    Bellandur = ಬೆಳ್ಳಂದೂರು
    Sarjapur = ಸರ್ಜಾಪುರ
    Nagarbhavi = ನಾಗರಭಾವಿ
    Hosakote = ಹೊಸಕೋಟೆ
    Devanahalli = ದೇವನಹಳ್ಳಿ
    Doddaballapur = ದೊಡ್ಡಬಳ್ಳಾಪುರ
    Nelamangala = ನೆಲಮಂಗಲ
    Bengaluru = ಬೆಂಗಳೂರು
    Mysuru = ಮೈಸೂರು
    Tumakuru = ತುಮಕೂರು
    Mandya = ಮಂಡ್ಯ
    Hassan = ಹಾಸನ
    Shivamogga = ಶಿವಮೊಗ್ಗ
    Davanagere = ದಾವಣಗೆರೆ
    Hubballi = ಹುಬ್ಬಳ್ಳಿ
    Belagavi = ಬೆಳಗಾವಿ
    Mangaluru = ಮಂಗಳೂರು`),
];
const kannada = /[\u0c80-\u0cff]/;
/**
 * The words for one agent: the standard list, then its own. An own entry is "Name = ಕನ್ನಡ ಉಚ್ಚಾರ", or a word already in
 * Kannada letters. A word in English letters alone cannot be listened for and only guides spelling.
 */
export function vocabularyFor(terms = "", names = []) {
  const own = [...String(terms).split(/[,\n]/), ...names].map((x) => x.trim()).filter(Boolean).flatMap((x) => {
    const [name, spoken] = x.split("=").map((y) => y.trim()), say = (spoken || name).split("/").map((y) => y.trim()).filter((y) => kannada.test(y) && y.length > 2 && y.length <= 60);
    return say.length ? [{ kind: "own", name: name.slice(0, 60), say: say.slice(0, 4) }] : [];
  });
  return [...VOCABULARY, ...own.filter((o) => !VOCABULARY.some((v) => v.name.toLowerCase() === o.name.toLowerCase()))].slice(0, 200);
}
