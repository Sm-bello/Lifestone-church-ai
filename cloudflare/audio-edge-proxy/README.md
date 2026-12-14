# Lifestone Audio Edge Metadata Proxy (Cloudflare Worker)

Thin Cloudflare Edge proxy that caches Bible Brain **metadata directory responses** (`/api/languages`, `/api/languages/search/*`, `/api/bibles`, `/api/bibles/:id`, `/api/bibles/filesets/:id/copyright`, `/api/timestamps/:fileset/:book/:chapter`, `/api/download/list`) at Cloudflare's edge while strictly passing through chapter audio/text streams with `Cache-Control: no-store` (100% compliant with Faith Comes By Hearing streaming licensing).

## Quick Deploy (2 Commands)

1. Store your Bible Brain API key as a Worker secret (never in code or git):
   ```bash
   cd cloudflare/audio-edge-proxy
   npx wrangler secret put BIBLE_BRAIN_API_KEY
   ```

2. Deploy to your Cloudflare account:
   ```bash
   npx wrangler deploy
   ```

3. Configure Lifestone builds to use the deployed Worker URL in `.env.local` or GitHub Actions variables:
   ```env
   VITE_BIBLE_BRAIN_PROXY_URL=https://lifestone-audio-edge.<your-subdomain>.workers.dev
   ```
