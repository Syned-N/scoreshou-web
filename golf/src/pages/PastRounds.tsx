import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import type { Round } from "../lib/types";
import { currencyOr, signedMoney } from "../engine/money";
import { TopBar } from "../App";
import BottomNav from "../lib/BottomNav";
import { EmptyState, Scene } from "../lib/brand";

const day = (d: string) => new Date(d + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Every finished round: course, date, currency and your result, each with Play again. */
export default function PastRounds() {
  const { toast } = useSession();
  const [rounds, setRounds] = useState<Round[] | null>(null);
  useEffect(() => { api<Round[]>("GET", "/rounds").then(setRounds).catch((e) => { toast(errMsg(e)); setRounds([]); }); }, [toast]);
  const past = rounds?.filter((r) => r.status === "finished") ?? null;

  return (
    <>
      <Scene name="links" />
      <TopBar title="Past rounds" back="/" />
      <div className="page">
        {past == null ? <EmptyState mood="focused" title="Loading your rounds…" />
          : past.length === 0 ? (
            <EmptyState title="No finished rounds yet" action={<Link to="/new" className="btn primary">New round</Link>}>
              Rounds show here once the organiser finishes them on Settle-up.
            </EmptyState>
          ) : (
            <>
              <section className="card stack-s again">
                <b>Play again</b>
                <span className="small muted">Same course, tees and group as {past[0].name}. You check everything before it starts.</span>
                <Link to={`/new?again=${past[0].id}`} className="btn ghost">Play {past[0].course_name} again</Link>
              </section>
              <h2>{past.length} finished round{past.length === 1 ? "" : "s"}</h2>
              <div className="list">
                {past.map((r) => (
                  <div key={r.id} className="list-item pastrow">
                    <Link to={`/r/${r.id}?tab=settle`} className="grow min0 pastlink">
                      <b className="ellipsis">{r.course_name}</b>
                      <span className="small muted ellipsis">{day(r.played_on)} · {r.name} · {currencyOr(r.currency)}</span>
                    </Link>
                    <span className="stack-s pastright">
                      {r.my_net != null
                        ? <span className={`num pastnet ${r.my_net > 0 ? "pos" : r.my_net < 0 ? "neg" : "muted"}`}>{signedMoney(r.my_net, currencyOr(r.currency))}</span>
                        : <span className="small muted">Organiser</span>}
                      <Link to={`/new?again=${r.id}`} className="small b" aria-label={`Play ${r.course_name} again`}>Play again</Link>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
      </div>
      <BottomNav active={null} />
    </>
  );
}
