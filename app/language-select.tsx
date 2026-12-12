'use client';

import { languages, selectedLanguage } from '../lib/language';
import { useLanguage } from './language-provider';

export default function LanguageSelect({ map = false, compact = false }: { map?: boolean; compact?: boolean }) {
    const { language, setLanguage, t } = useLanguage();
    const label = t(map ? '介面與地圖語言' : '介面語言');
    const select = <select aria-label={compact ? label : undefined} value={language}
        onChange={event => setLanguage?.(selectedLanguage(event.target.value))}>
        {languages.map(option => <option key={option.id} value={option.id} lang={option.id}>{option.name}</option>)}
    </select>;
    return compact ? select : <label className="field">{label}{select}</label>;
}
