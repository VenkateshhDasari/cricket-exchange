"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import OddsCell from "@/components/OddsCell";
import { Tv, Star } from "lucide-react";

type Selection = {
  id: number;
  name: string;
  backOdds: number | null;
  layOdds: number | null;
  backVolumeMinor: string | null;
  layVolumeMinor: string | null;
  status: string;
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
  startsAt: string;
  status: string;
  scoreHome: string | null;
  scoreAway: string | null;
  homeTeam: { id: number; name: string; shortName: string; flag: string | null };
  awayTeam: { id: number; name: string; shortName: string; flag: string | null };
  markets: Market[];
};

export default function LobbyClient({ matches }: { matches: Match[] }) {
  const [live, setLive] = useState<Match[]>(matches);

  // SSE live odds updates (cricket-only now, no other sports to filter)
  useEffect(() => {
    const es = new EventSource("/api/stream");
    es.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === "odds.updated") {
          setLive((prev) =>
            prev.map((m) =>
              m.id !== d.matchId
                ? m
                : {
                    ...m,
                    markets: m.markets.map((mk) =>
                      mk.id !== d.marketId
                        ? mk
                        : {
                            ...mk,
                            selections: mk.selections.map((s) =>
                              s.id !== d.selectionId ? s : { ...s, backOdds: d.back, layOdds: d.lay }
                            )
                          }
                    )
                  }
            )
          );
        }
      } catch {}
    };
    return () => es.close();
  }, []);

  const { inPlay, today, later } = useMemo(() => {
    const now = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const inPlay: Match[] = [];
    const today: Match[] = [];
    const later: Match[] = [];
    for (const m of live) {
      if (m.status === "IN_PLAY") inPlay.push(m);
      else {
        const t = new Date(m.startsAt).getTime();
        if (t <= endOfToday.getTime()) today.push(m);
        else later.push(m);
      }
    }
    // group each by competition for a denser list
    return { inPlay, today, later };
  }, [live]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {/* Cricket masthead */}
      <div
        style={{
          background: "linear-gradient(90deg, var(--sidebar), var(--header-brown-2))",
          color: "var(--text-on-brown)",
          padding: "0.9rem 1.2rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
          flexWrap: "wrap"
        }}
      >
        <div>
          <div style={{ fontFamily: "Instrument Serif, serif", fontSize: "1.8rem", letterSpacing: "-0.01em" }}>
            🏏 Cricket Exchange
          </div>
          <div style={{ fontSize: "0.8rem", opacity: 0.8 }}>
            Back &amp; lay on every market — T20, ODI, Test, The Hundred
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "1rem", fontSize: "0.78rem", opacity: 0.9 }}>
          <span>Best odds</span>
          <span>·</span>
          <span>Live streaming</span>
          <span>·</span>
          <span>Instant cash-out</span>
        </div>
      </div>

      {/* Featured / live banner */}
      {inPlay.length > 0 && (
        <div className="section-header">
          <span><span className="live-dot" style={{ marginRight: 8 }} />Live Cricket ({inPlay.length})</span>
          <span className="section-header-right">
            <span className="chip chip-bm">BM</span>
            <span className="chip chip-f">F</span>
            <span>Back</span>
            <span>Lay</span>
          </span>
        </div>
      )}
      {inPlay.map((m) => <MatchLobbyRow key={m.id} match={m} />)}

      {/* Today's upcoming */}
      <div className="section-header">
        <span>Upcoming Today ({today.length})</span>
        <span className="section-header-right">
          <span>Back</span>
          <span>Lay</span>
        </span>
      </div>
      {today.length === 0 && <EmptyRow label="Nothing scheduled later today" />}
      {today.map((m) => <MatchLobbyRow key={m.id} match={m} />)}

      {/* Later fixtures */}
      <div className="section-header">
        <span>Later Fixtures ({later.length})</span>
        <span className="section-header-right">
          <span>Back</span>
          <span>Lay</span>
        </span>
      </div>
      {later.length === 0 && <EmptyRow label="No later fixtures" />}
      {later.map((m) => <MatchLobbyRow key={m.id} match={m} />)}

      {/* Footer — play-money mode */}
      <div
        style={{
          marginTop: 24,
          padding: "1rem",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          fontSize: "0.72rem",
          color: "var(--text-secondary)",
          lineHeight: 1.5
        }}
      >
        <strong>Coins (play-money) mode.</strong> Balances are internal test coins issued by an admin.
        No real money is accepted or paid out in this build.
      </div>
    </div>
  );
}

function EmptyRow({ label }: { label: string }) {
  return (
    <div
      style={{
        padding: "0.8rem 1rem",
        textAlign: "center",
        color: "var(--text-muted)",
        background: "var(--surface)",
        borderBottom: "1px solid var(--border)",
        fontSize: "0.82rem"
      }}
    >
      {label}
    </div>
  );
}

function MatchLobbyRow({ match }: { match: Match }) {
  const displayMarket =
    match.markets.find((m) => m.marketType === "match_odds") ??
    match.markets.find((m) => m.marketType === "bookmaker") ??
    match.markets[0];

  const home = (displayMarket?.selections ?? [])[0];
  const away = (displayMarket?.selections ?? [])[1];
  const isLive = match.status === "IN_PLAY";

  return (
    <div className="xrow" style={{ minHeight: 64 }}>
      <div className="xrow-meta">
        <div className="xrow-title">
          <Link href={`/match/${match.id}`}>
            {match.homeTeam.flag} {match.homeTeam.name} v {match.awayTeam.name} {match.awayTeam.flag}
          </Link>
        </div>
        <div className="xrow-sub">
          <span>
            {new Date(match.startsAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}{" "}
            {new Date(match.startsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </span>
          <span>·</span>
          <span>{match.competition}</span>
          <span>·</span>
          <span>{match.format}</span>
          {isLive && (
            <>
              <span>·</span>
              <span className="live-dot" aria-label="live"></span>
              <Tv size={11} style={{ color: "var(--info)" }} />
              {match.scoreHome && <span style={{ color: "var(--success)" }}>{match.scoreHome}</span>}
            </>
          )}
          <span className="chip chip-bm" title="Bookmaker">BM</span>
          <span className="chip chip-f" title="Fancy">F</span>
          <Star size={11} style={{ color: "var(--accent)", marginLeft: 4 }} />
        </div>
      </div>
      <div className="xrow-odds">
        {(() => {
          if (!home) {
            return Array.from({ length: 6 }).map((_, i) => (
              <OddsCell key={i} kind={i < 3 ? "back" : "lay"} depth={2} odds={null} placeholder />
            ));
          }
          return [
            <OddsCell key="b3" kind="back" depth={3} odds={offset(home.backOdds, -0.02)} />,
            <OddsCell key="b2" kind="back" depth={2} odds={offset(home.backOdds, -0.01)} />,
            <OddsCell key="b1" kind="back" depth={1} odds={home.backOdds} volume={home.backVolumeMinor} />,
            <OddsCell key="l1" kind="lay"  depth={1} odds={home.layOdds}  volume={home.layVolumeMinor} />,
            <OddsCell key="l2" kind="lay"  depth={2} odds={offset(home.layOdds, 0.01)} />,
            <OddsCell key="l3" kind="lay"  depth={3} odds={offset(home.layOdds, 0.02)} />
          ];
        })()}
      </div>
    </div>
  );
}

function offset(base: number | null | undefined, delta: number): number | null {
  if (base == null) return null;
  return Math.max(1.01, Math.round((base + delta) * 100) / 100);
}
