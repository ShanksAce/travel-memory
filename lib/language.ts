import * as OpenCC from 'opencc-js/t2cn';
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

const convertToSimplified = OpenCC.Converter({ from: 'twp', to: 'cn' });

export function translate(language: Language, message: string, args: Record<string, string | number> = {}): string {
    const localized = language === 'zh-Hant' ? message
        : language === 'zh-Hans' ? convertToSimplified(message).replaceAll('头贴', '头像').replaceAll('登入', '登录').replaceAll('登出', '退出登录')
        : (Object.hasOwn(messages, message) ? messages[message][language === 'en' ? 0 : language === 'ja' ? 1 : 2] : message);
    return localized.replace(/\{(\w+)\}/g, (token, key: string) => Object.hasOwn(args, key) ? String(args[key]) : token);
}
