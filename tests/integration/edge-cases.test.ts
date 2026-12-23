import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hasDevDb } from "./db-guard";

describe.skipIf(!hasDevDb)("edge cases (runs against the Neon dev branch)", () => {
  type Db = typeof import("@/db").db;
  let db: Db;
  let s: typeof import("@/db/schema");
  let owner = randomUUID();
  const users: string[] = [];
  const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await db.$client.query(text, params)).rows as T[];
  const id = async (text: string, params: unknown[]) => (await q<{ id: string }>(`${text} returning id`, params))[0].id;

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    s = await import("@/db/schema");
  });
  beforeEach(async () => {
    owner = randomUUID();
    users.push(owner);
    await db.insert(s.user).values({ id: owner, name: "Edge", email: `edge-${owner}@example.test`, emailVerified: true });
  });
  afterAll(async () => {
    if (db && s && users.length) await db.delete(s.user).where(inArray(s.user.id, users));
  });

  it("checks which contact can be named with a deal", async () => {
    const { createTask } = await import("@/db/queries/tasks");
    const { logActivity } = await import("@/db/queries/activities");
    const { createInvestorDeal } = await import("@/db/queries/deals");
    const { investorSchema } = await import("@/lib/validation/deal");
    const deal = await createInvestorDeal(owner, investorSchema.parse({ investorType: "institution", name: "Fund" }));
    const person = (shared: boolean) => id(`insert into contacts (user_id, section, name, shared) values ($1, 'general', 'P', $2)`, [owner, shared]);
    const [personal, team] = [await person(false), await person(true)];
    const task = { title: "t", dueDate: null, dealId: deal.id };
    await expect(createTask(owner, { ...task, contactId: personal })).rejects.toThrow(/one or the other/);
    await expect(logActivity(owner, { type: "note", summary: "n", contactId: personal, dealId: deal.id })).rejects.toThrow(/one or the other/);
    await expect(createTask(owner, { ...task, contactId: team })).resolves.toBeTruthy();
    await expect(createTask(owner, { ...task, contactId: personal, dealId: null })).resolves.toBeTruthy();
  });

  it("can list only the shared feed's research runs", async () => {
    const { recentRadarRuns } = await import("@/db/queries/radar");
    for (const feed of ["sooz", "personal"]) await q(`insert into radar_runs (user_id, task_id, feed) values ($1, $2, $2)`, [owner, feed]);
    expect((await recentRadarRuns(owner, 8, { soozOnly: true })).map((r) => r.feed)).toEqual(["sooz"]);
    expect(await recentRadarRuns(owner)).toHaveLength(2);
  });

  it("answers an impossible date with a message", async () => {
    const { addOpportunity, updateOpportunity } = await import("@/db/queries/opportunities");
    const input = { feed: "sooz", kind: "event", title: "e", url: "https://example.test/e" };
    expect(await addOpportunity(owner, { ...input, deadline: "2027-02-30" })).toEqual({ ok: false, error: "Enter a real date." });
    const added = await addOpportunity(owner, input);
    expect(await updateOpportunity(owner, (added as { id: string }).id, { eventDate: "2027-13-45" })).toMatchObject({ ok: false });
  });

  it("keeps research facts when a deal is edited", async () => {
    const { createInvestorDeal, updateInvestorDeal } = await import("@/db/queries/deals");
    const { investorSchema } = await import("@/lib/validation/deal");
    const input = investorSchema.parse({ investorType: "angel", name: "Angel", background: "old" });
    const deal = await createInvestorDeal(owner, input);
    await q(`update contacts set details = details || '{"radar":{"sourceUrl":"https://example.test"}}' where id = $1`, [deal.contactId]);
    await updateInvestorDeal(owner, deal.id, { ...input, background: "", stage: deal.stage });
    const [row] = await q<{ details: unknown }>(`select details from contacts where id = $1`, [deal.contactId]);
    expect(row.details).toEqual({ radar: { sourceUrl: "https://example.test" } });
  });

  it("counts as ready only the investors who can get the launch ask", async () => {
    const { raiseProgress } = await import("@/db/queries/raise");
    const { setDealRelationship } = await import("@/db/queries/relationships");
    const deals: string[] = [];
    for (const i of [0, 1]) {
      const contact = await id(`insert into contacts (user_id, section, name) values ($1, 'investors', 'A')`, [owner]);
      deals.push(await id(
        `insert into deals (user_id, section, contact_id, title, stage, sort_key, details)
         values ($1, 'investors', $2, 'A', 'intro', $3, '{"investorType":"angel","adviceCallAt":"2026-12-01"}')`,
        [owner, contact, i],
      ));
    }
    await setDealRelationship(owner, deals[1], "dismissed");
    expect((await raiseProgress(owner)).ready).toBe(1);
  });
});
