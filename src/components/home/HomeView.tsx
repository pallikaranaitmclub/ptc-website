import { ClosingInvitation } from "./ClosingInvitation";
import { HeroBlue } from "./HeroBlue";
import { HeroPhoto } from "./HeroPhoto";
import { JourneyTeaser } from "./JourneyTeaser";
import type { HomeData } from "./load";
import { MeetingStrip } from "./MeetingStrip";
import { MeetingSteps } from "./MeetingSteps";
import { Testimonials } from "./Testimonials";
import { WhenWhere } from "./WhenWhere";
import { WhoWeAre } from "./WhoWeAre";

/**
 * The home page sections. Variant "a" (blue hero with overlapping card) and
 * "b" (photo first with a details strip) differ only in the top part.
 */
export function HomeView({ data, variant }: { data: HomeData; variant: "a" | "b" }) {
  return (
    <>
      {variant === "a" ? (
        <HeroBlue data={data} />
      ) : (
        <>
          <HeroPhoto data={data} />
          <MeetingStrip data={data} />
        </>
      )}
      <WhenWhere data={data} />
      <WhoWeAre data={data} />
      <JourneyTeaser data={data} />
      <MeetingSteps />
      <Testimonials data={data} />
      <ClosingInvitation data={data} />
    </>
  );
}
