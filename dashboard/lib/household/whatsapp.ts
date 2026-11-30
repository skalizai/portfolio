/**
 * WhatsApp needs a number in international form with digits only, such as 923001234567. Staff
 * numbers are usually written the Pakistani way (0300-1234567), so those get Pakistan's code.
 * Returns null when there's no usable number.
 */
export function whatsappNumber(phone: string): string | null {
  let digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = `92${digits.slice(1)}`;
  else if (/^3\d{9}$/.test(digits)) digits = `92${digits}`;
  digits = digits.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** The note sent with a payslip. */
export function payslipMessage({ name, period, net }: { name: string; period: string; net: string }): string {
  return `Assalam o Alaikum ${name}, your payslip for ${period} is attached. Net pay: ${net}.`;
}

/** Opens a WhatsApp chat with this number (or lets you choose one), with the message typed in. */
export function whatsappLink(number: string | null, text: string): string {
  return `https://wa.me/${number ?? ""}?text=${encodeURIComponent(text)}`;
}
