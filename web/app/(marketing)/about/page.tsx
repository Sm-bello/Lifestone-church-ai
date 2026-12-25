import type { Metadata } from "next";
import { SiteNav } from "../../_components/sections/site-nav";
import { AboutDeveloperView } from "../../_components/sections/about-developer-view";
import { SiteFooter } from "../../_components/sections/site-footer";
import { getGitHubStars } from "../../_lib/site";

export const metadata: Metadata = {
  title: "About the Developer — Story & Voluntary Support",
  description:
    "Read the story behind Lifestone by Mohammed Bello Sani — why every church deserves free, offline AI Scripture projection — and optionally buy the builder a coffee.",
  alternates: {
    canonical: "/about/",
  },
};

export default async function AboutPage() {
  const stars = await getGitHubStars();

  return (
    <div className="sanctuary-canvas min-h-screen">
      <SiteNav stars={stars} />
      <AboutDeveloperView />
      <SiteFooter />
    </div>
  );
}
