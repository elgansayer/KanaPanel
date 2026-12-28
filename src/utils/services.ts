import { msg } from '../i18n/messages';
/** Companies that make voices or translations with the reader's own key. */
export type VoiceService = 'gemini' | 'openai' | 'eleven' | 'azure';
export type TranslationService = 'gemini' | 'openai' | 'claude' | 'openrouter' | 'mistral' | 'deepseek' | 'groq' | 'xai';
/** `server` is the optional key of an AI server at an address the reader enters. */
export type KeyId = VoiceService | TranslationService | 'server';

export interface ServiceInfo {
  label: string;
  /** Where the reader makes a key. */
  keyUrl: string;
  /** What else the key needs. */
  hint?: string;
}

export const SERVICES: Record<Exclude<KeyId, 'server'>, ServiceInfo> = {
  gemini: { label: 'Google Gemini', keyUrl: 'https://aistudio.google.com/apikey' },
  openai: { label: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys' },
  claude: { label: 'Claude (Anthropic)', keyUrl: 'https://platform.claude.com/settings/keys' },
  openrouter: { label: 'OpenRouter', keyUrl: 'https://openrouter.ai/settings/keys', hint: msg('One key for the models of many companies.') },
  mistral: { label: 'Mistral', keyUrl: 'https://console.mistral.ai/api-keys' },
  deepseek: { label: 'DeepSeek', keyUrl: 'https://platform.deepseek.com/api_keys' },
  groq: { label: 'Groq', keyUrl: 'https://console.groq.com/keys' },
  xai: { label: 'xAI (Grok)', keyUrl: 'https://console.x.ai' },
  eleven: {
    label: 'ElevenLabs',
    keyUrl: 'https://elevenlabs.io/app/settings/api-keys',
    hint: msg('The key needs access to Text to Speech and to read Voices.'),
  },
  azure: {
    label: 'Microsoft Azure',
    keyUrl: 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices',
    hint: msg('Make a Speech resource and copy its key and region.'),
  },
};

export const VOICE_SERVICES: VoiceService[] = ['gemini', 'openai', 'eleven', 'azure'];
export const TRANSLATION_SERVICES: TranslationService[] = [
  'gemini',
  'openai',
  'claude',
  'openrouter',
  'mistral',
  'deepseek',
  'groq',
  'xai',
];

/** Services with the OpenAI chat interface, and the small, quick models to start with. */
export const CHAT_SERVICES: Record<Exclude<TranslationService, 'gemini' | 'claude'>, { url: string; prefer: RegExp }> = {
  openai: { url: 'https://api.openai.com/v1', prefer: /^gpt-[\d.]+-mini$/ },
  openrouter: { url: 'https://openrouter.ai/api/v1', prefer: /^openai\/gpt-[\d.]+-mini$/ },
  mistral: { url: 'https://api.mistral.ai/v1', prefer: /^mistral-small-latest$/ },
  deepseek: { url: 'https://api.deepseek.com', prefer: /flash|chat/ },
  groq: { url: 'https://api.groq.com/openai/v1', prefer: /gpt-oss|llama/ },
  xai: { url: 'https://api.x.ai/v1', prefer: /fast|mini/ },
};

export interface Pick {
  id: string;
  label: string;
}

const NOT_FOR_TEXT = /embed|tts|audio|image|whisper|dall-e|moderation|realtime|transcribe|sora|codex|voxtral|ocr|guard|video/i;

/** Models that can translate, the newest first. */
export function textModels(models: Pick[]): Pick[] {
  return models
    .filter((m) => !NOT_FOR_TEXT.test(m.id))
    .sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }));
}
