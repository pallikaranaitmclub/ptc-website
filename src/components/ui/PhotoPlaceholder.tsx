type PhotoPlaceholderProps = {
  /** Tailwind aspect class, e.g. "aspect-[4/3]". Fixed so nothing shifts later. */
  aspect: string;
  tone?: "blue" | "maroon";
  className?: string;
};

/**
 * Stand-in for a real club photo. It is marked clearly so it gets replaced
 * before launch (DESIGN.md section 11).
 */
export function PhotoPlaceholder({ aspect, tone = "blue", className = "" }: PhotoPlaceholderProps) {
  return (
    <figure
      className={`relative flex items-end overflow-hidden rounded-card ${aspect} ${
        tone === "maroon" ? "bg-true-maroon" : "bg-loyal-blue"
      } ${className}`}
    >
      <figcaption className="m-3 rounded-button bg-white px-3 py-1 text-small font-semibold text-ink">
        Club photo goes here
      </figcaption>
    </figure>
  );
}
