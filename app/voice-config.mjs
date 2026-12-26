// AI Voice definitions shared by the web app and the backend.
// Nothing here is secret and nothing here decides access: the server enforces every rule.

export const MAIN_WORKSPACE = "main";
export const workspaceOf = (record) => record?.workspace || MAIN_WORKSPACE;

/** Voice permissions, configurable per role in CRM Studio and enforced by server/access.mjs. */
export const VOICE_PERMISSIONS = [
  ["view", "Open AI Voice and see calls"],
  ["agentsEdit", "Create and edit agents"],
  ["agentsTest", "Test agents"],
  ["agentsPublish", "Publish, restore and archive agents"],
  ["knowledge", "Manage the knowledge base"],
  ["callsPlace", "Queue and cancel calls"],
  ["campaigns", "Create and run campaigns"],
  ["consent", "Record consent and do-not-call"],
  ["transcripts", "Read transcripts and summaries"],
  ["recordings", "Listen to recordings"],
  ["recordingsManage", "Upload, download and delete recordings"],
  ["reports", "View and export analytics"],
  ["billing", "View usage and invoices"],
  ["billingManage", "Edit invoices and payments"],
  ["settings", "Manage providers, numbers and workspace settings"],
];
export const voicePermissionKeys = VOICE_PERMISSIONS.map(([k]) => k);
const permit = (...allowed) => Object.fromEntries(voicePermissionKeys.map((k) => [k, allowed.includes(k)]));
const everything = () => permit(...voicePermissionKeys);
const roleDefaults = {
  Owner: everything,
  "Business Admin": everything,
  "Business Owner": everything,
  Manager: () => ({ ...everything(), settings: false, billingManage: false }),
  "Team Leader": () => permit("view", "agentsTest", "callsPlace", "campaigns", "consent", "transcripts", "recordings", "reports"),
  "Sales Executive": () => permit("view", "callsPlace", "consent", "transcripts"),
  Sales: () => permit("view", "callsPlace", "consent", "transcripts"),
  Telecaller: () => permit("view", "callsPlace", "consent"),
  Accounts: () => permit("view", "reports", "billing", "billingManage"),
  Client: () => permit("view", "reports", "billing"),
};
/** Least privilege: roles that are not listed get no voice access until it is configured. */
export const defaultVoiceFlags = (role) => (roleDefaults[role] || permit)();
export function normalizeVoiceFlags(raw, role) {
  if (role === "Owner") return everything();
  if (!raw || typeof raw !== "object") return defaultVoiceFlags(role);
  const out = Object.fromEntries(voicePermissionKeys.map((k) => [k, raw[k] === true]));
  return out.view ? out : permit();
}

export const LANGUAGES = ["Kannada", "Kannada-English", "English", "Hindi", "Telugu", "Tamil", "Malayalam", "Marathi"];
export const LANGUAGE_CODES = { Kannada: "kn", "Kannada-English": "kn", English: "en", Hindi: "hi", Telugu: "te", Tamil: "ta", Malayalam: "ml", Marathi: "mr" };

/**
 * Fixed lines spoken by the built-in dialogue engine and by the fictional customer in simulations.
 * {agent} and {business} are replaced. Wording other than English needs review by a native speaker
 * before live use; the workspace language check records that review.
 */
/** Said before a greeting that does not already say it, and only when the call really is recorded. */
export const NOTICES = {
  English: { ai: "You are speaking with an AI assistant.", recorded: "This call is recorded, as you agreed." },
  Kannada: { ai: "ನಾನು AI ಸಹಾಯಕಿ, ಮನುಷ್ಯ ಅಲ್ಲ.", recorded: "ನೀವು ಒಪ್ಪಿರುವಂತೆ ಈ ಕರೆ ರೆಕಾರ್ಡ್ ಆಗುತ್ತಿದೆ." },
  "Kannada-English": { ai: "ನಾನು AI assistant.", recorded: "ನೀವು ಒಪ್ಪಿರೋ ಹಾಗೆ ಈ call record ಆಗ್ತಿದೆ." },
  Hindi: { ai: "मैं एक एआई सहायक हूँ।", recorded: "आपकी सहमति के अनुसार यह कॉल रिकॉर्ड की जा रही है।" },
  Telugu: { ai: "నేను AI అసిస్టెంట్‌ని.", recorded: "మీరు అంగీకరించినట్లు ఈ కాల్ రికార్డ్ అవుతోంది." },
  Tamil: { ai: "நான் AI உதவியாளர்.", recorded: "நீங்கள் ஒப்புக்கொண்டபடி இந்த அழைப்பு பதிவு செய்யப்படுகிறது." },
  Malayalam: { ai: "ഞാൻ AI അസിസ്റ്റന്റ് ആണ്.", recorded: "നിങ്ങൾ സമ്മതിച്ചതുപോലെ ഈ കോൾ റെക്കോർഡ് ചെയ്യുന്നുണ്ട്." },
  Marathi: { ai: "मी एआय सहाय्यक आहे.", recorded: "तुम्ही संमती दिल्याप्रमाणे हा कॉल रेकॉर्ड होत आहे." },
};
export const LINES = {
  English: {
    greeting: "Hi, I’m {agent}, the AI assistant at {business}. Is now a good time to talk about your enquiry?",
    closing: "Thanks for your time. Have a good day.",
    more: "Is there anything else you would like to know?",
    ask: "What are you looking for?",
    callback: "Sure. I’ll note a callback request. When should we call you?",
    callbackOk: "Noted. Our team will call you back.",
    book: "I’ll request that time. Our team will confirm the slot.",
    bookAsk: "Which day and time would suit you?",
    dayAsk: "Which day would suit you?",
    timeAsk: "What time would suit you?",
    stop: "Understood. We will not call you again.",
    human: "I’ll ask a team member to speak with you.",
    unsure: "I don’t want to give you wrong information. A team member will confirm this for you.",
    passOn: "Thanks. I’ll pass your enquiry to the team.",
    hold: "Sure, take your time.",
    amPm: "Is that in the morning or in the evening?",
    budgetAsk: "Shall I note {amount} rupees as your budget?",
    budgetAbout: "So your budget is about {amount} rupees?",
    phoneAsk: "Your number is {phone}, is that right?",
    phoneAgain: "I did not catch the whole number. Could you say all ten digits slowly?",
    nameAsk: "Is your name {name}?",
    termAsk: "Did you say {term}?",
    whenAsk: "Shall I request {when}?",
    remind: "Hello, this is {agent}, the AI assistant at {business}. I am calling about your appointment with us {when}. Will you be able to come?",
    remindOk: "Thank you. I will tell the team that you are coming.",
    remindChange: "No problem. I will tell the team. They will contact you about another time.",
    sayAgain: "Sorry. Could you say that once more?",
    stopAsk: "Should we never call you again?",
    payment: "Our team will confirm anything about payment with you. I am not noting it as final.",
    sim: { yes: "Yes, I’d like to know more.", interested: "Yes, I’m interested. Please send the details.", callback: "Could you call me tomorrow at four?", book: "Could we meet tomorrow at 11?", stop: "Please stop calling me.", human: "Could I talk to a person?", answer: "We are planning to start next month." },
  },
  Kannada: {
    greeting: "ನಮಸ್ಕಾರ, ನಾನು {agent}, {business} ಇಂದ ಕರೆ ಮಾಡ್ತಿರೋ AI ಸಹಾಯಕಿ. ನಿಮ್ಮ ವಿಚಾರಣೆ ಬಗ್ಗೆ ಈಗ ಮಾತಾಡಬಹುದಾ?",
    closing: "ನಿಮ್ಮ ಸಮಯಕ್ಕೆ ಧನ್ಯವಾದ. ಶುಭ ದಿನ.",
    more: "ಇನ್ನೇನಾದ್ರೂ ತಿಳ್ಕೋಬೇಕಾ?",
    ask: "ನಿಮಗೆ ಯಾವ ಸೇವೆ ಬೇಕು?",
    callback: "ಸರಿ, ಮತ್ತೆ ಕರೆ ಮಾಡಲು ಬರ್ಕೊಳ್ತೀನಿ. ಯಾವಾಗ ಕರೆ ಮಾಡ್ಲಿ?",
    callbackOk: "ಸರಿ, ನಮ್ಮ ತಂಡದವರು ನಿಮಗೆ ಮತ್ತೆ ಕರೆ ಮಾಡ್ತಾರೆ.",
    book: "ಆ ಸಮಯಕ್ಕೆ ಕೇಳ್ತೀನಿ. ನಮ್ಮ ತಂಡ ಖಚಿತಪಡಿಸುತ್ತದೆ.",
    bookAsk: "ಯಾವ ದಿನ, ಎಷ್ಟು ಗಂಟೆಗೆ ಅನುಕೂಲ ಆಗುತ್ತೆ?",
    dayAsk: "ಯಾವ ದಿನ ಅನುಕೂಲ ಆಗುತ್ತೆ?",
    timeAsk: "ಎಷ್ಟು ಗಂಟೆಗೆ ಅನುಕೂಲ ಆಗುತ್ತೆ?",
    stop: "ಸರಿ, ಇನ್ನು ನಿಮಗೆ ಕರೆ ಮಾಡುವುದಿಲ್ಲ.",
    human: "ಖಂಡಿತ, ನಮ್ಮ ತಂಡದವರಿಗೆ ತಿಳಿಸುತ್ತೇನೆ.",
    unsure: "ತಪ್ಪು ಮಾಹಿತಿ ಕೊಡೋದು ಬೇಡ. ನಮ್ಮ ತಂಡದವರು ಇದನ್ನ ಖಚಿತಪಡಿಸ್ತಾರೆ.",
    passOn: "ಧನ್ಯವಾದ, ನಮ್ಮ ತಂಡಕ್ಕೆ ನಿಮ್ಮ ವಿಚಾರಣೆ ತಿಳಿಸುತ್ತೇನೆ.",
    hold: "ಸರಿ, ಪರವಾಗಿಲ್ಲ. ನಾನು ಕಾಯ್ತೀನಿ.",
    amPm: "ಬೆಳಿಗ್ಗೆನಾ, ಸಂಜೆನಾ?",
    budgetAsk: "ನಿಮ್ಮ ಬಜೆಟ್ {amount} ರೂಪಾಯಿ ಅಂತ ತಿಳ್ಕೊಳ್ಳಲಾ?",
    budgetAbout: "ನಿಮ್ಮ ಬಜೆಟ್ ಸುಮಾರು {amount} ರೂಪಾಯಿ ಅಲ್ವಾ?",
    phoneAsk: "ನಿಮ್ಮ ನಂಬರ್ {phone} ಅಲ್ವಾ?",
    phoneAgain: "ನಂಬರ್ ಪೂರ್ತಿ ಕೇಳಿಸಲಿಲ್ಲ. ಹತ್ತು ಅಂಕಿ ನಿಧಾನವಾಗಿ ಹೇಳ್ತೀರಾ?",
    nameAsk: "ನಿಮ್ಮ ಹೆಸರು {name} ಅಲ್ವಾ?",
    termAsk: "{term} ಅಂತ ಹೇಳಿದ್ರಾ?",
    whenAsk: "{when} ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಕೇಳ್ಲಾ?",
    remind: "ನಮಸ್ಕಾರ, ನಾನು {business} ಇಂದ {agent}, AI ಸಹಾಯಕಿ. {when} ನಮ್ಮ ಜೊತೆ ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಇದೆ. ನಿಮಗೆ ಬರೋಕೆ ಆಗುತ್ತಾ?",
    remindOk: "ಧನ್ಯವಾದ. ನೀವು ಬರ್ತೀರಾ ಅಂತ ತಂಡಕ್ಕೆ ತಿಳಿಸ್ತೀನಿ.",
    remindChange: "ಪರವಾಗಿಲ್ಲ. ತಂಡಕ್ಕೆ ತಿಳಿಸ್ತೀನಿ. ಬೇರೆ ಸಮಯದ ಬಗ್ಗೆ ಅವರು ನಿಮ್ಮನ್ನ ಸಂಪರ್ಕಿಸ್ತಾರೆ.",
    sayAgain: "ಕ್ಷಮಿಸಿ, ಇನ್ನೊಂದ್ ಸಲ ಹೇಳ್ತೀರಾ?",
    stopAsk: "ಇನ್ನು ಮುಂದೆ ನಿಮಗೆ ಕರೆ ಮಾಡೋದೇ ಬೇಡ್ವಾ?",
    payment: "ಪೇಮೆಂಟ್ ವಿಷಯ ನಮ್ಮ ತಂಡದವರು ನಿಮ್ಮ ಹತ್ರ ಮಾತಾಡಿ ಖಚಿತಪಡಿಸ್ತಾರೆ.",
    sim: { yes: "ಹೌದು, ಸ್ವಲ್ಪ ಮಾಹಿತಿ ಬೇಕಿತ್ತು.", interested: "ಹೌದು, ಆಸಕ್ತಿ ಇದೆ. ವಿವರ ಕಳಿಸಿ.", callback: "ನಾಳೆ ಸಂಜೆ ನಾಲ್ಕಕ್ಕೆ ಕರೆ ಮಾಡ್ತೀರಾ?", book: "ನಾಳೆ ಬೆಳಗ್ಗೆ ಹನ್ನೊಂದು ಗಂಟೆಗೆ ಭೇಟಿಯಾಗಬಹುದಾ?", stop: "ಇನ್ನು ನನಗೆ ಕರೆ ಮಾಡಬೇಡಿ.", human: "ನಿಮ್ಮ ತಂಡದವರ ಜೊತೆ ಮಾತಾಡಬಹುದಾ?", answer: "ಮುಂದಿನ ತಿಂಗಳು ಶುರು ಮಾಡ್ಬೇಕು ಅಂತಿದೀವಿ." },
  },
  "Kannada-English": {
    greeting: "ನಮಸ್ಕಾರ, ನಾನು {agent}, {business} ಇಂದ AI assistant. ನಿಮ್ಮ enquiry ಬಗ್ಗೆ ಈಗ ಒಂದ್ ನಿಮಿಷ ಮಾತಾಡಬಹುದಾ?",
    closing: "Thank you, ನಿಮ್ಮ time ಕೊಟ್ಟಿದ್ದಕ್ಕೆ. Have a good day.",
    more: "ಇನ್ನೇನಾದ್ರೂ details ಬೇಕಾ?",
    ask: "ನಿಮಗೆ ಯಾವ service ಬೇಕಿತ್ತು?",
    callback: "Sure, callback note ಮಾಡ್ಕೊಳ್ತೀನಿ. ಯಾವ time ಗೆ call ಮಾಡ್ಲಿ?",
    callbackOk: "Ok, ನಮ್ಮ team ಇಂದ ನಿಮಗೆ call ಬರುತ್ತೆ.",
    book: "ಆ slot ಗೆ request ಹಾಕ್ತೀನಿ. ನಮ್ಮ team confirm ಮಾಡುತ್ತೆ.",
    bookAsk: "ಯಾವ ದಿನ, ಯಾವ time ನಿಮಗೆ ok?",
    dayAsk: "ಯಾವ ದಿನ ನಿಮಗೆ ok?",
    timeAsk: "ಯಾವ time ನಿಮಗೆ ok?",
    stop: "Ok, ಇನ್ನು ನಿಮಗೆ call ಮಾಡಲ್ಲ.",
    human: "Sure, ನಮ್ಮ team member ಗೆ ಹೇಳ್ತೀನಿ.",
    unsure: "Wrong information ಕೊಡೋದು ಬೇಡ. ನಮ್ಮ team ಇದನ್ನ confirm ಮಾಡ್ತಾರೆ.",
    passOn: "Thanks, ನಿಮ್ಮ enquiry ನಮ್ಮ team ಗೆ pass ಮಾಡ್ತೀನಿ.",
    hold: "Sure, ಪರವಾಗಿಲ್ಲ. ನಾನು wait ಮಾಡ್ತೀನಿ.",
    amPm: "ಬೆಳಿಗ್ಗೆನಾ, ಸಂಜೆನಾ?",
    budgetAsk: "ನಿಮ್ಮ budget {amount} ರೂಪಾಯಿ ಅಂತ ತಿಳ್ಕೊಳ್ಳಲಾ?",
    budgetAbout: "ನಿಮ್ಮ budget ಸುಮಾರು {amount} ರೂಪಾಯಿ ಅಲ್ವಾ?",
    phoneAsk: "ನಿಮ್ಮ number {phone} ಅಲ್ವಾ?",
    phoneAgain: "Number ಪೂರ್ತಿ ಕೇಳಿಸಲಿಲ್ಲ. ಹತ್ತು digits ನಿಧಾನವಾಗಿ ಹೇಳ್ತೀರಾ?",
    nameAsk: "ನಿಮ್ಮ ಹೆಸರು {name} ಅಲ್ವಾ?",
    termAsk: "{term} ಅಂತ ಹೇಳಿದ್ರಾ?",
    whenAsk: "{when} appointment request ಮಾಡ್ಲಾ?",
    remind: "ನಮಸ್ಕಾರ, ನಾನು {business} ಇಂದ {agent}, AI assistant. {when} ನಮ್ಮ ಜೊತೆ ನಿಮ್ಮ appointment ಇದೆ. ನಿಮಗೆ ಬರೋಕೆ ಆಗುತ್ತಾ?",
    remindOk: "Thank you. ನೀವು ಬರ್ತೀರಾ ಅಂತ team ಗೆ ಹೇಳ್ತೀನಿ.",
    remindChange: "ಪರವಾಗಿಲ್ಲ. Team ಗೆ ಹೇಳ್ತೀನಿ. ಬೇರೆ time ಬಗ್ಗೆ ಅವರು ನಿಮ್ಮನ್ನ contact ಮಾಡ್ತಾರೆ.",
    sayAgain: "Sorry, ಇನ್ನೊಂದ್ ಸಲ ಹೇಳ್ತೀರಾ?",
    stopAsk: "ಇನ್ನು ಮುಂದೆ ನಿಮಗೆ call ಮಾಡೋದೇ ಬೇಡ್ವಾ?",
    payment: "Payment ವಿಷಯ ನಮ್ಮ team ನಿಮ್ಮ ಹತ್ರ ಮಾತಾಡಿ confirm ಮಾಡ್ತಾರೆ.",
    sim: { yes: "ಹೌದು, ಸ್ವಲ್ಪ details ಬೇಕಿತ್ತು.", interested: "ಹೌದು, interest ಇದೆ. Details ಕಳಿಸಿ.", callback: "ನಾಳೆ ನಾಲ್ಕ್ ಗಂಟೆಗೆ call ಮಾಡ್ತೀರಾ?", book: "ನಾಳೆ 11 ಗಂಟೆಗೆ meet ಆಗಬಹುದಾ?", stop: "ಇನ್ನು ನನಗೆ call ಮಾಡಬೇಡಿ.", human: "ನಿಮ್ಮ team ಅವರ ಜೊತೆ ಮಾತಾಡಬಹುದಾ?", answer: "Next month start ಮಾಡ್ಬೇಕು ಅಂತ plan ಇದೆ." },
  },
  Hindi: {
    greeting: "नमस्ते, मैं {business} की एआई सहायक {agent} हूँ। क्या आपकी पूछताछ के बारे में अभी बात कर सकते हैं?",
    closing: "आपके समय के लिए धन्यवाद। आपका दिन शुभ हो।",
    more: "क्या आप कुछ और जानना चाहेंगे?",
    ask: "आपको कौन सी सेवा चाहिए?",
    callback: "जी, मैं कॉल बैक नोट कर रही हूँ। किस समय कॉल करें?",
    callbackOk: "जी, हमारी टीम आपको कॉल करेगी।",
    book: "मैं उस समय के लिए अनुरोध दर्ज कर रही हूँ। हमारी टीम पुष्टि करेगी।",
    bookAsk: "आपके लिए कौन सा दिन और समय ठीक रहेगा?",
    dayAsk: "आपके लिए कौन सा दिन ठीक रहेगा?",
    timeAsk: "आपके लिए कौन सा समय ठीक रहेगा?",
    stop: "जी, आपको दोबारा कॉल नहीं किया जाएगा।",
    human: "मैं टीम को आपसे संपर्क करने को कहूँगी।",
    unsure: "मैं गलत जानकारी नहीं देना चाहती। हमारी टीम इसकी पुष्टि करेगी।",
    passOn: "धन्यवाद, हमारी टीम आपसे संपर्क करेगी।",
    hold: "ठीक है, मैं रुकती हूँ।",
    amPm: "सुबह या शाम?",
    budgetAsk: "क्या आपका बजट {amount} रुपये है?",
    budgetAbout: "आपका बजट लगभग {amount} रुपये है?",
    phoneAsk: "आपका नंबर {phone} है?",
    phoneAgain: "पूरा नंबर सुनाई नहीं दिया। दसों अंक धीरे से बताएँगे?",
    nameAsk: "आपका नाम {name} है?",
    termAsk: "क्या आपने {term} कहा?",
    whenAsk: "क्या {when} के लिए अनुरोध करूँ?",
    remind: "नमस्ते, मैं {business} से {agent}, एआई सहायक बोल रही हूँ। {when} हमारे साथ आपका अपॉइंटमेंट है। क्या आप आ पाएँगे?",
    remindOk: "धन्यवाद। मैं टीम को बता दूँगी कि आप आ रहे हैं।",
    remindChange: "कोई बात नहीं। मैं टीम को बता दूँगी। वे दूसरे समय के लिए आपसे संपर्क करेंगे।",
    sayAgain: "माफ़ कीजिए, एक बार फिर बताएँगे?",
    stopAsk: "क्या आगे से आपको कभी कॉल न करें?",
    payment: "पेमेंट के बारे में हमारी टीम आपसे बात करके पक्का करेगी।",
    sim: { yes: "हाँ, मुझे जानकारी चाहिए।", interested: "हाँ, कृपया जानकारी भेजिए।", callback: "कल शाम चार बजे कॉल कर सकते हैं?", book: "क्या कल सुबह ग्यारह बजे मिल सकते हैं?", stop: "मुझे दोबारा कॉल मत कीजिए।", human: "क्या किसी व्यक्ति से बात हो सकती है?", answer: "हम अगले महीने शुरू करना चाहते हैं।" },
  },
  Telugu: {
    greeting: "నమస్కారం, నేను {agent}, {business} నుంచి AI అసిస్టెంట్‌ని. మీ ఎంక్వైరీ గురించి ఇప్పుడు మాట్లాడవచ్చా?",
    closing: "మీ సమయానికి ధన్యవాదాలు.",
    more: "ఇంకేమైనా తెలుసుకోవాలా?",
    ask: "మీకు ఏ సర్వీస్ కావాలి?",
    callback: "సరే, మళ్ళీ కాల్ చేయమని నోట్ చేస్తాను. ఎప్పుడు కాల్ చేయాలి?",
    callbackOk: "సరే, మా టీమ్ మీకు కాల్ చేస్తుంది.",
    book: "ఆ సమయానికి రిక్వెస్ట్ పెడతాను. మా టీమ్ కన్ఫర్మ్ చేస్తుంది.",
    bookAsk: "మీకు ఏ రోజు, ఏ సమయం వీలవుతుంది?",
    dayAsk: "మీకు ఏ రోజు వీలవుతుంది?",
    timeAsk: "మీకు ఏ సమయం వీలవుతుంది?",
    stop: "సరే, ఇకపై మీకు కాల్ చేయము.",
    human: "తప్పకుండా, మా టీమ్ సభ్యులకు చెప్తాను.",
    unsure: "తప్పు సమాచారం ఇవ్వకూడదు. మా టీమ్ దీన్ని కన్ఫర్మ్ చేస్తుంది.",
    passOn: "ధన్యవాదాలు, మీ ఎంక్వైరీని మా టీమ్‌కి తెలియజేస్తాను.",
    hold: "సరే, పర్వాలేదు. నేను వేచి ఉంటాను.",
    amPm: "ఉదయమా, సాయంత్రమా?",
    budgetAsk: "మీ బడ్జెట్ {amount} రూపాయలు అనుకోవచ్చా?",
    sim: { yes: "అవును, వివరాలు కావాలి.", interested: "అవును, ఆసక్తి ఉంది. వివరాలు పంపండి.", callback: "రేపు నాలుగు గంటలకు కాల్ చేస్తారా?", book: "రేపు 11 గంటలకు కలవవచ్చా?", stop: "ఇకపై నాకు కాల్ చేయకండి.", human: "మీ టీమ్ వాళ్ళతో మాట్లాడవచ్చా?", answer: "వచ్చే నెల మొదలుపెట్టాలని అనుకుంటున్నాం." },
  },
  Tamil: {
    greeting: "வணக்கம், நான் {agent}, {business} நிறுவனத்தின் AI உதவியாளர். உங்கள் விசாரணை பற்றி இப்போது பேசலாமா?",
    closing: "உங்கள் நேரத்திற்கு நன்றி.",
    more: "வேறு ஏதாவது தெரிந்துகொள்ள வேண்டுமா?",
    ask: "உங்களுக்கு எந்த சேவை வேண்டும்?",
    callback: "சரி, மீண்டும் அழைக்க குறித்துக்கொள்கிறேன். எப்போது அழைக்கலாம்?",
    callbackOk: "சரி, எங்கள் குழு உங்களை அழைக்கும்.",
    book: "அந்த நேரத்திற்கு கோரிக்கை பதிவு செய்கிறேன். எங்கள் குழு உறுதி செய்யும்.",
    bookAsk: "உங்களுக்கு எந்த நாள், எந்த நேரம் வசதி?",
    dayAsk: "உங்களுக்கு எந்த நாள் வசதி?",
    timeAsk: "உங்களுக்கு எந்த நேரம் வசதி?",
    stop: "சரி, இனி உங்களை அழைக்க மாட்டோம்.",
    human: "நிச்சயமாக, எங்கள் குழுவினரிடம் சொல்கிறேன்.",
    unsure: "தவறான தகவல் தர விரும்பவில்லை. எங்கள் குழு இதை உறுதி செய்யும்.",
    passOn: "நன்றி, உங்கள் விசாரணையை எங்கள் குழுவிடம் தெரிவிக்கிறேன்.",
    hold: "சரி, பரவாயில்லை. நான் காத்திருக்கிறேன்.",
    amPm: "காலையா, மாலையா?",
    budgetAsk: "உங்கள் பட்ஜெட் {amount} ரூபாய் என்று எடுத்துக்கொள்ளலாமா?",
    sim: { yes: "ஆமாம், விவரங்கள் வேண்டும்.", interested: "ஆமாம், ஆர்வம் இருக்கிறது. விவரங்களை அனுப்புங்கள்.", callback: "நாளை நான்கு மணிக்கு அழைக்க முடியுமா?", book: "நாளை 11 மணிக்கு சந்திக்கலாமா?", stop: "இனி என்னை அழைக்காதீர்கள்.", human: "உங்கள் குழுவினரிடம் பேச முடியுமா?", answer: "அடுத்த மாதம் தொடங்க திட்டமிட்டுள்ளோம்." },
  },
  Malayalam: {
    greeting: "നമസ്കാരം, ഞാൻ {agent}, {business} ന്റെ AI അസിസ്റ്റന്റ്. നിങ്ങളുടെ അന്വേഷണത്തെക്കുറിച്ച് ഇപ്പോൾ സംസാരിക്കാമോ?",
    closing: "നിങ്ങളുടെ സമയത്തിന് നന്ദി.",
    more: "മറ്റെന്തെങ്കിലും അറിയാനുണ്ടോ?",
    ask: "നിങ്ങൾക്ക് ഏത് സേവനമാണ് വേണ്ടത്?",
    callback: "ശരി, തിരികെ വിളിക്കാൻ കുറിച്ചുവെക്കാം. എപ്പോൾ വിളിക്കണം?",
    callbackOk: "ശരി, ഞങ്ങളുടെ ടീം നിങ്ങളെ വിളിക്കും.",
    book: "ആ സമയത്തിന് അഭ്യർത്ഥന നൽകാം. ഞങ്ങളുടെ ടീം സ്ഥിരീകരിക്കും.",
    bookAsk: "ഏത് ദിവസം, ഏത് സമയമാണ് സൗകര്യം?",
    dayAsk: "ഏത് ദിവസമാണ് സൗകര്യം?",
    timeAsk: "ഏത് സമയമാണ് സൗകര്യം?",
    stop: "ശരി, ഇനി നിങ്ങളെ വിളിക്കില്ല.",
    human: "തീർച്ചയായും, ഞങ്ങളുടെ ടീമിനെ അറിയിക്കാം.",
    unsure: "തെറ്റായ വിവരം തരാൻ ആഗ്രഹിക്കുന്നില്ല. ഞങ്ങളുടെ ടീം ഇത് സ്ഥിരീകരിക്കും.",
    passOn: "നന്ദി, നിങ്ങളുടെ അന്വേഷണം ടീമിനെ അറിയിക്കാം.",
    hold: "ശരി, കുഴപ്പമില്ല. ഞാൻ കാത്തിരിക്കാം.",
    amPm: "രാവിലെയാണോ, വൈകുന്നേരമാണോ?",
    budgetAsk: "നിങ്ങളുടെ ബജറ്റ് {amount} രൂപ എന്ന് കരുതട്ടെ?",
    sim: { yes: "അതെ, വിവരങ്ങൾ വേണം.", interested: "അതെ, താൽപ്പര്യമുണ്ട്. വിവരങ്ങൾ അയയ്ക്കൂ.", callback: "നാളെ നാല് മണിക്ക് വിളിക്കാമോ?", book: "നാളെ 11 മണിക്ക് കാണാമോ?", stop: "ഇനി എന്നെ വിളിക്കരുത്.", human: "നിങ്ങളുടെ ടീമിലെ ആരോടെങ്കിലും സംസാരിക്കാമോ?", answer: "അടുത്ത മാസം തുടങ്ങാനാണ് പദ്ധതി." },
  },
  Marathi: {
    greeting: "नमस्कार, मी {business} ची एआय सहाय्यक {agent} बोलत आहे. तुमच्या चौकशीबद्दल आता बोलू शकतो का?",
    closing: "तुमच्या वेळेबद्दल धन्यवाद.",
    more: "आणखी काही जाणून घ्यायचे आहे का?",
    ask: "तुम्हाला कोणती सेवा हवी आहे?",
    callback: "ठीक आहे, पुन्हा कॉल करण्यासाठी नोंद करते. कधी कॉल करू?",
    callbackOk: "ठीक आहे, आमची टीम तुम्हाला कॉल करेल.",
    book: "त्या वेळेसाठी विनंती नोंदवते. आमची टीम निश्चित करेल.",
    bookAsk: "तुम्हाला कोणता दिवस आणि वेळ सोयीची आहे?",
    dayAsk: "तुम्हाला कोणता दिवस सोयीचा आहे?",
    timeAsk: "तुम्हाला कोणती वेळ सोयीची आहे?",
    stop: "ठीक आहे, तुम्हाला पुन्हा कॉल केला जाणार नाही.",
    human: "नक्की, आमच्या टीमला सांगते.",
    unsure: "मला चुकीची माहिती द्यायची नाही. आमची टीम याची खात्री करेल.",
    passOn: "धन्यवाद, तुमची चौकशी टीमला कळवते.",
    hold: "ठीक आहे, मी थांबते.",
    amPm: "सकाळी की संध्याकाळी?",
    budgetAsk: "तुमचे बजेट {amount} रुपये आहे असे समजू का?",
    sim: { yes: "हो, मला माहिती हवी आहे.", interested: "हो, मला रस आहे. माहिती पाठवा.", callback: "उद्या चार वाजता कॉल कराल का?", book: "उद्या 11 वाजता भेटू शकतो का?", stop: "मला पुन्हा कॉल करू नका.", human: "तुमच्या टीममधील कोणाशी बोलता येईल का?", answer: "पुढच्या महिन्यात सुरू करायचे आहे." },
  },
};

export const PERSONAS = [
  ["interested", "Interested lead"],
  ["callback", "Asks for a callback"],
  ["book", "Requests an appointment"],
  ["human", "Asks for a person"],
  ["no_answer", "Does not answer"],
  ["stop", "Opts out"],
];

export const OUTCOMES = {
  qualified: "Qualified",
  appointment: "Appointment requested",
  attending: "Coming to the appointment",
  callback: "Callback requested",
  handoff: "Human requested",
  opted_out: "Opted out",
  not_interested: "Not interested",
  enquiry: "Enquiry noted",
  no_answer: "No answer",
  incomplete: "Ended early",
  skipped: "Skipped",
};
export const CALL_STATUS = {
  placing: "Placing", ringing: "Ringing", in_progress: "In progress", completed: "Completed", no_answer: "No answer",
  busy: "Busy", failed: "Failed", cancelled: "Cancelled", unknown: "Check with provider",
};
export const activeStatuses = ["placing", "ringing", "in_progress", "unknown"];

/** Lead fields an agent may be allowed to fill in. Anything else is out of reach for every agent. */
export const AGENT_FIELDS = [["service", "Service"], ["company", "Company"], ["city", "City"], ["email", "Email"]];
export const AGENT_TOOLS = [
  ["book_appointment", "Request an appointment"],
  ["schedule_callback", "Schedule a callback"],
  ["transfer_human", "Hand over to a person"],
  ["update_lead", "Fill in permitted lead fields"],
  ["read_lead", "Read this customer’s name, service, city and stage"],
  ["read_history", "Read notes from earlier AI calls"],
  ["save_requirements", "Save what the customer needs"],
  ["qualify", "Mark a customer as qualified"],
  ["update_status", "Mark as contacted or not interested"],
  ["create_task", "Create follow-up tasks"],
];

export function defaultAgentConfig(business = "Your business") {
  return {
    business: { name: business, about: "", services: "", pricing: "" },
    role: "AI assistant",
    instructions: "Be brief, polite and factual. Ask one question at a time.",
    opening: {},
    closing: {},
    languages: ["English", "Kannada", "Kannada-English"],
    defaultLanguage: "Kannada-English",
    voice: { name: "", speed: 1, tone: "Warm" },
    speech: { terms: "", expressions: "" },
    rules: ["Say you are an AI assistant if asked.", "Never promise a discount, price or date that is not in the knowledge base."],
    questions: [
      { key: "need", text: "", field: "service", required: true },
      { key: "timing", text: "When are you planning to start?", field: "", required: false },
    ],
    objections: [{ when: "too expensive", reply: "I understand. A team member can go through the options with you." }],
    tools: ["book_appointment", "schedule_callback", "transfer_human", "save_requirements"],
    fields: ["service"],
    transfer: { to: "", phone: "", note: "" },
    appointment: { minutes: 30 },
    memory: { enabled: true, calls: 3 },
    limits: { minutes: 5, turns: 20, silenceSeconds: 12 },
    hours: { days: [1, 2, 3, 4, 5, 6], from: "10:00", to: "18:00" },
    retry: { max: 1, gapMinutes: 60 },
    qualifyScore: 50,
  };
}

/** Ready-made agents. A template never contains prices: those come from the owner's knowledge base. */
export const AGENT_TEMPLATES = [["", "Blank agent"], ["kavya", "Kavya, lead qualification in Kannada and English"]];
export function kavyaAgent() {
  const base = defaultAgentConfig("Priority Ads Agency");
  return {
    name: "Kavya",
    purpose: "Priority Ads Agency AI Lead Qualification Agent",
    config: {
      ...base,
      role: "AI lead qualification assistant",
      business: { ...base.business, about: "Priority Ads Agency is a marketing agency." },
      instructions: [
        "Understand what the customer's business does and what marketing help they want, then save it.",
        "Ask short follow-up questions only for what is still missing: the service, their city, their budget and when they want to start.",
        "When they are clearly interested and you have saved what they need, qualify them and offer a follow-up from the team.",
        "If you do not know something, say the team will confirm it. Never guess.",
      ].join(" "),
      opening: {
        Kannada: "ನಮಸ್ಕಾರ, ನಾನು ಕಾವ್ಯ, Priority Ads Agency ಇಂದ AI ಸಹಾಯಕಿ. ನಿಮ್ಮ ವಿಚಾರಣೆ ಬಗ್ಗೆ ಒಂದು ನಿಮಿಷ ಮಾತಾಡಬಹುದಾ?",
        "Kannada-English": "ನಮಸ್ಕಾರ, ನಾನು ಕಾವ್ಯ, Priority Ads Agency ಇಂದ AI assistant. ನಿಮ್ಮ enquiry ಬಗ್ಗೆ ಒಂದ್ ನಿಮಿಷ ಮಾತಾಡಬಹುದಾ?",
        English: "Hi, I’m Kavya, the AI assistant at Priority Ads Agency. Is now a good time to talk about your enquiry?",
      },
      languages: ["Kannada", "Kannada-English", "English"],
      defaultLanguage: "Kannada-English",
      voice: { name: "", speed: 1, tone: "Friendly, professional and concise" },
      speech: { terms: "Priority Ads Agency, Bengaluru, Instagram, Facebook, Google Ads, leads, website, budget, follow-up", expressions: "ಹೌದು, ಸರಿ, ಖಂಡಿತ, ಅರ್ಥ ಆಯ್ತು" },
      rules: [
        "Say you are an AI assistant if asked.",
        "Never state a price, offer or timeline that is not in the knowledge base.",
        "Never guarantee leads, sales or other results.",
        "Never say an appointment is confirmed. The team confirms it.",
      ],
      questions: [
        { key: "need", text: "", field: "service", required: true },
        { key: "city", text: "ನಿಮ್ಮ business ಯಾವ area ಅಲ್ಲಿದೆ?", field: "city", required: false },
        { key: "budget", text: "ತಿಂಗಳಿಗೆ ಎಷ್ಟು budget ಇಟ್ಟಿದ್ದೀರಾ?", field: "", required: false },
        { key: "timing", text: "ಯಾವಾಗ start ಮಾಡಬೇಕು ಅಂದ್ಕೊಂಡಿದ್ದೀರಾ?", field: "", required: false },
      ],
      objections: [{ when: "too expensive", reply: "ಅರ್ಥ ಆಯ್ತು. ನಿಮ್ಮ budget ಗೆ ಸರಿಯಾದ options ಬಗ್ಗೆ ನಮ್ಮ team ಮಾತಾಡ್ತಾರೆ." }],
      tools: ["book_appointment", "schedule_callback", "transfer_human", "update_lead", "read_lead", "read_history", "save_requirements", "qualify", "update_status", "create_task"],
      fields: ["service", "company", "city"],
    },
  };
}
export const SESSION_STATES = { off: "Not configured", connecting: "Connecting", listening: "Listening", processing: "Processing", speaking: "Speaking", interrupted: "Interrupted", reconnecting: "Reconnecting", failed: "Failed", ended: "Ended" };
export const AI_KINDS = { stt: "Speech recognition", llm: "Language model", tts: "Speech output", embedding: "Knowledge search" };

/** Events that can put an AI call in the queue. Each one is switched on separately. */
export const AUTO_TRIGGERS = {
  new_lead: { label: "New lead added in the CRM", note: "A person adds a lead by hand. Imported lists never start calls; use a campaign for those." },
  meta_lead: { label: "Meta lead received", note: "A Facebook or Instagram lead form sends a lead through a Meta lead source." },
  website: { label: "Website enquiry received", note: "A website lead source sends an enquiry, from a new or an existing customer." },
  follow_up: { label: "Follow-up becomes due", note: "A follow-up reaches its time and was marked for the AI." },
  appointment_callback: { label: "Customer asked for a callback", note: "In an earlier AI call the customer asked to be called again, at the time they gave." },
  appointment_reminder: { label: "Appointment reminder", note: "Before an appointment that a person confirmed. The customer is asked whether they are coming." },
  campaign: { label: "Calling campaign started", note: "Real calls of a campaign that a person has started. Simulated campaigns do not need this." },
  missed_call: { label: "Missed call", note: "A missed incoming call is logged, or a customer rings while no agent can answer." },
};
export const TASK_TRIGGERS = ["follow_up", "appointment_callback"];
/** A first try this late after its event is dropped: people do not expect it any more. */
export const AUTO_EXPIRY_DAYS = 3;
export const defaultAuto = () => ({
  enabled: false,
  paused: false, // Calls stay in their place and go on after "Continue".
  restHours: 12,
  triggers: Object.fromEntries(Object.keys(AUTO_TRIGGERS).map((k) => [k, k === "campaign" ? { enabled: false } : { enabled: false, agent: "", mode: "simulation", delayMinutes: ["appointment_callback", "appointment_reminder"].includes(k) ? 0 : 2, retries: 1, gapMinutes: 60, dailyLimit: 50, ...(k === "follow_up" ? { everyTask: false } : k === "appointment_reminder" ? { leadMinutes: 1440 } : {}) }])),
});
export const defaultWorkspaceSettings = () => ({
  enabled: true,
  branding: { name: "", accent: "" },
  limits: { agents: 10, dailyCalls: 200, concurrentCalls: 2, monthlySpendMinor: 0, aiDailyMinor: 0, aiMonthlyMinor: 0 },
  callTypes: { outbound: true, inbound: true },
  languages: Object.fromEntries(LANGUAGES.map((l) => [l, { enabled: true, tested: false, evidence: "", by: "", at: null }])),
  providers: { telephony: "", stt: "", llm: "", tts: "", embedding: "" },
  // Used only when the first choice cannot run, and only connections the owner picked here.
  aiFallbacks: { stt: "", llm: "", tts: "" },
  ai: { external: true, playground: true },
  fallbacks: [],
  allowedTypes: null,
  live: { enabled: false, approvedBy: "", approvedAt: null, testPhone: "", compliance: { registration: false, callerId: false, consent: false, hours: false }, note: "" },
  auto: defaultAuto(),
  hours: { from: "10:00", to: "19:00" },
  recording: { enabled: false, retentionDays: 90, transcriptDays: 180, transcribe: false },
  crm: { qualifiedStage: "Qualified", contactedStage: "Contacted", assignTo: "", followUpMinutes: 60, assignment: { mode: "auto", team: "", matchLanguage: true, matchService: true } },
  inbound: { defaultAgent: "", unanswered: "message" },
  billing: { plan: "Internal", license: "internal", monthlyMinor: 0, includedMinutes: 0, overageMinor: 0 },
});
