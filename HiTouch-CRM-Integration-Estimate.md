# Vendor Portal–CRM Integration

## Assessment and estimate

Prepared for HiTouch Events · December 2026

### Summary

The proposed integration is a good fit for the existing vendor portal. Vendors can continue to manage their information in the portal, while the portal sends updates and documents to HiTouch’s CRM and displays CRM-owned details such as vendor status, preferred status, event bookings, and payment status.

The CRM endpoint and its operations are described as live and ready. The work is therefore primarily on the portal side; no CRM-side changes are anticipated based on the integration brief.

### What the work includes

- Add a HiTouch vendor ID to the portal’s vendor records and retain the ID returned by the CRM.
- Map the portal’s existing vendor profile and document information to the CRM format.
- Add any agreed vendor profile fields that are not currently collected by the portal.
- Send profile changes and new documents through a server-side queue, with retries and per-vendor request sequencing.
- Retrieve vendor details and event engagements on a scheduled basis, and present CRM-owned values as read-only in the portal.
- Link existing CRM vendors to portal accounts at launch, using email as the initial match.
- Test the connection and the brief’s checklist, including document upload and repeat-update behavior.

### Fit and items to align

The portal already has server-side profile and document workflows, separate vendor data storage, and scheduled-job support. The integration can build on these patterns.

Some data in the brief is not currently collected in the portal, including items such as legal business name, payment preferences, insurance coverage, and certification details. The final field list should be agreed before implementation so the portal collects only information HiTouch needs.

The portal currently accepts PDF, JPEG, and PNG uploads up to 8 MB. The brief allows files up to 10 MB and also lists HEIC, DOC, and DOCX. We should confirm whether those extra formats and the larger limit are required for launch.

The portal and CRM have separate status and event records. CRM status, preferred status, bookings, and payment status will be treated as CRM-owned and displayed read-only; the existing portal account and job workflows will remain in place.

### Security and data handling

- The CRM endpoint and shared key will be stored as server-side deployment secrets. The key will not be exposed in browser code, committed to the repository, or written to logs.
- Requests will be made over HTTPS from server-side code.
- The integration will not send bank account or routing numbers, or full tax ID numbers. The portal’s existing tax ID data will not be included in CRM requests.
- Documents will be sent only through the agreed CRM integration flow.

### Estimate

| Work | Estimated effort |
| --- | ---: |
| Confirm field mapping and integration behavior | 3–5 hours |
| Add CRM ID and any agreed vendor data fields | 5–9 hours |
| Implement queued profile and document sync with retry handling | 8–12 hours |
| Implement scheduled CRM read-back and portal display | 7–10 hours |
| Link existing vendors and complete integration testing | 6–9 hours |
| **Total** | **32–45 hours** |

This is approximately **4–6 working days** of development and testing. The estimate assumes the CRM endpoint remains available as described, required credentials and test access are provided promptly, and the final vendor field list is agreed before implementation. Adding all currently missing profile fields or supporting the full additional document format list may move the work toward the upper end of the range.

Calendar duration may be longer than the estimated working days if access, field decisions, or client acceptance testing are delayed.

### Client confirmations to begin

1. Confirm which of the additional vendor fields should be collected in the portal for launch.
2. Confirm whether the portal should support the CRM’s full 10 MB limit and HEIC, DOC, and DOCX formats.
3. Confirm how HiTouch would like potential duplicate matches handled during the initial vendor-linking step.
4. Provide the shared key through a secure channel so it can be added to server-side deployment secrets.
5. Approve creation of a temporary test vendor for the integration checklist and its removal after testing.

### Acceptance checks

The integration will be ready for client review when profile updates and documents reach the CRM, the CRM vendor ID is retained, read-back data appears correctly as read-only, and the agreed test checklist passes.
