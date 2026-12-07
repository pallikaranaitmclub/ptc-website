import { PresidentMessage } from "@/components/club/PresidentMessage";
import { ClosingInvitation } from "./ClosingInvitation";
import { HeroBlue } from "./HeroBlue";
import { JourneyTeaser } from "./JourneyTeaser";
import type { HomeData } from "./load";
import { MeetingSteps } from "./MeetingSteps";
import { QuickLinks } from "./QuickLinks";
import { Testimonials } from "./Testimonials";
import { WhenWhere } from "./WhenWhere";
import { WhoWeAre } from "./WhoWeAre";

/** The home page sections, in order. Design option A was chosen on 2 Dec 2026. */
export function HomeView({ data }: { data: HomeData }) {
  return (
    <>
      <HeroBlue data={data} />
      <QuickLinks data={data} />
      <PresidentMessage settings={data.settings} portrait={data.presidentPortrait} />
      <WhenWhere data={data} />
      <WhoWeAre data={data} />
      <JourneyTeaser data={data} />
      <MeetingSteps />
      <Testimonials data={data} />
      <ClosingInvitation data={data} />
    </>
  );
}
