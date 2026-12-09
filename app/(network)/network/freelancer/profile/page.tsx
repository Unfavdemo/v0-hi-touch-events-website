import Link from "next/link";
import { PortfolioItemRow, PortfolioUploadForm } from "@/components/network/freelancer/PortfolioUploadForm";
import { ProfileEditForm } from "./ProfileEditForm";
import { VendorAvatar } from "@/components/network/VendorAvatar";
import { requireUser } from "@/lib/network/auth";
import { prisma } from "@/lib/network/prisma";
import { formatDate } from "@/lib/network/utils";

export default async function FreelancerProfilePage() {
  const user = await requireUser("FREELANCER");
  const profile = user.profile;
  const showHiTouchCrm = Boolean(
    process.env.HITOUCH_CRM_URL?.trim() && process.env.HITOUCH_CRM_KEY?.trim(),
  );
  if (!profile) {
    return <p className="text-ht-muted">No profile on file.</p>;
  }

  const [tags, portfolio, hitouchEngagements] = await Promise.all([
    prisma.categoryTag.findMany({ orderBy: { name: "asc" } }),
    prisma.vendorDocument.findMany({
      where: { vendorId: user.id, kind: "PORTFOLIO" },
      orderBy: { createdAt: "desc" },
    }),
    prisma.hiTouchEngagement.findMany({
      where: { vendorId: user.id },
      orderBy: { eventDate: "asc" },
    }),
  ]);

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="ht-label text-ht-gold">Vendor</p>
          <h1 className="mt-1 text-3xl font-bold text-ht-cream">Your profile</h1>
          <p className="mt-2 text-sm text-ht-muted">
            This is what partners see on the public network page. Paperwork lives under{" "}
            <Link href="/network/freelancer/documents" className="text-ht-gold hover:text-ht-gold-bright">
              Documents
            </Link>
            .
          </p>
        </div>
        <div className="flex items-center gap-4">
          <VendorAvatar
            name={profile.name}
            type={profile.type}
            headshotUrl={profile.headshotUrl}
            logoUrl={profile.logoUrl}
            size="md"
          />
          <Link
            href={`/network/${user.id}`}
            className="ht-label border-2 border-ht-line px-4 py-2 text-ht-gold hover:border-ht-gold"
          >
            View public page
          </Link>
        </div>
      </header>

      <ProfileEditForm
        profile={{
          name: profile.name,
          type: profile.type,
          phone: profile.phone,
          mailingAddress: profile.mailingAddress,
          accountEmail: user.email,
          bio: profile.bio,
          companyName: profile.companyName,
          headshotUrl: profile.headshotUrl,
          logoUrl: profile.logoUrl,
          socialLinks: profile.socialLinks,
          categoryTagIds: profile.categoryTags.map((t) => t.id),
          defaultRate: profile.defaultRate ? profile.defaultRate.toString() : "",
          travelRadiusMiles: profile.travelRadiusMiles ?? "",
          crewSize: profile.crewSize ?? "",
          equipmentNotes: profile.equipmentNotes,
        }}
        tags={tags.map((t) => ({ id: t.id, name: t.name }))}
      />

      {showHiTouchCrm ? (
        <section className="max-w-2xl space-y-5 border-2 border-ht-line bg-ht-panel p-6">
        <div>
          <p className="ht-label text-ht-gold">HiTouch CRM</p>
          <h2 className="mt-1 text-xl font-semibold text-ht-cream">Vendor status and bookings</h2>
          <p className="mt-1 text-sm text-ht-muted">
            These details come from HiTouch and can’t be edited here.
          </p>
        </div>
        {user.hitouchVendorId ? (
          <>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-ht-muted">HiTouch vendor ID</dt>
                <dd className="text-ht-cream">{user.hitouchVendorId}</dd>
              </div>
              <div>
                <dt className="text-ht-muted">Status</dt>
                <dd className="text-ht-cream">{user.hitouchStatus ?? "Not provided"}</dd>
              </div>
              <div>
                <dt className="text-ht-muted">Preferred vendor</dt>
                <dd className="text-ht-cream">
                  {user.hitouchPreferred === null
                    ? "Not provided"
                    : user.hitouchPreferred
                      ? "Yes"
                      : "No"}
                </dd>
              </div>
              <div>
                <dt className="text-ht-muted">W-9 on file with HiTouch</dt>
                <dd className="text-ht-cream">
                  {user.hitouchW9OnFile === null
                    ? "Not provided"
                    : user.hitouchW9OnFile
                      ? "Yes"
                      : "No"}
                </dd>
              </div>
              <div>
                <dt className="text-ht-muted">HiTouch COI expiry</dt>
                <dd className="text-ht-cream">
                  {user.hitouchCoiExpires ? formatDate(user.hitouchCoiExpires) : "Not provided"}
                </dd>
              </div>
            </dl>
            <div className="border-t border-ht-line pt-4">
              <h3 className="font-semibold text-ht-cream">Booked events</h3>
              {hitouchEngagements.length ? (
                <ul className="mt-3 divide-y divide-ht-line">
                  {hitouchEngagements.map((engagement) => (
                    <li key={engagement.id} className="py-3 text-sm">
                      <p className="font-medium text-ht-cream">
                        {engagement.project || engagement.service || "HiTouch event"}
                      </p>
                      <p className="mt-1 text-ht-muted">
                        {formatDate(engagement.eventDate)}
                        {engagement.client ? ` · ${engagement.client}` : ""}
                        {engagement.service ? ` · ${engagement.service}` : ""}
                      </p>
                      <p className="mt-1 text-ht-muted">
                        {engagement.contractAmount !== null
                          ? `Contract: ${new Intl.NumberFormat("en-US", {
                              style: "currency",
                              currency: "USD",
                            }).format(Number(engagement.contractAmount))} · `
                          : ""}
                        {engagement.paidInFull ? "Paid in full" : "Not paid in full"}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-ht-muted">No HiTouch bookings to show.</p>
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-ht-muted">
            Your HiTouch CRM details will appear here after your portal profile has synced.
          </p>
        )}
        </section>
      ) : null}

      <section className="max-w-2xl border-2 border-ht-line bg-ht-panel p-6">
        <h2 className="text-lg font-semibold text-ht-cream">Portfolio</h2>
        <p className="mt-1 text-sm text-ht-muted">
          Photos or PDFs shown on your public network page.
        </p>
        {portfolio.length > 0 ? (
          <ul className="mt-4 divide-y-2 divide-ht-line border-2 border-ht-line">
            {portfolio.map((doc) => (
              <PortfolioItemRow key={doc.id} id={doc.id} label={doc.label} />
            ))}
          </ul>
        ) : null}
        <div className="mt-6">
          <PortfolioUploadForm />
        </div>
      </section>
    </div>
  );
}
