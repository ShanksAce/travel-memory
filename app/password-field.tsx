'use client';

import { useLanguage } from './language-provider';
import { useId, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'type'> & {
    label: string;
    labelAction?: ReactNode;
    className?: string;
};

export default function PasswordField({ id: inputId, label, labelAction, className, ...input }: Props) {
    const { t } = useLanguage();
    const generatedId = useId();
    const id = inputId ?? generatedId;
    const [visible, setVisible] = useState(false);

    return <div className={className}>
        <label htmlFor={id}>{label}</label>
        {labelAction}
        <div className="password-input">
            <input {...input} id={id} type={visible ? 'text' : 'password'} autoCapitalize="none" spellCheck={false}/>
            <button type="button" className="password-toggle" aria-controls={id}
                aria-label={t(visible ? '隱藏{field}' : '顯示{field}', { field: label })} onClick={() => setVisible(value => !value)}>
                {visible ? <EyeOff size={18} aria-hidden/> : <Eye size={18} aria-hidden/>}
            </button>
        </div>
    </div>;
}
