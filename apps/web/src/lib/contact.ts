// Phone, messengers and company details are no longer hardcoded: admins edit them at
// /admin/settings (see lib/siteSettings.ts, which also holds the placeholders shown until then).

// How long the API keeps contact details on seat / parcel requests after their run returns, before
// it anonymizes them (REQUEST_ARCHIVE_YEARS / REQUEST_UNCONFIRMED_DAYS in apps/api/.env). The
// privacy policy quotes these, so change both places together.
export const REQUEST_ARCHIVE_YEARS = 3; // CONFIRMED requests
export const REQUEST_UNCONFIRMED_DAYS = 365; // NEW and CANCELLED requests
// Auto-delete timer set in the staff Telegram group (a Telegram setting, not code: keep it switched on).
export const TELEGRAM_AUTODELETE_MONTHS = 1;
