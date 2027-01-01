# Org Tickets

This Workbench opens a Project's existing Organization tickets. It does not install a
server plugin, create an Organization or store a second copy of the tickets.

An administrator must enable Company mode. Choose a Project you can access with at
least one Organization and one conversation Agent. The zip uses the existing Workbench
page SDK. Browser-First is optional.

From the repository root, package the committed example:

```
git archive --format=zip --prefix=org-tickets/ -o org-tickets-v1.0.1.zip HEAD:examples/org-tickets-workbench
```

In the standard view, open **Agent settings → Plugins → Workbenches → Import workbench**.
Choose the zip, then click **Open** on **Org Tickets**.

Choose an organization and create a ticket. Open it, move it to **In progress** and add a progress note. Close and reopen the Workbench to see the saved ticket. Removing the Workbench from Agent settings leaves the ticket in the organization.
