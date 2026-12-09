import { NextResponse } from "next/server";
import {
  assertHiTouchCrmConfigured,
  dispatchHiTouchVendorSync,
} from "@/lib/network/hitouch-crm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`);
}

async function handle(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!process.env.NETWORK_DATABASE_URL && !process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Network database is not configured." }, { status: 503 });
  }

  try {
    assertHiTouchCrmConfigured();
  } catch (error) {
    const message = error instanceof Error ? error.message : "HiTouch CRM is not configured.";
    return NextResponse.json({ error: message }, { status: 503 });
  }

  try {
    const result = await dispatchHiTouchVendorSync();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("HiTouch vendor sync queue failed.", error);
    return NextResponse.json({ error: "Could not process the HiTouch vendor sync queue." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
