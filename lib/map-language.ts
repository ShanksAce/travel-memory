import type { ExpressionSpecification, StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import type { Language } from './language';

const names: Record<Language, string[]> = {
    'zh-Hant': ['name:zh-Hant', 'name:zh-TW', 'name:zh'],
    'zh-Hans': ['name:zh-Hans', 'name:zh-CN', 'name:zh'],
    en: ['name:en', 'name_en'],
    ja: ['name:ja'],
    ko: ['name:ko'],
};

// Liberty's shield filters compare ref_length even on roads without a route number.
function isShieldFilter(filter: SymbolLayerSpecification['filter']): filter is ExpressionSpecification {
    return Array.isArray(filter) && filter[0] === 'all' && filter.some(condition => {
        if (!Array.isArray(condition) || condition[0] !== '<=' || typeof condition[2] !== 'number') return false;
        const field = condition[1];
        return Array.isArray(field) && field.length === 2 && field[0] === 'get' && field[1] === 'ref_length';
    });
}

export function localizeBasemap(style: StyleSpecification, language: Language): StyleSpecification {
    const fields = [...names[language], 'name', 'name:latin'];
    const label: ExpressionSpecification = ['coalesce', ...fields.map((key): ExpressionSpecification => ['get', key]), ''];
    return {
        ...style,
        layers: style.layers.map(layer => {
            if (layer.type !== 'symbol') return layer;
            if (layer['source-layer'] === 'transportation_name' && isShieldFilter(layer.filter)) {
                // "all" short-circuits before MapLibre tries to compare a missing or invalid length.
                const filter: ExpressionSpecification = ['all', ['==', ['typeof', ['get', 'ref_length']], 'number'], layer.filter];
                return { ...layer, filter };
            }
            if (!layer.layout) return layer;
            const field = layer.layout['text-field'];
            if (!field || !/(?:\{|")name(?=[:_}"])/.test(JSON.stringify(field))) return layer;
            return { ...layer, layout: { ...layer.layout, 'text-field': label } };
        }),
    };
}
