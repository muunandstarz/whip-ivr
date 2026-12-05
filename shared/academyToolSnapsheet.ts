// Approved queues/details narration and measured output chapter timing; no media bytes.
import type { ToolMedia } from "./academyToolsCatalog";
export const SNAPSHEET_QUEUES_DETAILS_MEDIA: ToolMedia = {
  videoUrl: "/api/academy-tools/tools-snapsheet-queues-details/video",
  captionsUrl: "/api/academy-tools/tools-snapsheet-queues-details/captions",
  transcriptUrl: "/api/academy-tools/tools-snapsheet-queues-details/transcript",
  duration: 112.44,
  chapters: [
    { title: "Work Queues and priorities", start: 0 },
    { title: "Claim details, tags and TNC fields", start: 52.16 },
  ],
  transcript: [
    {
      title: "Work Queues and priorities",
      text: "Snapsheet is our claim file and daily work queue. Start in Work Queues, then My Queues to see the work assigned to you. Team Queues and All Queues give a broader view. They do not make someone else's task yours. The Tasks, Exposures, and Claims tabs organize the same work at different levels. In Tasks, look at the task item, priority, escalation, service level clock, and task age together. Assignment age and exposure age answer different questions, so don't confuse them with the age of the task. Use a category such as communication to narrow the list, then clear selection to restore the full view. Before opening an item, read the full claim number and the person or vehicle involved. A queue row is a starting point, not proof that the claim or exposure is still open.",
    },
    {
      title: "Claim details, tags and TNC fields",
      text: "Inside the claim, use the full claim number and date of loss to orient yourself. Claim summary gives the big picture, including the exposures and their assigned adjusters. Claim details holds the loss information, reservation details, recorded liability determination, and supporting facts. Read the status and tags, but use the underlying file evidence for the decision. Look here in the transportation network company and market data section for app status and the rideshare coverage period, coverage status, and carrier. These are separate fields. A blank carrier or coverage status field is not a coverage decision, and an offline tag is not a substitute for the applicable evidence. Financials, contacts, photos and documents, and history are reached from the same sidebar. Use history for the sequence of notes, communications, and changes. Keep the claim file, claims desks document tools, and any operational boards distinct.",
    },
  ],
};

// Approved exposures narration and measured final output chapter timing; no media bytes.
export const SNAPSHEET_EXPOSURES_MEDIA: ToolMedia = {
  videoUrl: "/api/academy-tools/tools-snapsheet-exposures/video",
  captionsUrl: "/api/academy-tools/tools-snapsheet-exposures/captions",
  transcriptUrl: "/api/academy-tools/tools-snapsheet-exposures/transcript",
  duration: 120.28,
  chapters: [
    { title: "Vehicle exposures", start: 0 },
    { title: "Injury exposures and ownership", start: 60.4 },
  ],
  transcript: [
    {
      title: "Vehicle exposures",
      text: "An exposure is the part of the claim for a particular vehicle, person, or other claimed loss. A single accident can have several exposures with different owners, adjusters, and statuses. From Claim Summary, choose the vehicle row you actually need. On the vehicle exposure, read the claimant, loss party, assigned adjuster, and current status before working. In Details, look here for the full VIN, vehicle affiliation, vehicle description, damage information, and vehicle location. Use the matching vehicle record. A model name alone is not enough. The tabs separate negotiation, vendor assignments, dispatch services, total loss, estimates, photos and docs, and history. Open the appropriate section rather than treating the claim-level attachment list as the only place evidence can live. Don't create a second exposure just because you haven't checked the existing ones.",
    },
    {
      title: "Injury exposures and ownership",
      text: "For an injury item, open the injured person's exposure, not the damaged vehicle's exposure. Check the person and assigned adjuster again. One claimant may appear in both a vehicle exposure and an injury exposure. The injury details page separates the injured person, claimant, attorney, and recorded injury information. Its tabs include injury evaluation, negotiation, vendor assignments, photos and docs, and history. These are exposure-specific views. A blank treatment or injury field is missing information, not a medical finding. Likewise, a blank coverage field does not establish that benefits are unavailable. Use the actual demand, medical evidence, and applicable coverage record when doing the review. Keep your note, attachments, and next action tied to the right person and exposure. Return to Claim Summary when you need to check the whole accident, the other exposures, or who owns the next step",
    },
  ],
};

// Approved unsaved Notes demonstration and measured final output timing; no media bytes.
export const SNAPSHEET_NOTES_MEDIA: ToolMedia = {
  videoUrl: "/api/academy-tools/tools-snapsheet-notes/video",
  captionsUrl: "/api/academy-tools/tools-snapsheet-notes/captions",
  transcriptUrl: "/api/academy-tools/tools-snapsheet-notes/transcript",
  duration: 87.8,
  chapters: [
    { title: "Write a useful claim note", start: 0 },
  ],
  transcript: [
    {
      title: "Write a useful claim note",
      text: "Open the claim and choose Add New Note from the right-hand toolbar. Before writing, check the note type, contact type, who was contacted, and selected exposure. Don't let a default attach the note to the wrong vehicle or person. Select Template opens the actual note library with contact, file review, injury, property damage, processing, and recovery templates. Choose the one that matches the event, then complete the relevant fields. For a file review, I use four headings: file summary, claim summary, pending tasks, and next steps. File summary includes the date of loss, location, supported liability position, coverage and rideshare status, and applicable limits. Claim summary contains short, factual bullets. Pending tasks names what is missing or waiting. Next steps says who owns the action and when it should happen. For a call, record the purpose, date and time, participants, outcome, commitments, and next action. Keep reported statements separate from your supported findings. Use the full claim number and identify the source behind a material conclusion. WIP-produced records in Drive+ are authoritative. You do not ask the member to reconfirm them. The follow-up choice is separate from the note text. In your live work, finish the note and use Save. This recording closes the unsaved entry without adding a note to the claim.",
    },
  ],
};

// Parent-approved financials narration and measured final native chapter timing; no media bytes.
export const SNAPSHEET_FINANCIALS_MEDIA: ToolMedia = {
  "videoUrl": "/api/academy-tools/tools-snapsheet-financials/video",
  "captionsUrl": "/api/academy-tools/tools-snapsheet-financials/captions",
  "transcriptUrl": "/api/academy-tools/tools-snapsheet-financials/transcript",
  "duration": 127.84,
  "chapters": [
    {
      "title": "Read the financial overview",
      "start": 0.0
    },
    {
      "title": "Trace transactions and status",
      "start": 61.32
    }
  ],
  "transcript": [
    {
      "title": "Read the financial overview",
      "text": "Open financials from the claim sidebar and start with overview. The summary is grouped by person and exposure with separate claim cost, adjusting cost, and defense and containment cost rows. Read across the column headings, reserves, available reserves, payments, pending payments, recovery reserves, recoveries, and net incurred. A reserve is not a payment, and a pending payment is not the same as an issued or cleared payment. Compare the exposure totals with the claim total so you know whether an amount belongs to one vehicle, an injury exposure, or the entire claim. Use the views filter when you need a narrower review. The table is financial activity, not a replacement for the applicable policy limits or settlement authority. Before changing any financial entry in your own work, identify the correct exposure, cost category, and supporting documentation. Here we are reading the existing file, not creating a reserve or issuing money"
    },
    {
      "title": "Trace transactions and status",
      "text": "Next, open Transactions. The filters let you narrow by originator, status, date, exposure, cost category, and transaction type. Each row has a transaction identifier, amount, change, remaining reserve, and status. Open an existing row to trace what that entry actually represents. In a payment's details, look at the payment method, notification only setting, issue information, payment items, exposure, payee, and reserve change. The activity log gives the recorded creation and status transitions. Submitted is a workflow status. It does not by itself prove that a check cleared. The recorded transaction date and its creation date can differ, and an older payment item can describe the exposure as it stood then. Use the current exposure page for its current status. Keep the exact transaction identifier in your review note when you need someone else to find the same entry. We do not use action or submit a financial change in this walkthrough."
    }
  ]
};

// Parent-approved email narration and measured final native chapter timing; no media bytes.
export const SNAPSHEET_EMAIL_MEDIA: ToolMedia = {
  "videoUrl": "/api/academy-tools/tools-snapsheet-email/video",
  "captionsUrl": "/api/academy-tools/tools-snapsheet-email/captions",
  "transcriptUrl": "/api/academy-tools/tools-snapsheet-email/transcript",
  "duration": 170.56,
  "chapters": [
    {
      "title": "Compose and find the claim email",
      "start": 0.0
    },
    {
      "title": "Choose and finish an email template",
      "start": 57.16
    },
    {
      "title": "Forward Gmail correspondence to the correct claim email",
      "start": 109.76
    }
  ],
  "transcript": [
    {
      "title": "Compose and find the claim email",
      "text": "From the correct claim or exposure, choose New Email on the right-hand toolbar. Check the selected exposure before choosing the recipient. The composer has separate To, CC, BCC, and Subject fields. Use the full claim number in the subject so the correspondence can be recognized outside Snapsheet as well. Look here for the envelope icon beside the exposure selector. Its tooltip says, \"Copy the email address for this thread.\" Use that native control to obtain the specific claim or thread address rather than guessing an address from the claim number. When you need that address in a letter or a manual forward, copy it from the actual file. The attachment control and the body editor are below the addressing fields. Check the audience and attachment scope before sending. An injury packet and a vehicle repair attachment are not interchangeable."
    },
    {
      "title": "Choose and finish an email template",
      "text": "Select Template opens Snapsheet's email library. Use the search box or the categories to find the message you need. Acknowledgment, status follow-up, injury, property damage, recovery, or another appropriate purpose. Choosing a template inserts it into the unsent composer. It is still a draft. Replace any unresolved placeholders, check that the greeting and subject fit the recipient, and inspect the links and attachments you intend to send. Don't send an acknowledgment simply because it is easy to find if the file is already at a different stage. The follow-up choice is available separately. Send is the final delivery action. Selecting a template is not sending an email. In this recording, we close the unsent composer. No customer message is sent, and no receipt is being demonstrated."
    },
    {
      "title": "Forward Gmail correspondence to the correct claim email",
      "text": "When correspondence arrives in Gmail, open the message for the correct claim. Match the full claim reference, sender, and subject before forwarding anything. Eight attachments are included. Review their full names in the forwarding draft. Choose Forward. In To, enter the thread address obtained from the native copy control for the correct claim and exposure. Do not derive it from the claim number or substitute another exposure's address. Gmail may display Claims Team instead of the full address. Double-click the recipient chip to inspect the complete address, then close that menu. The forwarded message retains its original sender, date, subject, and body. Review the attachment names and make sure the packet belongs with this exposure. Check To, CC, and BCC before delivery. Send is a separate final action, not the result of choosing Forward. Here we discard the unsent draft. No forwarding delivery or claim receipt is being demonstrated."
    }
  ]
};
