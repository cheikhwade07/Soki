import Link from 'next/link';
import { redirect } from 'next/navigation';
import SideNav from '@/app/ui/dashboard/sidenav';
import { auth } from '@/auth';
import { getAccountType } from '@/app/lib/guest';

export default async function Layout({ children }: { children: React.ReactNode }) {
    const session = await auth();
    const accountType = session?.user?.id ? await getAccountType(session.user.id) : null;

    if (!accountType) {
        redirect('/api/session-expired');
    }

    const isGuest = accountType === 'guest';

    return (
        <div className="flex h-screen flex-col bg-[radial-gradient(circle_at_top,rgba(219,234,254,0.95),rgba(239,246,255,0.88)_34%,rgba(248,250,252,1)_72%)] md:flex-row md:overflow-hidden">
            <div className="w-full flex-none md:w-64">
                <SideNav />
            </div>
            <div className="grow p-6 md:overflow-y-auto md:p-10">
                <div className="mx-auto max-w-7xl">
                    {isGuest && (
                        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-5 py-4">
                            <p className="text-sm text-slate-700">
                                <span className="font-medium text-slate-900">You are in the demo.</span>{' '}
                                These decks are sample data in a temporary account that is removed after a day.
                            </p>
                            <Link
                                href="/signup"
                                className="inline-flex items-center rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500"
                            >
                                Create a free account
                            </Link>
                        </div>
                    )}
                    {children}
                </div>
            </div>
        </div>
    );
}
