import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Pencil } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { PriorityMeter } from "@/components/priority-meter";
import { ReminderBadge } from "@/components/reminder-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { listContactActivities } from "@/db/queries/activities";
import { getContact, getContactDeleteImpact } from "@/db/queries/contacts";
import { listDoneTasks, listOpenTasks } from "@/db/queries/tasks";
import { ActivityForm } from "@/components/activity/activity-form";
import { QuickLog } from "@/components/activity/quick-log";
import { Timeline } from "@/components/activity/timeline";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
import { formatDay, todayString } from "@/lib/dates";
import { describeLastTouch } from "@/lib/reminders";
import { OutreachPanel } from "@/components/radar/outreach-panel";
import { listOutreachFor } from "@/db/queries/radar";
import { contactOwner } from "@/db/queries/access";
import { getScope } from "@/lib/scope";
import { uuid } from "@/lib/validation/common";
import { RelationshipControl } from "@/components/relationship-control";
import { DeleteContactDialog } from "../_components/delete-contact-dialog";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const scope = await getScope();
  const id = uuid.safeParse((await params).id);
  const owner = id.success ? await contactOwner(scope, id.data) : null;
  const contact = id.success && owner ? await getContact(owner, id.data) : null;
  return { title: contact?.name ?? "Contact" };
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

export default async function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const outreachError = (await searchParams).outreachError;
  const scope = await getScope();
  const id = uuid.safeParse((await params).id);
  if (!id.success) notFound();
  // Mine, or a shared Sooz person in my workspace; anyone else's personal contact is not found.
  const owner = await contactOwner(scope, id.data);
  if (!owner) notFound();
  const contact = await getContact(owner, id.data);
  if (!contact || contact.section !== "general") notFound();
  const [impact, activities, openTasks, doneTasks, outreach] = await Promise.all([
    getContactDeleteImpact(owner, contact.id),
    listContactActivities(owner, contact.id),
    listOpenTasks(owner, { contactId: contact.id }),
    listDoneTasks(owner, { contactId: contact.id, limit: 5 }),
    listOutreachFor(owner, { contactId: contact.id }),
  ]);
  const today = todayString();
  const archived = contact.archivedAt !== null;

  return (
    <>
      <Button variant="ghost" size="lg" className="-ml-3 mb-2" render={<Link href="/general" />}>
        <ArrowLeft aria-hidden />
        General
      </Button>
      <PageHeader
        title={contact.name}
        accent="general"
        description={archived ? "On hold or dismissed. Restore to get reminders again." : (contact.title ?? undefined)}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="lg" render={<Link href={`/general/${contact.id}/edit`} />}>
              <Pencil aria-hidden />
              Edit
            </Button>
            <DeleteContactDialog id={contact.id} name={contact.name} impact={impact} />
          </div>
        }
      />

      <div className="mb-6">
        <RelationshipControl kind="contact" id={contact.id} relationship={contact.relationship} back={`/general/${contact.id}`} />
      </div>

      <div className="grid gap-6 *:min-w-0 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          {outreach.length ? (
            <div id="outreach" className="scroll-mt-6 space-y-6">
              {outreach.map((o, i) => (
                <OutreachPanel
                  key={o.id}
                  userId={scope.workspaceId}
                  outreach={o}
                  back={`/general/${contact.id}`}
                  error={i === 0 && typeof outreachError === "string" ? outreachError : undefined}
                  showName={outreach.length > 1}
                />
              ))}
            </div>
          ) : null}
          <Card className="gap-4 p-5">
            <h2 className="font-medium">Stay in touch</h2>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <PriorityMeter priority={contact.priority} />
              <ReminderBadge reminder={contact.reminder} />
              <span className="text-sm text-muted-foreground">
                {describeLastTouch(contact.reminder.daysSince, contact.lastTouchAt !== null)}
              </span>
            </div>
            <QuickLog contactId={contact.id} />
          </Card>

          <Card className="gap-4 p-5">
            <h2 className="font-medium">Tasks</h2>
            <TaskForm contactId={contact.id} />
            {openTasks.length === 0 && doneTasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tasks for {contact.name} yet.</p>
            ) : null}
            {openTasks.length > 0 ? <TaskList tasks={openTasks} today={today} /> : null}
            {doneTasks.length > 0 ? (
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2.5 text-muted-foreground">
                  Completed ({doneTasks.length})
                </summary>
                <TaskList tasks={doneTasks} today={today} />
              </details>
            ) : null}
          </Card>

          <Card className="gap-4 p-5">
            <h2 className="font-medium">Log activity</h2>
            <ActivityForm contactId={contact.id} />
          </Card>

          <Card className="gap-2 p-5">
            <h2 className="font-medium">Timeline</h2>
            {activities.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing logged yet. Log a call, email or meeting above.</p>
            ) : (
              <Timeline items={activities} />
            )}
          </Card>
        </div>

        <Card className="gap-4 self-start p-5">
          <h2 className="font-medium">Details</h2>
          <dl className="space-y-4 text-sm">
            {contact.email ? (
              <Fact label="Email">
                <a className="text-primary underline underline-offset-4" href={`mailto:${contact.email}`}>
                  {contact.email}
                </a>
              </Fact>
            ) : null}
            {contact.phone ? (
              <Fact label="Phone">
                <a className="text-primary underline underline-offset-4" href={`tel:${contact.phone}`}>
                  {contact.phone}
                </a>
              </Fact>
            ) : null}
            {contact.linkedinUrl ? (
              <Fact label="LinkedIn">
                <a
                  className="inline-flex items-center gap-1 text-primary underline underline-offset-4"
                  href={contact.linkedinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open profile <ExternalLink aria-hidden className="size-3.5" />
                </a>
              </Fact>
            ) : null}
            {contact.tags.length > 0 ? <Fact label="Tags">{contact.tags.join(", ")}</Fact> : null}
            {contact.notes ? <Fact label="Notes"><span className="whitespace-pre-wrap">{contact.notes}</span></Fact> : null}
            <Fact label="Added">{formatDay(contact.createdAt)}</Fact>
          </dl>
        </Card>
      </div>
    </>
  );
}
