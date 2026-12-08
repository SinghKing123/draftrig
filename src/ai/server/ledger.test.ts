/**
 * The credit ledger, run for real.
 *
 * supabase/schema.sql is loaded into a Postgres that runs inside the test
 * process, with the three roles Supabase has, and the rules are tried the
 * way an attacker would try them: as the browser's role, with a token.
 */
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

let db: PGlite

type J = Record<string, unknown> & { account?: Record<string, unknown> }
const one = async (sql: string, params: unknown[] = []): Promise<J> =>
  ((await db.query<{ r: J }>(sql, params)).rows[0]?.r ?? {}) as J

/** Run as the browser would: the `authenticated` role, carrying this person's token. */
async function asUser<T>(sub: string, verified: boolean, fn: () => Promise<T>): Promise<T> {
  const claims = JSON.stringify({ sub, 'https://draftrig.com/email_verified': verified ? 'true' : 'false' })
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims])
  await db.exec('set role authenticated')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
    await db.query(`select set_config('request.jwt.claims', '', false)`)
  }
}

const reserve = (owner: string, want: number): Promise<J> => one('select public.drafter_reserve($1, $2) as r', [owner, want])
const settle = (hold: unknown, credits: number): Promise<J> =>
  one(`select public.drafter_settle($1::uuid, $2, 'test-model', '{"prompt":1}'::jsonb) as r`, [hold, credits])
const account = (owner: string): Promise<J> => one('select public.drafter_account($1) as r', [owner])

beforeAll(async () => {
  db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role;')
  const schema = readFileSync('supabase/schema.sql', 'utf8').replace(/create extension[^;]*;/g, '')
  await db.exec(schema)
  /* Supabase gives its roles the tables and leaves row level security to decide. */
  await db.exec('grant usage on schema public to anon, authenticated, service_role; grant all on all tables in schema public to anon, authenticated, service_role;')
  /* Fixed numbers, so the plan prices can change without touching these tests. */
  await db.exec(`update drafter_plans set credits = 40, period = 'day' where plan = 'free'; update drafter_plans set credits = 3000 where plan = 'pro';`)
}, 120_000)

describe('what a browser can do', () => {
  it('can read its own allowance', async () => {
    const a = await asUser('auth0|ann', true, () => one('select public.drafter_allowance() as r'))
    expect(a).toMatchObject({ signed_in: true, sub: 'auth0|ann', plan: 'free', used: 0, limit: 40, period: 'day' })
  })

  it('is nobody without a verified email', async () => {
    const a = await asUser('auth0|ann', false, () => one('select public.drafter_allowance() as r'))
    expect(a).toEqual({ signed_in: false })
  })

  it('cannot call the functions that change a count or name a person', async () => {
    for (const sql of [
      `select public.drafter_reserve('auth0|ann', 5)`,
      `select public.drafter_settle(gen_random_uuid(), 0)`,
      `select public.drafter_account('auth0|bob')`,
    ]) {
      await expect(asUser('auth0|ann', true, () => db.query(sql))).rejects.toThrow(/permission denied/)
    }
  })

  it('cannot write the tables that decide its plan or its count', async () => {
    await db.query(`insert into drafter_usage (owner, period, period_start, credits) values ('auth0|ann', 'day', (now() at time zone 'utc')::date, 7)`)
    const tries = [
      `insert into subscriptions (owner, plan) values ('auth0|ann', 'pro')`,
      `insert into drafter_usage (owner, period, period_start, credits) values ('auth0|ann', 'day', '2020-01-01', -999)`,
      `insert into drafter_holds (owner, credits) values ('auth0|ann', -999)`,
      `insert into drafter_ledger (owner, credits) values ('auth0|ann', -999)`,
      `insert into drafter_plans (plan, credits, period) values ('free2', 999999, 'day')`,
      `insert into drafter_settings (key, value) values ('x', 1)`,
    ]
    for (const sql of tries) {
      await expect(asUser('auth0|ann', true, () => db.query(sql))).rejects.toThrow(/row-level security|permission denied/)
    }
    /* Updates and deletes match no rows, so nothing changes. */
    await asUser('auth0|ann', true, async () => {
      await db.query(`update drafter_usage set credits = 0 where owner = 'auth0|ann'`)
      await db.query(`delete from drafter_usage where owner = 'auth0|ann'`)
      await db.query(`update drafter_plans set credits = 999999`)
      await db.query(`update drafter_settings set value = 999999`)
    })
    expect((await account('auth0|ann')).used).toBe(7)
    expect((await account('auth0|zed')).limit).toBe(40)
    await db.query(`delete from drafter_usage where owner = 'auth0|ann'`)
  })

  it('cannot make itself Pro through its own profile', async () => {
    await asUser('auth0|ann', true, () =>
      db.query(`insert into profiles (id, plan) values ('auth0|ann', 'pro') on conflict (id) do update set plan = 'pro'`).catch(() => undefined),
    )
    expect((await account('auth0|ann')).plan).toBe('free')
  })

  it('sees only its own usage and ledger', async () => {
    const h = await reserve('auth0|carl', 3)
    await settle(h.hold, 3)
    const rows = await asUser('auth0|ann', true, async () => ({
      usage: (await db.query(`select * from drafter_usage`)).rows.length,
      ledger: (await db.query(`select * from drafter_ledger`)).rows.length,
      holds: (await db.query(`select * from drafter_holds`)).rows.length,
    }))
    expect(rows).toEqual({ usage: 0, ledger: 0, holds: 0 })
    const own = await asUser('auth0|carl', true, async () => (await db.query(`select * from drafter_ledger`)).rows.length)
    expect(own).toBe(1)
  })
})

describe('reserving and settling', () => {
  it('holds credits, then charges what the reply cost', async () => {
    const h = await reserve('auth0|dee', 30)
    expect(h).toMatchObject({ ok: true, granted: 30 })
    expect(h.account?.used).toBe(30)
    const s = await settle(h.hold, 12)
    expect(s.account?.used).toBe(12)
  })

  it('charges a hold once, however often it is settled', async () => {
    const h = await reserve('auth0|eve', 10)
    await settle(h.hold, 4)
    expect(await settle(h.hold, 4)).toMatchObject({ ok: false, reason: 'no_hold' })
    expect((await account('auth0|eve')).used).toBe(4)
  })

  it('releases a hold for a reply that failed', async () => {
    const h = await reserve('auth0|fay', 10)
    await settle(h.hold, 0)
    expect((await account('auth0|fay')).used).toBe(0)
  })

  it('grants only what is left, then refuses', async () => {
    const a = await reserve('auth0|gus', 35)
    await settle(a.hold, 35)
    const b = await reserve('auth0|gus', 35)
    expect(b).toMatchObject({ ok: true, granted: 5 })
    await settle(b.hold, 5)
    expect(await reserve('auth0|gus', 1)).toMatchObject({ ok: false, reason: 'no_credits' })
  })

  it('does not let two requests spend the same last credits', async () => {
    const a = await reserve('auth0|hal', 40)
    expect(a.granted).toBe(40)
    expect(await reserve('auth0|hal', 40)).toMatchObject({ ok: false, reason: 'no_credits' })
    await settle(a.hold, 0)
  })

  it('allows two replies in progress for one account, and no more', async () => {
    const a = await reserve('auth0|ian', 5)
    const b = await reserve('auth0|ian', 5)
    expect(await reserve('auth0|ian', 5)).toMatchObject({ ok: false, reason: 'busy' })
    await settle(a.hold, 0)
    await settle(b.hold, 0)
  })

  it('forgets a hold that was never settled, after five minutes', async () => {
    await reserve('auth0|jo', 40)
    await db.query(`update drafter_holds set created_at = now() - interval '6 minutes' where owner = 'auth0|jo'`)
    expect((await account('auth0|jo')).used).toBe(0)
    const again = await reserve('auth0|jo', 10)
    expect(again).toMatchObject({ ok: true, granted: 10 })
    await settle(again.hold, 0)
  })

  it('never charges a negative or an absurd amount', async () => {
    const a = await reserve('auth0|kit', 5)
    await settle(a.hold, -50)
    expect((await account('auth0|kit')).used).toBe(0)
    const b = await reserve('auth0|kit', 5)
    await settle(b.hold, 1_000_000)
    expect((await account('auth0|kit')).used).toBe(500)
  })

  it('writes one ledger line per charge', async () => {
    const h = await reserve('auth0|lou', 9)
    await settle(h.hold, 9)
    const rows = (await db.query<{ credits: number; plan: string; model: string }>(`select credits, plan, model from drafter_ledger where owner = 'auth0|lou'`)).rows
    expect(rows).toEqual([{ credits: 9, plan: 'free', model: 'test-model' }])
  })
})

describe('plans', () => {
  it('gives Pro its monthly allowance while the subscription is paid for', async () => {
    await db.query(`insert into subscriptions (owner, plan, status, current_period_end) values ('auth0|may', 'pro', 'active', now() + interval '20 days')`)
    expect(await account('auth0|may')).toMatchObject({ plan: 'pro', limit: 3000, period: 'month' })
  })

  it('goes back to Free three days after the paid period ends', async () => {
    await db.query(`insert into subscriptions (owner, plan, status, current_period_end) values ('auth0|ned', 'pro', 'active', now() - interval '4 days')`)
    expect(await account('auth0|ned')).toMatchObject({ plan: 'free', limit: 40 })
  })

  it('gives an admin row with no end date the admin allowance', async () => {
    await db.query(`insert into subscriptions (owner, plan, status, current_period_end) values ('auth0|oz', 'admin', 'active', null)`)
    expect(await account('auth0|oz')).toMatchObject({ plan: 'admin', limit: 999999, period: 'month' })
  })
})

describe('the budget for everyone', () => {
  it('stops the assistant for the day once the total is reached', async () => {
    await db.query(`update drafter_settings set value = (select coalesce(sum(credits), 0) from drafter_ledger) where key = 'daily_budget'`)
    expect(await reserve('auth0|oz', 5)).toMatchObject({ ok: false, reason: 'budget' })
    await db.query(`update drafter_settings set value = 20000 where key = 'daily_budget'`)
    const h = await reserve('auth0|oz', 5)
    expect(h.ok).toBe(true)
    await settle(h.hold, 0)
  })
})
