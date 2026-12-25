import { SiteNav } from "../_components/sections/site-nav";
import { HeroSection } from "../_components/sections/hero-section";
import { FeaturesSection } from "../_components/sections/features-section";
import { AppGallerySection } from "../_components/sections/app-gallery-section";
import { HowItWorksSection } from "../_components/sections/how-it-works-section";
import { PricingSection } from "../_components/sections/pricing-section";
import { ComparisonSection } from "../_components/sections/comparison-section";
import { FaqSection } from "../_components/sections/faq-section";
import { DeveloperTeaserSection } from "../_components/sections/developer-teaser-section";
import { FinalCtaSection } from "../_components/sections/final-cta-section";
import { SiteFooter } from "../_components/sections/site-footer";
import { getGitHubStars } from "../_lib/site";

export default async function Home() {
  const stars = await getGitHubStars();

  return (
    <div className="sanctuary-canvas min-h-screen">
      <SiteNav stars={stars} />
      <main>
        <HeroSection />
        <FeaturesSection />
        <AppGallerySection />
        <HowItWorksSection />
        <PricingSection />
        <ComparisonSection />
        <FaqSection />
        <DeveloperTeaserSection />
        <FinalCtaSection stars={stars} />
      </main>
      <SiteFooter />
    </div>
  );
}
