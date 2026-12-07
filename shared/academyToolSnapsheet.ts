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
  "videoUrl": "/api/academy-tools/tools-snapsheet-exposures/video",
  "captionsUrl": "/api/academy-tools/tools-snapsheet-exposures/captions",
  "transcriptUrl": "/api/academy-tools/tools-snapsheet-exposures/transcript",
  "duration": 114.12,
  "chapters": [
    {
      "title": "Contact",
      "start": 0
    },
    {
      "title": "Exposure",
      "start": 64.8
    }
  ],
  "transcript": [
    {
      "title": "Create a contact",
      "text": "Start in Contacts by reviewing the existing names to avoid duplicates. On this claim, the list includes Mauricio Hernandez and MetroCars Leasing Corporation. Choose Add Contact, then Person. We'll use Alex TrainingContact, our clearly labeled training person. Enter Alex in First Name and TrainingContact in Last Name. Review Relation to Insured and choose a value only when the person's actual relationship is known. Record attorney representation, contact restrictions, and minor status from confirmed information. Keep unknown optional details blank, or use an explicit unknown choice when available. Add a contact method and address when supported information is available. Mark a preferred method when that preference is known. For this contact, we'll leave optional details blank. Review the completed fields, select Save, then verify Alex TrainingContact appears in Contacts with the details you entered."
    },
    {
      "title": "Create an exposure",
      "text": "From Claim Details, find Injured Person Exposures and choose Add New. Select Bodily Injury as the exposure type. Choose Third Party for this example, then select Alex TrainingContact from the existing injured-person list. Reusing the contact keeps the person linked correctly instead of creating a duplicate. Coverage links the exposure to applicable policy coverage. Review the policy, vehicle, and date of loss before making that selection. This test policy lists a different vehicle, so we'll leave Coverage unselected rather than attach an unsupported coverage. Review the exposure type, loss party, and injured person, then choose Create Exposure. Wait for the save to finish and verify the new Bodily Injury exposure is linked to Alex TrainingContact."
    }
  ]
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
  "duration": 324.12,
  "chapters": [
    {
      "title": "Create and verify a training reserve",
      "start": 0.0
    },
    {
      "title": "Prepare and discard a Payments Dev practice request",
      "start": 53.04
    },
    {
      "title": "Record a notification-only training payment",
      "start": 188.64
    },
    {
      "title": "Clarify Date Issued and confirm financial cleanup",
      "start": 262.68
    },
    {
      "title": "Save the financial File Note and verify History",
      "start": 278.36
    }
  ],
  "transcript": [
    {
      "title": "Create and verify a training reserve",
      "text": "A reserve is an estimate of the claim's expected cost based on the information available. Keep it current as the file develops. In financials, use the plus beside reserves. Choose add reserve, then select the Toyota Corolla exposure. Check the vehicle and claimant before entering an amount. For this vehicle damage example, choose claim as cost type and insured vehicle damage as category. Current shows zero. Enter five dollars in new. New is the target reserve, not an additional five dollars. Change shows the difference. Add a clear comment. Test for training purposes, five dollar reserve, reverse after recording. Review the exposure, coding, new amount, and change, then save. Verify the saved reserve in financials. This is a real ledger entry even on a test claim. I'll reverse the training financial entries off camera when the recording is complete."
    },
    {
      "title": "Prepare and discard a Payments Dev practice request",
      "text": "In Slack, open Payments Dev and choose Payment Request Form. We're preparing a five dollar practice request, and we'll close it without submitting. Enter the payee's correct name. This example is labeled Test for Training Do Not Pay. Select Whip under Paid From. Enter five dollars and choose Check. Choose Standard Priority. Urgent is only for a payment needed before the next scheduled Tuesday or Friday. Set Mail for the actual delivery method. This exercise uses N/A. Property is only for property-related expenses. Use Claim Type only for Assurant requests. Choose Market and Accounting Class for the actual expense. Rockville and Vehicles are practice selections here. Copy the claim number and full VIN from Snapsheet and add the direct claim link. Use the verified driver name when available. This test exposure has no driver linked, so we'll leave that field blank. To add support, choose Upload File, then Upload File again in Slack's file picker. Select the correct document and confirm it appears on the request. Our process requires supporting documentation even though Slack labels this field optional. This clearly labeled training file has zero dollars due. For a real request, attach the approved invoice, release, or other support for the actual expense. Use additional information for delivery details and concise payment instructions. Review the payee, amount, funding source, method, delivery, claim information, and attachment before submitting a real approved request. We are closing this practice form and confirming leave. It has not been submitted for payment. For a real completed payment, Sandra adds the paid reaction and posts the check images. Match the actual date, payee, amount, and payment reference to that completion evidence. Then record the payment in Snapsheet Financials as notification only, and add a claim note linking the request, payment entry, and support"
    },
    {
      "title": "Record a notification-only training payment",
      "text": "In financials, use the plus beside payments. Select the payee from the claims contacts. Here I'm selecting Metro Cars Leasing Corporation. Choose the method that matches the completed payment. This five dollar training entry uses EFT. Set notification only to yes. Snapsheet records the payment for claim accounting. The funds originate outside Snapsheet. On a real payment, use the actual issue date and supporting payment evidence. This training entry has no issue date because no funds were sent. Next, add the Toyota Corolla exposure. Choose claim, insured vehicle damage, then partial for this example. Choose partial or final to match the actual transaction. Available reserve is five dollars. Enter five dollars as payment amount. Remaining reserve becomes zero. Add a comment stating, \"Test for training purposes, notification only, no funds issued,\" and reverse after recording. Continue to review. Check the payee, exposure, coding, five dollar total, method, and notification only yes. Save once, then verify the saved payment transaction. These are real financial records, so I'll reverse the training entries off camera."
    },
    {
      "title": "Clarify Date Issued and confirm financial cleanup",
      "text": "SnapSheet automatically filled date issued on the saved training record even though we left the input blank. That date is not proof that money was sent. This notification was canceled and the training reserve was returned to zero off-camera"
    },
    {
      "title": "Save the financial File Note and verify History",
      "text": "Finish by adding a claim note to the correct exposure. Choose the note type and category for a financial file review, not an unrelated phone call default. Use four clear headings: file summary, claim summary, pending tasks, and next steps. Include the actual payee, amount, payment date and reference, links to the request and support, and the matching notification entry. This training note records the canceled notification, the reserve reversal, the unsent Slack practice request, and that no funds were issued. Review it, choose the appropriate follow-up, then save. Verify the saved note in history."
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
