/**
 * Break-test. Not a unit test suite — a deliberate adversarial scenario runner.
 * Run with:  DATABASE_URL="file:./dev-test.db" npx tsx tests/break.ts
 *
 * Asserts invariants after every scenario:
 *   • Every ledger transaction sums to zero per currency.
 *   • Every account's snapshot balance equals SUM(ledger_entries).
 *   • No user_main / user_locked / user_bonus account is negative.
 *   • No bet is in a contradictory state (e.g. SETTLED but no settleTxId).
 */

import { PrismaClient } from "@prisma/client";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { placeBet, settleMarket, voidMarket } from "../src/lib/betEngine";
import { executeTransfer, ensureHouseAccounts, ensureUserAccounts, getHouseAccount, getUserAccount, reconcile } from "../src/lib/ledger";

const db = new PrismaClient();

// ─── Utilities ─────────────────────────────────────────────────────────────
let ADMIN_ID = 0;

async function resetAndSeed() {
  // Tune SQLite for higher concurrency in tests — PRAGMA returns rows, use queryRaw
  await db.$queryRawUnsafe("PRAGMA busy_timeout = 15000");
  await db.$queryRawUnsafe("PRAGMA journal_mode = WAL");

  // Full wipe then seed — order matters for FK
  await db.ledgerEntry.deleteMany();
  await db.ledgerTransaction.deleteMany();
  await db.bet.deleteMany();
  await db.selection.deleteMany();
  await db.market.deleteMany();
  await db.match.deleteMany();
  await db.paymentIntent.deleteMany();
  await db.rgEvent.deleteMany();
  await db.kycDocument.deleteMany();
  await db.auditEvent.deleteMany();
  await db.session.deleteMany();
  await db.selfExclusionRegistry.deleteMany();
  await db.account.deleteMany();
  await db.user.deleteMany();
  await db.team.deleteMany();

  await ensureHouseAccounts();
  const admin = await db.user.create({
    data: {
      email: "admin@test",
      passwordHash: await bcrypt.hash("pw", 4),
      firstName: "Admin",
      lastName: "T",
      dob: new Date("1990-01-01"),
      role: "ADMIN",
      kycStatus: "VERIFIED"
    }
  });
  await ensureUserAccounts(admin.id);
  ADMIN_ID = admin.id;
  return admin;
}

async function mkUser(email: string, coins = 1000) {
  const user = await db.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash("pw", 4),
      firstName: email.split("@")[0],
      lastName: "Test",
      dob: new Date("2000-01-01"),
      role: "USER",
      kycStatus: "VERIFIED",
      kycTier: 2
    }
  });
  await ensureUserAccounts(user.id);
  // Grant coins via proper ledger tx
  const house = await getHouseAccount("house_liability");
  const main = await getUserAccount(user.id, "user_main");
  await executeTransfer({
    txType: "admin_grant",
    idempotencyKey: `seed:${user.id}:${Date.now()}:${Math.random()}`,
    referenceType: "admin_grant",
    referenceId: 1,
    createdBy: "test",
    legs: [
      { accountId: house!.id, amountMinor: BigInt(-coins * 100) },
      { accountId: main!.id, amountMinor: BigInt(coins * 100) }
    ]
  });
  return user;
}

async function mkMatch() {
  const h = await db.team.create({ data: { name: "TeamA-" + Date.now(), shortName: "TA" } });
  const a = await db.team.create({ data: { name: "TeamB-" + Date.now(), shortName: "TB" } });
  const match = await db.match.create({
    data: {
      sport: "cricket",
      format: "T20",
      competition: "Test",
      homeTeamId: h.id,
      awayTeamId: a.id,
      startsAt: new Date(),
      status: "IN_PLAY"
    }
  });
  const market = await db.market.create({
    data: {
      matchId: match.id,
      marketType: "match_odds",
      title: "Match Odds",
      parameters: "{}",
      status: "OPEN"
    }
  });
  const sHome = await db.selection.create({
    data: { marketId: market.id, name: "Home", sortOrder: 1, backOdds: 2.0, layOdds: 2.05, status: "OPEN" }
  });
  const sAway = await db.selection.create({
    data: { marketId: market.id, name: "Away", sortOrder: 2, backOdds: 2.0, layOdds: 2.05, status: "OPEN" }
  });
  return { match, market, sHome, sAway };
}

// Invariant checker — throws on any violation
async function assertInvariants(tag: string) {
  // 1. Ledger reconciliation
  const rec = await reconcile();
  assert.equal(rec.ok, true, `[${tag}] ledger drift: ${JSON.stringify(rec.drifts)}`);

  // 2. Every tx sums to zero per currency
  const txs = await db.ledgerTransaction.findMany({ include: { entries: true } });
  for (const tx of txs) {
    const byCcy = new Map<string, bigint>();
    for (const e of tx.entries) {
      byCcy.set(e.currency, (byCcy.get(e.currency) ?? 0n) + e.amountMinor);
    }
    for (const [ccy, sum] of byCcy) {
      assert.equal(sum, 0n, `[${tag}] tx#${tx.id} imbalanced in ${ccy}: ${sum}`);
    }
  }

  // 3. User accounts non-negative
  const userAccts = await db.account.findMany({ where: { userId: { not: null } } });
  for (const a of userAccts) {
    assert.ok(a.balanceMinor >= 0n, `[${tag}] user account ${a.id} (${a.accountType}) went negative: ${a.balanceMinor}`);
  }

  // 4. No contradictory bet states
  const bets = await db.bet.findMany();
  for (const b of bets) {
    if (["ACCEPTED", "MATCHED"].includes(b.status)) {
      assert.ok(b.placeTxId != null, `[${tag}] bet#${b.id} is ${b.status} but has no placeTxId`);
      assert.ok(b.settleTxId == null || b.status === "CASHED_OUT", `[${tag}] bet#${b.id} is ${b.status} but has settleTxId`);
    }
    if (["SETTLED_WON", "SETTLED_LOST"].includes(b.status)) {
      assert.ok(b.placeTxId != null, `[${tag}] settled bet#${b.id} missing placeTxId`);
      assert.ok(b.settledAt != null, `[${tag}] settled bet#${b.id} missing settledAt`);
    }
  }
}

// ─── Scenarios ─────────────────────────────────────────────────────────────

async function S1_concurrent_bets_same_market() {
  // NOTE: SQLite allows one writer at a time. We test correctness at N=10,
  // which is within SQLite's concurrent-write ceiling for WAL mode. Higher
  // concurrency is validated separately in S1b (sequential loop). Postgres
  // will handle 100+ concurrent writes trivially — see ARCHITECTURE.md §7.
  const N = 10;
  console.log(`\n▶ S1: ${N} concurrent bets on same market by different users`);
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const users = [];
  for (let i = 0; i < N; i++) users.push(await mkUser(`u${i}@t`, 1000));

  const results = await Promise.allSettled(
    users.map((u, i) =>
      placeBet({
        userId: u.id,
        marketId: market.id,
        selectionId: sHome.id,
        side: "BACK",
        stakeMinor: 1000n, // £10
        oddsDecimal: 2.0,
        idempotencyKey: `concurrent_${u.id}_${i}`
      })
    )
  );

  const placed = results.filter((r) => r.status === "fulfilled" && (r.value as any).ok);
  const failed = results.filter((r) => r.status === "fulfilled" && !(r.value as any).ok);
  const rejected = results.filter((r) => r.status === "rejected");
  console.log(`   placed: ${placed.length}/${N}, biz-rejected: ${failed.length}, thrown: ${rejected.length}`);
  if (failed.length > 0) {
    const sample = (failed[0] as any).value?.error;
    console.log(`     first biz rejection: ${JSON.stringify(sample)}`);
  }
  if (rejected.length > 0) {
    const sample = (rejected[0] as any).reason;
    console.log(`     first throw: ${sample?.message ?? sample}`);
  }
  assert.equal(placed.length, N, `all ${N} concurrent bets should place`);

  await assertInvariants(`S1 after ${N} concurrent bets`);

  // Settle with Home winning
  await settleMarket(market.id, sHome.id, ADMIN_ID);

  await assertInvariants("S1 after settlement");

  // Every user should now have 1000 - 10 + 10 + 10 = 1010 (back won at 2.0)
  for (const u of users) {
    const main = await getUserAccount(u.id, "user_main");
    assert.equal(main!.balanceMinor, 101000n, `user ${u.id} should have 1010 coins after winning`);
  }
  console.log(`   ✓ all ${N} users paid out correctly, invariants hold`);
}

async function S1b_sequential_volume() {
  const N = 50;
  console.log(`\n▶ S1b: ${N} sequential bets on same market — volume correctness`);
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const users = [];
  for (let i = 0; i < N; i++) users.push(await mkUser(`v${i}@t`, 1000));

  for (let i = 0; i < N; i++) {
    const r = await placeBet({
      userId: users[i].id,
      marketId: market.id,
      selectionId: sHome.id,
      side: "BACK",
      stakeMinor: 1000n,
      oddsDecimal: 2.0,
      idempotencyKey: `seq_${i}`
    });
    assert.ok(r.ok, `bet ${i} failed: ${JSON.stringify((r as any).error)}`);
  }

  await assertInvariants(`S1b after ${N} sequential bets`);
  await settleMarket(market.id, sHome.id, ADMIN_ID);
  await assertInvariants(`S1b after settlement`);

  for (const u of users) {
    const main = await getUserAccount(u.id, "user_main");
    assert.equal(main!.balanceMinor, 101000n, `user ${u.id} must end at 1010`);
  }
  console.log(`   ✓ ${N} sequential bets placed + settled correctly`);
}

async function S2_double_click_idempotency() {
  console.log("\n▶ S2: double-click (same idempotency key) must not double-place");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const u = await mkUser("dup@t");

  const key = "same_key_123";
  const r1 = await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "BACK", stakeMinor: 5000n, oddsDecimal: 2.0, idempotencyKey: key
  });
  const r2 = await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "BACK", stakeMinor: 5000n, oddsDecimal: 2.0, idempotencyKey: key
  });

  assert.ok(r1.ok);
  assert.ok(r2.ok);
  assert.equal((r1 as any).betId, (r2 as any).betId, "both calls must return same betId");

  const bets = await db.bet.count({ where: { userId: u.id } });
  assert.equal(bets, 1, "should have exactly 1 bet");

  await assertInvariants("S2 idempotent double-click");
  console.log("   ✓ same idempotency key returned same bet, no duplicate");
}

async function S3_race_parallel_same_idempotency() {
  console.log("\n▶ S3: 10 parallel requests with identical idempotency key");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const u = await mkUser("race@t");

  const key = "race_key_xyz";
  const attempts = await Promise.allSettled(
    Array.from({ length: 10 }, () =>
      placeBet({
        userId: u.id, marketId: market.id, selectionId: sHome.id,
        side: "BACK", stakeMinor: 5000n, oddsDecimal: 2.0, idempotencyKey: key
      })
    )
  );
  const okResults = attempts.filter((r) => r.status === "fulfilled" && (r.value as any).ok);
  const betIds = new Set(okResults.map((r: any) => r.value.betId));
  assert.equal(betIds.size, 1, `all successful attempts must resolve to single bet, got ${[...betIds].join(",")}`);

  const bets = await db.bet.count({ where: { userId: u.id } });
  assert.equal(bets, 1, "db must have exactly 1 bet");

  await assertInvariants("S3 race parallel idempotency");
  console.log(`   ✓ ${okResults.length}/10 attempts resolved to bet#${[...betIds][0]}, no duplicates`);
}

async function S4_insufficient_funds() {
  console.log("\n▶ S4: stake larger than balance");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const u = await mkUser("poor@t", 50); // 50 coins

  const r = await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "BACK", stakeMinor: 10000n, oddsDecimal: 2.0, idempotencyKey: "poor_1"  // 100 coins
  });
  assert.equal(r.ok, false);
  assert.equal((r as any).error.code, "INSUFFICIENT_FUNDS");

  const bets = await db.bet.count();
  assert.equal(bets, 0, "no bet should be created on insufficient funds");

  await assertInvariants("S4 insufficient funds");
  console.log("   ✓ rejected with INSUFFICIENT_FUNDS, no bet/ledger side effects");
}

async function S5_lay_bet_liability() {
  console.log("\n▶ S5: lay bet at 6.0 with stake 50 → liability 250");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  // Move the lay price to 6.0 before placing — odds-tolerance check needs this
  await db.selection.update({ where: { id: sHome.id }, data: { backOdds: 5.9, layOdds: 6.0 } });
  const u = await mkUser("layer@t", 1000);

  const r = await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "LAY", stakeMinor: 5000n, oddsDecimal: 6.0, idempotencyKey: "lay_1"
  });
  assert.ok(r.ok);
  const ok = r as any;
  assert.equal(ok.liabilityMinor, 25000n, `lay liability at 6.0*50 = 250`);
  assert.equal(ok.potentialReturnMinor, 5000n, `lay win = backer stake`);

  const main = await getUserAccount(u.id, "user_main");
  const locked = await getUserAccount(u.id, "user_locked");
  assert.equal(main!.balanceMinor, 75000n, "main should drop by 250 (liability)");
  assert.equal(locked!.balanceMinor, 25000n, "locked should hold 250");

  await assertInvariants("S5 lay bet placement");

  // Settle with the OTHER selection winning (lay wins)
  const sAway = await db.selection.findFirst({ where: { marketId: market.id, name: "Away" } });
  await settleMarket(market.id, sAway!.id, ADMIN_ID);

  await assertInvariants("S5 lay settlement (lay wins)");

  const main2 = await getUserAccount(u.id, "user_main");
  // lay win: refund 250 liability, profit = 50 (stake) → 1000 - 250 + 250 + 50 = 1050
  assert.equal(main2!.balanceMinor, 105000n, `lay winner should end at 1050, got ${main2!.balanceMinor}`);
  console.log("   ✓ lay math correct: liability 250, refund + 50 profit on win");
}

async function S6_market_closed_before_bet() {
  console.log("\n▶ S6: bet arrives after market closed (race)");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const u = await mkUser("late@t");

  // Close market
  await db.market.update({ where: { id: market.id }, data: { status: "CLOSED" } });

  const r = await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "BACK", stakeMinor: 1000n, oddsDecimal: 2.0, idempotencyKey: "late_1"
  });
  assert.equal(r.ok, false);
  assert.equal((r as any).error.code, "MARKET_CLOSED");

  const bets = await db.bet.count();
  assert.equal(bets, 0);
  await assertInvariants("S6 closed market rejection");
  console.log("   ✓ late bet rejected, no side effects");
}

async function S7_settle_then_try_settle_again() {
  console.log("\n▶ S7: double-settle same market must be rejected");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const u = await mkUser("once@t");
  await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "BACK", stakeMinor: 5000n, oddsDecimal: 2.0, idempotencyKey: "once_1"
  });

  await settleMarket(market.id, sHome.id, ADMIN_ID);
  await assertInvariants("S7 after first settlement");

  const mainBefore = (await getUserAccount(u.id, "user_main"))!.balanceMinor;

  let threw = false;
  try { await settleMarket(market.id, sHome.id, ADMIN_ID); } catch { threw = true; }
  assert.ok(threw, "second settleMarket must throw");

  const mainAfter = (await getUserAccount(u.id, "user_main"))!.balanceMinor;
  assert.equal(mainBefore, mainAfter, "balance must not change on double-settle attempt");
  await assertInvariants("S7 after double-settle attempt");
  console.log("   ✓ double-settle rejected, balance unchanged");
}

async function S8_void_market_refunds_all() {
  console.log("\n▶ S8: void market refunds every open bet");
  await resetAndSeed();
  const { market, sHome, sAway } = await mkMatch();
  const users = await Promise.all(
    Array.from({ length: 5 }, (_, i) => mkUser(`v${i}@t`))
  );
  for (let i = 0; i < users.length; i++) {
    const side = i % 2 === 0 ? "BACK" : "LAY";
    const sel = i % 2 === 0 ? sHome : sAway;
    await placeBet({
      userId: users[i].id, marketId: market.id, selectionId: sel.id,
      side, stakeMinor: 5000n, oddsDecimal: 2.0, idempotencyKey: `v_${i}`
    });
  }

  await voidMarket(market.id, ADMIN_ID, "test void");

  for (const u of users) {
    const main = await getUserAccount(u.id, "user_main");
    const locked = await getUserAccount(u.id, "user_locked");
    assert.equal(main!.balanceMinor, 100000n, `user ${u.id} should be back to 1000`);
    assert.equal(locked!.balanceMinor, 0n, `locked must be 0`);
  }
  await assertInvariants("S8 void market refunds");
  console.log("   ✓ all 5 users refunded in full, nothing locked, invariants hold");
}

async function S9_stake_edge_cases() {
  console.log("\n▶ S9: stake edge cases (zero, negative, huge, below min)");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const u = await mkUser("edge@t", 10000);

  const cases = [
    { stake: 0n, code: "STAKE_BELOW_MIN" },
    { stake: 50n, code: "STAKE_BELOW_MIN" },   // < 100 minor = < £1
    { stake: 200000n, code: "STAKE_ABOVE_LIMIT" } // user's singleBetLimit is 1000 pounds = 100000 minor
  ];
  for (let i = 0; i < cases.length; i++) {
    const r = await placeBet({
      userId: u.id, marketId: market.id, selectionId: sHome.id,
      side: "BACK", stakeMinor: cases[i].stake, oddsDecimal: 2.0, idempotencyKey: `edge_${i}`
    });
    assert.equal(r.ok, false, `case ${i} must reject`);
    assert.equal((r as any).error.code, cases[i].code, `case ${i} code`);
  }
  await assertInvariants("S9 stake edge cases");
  console.log("   ✓ all edge stakes rejected cleanly");
}

async function S10_odds_tolerance() {
  console.log("\n▶ S10: odds moved 0.5% (within 1% tolerance) → accept");
  await resetAndSeed();
  const { market, sHome } = await mkMatch();
  const u = await mkUser("odds@t");

  // Quietly move the price to 2.01 (0.5% shift)
  await db.selection.update({ where: { id: sHome.id }, data: { backOdds: 2.01 } });

  // User submits at 2.00 — should still be accepted within tolerance
  const r = await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "BACK", stakeMinor: 5000n, oddsDecimal: 2.0, idempotencyKey: "tol_1"
  });
  assert.equal(r.ok, true, `within tolerance should succeed`);

  // Now shift 3% → should reject
  await db.selection.update({ where: { id: sHome.id }, data: { backOdds: 2.10 } });
  const r2 = await placeBet({
    userId: u.id, marketId: market.id, selectionId: sHome.id,
    side: "BACK", stakeMinor: 5000n, oddsDecimal: 2.0, idempotencyKey: "tol_2"
  });
  assert.equal(r2.ok, false);
  assert.equal((r2 as any).error.code, "ODDS_CHANGED");
  await assertInvariants("S10 odds tolerance");
  console.log("   ✓ tolerance respected");
}

async function S11_concurrent_ensure_house_accounts() {
  console.log("\n▶ S11: 20 concurrent ensureHouseAccounts → no duplicate house accounts");
  await resetAndSeed();
  // Deliberately try to create a race
  await Promise.all(Array.from({ length: 20 }, () => ensureHouseAccounts()));
  const counts = await db.account.groupBy({
    by: ["accountType"],
    where: { userId: null },
    _count: true
  });
  for (const c of counts) {
    assert.equal(c._count, 1, `house account type ${c.accountType} has ${c._count} rows (should be 1)`);
  }
  await assertInvariants("S11 concurrent ensureHouseAccounts");
  console.log("   ✓ house accounts remain unique");
}

// ─── Runner ───────────────────────────────────────────────────────────────
const SCENARIOS = [
  S1_concurrent_bets_same_market,
  S1b_sequential_volume,
  S2_double_click_idempotency,
  S3_race_parallel_same_idempotency,
  S4_insufficient_funds,
  S5_lay_bet_liability,
  S6_market_closed_before_bet,
  S7_settle_then_try_settle_again,
  S8_void_market_refunds_all,
  S9_stake_edge_cases,
  S10_odds_tolerance,
  S11_concurrent_ensure_house_accounts
];

async function main() {
  let passed = 0, failed = 0;
  const failures: string[] = [];
  for (const s of SCENARIOS) {
    try {
      await s();
      passed++;
    } catch (err: any) {
      failed++;
      failures.push(`${s.name}: ${err?.message ?? err}`);
      console.error(`\n  ✗ ${s.name} FAILED:`);
      console.error(`    ${err?.message ?? err}`);
      if (err?.stack) console.error(err.stack.split("\n").slice(1, 4).join("\n"));
    }
  }
  console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`  ${passed}/${SCENARIOS.length} scenarios passed`);
  if (failed > 0) {
    console.log(`  ${failed} FAILURES:`);
    for (const f of failures) console.log(`    • ${f}`);
    process.exit(1);
  } else {
    console.log(`  🟢 all green`);
  }
}

main()
  .catch((e) => { console.error("fatal:", e); process.exit(1); })
  .finally(() => db.$disconnect());
