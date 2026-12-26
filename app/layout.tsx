import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import "./palette.css";
import "./gallery.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { LanguageProvider } from "./language-provider";
import { languageCookie, selectedLanguage, translate } from "../lib/language";
import { cookies } from "next/headers";
import { selectedTheme } from "../lib/appearance";
export async function generateMetadata(): Promise<Metadata> {
    const language = selectedLanguage((await cookies()).get(languageCookie)?.value);
    return { title: translate(language, "行旅錄｜記所行，藏所感"), description: translate(language, "在地圖上記下足跡，在字裡行間重溫旅途，也為下一次出發留一頁。"), icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" } };
}
export default async function RootLayout({ children }: { children: React.ReactNode }) {
    const store = await cookies();
    const theme = selectedTheme(store.get('travel_theme')?.value);
    const motion = store.get('travel_motion')?.value === 'reduce' ? 'reduce' : 'full';
    const language = selectedLanguage(store.get(languageCookie)?.value);
    return <html lang={language} data-theme={theme} data-motion={motion}><body><LanguageProvider initialLanguage={language}>{children}</LanguageProvider></body></html>;
}
