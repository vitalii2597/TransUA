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
};

// Days the API keeps seat / parcel requests after their run's return date (REQUEST_RETENTION_DAYS
// in apps/api/.env, default 90). The privacy policy quotes it, so change both together.
export const REQUEST_RETENTION_DAYS = 90;
