import { describe, expect, it } from "vitest"
import {
  DEVELOPER_PROFILE,
  DEVELOPER_STORY,
  DONATION_ACCOUNTS,
  formatAccountDetailsForClipboard,
} from "./developer-support"

describe("developer-support registry", () => {
  it("uses public Selar Show Love link with zero embedded secret tokens and licence-compliant wording", () => {
    expect(DEVELOPER_PROFILE.selarShowLoveUrl).toBe(
      "https://selar.com/showlove/mohammed-bello-sani1"
    )
    const serialized = JSON.stringify({
      DEVELOPER_PROFILE,
      DEVELOPER_STORY,
      DONATION_ACCOUNTS,
    })
    expect(serialized).not.toContain("sat_")
    expect(serialized.toLowerCase()).not.toMatch(/\bpartner(?:s|ship)?\b/)
    expect(DEVELOPER_STORY.stewardshipNotice).toContain("100% free forever")
    expect(DEVELOPER_STORY.stewardshipNotice).toContain("used with permission or under open licence")
  })

  it("includes all 4 verified currency rails (USD, GBP, EUR, NGN) and formats clipboard copy cleanly", () => {
    expect(DONATION_ACCOUNTS.map((a) => a.currency)).toEqual(["USD", "GBP", "EUR", "NGN"])
    const usd = DONATION_ACCOUNTS.find((a) => a.currency === "USD")!
    expect(formatAccountDetailsForClipboard(usd)).toContain("Account number: 216965229437")
    expect(formatAccountDetailsForClipboard(usd)).toContain("Routing number: 101019644")

    const ngn = DONATION_ACCOUNTS.find((a) => a.currency === "NGN")!
    expect(formatAccountDetailsForClipboard(ngn)).toContain("Bank: Fidelity Bank")
    expect(formatAccountDetailsForClipboard(ngn)).toContain("Account number: 6686900233")
  })
})
