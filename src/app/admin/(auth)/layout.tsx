import { Container } from "@/components/ui/Section";

export const instant = false;

export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <Container className="py-10 md:py-16">
      <div className="mx-auto max-w-md rounded-card border border-cool-gray bg-white p-4 sm:p-8">{children}</div>
    </Container>
  );
}
