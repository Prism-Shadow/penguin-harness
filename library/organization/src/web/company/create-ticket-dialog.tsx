/**
 * The New ticket form of the board (tickets-page.tsx). The sheet of a ticket that exists is
 * ticket-dialog.tsx, whose fields these are.
 */
import { useId, useState } from "react";
import type {
  OrgTicketItem,
  OrgTicketPriority,
} from "@prismshadow/penguin-library-organization/types";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldGroup,
  Spinner,
  discardUnsaved,
  toast,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { S, api, focusFirstInvalid, toastApiError } from "@prismshadow/penguin-web/internal";
import {
  DetailsFold,
  RestoredDraft,
  sayNotCreated,
  useCreateDraft,
  useCreateRun,
} from "@prismshadow/penguin-web/features/semantic-id";
import { TextField } from "./form-fields";
import { agentPrincipal, splitPrincipalList } from "./principals";
import { isTicketSlug } from "./ticket-board";
import {
  DueField,
  NotifyField,
  PriorityField,
  TicketSelectField,
  useProjectMemberIds,
} from "./ticket-dialog";

interface CreateTicketDialogProps {
  open: boolean;
  projectId: string;
  orgId: string;
  employees: ReadonlyArray<{ agentId: string; name: string }>;
  tickets: readonly OrgTicketItem[];
  onClose: () => void;
  /** `away`: the person closed the dialog before the answer came, so the ticket is not opened. */
  onCreated: (ticketId: string, away: boolean) => void;
}

/** The create form, mounted per opening. Exported for test/company-dialogs-guard.test.ts. */
export function CreateTicketDialog({ open, ...props }: CreateTicketDialogProps) {
  // Mounted only while open (and through its exit, DialogPresence), so every opening starts anew.
  return (
    <DialogPresence when={open}>
      {(_, presence) => <CreateTicketForm {...props} {...presence} />}
    </DialogPresence>
  );
}

function CreateTicketForm({
  projectId,
  orgId,
  employees,
  tickets,
  onClose,
  onCreated,
  open,
  onOpenChangeComplete,
}: Omit<CreateTicketDialogProps, "open"> & Required<DialogPresenceProps>) {
  const form = useCreateDraft(
    `ticket/${projectId}/${orgId}`,
    {
      title: "",
      slug: "",
      goal: "",
      acceptance: "",
      owner: "",
      parent: "",
      notify: "",
      priority: "P1" as OrgTicketPriority,
      due: "",
    },
    {
      normalize: (d) => ({
        ...d,
        title: d.title.trim(),
        slug: d.slug.trim(),
        goal: d.goal.trim(),
        acceptance: d.acceptance.trim(),
        notify: d.notify.trim(),
      }),
    },
  );
  const { title, slug, goal, acceptance, owner, parent, notify, priority, due } = form.draft;
  const run = useCreateRun(form);
  const { busy } = run;
  const memberIds = useProjectMemberIds(projectId);
  const askClose = useGuardedClose(onClose, form.scope);
  const requestClose = () => run.leave(askClose, onClose);
  // Checked on Create (the kit's Forms pattern); after the first press, as each field changes.
  const [submitted, setSubmitted] = useState(false);
  const ids = useId();
  const check = () => ({
    title: title.trim() === "" ? S.company.tickets.errTitle : undefined,
    slug:
      slug.trim() !== "" && !isTicketSlug(slug.trim()) ? S.company.tickets.slugInvalid : undefined,
  });
  const errors = submitted ? check() : { title: undefined, slug: undefined };

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    const found = check();
    if (found.title !== undefined || found.slug !== undefined) {
      // The field marks itself invalid on this render, unfolded if it was not; put the caret in it.
      focusFirstInvalid();
      return;
    }
    const current = run.start();
    try {
      const detail = await api.createOrgTicket(projectId, orgId, {
        title: title.trim(),
        ...(slug.trim() ? { slug: slug.trim() } : {}),
        ...(goal.trim() ? { goal: goal.trim() } : {}),
        ...(acceptance.trim() ? { acceptanceCriteria: acceptance.trim() } : {}),
        ...(owner ? { owner } : {}),
        ...(parent ? { parent } : {}),
        ...(notify.trim() ? { notify: splitPrincipalList(notify) } : {}),
        priority,
        ...(due ? { due } : {}),
      });
      toast.success(S.company.tickets.created);
      // Saved: forget the form now, not at unmount. The board opens the new ticket next, and the
      // leave guard would hold that over a form with nothing left unsaved.
      if (!current.left) discardUnsaved(form.scope);
      onCreated(detail.ticketId, current.left);
    } catch (e) {
      if (current.left) sayNotCreated(current, title.trim(), e, "a ticket could not be created");
      else toastApiError(e);
    } finally {
      run.end(current);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) run.leave(askClose, onClose);
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      {/* The kit's scrolling-body dialog: the header and the footer stay, the fields scroll
          between them (DialogBody), so Create is always whole however tall the textareas grow. */}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.company.tickets.createTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogBody>
            <FieldGroup className="gap-4">
              <RestoredDraft restored={form.restored} />
              <TextField
                id={`${ids}-title`}
                label={S.company.tickets.ticketTitle}
                required
                value={title}
                autoFocus
                error={errors.title}
                onChange={(v) => form.patch({ title: v })}
              />
              <TextField
                label={S.company.tickets.goal}
                optional
                rows={3}
                value={goal}
                info={S.company.tickets.goalHint}
                onChange={(v) => form.patch({ goal: v })}
              />
              <TextField
                label={S.company.tickets.acceptance}
                optional
                rows={3}
                value={acceptance}
                info={S.company.tickets.acceptanceHint}
                onChange={(v) => form.patch({ acceptance: v })}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TicketSelectField
                  label={S.company.tickets.owner}
                  value={owner}
                  items={[
                    { value: "", label: S.company.tickets.ownerSelf },
                    ...employees.map((e) => ({ value: agentPrincipal(e.agentId), label: e.name })),
                  ]}
                  onChange={(v) => form.patch({ owner: v })}
                />
                <TicketSelectField
                  label={S.company.tickets.parent}
                  value={parent}
                  items={[
                    { value: "", label: S.company.tickets.noParent },
                    ...tickets.map((t) => ({ value: t.ticketId, label: t.title })),
                  ]}
                  onChange={(v) => form.patch({ parent: v })}
                />
                <PriorityField
                  value={priority}
                  onChange={(next) => form.patch({ priority: next })}
                />
                <DueField value={due} onChange={(next) => form.patch({ due: next })} />
              </div>
              <NotifyField
                value={notify}
                employees={employees}
                members={memberIds}
                onChange={(v) => form.patch({ notify: v })}
              />
              {/* Made from the title when left empty; folded away for who wants a certain one. */}
              <DetailsFold needed={errors.slug !== undefined}>
                <TextField
                  id={`${ids}-slug`}
                  label={S.company.tickets.slug}
                  optional
                  value={slug}
                  info={S.company.tickets.slugHint}
                  error={errors.slug}
                  mono
                  onChange={(v) => form.patch({ slug: v })}
                />
              </DetailsFold>
            </FieldGroup>
          </DialogBody>
          {/* A submit button inside the form: Enter in a one-line field creates, as Create does. */}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
