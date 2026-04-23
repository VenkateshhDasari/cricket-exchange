import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

async function main() {
  console.log("→ Seeding…");

  // ─── House accounts ──────────────────────────────────────────────────────
  const houseTypes = ["house_liability", "house_revenue", "pg_suspense", "promo_pool", "duty_payable"];
  for (const t of houseTypes) {
    const existing = await db.account.findFirst({
      where: { userId: null, accountType: t, currency: "GBP" }
    });
    if (!existing) await db.account.create({ data: { userId: null, accountType: t, currency: "GBP" } });
  }

  // ─── Admin user ──────────────────────────────────────────────────────────
  const adminEmail = process.env.ADMIN_EMAIL ?? "admin@local";
  const adminPass = process.env.ADMIN_PASSWORD ?? "admin123";
  const existingAdmin = await db.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    const admin = await db.user.create({
      data: {
        email: adminEmail,
        passwordHash: await bcrypt.hash(adminPass, 10),
        firstName: "Admin",
        lastName: "User",
        dob: new Date("1990-01-01"),
        role: "ADMIN",
        kycStatus: "VERIFIED",
        kycTier: 3,
        countryCode: "GB"
      }
    });
    await db.account.create({ data: { userId: admin.id, accountType: "user_main", currency: "GBP", balanceMinor: 0n } });
    await db.account.create({ data: { userId: admin.id, accountType: "user_bonus", currency: "GBP", balanceMinor: 0n } });
    await db.account.create({ data: { userId: admin.id, accountType: "user_locked", currency: "GBP", balanceMinor: 0n } });
  }

  // ─── Demo user with starter coin grant ───────────────────────────────────
  const demoEmail = "demo@local";
  const existingDemo = await db.user.findUnique({ where: { email: demoEmail } });
  if (!existingDemo) {
    const demo = await db.user.create({
      data: {
        email: demoEmail,
        passwordHash: await bcrypt.hash("demo123", 10),
        firstName: "Demo",
        lastName: "Player",
        dob: new Date("1995-06-15"),
        role: "USER",
        kycStatus: "VERIFIED",
        kycTier: 2,
        countryCode: "GB"
      }
    });
    const main = await db.account.create({ data: { userId: demo.id, accountType: "user_main", currency: "GBP", balanceMinor: 0n } });
    await db.account.create({ data: { userId: demo.id, accountType: "user_bonus", currency: "GBP", balanceMinor: 0n } });
    await db.account.create({ data: { userId: demo.id, accountType: "user_locked", currency: "GBP", balanceMinor: 0n } });

    const houseLiability = await db.account.findFirst({ where: { userId: null, accountType: "house_liability" } });
    const adminUser = await db.user.findUnique({ where: { email: adminEmail } });
    if (houseLiability && adminUser) {
      const GRANT_MINOR = 50000n; // 500 coins
      const tx = await db.ledgerTransaction.create({
        data: {
          txType: "admin_grant",
          idempotencyKey: `seed_demo_grant_${demo.id}`,
          referenceType: "admin_grant",
          referenceId: adminUser.id,
          createdBy: `admin:${adminUser.id}`
        }
      });
      await db.ledgerEntry.createMany({
        data: [
          { txId: tx.id, accountId: houseLiability.id, amountMinor: -GRANT_MINOR, currency: "GBP" },
          { txId: tx.id, accountId: main.id, amountMinor: GRANT_MINOR, currency: "GBP" }
        ]
      });
      await db.account.update({ where: { id: houseLiability.id }, data: { balanceMinor: { decrement: GRANT_MINOR } } });
      await db.account.update({ where: { id: main.id }, data: { balanceMinor: { increment: GRANT_MINOR } } });

      await db.auditEvent.create({
        data: {
          actorType: "ADMIN",
          actorId: adminUser.id,
          action: "user.coins_granted",
          subjectType: "user",
          subjectId: demo.id,
          metadata: JSON.stringify({ amount: 500, reason: "seed: demo starter pack", txId: tx.id })
        }
      });
    }
  }

  // ─── Teams ───────────────────────────────────────────────────────────────
  const teams = [
    { name: "England", shortName: "ENG", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" },
    { name: "India", shortName: "IND", flag: "🇮🇳" },
    { name: "Australia", shortName: "AUS", flag: "🇦🇺" },
    { name: "Pakistan", shortName: "PAK", flag: "🇵🇰" },
    { name: "South Africa", shortName: "SA", flag: "🇿🇦" },
    { name: "New Zealand", shortName: "NZ", flag: "🇳🇿" },
    { name: "West Indies", shortName: "WI", flag: "🏝️" },
    { name: "Sri Lanka", shortName: "SL", flag: "🇱🇰" },
    { name: "Bangladesh", shortName: "BAN", flag: "🇧🇩" },
    { name: "Afghanistan", shortName: "AFG", flag: "🇦🇫" }
  ];
  for (const t of teams) {
    await db.team.upsert({ where: { name: t.name }, update: {}, create: t });
  }
  const ENG = await db.team.findUnique({ where: { name: "England" } });
  const IND = await db.team.findUnique({ where: { name: "India" } });
  const AUS = await db.team.findUnique({ where: { name: "Australia" } });
  const PAK = await db.team.findUnique({ where: { name: "Pakistan" } });
  const SA = await db.team.findUnique({ where: { name: "South Africa" } });
  const NZ = await db.team.findUnique({ where: { name: "New Zealand" } });

  // ─── Clear existing catalog to make re-seeding idempotent ───────────────
  await db.bet.deleteMany();
  await db.selection.deleteMany();
  await db.market.deleteMany();
  await db.match.deleteMany();

  const WI = await db.team.findUnique({ where: { name: "West Indies" } });
  const SL = await db.team.findUnique({ where: { name: "Sri Lanka" } });
  const BAN = await db.team.findUnique({ where: { name: "Bangladesh" } });
  const AFG = await db.team.findUnique({ where: { name: "Afghanistan" } });

  type Plan = {
    home: { id: number }; away: { id: number };
    format: "T20" | "ODI" | "Test" | "T10" | "Hundred";
    competition: string;
    status: "IN_PLAY" | "SCHEDULED";
    startOffsetMs: number;
    // Only needed for IN_PLAY matches
    live?: { runs: number; wkts: number; over: number; balls: string; };
  };

  const plans: Plan[] = [
    // 3 live matches at different stages of play
    { home: IND!, away: AUS!, format: "T20", competition: "International T20", status: "IN_PLAY", startOffsetMs: -60 * 60 * 1000,
      live: { runs: 42, wkts: 1, over: 5.3, balls: "1,4,.,1,.,0" } },
    { home: ENG!, away: PAK!, format: "T20", competition: "ICC Champions Trophy", status: "IN_PLAY", startOffsetMs: -90 * 60 * 1000,
      live: { runs: 118, wkts: 3, over: 12.4, balls: "2,1,4,0,W,1" } },
    { home: SA!, away: NZ!, format: "ODI", competition: "ODI Series", status: "IN_PLAY", startOffsetMs: -150 * 60 * 1000,
      live: { runs: 243, wkts: 5, over: 34.2, balls: "1,1,4,.,2,1" } },

    // 3 upcoming today
    { home: WI!, away: SL!, format: "T20", competition: "Tri Series", status: "SCHEDULED", startOffsetMs: 3 * 60 * 60 * 1000 },
    { home: AFG!, away: BAN!, format: "ODI", competition: "Asia Cup", status: "SCHEDULED", startOffsetMs: 5 * 60 * 60 * 1000 },
    { home: IND!, away: ENG!, format: "Hundred", competition: "The Hundred", status: "SCHEDULED", startOffsetMs: 7 * 60 * 60 * 1000 },

    // 3 upcoming later
    { home: AUS!, away: PAK!, format: "T20", competition: "Big Bash", status: "SCHEDULED", startOffsetMs: 26 * 60 * 60 * 1000 },
    { home: SA!, away: IND!, format: "Test", competition: "Test Series", status: "SCHEDULED", startOffsetMs: 48 * 60 * 60 * 1000 },
    { home: NZ!, away: WI!, format: "T20", competition: "International T20", status: "SCHEDULED", startOffsetMs: 72 * 60 * 60 * 1000 }
  ];

  const matches = [] as Array<Awaited<ReturnType<typeof db.match.create>>>;
  for (const p of plans) {
    const m = await db.match.create({
      data: {
        sport: "cricket",
        format: p.format,
        competition: p.competition,
        homeTeamId: p.home.id,
        awayTeamId: p.away.id,
        startsAt: new Date(Date.now() + p.startOffsetMs),
        status: p.status,
        scoreHome: p.live ? `${p.live.runs}/${p.live.wkts} (${p.live.over.toFixed(1)})` : null,
        scoreAway: p.live ? "Yet to bat" : null,
        currentOver: p.live?.over ?? null,
        ballsThisOver: p.live?.balls ?? null
      }
    });
    matches.push(m);
  }
  const [inPlay1, inPlay2, inPlay3, up1, up2, up3, later1, later2, later3] = matches;

  // Helper: create a back/lay market with 2 selections
  async function twoWayMarket(
    matchId: number,
    marketType: string,
    title: string,
    selectionA: { name: string; back: number; lay: number },
    selectionB: { name: string; back: number; lay: number },
    order = 10
  ) {
    const m = await db.market.create({
      data: {
        matchId,
        marketType,
        title,
        parameters: JSON.stringify({}),
        status: "OPEN",
        displayOrder: order
      }
    });
    await db.selection.create({
      data: {
        marketId: m.id,
        name: selectionA.name,
        sortOrder: 1,
        backOdds: selectionA.back,
        layOdds: selectionA.lay,
        backVolumeMinor: 210000n,
        layVolumeMinor: 340000n
      }
    });
    await db.selection.create({
      data: {
        marketId: m.id,
        name: selectionB.name,
        sortOrder: 2,
        backOdds: selectionB.back,
        layOdds: selectionB.lay,
        backVolumeMinor: 180000n,
        layVolumeMinor: 290000n
      }
    });
    return m;
  }

  // Per-match market generator — every match gets bookmaker + winner + toss.
  // Live matches additionally get session/over/fall-of-wicket markets.
  async function generateMarkets(match: typeof matches[number], plan: Plan) {
    const homeName = (await db.team.findUnique({ where: { id: match.homeTeamId } }))!.name;
    const awayName = (await db.team.findUnique({ where: { id: match.awayTeamId } }))!.name;

    // Baseline decimal odds per plan — the ticker will overwrite within
    // seconds for live matches based on true state.
    const [homeBack, homeLay, awayBack, awayLay] = biasedOdds();

    await twoWayMarket(match.id, "bookmaker", "Bookmaker",
      { name: homeName, back: homeBack, lay: homeLay },
      { name: awayName, back: awayBack, lay: awayLay },
      1
    );
    await twoWayMarket(match.id, "match_odds", "Winner",
      { name: homeName, back: homeBack, lay: homeLay },
      { name: awayName, back: awayBack, lay: awayLay },
      2
    );
    await twoWayMarket(match.id, "toss", "Toss Winner",
      { name: homeName, back: 1.95, lay: 1.98 },
      { name: awayName, back: 1.95, lay: 1.98 },
      3
    );

    // Fancy markets only for live + T20/ODI/Hundred formats.
    if (plan.status === "IN_PLAY" && (plan.format === "T20" || plan.format === "ODI" || plan.format === "Hundred")) {
      const overs = plan.format === "T20" ? [6, 10, 15, 20] : plan.format === "Hundred" ? [5, 10, 15] : [10, 20, 30, 40, 50];
      let order = 4;
      for (const end of overs) {
        const sessionLine = Math.round(8 * end) + 0.5;
        await twoWayMarket(match.id, "session_runs", `${homeName} ${end} over runs`,
          { name: `Under ${sessionLine}`, back: 1.90, lay: 1.95 },
          { name: `Over ${sessionLine}`, back: 1.90, lay: 1.95 },
          order++
        );
      }
      const wicketLine = Math.max(20, (plan.live?.runs ?? 100) + 20);
      await twoWayMarket(match.id, "fall_of_wicket", `${homeName} next wicket before ${wicketLine}`,
        { name: "Yes", back: 1.72, lay: 1.76 },
        { name: "No", back: 2.20, lay: 2.28 },
        order++
      );
    }
  }

  function biasedOdds(): [number, number, number, number] {
    // Pick a plausible "favourite" spread around even-money.
    const p = 0.35 + Math.random() * 0.3; // home win prob 0.35–0.65
    const hBack = round2(0.99 / p);
    const hLay = round2(1.01 / p);
    const aBack = round2(0.99 / (1 - p));
    const aLay = round2(1.01 / (1 - p));
    return [hBack, hLay, aBack, aLay];
  }
  function round2(n: number) { return Math.round(n * 100) / 100; }

  for (let i = 0; i < matches.length; i++) {
    await generateMarkets(matches[i], plans[i]);
  }

  console.log(`✓ Seed complete — ${matches.length} matches (${plans.filter((p) => p.status === "IN_PLAY").length} live)`);
  console.log("   Admin: admin@local / admin123");
  console.log("   Demo : demo@local / demo123  (500 coins pre-granted)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
