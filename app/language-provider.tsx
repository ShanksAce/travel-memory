'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { languageCookie, translate, type Language } from '../lib/language';

const LanguageContext = createContext<{ language: Language; setLanguage: (value: Language) => void } | null>(null);

export function LanguageProvider({ initialLanguage, children }: { initialLanguage: Language; children: ReactNode }) {
    const [language, setCurrentLanguage] = useState(initialLanguage);
    function setLanguage(value: Language) {
        document.cookie = languageCookie + '=' + value + '; Path=/; Max-Age=31536000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
        document.documentElement.lang = value;
        document.title = translate(value, '行旅錄｜記所行，藏所感');
        setCurrentLanguage(value);
    }
    return <LanguageContext.Provider value={{ language, setLanguage }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
    const context = useContext(LanguageContext);
    const language = context?.language ?? 'zh-Hant';
    const t = useCallback((message: string, args: Record<string, string | number> = {}) => translate(language, message, args), [language]);
    return { ...context, language, t };
}
