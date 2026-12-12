import { messages } from './messages.ts';

export const languages = [
    { id: 'zh-Hant', name: '繁體中文' },
    { id: 'zh-Hans', name: '简体中文' },
    { id: 'en', name: 'English' },
    { id: 'ja', name: '日本語' },
    { id: 'ko', name: '한국어' },
] as const;

export type Language = typeof languages[number]['id'];
export const languageCookie = 'travel_language';

export function selectedLanguage(value?: string): Language {
    return languages.find(language => language.id === value)?.id ?? 'zh-Hant';
}

const columns = { 'zh-Hans': 0, en: 1, ja: 2, ko: 3 } as const;

export function translate(language: Language, message: string, args: Record<string, string | number> = {}): string {
    const entry = language === 'zh-Hant' || !Object.hasOwn(messages, message)
        ? message : messages[message][columns[language]];
    const localized = typeof entry === 'string' ? entry : Number(args.count) === 1 ? entry.one : entry.other;
    return localized.replace(/\{(\w+)\}/g, (token, key: string) => Object.hasOwn(args, key) ? String(args[key]) : token);
}

// Existing photos store a sequence of source labels. Keep the stored values used by photoNeedsReview intact.
export function formatPhotoSource(language: Language, source: string): string {
    if (language === 'zh-Hant') return source;
    return source.split('・').map(part => {
        const nearby = /^GPS 鄰近城市（約 (\d+(?:\.\d+)?) km）$/.exec(part);
        return nearby
            ? translate(language, 'GPS 鄰近城市（約 {km} km）', { km: nearby[1] })
            : translate(language, part);
    }).join(' · ');
}
