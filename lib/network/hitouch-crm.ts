import { createHash } from "node:crypto";
import type { PrismaClient } from "@/lib/generated/network-prisma/client";
import { prisma } from "@/lib/network/prisma";
import { parseSocialLinks } from "@/lib/network/social";
import { readStoredDocument } from "@/lib/network/vendor-docs";

const CRM_ENDPOINT = process.env.HITOUCH_CRM_URL?.trim();
const CRM_KEY = process.env.HITOUCH_CRM_KEY?.trim();
const REQUEST_TIMEOUT_MS = 25_000;
const RETRY_DELAY_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 4;

type QueueClient = Pick<PrismaClient, "hiTouchVendorSyncJob">;

type CrmVendor = {
  hitouchVendorId: string;
  portalId?: string;
  email?: string;
  status?: string;
  preferred?: boolean;
  w9OnFile?: boolean;
  coiExpires?: string;
};

type CrmEngagement = {
  eventDate: string;
  hitouchVendorId: string;
  portalId?: string;
  client?: string;
  project?: string;
  service?: string;
  contractAmount?: number;
  paidInFull: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function safeErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown CRM sync error.";
  return CRM_KEY ? message.replaceAll(CRM_KEY, "[redacted]").slice(0, 500) : message.slice(0, 500);
}

export function hiTouchCrmErrorMessage(error: unknown) {
  return safeErrorMessage(error);
}

function parseVendor(value: unknown): CrmVendor | null {
  if (!isRecord(value)) return null;
  const hitouchVendorId = optionalString(value.hitouchVendorId);
  if (!hitouchVendorId) return null;
  return {
    hitouchVendorId,
    portalId: optionalString(value.portalId),
    email: optionalString(value.email),
    status: optionalString(value.status),
    preferred: typeof value.preferred === "boolean" ? value.preferred : undefined,
    w9OnFile: typeof value.w9OnFile === "boolean" ? value.w9OnFile : undefined,
    coiExpires: optionalString(value.coiExpires),
  };
}

function parseEngagement(value: unknown): CrmEngagement | null {
  if (!isRecord(value)) return null;
  const eventDate = optionalString(value.eventDate);
  const hitouchVendorId = optionalString(value.hitouchVendorId);
  if (!eventDate || !hitouchVendorId || typeof value.paidInFull !== "boolean") return null;
  const amount =
    typeof value.contractAmount === "number" && Number.isFinite(value.contractAmount)
      ? value.contractAmount
      : undefined;
  return {
    eventDate,
    hitouchVendorId,
    portalId: optionalString(value.portalId),
    client: optionalString(value.client),
    project: optionalString(value.project),
    service: optionalString(value.service),
    contractAmount: amount,
    paidInFull: value.paidInFull,
  };
}

function getCrmConfig() {
  if (!CRM_ENDPOINT || !CRM_KEY) {
    throw new Error("HITOUCH_CRM_URL and HITOUCH_CRM_KEY must be configured server-side.");
  }
  return { endpoint: CRM_ENDPOINT, key: CRM_KEY };
}

export function assertHiTouchCrmConfigured() {
  getCrmConfig();
}

async function callCrm<T>(action: string, fields: Record<string, unknown> = {}): Promise<T> {
  const { endpoint, key } = getCrmConfig();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, action, ...fields }),
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(`HiTouch CRM returned a non-JSON response for ${action}.`);
  }
  if (!response.ok || !isRecord(body) || body.ok !== true) {
    const reason = isRecord(body) ? optionalString(body.error) : undefined;
    throw new Error(reason ?? `HiTouch CRM request failed for ${action}.`);
  }
  return body as T;
}

export async function enqueueHiTouchVendorSync(
  vendorId: string,
  documentIds: string[] = [],
  client: QueueClient = prisma,
) {
  return client.hiTouchVendorSyncJob.create({
    data: { vendorId, documentIds },
  });
}

function mapDocumentKind(kind: string, label: string): "W9" | "COI" | "CERT" | "RATES" | null {
  if (kind === "W9" || kind === "COI") return kind;
  if (kind !== "OTHER") return null;
  const normalized = label.toLowerCase();
  if (
    normalized.includes("cert") ||
    normalized.includes("diversity") ||
    /(^|[^a-z])(mbe|wbe|dbe|dobe|lgbtbe|sbe|vbe)([^a-z]|$)/i.test(normalized)
  ) {
    return "CERT";
  }
  if (normalized.includes("rate") || normalized.includes("menu")) return "RATES";
  return null;
}

export function shouldSyncHiTouchDocument(kind: string, label: string) {
  return mapDocumentKind(kind, label) !== null;
}

async function makeDocument(documentId: string, vendorId: string) {
  const document = await prisma.vendorDocument.findFirst({
    where: { id: documentId, vendorId },
    select: { id: true, kind: true, label: true, storedKey: true },
  });
  if (!document) return null;
  const kind = mapDocumentKind(document.kind, document.label);
  if (!kind) return null;

  const file = await readStoredDocument(document.storedKey, document.id);
  if (!file) throw new Error("A queued vendor document could not be read from portal storage.");
  if (file.bytes.byteLength > 10 * 1024 * 1024) {
    throw new Error("A queued vendor document exceeds the CRM 10 MB limit.");
  }

  return {
    kind,
    name: file.filename,
    mime: file.mime,
    b64: file.bytes.toString("base64"),
  };
}

async function makeVendorPayload(vendorId: string) {
  const user = await prisma.user.findFirst({
    where: { id: vendorId, role: "FREELANCER" },
    include: { profile: { include: { categoryTags: { orderBy: { name: "asc" } } } } },
  });
  if (!user?.profile) throw new Error("Vendor profile is no longer available for CRM sync.");

  const profile = user.profile;
  const socials = parseSocialLinks(profile.socialLinks);
  const categories = profile.categoryTags.map((tag) => tag.name);
  const vendor: Record<string, string> = {
    portalId: user.id,
    name: profile.companyName?.trim() || profile.name,
  };
  if (user.hitouchVendorId) vendor.hitouchVendorId = user.hitouchVendorId;
  const email = socials.email?.trim() || user.email;
  if (email) vendor.email = email;
  if (profile.name.trim()) vendor.contact = profile.name;
  if (profile.phone?.trim()) vendor.phone = profile.phone;
  if (categories[0]) vendor.cat = categories[0];
  if (categories.length > 1) vendor.otherCats = categories.slice(1).join(", ");
  if (socials.website) vendor.web = socials.website;
  if (socials.instagram) vendor.portfolio = socials.instagram;
  vendor.entity = profile.type === "BUSINESS" ? "Business" : "Individual";

  const coi = await prisma.vendorDocument.findFirst({
    where: { vendorId, kind: "COI" },
    select: { expiresAt: true },
  });
  if (coi?.expiresAt) vendor.coiExp = coi.expiresAt.toISOString().slice(0, 10);
  return vendor;
}

async function syncJob(jobId: string, vendorId: string, documentIds: string[]) {
  if (documentIds.length > 6) {
    throw new Error("A vendor sync job exceeds the CRM six-document limit.");
  }
  const vendor = await makeVendorPayload(vendorId);
  const documents = [];
  for (const documentId of documentIds) {
    const document = await makeDocument(documentId, vendorId);
    if (document) documents.push(document);
  }

  const response = await callCrm<{
    hitouchVendorId?: unknown;
  }>("vendor.upsert", { vendor, ...(documents.length ? { documents } : {}) });
  const hitouchVendorId = optionalString(response.hitouchVendorId);
  if (!hitouchVendorId) throw new Error("HiTouch CRM did not return a vendor ID.");

  await prisma.$transaction([
    prisma.user.update({
      where: { id: vendorId },
      data: { hitouchVendorId },
    }),
    prisma.hiTouchVendorSyncJob.update({
      where: { id: jobId },
      data: { completedAt: new Date(), lockedAt: null, lastError: null },
    }),
  ]);
}

async function claimNextJob() {
  return prisma.$queryRaw<
    Array<{ id: string; vendorId: string; documentIds: string[]; attempts: number }>
  >`
    UPDATE "HiTouchVendorSyncJob" AS job
    SET "lockedAt" = NOW()
    WHERE job."id" = (
      SELECT candidate."id"
      FROM "HiTouchVendorSyncJob" AS candidate
      WHERE candidate."completedAt" IS NULL
        AND candidate."lockedAt" IS NULL
        AND candidate."availableAt" <= NOW()
        AND NOT EXISTS (
          SELECT 1
          FROM "HiTouchVendorSyncJob" AS earlier
          WHERE earlier."vendorId" = candidate."vendorId"
            AND earlier."completedAt" IS NULL
            AND (
              earlier."createdAt" < candidate."createdAt"
              OR (
                earlier."createdAt" = candidate."createdAt"
                AND earlier."id" < candidate."id"
              )
            )
        )
      ORDER BY candidate."createdAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING job."id", job."vendorId", job."documentIds", job."attempts"
  `;
}

export async function dispatchHiTouchVendorSync(limit = 2) {
  await prisma.hiTouchVendorSyncJob.updateMany({
    where: { completedAt: null, lockedAt: { lt: new Date(Date.now() - 10 * 60 * 1000) } },
    data: { lockedAt: null },
  });

  let processed = 0;
  let failed = 0;
  for (let index = 0; index < limit; index++) {
    const [job] = await claimNextJob();
    if (!job) break;
    try {
      await syncJob(job.id, job.vendorId, job.documentIds);
      processed++;
    } catch (error) {
      const attempts = job.attempts + 1;
      const message = safeErrorMessage(error);
      const terminal = attempts >= MAX_ATTEMPTS;
      await prisma.hiTouchVendorSyncJob.update({
        where: { id: job.id },
        data: {
          attempts,
          availableAt: terminal ? new Date() : new Date(Date.now() + RETRY_DELAY_MS),
          lockedAt: null,
          completedAt: terminal ? new Date() : null,
          lastError: message,
        },
      });
      if (terminal) {
        console.error("HiTouch vendor sync exhausted its retry limit.", {
          jobId: job.id,
          vendorId: job.vendorId,
          error: message,
        });
      }
      failed++;
    }
  }
  return { processed, failed };
}

function findUniqueEmailMatch<
  T extends {
    id: string;
    email: string;
    hitouchVendorId: string | null;
    profile: { socialLinks: unknown } | null;
  },
>(
  vendors: T[],
  email: string | undefined,
): T | null {
  if (!email) return null;
  const normalized = email.toLowerCase();
  const matches = vendors.filter((vendor) => {
    const profileEmail = parseSocialLinks(vendor.profile?.socialLinks).email?.toLowerCase();
    return vendor.email.toLowerCase() === normalized || profileEmail === normalized;
  });
  return matches.length === 1 ? matches[0] : null;
}

function validDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function pollHiTouchCrm() {
  const vendorResponse = await callCrm<{ vendors?: unknown }>("vendors.list");
  const engagementResponse = await callCrm<{ engagements?: unknown }>("engagements.list");
  if (!Array.isArray(vendorResponse.vendors) || !Array.isArray(engagementResponse.engagements)) {
    throw new Error("HiTouch CRM returned an invalid list response.");
  }
  const vendors = vendorResponse.vendors.map((raw) => {
    const vendor = parseVendor(raw);
    if (!vendor) throw new Error("HiTouch CRM returned a vendor without a HiTouch vendor ID.");
    return vendor;
  });
  const engagements = engagementResponse.engagements.map((raw) => {
    const engagement = parseEngagement(raw);
    if (!engagement) throw new Error("HiTouch CRM returned an invalid event engagement.");
    return engagement;
  });

  const localVendors = await prisma.user.findMany({
    where: { role: "FREELANCER" },
    select: {
      id: true,
      email: true,
      hitouchVendorId: true,
      profile: { select: { socialLinks: true } },
    },
  });
  const linkedByCrmId = new Map<string, (typeof localVendors)[number]>();
  for (const vendor of localVendors) {
    if (vendor.hitouchVendorId) linkedByCrmId.set(vendor.hitouchVendorId, vendor);
  }
  const linkedByPortalId = new Map(localVendors.map((vendor) => [vendor.id, vendor]));
  const updates = new Map<
    string,
    { hitouchVendorId: string; status?: string; preferred?: boolean; w9OnFile?: boolean; coiExpires?: Date }
  >();

  for (const vendor of vendors) {
    const match =
      (vendor.portalId ? linkedByPortalId.get(vendor.portalId) : undefined) ??
      linkedByCrmId.get(vendor.hitouchVendorId) ??
      findUniqueEmailMatch(localVendors, vendor.email);
    if (!match) continue;
    const existingOwner = linkedByCrmId.get(vendor.hitouchVendorId);
    if (existingOwner && existingOwner.id !== match.id) continue;
    const coiExpires = vendor.coiExpires ? validDate(vendor.coiExpires) ?? undefined : undefined;
    updates.set(match.id, {
      hitouchVendorId: vendor.hitouchVendorId,
      status: vendor.status,
      preferred: vendor.preferred,
      w9OnFile: vendor.w9OnFile,
      coiExpires,
    });
    linkedByCrmId.set(vendor.hitouchVendorId, match);
  }

  for (const [vendorId, fields] of updates) {
    await prisma.user.update({
      where: { id: vendorId },
      data: {
        hitouchVendorId: fields.hitouchVendorId,
        ...(fields.status !== undefined ? { hitouchStatus: fields.status } : {}),
        ...(fields.preferred !== undefined ? { hitouchPreferred: fields.preferred } : {}),
        ...(fields.w9OnFile !== undefined ? { hitouchW9OnFile: fields.w9OnFile } : {}),
        ...(fields.coiExpires !== undefined ? { hitouchCoiExpires: fields.coiExpires } : {}),
      },
    });
  }

  const syncedEngagements = new Map<
    string,
    {
      vendorId: string;
      hitouchVendorId: string;
      eventDate: Date;
      client?: string;
      project?: string;
      service?: string;
      contractAmount?: number;
      paidInFull: boolean;
      syncSourceKey: string;
    }
  >();
  for (const engagement of engagements) {
    const eventDate = validDate(engagement.eventDate);
    if (!eventDate) throw new Error("HiTouch CRM returned an invalid engagement event date.");
    const vendor =
      (engagement.portalId ? linkedByPortalId.get(engagement.portalId) : undefined) ??
      linkedByCrmId.get(engagement.hitouchVendorId);
    if (!vendor) continue;
    const syncSourceKey = createHash("sha256")
      .update(
        [
          engagement.hitouchVendorId,
          engagement.eventDate,
          engagement.client ?? "",
          engagement.project ?? "",
          engagement.service ?? "",
          engagement.contractAmount?.toString() ?? "",
        ].join("|"),
      )
      .digest("hex");
    syncedEngagements.set(syncSourceKey, {
      vendorId: vendor.id,
      hitouchVendorId: engagement.hitouchVendorId,
      eventDate,
      client: engagement.client,
      project: engagement.project,
      service: engagement.service,
      contractAmount: engagement.contractAmount,
      paidInFull: engagement.paidInFull,
      syncSourceKey,
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.hiTouchEngagement.deleteMany();
    if (syncedEngagements.size) {
      await tx.hiTouchEngagement.createMany({ data: [...syncedEngagements.values()] });
    }
  });

  return { vendorsUpdated: updates.size, engagementsSynced: syncedEngagements.size };
}
