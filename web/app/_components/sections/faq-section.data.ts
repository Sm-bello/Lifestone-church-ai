export type Faq = { question: string; answer: string };

export const FAQS: readonly Faq[] = [
  {
    question: "What is Lifestone?",
    answer:
      "Lifestone is free, MIT open-source church presentation software built with Tauri v2, React, and Rust. It listens to live sermons offline, detects spoken Bible verses — including paraphrased references — includes 438 downloadable World Mode offline Bible packs, streams synchronized Audio Mode across 147+ languages, bundles 2,938 classic church hymns, and projects via HDMI, NDI, OBS Studio, and vMix.",
  },
  {
    question: "Does Lifestone require an internet connection on Sunday?",
    answer:
      "No. Default Lifestone and every downloaded World Mode Bible pack work 100% offline. Your bundled translations, 2,938 hymns, 344,799 cross-references, motion video themes, and local Whisper voice recognition all run directly on your church computer with zero internet required. Only optional Audio Mode streaming and initial pack downloads use the internet.",
  },
  {
    question: "How do World Mode and the 438 offline Bible packs work?",
    answer:
      "Every build includes 5 bundled translations (KJV, Spanish NTBT, SpaRV, FreJND, and PorBLivre). Toggle World Mode at the top-left to browse 438 additional cleared Bible packs across 272 languages sourced from eBible.org (used with permission / under licence). Download only the pack you need — zero API key required — and it stays 100% offline. Our GitHub catalog syncs monthly with eBible.org, and Lifestone checks quietly using tiny HTTP 304 ETag requests with an optional auto-update toggle that pauses while live or on metered data.",
  },
  {
    question: "Should I download the Standard GPU or Lifestone Lite edition?",
    answer:
      "Choose Standard GPU (~317 MB) if your PC has an Intel Core i3/i5/i7/i9, AMD Ryzen, or dedicated GPU and you want the bundled dual offline Whisper AI models. Choose Lifestone Lite (~47 MB) for budget or older laptops with Intel Pentium, Celeron, Atom, or Core 2 Duo — it ships full projection parity, Motion Video Themes, World Mode, Audio Mode, and 2,938 hymns without heavy local GPU AI overhead.",
  },
  {
    question: "How do Smart Delta Updates work — will I lose my saved sessions?",
    answer:
      "No. When a new version releases, Lifestone downloads a lightweight ~24 MB delta package on Standard (~19 MB on Lite) right in the background instead of forcing a full 317 MB re-download — saving over 90% of your data. The Windows installer defaults to Add/Re-install, keeping your vaulted AI models, Bible database, downloaded World packs, themes, and saved sessions intact.",
  },
  {
    question: "How does Audio Mode and HDMI audio routing work?",
    answer:
      "Open Audio Mode and approve the protected, masked built-in Faith Comes By Hearing / Bible Brain key in Settings → API Keys (used with permission). Pick a language, enable Override Live Screen / Send to Live & NDI to advance verses and chapters automatically as Scripture plays, and choose your HDMI TV or projector from the Audio Output selector.",
  },
  {
    question: "How is Lifestone related to Rhema, and does it work with OBS & vMix?",
    answer:
      "Lifestone is built with gratitude on the MIT-licensed foundation of Rhema by OpenBezal (Copyright (c) 2025 OpenBezal). Alongside plug-and-play HDMI projector detection, it outputs broadcast-ready NDI overlays with alpha transparency for OBS Studio, vMix, and other switchers. Visit our Credits page for full licence details.",
  },
  {
    question: "How much does Lifestone cost?",
    answer:
      "Lifestone is completely free and open source under the MIT License — $0 forever, with no subscriptions, no accounts, and no usage limits.",
  },
];
