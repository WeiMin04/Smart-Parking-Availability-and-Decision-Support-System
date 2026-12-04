# Parkwise — Manual VoiceOver Checklist

Status: **NOT YET EXECUTED.** This checklist is a test procedure. No VoiceOver session has been recorded for this build, so none of the items below may be reported as passed until a person carries them out and fills in the results table.

Automated checks (axe-core, `e2e/a11y.e2e.mjs` and `e2e/admin.e2e.mjs`) cover only rules that a machine can evaluate. They cannot confirm that announcements are understandable, that reading order makes sense, or that focus moves where a screen-reader user expects.

## Set-up

- macOS with VoiceOver (Cmd+F5), Safari or Chrome; record the macOS, browser and VoiceOver versions.
- Run against the disposable database only: `cd backend && node scripts/prepare-e2e-db.js`, then start the backend with `TEST_DB_NAME=parkwise_e2e` and the frontend with `npm run dev`.
- Use the driver and admin accounts in `e2e/.e2e-accounts.json` (do not copy the passwords into this file).
- Navigate with VO+arrow keys, Tab/Shift+Tab, the rotor (VO+U) for headings, landmarks, links and form controls.

## Checks

| # | Area | Steps | Expected result |
|---|------|-------|-----------------|
| 1 | Landing page | Open the rotor, list headings and landmarks. | One `h1`; logical heading levels; banner, main and footer landmarks are announced. |
| 2 | Sign-in dialog | Activate "Sign in". | Focus moves into the dialog; the dialog title is announced; the "Sign in / Create account" buttons announce their pressed state; Esc closes and returns focus to the trigger. |
| 3 | Form errors | Submit the sign-in form empty, then with a wrong password. | The error message is announced without moving focus manually. |
| 4 | Forgot password | Open "Forgot password?" and submit an address. | The neutral confirmation (or "email not set up") message is announced; it does not reveal whether the account exists. |
| 5 | Reset link | Open `/#reset=<token>` from a test email. | The reset dialog opens with the new-password field labelled; success is announced. |
| 6 | Header | Tab through the header. | The bell announces its unread count ("Notifications, 3 unread"); the account button announces initials and name. |
| 7 | Mall directory | Move through mall cards. | Each card's name, crowding label (described as an estimate, not occupancy) and buttons are announced in order; "Show more" announces expanded/collapsed. |
| 8 | Mall detail dialog | Open "View parking info". | Title announced; the parking-rate block reads the verification status (for example "Rate not officially verified"); Esc closes and returns focus. |
| 9 | Compare | Add two malls and open the comparison. | Each column is reachable; estimated cost reads with its basis and verification footnote; "Remove from compare: <name>" is announced. |
| 10 | Trip conflict dialog | With an active trip, plan a second trip. | The conflict dialog title and both choices are announced; focus is trapped inside until it closes. |
| 11 | User Guide | Open the help button. | The guide panel is announced as a dialog and can be closed with Esc. |
| 12 | Notifications | Open alerts and "View all alerts". | Unread state is announced; each alert reads as one item. |
| 13 | Profile | Change the password. | Field labels and validation messages are announced; success is announced. |
| 14 | Session ended | In a second browser, use Profile → "Sign out of all devices"; then act in the first browser. | The "Your session has ended…" notice is announced after the next request. |
| 15 | Admin navigation | Sign in as admin and use the rotor. | Admin navigation items and page headings are announced; the current page is identifiable. |
| 16 | Admin Users | Move to a role drop-down. | It announces "Role for <name>". |
| 17 | Admin Rates | Open the Rates page and edit a rate. | Coverage figures read with their labels; the table caption is announced; the form fields, steps fieldset and the "force downgrade" checkbox are labelled; validation errors are announced. |
| 18 | Zoom and reflow | Browser zoom 200% and 400% on the home and Rates pages. | No content is lost; no horizontal scrolling except for data tables. |

## Results (fill in when executed)

| # | Date | Tester | macOS / browser / VoiceOver | Result (pass / fail / not applicable) | Notes |
|---|------|--------|-----------------------------|---------------------------------------|-------|
| 1–18 | — | — | — | Not executed | — |
