/**
 * The signed-in person's plan and credits, as last reported by the server.
 *
 * A store of its own, apart from the chat's, so the dashboard's sidebar
 * and the account page can show it without loading the editor's tools.
 */
import { create } from 'zustand'
import { fetchAccount, type AccountInfo } from '@/ai/drafter/account'
import type { Account } from '@/ai/drafter/protocol'

interface AccountState {
  account: AccountInfo | null
  plansOpen: boolean
  refresh: () => Promise<void>
  /** A reply carried a newer count; keep what only /api/account knows. */
  merge: (a: Account) => void
  openPlans: () => void
  closePlans: () => void
}

let inFlight: Promise<void> | null = null

export const useAccount = create<AccountState>((set, get) => ({
  account: null,
  plansOpen: false,
  refresh: () => {
    inFlight ??= fetchAccount()
      .then((a) => {
        if (a) set({ account: a })
      })
      .finally(() => {
        inFlight = null
      })
    return inFlight
  },
  merge: (a) => set({ account: { ...get().account, ...a } }),
  openPlans: () => {
    set({ plansOpen: true })
    void get().refresh()
  },
  closePlans: () => set({ plansOpen: false }),
}))
