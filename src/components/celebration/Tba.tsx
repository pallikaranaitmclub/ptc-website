/** The visible mark for anything the club has not announced yet (data with isPlaceholder). */
export function TbaBadge({ children = "To be announced" }: { children?: string }) {
  return (
    <span className="inline-flex items-center rounded-button bg-happy-yellow px-2 py-0.5 font-heading text-small font-semibold whitespace-nowrap text-loyal-blue">
      {children}
    </span>
  );
}
