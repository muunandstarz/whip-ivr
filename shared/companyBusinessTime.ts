/**
 * Public business-time API. The implementation lives beside the confirmed
 * calendar so new-hire notices can reuse it without an import cycle.
 */
export { companyBusinessDaysAfter, previousCompanyBusinessDate } from './companyCalendar.js';
