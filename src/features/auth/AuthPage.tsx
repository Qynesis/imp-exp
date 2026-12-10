/**
 * Sign-in for the company's real accounts (exin-be, POST /api/v1/login).
 *
 * There is no self sign-up and no demo company: the Superadmin and admins create every account
 * and set its password. Anyone who forgot theirs gets a 6-digit code by email (Forgot password).
 */
import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { LangSwitch } from '@/components/LangSwitch'
import { POWERED_BY } from '@/config/brand'
import { errorMessage, useSession } from '@/core/backend'
import { useForgotPasswordMutation, useLoginMutation, useResetPasswordMutation } from '@/core/backend/endpoints/auth.api'
import { Icon, useForm, type IconName } from '@/ui'
import { ImageStack } from '@/features/landing/Solutions'
import '@fontsource-variable/plus-jakarta-sans'
import '@/features/landing/landing.css'

/** Shown beside the form: what the books cover, in a few words each. */
const POINTS: [IconName, string][] = [
  ['ship', 'Imports, exports, LC and customs'], ['building', 'Warehouses with confirmed receiving'],
  ['factory', 'Factory orders and production'], ['receipt', 'Dealer sales, dues and delivery'],
  ['trend', 'Business insights and charts'],
]

const PHOTOS = [
  { src: 'warehouse-racks.jpg', alt: 'High racks of boxed stock in a warehouse' },
  { src: 'port-aerial.jpg', alt: 'Cranes and cars at a port' },
  { src: 'garments-floor.jpg', alt: 'Workers sewing at a factory' },
  { src: 'shelves-aerial.jpg', alt: 'Rows of stocked shelves' },
  { src: 'forklift-store.jpg', alt: 'Reach truck between pallets of goods' },
]

type Mode = 'signin' | 'forgot' | 'reset'
type Bound = { className: string; value: string; onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void }

function Alert({ tone = 'error', children }: { tone?: 'error' | 'info'; children: ReactNode }) {
  return (
    <div className={`px-auth-alert${tone === 'info' ? ' info' : ''}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={tone === 'error' ? 'alert' : 'check'} size={18} />
      <span>{children}</span>
    </div>
  )
}

function PasswordInput({ bound, show, setShow, autoComplete, placeholder }: { bound: Bound; show: boolean; setShow: (v: boolean) => void; autoComplete: string; placeholder: string }) {
  return (
    <span className="px-input-wrap">
      <input {...bound} type={show ? 'text' : 'password'} autoComplete={autoComplete} placeholder={placeholder} />
      <button type="button" className="px-input-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
    </span>
  )
}

export default function AuthPage() {
  const { reason } = useSession()
  const [mode, setMode] = useState<Mode>('signin')
  const [v, set, bind] = useForm({ login: '', password: '', code: '', next: '', remember: true })
  const [show, setShow] = useState(false)
  const [info, setInfo] = useState('')
  const [err, setErr] = useState('')

  const [login, loginState] = useLoginMutation()
  const [forgot, forgotState] = useForgotPasswordMutation()
  const [reset, resetState] = useResetPasswordMutation()
  const busy = loginState.isLoading || forgotState.isLoading || resetState.isLoading

  const switchTo = (m: Mode) => {
    setMode(m)
    setErr('')
    if (m === 'signin') setInfo('')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr('')
    const who = v.login.trim()
    if (!who) return setErr('Enter your email or phone number.')
    try {
      if (mode === 'signin') {
        if (!v.password) return setErr('Enter your password.')
        // on success the session store switches the app to the workspace by itself
        await login({ login: who, password: v.password, remember: v.remember }).unwrap()
      } else if (mode === 'forgot') {
        const r = await forgot({ login: who }).unwrap()
        setInfo(r.message)
        setMode('reset')
      } else {
        if (!/^\d{6}$/.test(v.code.trim())) return setErr('Enter the 6-digit code from the email.')
        if (v.next.length < 8) return setErr('The new password needs at least 8 characters.')
        const r = await reset({ login: who, code: v.code.trim(), password: v.next }).unwrap()
        set('password', '')
        set('code', '')
        set('next', '')
        setMode('signin')
        setInfo(r.message || 'Password changed. Sign in with the new password.')
      }
    } catch (ex) {
      setErr(errorMessage(ex))
    }
  }

  const title = mode === 'signin' ? 'Welcome back' : 'Reset your password'
  const sub =
    mode === 'signin' ? 'Sign in with the email or phone number your admin set up for you.'
      : mode === 'forgot' ? 'Enter your email or phone number. We will email a 6-digit code to the address on your account.'
        : 'Enter the code from the email and choose a new password.'

  return (
    <div className="px px-auth">
      <header className="px-auth-top">
        <a className="px-brand" href="#/" aria-label="Star Bangla Trading home"><img className="px-logo" src="/media/starbangla-logo.webp" alt="Star Bangla Trading" width={96} height={49} /></a>
        <div className="px-auth-top-right">
          <LangSwitch />
          <a className="px-link" href="#/">← Back to home</a>
        </div>
      </header>

      <main className="px-auth-main">
        <form className="px-auth-form" onSubmit={(e) => void submit(e)} noValidate>
          <h1>{title}</h1>
          <p className="px-auth-sub">{sub}</p>

          {mode === 'signin' && reason && !err && <Alert>{reason}</Alert>}
          {info && <Alert tone="info">{info}</Alert>}
          {err && <Alert>{err}</Alert>}

          <div className="px-auth-fields" key={mode}>
            <label className="px-input">
              <span>Email or phone</span>
              <input {...bind('login')} type="text" inputMode="email" autoComplete="username" placeholder="you@company.com or 01XXXXXXXXX" readOnly={mode === 'reset'} />
            </label>

            {mode === 'signin' && (
              <>
                <label className="px-input">
                  <span>Password</span>
                  <PasswordInput bound={bind('password')} show={show} setShow={setShow} autoComplete="current-password" placeholder="Your password" />
                </label>
                <div className="px-auth-row">
                  <label className="px-auth-check"><input type="checkbox" checked={v.remember} onChange={(e) => set('remember', e.target.checked)} /> Keep me signed in</label>
                  <button type="button" className="px-auth-linkbtn" onClick={() => switchTo('forgot')}>Forgot password?</button>
                </div>
              </>
            )}

            {mode === 'reset' && (
              <>
                <label className="px-input">
                  <span>6-digit code</span>
                  <input {...bind('code')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" />
                </label>
                <label className="px-input">
                  <span>New password <small>at least 8 characters</small></span>
                  <PasswordInput bound={bind('next')} show={show} setShow={setShow} autoComplete="new-password" placeholder="Choose a new password" />
                </label>
              </>
            )}
          </div>

          <button type="submit" className="px-btn px-auth-submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'forgot' ? 'Email me a code' : 'Set new password'}
            {!busy && <Icon name="arrowRight" size={18} />}
          </button>

          <p className="px-auth-alt">
            {mode === 'signin'
              ? <>No account? Ask your company’s admin to create one for you.</>
              : <>Remembered it? <button type="button" onClick={() => switchTo('signin')}>Back to sign in</button>
                {mode === 'reset' && <> · <button type="button" onClick={() => switchTo('forgot')}>Send a new code</button></>}</>}
          </p>
        </form>

        <aside className="px-auth-media" aria-label="About Star Bangla Trading">
          <ImageStack images={PHOTOS} label="Photos from warehouses, ports, factories and shops" every={4000} />
          <div className="px-auth-media-card">
            <b>Import, export, factory and distribution, in one set of books.</b>
            <ul>{POINTS.map(([icon, t]) => <li key={t}><span className="px-feature-icon sm"><Icon name={icon} size={16} /></span>{t}</li>)}</ul>
            <small>Powered by {POWERED_BY}</small>
          </div>
        </aside>
      </main>
    </div>
  )
}
