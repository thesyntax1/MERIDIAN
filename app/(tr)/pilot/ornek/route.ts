import { pilotSampleCsv, pilotSampleFilename } from "@/lib/pilot-sample";

export function GET() {
  return new Response(pilotSampleCsv(), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${pilotSampleFilename}"`,
    "Cache-Control": "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  } });
}
