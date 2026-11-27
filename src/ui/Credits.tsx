/**
 * Credits and Pro, wherever they are shown.
 *
 * Three pieces: a meter of what is left, the card on the account page,
 * and the dialog that explains the two plans. They all read one piece of
 * state, which the server fills in; none of them count anything.
 */
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { openBilling, resetsWhen } from '@/ai/drafter/account'
import { useAccount } from '@/state/account'
import '@/styles/credits.css'

const fmt = (n: number): string => Math.max(0, Math.round(n)).toLocaleString()

/** What is left, as a bar and a line. Renders nothing until there is something to say. */
export function CreditsMeter({ compact = false }: { compact?: boolean }) {
  const account = useAccount((s) => s.account)
  const refresh = useAccount((s) => s.refresh)
  const openPlans = useAccount((s) => s.openPlans)

  useEffect(() => {
    if (!account) void refresh()
  }, [account, refresh])

  if (!account?.signedIn || account.limit === undefined || account.used === undefined) return null
  const left = Math.max(0, account.limit - account.used)
  const share = account.limit ? left / account.limit : 0
  const low = share <= 0.15

  if (compact) {
    return (
      <button className="cr-chip" data-low={low || undefined} onClick={openPlans} title={`Credits reset ${resetsWhen(account)}`}>
        <i style={{ '--share': share } as React.CSSProperties} />
        {fmt(left)}
      </button>
    )
  }
  return (
    <button className="cr-meter" data-low={low || undefined} onClick={openPlans}>
      <span className="cr-meter-top">
        <b>{account.plan === 'pro' ? 'Pro' : 'Free plan'}</b>
        <em>{fmt(left)} credits left</em>
      </span>
      <span className="cr-bar"><i style={{ width: `${share * 100}%` }} /></span>
      <small>
        {left === 0 ? `Back ${resetsWhen(account)}` : `Resets ${resetsWhen(account)}`}
        {account.plan !== 'pro' ? <u>Upgrade</u> : null}
      </small>
    </button>
  )
}

/** The plan, on the account page. */
export function PlanCard() {
  const account = useAccount((s) => s.account)
  const refresh = useAccount((s) => s.refresh)
  const openPlans = useAccount((s) => s.openPlans)
  const [why, setWhy] = useState<string | null>(null)

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!account?.signedIn || account.limit === undefined || account.used === undefined) return null
  const left = Math.max(0, account.limit - account.used)
  const pro = account.plan === 'pro'

  return (
    <div className="cr-card">
      <div className="cr-card-head">
        <div>
          <span>Plan</span>
          <b>{pro ? 'Pro' : 'Free'}</b>
        </div>
        {pro ? (
          <button className="cr-btn" onClick={() => void openBilling('portal').then(setWhy)}>Manage billing</button>
        ) : (
          <button className="cr-btn cr-btn-go" onClick={openPlans}>Upgrade</button>
        )}
      </div>
      <div className="cr-card-use">
        <span><b>{fmt(left)}</b> of {fmt(account.limit)} credits left {pro ? 'this month' : 'today'}</span>
        <span className="cr-bar"><i style={{ width: `${account.limit ? (left / account.limit) * 100 : 0}%` }} /></span>
        <small>Credits are what Drafter runs on. A short answer uses a few; designing a whole build uses many more. They reset {resetsWhen(account)}.</small>
      </div>
      {why ? <p className="cr-why">{why}</p> : null}
    </div>
  )
}

const allowance = (p?: { credits: number; period: 'day' | 'month' }): string =>
  p ? `${fmt(p.credits)} credits a ${p.period}` : ''

/** The two plans, side by side. Mounted once per page; opened from anywhere. */
export function PlansDialog() {
  const open = useAccount((s) => s.plansOpen)
  const close = useAccount((s) => s.closePlans)
  const account = useAccount((s) => s.account)
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState<string | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    setWhy(null)
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, close])

  if (!open) return null
  const pro = account?.plan === 'pro'
  const signedIn = Boolean(account?.signedIn)
  const canBuy = Boolean(account?.billing)
  /* Free's daily credits over thirty days, against Pro's month. */
  const f = account?.plans?.free
  const p = account?.plans?.pro
  const proTimes = f && p && f.period === 'day' && p.period === 'month' && f.credits > 0 ? Math.round((p.credits / (f.credits * 30)) * 10) / 10 : 0

  const go = async (): Promise<void> => {
    if (!signedIn) {
      close()
      navigate('/signin')
      return
    }
    setBusy(true)
    setWhy(await openBilling(pro ? 'portal' : 'checkout'))
    setBusy(false)
  }

  return (
    <div className="cr-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="cr-dialog" role="dialog" aria-modal="true" aria-label="Plans">
        <button className="cr-x" onClick={close} aria-label="Close">×</button>
        <h2>Plans</h2>
        <p className="cr-lede">The editor is free on both. Credits are what Drafter, the assistant, runs on: a short answer uses a few, a whole build uses many more.</p>

        <div className="cr-plans">
          <div className="cr-plan" data-current={(!pro && signedIn) || undefined}>
            <h3>Free</h3>
            <p className="cr-amount">{allowance(account?.plans?.free) || 'Daily credits'}</p>
            <ul>
              <li>The whole editor and part library</li>
              <li>Builds saved to your account</li>
              <li>Drafter, within the daily credits</li>
            </ul>
            <span className="cr-tag">{!pro && signedIn ? 'Your plan' : ' '}</span>
          </div>

          <div className="cr-plan cr-plan-up" data-current={pro || undefined}>
            <h3>Draftrig Pro</h3>
            <p className="cr-amount">{allowance(account?.plans?.pro) || 'A monthly allowance'}</p>
            <ul>
              <li>Everything in Free</li>
              <li>{proTimes ? `About ${proTimes} times the credits of Free` : 'Many times the credits of Free'}</li>
              <li>One monthly allowance, so a long session is not cut off by a daily limit</li>
              <li>Cancel any time from your account</li>
            </ul>
            {pro ? (
              <button className="cr-btn" disabled={busy} onClick={() => void go()}>Manage billing</button>
            ) : canBuy || !signedIn ? (
              <button className="cr-btn cr-btn-go" disabled={busy} onClick={() => void go()}>
                {signedIn ? (busy ? 'Opening checkout' : 'Upgrade to Pro') : 'Sign in to upgrade'}
              </button>
            ) : (
              <span className="cr-tag">Coming soon</span>
            )}
          </div>
        </div>
        {why ? <p className="cr-why">{why}</p> : null}
      </div>
    </div>
  )
}
