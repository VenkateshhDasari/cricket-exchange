"use client";

import { useEffect, useState } from "react";
import MarketRow from "@/components/MarketRow";
import BetSlip from "@/components/BetSlip";
import { Star, BarChart3, Tv, Wifi } from "lucide-react";

type Selection = {
  id: number;
  name: string;
  backOdds: number | null;
  layOdds: number | null;
  backVolumeMinor: string | null;
  layVolumeMinor: string | null;
  status: string;
  sortOrder: number;
};
type Market = {
  id: number;
  marketType: string;
  title: string;
  status: string;
  selections: Selection[];
};
type Match = {
  id: number;
  format: string;
  competition: string;
  status: string;
  scoreHome: string | null;
  scoreAway: string | null;
  ballsThisOver: string | null;
  homeTeam: { name: string; shortName: string; flag: string | null };
  awayTeam: { name: string; shortName: string; flag: string | null };
  markets: Market[];
};

type OpenBet = {
  id: number;
  side: "BACK" | "LAY";
  oddsDecimal: number;
  stakeMinor: string;
  liabilityMinor: string;
  potentialReturnMinor: string;
  status: string;
  placedAt: string;
  selection: { name: string };
  market: { id: number; title: string };
};

export default function MatchDetailClient({ initial }: { initial: Match }) {
  const [match, setMatch] = useState<Match>(initial);
  const [openBets, setOpenBets] = useState<OpenBet[]>([]);
  const [rightTab, setRightTab] = useState<"matched" | "unmatched">("matched");
  const [position, setPosition] = useState<Record<number, Record<number, bigint>>>({});

  async function loadPosition() {
    try {
      const r = await fetch(`/api/matches/${match.id}/position`);
      if (!r.ok) return;
      const d = await r.json();
      const parsed: Record<number, Record<number, bigint>> = {};
      for (const [mid, sels] of Object.entries(d.position ?? {})) {
        parsed[Number(mid)] = {};
        for (const [sid, v] of Object.entries(sels as Record<string, string>)) {
          parsed[Number(mid)][Number(sid)] = BigInt(v as string);
        }
      }
      setPosition(parsed);
    } catch {}
  }
  useEffect(() => { loadPosition(); }, [match.id]);

  useEffect(() => {
    const es = new EventSource("/api/stream");
    es.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === "odds.updated" && d.matchId === match.id) {
          setMatch((prev) => ({
            ...prev,
            markets: prev.markets.map((m) =>
              m.id !== d.marketId
                ? m
                : {
                    ...m,
                    selections: m.selections.map((s) =>
                      s.id !== d.selectionId ? s : { ...s, backOdds: d.back, layOdds: d.lay }
                    )
                  }
            )
          }));
        } else if (d.type === "match.score" && d.matchId === match.id) {
          setMatch((prev) => ({
            ...prev,
            ballsThisOver: d.ballsThisOver ?? prev.ballsThisOver
          }));
        }
      } catch {}
    };
    return () => es.close();
  }, [match.id]);

  const loadBets = () => {
    fetch(`/api/bets?status=open`)
      .then((r) => r.json())
      .then((d) =>
        setOpenBets(
          (d.bets ?? []).filter((b: OpenBet) =>
            match.markets.some((mk) => mk.id === b.market.id)
          )
        )
      )
      .catch(() => {});
    loadPosition();
  };
  useEffect(loadBets, [match.id]);

  const bookmakers = match.markets.filter((m) => m.marketType === "bookmaker");
  const winners = match.markets.filter((m) => m.marketType === "match_odds");
  const fancy = match.markets.filter((m) =>
    ["session_runs", "over_runs", "fall_of_wicket"].includes(m.marketType)
  );
  const others = match.markets.filter(
    (m) =>
      !["bookmaker", "match_odds", "session_runs", "over_runs", "fall_of_wicket"].includes(m.marketType)
  );

  const matchLabel = `${match.homeTeam.shortName} v ${match.awayTeam.shortName}`;
  const isLive = match.status === "IN_PLAY";

  return (
    <div className="mdetail-grid">
      <div>
        {/* Match heading bar */}
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            padding: "0.55rem 0.9rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            flexWrap: "wrap"
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
              {match.homeTeam.flag} {match.homeTeam.name} v {match.awayTeam.name} {match.awayTeam.flag}
            </div>
            <div className="text-caption">
              {match.competition} · {match.format}
              {isLive && (
                <span style={{ marginLeft: 8, display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span className="live-dot" /> LIVE
                </span>
              )}
              {match.scoreHome && <span style={{ marginLeft: 10 }}>Score: {match.scoreHome}</span>}
            </div>
          </div>
          {match.ballsThisOver && (
            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <span className="text-label" style={{ marginRight: 6 }}>This over</span>
              {match.ballsThisOver.split(",").filter(Boolean).map((b, i) => (
                <span
                  key={i}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 22,
                    height: 22,
                    borderRadius: 999,
                    fontSize: "0.7rem",
                    fontWeight: 700,
                    color: "#fff",
                    background:
                      b === "W" ? "var(--danger)" :
                      b === "6" ? "var(--accent)" :
                      b === "4" ? "var(--success)" :
                      b === "."  ? "#999" : "#4a2414"
                  }}
                >
                  {b}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* MARKET / TV toggle pills */}
        <div style={{ padding: "0.55rem 0", display: "flex", gap: 6 }}>
          <button className="pill-tab">
            <BarChart3 size={14} /> Market
          </button>
          <button className="pill-tab" style={{ background: "var(--sidebar)" }}>
            <Tv size={14} /> TV
          </button>
        </div>

        {/* Bookmaker markets */}
        {bookmakers.map((m) => (
          <MarketBlock key={m.id} market={m} matchLabel={matchLabel} variant="book" max={25000} position={position[m.id]} />
        ))}

        {/* Winner / Match Odds markets */}
        {winners.map((m) => (
          <MarketBlock key={m.id} market={m} matchLabel={matchLabel} variant="full" max={200000} position={position[m.id]} />
        ))}

        {/* Fancy markets */}
        {fancy.length > 0 && (
          <>
            <div className="section-header">
              <span>Fancy Bets</span>
              <span className="section-header-right">
                <span className="chip chip-f">F</span>
                <span>No</span>
                <span>Yes</span>
              </span>
            </div>
            {fancy.map((m) => (
              <MarketBlock key={m.id} market={m} matchLabel={matchLabel} variant="book" max={50000} position={position[m.id]} />
            ))}
          </>
        )}

        {/* Other markets */}
        {others.map((m) => (
          <MarketBlock key={m.id} market={m} matchLabel={matchLabel} variant="full" max={50000} position={position[m.id]} />
        ))}
      </div>

      {/* Right-hand pane: bet slip (when active), matched/unmatched, fancy */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4, position: "sticky", top: 38, height: "fit-content" }}>
        <BetSlip onPlaced={loadBets} />
        <div className="right-pane-tabs">
          <button
            className={`right-pane-tab ${rightTab === "matched" ? "active" : ""}`}
            onClick={() => setRightTab("matched")}
          >
            Matched ({openBets.length})
          </button>
          <button
            className={`right-pane-tab ${rightTab === "unmatched" ? "active" : ""}`}
            onClick={() => setRightTab("unmatched")}
          >
            Un-Matched (0)
          </button>
        </div>
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", padding: 0 }}>
          <table className="ctable">
            <thead>
              <tr>
                <th>Runner</th>
                <th>Rate</th>
                <th>Stake</th>
                <th>Cash out</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {openBets.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", padding: "1.25rem", color: "var(--text-muted)" }}>
                    No {rightTab} bets
                  </td>
                </tr>
              ) : (
                openBets.map((b) => <OpenBetRow key={b.id} bet={b} onCashout={loadBets} />)
              )}
            </tbody>
          </table>
        </div>

        <div className="section-header" style={{ marginTop: 4 }}>
          <span>Fancy Bet List (0)</span>
        </div>
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", padding: 0 }}>
          <table className="ctable">
            <thead>
              <tr>
                <th>Runner</th>
                <th>Run</th>
                <th>Stake</th>
                <th>P/L</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={5} style={{ textAlign: "center", padding: "1.25rem", color: "var(--text-muted)" }}>
                  No fancy bets
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function MarketBlock({
  market,
  matchLabel,
  variant,
  max,
  position
}: {
  market: Market;
  matchLabel: string;
  variant: "full" | "book";
  max: number;
  position?: Record<number, bigint>;
}) {
  const suspended = market.status !== "OPEN";
  return (
    <div style={{ marginTop: 4 }}>
      <div className="market-subheader">
        <div className="market-subheader-title">
          <Star size={12} style={{ color: "var(--accent)" }} />
          <span>{market.title}</span>
          <span style={{ color: "var(--text-muted)", fontWeight: 500, textTransform: "none", marginLeft: 6 }}>
            MAX : {max.toLocaleString("en-GB")}
          </span>
        </div>
        <div className="market-subheader-cols">
          <span>Back</span>
          <span>Lay</span>
        </div>
      </div>
      <MarketRow
        marketId={market.id}
        marketTitle={market.title}
        matchLabel={matchLabel}
        selections={market.selections as any}
        suspended={suspended}
        position={position}
        variant={variant}
      />
    </div>
  );
}

function OpenBetRow({ bet, onCashout }: { bet: OpenBet; onCashout: () => void }) {
  const [offer, setOffer] = useState<{ cashoutValueMinor: string; lockedProfitMinor: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const stake = Number(bet.stakeMinor) / 100;

  // Poll offer every 3s while bet is open
  useEffect(() => {
    let cancelled = false;
    async function poll() {
      try {
        const r = await fetch(`/api/bets/${bet.id}/cashout`);
        if (!r.ok) return;
        const d = await r.json();
        if (!cancelled) setOffer(d.offer);
      } catch {}
    }
    poll();
    const t = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [bet.id]);

  async function accept() {
    if (!offer) return;
    if (!confirm(`Cash out for ${(Number(offer.cashoutValueMinor) / 100).toFixed(2)} coins?`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/bets/${bet.id}/cashout`, { method: "POST" });
      const d = await r.json();
      if (!r.ok) {
        alert(d.error ?? "cashout failed");
        return;
      }
      onCashout();
    } finally {
      setBusy(false);
    }
  }

  const cashoutValue = offer ? Number(offer.cashoutValueMinor) / 100 : null;
  const locked = offer ? Number(offer.lockedProfitMinor) / 100 : null;
  const positive = locked != null && locked >= 0;

  return (
    <tr>
      <td>
        <div style={{ fontWeight: 600, color: bet.side === "BACK" ? "var(--back-ink)" : "var(--lay-ink)" }}>
          {bet.selection.name} <small>({bet.side})</small>
        </div>
        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{bet.market.title}</div>
      </td>
      <td className="font-mono-num">{bet.oddsDecimal.toFixed(2)}</td>
      <td className="font-mono-num">{stake.toFixed(2)}</td>
      <td>
        {cashoutValue != null ? (
          <button
            type="button"
            onClick={accept}
            disabled={busy}
            style={{
              background: positive ? "var(--success)" : "var(--warning)",
              color: "#fff",
              border: 0,
              padding: "4px 8px",
              borderRadius: 2,
              fontSize: "0.72rem",
              fontWeight: 700,
              cursor: "pointer",
              width: "100%"
            }}
            title={`Lock ${positive ? "profit" : "loss"} of ${locked!.toFixed(2)} coins`}
          >
            {busy ? "…" : `Cash out ${cashoutValue.toFixed(2)}`}
            <div style={{ fontSize: "0.62rem", opacity: 0.9, fontWeight: 500 }}>
              ({positive ? "+" : ""}{locked!.toFixed(2)})
            </div>
          </button>
        ) : (
          <span className="font-mono-num" style={{ color: "var(--text-muted)" }}>—</span>
        )}
      </td>
      <td style={{ color: "var(--text-muted)" }}>
        {new Date(bet.placedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
      </td>
    </tr>
  );
}
