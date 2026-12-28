import TravelApp from '../../travel-app';
import { getCurrentUser } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

export default async function TokyoDemo({ searchParams }: {
    searchParams: Promise<{ presentation?: string | string[] }>;
}) {
    const { presentation } = await searchParams;
    const user = await getCurrentUser();
    return <TravelApp key={user?.userId} user={user ? {name:user.fullName || '旅行者', userId:user.userId, email:user.email} : null}
        initialPreview={presentation === 'seoul' ? 'seoul-presentation' : 'standard'}/>;
}
