/**
 * UPI: paying a friend back from the Budget tab.
 *
 * The app opens the phone's UPI app (GPay, PhonePe, Paytm…) with the payee,
 * amount and a note filled in. It can't tell whether the payment went through
 * (only the banks and the UPI app know), so afterwards we always ask.
 */

/** "name@bank": letters, digits, . _ - before the @, a bank handle after. */
const UPI_ID_RE = /^[a-z0-9._-]{2,}@[a-z][a-z0-9.-]{1,}$/;
export const MAX_UPI_ID = 100;

export const normalizeUpiId = (value) => (value || '').trim().toLowerCase();

export const isValidUpiId = (value) => {
  const id = normalizeUpiId(value);
  return id.length <= MAX_UPI_ID && UPI_ID_RE.test(id);
};

/** UPI only moves rupees. */
export const isRupee = (currency) => currency === '₹' || currency === 'INR';

/**
 * upi://pay link for a person-to-person payment.
 * @param {{ upiId: string, name?: string, amount: number, note?: string }} p
 */
export function upiPayLink({ upiId, name, amount, note }) {
  const params = [
    ['pa', normalizeUpiId(upiId)],
    ['pn', (name || '').trim().slice(0, 40)],
    ['am', (Math.round(Number(amount) * 100) / 100).toFixed(2)],
    ['cu', 'INR'],
    ['tn', (note || '').trim().slice(0, 50)],
  ].filter(([, v]) => v);
  return `upi://pay?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
