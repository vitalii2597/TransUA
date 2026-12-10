// class-transformer helpers shared by the public request DTOs (booking and parcel requests).

// Customers paste numbers like "+380 (95) 324 10 20" or "0047…"; keep only + and digits,
// and write the international 00 prefix as + so per-phone limits see one number.
export const normalizePhone = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/[\s\-().]/g, '').replace(/^00/, '+') : value;
export const PHONE = /^\+?[0-9]{9,15}$/;

// Drop control and invisible formatting characters (e.g. U+202E right-to-left override) that
// could make a name or address render misleadingly in the admin table. Newlines are kept.
export const cleanText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/(?![\n])[\p{Cc}\p{Cf}]/gu, '') : value;
