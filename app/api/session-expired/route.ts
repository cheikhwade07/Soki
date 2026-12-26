import { redirect } from 'next/navigation';
import { auth, signOut } from '@/auth';
import { getAccountType } from '@/app/lib/guest';

// The dashboard sends people here when their account no longer exists, which
// happens to demo accounts after a day. Pages cannot clear cookies, so a route does.
export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;

  // Never sign out an account that still exists: any site can link to this URL.
  if (userId && (await getAccountType(userId))) {
    redirect('/dashboard');
  }

  await signOut({ redirectTo: '/' });
}
