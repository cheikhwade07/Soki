'use client';

import { useActionState } from 'react';
import { ArrowRightIcon } from '@heroicons/react/20/solid';
import { startGuestDemo } from '@/app/lib/action';

export default function GuestDemoButton({ className }: { className?: string }) {
  const [errorMessage, formAction, isPending] = useActionState(
      startGuestDemo,
      undefined,
  );

  return (
      <form action={formAction} className="flex flex-col items-start gap-2">
        <button
            type="submit"
            disabled={isPending}
            className={
              className ??
              'inline-flex items-center justify-center gap-3 rounded-xl bg-blue-600 px-6 py-3 text-sm font-medium text-white shadow-[0_18px_40px_rgba(37,99,235,0.26)] transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60'
            }
        >
          <span>{isPending ? 'Setting up your demo...' : 'Try the demo'}</span>
          {!isPending && <ArrowRightIcon className="w-4" />}
        </button>
        <p className="text-xs text-slate-600">
          No sign-up. A temporary account with sample decks, ready to review.
        </p>
        {errorMessage && (
            <p className="text-sm text-red-600" role="status" aria-live="polite">
              {errorMessage}
            </p>
        )}
      </form>
  );
}
