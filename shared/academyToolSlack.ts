// Parent-approved full canonical Slack narration and measured native chapters; no media bytes.
// Edited genuine public-channel takes; relevant member text appears with owner permission.
// Image pixels and unrelated sidebar entries are hidden; no attachments opened or source writes.
import type { ToolMedia } from "./academyToolsCatalog";
export const SLACK_MEDIA: ToolMedia = {
  "videoUrl": "/api/academy-tools/tools-slack/video",
  "captionsUrl": "/api/academy-tools/tools-slack/captions",
  "transcriptUrl": "/api/academy-tools/tools-slack/transcript",
  "duration": 219.68,
  "chapters": [
    {
      "title": "Find the right public channel",
      "start": 0.0
    },
    {
      "title": "Search VIN last six and reconcile DOL",
      "start": 48.0
    },
    {
      "title": "Read handoffs and locate history/photo references",
      "start": 120.72
    },
    {
      "title": "Recognize billing/member context and stop at the handoff",
      "start": 168.44
    }
  ],
  "transcript": [
    {
      "title": "Find the right public channel",
      "text": "Start in the Public Claims channel. This is where first notices of loss and their replies give the team a shared place to coordinate. Open the channel details and read its purpose. The claims description calls for four-sided pictures, damage pictures, the barcode, mileage, the last six of the VIN, and the driver name. Keep those identifying details together so the next person can connect the post to the right vehicle. Vehicle damage is a separate public channel for damage found during service appointments. Billing escalations is the public route for financial support. Check the purpose before choosing a channel rather than assuming similar names mean the same workflow."
    },
    {
      "title": "Search VIN last six and reconcile DOL",
      "text": "Use search in channel and enter the vehicle's last six. Here, the public claim search uses two nine zero four four six. Keep the channel filter so the results stay in claims. Open the matching first notice of loss and read the parent post before the replies. This is an Atlanta Camry example. A Slack posting date is not automatically the date of loss. The intake's loss field says December second, but its notes contain December third. The recorded statement reply identifies the date of loss as December second. Keep that clarification with the claim rather than silently deciding that one field is correct. The same thread contains the inspection handoff, the report reference, the recorded statement, and the assigned adjuster. It also includes a mileage question. A zero in the original mileage field is not confirmed odometer evidence. Locate the photo references here, but read the actual evidence before making a damage conclusion. Keep your reply in the existing thread so the next handler can follow the same context."
    },
    {
      "title": "Read handoffs and locate history/photo references",
      "text": "Now open Vehicle Damage and read its purpose. This channel asks for the driver name, last six, and a picture of the damaged location when damage is found during service. Search the same last six around the established date of loss. Here, the posting date window starts November twenty-fifth and ends before December fourth. The native search returned no matches. Try the same VIN in this public channel without the date window. That search also returned no matches. Neither result proves there was no prior damage. Posting date filters can miss an earlier event or a later report. Treat Slack as one source of vehicle context, not a complete vehicle history record."
    },
    {
      "title": "Recognize billing/member context and stop at the handoff",
      "text": "Open billing escalations for the financial support context and read its channel purpose. A billing escalation flow post identifies the member, market, invoice, and issue with a billing team handoff and replies. This separate Glen Burnie example requests a fifty dollar per week vehicle damage payment plan after a first payment. It is not the vehicle claim we just searched. The linked list card says New. A request and a new status are not an approved plan or a completed billing decision. Follow the existing thread and use the correct member and invoice context. Do not assume a financial arrangement from the first post alone. Return to claims when you need to continue the claim's own handoff."
    }
  ]
};
