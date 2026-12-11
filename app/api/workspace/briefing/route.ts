import type { NextRequest } from "next/server";
import { readBriefing } from "@/server/cases";
import { handleError, json, scopedWorkspace } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    return json(await readBriefing(db, identity));
  } catch (error) { return handleError(error); }
}
