import { AdminHeader } from "@/components/admin/AdminHeader";
import { Container } from "@/components/ui/Section";

export const instant = false;

export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AdminHeader />
      <main id="main" tabIndex={-1} className="flex-1">
        <Container className="py-10 md:py-16 [@media(max-height:700px)]:py-4 [@media(max-height:480px)]:py-3">
          <div className="mx-auto max-w-md rounded-card border border-cool-gray bg-white p-4 sm:p-8">{children}</div>
        </Container>
      </main>
    </>
  );
}
