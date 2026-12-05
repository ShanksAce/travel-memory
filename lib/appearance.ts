export const themes = [
    { id: 'fieldnotes', name: '暖紙綠', colors: ['#faf2ec', '#31563e', '#efe4d7'] },
    { id: 'gallery', name: '展廳白', colors: ['#ffffff', '#f5f5f7', '#0071e3'] },
    { id: 'night', name: '暮夜紫', colors: ['#171b26', '#c1b8ef', '#262d3d'] },
] as const;

export function selectedTheme(saved?: string) {
    if (saved === 'ocean') return 'gallery';
    return themes.find(theme => theme.id === saved)?.id ?? themes[0].id;
}
