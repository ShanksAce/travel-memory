'use client';

import { Component, Suspense, useLayoutEffect, useRef, type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useLanguage } from './language-provider';

type Feedback = { onDismiss?: () => void };

function FeatureStatus({failed, onDismiss}: Feedback & {failed:boolean}) {
    const {t}=useLanguage();
    const dialog=useRef<HTMLDialogElement>(null);
    useLayoutEffect(()=>{
        if (dialog.current && !dialog.current.open) dialog.current.showModal();
    },[]);
    const status = failed ? <div role="alert" className="error-banner">
        {t('載入失敗，請重新載入。')}
        <button type="button" onClick={()=>window.location.reload()}>{t('重新載入')}</button>
    </div> : <div role="status" className="row">
        <LoaderCircle className="spin" aria-hidden size={18}/>
        {onDismiss && t('正在載入範本…')}
    </div>;

    // The itinerary form already has a dialog. A preview needs its own until it loads.
    if (!onDismiss) return status;
    return <dialog className="form-dialog small-dialog" aria-label={t('探索旅行範本')}
        ref={dialog} onCancel={onDismiss}>
        {status}
        <div className="dialog-footer">
            <button type="button" className="button" onClick={onDismiss}>{t('關閉')}</button>
        </div>
    </dialog>;
}

// A failed optional chunk must not unmount the journal. Keep the entire form
// together so a pending place search cannot submit without its saved coordinates.
export default class FeatureBoundary extends Component<Feedback & {children:ReactNode}> {
    state = {failed:false};
    static getDerivedStateFromError() { return {failed:true}; }
    render() {
        const status=<FeatureStatus failed={this.state.failed} onDismiss={this.props.onDismiss}/>;
        if (this.state.failed) return status;
        return <Suspense fallback={status}>{this.props.children}</Suspense>;
    }
}
