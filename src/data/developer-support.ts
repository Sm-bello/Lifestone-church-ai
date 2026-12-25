export type DonationCurrencyCode = "USD" | "GBP" | "EUR" | "NGN"

export interface BankField {
  label: string
  value: string
  mono?: boolean
}

export interface DonationAccountOption {
  currency: DonationCurrencyCode
  badge: string
  railLabel: string
  note: string
  fields: readonly BankField[]
}

export const DEVELOPER_PROFILE = {
  name: "Mohammed Bello Sani",
  role: "Software Engineer & Builder of Lifestone",
  studio: "WHITE HORSE media",
  portraitSrc: "/founder-mohammed-bello-sani.jpg",
  portraitAlt:
    "Mohammed Bello Sani, creator of Lifestone, standing with a Bible",
  selarShowLoveUrl: "https://selar.com/showlove/mohammed-bello-sani1",
  websiteStoryUrl: "https://lifestone-church-ai.vercel.app/about/",
  contactEmail: "calvaryarmies@gmail.com",
  githubUrl: "https://github.com/calvaryarmies/Lifestone-church-ai",
  linkedinUrl: "https://www.linkedin.com/in/mohammed-bello-sani-369a89284",
} as const

export const DEVELOPER_STORY = {
  eyebrow: "About the Developer",
  title: "An Anchor for Every Sanctuary — The Story Behind Lifestone",
  pullQuote:
    "Lifestone was never meant to be a luxury for wealthy booths. Every church—in Nigeria and across the world, rural or urban—needed to be able to download it once and run all of its deep technology offline, completely free forever.",
  paragraphs: [
    "Lifestone began with a quiet leading from the Lord. After years of sharpening my skills as a software engineer, a simple conviction settled on my heart: what if a pastor could step up to preach, call out a Scripture—or simply quote it in the flow of a message—and have the Word of God appear effortlessly on the sanctuary screen in real time?",
    "Excited, I shared the idea with a brother at church. Assuming no one had built anything like it yet, I relaxed. Days turned into two weeks—and suddenly I began seeing new platforms surfacing with that very same core concept. My heart sank. I went before God asking for forgiveness for delaying what He had placed in my hands, wondering if my hesitation had cost me the vision.",
    "Yet as I explored those platforms closely, I noticed a crucial red flag—something completely foreign to what the Lord had impressed upon me. Every one of them was locked behind paid tiers, recurring subscriptions, or constant internet requirements. That was when the true assignment became unmistakable: Lifestone was never meant to be a luxury for wealthy booths. Every church—in Nigeria and across the world, rural or urban—needed to be able to download it once and run all of its deep technology offline, completely free forever.",
    "With fresh resolve, I started building. On GitHub, I discovered the MIT-licensed open-source foundation of Rhema by OpenBezal, forked it, and began re-architecting it for local sanctuaries. For two months progress was slow and heavy—until modern AI-assisted engineering with Google Antigravity unlocked a new gear, allowing us to build fast and build strong.",
    "Then came a humbling moment I will never forget. I visited a local church eager to set up Lifestone on their media computer—only to watch their modest machine struggle to run a heavy GPU build. Walking back to my workspace, I refused to leave smaller congregations behind. I went back to the drawing board and architected Lifestone Lite (~47 MB) so that even older Pentium and Celeron church laptops could run the exact same worship themes, Bible projection, World Mode, and Audio Mode smoothly and without compromise.",
    "Soon after, doors began opening across nations. The BibliaTodo team in Spain wrote asking if their Spanish Bible translation could live inside Lifestone so congregations in Spain and Latin America could read the Scriptures in their own language. We built it in, sent them word, and rejoiced together. Seeing God turn Lifestone into a true anchor for the wider Church, I reached out to eBible.org and Faith Comes By Hearing / Bible Brain in the United States with two requests: first, to let churches download cleared Bibles in hundreds of regional languages 100% free and offline forever; and second, to let Lifestone read Scripture aloud in a congregation’s own tongue while turning verses and chapters automatically on screen—so elderly believers and those unable to read could simply sit in church, listen, and behold the Word of God. Graciously, permission was granted for both (all translations and audio used with permission or under open licence).",
    "Today, Lifestone stands free and open for every sanctuary—and by God’s mercy, there is still more to come as He gives light.",
  ],
  stewardshipNotice:
    "Lifestone and every Bible translation & audio stream inside it are 100% free forever (all Scripture texts and audio used with permission or under open licence). Voluntary gifts support the developer’s time, hardware testing, and hosting — they are never required and never unlock gated features.",
} as const

export const DONATION_ACCOUNTS: readonly DonationAccountOption[] = [
  {
    currency: "USD",
    badge: "🇺🇸 USD",
    railLabel: "US ACH / Wire Transfer (Cleva)",
    note: "Receive USD via ACH or Wire transfer. Add 'Lifestone Support' in the payment memo/reference.",
    fields: [
      { label: "Account name", value: "Mohammed Sani" },
      { label: "Bank", value: "Lead bank" },
      { label: "Account number", value: "216965229437", mono: true },
      { label: "Routing number", value: "101019644", mono: true },
      { label: "Account type", value: "Personal checking" },
      { label: "Account address", value: "1801 Main St., Kansas City, MO 64108" },
    ],
  },
  {
    currency: "GBP",
    badge: "🇬🇧 GBP",
    railLabel: "UK Faster Payments (Auto-converted to USD)",
    note: "Use these details for GBP bank payments (funds received are auto-converted to USD).",
    fields: [
      { label: "Account name", value: "Bridge Building S.A." },
      { label: "Bank", value: "Banking circle s.a." },
      { label: "Account number", value: "75644328", mono: true },
      { label: "Sort code", value: "608382", mono: true },
      { label: "Account type", value: "Business" },
      { label: "Account address", value: "2 Boulevard de la Foire, L-1528 Luxembourg" },
    ],
  },
  {
    currency: "EUR",
    badge: "🇪🇺 EUR",
    railLabel: "SEPA / IBAN Transfer (Auto-converted to USD)",
    note: "Use these details for EUR SEPA or SWIFT transfers (funds received are auto-converted to USD).",
    fields: [
      { label: "Account name", value: "Mohammed Bello Sani" },
      { label: "Bank", value: "Banking circle s.a." },
      { label: "Account number", value: "LU044080000075553744", mono: true },
      { label: "IBAN", value: "LU044080000075553744", mono: true },
      { label: "Swift code", value: "BCIRLULL", mono: true },
      { label: "Account type", value: "Personal" },
      { label: "Account address", value: "2 Boulevard de la Foire, L-1528 Luxembourg" },
    ],
  },
  {
    currency: "NGN",
    badge: "🇳🇬 NGN",
    railLabel: "Direct Nigerian Bank Transfer (Naira)",
    note: "Instant local transfer from any Nigerian banking app with zero gateway fee.",
    fields: [
      { label: "Account name", value: "MOHAMMED BELLO SANI" },
      { label: "Bank", value: "Fidelity Bank" },
      { label: "Account number", value: "6686900233", mono: true },
    ],
  },
] as const

export function formatAccountDetailsForClipboard(account: DonationAccountOption): string {
  const header = `Lifestone Developer Support (${account.currency} — ${account.railLabel})`
  const rows = account.fields.map((f) => `${f.label}: ${f.value}`)
  return [header, ...rows].join("\n")
}
