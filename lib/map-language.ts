import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';
import type { Language } from './language';

const names: Record<Language, string[]> = {
    'zh-Hant': ['name:zh-Hant', 'name:zh-TW', 'name:zh'],
    'zh-Hans': ['name:zh-Hans', 'name:zh-CN', 'name:zh'],
    en: ['name:en', 'name_en'],
    ja: ['name:ja'],
    ko: ['name:ko'],
};

export function localizeBasemap(style: StyleSpecification, language: Language): StyleSpecification {
    const fields = [...names[language], 'name', 'name:latin'];
    const label: ExpressionSpecification = ['coalesce', ...fields.map((key): ExpressionSpecification => ['get', key]), ''];
    return {
        ...style,
        layers: style.layers.map(layer => {
            if (layer.type !== 'symbol' || !layer.layout) return layer;
            const field = layer.layout['text-field'];
            if (!field || !/(?:\{|")name(?=[:_}"])/.test(JSON.stringify(field))) return layer;
            return { ...layer, layout: { ...layer.layout, 'text-field': label } };
        }),
    };
}
