// Languages offered by the job seeker AI assistant. `prompts` follow the order of QUICK_PROMPTS.
export const QUICK_PROMPTS = ['Find jobs that match my skills', 'Show foreign jobs in Germany', 'Find government exam opportunities', 'Help me prepare for an interview'];

export const LANGUAGES = [
  { id: 'en', label: 'English', speech: 'en-IN', greet: name => `Hi ${name}! Ask me to find jobs, check which roles match your skills, or help prepare for an interview.`, prompts: QUICK_PROMPTS },
  { id: 'ta', label: 'தமிழ் (Tamil)', speech: 'ta-IN', greet: name => `வணக்கம் ${name}! வேலை தேட, உங்கள் திறன்களுக்கு ஏற்ற பணிகளை அறிய, அல்லது நேர்காணலுக்குத் தயாராக என்னிடம் கேளுங்கள்.`, prompts: ['என் திறன்களுக்கு ஏற்ற வேலைகளைக் காட்டு', 'ஜெர்மனியில் உள்ள வெளிநாட்டு வேலைகளைக் காட்டு', 'அரசுத் தேர்வு வாய்ப்புகளைக் காட்டு', 'நேர்காணலுக்குத் தயாராக உதவு'] },
  { id: 'tanglish', label: 'Tanglish', speech: 'en-IN', greet: name => `Vanakkam ${name}! Job theda, unga skills-ku yetha role paaka, illa interview-ku ready aaga enna venumnaalum kelunga.`, prompts: ['En skills-ku yetha jobs kaattu', 'Germany-la irukura foreign jobs kaattu', 'Government exam opportunities kaattu', 'Interview-ku ready aaga help pannu'] },
  { id: 'hi', label: 'हिन्दी (Hindi)', speech: 'hi-IN', greet: name => `नमस्ते ${name}! नौकरी खोजने, अपने कौशल से मेल खाते पद देखने या इंटरव्यू की तैयारी के लिए मुझसे पूछिए।`, prompts: ['मेरे कौशल से मेल खाती नौकरियाँ दिखाओ', 'जर्मनी की विदेशी नौकरियाँ दिखाओ', 'सरकारी परीक्षा के अवसर दिखाओ', 'इंटरव्यू की तैयारी में मदद करो'] },
  { id: 'te', label: 'తెలుగు (Telugu)', speech: 'te-IN', greet: name => `నమస్కారం ${name}! ఉద్యోగాలు వెతకడానికి, మీ నైపుణ్యాలకు సరిపడే పాత్రలు చూడటానికి లేదా ఇంటర్వ్యూకి సిద్ధం కావడానికి నన్ను అడగండి.`, prompts: ['నా నైపుణ్యాలకు సరిపడే ఉద్యోగాలు చూపించు', 'జర్మనీలోని విదేశీ ఉద్యోగాలు చూపించు', 'ప్రభుత్వ పరీక్ష అవకాశాలు చూపించు', 'ఇంటర్వ్యూకి సిద్ధం కావడానికి సహాయం చేయి'] },
  { id: 'ml', label: 'മലയാളം (Malayalam)', speech: 'ml-IN', greet: name => `നമസ്കാരം ${name}! ജോലി കണ്ടെത്താനും നിങ്ങളുടെ കഴിവുകൾക്ക് ചേരുന്ന തസ്തികകൾ അറിയാനും അഭിമുഖത്തിന് തയ്യാറെടുക്കാനും എന്നോട് ചോദിക്കൂ.`, prompts: ['എന്റെ കഴിവുകൾക്ക് ചേരുന്ന ജോലികൾ കാണിക്കൂ', 'ജർമ്മനിയിലെ വിദേശ ജോലികൾ കാണിക്കൂ', 'സർക്കാർ പരീക്ഷാ അവസരങ്ങൾ കാണിക്കൂ', 'അഭിമുഖത്തിന് തയ്യാറെടുക്കാൻ സഹായിക്കൂ'] },
  { id: 'kn', label: 'ಕನ್ನಡ (Kannada)', speech: 'kn-IN', greet: name => `ನಮಸ್ಕಾರ ${name}! ಉದ್ಯೋಗ ಹುಡುಕಲು, ನಿಮ್ಮ ಕೌಶಲಗಳಿಗೆ ಹೊಂದುವ ಹುದ್ದೆಗಳನ್ನು ನೋಡಲು ಅಥವಾ ಸಂದರ್ಶನಕ್ಕೆ ಸಿದ್ಧರಾಗಲು ನನ್ನನ್ನು ಕೇಳಿ.`, prompts: ['ನನ್ನ ಕೌಶಲಗಳಿಗೆ ಹೊಂದುವ ಉದ್ಯೋಗಗಳನ್ನು ತೋರಿಸಿ', 'ಜರ್ಮನಿಯ ವಿದೇಶಿ ಉದ್ಯೋಗಗಳನ್ನು ತೋರಿಸಿ', 'ಸರ್ಕಾರಿ ಪರೀಕ್ಷೆಯ ಅವಕಾಶಗಳನ್ನು ತೋರಿಸಿ', 'ಸಂದರ್ಶನಕ್ಕೆ ಸಿದ್ಧರಾಗಲು ಸಹಾಯ ಮಾಡಿ'] },
];

const KEY = 'theadal.assistant.language';

export const findLanguage = id => LANGUAGES.find(item => item.id === id) || LANGUAGES[0];

export function savedLanguage() {
  try { return findLanguage(localStorage.getItem(KEY)).id; } catch { return 'en'; }
}

export function saveLanguage(id) {
  try { localStorage.setItem(KEY, id); } catch { /* Storage may be blocked. */ }
}

// The job search on the server reads English, so send the English wording of a translated quick prompt too.
export function searchHint(question) {
  for (const { prompts } of LANGUAGES) {
    const index = prompts.indexOf(question);
    if (index >= 0) return QUICK_PROMPTS[index];
  }
  return '';
}
