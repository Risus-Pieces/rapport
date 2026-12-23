import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { contacts } from "@/db/schema";

export const MIXED_TARGET = "A personal contact can't be attached to a deal. Choose one or the other.";

/** Whether a contact and a deal can be named together on one task or activity. */
export async function isAllowedTarget(contactId: string | null | undefined, dealId: string | null | undefined): Promise<boolean> {
  if (!contactId || !dealId) return true;
  const [personal] = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.section, "general"), eq(contacts.shared, false)));
  return !personal;
}
