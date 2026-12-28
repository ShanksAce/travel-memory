import TravelApp from './travel-app';
import { getCurrentUser } from '../lib/auth';
export const dynamic = 'force-dynamic';
export default async function Home() { const user = await getCurrentUser(); return <TravelApp key={user?.userId} user={user ? { name: user.fullName || '旅行者', userId:user.userId, email: user.email } : null}/>; }
