/**
 * Agency phone numbers, India first: people type the 10-digit number after a
 * fixed +91. Stored as "+91 98765 43210"; WhatsApp is sent as "+919876543210"
 * (the backend keeps digits with the country code).
 */

/** The 10-digit local number from anything typed or stored ("+91 98765-43210", "098765…"). */
export function localDigits(value) {
  let d = String(value || '').replace(/\D/g, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  if (d.length > 10 && d.startsWith('0')) d = d.replace(/^0+/, '');
  return d.slice(0, 10);
}

/** "98765 43210" while typing. */
export function prettyLocal(digits) {
  const d = localDigits(digits);
  return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

export const isFullNumber = (digits) => localDigits(digits).length === 10;

/** For saving: phone "+91 98765 43210" (or null). */
export const phoneForSave = (digits) => (isFullNumber(digits) ? `+91 ${prettyLocal(digits)}` : null);

/** For saving: WhatsApp "+919876543210" (or null). */
export const whatsAppForSave = (digits) => (isFullNumber(digits) ? `+91${localDigits(digits)}` : null);

/** The form's numbers from a saved agency: { phone, whatsApp, whatsAppSame }. */
export function numbersFrom(agency) {
  const phone = localDigits(agency?.phone);
  const whatsApp = localDigits(agency?.whatsApp);
  // New agency: WhatsApp on the phone number by default. Saved one: as it was.
  const whatsAppSame = !agency || (!!whatsApp && whatsApp === phone);
  return { phone, whatsApp: whatsAppSame ? '' : whatsApp, whatsAppSame };
}
