import { LegalPage } from '@/components/legal/LegalPage';

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="Last updated: December 2026"
      sections={[
        {
          heading: '1. Data We Collect',
          body: 'We collect your name, email address, phone number, and preferred language when you register. When you book a trip or send a parcel, we also store booking details, addresses, and payment method (cash only). When you send a seat request or a parcel pickup request from our website (no account needed), we store the name, phone number(s), pickup address or route, chosen trip and any comment you give us.',
        },
        {
          heading: '2. How We Use Your Data',
          body: 'Your data is used solely to provide the TransUA service: booking trips, processing parcel orders and pickup requests, and contacting you about them. The legal basis is taking steps at your request before and while performing our contract with you (GDPR Art. 6(1)(b)). We do not sell your data to third parties.',
        },
        {
          heading: '3. Who Receives Your Data',
          body: 'We share your data only with service providers that help us run TransUA: our hosting providers (website and database), SendGrid (password reset emails) and Telegram (Telegram Messenger Inc.). When you send a seat or parcel pickup request, its details (name, phone number(s), pickup address or route, trip and comment) are sent to our staff through a private Telegram chat so we can call you back quickly. Telegram may process this data outside the EEA.',
        },
        {
          heading: '4. Data Retention',
          body: 'We retain your account data for as long as your account is active. You may delete your account at any time from your dashboard, which permanently removes the personal data stored with your account. Requests sent without an account are kept only as long as we need them to arrange and complete the trip or parcel delivery. On request we delete them, together with the copies in our staff Telegram chat.',
        },
        {
          heading: '5. Your Rights (GDPR)',
          body: 'You have the right to access, correct, or delete your personal data. You may also request a copy of your data or restrict its processing. To exercise these rights, contact us at privacy@transua.no. You may also complain to your data protection authority (in Norway: Datatilsynet).',
        },
        {
          heading: '6. Cookies',
          body: 'We use only essential cookies necessary for authentication (access token and refresh token). We do not use tracking or advertising cookies.',
        },
        {
          heading: '7. Contact',
          body: 'TransUA · Oslo, Norway · privacy@transua.no',
        },
      ]}
    />
  );
}
