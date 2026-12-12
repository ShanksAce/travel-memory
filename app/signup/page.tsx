import AuthPage, { type AuthPageProps } from '../signin/auth-page';

export const dynamic = 'force-dynamic';

export default function SignUpPage({ searchParams }: AuthPageProps) {
    return <AuthPage mode="register" searchParams={searchParams}/>;
}
