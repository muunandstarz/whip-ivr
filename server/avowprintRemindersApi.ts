import { avowPrintSigningService } from "./avowprintSigningService";
import { createAvowReminderHandler } from "./avowprintReminders";

export const avowprintSigningReminderHandler = createAvowReminderHandler({
  sweep: taskUid => avowPrintSigningService.reminderHeartbeat(taskUid),
});
