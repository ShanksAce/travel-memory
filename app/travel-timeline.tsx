'use client';
import Image from 'next/image';
import { useLanguage } from './language-provider';
import { useState } from 'react';
import { daysBetween, type Data, type Photo, type Trip } from '../lib/model';
import type { GuestPhoto } from '../lib/guest';
import { footprintLabel } from '../lib/footprints';
import { timelineDays } from '../lib/timeline';
import styles from './travel-timeline.module.css';

function hasMemory(day: ReturnType<typeof timelineDays>[number]) {
    return Boolean(day.photos.length || day.places.length || day.diaries.length || day.itinerary.length);
}

export default function TravelTimeline({ data, trip, onPhoto, onAddDiary }: {
    data: Data; trip: Trip; onPhoto: (photo: Photo) => void; onAddDiary: (date: string) => void;
}) {
    const { t } = useLanguage();
    const [filledOnly, setFilledOnly] = useState(false);
    const days = timelineDays(data, trip).filter(day => !filledOnly || hasMemory(day));
    return <section className="memory-timeline">
        <div className="toolbar">
            <div>
                <h2>{t("旅行時間軸")}</h2>
            </div>
            <label className={styles.filter}>
                <input type="checkbox" checked={filledOnly} onChange={e => setFilledOnly(e.target.checked)}/> {t("只看有紀錄的日子")} </label>
        </div>
        {!days.length && <p className="empty-state">{t("這趟旅行還沒有紀錄。")}</p>}
        {days.map(day => <article className="memory-day panel" key={day.date}>
            <header className="section-heading">
                <div>
                    <span className="eyebrow">{day.outside ? t("旅行日期範圍外") : t("第 {day} 天", { day: daysBetween(trip.start_date, day.date) + 1 })}</span>
                    <h3><time dateTime={day.date}>{day.date}</time></h3>
                </div>
                {!day.outside && <button type="button" className="text-button" onClick={() => onAddDiary(day.date)}>{t("＋ 寫下這一天")}</button>}
            </header>
            {day.itinerary.length > 0 && <section>
                <h4>{t("行程規劃")}</h4>
                <ol className={styles.schedule}>
                    {day.itinerary.map(item => <li key={item.id}>
                        <span className={styles.scheduleTime}>{item.time || t("時間未定")}</span>
                        <span className={styles.stop}>{item.title}{item.note && <span className="muted"> — {item.note}</span>}</span>
                    </li>)}
                </ol>
            </section>}
            {day.places.length > 0 && <section>
                <h4>{t("留下的足跡")}</h4>
                <div className="place-chips">{day.places.map(place => <span className="pill" key={place.id}>{footprintLabel(place)}</span>)}</div>
            </section>}
            {day.photos.length > 0 && <section>
                <h4>{t("{count} 張照片", { count: day.photos.length })}</h4>
                <div className="photo-grid">
                    {day.photos.map(photo => <button type="button" className="photo-card" key={photo.id} onClick={() => onPhoto(photo)}>
                        <Image unoptimized width={320} height={210} loading="lazy" src={(photo as GuestPhoto).local_url || '/api/photos/' + photo.id} alt=""/>
                        <span className={styles.caption}>{photo.caption || photo.filename}{photo.city && <small>{photo.city === "待確認地點" ? t(photo.city) : photo.city}</small>}</span>
                    </button>)}
                </div>
            </section>}
            {day.diaries.length > 0 && <section>
                <h4>{t("當天的心情")}</h4>
                {day.diaries.map(diary => <div className={`memory-diary ${styles.diary}`} key={diary.id}>
                    <span className="pill">{t(diary.mood)}</span>
                    <h5>{diary.title}</h5>
                    <p>{diary.body}</p>
                </div>)}
            </section>}
            {!hasMemory(day) && <p className="muted">{t("這一頁還空著。")}</p>}
        </article>)}
    </section>;
}
