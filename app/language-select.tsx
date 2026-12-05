'use client';

import { languages, selectedLanguage } from '../lib/language';
import { useLanguage } from './language-provider';

export default function LanguageSelect({ map = false }: { map?: boolean }) {
    const { language, setLanguage, t } = useLanguage();
    return <label className="field">
        {t(map ? '介面與地圖語言' : '介面語言')}
        <select value={language} onChange={event => setLanguage?.(selectedLanguage(event.target.value))}>
            {languages.map(option => <option key={option.id} value={option.id} lang={option.id}>{option.name}</option>)}
        </select>
    </label>;
}
