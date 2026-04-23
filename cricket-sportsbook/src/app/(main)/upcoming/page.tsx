import Link from "next/link";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function UpcomingPage() {
  const matches = await db.match.findMany({
    where: { status: "SCHEDULED" },
    include: { homeTeam: true, awayTeam: true, _count: { select: { markets: true } } },
    orderBy: { startsAt: "asc" }
  });
  return (
    <div>
      <h2 className="font-display text-3xl mb-4">Upcoming Matches</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {matches.map((m) => (
          <Link key={m.id} href={`/match/${m.id}`} className="card card-hover p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="badge badge-info">{m.format}</span>
              <span className="text-caption">{new Date(m.startsAt).toLocaleString("en-GB")}</span>
            </div>
            <div className="font-semibold text-body">
              {m.homeTeam.flag} {m.homeTeam.name} vs {m.awayTeam.name} {m.awayTeam.flag}
            </div>
            <div className="text-caption">{m.competition} · {m._count.markets} markets</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
