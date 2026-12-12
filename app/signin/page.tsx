import AuthPage, { type AuthPageProps } from './auth-page';

export const dynamic = 'force-dynamic';

export default function SignInPage({ searchParams }: AuthPageProps) {
    return <AuthPage mode="login" searchParams={searchParams}/>;
}
