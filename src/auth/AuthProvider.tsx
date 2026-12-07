import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Auth0Provider, useAuth0, type User } from '@auth0/auth0-react'
import { cloudConfigured, provideAccessToken, supabase } from './supabase'
import { applyDevUserFlag, DEV_USER, devUserOn } from './devUser'

/**
 * Sign-in, by Auth0.
 *
 * The app never sees a password and never handles a social callback itself.
 * Pressing sign-in sends the browser to Auth0's hosted login, which offers
 * whichever connections the tenant has switched on — Google, email, whatever
 * is added later — and sends it back to /auth/callback with a code the SDK
 * exchanges for a session.
 *
 * The interface below is deliberately the same shape the rest of the app was
 * already written against, so the account menu, the projects page and the
 * sign-in screen did not have to change when the provider did.
 */

export interface AuthState {
  /** True while we are still working out whether someone is signed in. */
  loading: boolean
  /**
   * The signed-in user, or null.
   *
   * Null for somebody who has signed up but not yet confirmed their email:
   * see `pending` below and the note on verification at the bottom of this
   * file. Everything that gates on an account gates on this field, so an
   * unconfirmed account is treated exactly as signed out, which is what it
   * is.
   */
  user: User | null
  /**
   * Signed in to Auth0, but the email address has not been confirmed.
   *
   * Separate from `user` on purpose. They are not an account yet, but they
   * are also not a stranger — the app has to be able to tell them what is
   * happening and offer to send the mail again, and it cannot do either if
   * they look identical to a signed-out visitor.
   */
  pending: User | null
  /** False when the app was built without Auth0 credentials. */
  enabled: boolean
  error: string | null

  /**
   * Start a sign-in. Naming a connection skips Auth0s own screen and goes
   * straight to that provider, which is what makes "Continue with Google"
   * behave the way people expect it to: one hop to Google and back.
   */
  signIn: (connection?: Connection) => void
  /** Same trip as signIn, but asks for the sign-up screen first. */
  signUp: (connection?: Connection) => void
  signOut: () => void
}

/**
 * The connections this tenant has switched on, by the names Auth0 knows them
 * by. They are configuration rather than code — adding a provider is a switch
 * in the dashboard — but naming one in a sign-in call needs the exact string,
 * and getting it wrong fails at Auth0 rather than at compile time.
 */
export const CONNECTIONS = {
  google: "google-oauth2",
  password: "Username-Password-Authentication",
} as const
export type Connection = (typeof CONNECTIONS)[keyof typeof CONNECTIONS]

const domain = import.meta.env.VITE_AUTH0_DOMAIN as string | undefined
const clientId = import.meta.env.VITE_AUTH0_CLIENT_ID as string | undefined
/**
 * The API the access token is minted for.
 *
 * Without an audience Auth0 hands back an opaque token, which Supabase cannot
 * verify because there is nothing in it to verify — no issuer, no subject, no
 * signature it can check against the tenant's keys. It has to name the API
 * registered in Auth0, and the same string has to be what Supabase is told to
 * expect. This is the single most common way to get a setup that logs in
 * perfectly and then cannot read a row.
 */
const audience = import.meta.env.VITE_AUTH0_AUDIENCE as string | undefined

export const authConfigured = Boolean(domain && clientId && audience)

/** The signed-in user's id, as Auth0 knows them. Null when signed out. */
let currentSub: string | null = null
export const currentUserId = (): string | null => currentSub

export function AuthProvider({ children }: { children: ReactNode }) {
  // Reads ?dev-user= out of the address bar before anything renders.
  applyDevUserFlag()
  if (!authConfigured) return <>{children}</>
  return (
    <Auth0Provider
      domain={domain!}
      clientId={clientId!}
      authorizationParams={{
        redirect_uri: `${window.location.origin}/auth/callback`,
        audience,
      }}
      // Survives a reload and a new tab, which is what somebody expects of
      // being signed in to a site. Without it every refresh is a silent
      // round trip to Auth0, and a browser that blocks third-party cookies
      // signs the person out instead.
      cacheLocation="localstorage"
      useRefreshTokens
      // A session cached without a refresh token (the API not granting
      // offline access) would otherwise be a dead end the moment its access
      // token expires. This lets the SDK ask Auth0's own session instead.
      useRefreshTokensFallback
    >
      <TokenBridge />
      {children}
    </Auth0Provider>
  )
}

/**
 * Hands Supabase a way to get the current Auth0 token.
 *
 * Renders nothing. It exists because the Supabase client is created when its
 * module is first imported, long before any of this is mounted, so the token
 * has to arrive by a back channel rather than as a constructor argument.
 */
function TokenBridge() {
  const { isAuthenticated, user, getAccessTokenSilently, logout } = useAuth0()

  useEffect(() => {
    currentSub = isAuthenticated ? (user?.sub ?? null) : null
  }, [isAuthenticated, user])

  useEffect(() => {
    provideAccessToken(async () => {
      if (!isAuthenticated) return null
      try {
        return (await getAccessTokenSilently()) ?? null
      } catch (e) {
        // getAccessTokenSilently failed — most often a missing refresh token
        // when the cached entry was written without one (e.g. after a login
        // that did not issue offline_access). The access token itself may
        // still be valid, so check the localStorage cache directly before
        // treating the user as signed out.
        try {
          const cacheKey = `@@auth0spajs@@::${clientId}::${audience}::openid profile email offline_access`
          const cached = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as
            | { body?: { access_token?: string }; expiresAt?: number }
            | null
          const token = cached?.body?.access_token
          const expiresAt = cached?.expiresAt
          if (token && expiresAt && expiresAt > Date.now() / 1000 + 60) return token
        } catch {
          // localStorage unavailable or corrupt — fall through to null
        }
        /*
         * No token, and Auth0 says none can be had without signing in again.
         * The cached profile still says signed in, so the site would show
         * the person as signed in while every request goes out anonymous:
         * Drafter answers "Sign in", the sign-in page sees a user and sends
         * them straight back, and round it goes. End the local session (no
         * redirect) so the next "Sign in" is a real one.
         */
        if (deadSession(e)) void logout({ openUrl: false })
        return null
      }
    })
  }, [isAuthenticated, getAccessTokenSilently, logout])

  return null
}

/** Auth0's answers that mean "sign in again", as opposed to a network blip. */
const DEAD = new Set(['login_required', 'missing_refresh_token', 'invalid_grant', 'consent_required', 'interaction_required'])
export const deadSession = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && DEAD.has(String((e as { error?: unknown }).error))

export function useAuth(): AuthState {
  /*
   * The pretend account, on a development build only.
   *
   * Checked before anything else so it works whether or not Auth0 is
   * configured: the point of it is to see the signed-in interface on a
   * machine that cannot sign in. See devUser.ts for why it is identity only.
   */
  if (devUserOn()) return DEV_SIGNED_IN

  // Hooks cannot be called conditionally, and useAuth0 throws outside a
  // provider — so the unconfigured build gets a fixed signed-out state.
  if (!authConfigured) return SIGNED_OUT
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useAuthLive()
}

/**
 * What the pretend account looks like to the rest of the app.
 *
 * Signing out of it turns the flag off and reloads, which is the only honest
 * thing the button can do: there is no session to end.
 */
const DEV_SIGNED_IN: AuthState = {
  loading: false,
  user: DEV_USER,
  pending: null,
  enabled: true,
  error: null,
  signIn: () => {},
  signUp: () => {},
  signOut: () => {
    try {
      localStorage.setItem('draftrig.devuser.v1', '0')
    } catch {
      /* nothing to do but reload and hope */
    }
    window.location.reload()
  },
}

const SIGNED_OUT: AuthState = {
  loading: false,
  user: null,
  pending: null,
  enabled: false,
  error: null,
  signIn: () => {},
  signUp: () => {},
  signOut: () => {},
}

function useAuthLive(): AuthState {
  const { isLoading, isAuthenticated, user, error, loginWithRedirect, logout } = useAuth0()

  /*
   * Throw away a session the Action has refused.
   *
   * This is the bug where the site "remembers" a confirmation message. The
   * SDK caches its session in localStorage and silently re-authenticates on
   * every page load. When the post-login Action denies an unconfirmed
   * address, that silent call fails the same way every time, so the error is
   * permanently set from the first paint of every visit — days later, in a
   * new tab, having never asked to sign in. The callback route then reads it
   * and sends them to the confirmation page again, which is what makes it
   * look stuck.
   *
   * A refused login is not a session, so the cache should not be holding
   * one. Clearing it locally — no redirect, nothing user-visible — means the
   * next load starts clean and the site behaves like what it is: signed out,
   * with an account waiting to be confirmed.
   *
   * Once, hence the ref. logout() changes SDK state, which re-renders this
   * hook, and clearing on every render is a loop.
   */
  const cleared = useRef(false)
  useEffect(() => {
    if (cleared.current) return
    if (!error || !/email_unverified/.test(error.message)) return
    cleared.current = true
    void logout({ openUrl: false })
  }, [error, logout])

  const signIn = useCallback(
    (connection?: Connection) => {
      void loginWithRedirect(connection ? { authorizationParams: { connection } } : undefined)
    },
    [loginWithRedirect],
  )

  const signUp = useCallback(
    (connection?: Connection) => {
      void loginWithRedirect({
        authorizationParams: { screen_hint: 'signup', ...(connection ? { connection } : {}) },
      })
    },
    [loginWithRedirect],
  )

  const signOut = useCallback(() => {
    currentSub = null
    logout({ logoutParams: { returnTo: window.location.origin } })
  }, [logout])

  /*
   * Confirmed email, or not an account.
   *
   * Auth0 signs a brand-new database-connection user in immediately and
   * issues them a full access token; it does not wait for them to click
   * anything. So without this check anybody could type a stranger's address,
   * never open the mailbox, and be a signed-in account — with their work
   * syncing to the database under that address.
   *
   * Social connections arrive with `email_verified` already true, because
   * Google has done the confirming, so this only ever stops the
   * username-password case it is meant to stop.
   *
   * This is the client half. It governs what this app does with the session
   * and nothing else, and a client check is not a security boundary: the
   * token is still valid and the database would still take it. The half that
   * actually closes the hole is the post-login Action in
   * `auth0/require-verified-email.js`, which stops Auth0 issuing the token at
   * all, plus the matching claim check in `supabase/schema.sql`.
   */
  const live = isAuthenticated ? (user ?? null) : null
  const confirmed = live?.email_verified === true

  return useMemo(
    () => ({
      loading: isLoading,
      user: confirmed ? live : null,
      pending: live && !confirmed ? live : null,
      // Sign-in works on its own; the database is what needs Supabase, and
      // the projects layer already falls back to this browser without it.
      enabled: true,
      error: error ? error.message : null,
      signIn,
      signUp,
      signOut,
    }),
    [isLoading, live, confirmed, error, signIn, signUp, signOut],
  )
}

/** True when there is somewhere to sync to as well as someone to sync for. */
export const cloudSyncAvailable = (): boolean => Boolean(supabase) && cloudConfigured

/** Display name for the account menu: real name, else the email local part. */
export function displayName(user: User | null): string {
  if (!user) return 'Guest'
  return user.name || user.nickname || user.email?.split('@')[0] || 'Account'
}

/**
 * Initials for the account button.
 *
 * Deliberately not the picture the provider hands back. That photo is a
 * Google account's photo, at Google's pixel size, loaded from Google's
 * servers on every page — it dates the header to whoever they last signed in
 * with, and it is one more third party watching people read the site. Two
 * letters say the same thing and are ours to draw.
 */
export function initials(user: User | null): string {
  const source = user?.name || user?.nickname || user?.email?.split('@')[0] || ''
  const words = source.split(/[s._-]+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}
