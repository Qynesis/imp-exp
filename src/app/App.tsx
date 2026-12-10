import { lazy, Suspense } from 'react'
import { retryConnectionNow, useSession } from '@/core/backend'
import { useRoute } from '@/core/router'
import { BrandLoader, UIProvider } from '@/ui'
import { ErrorBoundary } from './ErrorBoundary'
import { Splash } from './Loading'

// sign-in and the workspace are only needed by some visitors, so they load on demand
const AuthPage = lazy(() => import('@/features/auth/AuthPage'))
// the signed-in app: every screen of the app, on the company server's books
const SignedIn = lazy(() => import('./SignedIn'))
// the public landing page carries the animation libraries, so only signed-out visitors download it
const LandingPage = lazy(() => import('@/features/landing/LandingPage'))
const GarmentsPage = lazy(() => import('@/features/landing/GarmentsPage'))

/** Signed out: the landing page, unless the visitor asked for sign-in. Accounts are created by admins, so sign-up opens sign-in too. */
function SignedOut() {
  const [page] = useRoute()
  if (page === 'signin' || page === 'signup') return <AuthPage />
  return page === 'garments' ? <GarmentsPage /> : <LandingPage />
}

/** A remembered session the server could not confirm yet: keep it and keep trying, never sign out for a network problem. */
function Unreachable({ reason }: { reason: string | null }) {
  return (
    <div className="bl-screen">
      <BrandLoader label={`${reason || 'The server cannot be reached right now.'} Retrying by itself…`} />
      <button type="button" className="btn btn-secondary" onClick={retryConnectionNow}>Try now</button>
    </div>
  )
}

function Gate() {
  const { status, reason } = useSession()
  if (status === 'checking') return <Splash text="Signing you in" />
  if (status === 'unreachable') return <Unreachable reason={reason} />
  return <Suspense fallback={<Splash />}>{status === 'signedIn' ? <SignedIn /> : <SignedOut />}</Suspense>
}

/** Sheets, toasts and dialogs belong to one signed-in session: they all close when you sign in or out. */
function SessionUI() {
  const { user } = useSession()
  return (
    <UIProvider key={user?.id ?? 'anonymous'}>
      <Gate />
    </UIProvider>
  )
}

export function App() {
  return (
    <ErrorBoundary>
      <SessionUI />
    </ErrorBoundary>
  )
}
