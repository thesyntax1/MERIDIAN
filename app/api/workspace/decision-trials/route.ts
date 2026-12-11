import type { NextRequest } from "next/server";
import { TrialError, trialInputError } from "@/lib/trials/model";
import { assertSameOrigin, handleError, json, requestJson, scopedWorkspace } from "@/server/http";
import { changeTrial, createTrial, readTrialBoard, readTrialDetail } from "@/server/trials";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const failure = (error: unknown) => error instanceof TrialError ? json({ error: error.message }, error.status) : handleError(error);
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const query = request.nextUrl.searchParams;
    const trial = query.get("trial");
    if (trial !== null && (query.size !== 1 || !trial)) trialInputError("Tek bir karar kaydı seçin.");
    return json(trial !== null ? await readTrialDetail(db, identity, trial) : await readTrialBoard(db, identity, query));
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    const input = await requestJson(request, 16_384);
    const result = input.action === "create" ? await createTrial(db, identity, input) : await changeTrial(db, identity, input);
    return json(result, result.replay ? 200 : 201);
  } catch (error) { return failure(error); }
}
