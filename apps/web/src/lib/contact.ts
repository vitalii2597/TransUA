// Placeholder contact channels — swap for the real phone/Viber/Telegram before launch.
// This is intentionally not localized: a phone number and messenger links read the same in every language.
export const CONTACT = {
  phoneDisplay: '+XX XXX XXX XXX',
  phoneHref: 'tel:+XXXXXXXXXXX',
  viberHref: 'viber://chat?number=%2BXXXXXXXXXXX',
  telegramHref: 'https://t.me/REPLACE_ME',
};

// Data controller shown in the privacy policy. Placeholder until launch: put the registered company
// name (and org. number), its address and a mailbox someone actually reads.
export const LEGAL = {
  company: 'TransUA',
  city: 'Oslo, Norway',
  privacyEmail: 'privacy@transua.no',
  supportEmail: 'support@transua.no',
};

// How long the API keeps contact details on seat / parcel requests after their run returns, before
// it anonymizes them (REQUEST_ARCHIVE_YEARS / REQUEST_UNCONFIRMED_DAYS in apps/api/.env). The
// privacy policy quotes these, so change both places together.
export const REQUEST_ARCHIVE_YEARS = 3; // CONFIRMED requests
export const REQUEST_UNCONFIRMED_DAYS = 365; // NEW and CANCELLED requests
// Auto-delete timer set in the staff Telegram group (a Telegram setting, not code: keep it switched on).
export const TELEGRAM_AUTODELETE_MONTHS = 1;
