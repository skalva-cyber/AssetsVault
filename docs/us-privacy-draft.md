# DRAFT – U.S. privacy wording for AssetsVault (not published)

**Status: proposal for Srinivas to review with a lawyer. Nothing here is on the live privacy page.**
AssetsVault does not claim compliance with any U.S. state privacy law (CCPA / CPRA, Virginia, Colorado or others)
or with India's DPDP Act. Whether those laws apply at all depends on facts a lawyer has to check (for example
the operator's revenue, the number of people whose data is processed, and whether the app is a business at all).

## Proposed text for a "If you live in the United States" section

> **Your data.** AssetsVault keeps the details you enter about your family's assets and identity papers, the
> documents you upload, the email addresses of your family members, and a record of changes. We use them only
> to run the vault for your family: showing them to your family members, emailing change alerts and the quarterly
> summary, and the features you switch on (such as the statement reader).
>
> **No sale, no sharing for advertising.** We do not sell your personal information and do not share it for
> cross-context behavioral advertising. We do not use it to profile you.
>
> **Sensitive details we keep less of.** For a Social Security number we keep only the last 4 digits, and the
> app refuses a full number. Bank and loan account numbers are limited to their last 4 digits. Please do not upload
> a photo of a Social Security card.
>
> **Encryption, and what it does not do.** Documents are encrypted on your device before they are uploaded.
> In the default sign-in (emailed code, no family passphrase) the key that unlocks them is kept with your
> family's record, protected by database access rules, so this is not "zero-knowledge" encryption: someone who
> gained full access to the database could read them. [Update this sentence if the optional family passphrase
> ships.]
>
> **Your choices.** Any adult member can download everything the family stored (Settings > Data). An admin can
> delete the family vault. You can ask us to tell you what we hold about you, to correct it or to delete it by
> writing to [contact email – to be confirmed]. We will not treat you differently for asking.
>
> **Where data is kept.** [Supabase region – to be confirmed], with email delivered by Brevo.

## Open questions for the lawyer

1. Does any U.S. state law apply to the operator today, and if so which? (Thresholds differ by state.)
2. Contact details and the response time to promise (the current draft in PR #12 says 30 days).
3. Whether an "authorized agent" process and an appeal process are needed for Virginia / Colorado-style laws.
4. How to describe the default key storage (see "Encryption") so it is accurate and not misleading.
5. Whether children's data (minors in a family) needs extra wording (COPPA applies to services directed at
   children under 13; family members are entered by a parent).
